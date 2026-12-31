#!/usr/bin/env node
// Rahman Resources (rr) — shadcn-style installer for vertical slices.
// Aliases: `rahman-resources`, `resources`, `rr` (all run this file).
// Usage:
//   npx rr init <app-name> [--template <slug>] [--features a,b] [--skills x,y] [--with-shadcn-all]
//   npx rr add <slug> [target-dir] [--framework <id>] [--package-manager npm|bun] [--at root|preview]
//   npx rr add-skill <slug> [target-dir]
//   npx rr scaffold-slice <slug> [--category <cat>] [--target <dir>]
//   npx rr list [layouts|recipes|features|skills|slices]
//   npx rr info <slug>
//   npx rr doctor
//   npx rr mcp                # not implemented in CLI; install rahman-resources-mcp

import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { existsSync, lstatSync, realpathSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import kleur from "kleur";

import { checkMetadata, writeSubtree } from "../lib/git-output.mjs";
import { fetchGitSource, fetchGitPlan } from "../lib/git-fetch.mjs";

import {
  readRr,
  writeRr,
  rrExists,
  validateRr,
  addFeature as rrAddFeature,
  addSlice as rrAddSlice,
  addSkill as rrAddSkill,
} from "../lib/rr.mjs";
import { runPostInit } from "../lib/post-init.mjs";
import { runGraph } from "./graph.mjs";
import { runCompose, preflight as composePreflight } from "./compose.mjs";
import { runUpdate as runUpdate3Way } from "./update.mjs";
import { runMigrate } from "./migrate.mjs";
import { augmentConsumerEnv } from "../lib/env-augment.mjs";
import { hasConvexGenerated, writeConvexFallback } from "../lib/convex-fallback.mjs";
import {
  addDependenciesSpec,
  detectPackageManager,
  installAllSpec,
  normalizePackageManager,
  packageExecutor,
  runScriptText,
} from "../lib/package-manager.mjs";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = process.env.RR_MANIFEST_PATH
  ? path.resolve(process.env.RR_MANIFEST_PATH)
  : path.join(__dirname, "../lib/manifest.json");
const manifest = require(manifestPath);
const skillsInventory = require(path.join(__dirname, "../lib/skills.json"));

const REPO = manifest.repo ?? "rahmanef63/resource-site";
const BRANCH = manifest.branch ?? "main";
const SKILLS_REPO = "anthropics/skills";

const KINDS = /** @type {const} */ (["slice", "layout", "recipe", "feature"]);

const [, , cmd, ...rest] = process.argv;

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
})();

if (isDirectRun) {
  queueMicrotask(() =>
    main().catch((err) => {
      console.error(kleur.red("✖"), err.message ?? err);
      process.exit(1);
    }),
  );
}

async function main() {
  switch (cmd) {
    case "init":
    case "create":
    case "new":
      return runInit(rest);
    case "add":
      return runAdd(rest);
    case "update":
    case "update-slice":
      return runUpdate(rest);
    case "add-skill":
      return runAddSkill(rest);
    case "scaffold-slice":
      return runScaffoldSlice(rest);
    case "lift":
      return runLift(rest);
    case "publish-slice":
      return runPublishSlice(rest);
    case "list":
    case "ls":
      return runList(rest);
    case "info":
      return runInfo(rest);
    case "doctor":
      return runDoctor(rest);
    case "graph":
      return runGraph(rest);
    case "compose":
      return runCompose(rest);
    case "migrate":
      return runMigrate(rest);
    case "mcp":
      return runMcpHint();
    case undefined:
    case "-h":
    case "--help":
    case "help":
      return printHelp();
    case "-v":
    case "--version":
    case "version":
      return printVersion();
    default:
      console.error(kleur.red(`Unknown command: ${cmd}`));
      printHelp();
      process.exit(1);
  }
}

function printVersion() {
  const pkg = require(path.join(__dirname, "../package.json"));
  console.log(pkg.version);
}

function printHelp() {
  console.log(`
${kleur.bold("rahman-resources")} — scaffold + install templates, recipes, features, Claude skills

${kleur.bold("Rahman Resources (rr)")} — shadcn-style installer for vertical slices.
${kleur.dim("Bins: rahman-resources / resources / rr (all run this CLI).")}

${kleur.bold("Usage:")}
  npx rr init <app-name> [--framework react-next|sveltekit] [--package-manager npm|bun]
                         [--template <slug>] [--features a,b] [--skills x,y]
                         [--no-install] [--with-shadcn-reinit] [--with-shadcn-all]
  npx rr add <slug> [target-dir] [--framework <id>] [--package-manager npm|bun] [--at root|preview]
  npx rr add-skill <slug> [target-dir]
  npx rr scaffold-slice <slug> [--category <cat>] [--target <dir>]
  npx rr lift <source>:<path> [--framework <id>] [--package-manager npm|bun] [--target <dir>] [--dry-run]
  npx rr publish-slice <local-slice-dir> [--open-pr]
  npx rr list [layouts|recipes|features|skills|slices]
  npx rr info <slug>
  npx rr doctor
  npx rr graph [slug] [--all] [--json]
  npx rr compose <slug>... [--json] [--rr-path <path>] [--no-deps] [--strict]
  npx rr update <slug> [--apply] [--force] [--rr-path P] [--json]
  npx rr migrate <slug> --from <v1> [--to <v2>] [--json] [--write-files] [--force-overwrite]
  npx rr mcp

${kleur.bold("Init flags:")}
  --framework <id>        base scaffold: react-next (default) or sveltekit
  --package-manager <pm>  npm (default) or bun; pnpm/yarn remain detected for existing projects
  --no-install            skip dependency install step (you run it manually)
  --with-shadcn-reinit    delete starter components.json + run 'npx shadcn init -y -d' (canonical shadcn flow)
  --with-shadcn-all       run 'npx shadcn add --all' instead of the per-template list
                          (heavy; ~50 components — use only if you'll customize beyond the template)

${kleur.bold("Add flags:")}
  --framework <id>       install a declared framework distribution (default: react-next)
  --package-manager <pm> npm or bun override; existing projects otherwise auto-detect their manager
  --dry-run              show the selected slice distribution without writing files
  --at root               install template AT app/(public)/ + app/admin/ (default — rewrites
                          /preview/<slug> path constants in nav-config/robots/sitemap)
  --at preview            install template AT app/preview/<slug>/ (sandbox; keeps hardcoded
                          /preview/<slug> URLs — only useful for parallel demo of multiple templates)
  --with-shadcn-all       same as init flag
  --strict                enforce strict compose pre-flight (uncontracted/env-missing → blocker)
  --force                 skip compose checks only (keeps file protection)
  --replace-files         replace conflicting slice and shared files after review

${kleur.bold("Examples:")}
  npx rr init my-app
  bunx rr init my-app --framework sveltekit --package-manager bun
  npx rr init my-app --skills frontend-design,mcp-builder
  npx rr init my-app --no-install
  npx rr add appshell
  bunx rr add appshell --framework sveltekit --package-manager bun
  npx rr add-skill webapp-testing
  npx rr list skills

${kleur.dim("Slice install destination (consumer): slices/<slug>/")}
${kleur.dim("Shared utils destination (cascade): shared/<name>/")}
${kleur.dim("Consumer's components/ui/ + lib/utils.ts (shadcn) are never touched.")}
`);
}

// ─── flag parsing ─────────────────────────────────────────────────────────

// Flags that take a value (`--flag x`). Anything else is boolean, so a boolean
// flag placed before a positional no longer swallows that positional.
const VALUE_FLAGS = new Set(["target", "template", "category", "at", "skills", "features", "variant", "framework", "package-manager"]);

function parseFlags(rest) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = rest[i + 1];
      if (VALUE_FLAGS.has(key) && next && !next.startsWith("--")) { flags[key] = next; i++; }
      else flags[key] = true;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function csv(s) {
  if (!s || s === true) return [];
  return String(s).split(",").map((x) => x.trim()).filter(Boolean);
}

function normalizeInitFramework(value) {
  if (!value || value === true) return "react-next";
  const key = String(value).trim().toLowerCase();
  if (["react-next", "next", "nextjs", "react"].includes(key)) return "react-next";
  if (["svelte-sveltekit", "sveltekit", "svelte"].includes(key)) return "sveltekit";
  throw new Error(`Unsupported init framework "${value}". Available: react-next, sveltekit.`);
}

