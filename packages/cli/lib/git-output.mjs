import {
  constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import path from "node:path";

// The caller must own the directory for the duration of the install. Node's
// pathname APIs cannot pin every ancestor against concurrent directory swaps.
function checkPath(target, createDirs = false) {
  const root = path.parse(target).root;
  const parts = target.slice(root.length).split(path.sep);
  let current = root;
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    const leaf = i === parts.length - 1;
    if (stat?.isSymbolicLink()) throw new Error("Refusing destination symlink: " + current);
    if (stat && !(leaf ? stat.isFile() : stat.isDirectory())) {
      throw new Error("Unexpected destination entry: " + current);
    }
    if (leaf) return stat;
    if (!stat) {
      if (!createDirs) return;
      mkdirSync(current);
    }
  }
}

// Project metadata is modified in place by the CLI, so also refuse hard links.
// Check every existing ancestor before a consumer file can be read or changed.
export function checkMetadata(file) {
  const stat = checkPath(path.resolve(file));
  if (stat && stat.nlink !== 1) throw new Error("Refusing linked metadata: " + file);
  return stat;
}

function planWrites(dest, entries, replaceExisting) {
  const planned = new Map();
  const unique = new Set();
  for (const { relPath, data, mode } of entries) {
    if (!relPath || relPath.includes("\\") || relPath.includes(":") ||
        relPath.split("/").some((p) => !p || p === "." || p === ".." || p.toLowerCase() === ".git")) {
      throw new Error("Unsafe output path");
    }
    const target = path.resolve(dest, ...relPath.split("/"));
    if (path.relative(dest, target).split(path.sep)[0] === "..") throw new Error("Outside destination");
    const key = process.platform === "linux" ? target : target.toLowerCase();
    if (unique.has(key)) throw new Error("Duplicate output path: " + relPath);
    unique.add(key);
    const old = checkPath(target);
    planned.set(key, { target, relPath, data, mode, old });
  }
  for (const [key, item] of planned) {
    for (let parent = path.dirname(key); parent !== path.dirname(parent); parent = path.dirname(parent)) {
      if (unique.has(parent)) throw new Error("File and directory conflict: " + item.relPath);
    }
    if (!item.old) continue;
    if (item.old.size === item.data.length && readFileSync(item.target).equals(item.data)) {
      planned.delete(key); // Preserve the inode, permissions and modification time.
    } else if (!replaceExisting) {
      throw new Error("File conflict: " + item.relPath + ". Review your local edits before replacing files.");
    }
  }
  return planned.values();
}

export function writeSubtree(dest, entries, { replaceExisting = false } = {}) {
  // No files or directories are created until the entire plan has passed.
  for (const { target, old, data, mode } of planWrites(dest, entries, replaceExisting === true)) {
    const current = checkPath(target, true);
    if (old?.ino !== current?.ino || old?.dev !== current?.dev || old?.ctimeMs !== current?.ctimeMs) {
      throw new Error("Destination changed during installation");
    }
    const staging = mkdtempSync(path.join(path.dirname(target), ".rr-write-"));
    try {
      const file = path.join(staging, "blob");
      writeFileSync(file, data, { flag:"wx", mode: mode === "100755" ? 0o755 : 0o644 });
      // Explicit replacements change an entry, never the contents of a hard link.
      if (old) renameSync(file, target);
      else copyFileSync(file, target, constants.COPYFILE_EXCL);
    } finally {
      rmSync(staging, { recursive:true, force:true });
    }
  }
}
