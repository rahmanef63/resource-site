import type { Metadata } from "next";
import { BEST_PRACTICES } from "@/lib/content/best-practices";
import { buildBestPracticesPrompt } from "@/lib/content/best-practices-prompt";
import type { BestPracticeSelection } from "@/lib/content/best-practice-techs";
import { bestPracticeSelectionKey } from "@/lib/content/best-practice-techs";
import { PageHeader } from "@/components/site/page-header";
import { JsonLd } from "@/components/site/json-ld";
import { buildPageMetadata, techArticleJsonLd } from "@/lib/seo";
import { BestPracticeTabs } from "./tabs";

const seo = {
  path: "/best-practice",
  title: "Best Practice — Next.js, Svelte 5, Convex & Rust profiles",
  description:
    "Selectable best-practice profiles for Next.js, Svelte 5, Convex, and experimental Rust core stacks, with copy-ready prompts generated from one shared doctrine.",
};

export const metadata: Metadata = buildPageMetadata({ ...seo, type: "article" });

const PROFILES: BestPracticeSelection[] = (["nextjs", "svelte"] as const).flatMap(
  (frontend) => [false, true].flatMap(
    (convex) => [false, true].map((rust) => ({ frontend, convex, rust })),
  ),
);

export default function BestPracticePage() {
  const prompts = Object.fromEntries(PROFILES.map((profile) => [
    bestPracticeSelectionKey(profile),
    buildBestPracticesPrompt(profile),
  ]));
  return (
    <div className="space-y-8">
      <JsonLd
        data={techArticleJsonLd({
          ...seo,
          section: "Standards",
          crumb: "Best Practice",
        })}
      />
      <PageHeader
        eyebrow="Standards"
        title="Best Practice"
        description="One doctrine, selectable stack profiles. Activate Next.js or Svelte, add Convex and/or experimental Rust core when needed, then copy a prompt generated from the exact same SSOT rules shown in Docs."
      />
      <BestPracticeTabs sections={BEST_PRACTICES} prompts={prompts} />
    </div>
  );
}