// Walk up looking for the kitab repo root (`packages/` + `package.json`).
// Used by the compose pre-flight to anchor slice.contract.ts discovery
// regardless of where the CLI is invoked from.
function findRepoRoot(start) {
  let dir = start;
  for (let i = 0; i < 8; i++) {
    if (
      existsSync(path.join(dir, "packages")) &&
      existsSync(path.join(dir, "package.json"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

// ─── catalog lookups ──────────────────────────────────────────────────────

function findEntry(slug) {
  const direct = lookupEntry(slug);
  if (direct) return direct;
  // Superseded slugs (e.g. the seven landing sections merged into
  // landing-sections, UX wave U3) resolve through manifest.aliases.
  const alias = manifest.aliases?.[slug];
  if (alias) {
    const found = lookupEntry(alias);
    if (found) {
      console.error(kleur.yellow(`"${slug}" is superseded by "${alias}" — using ${alias}.`));
      return found;
    }
  }
  return null;
}

function lookupEntry(slug) {
  for (const kind of KINDS) {
    const list = manifest[kind + "s"] ?? [];
    const e = list.find((x) => x.slug === slug);
    if (e) return { kind, entry: e };
  }
  return null;
}

function findSkill(slug) {
  return skillsInventory.skills.find((s) => s.slug === slug) ?? null;
}

// ─── list / info ──────────────────────────────────────────────────────────

function runList([filter]) {
  const groups = filter
    ? [filter]
    : ["slices", "layouts", "recipes", "features", "skills"];
  for (const g of groups) {
    if (g === "skills") {
      console.log(`\n${kleur.bold("SKILLS")} ${kleur.dim(`(${skillsInventory.skills.length})`)}\n`);
      for (const s of skillsInventory.skills) {
        console.log(`  ${kleur.cyan(s.slug.padEnd(28))} ${kleur.dim((s.category ?? "").padEnd(12))} ${s.title}`);
      }
      continue;
    }
    const list = manifest[g];
    if (!list || list.length === 0) continue;
    console.log(`\n${kleur.bold(g.toUpperCase())} ${kleur.dim(`(${list.length})`)}\n`);
    for (const t of list) {
      const cat = (t.category ?? t.source ?? "").padEnd(20).slice(0, 20);
      console.log(`  ${kleur.cyan(t.slug.padEnd(30))} ${kleur.dim(cat)} ${t.title}`);
    }
  }
  console.log(`\nRun ${kleur.cyan("info <slug>")} for detail, ${kleur.cyan("add <slug>")} or ${kleur.cyan("add-skill <slug>")} to install.\n`);
}

function runInfo([slug]) {
  if (!slug) throw new Error("Usage: rahman-resources info <slug>");
  const skill = findSkill(slug);
  if (skill) {
    console.log(`
${kleur.bold(skill.title)}  ${kleur.dim("[skill]")}  ${kleur.dim(skill.category)}

${skill.description}

${kleur.bold("Source:")}  ${skill.source}/${skill.path}
${kleur.bold("Install:")} ${kleur.cyan(`npx rahman-resources add-skill ${skill.slug}`)}
`);
    return;
  }
  const found = findEntry(slug);
  if (!found) throw new Error(`Slug not found: ${slug}. Run 'list' to see all.`);
  const { kind, entry: t } = found;

  console.log(`
${kleur.bold(t.title)}  ${kleur.dim(`[${kind}]`)}  ${kleur.dim(t.category ?? "")}

${t.description}
`);
  if (kind === "layout") {
    console.log(`${kleur.bold("Pulls:")}`);
    console.log(t.pullPaths.map((p) => `  · ${p}`).join("\n") || "  (none)");
    if (t.dependencies?.length) {
      console.log(`\n${kleur.bold("Dependencies:")}`);
      console.log(t.dependencies.map((d) => `  · ${d}`).join("\n"));
    }
  } else if (kind === "feature") {
    console.log(`${kleur.bold("Install:")}\n  ${t.install}`);
    if (t.npmPackages?.length) {
      console.log(`\n${kleur.bold("npm packages:")}`);
      console.log(t.npmPackages.map((d) => `  · ${d}`).join("\n"));
    }
  } else if (kind === "recipe") {
    console.log(`${kleur.bold("Files:")}`);
    console.log(t.files.map((f) => `  · ${f}`).join("\n"));
  } else if (kind === "slice") {
    console.log(`${kleur.bold("Pulls:")}`);
    console.log(`  · ${t.slicePath}`);
    for (const cp of t.convexPaths ?? []) console.log(`  · ${cp}`);
    if (t.npm?.length) console.log(`\n${kleur.bold("npm:")}\n  ${t.npm.join(" ")}`);
    if (t.shadcn?.length) console.log(`\n${kleur.bold("shadcn:")}\n  ${t.shadcn.join(" ")}`);
    if (t.env?.length) {
      console.log(`\n${kleur.bold("env:")}`);
      for (const e of t.env) console.log(`  · ${e.name} ${kleur.dim(`(${e.scope})`)}${e.required === false ? kleur.dim(" optional") : ""}`);
    }
    if (t.peers?.length) {
      console.log(`\n${kleur.bold("peers:")}`);
      for (const p of t.peers) console.log(`  · ${p.slug} ${p.range}`);
    }
    if (t.providers?.length) console.log(`\n${kleur.bold("providers:")} ${t.providers.join(", ")}`);
    console.log(`\n${kleur.bold("Install:")} ${kleur.cyan(`npx rahman-resources add ${t.slug}`)}`);
  }
  if (t.docsUrl) console.log(`\n${kleur.dim(`Docs: ${t.docsUrl}`)}`);
  console.log(`${kleur.dim(`Source: ${t.source ?? "—"}`)}\n`);
}

// ─── starter copy ─────────────────────────────────────────────────────────

const STARTER_RENAME_PAIRS = [
  ["_package", "package"],
  ["_gitignore", ".gitignore"],
  ["_env", ".env"],
  ["_README", "README"],
];

function renameStarterFile(name) {
  for (const pair of STARTER_RENAME_PAIRS) {
    const f = pair[0];
    const t = pair[1];
    if (name === f || name.startsWith(f + ".")) return t + name.slice(f.length);
  }
  return name;
}

function assertNoDestinationSymlink(destPath) {
  const stat = lstatSync(destPath, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) {
    throw new Error(`Refusing destination symlink: ${destPath}`);
  }
}

export function copyStarterTree(src, dest, appName, slug) {
  assertNoDestinationSymlink(dest);
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const sFull = path.join(src, entry);
    const dEntry = renameStarterFile(entry);
    const dFull = path.join(dest, dEntry);
    const stat = lstatSync(sFull);
    if (stat.isSymbolicLink()) {
      throw new Error(`Refusing source symlink: ${sFull}`);
    }
    if (stat.isDirectory()) {
      copyStarterTree(sFull, dFull, appName, slug);
    } else if (stat.isFile()) {
      assertNoDestinationSymlink(dFull);
      let body = readFileSync(sFull, "utf8");
      body = body.replaceAll("__APP_NAME__", appName).replaceAll("__APP_SLUG__", slug);
      writeFileSync(dFull, body);
    } else {
      throw new Error(`Refusing non-regular starter entry: ${sFull}`);
    }
  }
}

// ─── init ─────────────────────────────────────────────────────────────────

async function runInit(rest) {
  const { positional, flags } = parseFlags(rest);
  const [appName] = positional;
  if (!appName || appName.startsWith("-")) {
    throw new Error("Usage: rahman-resources init <app-name> [--framework react-next|sveltekit] [--package-manager npm|bun]");
  }
  const slug = appName.replace(/[^a-z0-9-_]/gi, "-").toLowerCase();
  const target = path.resolve(process.cwd(), appName);
  if (existsSync(target)) throw new Error(`Directory already exists: ${target}`);

  const features = csv(flags.features);
  const skills = csv(flags.skills);
  const template = typeof flags.template === "string" ? flags.template : null;
  const framework = normalizeInitFramework(flags.framework);
  const pm = normalizePackageManager(flags["package-manager"]) ?? "npm";
  const svelte = framework === "sveltekit";

  if (template && !findEntry(template)) throw new Error(`Unknown template: ${template}. Run 'list layouts' to see available.`);
  for (const skill of skills) if (!findSkill(skill)) throw new Error(`Unknown skill: ${skill}. Run 'list skills' to see available.`);
  for (const feature of features) if (!findEntry(feature)) throw new Error(`Unknown feature: ${feature}. Run 'list features' to see available.`);

  if (svelte && template) {
    throw new Error(`Full-app templates are currently Next.js-only. Use 'rr init ${appName} --framework sveltekit' for the SvelteKit base, then add active slices with '--framework sveltekit'.`);
  }
  if (svelte && features.length) {
    throw new Error("Legacy --features scaffold additions are Next.js-only. Use the canonical slice catalog with 'rr add <slug> --framework sveltekit'.");
  }
  if (svelte && (flags["with-shadcn-reinit"] || flags["with-shadcn-all"])) {
    throw new Error("--with-shadcn-* flags target the React shadcn/ui starter and are not used by the native SvelteKit base.");
  }

  const label = svelte ? "SvelteKit 2 + Svelte 5 + Tailwind 4 + Convex" : "Next 16 + React 19 + Tailwind 4 + Convex + shadcn";
  console.log(kleur.bold(`\n→ Scaffolding ${kleur.cyan(slug)} (${label}; ${pm})\n`));

  const starter = path.join(__dirname, svelte ? "../lib/starter-svelte" : "../lib/starter");
  if (!existsSync(starter)) throw new Error(`Starter not found at ${starter}`);
  process.stdout.write(`  copying starter ... `);
  copyStarterTree(starter, target, appName, slug);
  console.log(kleur.green("ok"));

  const skipInstall = !!flags["no-install"];
  const reinitShadcn = !!flags["with-shadcn-reinit"];
  if (!skipInstall) {
    const spec = installAllSpec(pm);
    console.log(kleur.bold(`\n→ Installing dependencies via ${kleur.cyan(pm)}\n`));
    try { await runShell(spec.cmd, spec.args, target); }
    catch (err) { console.log(kleur.yellow(`  ⚠ ${pm} install failed (${err.message}). You can rerun manually.`)); }
  } else {
    console.log(kleur.dim(`\n  (skipping dependency install — --no-install)`));
  }

  if (!svelte && reinitShadcn && !skipInstall) {
    console.log(kleur.bold(`\n→ Re-running shadcn init (--with-shadcn-reinit)\n`));
    try {
      const cjPath = path.join(target, "components.json");
      if (existsSync(cjPath)) writeFileSync(cjPath + ".bak", readFileSync(cjPath, "utf8"));
      await runPackageExecutor(pm, "shadcn@latest", ["init", "--yes", "--defaults"], target);
    } catch (err) { console.log(kleur.yellow(`  ⚠ shadcn init failed (${err.message}). Continuing.`)); }
  } else if (!svelte && !skipInstall) {
    console.log(kleur.dim(`\n  (skipping shadcn init — starter already pre-configured. Pass --with-shadcn-reinit to force re-init.)`));
  }

  process.stdout.write(`\n  post-init restructure ... `);
  const post = runPostInit(target, {
    template, features, skills,
    framework: svelte ? "sveltekit" : "next-16",
    packageManager: pm,
  });
  console.log(kleur.green("ok"));
  for (const c of post.changed) console.log(`    ${kleur.green("+")} ${c}`);
  for (const item of post.skipped) console.log(`    ${kleur.dim("-")} ${kleur.dim(item)}`);

  if (template) {
    console.log(kleur.bold(`\n→ Pulling template ${kleur.cyan(template)}\n`));
    const t = findEntry(template).entry;
    for (const pullPath of t.pullPaths ?? []) {
      const dest = path.join(target, pullPath);
      process.stdout.write(`  ${kleur.dim(pullPath)} ... `);
      await pull(pullPath, dest);
      console.log(kleur.green("ok"));
    }
    if (!skipInstall) await maybeRunShadcnAdd(t, target, !!flags["with-shadcn-all"], pm);
    else console.log(kleur.dim(`\n  (skipping shadcn add — --no-install)`));
    const placeholder = path.join(target, "app", "page.tsx");
    if (existsSync(placeholder)) { try { rmSync(placeholder); console.log(`  ${kleur.dim("removed placeholder")} app/page.tsx`); } catch {} }
  }

  await runOfflineConvexCodegen(target, pm, skipInstall);

  if (skills.length) {
    console.log(kleur.bold(`\n→ Pulling ${skills.length} Claude skill(s)\n`));
    for (const skill of skills) await installSkill(skill, target);
  }

  console.log(`\n${kleur.green("✓")} Done. ${kleur.bold(slug)} scaffolded.\n`);
  console.log(`${kleur.bold("Next:")}`);
  console.log(`  cd ${appName}`);
  if (svelte) console.log(`  cp .env.example .env          ${kleur.dim("# fill PUBLIC_CONVEX_URL when needed")}`);
  else console.log(`  cp .env.example .env.local   ${kleur.dim("# fill NEXT_PUBLIC_CONVEX_URL")}`);
  if (skipInstall) {
    const spec = installAllSpec(pm);
    console.log(`  ${[spec.cmd, ...spec.args].join(" ")}`);
  }
  console.log(`  ${packageExecutor(pm)} convex dev --once ${kleur.dim("# generates convex/_generated")}`);
  if (svelte) console.log(`  ${runScriptText(pm, "check")} ${kleur.dim("# Svelte + TypeScript diagnostics")}`);
  console.log(`  ${runScriptText(pm, "dev")}\n`);
}

// Spawn a child process inheriting stdio, resolves on exit 0.
function runShell(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const ps = spawn(cmd, args, { cwd, stdio: "inherit", shell: true });
    ps.on("error", reject);
    ps.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

// ─── add (template / feature / recipe) ────────────────────────────────────

async function runAdd(rest) {
  const { positional, flags } = parseFlags(rest);
  const [slug, ...restPos] = positional;
  if (!slug) {
    console.error(kleur.red("Missing slug."));
    printHelp();
    process.exit(1);
  }
  const found = findEntry(slug);
  if (!found) throw new Error(`"${slug}" not found. Run ${kleur.cyan("npx rahman-resources list")}.`);
  const { kind, entry } = found;

  // Variant disambiguation: a 2nd positional is a variant iff the slice
  // declares it (shadcn-style). `--variant` wins; anything else is the target
  // dir. Non-variant slices have empty `variantIds`, so positional[1] stays
  // the target exactly as before → byte-for-byte back-compat.
  const variantIds = (entry.variants?.items ?? []).map((v) => v.id);
  let variant = typeof flags.variant === "string" ? flags.variant : undefined;
  const framework = typeof flags.framework === "string" ? flags.framework : undefined;
  const packageManager = typeof flags["package-manager"] === "string" ? flags["package-manager"] : undefined;
  let targetArg = typeof flags.target === "string" ? flags.target : ".";
  for (const p of restPos) {
    if (!variant && variantIds.includes(p)) variant = p;
    else if (targetArg === ".") targetArg = p;
  }
  if (variant && !variantIds.includes(variant)) {
    console.error(kleur.red(`"${slug}" has no variant "${variant}". Available: ${variantIds.join(", ") || "(none — this slice has no variants)"}`));
    process.exit(1);
  }
  const target = path.resolve(process.cwd(), targetArg);

  if (flags["dry-run"] && kind !== "slice") {
    throw new Error("The add --dry-run option supports slices only.");
  }
  checkMetadata(path.join(target, "rr.json"));
  if (kind === "slice" && entry.env?.length && !flags["dry-run"]) {
    checkMetadata(path.join(target, ".env.example"));
  }

  // ── Pre-flight compose check (Phase B). Skipped with --force. ───────────
  // Only run when the target has an rr.json — fresh dirs / non-rr consumers
  // have no state to check against.
  if (!flags.force && existsSync(path.join(target, "rr.json"))) {
    try {
      const repoRoot = findRepoRoot(__dirname);
      const { result } = await composePreflight(slug, repoRoot, target, { strict: !!flags.strict });
      const blockers = result.conflicts.filter((c) => c.severity === "blocker");
      if (blockers.length > 0) {
        console.error(kleur.red(`\n✖ compose pre-flight blocked "${slug}".`));
        for (const line of result.proof) {
          const colored = line.startsWith("+ ")
            ? kleur.green(line)
            : line.startsWith("- ")
              ? kleur.red(line)
              : line;
          console.error("  " + colored);
        }
        for (const b of blockers) {
          console.error(
            "  " + kleur.red(`[${b.type}]`) + "  " + b.detail,
          );
        }
        console.error(
          kleur.dim(`\n  Pass --force to skip this check.\n`),
        );
        process.exit(1);
      }
    } catch (err) {
      // Pre-flight failure (e.g. tsx not available) shouldn't break legacy
      // add flow — warn but proceed.
      console.error(
        kleur.yellow(
          `  ⚠ compose pre-flight skipped (${err.message ?? err}).`,
        ),
      );
    }
  } else if (flags.force) {
    console.log(kleur.yellow(`  ⚠ --force: skipping compose pre-flight.`));
  }

  if (kind === "slice") {
    console.log(
      kleur.bold(`\n→ Adding slice ${kleur.cyan(entry.slug)}${variant ? kleur.magenta(`:${variant}`) : ""} `) +
      kleur.dim(`[SLICE — drop-in feature]`) +
      kleur.bold(` to ${kleur.dim(target)}\n`),
    );
    await runLift([
      `rahman:${entry.slug}`,
      ...(targetArg !== "." ? ["--target", targetArg] : []),
      ...(variant ? ["--variant", variant] : []),
      ...(framework ? ["--framework", framework] : []),
      ...(packageManager ? ["--package-manager", packageManager] : []),
      ...(flags["dry-run"] ? ["--dry-run"] : []),
      ...(flags["no-install"] ? ["--no-install"] : []),
      ...(flags["replace-files"] === true ? ["--replace-files"] : []),
    ]);
    if (flags["dry-run"]) return;
    // Augment consumer .env.example with this slice's env requirements.
    // Idempotent — re-running `add` does not duplicate entries.
    try {
      augmentConsumerEnv(entry, target, framework ?? readProjectFramework(target));
    } catch (err) {
      console.error(kleur.yellow(`  ⚠ env augment skipped: ${err.message ?? err}`));
    }
    return;
  }
  if (kind === "layout") return addLayout(entry, target, targetArg, flags);
  if (kind === "feature") return addFeature(entry, target, targetArg, flags);
  if (kind === "recipe") return addRecipe(entry);
}

/**
 * `update <slug> [target] [--dry-run]` — re-pull a slice from the kitab into
 * an existing consumer directory. Use after `@rahman/shared` bumps or when
 * the source slice has shipped patches. `--dry-run` previews changes via
 * `runLift`'s built-in diff.
 *
 * For slices only (not layouts/features/recipes — those use `add`).
 */
async function runUpdate(rest) {
  // Bidirectional sync via 3-way merge engine (Phase D). The legacy
  // direct Git re-pull path is reachable via `update --legacy <slug>` for
  // back-compat with older docs that piggybacked on `runLift`.
  const { positional, flags } = parseFlags(rest);
  if (flags.legacy) {
    const [slug, positionalTarget] = positional;
    if (positional.length > 2 || (flags.target && positionalTarget)) {
      throw new Error("Specify one legacy update target.");
    }
    const values = ["target", "framework", "variant", "package-manager"];
    for (const key of Object.keys(flags)) {
      if (values.includes(key)) {
        if (typeof flags[key] !== "string" || !flags[key].trim()) throw new Error("Missing --" + key + " value.");
      } else if (!["legacy", "dry-run", "no-install", "replace-files"].includes(key)) {
        throw new Error("Unsupported legacy update option: --" + key);
      }
    }
    const targetArg = flags.target ?? positionalTarget ?? ".";
    if (!slug) {
      console.error(kleur.red("Missing slug. Usage: rahman-resources update <slug> [--apply] [--json]"));
      process.exit(1);
    }
    const found = findEntry(slug);
    if (!found) throw new Error(`"${slug}" not found. Run ${kleur.cyan("npx rahman-resources list slices")}.`);
    const { kind, entry } = found;
    if (kind !== "slice") {
      console.error(kleur.red(`update --legacy only supported for slices. "${slug}" is a ${kind}.`));
      process.exit(1);
    }
    console.log(kleur.bold(`\n→ (legacy) Re-pulling ${kleur.cyan(entry.slug)} into ${kleur.dim(targetArg)}\n`));
    if (flags.variant && !(entry.variants?.items ?? []).some(v => v.id === flags.variant)) {
      throw new Error("Unknown legacy update variant.");
    }
    const liftArgs = [`rahman:${entry.slug}`, "--target", targetArg];
    for (const key of ["framework", "variant", "package-manager"]) {
      if (flags[key]) liftArgs.push("--" + key, flags[key]);
    }
    for (const key of ["dry-run", "no-install", "replace-files"]) {
      if (flags[key] === true) liftArgs.push("--" + key);
    }
    return runLift(liftArgs);
  }
  return runUpdate3Way(rest);
}

async function addLayout(t, target, targetArg, flags = {}) {
  console.log(
    kleur.bold(`\n→ Installing ${kleur.cyan(t.title)} `) +
    kleur.dim(`[TEMPLATE — full-app scaffold]`) +
    kleur.bold(` into ${kleur.dim(target)}\n`),
  );
  if (!t.pullPaths || t.pullPaths.length === 0) {
    throw new Error(`Layout "${t.slug}" has no valid pullPaths in manifest.`);
  }
  const at = typeof flags.at === "string" ? flags.at : "root";
  if (!["root", "preview"].includes(at)) {
    throw new Error(`--at must be "root" or "preview" (got "${at}").`);
  }
  if (at === "preview") {
    console.log(
      kleur.yellow(
        `  ⚠ --at preview: routes stay under /preview/${t.slug}/* (sandbox).\n` +
        `    For a production-ready install, omit --at or pass --at root.\n`,
      ),
    );
  }

  for (const p of t.pullPaths) {
    const dest = path.join(target, p);
    process.stdout.write(`  pulling ${kleur.dim(p)} ... `);
    await pull(p, dest);
    console.log(kleur.green("ok"));
  }

  if (t.dependencies?.length) {
    const pm = detectPM(target, flags["package-manager"]);
    console.log(kleur.bold(`\n→ Installing dependencies via ${kleur.cyan(pm)}\n`));
    if (!hasPackageJson(target)) {
      console.log(kleur.yellow(`  ${target}/package.json not found — skipping install.`));
      console.log(kleur.dim(`  Run later: cd ${targetArg} && ${pm} ${pm === "npm" ? "install" : "add"} ${t.dependencies.join(" ")}`));
    } else {
      await runPM(pm, t.dependencies, target);
    }
  }

  await maybeRunShadcnAdd(t, target, !!flags["with-shadcn-all"], flags["package-manager"]);

  if (at === "root") {
    promoteToRoot(t, target);
  }

  if (rrExists(target)) {
    const rr = readRr(target);
    rr.template = { slug: t.slug, version: "main" };
    writeRr(rr, target);
  }

  console.log(`\n${kleur.green("✓")} Done. ${kleur.bold(t.title)} installed.`);
  if (t.agentRecipe) console.log(`\n${kleur.bold("Next:")}\n${indent(t.agentRecipe, 2)}\n`);
}

// ─── offline convex codegen ───────────────────────────────────────────────
//
// Self-hosted deploys (Dokploy etc) can't run codegen inside Docker because
// they have no Convex auth context. Postmortem 1.2: the workaround is to
// generate types locally with a dummy admin key + typecheck disabled, then
// commit `convex/_generated/` so the Docker build can typecheck against it.
async function runOfflineConvexCodegen(target, pm = detectPM(target), skipInstall = false) {
  const convexDir = path.join(target, "convex");
  if (!existsSync(convexDir)) return;
  if (hasConvexGenerated(convexDir)) {
    console.log(kleur.dim(`\n  (convex/_generated already present — skipping codegen)`));
    return;
  }
  if (!skipInstall) {
    console.log(kleur.bold(`\n→ Generating convex/_generated (offline)\n`));
    try {
      await new Promise((resolve, reject) => {
        const executor = packageExecutorParts(pm);
        const ps = spawn(
          executor.cmd,
          [...executor.args, "convex", "codegen", "--typecheck=disable"],
          {
            cwd: target,
            stdio: "inherit",
            shell: true,
            env: {
              ...process.env,
              CONVEX_SELF_HOSTED_URL: "http://localhost:3210",
              CONVEX_SELF_HOSTED_ADMIN_KEY: "x|x",
            },
          },
        );
        ps.on("error", reject);
        ps.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`convex codegen exited ${code}`))));
      });
    } catch (err) {
      if (hasConvexGenerated(convexDir)) {
        console.log(kleur.dim(`  convex/_generated emitted; deployment-state sync was unavailable (${err.message}). Continuing with local types.`));
        return;
      }
      console.log(kleur.yellow(`  ⚠ codegen failed (${err.message}).`));
    }
  }
  if (hasConvexGenerated(convexDir)) return;
  const written = writeConvexFallback(convexDir);
  if (written.length) {
    console.log(kleur.yellow(`  ⚠ convex/_generated stubs written (types only). Run 'npx convex dev' to generate the real ones.`));
  }
}

// ─── shadcn auto-add ──────────────────────────────────────────────────────

async function maybeRunShadcnAdd(t, target, all, pmOverride) {
  const pm = detectPM(target, pmOverride);
  if (!hasPackageJson(target)) {
    console.log(kleur.dim(`\n  (skipping shadcn add — no package.json in target)`));
    return;
  }
  const componentsJson = path.join(target, "components.json");
  if (!existsSync(componentsJson)) {
    console.log(kleur.yellow(`\n  ⚠ components.json missing — initialize your shadcn host first, then re-add.`));
    return;
  }
  const list = all ? ["--all"] : (t.shadcnComponents ?? []);
  if (list.length === 0) {
    console.log(kleur.dim(`\n  (skipping shadcn add — no shadcnComponents declared for ${t.slug})`));
    return;
  }
  console.log(kleur.bold(`\n→ Installing shadcn components ${all ? "(--all)" : `(${list.length})`}\n`));
  console.log(kleur.dim(`  ${list.join(" ")}\n`));
  try {
    await runPackageExecutor(pm, "shadcn@latest", ["add", ...list, "--yes"], target);
  } catch (err) {
    console.log(kleur.yellow(`  ⚠ shadcn add failed (${err.message}). Run manually: ${packageExecutor(pm)} shadcn@latest add ${list.join(" ")}`));
  }
}

// ─── promote-to-root: move template files out of app/preview/<slug>/ into
//      app/(public)/ + app/admin/, then rewrite hardcoded /preview/<slug>
//      path constants in nav-config / robots / sitemap / site-config. ────────

function promoteToRoot(t, target) {
  const previewDir = path.join(target, "app", "preview", t.slug);
  if (!existsSync(previewDir)) {
    console.log(kleur.dim(`\n  (--at root: ${previewDir} not found — skipping promote)`));
    return;
  }
  console.log(kleur.bold(`\n→ Promoting to app/(public)/ + app/admin/ (--at root)\n`));

  const publicSrc = path.join(previewDir, "public");
  const adminSrc = path.join(previewDir, "admin");
  const publicDest = path.join(target, "app", "(public)");
  const adminDest = path.join(target, "app", "admin");

  if (existsSync(publicSrc)) {
    mvTree(publicSrc, publicDest);
    console.log(`  ${kleur.green("+")} app/(public)/`);
  }
  if (existsSync(adminSrc)) {
    mvTree(adminSrc, adminDest);
    console.log(`  ${kleur.green("+")} app/admin/`);
  }
  // Move robots/sitemap/og from app/preview/<slug>/ to app/
  for (const stub of ["robots.ts", "sitemap.ts", "opengraph-image.tsx"]) {
    const src = path.join(previewDir, stub);
    if (existsSync(src)) {
      const dest = path.join(target, "app", stub);
      writeFileSync(dest, readFileSync(src, "utf8"));
      console.log(`  ${kleur.green("+")} app/${stub}`);
    }
  }

  rewritePreviewPaths(target, t.slug);

  // Best-effort cleanup of now-empty preview dir
  try { rmSync(previewDir, { recursive: true, force: true }); } catch {}
}

function mvTree(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const sFull = path.join(src, entry);
    const dFull = path.join(dest, entry);
    const stat = statSync(sFull);
    if (stat.isDirectory()) {
      mvTree(sFull, dFull);
    } else {
      writeFileSync(dFull, readFileSync(sFull, "utf8"));
    }
  }
}

