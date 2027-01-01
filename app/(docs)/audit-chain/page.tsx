import { CodeBlock } from "@/components/site/code-block";
import { JsonLd } from "@/components/site/json-ld";
import { buildPageMetadata, techArticleJsonLd } from "@/lib/seo";
import { GUARDS } from "./guards";

const seo = {
  path: "/audit-chain",
  title: "Audit Chain — CI guards for slice conventions",
  description:
    "The local and CI audit chain that enforces Rahman Resources slice contracts: audit:slices, audit:templates, file-size limits, Convex checks, manifest and contract validation, and Rust gates.",
};

export const metadata = buildPageMetadata({ ...seo, type: "article" });

export default function AuditChainPage() {
  return (
    <div className="space-y-8">
      <JsonLd
        data={techArticleJsonLd({
          ...seo,
          section: "Operator",
          crumb: "Audit Chain",
        })}
      />
      <header className="space-y-3">
        <p className="text-sm font-medium text-muted-foreground">Operator</p>
        <h1 className="text-3xl font-bold tracking-tight">Audit Chain</h1>
        <p className="text-base text-muted-foreground">
          CI guards enforce rr conventions across the catalog. All run
          locally via{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">npm run slices:check</code>{" "}
          and gate every commit + push via{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">.githooks/pre-commit</code>{" "}
          and{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">.githooks/pre-push</code>.
        </p>
      </header>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Run all</h2>
        <CodeBlock
          code={`# Full chain locally
npm run slices:check

# Individual guards
npm run audit:slices
npm run audit:templates
npm run audit:file-size
npm run audit:convex-features
npm run audit:docs-primitives
npm run validate:manifests
npm run validate:contracts:check
npm run validate:rust-profile

# Native Rust pilot (requires Cargo)
cd rust
cargo fmt --all -- --check
cargo check --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
cd ..

# Hooks (auto on commit + push)
.githooks/pre-commit   # typecheck + contracts + 3 audit gates (~15s)
.githooks/pre-push     # 3 audit gates (~5s)`}
          language="bash"
          filename="terminal"
        />
      </section>

      {GUARDS.map((g) => (
        <section key={g.name} className="space-y-3 border-t pt-8">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-2xl font-semibold tracking-tight">{g.name}</h2>
            <span className="text-xs text-muted-foreground">{g.coverage}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            <code className="rounded bg-muted px-1 font-mono">{g.script}</code>
          </p>
          <ul className="list-disc space-y-1.5 pl-6 text-sm">
            {g.rules.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{g.severity}</p>
        </section>
      ))}

      <section className="space-y-4 border-t pt-8">
        <h2 className="text-2xl font-semibold tracking-tight">Adding a new guard</h2>
        <ol className="list-decimal space-y-2 pl-6 text-sm">
          <li>
            Write the scanner at{" "}
            <code className="rounded bg-muted px-1 font-mono text-xs">scripts/validation/&lt;name&gt;.mjs</code>{" "}
            — keep main file ≤200 LOC (extract helpers to{" "}
            <code className="rounded bg-muted px-1 font-mono text-xs">&lt;name&gt;-helpers.mjs</code>).
          </li>
          <li>
            Exit codes: 0 = clean, 1 = errors. Warnings print but don&apos;t fail.
          </li>
          <li>
            Wire into{" "}
            <code className="rounded bg-muted px-1 font-mono text-xs">package.json</code>{" "}
            scripts (audit:&lt;name&gt;) and the{" "}
            <code className="rounded bg-muted px-1 font-mono text-xs">slices:check</code>{" "}
            chain.
          </li>
          <li>
            Add to{" "}
            <code className="rounded bg-muted px-1 font-mono text-xs">.githooks/pre-push</code>{" "}
            (or pre-commit if fast enough).
          </li>
          <li>
            Add this page entry above.
          </li>
        </ol>
      </section>
    </div>
  );
}
