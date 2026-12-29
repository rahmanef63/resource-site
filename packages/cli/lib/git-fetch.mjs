// Git-only subtree fetcher replacing `tiged` (zero external deps, zero tar).
// Uses an isolated bare temp repo + `git fetch --depth=1` + `git ls-tree -r -z`
// + `git cat-file --batch`: no checkout hooks, filters, archives, or symlinks
// can execute or escape `dest`. Compatible with Node >= 18.

import { runGit } from "./git-run.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeSubtree } from "./git-output.mjs";

const MAX_FILES = 4096;
const MAX_BLOB = 8 * 1024 * 1024;
const MAX_TOTAL = 32 * 1024 * 1024;
const SAFE_SEG = /^[A-Za-z0-9._-]+$/;
const SAFE_REF = /^[A-Za-z0-9._/-]+$/;
const CTRL_RE = /[\x00-\x1f\x7f]/;


function assertSafeSubPath(subPath) {
  if (subPath === "") return "";
  if (typeof subPath !== "string" || CTRL_RE.test(subPath) || subPath.includes("\\")) {
    throw new Error(`Unsafe git subpath: ${subPath}`);
  }
  const clean = subPath.replace(/\/+$/, "");
  if (!clean || clean.startsWith("/")) throw new Error(`Unsafe git subpath: ${subPath}`);
  for (const part of clean.split("/")) {
    if (!part || part === "." || part === ".." || part.toLowerCase() === ".git") {
      throw new Error(`Unsafe git subpath segment "${part}" in "${subPath}"`);
    }
  }
  return clean;
}

function assertSafeRef(ref) {
  if (
    typeof ref !== "string" || !ref || ref.startsWith("-") || !SAFE_REF.test(ref) ||
    ref.includes("..") || ref.includes("@{") || ref.endsWith("/") || ref.endsWith(".lock")
  ) throw new Error(`Invalid git ref: ${ref}`);
  return ref;
}

function assertSafeRepoUrl(value) {
  const invalid = () => { throw new Error("Invalid repository URL. Use HTTPS or a local file URL without credentials or a query."); };
  if (typeof value !== "string" || CTRL_RE.test(value) || /[\s\\?#]/.test(value) ||
      !/^(?:https:\/\/[^/]|file:\/\/\/)/.test(value)) invalid();
  let url;
  try { url = new URL(value); } catch { invalid(); }
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol === "file:" && url.hostname) || (url.protocol === "https:" && !url.hostname)) invalid();
  return url.href;
}

export function parseGitSource(source, { repoUrlOverride } = {}) {
  if (typeof source !== "string" || !source.trim() || CTRL_RE.test(source)) {
    throw new Error(`Invalid git source: ${source}`);
  }
  const trimmed = source.trim();
  if (trimmed.startsWith("-")) throw new Error(`Invalid git source: ${source}`);
  const hashIdx = trimmed.indexOf("#");
  const rawSpec = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const ref = hashIdx === -1 ? "HEAD" : assertSafeRef(trimmed.slice(hashIdx + 1));
  const spec = rawSpec.startsWith("github:") ? rawSpec.slice(7) : rawSpec;
  const [owner, repo, ...rest] = spec.split("/");
  if (!owner || !repo) throw new Error(`Invalid git source "${source}": expected owner/repo[/subpath][#ref]`);
  for (const seg of [owner, repo]) {
    if (seg === "." || seg === ".." || seg.startsWith("-") || !SAFE_SEG.test(seg)) {
      throw new Error(`Invalid git repository segment "${seg}" in "${source}"`);
    }
  }
  const subPath = assertSafeSubPath(rest.join("/"));
  const repoUrl = repoUrlOverride ? assertSafeRepoUrl(repoUrlOverride) : `https://github.com/${owner}/${repo}.git`;
  return { owner, repo, repoUrl, subPath, ref };
}

function parseLsTree(buf, subPath, sourceLabel) {
  const records = buf.toString("utf8").split("\0", MAX_FILES + 1).filter(Boolean);
  if (records.length > MAX_FILES) throw new Error("Git subtree exceeds file count limit");
  let total = 0;
  if (records.length === 0) throw new Error(`Could not find "${subPath || "."}" in ${sourceLabel}`);
  return records.map((rec) => {
    const tab = rec.indexOf("\t");
    if (tab === -1) throw new Error("Malformed git ls-tree output");
    const [mode, type, oid, length] = rec.slice(0, tab).split(/ +/);
    const treePath = rec.slice(tab + 1);
    if (mode === "120000") throw new Error(`Refusing symlink in fetched subtree: ${treePath}`);
    if (type !== "blob") throw new Error(`Refusing non-blob entry (${mode} ${type}): ${treePath}`);
    const size = Number(length);
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BLOB) throw new Error("Git blob exceeds size limit");
    total += size;
    if (total > MAX_TOTAL) throw new Error("Git subtree exceeds total size limit");
    let relPath;
    if (!subPath) relPath = treePath;
    else if (treePath === subPath) relPath = path.posix.basename(treePath);
    else if (treePath.startsWith(`${subPath}/`)) relPath = treePath.slice(subPath.length + 1);
    else throw new Error(`Unexpected git tree entry outside "${subPath}": ${treePath}`);
    return { mode, oid, size, treePath, relPath: assertSafeSubPath(relPath) };
  });
}

