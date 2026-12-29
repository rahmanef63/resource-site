// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// One local snapshot for all steps. Block direct HTTP even in the regression case.
function fixture({ shared = false, remotePreview = false } = {}) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "rr-lift-"));
  dirs.push(root);
  const checkout = path.join(root, "origin");
  const target = path.join(root, "consumer");
  const put = (key, bytes) => {
    mkdirSync(path.dirname(key), { recursive: true });
    writeFileSync(key, bytes);
  };
  mkdirSync(target);
  put(path.join(checkout, "slices/demo/a.ts"), "first");
  put(path.join(checkout, "slices/demo/b.ts"), "source");
  if (remotePreview) put(path.join(checkout, "slices/demo/preview.tsx"), "internal");
  put(path.join(checkout, "shared/common.ts"), "shared");
  const noWeb = path.join(root, "no-http.cjs");
  put(noWeb, "global.fetch = async () => { throw new Error('Unexpected HTTP'); };");
  const manifest = path.join(root, "manifest.json");
  put(manifest, JSON.stringify({ repo:"fixture/rr", branch:"main", slices:[{
    slug:"demo", version:"1.0.0", slicePath:"slices/demo",
    sharedFiles:shared ? ["shared/common.ts"] : [], env:[{ name:"DEMO_FLAG", scope:"server" }],
  }] }));
  const env = {
    ...process.env, PATH:root+path.delimiter+process.env.PATH, GIT_CONFIG_NOSYSTEM:"1", GIT_CONFIG_GLOBAL:path.join(root, "no-config"),
    GIT_AUTHOR_NAME:"RR", GIT_COMMITTER_NAME:"RR", GIT_AUTHOR_EMAIL:"test@example.org",
    GIT_COMMITTER_EMAIL:"test@example.org", GIT_ALLOW_PROTOCOL:"file",
    RR_MANIFEST_PATH:manifest, RR_SOURCE_REPO_URL:pathToFileURL(checkout).href,
  };
  for (const args of [["init","--quiet","--template=","-b","main"],["add","."],["commit","-qm","fixture"]]) {
    execFileSync("git", args, { cwd:checkout, env, stdio:"pipe" });
  }
  const command = (...args) => spawnSync(process.execPath, ["-r", noWeb, cli, ...args], {
    cwd:target, timeout:10000, encoding:"utf8", env,
  });
  const file = key => path.join(target, key);
  const read = key => readFileSync(file(key), "utf8");
  const run = (...flags) => command("add", "demo", ...flags);
  return { run, command, file, read, target, root, put:(key, bytes) => put(file(key), bytes) };
}

it("respects explicit replacement during a legacy slice update", () => {
  const c = fixture();
  c.put("slices/demo/b.ts", "local edits");
  const preview = c.command("update", "demo", "--legacy", "--dry-run", "--replace-files");
  expect(preview.status, preview.stderr).toBe(0);
  expect(c.read("slices/demo/b.ts")).toBe("local edits");
  const result = c.command("update", "demo", "--legacy", "--replace-files");
  expect(result.status, result.stderr).toBe(0);
  expect(c.read("slices/demo/b.ts")).toBe("source");
});