// Rewrite hardcoded /preview/<slug>/{public,admin} → "" / "/admin" in known files
// (nav-config, robots, sitemap, site-config, plus any *Page.tsx that hardcodes them).
function rewritePreviewPaths(target, slug) {
  const previewBase = `/preview/${slug}`;
  const candidates = [
    path.join(target, "app", "robots.ts"),
    path.join(target, "app", "sitemap.ts"),
  ];
  // also components/templates/<base>/shared/{site-config,nav-config}.ts
  const tplShared = path.join(target, "components", "templates");
  if (existsSync(tplShared)) {
    for (const baseDir of readdirSync(tplShared)) {
      const sharedDir = path.join(tplShared, baseDir, "shared");
      if (!existsSync(sharedDir)) continue;
      for (const f of ["site-config.ts", "nav-config.ts"]) {
        const p = path.join(sharedDir, f);
        if (existsSync(p)) candidates.push(p);
      }
    }
  }
  for (const f of candidates) {
    if (!existsSync(f)) continue;
    const before = readFileSync(f, "utf8");
    const after = before
      .replaceAll(`${previewBase}/public`, "")
      .replaceAll(`${previewBase}/admin`, "/admin")
      .replaceAll(previewBase, "");
    if (after !== before) {
      writeFileSync(f, after);
      console.log(`  ${kleur.dim("rewrote")} ${path.relative(target, f)}`);
    }
  }
}

