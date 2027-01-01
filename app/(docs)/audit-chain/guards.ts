export const GUARDS = [
  {
    name: "audit:slices",
    script: "scripts/validation/audit-slice.mjs",
    coverage: "30/30 slices",
    rules: [
      "Metadata pair: slice.json (with an embedded contract block) + slice.manifest.json both exist",
      "Naming: folder name === slice.json slug === config.ts slug",
      "Imports: slice files only resolve via @/components/ui/*, @/shared/*, @/features/<own-slug>/*, @convex/*, or relative-within-slice",
      "Schema clash: no two slices declare the same Convex table name",
      "Config agreement: config.ts slug + title + category match slice.json",
    ],
    severity: "All violations are errors. CI blocks.",
  },
  {
    name: "audit:templates",
    script: "scripts/validation/audit-templates.mjs",
    coverage: "367 files / 35 templates / cookbook + preview slices / 7 website-template Pages CRUD surfaces",
    rules: [
      "shadcn primitives only — no raw <button>, <dialog>, <input type=date|file>",
      "Hardcoded /preview/<slug> tokens only in rewriter-handled files (robots.ts, sitemap.ts, site-config.ts, nav-config.ts)",
      "Template-literal aware: <button> inside CodeBlock string templates is skipped",
      "Every website-template MUST wire Pages CRUD: admin/pages/page.tsx + admin/pages/[id]/page.tsx + public/[...slug]/page.tsx (P-wave 2026-05-18)",
    ],
    severity:
      "Error in components/templates/* + cookbook/layouts/* + missing Pages CRUD on website-templates; warning in single-page block demos.",
  },
  {
    name: "audit:file-size",
    script: "scripts/validation/audit-file-size.mjs",
    coverage: "970 files scanned",
    rules: [
      "Max 200 lines per source file",
      "Exempt: pure-data files (lib/content/*, theme presets, per-template seed.ts, _generated/)",
      "Grandfather list at scripts/validation/audit-file-size.grandfather.json — must shrink, never grow",
    ],
    severity: "New violations are errors. Grandfathered files emit warnings.",
  },
  {
    name: "validate:manifests",
    script: "scripts/validation/validate-manifests.mjs",
    coverage: "30/30 slice manifests",
    rules: [
      "Validates each slice.manifest.json against docs/slice.manifest.schema.json",
      "Schema is `oneOf [SchemaA, SchemaB]` — both modern + legacy shapes valid",
      "Schema A: { slug, version, tier, distribution, files: [paths], imports }",
      "Schema B: { name, deps, files: { include, exclude }, env, ... }",
    ],
    severity: "Errors fail validation. Run with --check to fail CI on errors.",
  },
  {
    name: "audit:convex-features",
    script: "scripts/validation/audit-convex-features.mjs",
    coverage: "19/19 convex/features/* folders",
    rules: [
      "Canon files (top-level only): _schema.ts (REQUIRED), query.ts, mutation.ts, action.ts, http.ts, index.ts, README.md (warned), slice metadata (slice.json + slice.manifest.json)",
      "BANNED: schema.ts (no underscore), mutations.ts/queries.ts/actions.ts (plural)",
      "Private helpers/types: underscore-prefix (e.g. _helpers.ts, _types.ts)",
      "_schema.ts should export `<slug>Tables` for root-schema composition (warning)",
      "Subfolders (e.g. payment/actions/<provider>.ts) allowed — canon applies to top-level only",
    ],
    severity: "BANNED files + missing _schema.ts are errors. Naming + missing tables export are warnings.",
  },
  {
    name: "validate:rust-profile",
    script: "scripts/validation/validate-rust-profile.mjs",
    coverage: "Experimental Rust File Explorer core",
    rules: [
      "Implementation descriptor references the existing canonical slice contract",
      "Only implemented capabilities may be advertised",
      "Native Rust gates: fmt, check, Clippy and tests run independently of frontend packages",
    ],
    severity: "Contract mismatches fail validation. Rust core is experimental, not a published installer.",
  },
  {
    name: "audit:docs-primitives",
    script: "scripts/validation/audit-docs-primitives.mjs",
    coverage: "app/(docs) .tsx",
    rules: [
      "Flags raw `<div … rounded-lg border bg-card …>` panels — prefer <DocCard> (components/site/doc-primitives) so panel chrome has one restyle source",
      "Narrow by design: only <div> openers (Link / <details> panels keep the chrome inline), only app/(docs) (DocCard is docs-site-internal)",
    ],
    severity: "Advisory only — always exits 0, never blocks. A DRY nudge, not a gate.",
  },
];
