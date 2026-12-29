// @vitest-environment node
import { it } from "vitest";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extractGitTree } from "./git-fetch.mjs";

// Create only local Git objects. No commits, remote operations or network required.
function fixture(name, test) {
  it(name, async () => {
    const root = mkdtempSync(path.join(realpathSync(tmpdir()), "rr-tree-"));
    const repo = path.join(root, "repo");
    const dest = path.join(root, "dest");
    const outside = path.join(root, "outside");
    const env = { ...process.env, GIT_ALLOW_PROTOCOL: "", GIT_DIR: repo };
    function git(args, input) {
      return execFileSync("git", args, { cwd: root, env, input, encoding: "utf8" }).trim();
    }
    const blob = (bytes) => git(["hash-object", "-w", "--stdin"], bytes);
    const tree = (entries) => git(["mktree"], entries.join("\n") + "\n");
    function extract(entries, subPath = "", opts = {}) {
      writeFileSync(path.join(repo, "FETCH_HEAD"), tree(entries) + "\n");
      return extractGitTree(repo, subPath, dest, "local fixture", opts);
    }
    try {
      mkdirSync(outside);
      git(["init", "--bare", "--quiet", "--template=", repo]);
      await test({ blob, tree, extract, dest, outside });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

fixture("counts repeated files before materializing the tree", async ({ blob, extract, dest }) => {
  const oid = blob("");
  await assert.rejects(extract(Array.from({ length: 4097 }, (_, i) => `100644 blob ${oid}\tf${i}`)), /file count/);
  assert(!existsSync(dest));
});

fixture("rejects one blob over 8 MiB", async ({ blob, extract, dest }) => {
  const oid = blob(Buffer.alloc(8 * 1024 * 1024 + 1));
  await assert.rejects(extract([`100644 blob ${oid}\tbig`]), /blob exceeds size/);
  assert(!existsSync(dest));
});

fixture("charges repeated object IDs against the 32 MiB limit", async ({ blob, extract, dest }) => {
  const oid = blob(Buffer.alloc(8 * 1024 * 1024));
  const entries = Array.from({ length: 4 }, (_, i) => `100644 blob ${oid}\tf${i}`);
  await assert.rejects(extract([...entries, `100644 blob ${blob("x")}\tover`]), /total size/);
  assert(!existsSync(dest));
});

for (const level of ["destination", "directory", "file", "dangling"]) {
  fixture(`rejects a ${level} symlink before replacing any file`, async ({ blob, tree, extract, dest, outside }) => {
    const id = blob("new");
    const branch = tree([`100644 blob ${id}\tvalue`]);
    const entries = [`100644 blob ${id}\tfirst`, `040000 tree ${branch}\tnested`];
    const first = path.join(dest, "first");
    const dir = path.join(dest, "nested");
    const target = path.join(outside, "value");
    if (level === "destination") symlinkSync(outside, dest, "dir");
    else {
      mkdirSync(dest);
      writeFileSync(first, "old");
      if (level === "directory") symlinkSync(outside, dir, "dir");
      else {
        mkdirSync(dir);
        symlinkSync(target, path.join(dir, "value"), "file");
      }
    }
    if (level !== "dangling") writeFileSync(target, "untouched");
    await assert.rejects(extract(entries), /destination symlink/);
    if (level !== "destination") assert.equal(readFileSync(first, "utf8"), "old");
    assert(!existsSync(path.join(outside, "first")));
    if (level === "dangling") assert(!existsSync(target));
    else assert.equal(readFileSync(target, "utf8"), "untouched");
  });
}

fixture("rejects symlinks in the source tree", async ({ blob, extract, dest }) => {
  await assert.rejects(extract([`120000 blob ${blob("../outside")}\tlink`]), /Refusing symlink/);
  assert(!existsSync(dest));
});

fixture("overwrites safely without following hard links or leaving temp files", async ({ blob, tree, extract, dest, outside }) => {
  const target = path.join(outside, "value");
  mkdirSync(dest);
  writeFileSync(target, "old");
  linkSync(target, path.join(dest, "run"));
  writeFileSync(path.join(dest, "keep"), "keep");
  const bytes = Buffer.from([0, 255, 10, 0]);
  const child = tree([`100755 blob ${blob(bytes)}\trun`, `100644 blob ${blob("")}\t.empty`]);
  const sample = [`040000 tree ${child}\tsample`, `100644 blob ${blob("skip")}\tother`];
  await assert.rejects(extract(sample, "sample"), /conflict/);
  assert(!existsSync(path.join(dest, ".empty")));
  const result = await extract(sample, "sample", { replaceExisting: true });
  assert.deepEqual(result.files, [".empty", "run"]);
  assert.deepEqual(readFileSync(path.join(dest, "run")), bytes);
  if (process.platform !== "win32") assert(statSync(path.join(dest, "run")).mode & 0o111);
  assert.equal(statSync(path.join(dest, ".empty")).size, 0);
  assert.equal(readFileSync(target, "utf8"), "old");
  assert.equal(readFileSync(path.join(dest, "keep"), "utf8"), "keep");
  assert.deepEqual(readdirSync(dest).sort(), [".empty", "keep", "run"]);
});
