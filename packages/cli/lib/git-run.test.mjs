// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runGit, checkObjectBudget } from "./git-run.mjs";
import { fetchGitSource } from "./git-fetch.mjs";

const roots = [];
function fresh() {
  const cwd = mkdtempSync(path.join(realpathSync(tmpdir()), "rr-cmd-"));
  roots.push(cwd);
  return cwd;
}
afterEach(() => {
  for (const cwd of roots.splice(0)) rmSync(cwd, { recursive:true, force:true });
});

it("checks aggregate size across object stores and pack files", () => {
  const cwd = fresh();
  mkdirSync(path.join(cwd, "objects/pack"), { recursive:true });
  writeFileSync(path.join(cwd, "objects/pack/test.pack"), "12345");
  writeFileSync(path.join(cwd, "objects/blob"), "123");
  expect(() => checkObjectBudget(cwd, 8)).not.toThrow();
  expect(() => checkObjectBudget(cwd, 7)).toThrow(/storage limit/);
});

it("bounds Git output and stops a process waiting for input", async () => {
  const cwd = fresh();
  await expect(runGit(["version"], { cwd, maxBuffer:1 })).rejects.toThrow(/output limit/);
  // This command-scoped alias lasts only for this invocation and needs no network.
  await expect(runGit(["-c", "alias.rr-wait=!sleep 4", "rr-wait"], {
    cwd, timeoutMs:120,
  })).rejects.toThrow(/time limit/);
});

it("does not forward synthetic private paths in Git errors", async () => {
  const cwd = fresh();
  const override = pathToFileURL(path.join(cwd, "rr-marker-does-not-exist")).href;
  const error = await fetchGitSource("demo/rr#main", cwd, {
    repoUrlOverride:override,
  }).catch((e) => e);
  expect(error).toBeInstanceOf(Error);
  expect(error.message).not.toContain("rr-marker");
  expect(error.message).not.toContain(cwd);
});
