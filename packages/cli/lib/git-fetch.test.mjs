// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { fetchGitSource, fetchGitSubtree, parseGitSource } from "./git-fetch.mjs";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix = "rr-git-test-") {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd, args) {
  execFileSync("git", args, {
    cwd,
    stdio: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
}

function createFixtureBareRepo(files, { symlinks = [] } = {}) {
  const work = tempDir("rr-fixture-work-");
  const bare = tempDir("rr-fixture-bare-");
  git(work, ["init", "-b", "main"]);
  for (const [rel, spec] of Object.entries(files)) {
    const abs = path.join(work, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    const content = typeof spec === "object" && "content" in spec ? spec.content : spec;
    const mode = typeof spec === "object" && spec.mode ? spec.mode : undefined;
    writeFileSync(abs, content, mode ? { mode } : undefined);
  }
  for (const { rel, target } of symlinks) {
    const abs = path.join(work, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    symlinkSync(target, abs);
  }
  git(work, ["add", "-A"]);
  git(work, ["commit", "-m", "fixture"]);
  git(bare, ["init", "--bare"]);
  git(work, ["push", bare, "main:main"]);
  git(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  return pathToFileURL(bare).href;
}

describe("parseGitSource", () => {
  it("parses owner/repo, subpath, github: prefix, and #ref", () => {
    expect(parseGitSource("rahmanef63/resource-site/frontend/slices/appshell#main")).toEqual({
      owner: "rahmanef63",
      repo: "resource-site",
      repoUrl: "https://github.com/rahmanef63/resource-site.git",
      subPath: "frontend/slices/appshell",
      ref: "main",
    });
    expect(parseGitSource("github:anthropics/skills/skills/frontend-design")).toEqual({
      owner: "anthropics",
      repo: "skills",
      repoUrl: "https://github.com/anthropics/skills.git",
      subPath: "skills/frontend-design",
      ref: "HEAD",
    });
  });

  it("rejects traversal, option injection, and disallowed protocols", () => {
    expect(() => parseGitSource("--upload-pack=evil/repo")).toThrow();
    expect(() => parseGitSource("owner/repo/../etc/passwd#main")).toThrow();
    expect(() => parseGitSource("owner/repo/sub#--bad-ref")).toThrow();
    expect(() => parseGitSource("owner/repo/sub#main..other")).toThrow();
    expect(() => parseGitSource("owner/repo/sub#main", { repoUrlOverride: "ssh://git@evil/repo.git" })).toThrow();
    expect(() => parseGitSource("owner/repo/sub#main", { repoUrlOverride: "ext::sh -c evil" })).toThrow();
  });
});

describe("fetchGitSubtree / fetchGitSource", () => {
  it("extracts a nested subtree including dotfiles, empty files, executable bit, and binary bytes", async () => {
    const bin = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
    const repoUrl = createFixtureBareRepo({
      "slices/demo/index.ts": "export const demo = 1;\n",
      "slices/demo/.env.example": "PUBLIC_DEMO=1\n",
      "slices/demo/empty.txt": "",
      "slices/demo/nested/logo.png": bin,
      "slices/demo/run.sh": { content: "#!/bin/sh\necho hi\n", mode: 0o755 },
      "outside/secret.txt": "must-not-copy\n",
    });

    const dest = path.join(tempDir("rr-dest-"), "demo");
    const res = await fetchGitSource("owner/repo/slices/demo#main", dest, { repoUrlOverride: repoUrl });

    expect(res.files.sort()).toEqual([".env.example", "empty.txt", "index.ts", "nested/logo.png", "run.sh"]);
    expect(readFileSync(path.join(dest, "index.ts"), "utf8")).toBe("export const demo = 1;\n");
    expect(readFileSync(path.join(dest, ".env.example"), "utf8")).toBe("PUBLIC_DEMO=1\n");
    expect(readFileSync(path.join(dest, "empty.txt"), "utf8")).toBe("");
    expect(readFileSync(path.join(dest, "nested/logo.png")).equals(bin)).toBe(true);
    expect(statSync(path.join(dest, "run.sh")).mode & 0o111).not.toBe(0);
    expect(existsSync(path.join(dest, ".git"))).toBe(false);
    expect(existsSync(path.join(dest, "secret.txt"))).toBe(false);
  });

  it("extracts default HEAD when no #ref is supplied and replaces existing files on explicit opt-in", async () => {
    const repoUrl = createFixtureBareRepo({
      "skills/sample/SKILL.md": "# Sample Skill\n",
    });
    const dest = path.join(tempDir("rr-dest-"), "skill");
    mkdirSync(dest, { recursive: true });
    writeFileSync(path.join(dest, "SKILL.md"), "stale");
    writeFileSync(path.join(dest, "keep.txt"), "keep");

    await expect(fetchGitSource("anthropics/skills/skills/sample", dest, { repoUrlOverride: repoUrl })).rejects.toThrow(/conflict/);
    expect(readFileSync(path.join(dest, "SKILL.md"), "utf8")).toBe("stale");
    await fetchGitSource("anthropics/skills/skills/sample", dest, { repoUrlOverride: repoUrl, replaceExisting: true });

    expect(readFileSync(path.join(dest, "SKILL.md"), "utf8")).toBe("# Sample Skill\n");
    expect(readFileSync(path.join(dest, "keep.txt"), "utf8")).toBe("keep");
  });

  it("fails closed when subpath is missing or contains a symlink", async () => {
    const repoUrl = createFixtureBareRepo(
      { "slices/safe/index.ts": "export {};\n" },
      { symlinks: [{ rel: "slices/evil/leak", target: "/etc/passwd" }] },
    );
    const destMissing = path.join(tempDir("rr-dest-"), "missing");
    await expect(
      fetchGitSubtree({ repoUrl, subPath: "slices/does-not-exist", ref: "main", dest: destMissing }),
    ).rejects.toThrow(/Could not find/);
    expect(existsSync(destMissing)).toBe(false);

    const destSymlink = path.join(tempDir("rr-dest-"), "evil");
    await expect(
      fetchGitSubtree({ repoUrl, subPath: "slices/evil", ref: "main", dest: destSymlink }),
    ).rejects.toThrow(/Refusing symlink/);
    expect(existsSync(destSymlink)).toBe(false);
  });
});

it("rejects userinfo and URL suffixes without printing any synthetic marker", () => {
  for (const url of ["https://rr-marker@example.invalid/a", "https://example.invalid/a?rr-marker",
    "https://example.invalid/a#rr-marker", "file://rr-marker/dir", "ssh://rr-marker"]) {
    const read = () => parseGitSource("owner/repo#main", { repoUrlOverride:url });
    expect(read).toThrow();
    expect(read).not.toThrow(/rr-marker/);
  }
});