async function addFeature(t, target, targetArg, flags = {}) {
  console.log(
    kleur.bold(`\n→ Adding feature ${kleur.cyan(t.title)} `) +
    kleur.dim(`[SLICE — drop-in feature]`) +
    kleur.bold(` to ${kleur.dim(target)}\n`),
  );
  if (!t.npmPackages || t.npmPackages.length === 0) {
    console.log(kleur.dim(`  No npm packages to install (${t.install}).`));
  } else {
    const pm = detectPM(target, flags["package-manager"]);
    if (!hasPackageJson(target)) {
      console.log(kleur.yellow(`  ${target}/package.json not found — skipping install.`));
      console.log(kleur.dim(`  Run later: cd ${targetArg} && ${pm} ${pm === "npm" ? "install" : "add"} ${t.npmPackages.join(" ")}`));
    } else {
      console.log(kleur.dim(`  via ${pm}: ${t.npmPackages.join(" ")}\n`));
      await runPM(pm, t.npmPackages, target);
    }
  }

  if (rrExists(target)) {
    const rr = readRr(target);
    rrAddFeature(rr, t.slug);
    writeRr(rr, target);
    console.log(kleur.dim(`  rr.json: features += ${t.slug}`));
  }

  console.log(`\n${kleur.green("✓")} Feature added: ${kleur.bold(t.title)}`);
  if (t.exampleCode) console.log(`\n${kleur.bold("Example:")}\n${indent(t.exampleCode, 2)}`);
  if (t.agentRecipe) console.log(`\n${kleur.bold("Wire-up:")}\n${indent(t.agentRecipe, 2)}\n`);
  if (t.docsUrl) console.log(`\n${kleur.dim(`Docs: ${t.docsUrl}`)}\n`);
}

