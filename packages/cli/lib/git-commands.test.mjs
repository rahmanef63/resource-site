// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("../bin/cli.js", import.meta.url));
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive:true, force:true });
});
function setup() {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "rr-command-"));
  dirs.push(root);
  const origin = path.join(root, "source");
  const target = path.join(root, "target");
  const put = (file, data) => {
    mkdirSync(path.dirname(file), { recursive:true });
    writeFileSync(file, data);
  };
  put(path.join(target, "package.json"), "{}");
  const manifest = path.join(root, "manifest.json");
  put(manifest, JSON.stringify({ repo:"owner/repo", branch:"main", slices:[{
    slug:"demo", version:"1.0.0", slicePath:"slices/demo", variants:{items:[{ id:"mini" }]},
    frameworks:{ "react-next":{path:"slices/demo"}, "svelte-sveltekit":{path:"slices/svelte", aliases:["sveltekit"]} },
    npm:["synthetic-only"], sharedFiles:[], env:[],
  }] }));
  const env = { ...process.env, RR_MANIFEST_PATH:manifest, RR_SOURCE_REPO_URL:pathToFileURL(origin).href,
    GIT_CONFIG_NOSYSTEM:"1", GIT_CONFIG_GLOBAL:path.join(root, "no-config"), GIT_ALLOW_PROTOCOL:"file",
    npm_config_offline:"true", npm_config_ignore_scripts:"true" };
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd:root, env, timeout:10000, encoding:"utf8" });
  return { root, origin, target, put, run, env };
}
it.each([["react-next","demo"],["sveltekit","svelte"]])("updates only the selected target and variant for %s", (framework, dir) => {
  const { root, origin, target, put, run, env } = setup();
  const rel = path.join("slices", dir, "test.txt");
  put(path.join(origin, "slices", dir, "variants/mini/test.txt"), "new");
  put(path.join(root, rel), "other project");
  put(path.join(target, rel), "old");
  for (const args of [["init","-q","--template=","-b","main"],["add","."],["-c","user.name=Fixture","-c","user.email=test@example.invalid","commit","-qm","fixture"]]) {
    execFileSync("git", args, { cwd:origin, env, stdio:"pipe" });
  }
  const result = run("update","demo","--legacy","--target",target,"--variant","mini","--framework",framework,"--replace-files","--no-install");
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(path.join(target, rel),"utf8")).toBe("new");
  expect(readFileSync(path.join(root, rel),"utf8")).toBe("other project");
  expect(existsSync(path.join(target,"node_modules"))).toBe(false);
});
it("rejects ambiguous or missing legacy targets instead of falling back to cwd", () => {
  const { run, target } = setup();
  expect(run("update","demo",target,"--legacy","--target",".").stderr).toMatch(/one legacy/);
  expect(run("update","demo","--legacy","--target").stderr).toMatch(/Missing/);
});
it("checks metadata before writing a skill and preserves a conflicting stub", () => {
  const { root, target, put, run } = setup();
  const marker = path.join(root,"marker");
  const skill = path.join(target,".claude/skills/rahman-resources/SKILL.md");
  put(marker,"keep");
  linkSync(marker,path.join(target,"rr.json"));
  const blocked = run("add-skill","rahman-resources","--target",target);
  expect(blocked.status).toBe(1);
  expect(blocked.stderr).toMatch(/linked metadata/i);
  expect(existsSync(skill)).toBe(false);
  expect(readFileSync(marker,"utf8")).toBe("keep");
  const installed = run("add-skill","rahman-resources",".");
  expect(installed.status, installed.stderr).toBe(0);
  const local = path.join(root, ".claude/skills/rahman-resources/SKILL.md");
  put(local,"local changes");
  expect(run("add-skill","rahman-resources").stderr).toMatch(/conflict/i);
  expect(readFileSync(local,"utf8")).toBe("local changes");
});
