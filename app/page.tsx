import type { Metadata } from "next";
import { JsonLd } from "@/components/site/json-ld";
import { buildPageMetadata, collectionPageJsonLd } from "@/lib/seo";

const seo = {
  path: "/",
  title: "Rahman Resources — reusable slices for Next.js & SvelteKit",
  description:
    "Copy-first vertical slices for Next.js/React and SvelteKit/Svelte 5 — auth, AI, payments, media, dashboards, and OS shells, installable with npx or bunx.",
};

// Homepage-only canonical; nested documentation must not inherit a homepage canonical.
export const metadata: Metadata = buildPageMetadata(seo);

import { Hero } from "@/components/site/hero";
import { ShowcaseGrid } from "@/components/site/showcase-grid";
import { StackStrip } from "@/components/site/stack-strip";
import { FeaturesGrid } from "@/components/site/features-grid";
import { GetStarted } from "@/components/site/get-started";

export default function HomePage() {
  return (
    <>
      <JsonLd data={collectionPageJsonLd({ path: "/", title: seo.title, description: seo.description })} />
      <Hero />
      <FeaturesGrid />
      <ShowcaseGrid kind="slices" />
      <StackStrip />
      <GetStarted />
    </>
  );
}