function addRecipe(t) {
  console.log(`\n${kleur.bold(t.title)} ${kleur.dim("(recipe — manual port)")}\n`);
  console.log(t.description);
  console.log(`\n${kleur.bold("Source:")} ${t.source}`);
  console.log(`\n${kleur.bold("Files to port:")}`);
  console.log(t.files.map((f) => `  · ${f}`).join("\n"));
  if (t.exampleCode) console.log(`\n${kleur.bold("Example:")}\n${indent(t.exampleCode, 2)}`);
  if (t.agentRecipe) console.log(`\n${kleur.bold("Wire-up:")}\n${indent(t.agentRecipe, 2)}\n`);
  console.log(kleur.dim(`\n(Recipes are educational patterns — copy from source repo into your project manually.)\n`));
}

// ─── add-skill ────────────────────────────────────────────────────────────

async function runAddSkill(rest) {
  const { positional, flags } = parseFlags(rest);
  const [slug, dir] = positional;
  if (positional.length > 2 || (dir && flags.target) || flags.target === true ||
      Object.keys(flags).some(key => key !== "target")) {
    throw new Error("Specify a skill slug and a single target directory.");
  }
  const targetArg = flags.target ?? dir ?? ".";
  if (!slug) throw new Error("Usage: rahman-resources add-skill <slug>");
  const skill = findSkill(slug);
  if (!skill) throw new Error(`Unknown skill: ${slug}. Run 'list skills' to see available.`);
  const target = path.resolve(process.cwd(), targetArg);
  checkMetadata(path.join(target, "rr.json"));
  await installSkill(slug, target);

  if (rrExists(target)) {
    const rr = readRr(target);
    rrAddSkill(rr, slug, skill.source);
    writeRr(rr, target);
    console.log(kleur.dim(`  rr.json: skills += ${slug}`));
  }

  console.log(`\n${kleur.green("✓")} Skill installed: ${kleur.bold(skill.title)}`);
  console.log(kleur.dim(`  Location: .claude/skills/${slug}/`));
}

async function installSkill(slug, target) {
  const skill = findSkill(slug);
  if (!skill) throw new Error(`Unknown skill: ${slug}`);
  const dest = path.join(target, ".claude", "skills", slug);
  process.stdout.write(`  ${kleur.cyan(slug.padEnd(20))} ${kleur.dim(`→ .claude/skills/${slug}/`)} ... `);
  if (skill.source === "anthropics") {
    const source = `${SKILLS_REPO}/${skill.path}`;
    await cloneWithRetry(
      () => fetchGitSource(source, dest, { repoUrlOverride: process.env.RR_SKILLS_REPO_URL || undefined }),
      source,
    );
  } else if (skill.source === "rahman") {
    // Future: ship rahman-authored skills inside this repo. For now, scaffold a stub.
    const data = Buffer.from(`---\nname: ${skill.slug}\ndescription: ${skill.description}\n---\n\n# ${skill.title}\n\nStub — to be filled by rahman-resources kitab.\n`);
    writeSubtree(dest, [{ relPath: "SKILL.md", data, mode: "100644" }]);
  } else {
    throw new Error(`Unsupported skill source: ${skill.source}`);
  }
  console.log(kleur.green("ok"));
}

// ─── doctor ───────────────────────────────────────────────────────────────

function runDoctor(rest = []) {
  const target = process.cwd();
  if (!rrExists(target)) {
    console.log(kleur.yellow("⚠ No rr.json found in cwd. Run 'rahman-resources init <app>' first."));
    process.exit(1);
  }
  const rr = readRr(target);
  const issues = validateRr(rr);
  const sliceCheck = rest.includes("--slices");

  if (issues.length > 0) {
    console.log(kleur.red(`✖ rr.json has ${issues.length} issue(s):`));
    for (const i of issues) console.log(`  · ${i}`);
    process.exit(1);
  }

  console.log(kleur.green("✓ rr.json is valid."));
  console.log(`  template:  ${kleur.cyan(rr.template?.slug ?? "(none)")}`);
  console.log(`  features:  ${kleur.cyan(rr.features?.length ?? 0)}`);
  console.log(`  slices:    ${kleur.cyan(rr.slices?.length ?? 0)}`);
  console.log(`  skills:    ${kleur.cyan(rr.skills?.length ?? 0)}`);

  if (sliceCheck) doctorSlices(target, rr);
}

