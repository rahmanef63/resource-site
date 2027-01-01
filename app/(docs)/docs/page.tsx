import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/site/page-header";
import { DocCard } from "@/components/site/doc-primitives";
import { site } from "@/lib/content/site";
import { slices } from "@/lib/content/slices";
import { JsonLd } from "@/components/site/json-ld";
import { buildPageMetadata, techArticleJsonLd } from "@/lib/seo";

const seo = {
  path: "/docs",
  title: "Documentation — copy-first Next.js & SvelteKit slices",
  description:
    "What's in the Rahman Resources box: portable vertical slices, AI-agent install prompts, and a JSON knowledge base for Next.js/React and SvelteKit/Svelte 5.",
};

export const metadata = buildPageMetadata({ ...seo, type: "article" });

export default function DocsIntroPage() {
  return (
    <div className="space-y-8">
      <JsonLd
        data={techArticleJsonLd({
          ...seo,
          section: "Documentation",
          crumb: "Introduction",
        })}
      />
      <PageHeader
        eyebrow="Documentation"
        title="Introduction"
        description={site.description}
      />

      <DocCard className="p-5">
        <h2 className="text-lg font-semibold">What's in the box</h2>
        <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
          <li>
            <span className="text-foreground font-medium">{slices.length} slices</span> —
            Tier-3 vertical slices (auth, editor, payments, AI router…) ported and audited.
          </li>
          <li>
            <span className="text-foreground font-medium">Install with Agent</span> — copyable
            prompts + JSON knowledge base so any AI agent (Claude / Codex / Cursor) can wire
            them into your repo.
          </li>
        </ul>
      </DocCard>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { title: "Installation", href: "/installation", desc: "Clone + install + first build." },
          { title: "Grand Tour", href: "/tour", desc: "Walk every act of the stack." },
          { title: "Slices", href: "/slices", desc: `${slices.length} vertical slices.` },
        ].map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="group rounded-lg border bg-card p-4 transition-colors hover:border-foreground/30"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{c.title}</h3>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{c.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