it("preserves modified files before writing any sibling, even with --force", () => {
  const c = fixture();
  c.put("slices/demo/b.ts", "local edits");
  const r = c.run("--force");
  expect(r.status, r.stderr).toBe(1);
  expect(r.stderr).toMatch(/conflict/i);
  expect(c.read("slices/demo/b.ts")).toBe("local edits");
  expect(existsSync(c.file("slices/demo/a.ts"))).toBe(false);
});
it("replaces only on explicit request and does not touch identical entries", () => {
  const c = fixture();
  c.put("slices/demo/a.ts", "first");
  c.put("slices/demo/b.ts", "local edits");
  const before = statSync(c.file("slices/demo/a.ts")).ino;
  const r = c.run("--replace-files");
  expect(r.status, r.stderr).toBe(0);
  expect(c.read("slices/demo/b.ts")).toBe("source");
  expect(statSync(c.file("slices/demo/a.ts")).ino).toBe(before);
});
for (const remotePreview of [false, true]) {
  it("keeps a local preview when upstream preview is " + (remotePreview ? "present" : "absent"), () => {
    const c = fixture({ remotePreview });
    c.put("slices/demo/preview.tsx", "user component");
    const r = c.run("--replace-files");
    expect(r.status, r.stderr).toBe(0);
    expect(c.read("slices/demo/preview.tsx")).toBe("user component");
  });
}
it("filters the root preview and pulls exact shared files from the local snapshot", () => {
  const c = fixture({ shared:true, remotePreview:true });
  const r = c.run();
  expect(r.status, r.stderr).toBe(0);
  expect(c.read("shared/common.ts")).toBe("shared");
  expect(existsSync(c.file("slices/demo/preview.tsx"))).toBe(false);
});
it("preflights a conflict in a later shared step before writing the slice", () => {
  const c = fixture({ shared:true });
  c.put("shared/common.ts", "custom");
  const r = c.run();
  expect(r.status).toBe(1);
  expect(existsSync(c.file("slices/demo"))).toBe(false);
  expect(c.read("shared/common.ts")).toBe("custom");
});
it("does not follow a consumer link, including with explicit replacement", () => {
  const c = fixture({ shared:true });
  c.put("out.ts", "custom");
  mkdirSync(c.file("shared"));
  symlinkSync(c.file("out.ts"), c.file("shared/common.ts"));
  const r = c.run("--replace-files");
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/symlink/);
  expect(c.read("out.ts")).toBe("custom");
  expect(existsSync(c.file("slices/demo"))).toBe(false);
});
it("keeps .env.example untouched in a dry run", () => {
  const c = fixture();
  c.put(".env.example", "LOCAL=1\n");
  const r = c.run("--dry-run");
  expect(r.status, r.stderr).toBe(0);
  expect(c.read(".env.example")).toBe("LOCAL=1\n");
  expect(existsSync(c.file("slices"))).toBe(false);
});
// Synthetic consumer projects only. No npm registry access.
it.each(["rr.json", ".env.example"])("rejects linked %s before installing files", (name) => {
  for (const link of [symlinkSync, linkSync]) {
    const c = fixture();
    const outside = path.join(c.root, "other-project");
    const original = name === "rr.json" ? '{"slices":[]}' : 'OTHER=1\n';
    writeFileSync(outside, original);
    link(outside, c.file(name));
    const result = c.run("--force", "--replace-files");
    expect(result.status, result.stderr).toBe(1);
    expect(readFileSync(outside, "utf8")).toBe(original);
    expect(existsSync(c.file("slices"))).toBe(false);
  }
});

it("does not request shadcn component replacement even with compose force", () => {
  const c = fixture();
  const manifest = path.join(c.root, "manifest.json");
  const m = JSON.parse(readFileSync(manifest, "utf8"));
  m.slices[0].shadcn = ["button"];
  writeFileSync(manifest, JSON.stringify(m));
  c.put("package.json", "{}");
  c.put("components.json", "{}");
  c.put("components/ui/button.tsx", "user edits");
  const exe = path.join(c.root, "npx");
  writeFileSync(exe, '#!/bin/sh\nprintf "%s\\n" "$@" > invoked.txt\n', { mode:0o700 });
  for (const flags of [[], ["--force"]]) {
    const result = c.run(...flags);
    expect(result.status, result.stderr).toBe(0);
    expect(c.read("invoked.txt")).toContain("button");
    expect(c.read("invoked.txt")).not.toContain("--overwrite");
    expect(c.read("components/ui/button.tsx")).toBe("user edits");
  }
});

it("refuses unsupported legacy dry runs before dispatch", () => {
  const c = fixture();
  writeFileSync(path.join(c.root, "manifest.json"), JSON.stringify({
    features:[{slug:"demo", pullPaths:[], npm:[], env:[]}],
  }));
  const result = c.run("--dry-run");
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/dry-run.*slice/i);
});

it("maps a single file to its declared path without adding the basename twice", async () => {
  const c = fixture();
  const { fetchGitPlan } = await import("./git-fetch.mjs");
  const result = await fetchGitPlan({
    source:"fixture/rr#main", target:c.target,
    repoUrlOverride:pathToFileURL(path.join(c.root, "origin")).href,
    steps:[{from:"shared/common.ts", toRel:"shared/common.ts"}],
  });
  expect(result.files).toEqual(["shared/common.ts"]);
  expect(c.read("shared/common.ts")).toBe("shared");
});

it("coalesces overlapping shared source files but rejects different origins", async () => {
  const c = fixture();
  const { fetchGitPlan } = await import("./git-fetch.mjs");
  const context = { source:"fixture/rr#main", target:c.target,
    repoUrlOverride:pathToFileURL(path.join(c.root, "origin")).href };
  const slice = { from:"slices/demo", toRel:"slices/demo" };
  const shared = { from:"slices/demo/a.ts", toRel:"slices/demo/a.ts", sharedFile:true };
  await expect(fetchGitPlan({ ...context, steps:[slice, { ...shared, from:"shared/common.ts" }] }))
    .rejects.toThrow(/duplicate output/i);
  expect(existsSync(c.file("slices"))).toBe(false);
  const result = await fetchGitPlan({ ...context, steps:[slice, shared] });
  expect(result.files).toEqual(["slices/demo/a.ts", "slices/demo/b.ts"]);
});