function doctorSlices(target, rr) {
  console.log(kleur.bold(`\n→ Slice composition check\n`));
  const installed = rr.slices ?? [];
  if (installed.length === 0) {
    console.log(kleur.dim("  (no slices installed — nothing to check)"));
    return;
  }

  const errors = [];
  const warnings = [];
  const sliceMap = new Map((manifest.slices ?? []).map((s) => [s.slug, s]));
  const present = new Set(installed.map((s) => s.slug));

  for (const inst of installed) {
    const def = sliceMap.get(inst.slug);
    if (!def) {
      warnings.push(`${inst.slug}: not in kitab manifest (custom slice — skipping peer check)`);
      continue;
    }

    // 1. Slice path exists locally
    const slicePath = path.join(target, def.slicePath);
    if (!existsSync(slicePath)) {
      errors.push(`${inst.slug}: missing on disk at ${def.slicePath}`);
    }
    const sliceJsonPath = path.join(slicePath, "slice.json");
    if (existsSync(slicePath) && !existsSync(sliceJsonPath)) {
      errors.push(`${inst.slug}: slice.json missing at ${def.slicePath}/slice.json`);
    }

    // 2. Convex paths exist locally (when declared)
    for (const cp of def.convexPaths ?? []) {
      const cpAbs = path.join(target, cp);
      if (!existsSync(cpAbs)) {
        warnings.push(`${inst.slug}: convex path missing at ${cp} (lift again with 'npx rr add ${inst.slug}')`);
      }
    }

    // 3. Peers transitively present
    for (const peer of def.peers ?? []) {
      if (!present.has(peer.slug)) {
        errors.push(`${inst.slug} requires peer ${peer.slug} ${peer.range} — not installed`);
      }
    }
  }

  // 4. Convex table-name collision across installed slices
  const tableOwners = new Map();
  for (const inst of installed) {
    const def = sliceMap.get(inst.slug);
    if (!def) continue;
    for (const cp of def.convexPaths ?? []) {
      const schemaFile = path.join(target, cp, "schema.ts");
      if (!existsSync(schemaFile)) continue;
      const body = readFileSync(schemaFile, "utf8");
      const matches = [...body.matchAll(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*defineTable\(/gm)];
      for (const m of matches) {
        const tName = m[1];
        if (tableOwners.has(tName)) {
          errors.push(`convex table "${tName}" declared by both ${tableOwners.get(tName)} and ${inst.slug}`);
        } else {
          tableOwners.set(tName, inst.slug);
        }
      }
    }
  }

  if (warnings.length > 0) {
    console.log(kleur.yellow(`  ⚠ ${warnings.length} warning(s):`));
    for (const w of warnings) console.log(`    · ${w}`);
  }
  if (errors.length > 0) {
    console.log(kleur.red(`\n  ✖ ${errors.length} error(s):`));
    for (const e of errors) console.log(`    · ${e}`);
    process.exit(1);
  }
  if (errors.length === 0 && warnings.length === 0) {
    console.log(kleur.green(`  ✓ ${installed.length} slice(s) — composition healthy`));
  }
}

function runMcpHint() {
  console.log(`
${kleur.bold("Rahman Resources MCP server")}

Install + wire it into your Claude Code / Cursor config:

${kleur.cyan(`{
  "mcpServers": {
    "rahman-resources": {
      "command": "npx",
      "args": ["-y", "rahman-resources-mcp"]
    }
  }
}`)}

Then in Claude Code: ${kleur.cyan("/mcp")} to see available rr_* tools.
`);
}

// ─── scaffold-slice ───────────────────────────────────────────────────────
//
// Creates a new slice from the kitab's `frontend/slices/_templates/example-feature/`
// reference. Pulls both the frontend half + the convex backend half, then
// rewrites the slug + camelCase identifiers everywhere they appear.

const VALID_CATEGORIES = ["ai", "auth", "data", "payment", "email", "realtime", "storage", "search", "content", "ui", "infra"];

async function runScaffoldSlice(rest) {
  const { positional, flags } = parseFlags(rest);
  const [slug] = positional;
  if (!slug) {
    throw new Error("Usage: rahman-resources scaffold-slice <slug> [--category <cat>] [--target <dir>]");
  }
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) {
    throw new Error(`Slug must be kebab-case (got "${slug}").`);
  }
  const category = typeof flags.category === "string" ? flags.category : "data";
  if (!VALID_CATEGORIES.includes(category)) {
    throw new Error(`--category must be one of: ${VALID_CATEGORIES.join(", ")}`);
  }
  const target = path.resolve(process.cwd(), typeof flags.target === "string" ? flags.target : ".");

  const frontendDest = path.join(target, "frontend", "slices", slug);
  const convexDest = path.join(target, "convex", "features", slug);
  if (existsSync(frontendDest)) {
    throw new Error(`Already exists: ${frontendDest}`);
  }
  if (existsSync(convexDest)) {
    throw new Error(`Already exists: ${convexDest}`);
  }

  console.log(kleur.bold(`\n→ Scaffolding slice ${kleur.cyan(slug)} (${category})\n`));

  process.stdout.write(`  pulling frontend half ... `);
  await pull("frontend/slices/_templates/example-feature", frontendDest);
  console.log(kleur.green("ok"));

  process.stdout.write(`  pulling convex half ... `);
  await pull("convex/features/example-feature", convexDest);
  console.log(kleur.green("ok"));

  process.stdout.write(`  rewriting identifiers ... `);
  rewriteSlugInTree(frontendDest, "example-feature", slug, category);
  rewriteSlugInTree(convexDest, "example-feature", slug, category);
  console.log(kleur.green("ok"));

  console.log(`\n${kleur.green("✓")} Slice ${kleur.bold(slug)} scaffolded.`);
  console.log(`\n${kleur.bold("Next:")}`);
  console.log(`  1. Edit ${kleur.cyan(`frontend/slices/${slug}/slice.json`)} — set description, deps, peers.`);
  console.log(`  2. Replace stub UI in ${kleur.cyan(`frontend/slices/${slug}/{page,components}`)}.`);
  console.log(`  3. Define your backend in ${kleur.cyan(`convex/features/${slug}/{schema,queries,mutations}.ts`)}.`);
  console.log(`  4. Spread tables in ${kleur.cyan(`convex/schema.ts`)}: ${kleur.dim(`...${camelCase(slug)}Tables`)}`);
  console.log(`  5. Run ${kleur.cyan("npm run gen:slices && node packages/cli/scripts/validate-slice.mjs")}.\n`);
}

function camelCase(slug) {
  return slug.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function pascalCase(slug) {
  const cc = camelCase(slug);
  return cc.charAt(0).toUpperCase() + cc.slice(1);
}

function rewriteSlugInTree(dir, fromSlug, toSlug, newCategory) {
  const fromCamel = camelCase(fromSlug);
  const fromPascal = pascalCase(fromSlug);
  const toCamel = camelCase(toSlug);
  const toPascal = pascalCase(toSlug);

  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      rewriteSlugInTree(full, fromSlug, toSlug, newCategory);
      continue;
    }
    let body = readFileSync(full, "utf8");
    const before = body;
    body = body
      .replaceAll(fromSlug, toSlug)
      .replaceAll(fromPascal, toPascal)
      .replaceAll(fromCamel, toCamel);
    // slice.json: also patch category if user passed one
    if (entry === "slice.json" && newCategory) {
      body = body.replace(/"category"\s*:\s*"[^"]*"/, `"category": "${newCategory}"`);
    }
    if (body !== before) writeFileSync(full, body);
  }
}

// ─── lift ─────────────────────────────────────────────────────────────────
//
// `npx rr lift <source>:<path>` pulls a slice tree (and its convex pair, when
// known) from one of three source kinds:
//
//   rahman:<slug>            — kitab manifest entry (uses `slices.ts`)
//   superspace:<sub-path>    — local ~/projects/superspace/<sub-path>
//   github:<owner>/<repo>/<sub-path>  — arbitrary Git subtree
//
// Flags:
//   --target <dir>  — destination project root (default cwd)
//   --dry-run       — show what would be pulled, write nothing

