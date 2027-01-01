// Structured data (schema.org JSON-LD) builders — the single source of truth
// for graphs emitted by the site. Every value comes from lib/content/site.ts
// or the caller's verified page copy. No invented ratings, stats, FAQ entries,
// or reviews are allowed here: if a page does not visibly say it, schema must
// not claim it.

import { site } from "@/lib/content/site";

export type Crumb = { name: string; path: string };

type JsonLdNode = Record<string, unknown>;

export const ORGANIZATION_ID = `${site.url}/#organization`;
export const WEBSITE_ID = `${site.url}/#website`;

const HOME: Crumb = { name: site.name, path: "/" };

function pathUrl(path: string): string {
  if (path === "/") return site.url;
  return `${site.url}${path.startsWith("/") ? path : `/${path}`}`;
}
function authorRef() {
  return { "@type": "Person", name: site.author, url: site.authorUrl };
}
function publisherRef() {
  return { "@id": ORGANIZATION_ID };
}
function breadcrumbList(crumbs: Crumb[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: pathUrl(crumb.path),
    })),
  };
}
function graph(page: JsonLdNode, crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@graph": [page, breadcrumbList(crumbs)],
  };
}
function trailFor(
  path: string,
  title: string,
  crumb?: string,
  parents?: Crumb[],
): Crumb[] {
  return [HOME, ...(parents ?? []), { name: crumb ?? title, path }];
}
/** Site-wide Organization + WebSite graph, rendered once by the root layout. */
export function siteGraphJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": ORGANIZATION_ID,
        name: site.name,
        alternateName: site.shortName,
        url: site.url,
        description: site.description,
        logo: {
          "@type": "ImageObject",
          url: `${site.url}/brand-assets/icon-512.png`,
        },
        founder: authorRef(),
        sameAs: [site.repo],
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        name: site.name,
        alternateName: site.shortName,
        url: site.url,
        description: site.description,
        inLanguage: "en",
        publisher: publisherRef(),
      },
    ],
  };
}
export function techArticleJsonLd({
  path,
  title,
  description,
  section,
  crumb,
  parents,
}: {
  path: string;
  title: string;
  description: string;
  section: string;
  crumb?: string;
  parents?: Crumb[];
}) {
  const url = pathUrl(path);
  const crumbs = trailFor(path, title, crumb, parents);
  return graph(
    {
      "@type": "TechArticle",
      "@id": `${url}#article`,
      headline: title,
      description,
      url,
      mainEntityOfPage: url,
      inLanguage: "en",
      articleSection: section,
      isPartOf: { "@id": WEBSITE_ID },
      author: authorRef(),
      publisher: publisherRef(),
    },
    crumbs,
  );
}
export function collectionPageJsonLd({
  path,
  title,
  description,
  items,
  crumb,
  parents,
}: {
  path: string;
  title: string;
  description: string;
  items?: { name: string; path: string }[];
  crumb?: string;
  parents?: Crumb[];
}) {
  const url = pathUrl(path);
  const crumbs = trailFor(path, title, crumb, parents);
  const page: JsonLdNode = {
    "@type": "CollectionPage",
    "@id": `${url}#collection`,
    name: title,
    description,
    url,
    inLanguage: "en",
    isPartOf: { "@id": WEBSITE_ID },
    publisher: publisherRef(),
  };
  if (items?.length) {
    page.mainEntity = {
      "@type": "ItemList",
      itemListElement: items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        url: pathUrl(item.path),
      })),
    };
  }
  return graph(page, crumbs);
}
export function softwareSourceCodeJsonLd({
  path,
  title,
  description,
  codeRepository,
  version,
  crumb,
  parents,
}: {
  path: string;
  title: string;
  description: string;
  codeRepository?: string;
  version?: string;
  crumb?: string;
  parents?: Crumb[];
}) {
  const url = pathUrl(path);
  const crumbs = trailFor(path, title, crumb, parents);
  const node: JsonLdNode = {
    "@type": "SoftwareSourceCode",
    "@id": `${url}#software`,
    name: title,
    description,
    url,
    inLanguage: "en",
    isPartOf: { "@id": WEBSITE_ID },
    author: authorRef(),
    publisher: publisherRef(),
  };
  if (codeRepository) node.codeRepository = codeRepository;
  if (version) node.version = version;
  return graph(node, crumbs);
}
