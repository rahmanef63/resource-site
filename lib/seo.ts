import type { Metadata } from "next";
import { site } from "@/lib/content/site";

export {
  siteGraphJsonLd,
  techArticleJsonLd,
  collectionPageJsonLd,
  softwareSourceCodeJsonLd,
} from "@/lib/structured-data";

/** Shared social-card defaults. Root `app/layout.tsx` keeps these as the
 *  site-wide fallback; per-page metadata must override title/description/url
 *  or every share card keeps saying "Rahman Resources". Images stay relative —
 *  `metadataBase` in the root layout resolves them to absolute URLs. */
const OG_IMAGE = {
  url: "/brand-assets/banner-dark.png",
  width: 1920,
  height: 640,
  alt: site.name,
};

export function buildPageMetadata({
  title,
  description,
  path,
  type = "website",
}: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
}): Metadata {
  const pathname = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
  const url = `${site.url}${pathname}`;
  const openGraph =
    type === "article"
      ? {
          title,
          description,
          url,
          siteName: site.name,
          type: "article" as const,
          images: [OG_IMAGE],
        }
      : {
          title,
          description,
          url,
          siteName: site.name,
          type: "website" as const,
          images: [OG_IMAGE],
        };
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph,
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