async function runLift(rest) {
  const { positional, flags } = parseFlags(rest);
  const [src] = positional;
  if (!src) {
    throw new Error("Usage: rahman-resources lift <source>:<path> [--target <dir>] [--dry-run]");
  }
  const target = path.resolve(process.cwd(), typeof flags.target === "string" ? flags.target : ".");
  const dryRun = !!flags["dry-run"];
  const variant = typeof flags.variant === "string" ? flags.variant : undefined;
  const framework = typeof flags.framework === "string" ? flags.framework : undefined;
  const packageManager = typeof flags["package-manager"] === "string" ? flags["package-manager"] : undefined;

  const parsed = parseLiftSource(src);
  console.log(kleur.bold(`\n→ Lift ${kleur.cyan(src)}${framework ? kleur.blue(` [${framework}]`) : ""}${variant ? kleur.magenta(` :${variant}`) : ""} ${dryRun ? kleur.yellow("(dry-run)") : ""}\n`));

  if (parsed.kind === "rahman" && !dryRun) checkMetadata(path.join(target, "rr.json"));
  const plan = await resolveLiftPlan(parsed, target, variant, framework);

  for (const step of plan.steps) {
    console.log(`  ${kleur.dim(step.from)} → ${kleur.cyan(step.toRel)}`);
  }
  if (plan.peers.length > 0) {
    console.log(`\n  Peers required:`);
    for (const p of plan.peers) console.log(`    · ${kleur.cyan(p.slug)} ${kleur.dim(p.range)}`);
  }
  if (plan.npm.length > 0) console.log(`\n  npm: ${plan.npm.join(" ")}`);
  if (plan.shadcn.length > 0) console.log(`  shadcn: ${plan.shadcn.join(" ")}`);
  if (plan.env.length > 0) {
    console.log(`\n  env vars to set:`);
    for (const e of plan.env) {
      const envName = publicEnvName(e, plan.framework);
      console.log(`    ${envName}=…  ${kleur.dim(`(${e.scope})`)}`);
    }
  }

  if (dryRun) {
    console.log(`\n${kleur.yellow("dry-run — no changes written.")}\n`);
    return;
  }

  if (parsed.kind === "rahman") {
    const source = REPO + "#" + BRANCH;
    await cloneWithRetry(() => fetchGitPlan({
      source, steps: plan.steps, target,
      repoUrlOverride: process.env.RR_SOURCE_REPO_URL || undefined,
      replaceExisting: flags["replace-files"] === true,
    }), source);
  } else {
    for (const step of plan.steps) {
      if (parsed.kind === "superspace-local") copyLocalTree(step.localFromAbs, step.toAbs);
      else await pullFromRepo(step.githubRepo, step.githubSubPath, "main", target);
    }
  }

  if (!flags["no-install"] && plan.npm.length > 0 && hasPackageJson(target)) {
    const pm = detectPM(target, packageManager);
    console.log(kleur.bold(`\n→ Installing ${plan.npm.length} npm dep(s) via ${kleur.cyan(pm)}\n`));
    await runPM(pm, plan.npm, target);
  }
  if (!flags["no-install"] && plan.shadcn.length > 0 && hasPackageJson(target)) {
    await maybeRunShadcnAdd({ slug: parsed.slug ?? "lifted", shadcnComponents: plan.shadcn }, target, false, packageManager);
  }

  // Register the slice in the consumer's rr.json (if present).
  if (parsed.kind === "rahman" && rrExists(target)) {
    const slice = (manifest.slices ?? []).find((s) => s.slug === parsed.slug);
    if (slice) {
      const rr = readRr(target);
      rrAddSlice(rr, parsed.slug, { version: slice.version, category: slice.category, variant, framework: plan.framework });
      writeRr(rr, target);
      console.log(kleur.dim(`  rr.json: slices += ${parsed.slug}@${slice.version}${variant ? `:${variant}` : ""}`));
    }
  }

  console.log(`\n${kleur.green("✓")} Lift complete.`);
  if (plan.env.length > 0) {
    console.log(`${kleur.bold("Don't forget:")} set the env vars listed above before running.\n`);
  }
}

function parseLiftSource(src) {
  const m = src.match(/^(rahman|superspace|github):(.+)$/);
  if (!m) {
    throw new Error(`lift: source must look like "rahman:<slug>" or "superspace:<path>" or "github:<owner>/<repo>/<path>"`);
  }
  const [, scheme, rest] = m;
  if (scheme === "rahman") {
    return { kind: "rahman", slug: rest };
  }
  if (scheme === "superspace") {
    return { kind: "superspace-local", subPath: rest };
  }
  // github:<owner>/<repo>/<sub-path>
  const gh = rest.match(/^([^/]+)\/([^/]+)\/(.+)$/);
  if (!gh) throw new Error(`lift: github source must be "<owner>/<repo>/<sub-path>"`);
  return { kind: "github", owner: gh[1], repo: gh[2], subPath: gh[3] };
}

function resolveSliceFramework(slice, requested) {
  const declared = slice.frameworks ?? {};
  const frameworks = {
    ...(slice.slicePath ? { "react-next": { path: slice.slicePath } } : {}),
    ...declared,
  };
  const aliases = new Map();
  for (const [name, descriptor] of Object.entries(frameworks)) {
    for (const alias of descriptor.aliases ?? []) aliases.set(alias, name);
  }
  const selected = requested ? (frameworks[requested] ? requested : aliases.get(requested)) : (slice.defaultFramework ?? "react-next");
  if (!selected || !frameworks[selected]) {
    const available = Object.keys(frameworks);
    throw new Error(`Slice "${slice.slug}" does not support framework "${requested ?? slice.defaultFramework}". Available: ${available.join(", ") || "(none)"}`);
  }
  return { name: selected, ...frameworks[selected] };
}