// Check reported sizes before reading any payloads. Bound both pipes even if
// cat-file disagrees with ls-tree. These limits apply after the shallow fetch.
async function readGitTree(repoDir, subPath, sourceLabel) {
  const args = ["--literal-pathspecs", "ls-tree", "-r", "-l", "-z", "FETCH_HEAD"];
  if (subPath) args.push("--", subPath);
  const options = { cwd: repoDir, encoding: "buffer" };
  const entries = parseLsTree(await runGit(args, options), subPath, sourceLabel);
  const buf = await runGit(["cat-file", "--batch"], {
    ...options,
    input: entries.map((e) => e.oid).join("\n") + "\n",
    maxBuffer: entries.reduce((sum, e) => sum + e.size + 128, 0),
  });
  let pos = 0;
  for (const entry of entries) {
    const header = Buffer.from(`${entry.oid} blob ${entry.size}\n`);
    const start = pos + header.length;
    const end = start + entry.size;
    if (!buf.subarray(pos, start).equals(header) || buf[end] !== 0x0a) {
      throw new Error(`Unexpected git blob data for ${entry.relPath}`);
    }
    entry.data = buf.subarray(start, end);
    pos = end + 1;
  }
  if (pos !== buf.length) throw new Error("Unexpected trailing git blob data");
  return entries;
}

async function fetchSnapshot(repoUrl, ref, read) {
  const url = assertSafeRepoUrl(repoUrl);
  const safeRef = assertSafeRef(ref);
  const allowProtocol = url.startsWith("file://") ? "file" : "https";
  const tmp = mkdtempSync(path.join(tmpdir(), "rr-git-"));
  try {
    const settings = { cwd:tmp, allowProtocol };
    await runGit(["init","--bare","--quiet","--template="], settings);
    await runGit(["fetch","--quiet","--depth=1","--no-tags","--",url,safeRef], settings);
    return await read(tmp);
  } finally {
    rmSync(tmp, { recursive:true, force:true });
  }
}

// Use one FETCH_HEAD for the whole plan, including shared files. Read and
// validate all steps before creating anything in the consumer project.
export async function fetchGitPlan({ source, steps, target, repoUrlOverride, replaceExisting, includePreview = false }) {
  const { repoUrl, ref } = parseGitSource(source, { repoUrlOverride });
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 256) {
    throw new Error("Invalid Git step count");
  }
  const paths = steps.map(({ from, toRel, sharedFile }) => {
    if (!from || !toRel) throw new Error("Missing Git path");
    return { from:assertSafeSubPath(from), toRel:assertSafeSubPath(toRel), sharedFile };
  });
  return fetchSnapshot(repoUrl, ref, async (repo) => {
    const files = [];
    const sources = new Map();
    let bytes = 0;
    for (const { from, toRel, sharedFile } of paths) {
      const entries = await readGitTree(repo, from, "the selected revision");
      if (sharedFile && (entries.length !== 1 || entries[0].treePath !== from)) {
        throw new Error("Expected a single shared file: " + from);
      }
      for (const entry of entries) {
        if (!includePreview && !sharedFile && entry.relPath === "preview.tsx") continue;
        const relPath = entry.treePath === from ? toRel : toRel + "/" + entry.relPath;
        // A declared shared file may already be inside the copied slice. Only
        // collapse an identical source and destination in this exact snapshot.
        if (sources.get(relPath) === entry.treePath) continue;
        sources.set(relPath, entry.treePath);
        if (files.length >= MAX_FILES || (bytes += entry.size) > MAX_TOTAL) {
          throw new Error("Combined install plan exceeds size limits");
        }
        files.push({ ...entry, relPath });
      }
    }
    writeSubtree(path.resolve(target), files, { replaceExisting });
    return { files:files.map((f) => f.relPath) };
  });
}

export async function extractGitTree(repoDir, subPath, dest, sourceLabel, opts = {}) {
  const entries = await readGitTree(repoDir, assertSafeSubPath(subPath), sourceLabel);
  writeSubtree(path.resolve(dest), entries, opts);
  return { files: entries.map((e) => e.relPath) };
}

export async function fetchGitSubtree({ repoUrl, subPath = "", ref = "HEAD", dest, sourceLabel, replaceExisting }) {
  const sub = assertSafeSubPath(subPath);
  return fetchSnapshot(repoUrl, ref, (repo) =>
    extractGitTree(repo, sub, dest, sourceLabel ?? "the selected revision", { replaceExisting }));
}

export async function fetchGitSource(source, dest, opts = {}) {
  const { repoUrl, subPath, ref } = parseGitSource(source, opts);
  return fetchGitSubtree({ repoUrl, subPath, ref, dest, sourceLabel:source, replaceExisting:opts.replaceExisting });
}