async function resolveLiftPlan(parsed, target, variant, requestedFramework) {
  const steps = [];
  const peers = [];
  const npm = [];
  const shadcn = [];
  const env = [];
  let selectedFramework;

  if (parsed.kind === "rahman") {
    const slice = (manifest.slices ?? []).find((s) => s.slug === parsed.slug);
    if (!slice) {
      throw new Error(`Slice not found in manifest: ${parsed.slug}. Run 'list slices'.`);
    }
    const framework = resolveSliceFramework(slice, requestedFramework);
    selectedFramework = framework.name;
    const slicePath = framework.path;
    // Variant install (shadcn-style): copy only variants/<id>/ (flattened into
    // the slice root so imports resolve at @/features/<slug> exactly like a
    // non-variant slice) + an optional shared/ folder. Without a variant, the
    // whole slice tree is pulled (all variants + the root switcher) unchanged.
    const variants = slice.variants;
    if (variant && variants) {
      if (!(variants.items ?? []).some((v) => v.id === variant)) {
        throw new Error(`Slice "${parsed.slug}" has no variant "${variant}". Available: ${(variants.items ?? []).map((v) => v.id).join(", ")}`);
      }
      steps.push({
        from: `${slicePath}/variants/${variant}`,
        toRel: slicePath,
        toAbs: path.join(target, slicePath),
      });
      if (variants.shared) {
        steps.push({
          from: `${slicePath}/${variants.shared}`,
          toRel: `${slicePath}/${variants.shared}`,
          toAbs: path.join(target, slicePath, variants.shared),
        });
      }
    } else {
      steps.push({
        from: slicePath,
        toRel: slicePath,
        toAbs: path.join(target, slicePath),
      });
    }
    // Per-variant convex gating: when a variant is installed and it declares
    // its own `convex` roots, pull ONLY those (not the slice-level union) — so
    // `add admin shell` doesn't drag the console variant's backend. Add-all and
    // variants without a `convex` field fall back to the slice union (as today).
    const variantDef = variant && variants ? (variants.items ?? []).find((v) => v.id === variant) : null;
    const convexToPull = variantDef?.convex ?? slice.convexPaths ?? [];
    for (const cp of convexToPull) {
      steps.push({ from: cp, toRel: cp, toAbs: path.join(target, cp) });
    }
    const deps = framework.deps ?? {};
    // Variant runtime deps are framework-neutral additions (provider SDKs,
    // env, peers, shared files). With no selected variant, add-all receives
    // the union across variants. Renderer-specific shadcn remains governed
    // by the selected framework/base deps so Svelte never inherits React UI.
    const variantDeps = variantDef?.deps
      ? [variantDef.deps]
      : (variants?.items ?? []).map((item) => item.deps).filter(Boolean);
    const variantValues = (key) => variantDeps.flatMap((item) => item?.[key] ?? []);
    const uniqueStrings = (items) => [...new Set(items)];
    const uniqueObjects = (items, key) => {
      const seen = new Set();
      return items.filter((item) => {
        const id = key(item);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    };

    const sharedFiles = uniqueStrings([
      ...(deps.sharedFiles ?? slice.sharedFiles ?? []),
      ...variantValues("sharedFiles"),
    ]);
    for (const sharedFile of sharedFiles) {
      steps.push({
        from: sharedFile,
        toRel: sharedFile,
        toAbs: path.join(target, sharedFile),
        sharedFile: true,
      });
    }
    npm.push(...uniqueStrings([...(deps.npm ?? slice.npm ?? []), ...variantValues("npm")]));
    shadcn.push(...(deps.shadcn ?? slice.shadcn ?? []));
    env.push(...uniqueObjects([...(deps.env ?? slice.env ?? []), ...variantValues("env")], (item) => `${item.name}:${item.scope}`));
    peers.push(...uniqueObjects([...(deps.peers ?? slice.peers ?? []), ...variantValues("peers")], (item) => `${item.slug}:${item.range}`));
  } else if (parsed.kind === "superspace-local") {
    const SUPERSPACE = process.env.RAHMAN_SUPERSPACE_PATH ?? path.join(process.env.HOME ?? "", "projects/superspace");
    const localFromAbs = path.join(SUPERSPACE, parsed.subPath);
    if (!existsSync(localFromAbs)) {
      throw new Error(`superspace local source not found: ${localFromAbs}\n  set RAHMAN_SUPERSPACE_PATH to override.`);
    }
    steps.push({
      from: `~/projects/superspace/${parsed.subPath}`,
      toRel: parsed.subPath,
      toAbs: path.join(target, parsed.subPath),
      localFromAbs,
    });
  } else if (parsed.kind === "github") {
    steps.push({
      from: `${parsed.owner}/${parsed.repo}/${parsed.subPath}`,
      toRel: parsed.subPath,
      toAbs: path.join(target, parsed.subPath),
      // Mark the full repo so pull dispatcher targets the correct repo, not the kitab.
      githubRepo: `${parsed.owner}/${parsed.repo}`,
      githubSubPath: parsed.subPath,
    });
  }
  return { steps, peers, npm, shadcn, env, framework: selectedFramework };
}

export function copyLocalTree(srcDir, destDir) {
  const stat = lstatSync(srcDir);
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing source symlink: ${srcDir}`);
  }
  assertNoDestinationSymlink(destDir);
  if (stat.isFile()) {
    mkdirSync(path.dirname(destDir), { recursive: true });
    writeFileSync(destDir, readFileSync(srcDir));
    return;
  }
  if (!stat.isDirectory()) {
    throw new Error(`Refusing non-regular local entry: ${srcDir}`);
  }
  mkdirSync(destDir, { recursive: true });
  for (const name of readdirSync(srcDir)) {
    if (name === "node_modules" || name === ".next" || name === "dist") continue;
    copyLocalTree(path.join(srcDir, name), path.join(destDir, name));
  }
}

// ─── publish-slice ────────────────────────────────────────────────────────
//
// Validate a local slice and (optionally) open a PR upstream to add it to
// the kitab. Default dry-run; pass --open-pr to actually create the PR.

async function runPublishSlice(rest) {
  const { positional, flags } = parseFlags(rest);
  const [sliceDir] = positional;
  if (!sliceDir) {
    throw new Error("Usage: rahman-resources publish-slice <local-slice-dir> [--open-pr]");
  }
  const abs = path.resolve(process.cwd(), sliceDir);
  if (!existsSync(abs) || !existsSync(path.join(abs, "slice.json"))) {
    throw new Error(`Not a slice dir (no slice.json): ${abs}`);
  }
  console.log(kleur.bold(`\n→ Validating ${kleur.cyan(abs)}\n`));

  // Run the validator script as a subprocess. Direct binary, no shell — args
  // pass through Node's argv, no /bin/sh metachar re-parse.
  await new Promise((resolve, reject) => {
    const ps = spawn(
      process.execPath,
      [path.join(__dirname, "../scripts/validate-slice.mjs"), path.join(abs, "slice.json")],
      { stdio: "inherit" },
    );
    ps.on("error", reject);
    ps.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`validate-slice exited ${code}`))));
  });

  // Read the slice's metadata so we can prefill the PR title + body.
  const sliceMeta = JSON.parse(readFileSync(path.join(abs, "slice.json"), "utf8"));

  if (!flags["open-pr"]) {
    console.log(`\n${kleur.yellow("dry-run — pass --open-pr to scaffold the PR command.")}`);
    return;
  }

  const ghAvailable = await checkGhInstalled();

  if (!ghAvailable) {
    console.log(`\n${kleur.yellow("⚠ `gh` CLI not found.")}`);
    console.log(`Install it: ${kleur.cyan("https://cli.github.com")} then re-run with --open-pr.`);
    console.log(`Manual fallback steps:`);
    console.log(`
  1. Fork ${kleur.cyan("https://github.com/rahmanef63/resource-site")} on GitHub.
  2. Clone your fork: ${kleur.cyan("git clone https://github.com/<you>/resource-site && cd resource-site")}
  3. Copy slice: ${kleur.cyan(`cp -r ${abs} frontend/slices/${sliceMeta.slug}`)}
  4. Copy convex half: ${kleur.cyan(`cp -r ${abs.replace("frontend/slices", "convex/features")} convex/features/${sliceMeta.slug}`)} (if exists)
  5. Add entry to ${kleur.cyan("lib/content/slices.ts")}
  6. ${kleur.cyan("npm run slices:check")}
  7. ${kleur.cyan(`git checkout -b feat/slice-${sliceMeta.slug} && git add -A && git commit -m "feat(slices): add ${sliceMeta.slug}" && git push -u origin feat/slice-${sliceMeta.slug}`)}
  8. Open PR via GitHub UI.
`);
    return;
  }

  // gh installed — emit ready-to-run gh commands.
  const branchName = `feat/slice-${sliceMeta.slug}`;
  const title = `feat(slices): add ${sliceMeta.slug}`;
  const body = [
    `Adds the **${sliceMeta.title}** slice (${sliceMeta.category}, v${sliceMeta.version}).`,
    "",
    sliceMeta.description,
    "",
    "Validated locally with `npm run slices:check`.",
    "",
    "🤖 Generated with [`rahman-resources publish-slice`](https://github.com/rahmanef63/resource-site)",
  ].join("\n");

  console.log(`\n${kleur.bold("✓")} ${kleur.green("gh CLI detected.")} Run these from inside YOUR fork of the kitab repo:`);
  console.log(`
  # Inside your forked clone of rahmanef63/resource-site, copy the slice in:
  ${kleur.cyan(`cp -r ${abs} frontend/slices/${sliceMeta.slug}`)}
  ${kleur.cyan(`# Add ${sliceMeta.slug} entry to lib/content/slices.ts`)}
  ${kleur.cyan(`npm run slices:check`)}

  # Then open the PR (gh handles fork + push):
  ${kleur.cyan(`git checkout -b ${branchName}`)}
  ${kleur.cyan(`git add -A && git commit -m "${title}"`)}
  ${kleur.cyan(`gh pr create --repo rahmanef63/resource-site \\
    --title "${title}" \\
    --body ${JSON.stringify(body)}`)}

  ${kleur.dim("(If you haven't forked yet, run `gh repo fork rahmanef63/resource-site --clone` first.)")}
`);
}

async function checkGhInstalled() {
  return new Promise((resolve) => {
    // Direct binary — no shell. PATH lookup happens in spawn itself.
    const ps = spawn("gh", ["--version"], { stdio: "ignore" });
    ps.on("error", () => resolve(false));
    ps.on("exit", (code) => resolve(code === 0));
  });
}

// ─── helpers ──────────────────────────────────────────────────────────────

// git fetch surfaces raw network/ref errors with no recovery hint. Translate the
// common failure modes into actionable messages, and retry once on transient
// network errors before giving up.
async function cloneWithRetry(runFetch, source) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await runFetch();
      return;
    } catch (err) {
      const msg = String(err?.message ?? err);
      const transient = /ETIMEDOUT|ECONNRESET|EAI_AGAIN|socket hang up|50[234]|Could not resolve host|Connection reset|Failed to connect/i.test(msg);
      if (transient && attempt === 1) continue; // one silent retry
      if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ECONNRESET|Could not resolve host|Failed to connect/i.test(msg)) {
        throw new Error(
          `Network error fetching ${source}: ${msg}\n  → check your internet connection and retry.`,
        );
      }
      if (/could not find|not found|ENOENT|404|couldn't find remote ref/i.test(msg)) {
        throw new Error(
          `Could not fetch ${source}: ${msg}\n  → verify the slug exists (run 'list') and the repo/branch is public.`,
        );
      }
      throw new Error(`Failed to fetch ${source}: ${msg}`);
    }
  }
}

async function pull(repoPath, dest) {
  const source = `${REPO}/${repoPath}#${BRANCH}`;
  await cloneWithRetry(
    () => fetchGitSource(source, dest, { repoUrlOverride: process.env.RR_SOURCE_REPO_URL || undefined }),
    source,
  );
}

async function pullFromRepo(repo, subPath, branch, dest) {
  const source = `${repo}/${subPath}#${branch}`;
  await cloneWithRetry(
    () => fetchGitPlan({
      source, target:dest, steps:[{ from:subPath, toRel:subPath }], includePreview:true,
    }),
    source,
  );
}

function detectPM(target, explicit) {
  return detectPackageManager(target, explicit);
}

function hasPackageJson(target) {
  return existsSync(path.join(target, "package.json"));
}

function runPM(pm, deps, cwd) {
  const spec = addDependenciesSpec(pm, deps);
  return runShell(spec.cmd, spec.args, cwd);
}

function packageExecutorParts(pm) {
  if (pm === "bun") return { cmd: "bunx", args: [] };
  if (pm === "pnpm") return { cmd: "pnpm", args: ["dlx"] };
  if (pm === "yarn") return { cmd: "yarn", args: ["dlx"] };
  return { cmd: "npx", args: [] };
}

function runPackageExecutor(pm, pkg, args, cwd) {
  const executor = packageExecutorParts(pm);
  return runShell(executor.cmd, [...executor.args, pkg, ...args], cwd);
}

function readProjectFramework(target) {
  if (!rrExists(target)) return "react-next";
  try { return readRr(target).framework === "sveltekit" ? "svelte-sveltekit" : "react-next"; } catch { return "react-next"; }
}

function publicEnvName(e, framework) {
  if (e.scope !== "next-public") return e.name;
  const base = e.name.replace(/^NEXT_PUBLIC_/, "").replace(/^PUBLIC_/, "");
  return framework === "svelte-sveltekit" ? `PUBLIC_${base}` : `NEXT_PUBLIC_${base}`;
}

function indent(s, n) {
  const pad = " ".repeat(n);
  return s.split("\n").map((l) => pad + l).join("\n");
}
