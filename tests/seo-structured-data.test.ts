// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import proxy from "../proxy";
import sitemap from "../app/sitemap";
import { site } from "../lib/content/site";
import {
  buildPageMetadata,
  collectionPageJsonLd,
  siteGraphJsonLd,
  softwareSourceCodeJsonLd,
  techArticleJsonLd,
} from "../lib/seo";

type GraphNode = Record<string, unknown> & {
  "@type"?: string;
  "@graph"?: GraphNode[];
};

function graphNodes(data: unknown): GraphNode[] {
  const graph = data as GraphNode;
  return graph["@graph"] ?? [];
}

function typesOf(data: unknown): string[] {
  return graphNodes(data).map((node) => String(node["@type"]));
}

const canonical = (path: string) =>
  path === "/" ? site.url : `${site.url}${path}`;

const PUBLIC_PAGES = [
  "app/(docs)/docs/page.tsx",
  "app/(docs)/tour/page.tsx",
  "app/(docs)/tour/(act)/ai/page.tsx",
  "app/(docs)/tour/(act)/content/page.tsx",
  "app/(docs)/tour/(act)/marketing/page.tsx",
  "app/(docs)/tour/(act)/media/page.tsx",
  "app/(docs)/tour/(act)/os-appshell/page.tsx",
  "app/(docs)/tour/(act)/platform/page.tsx",
  "app/(docs)/slices/page.tsx",
  "app/(docs)/slices/[slug]/page.tsx",
  "app/(docs)/agents/page.tsx",
  "app/(docs)/agents/[slug]/page.tsx",
  "app/(docs)/mcp/page.tsx",
  "app/(docs)/installation/page.tsx",
  "app/(docs)/architecture/page.tsx",
  "app/(docs)/stack/page.tsx",
  "app/(docs)/directory/page.tsx",
  "app/(docs)/build/page.tsx",
  "app/(docs)/best-practice/page.tsx",
  "app/(docs)/audit-chain/page.tsx",
  "app/(docs)/control-room/page.tsx",
  "app/(docs)/changelog/page.tsx",
];

describe("SEO metadata helper", () => {
  it("emits self-canonical metadata with explicit public robots directives", () => {
    for (const path of ["/", "/docs", "/tour", "/slices", "/tour/ai", "/slices/ai-core"]) {
      const meta = buildPageMetadata({ title: "Example", description: "Example page", path });
      expect(meta.alternates?.canonical).toBe(canonical(path));
      expect(meta.robots).toEqual({ index: true, follow: true });
      expect(meta.openGraph?.url).toBe(canonical(path));
      expect(meta.twitter).toMatchObject({ card: "summary_large_image" });
    }
  });
});

describe("JSON-LD builders", () => {
  it("publishes Organization and WebSite graph from verified site data", () => {
    const graph = siteGraphJsonLd();
    expect(typesOf(graph)).toEqual(["Organization", "WebSite"]);
    const [org, website] = graphNodes(graph);
    expect(org.name).toBe(site.name);
    expect(org.url).toBe(site.url);
    expect(org.founder).toMatchObject({ "@type": "Person", name: site.author, url: site.authorUrl });
    expect(org.sameAs).toEqual([site.repo]);
    expect(website.url).toBe(site.url);
    expect(website.inLanguage).toBe("en");
  });

  it("builds TechArticle + BreadcrumbList graphs", () => {
    const data = techArticleJsonLd({
      path: "/mcp",
      title: "MCP server",
      description: "MCP server docs",
      section: "Automation",
      crumb: "MCP server",
    });
    expect(typesOf(data)).toEqual(["TechArticle", "BreadcrumbList"]);
    const [article, crumbs] = graphNodes(data);
    expect(article.headline).toBe("MCP server");
    expect(article.articleSection).toBe("Automation");
    expect(article.mainEntityOfPage).toBe(canonical("/mcp"));
    expect(crumbs.itemListElement).toMatchObject([
      { position: 1, item: canonical("/") },
      { position: 2, item: canonical("/mcp"), name: "MCP server" },
    ]);
  });

  it("builds CollectionPage + ItemList graphs", () => {
    const data = collectionPageJsonLd({
      path: "/tour",
      title: "Grand Tour",
      description: "Tour",
      crumb: "Grand Tour",
      items: [{ name: "Act IV — AI", path: "/tour/ai" }],
    });
    expect(typesOf(data)).toEqual(["CollectionPage", "BreadcrumbList"]);
    const [page, crumbs] = graphNodes(data);
    expect(page.mainEntity).toMatchObject({
      "@type": "ItemList",
      itemListElement: [{ position: 1, name: "Act IV — AI", url: canonical("/tour/ai") }],
    });
    expect(crumbs.itemListElement).toHaveLength(2);
  });

  it("builds SoftwareSourceCode + nested BreadcrumbList graphs", () => {
    const data = softwareSourceCodeJsonLd({
      path: "/slices/ai-core",
      title: "AI Core Kit",
      description: "Dialog + error substrate",
      version: "0.2.0",
      codeRepository: `${site.repo}/tree/main/frontend/slices/ai-core`,
      parents: [{ name: "Slices", path: "/slices" }],
      crumb: "AI Core Kit",
    });
    expect(typesOf(data)).toEqual(["SoftwareSourceCode", "BreadcrumbList"]);
    const [software, crumbs] = graphNodes(data);
    expect(software).toMatchObject({
      name: "AI Core Kit",
      version: "0.2.0",
      url: canonical("/slices/ai-core"),
      codeRepository: `${site.repo}/tree/main/frontend/slices/ai-core`,
    });
    expect(crumbs.itemListElement).toMatchObject([
      { position: 1, item: canonical("/") },
      { position: 2, item: canonical("/slices"), name: "Slices" },
      { position: 3, item: canonical("/slices/ai-core"), name: "AI Core Kit" },
    ]);
  });

  it("never emits invented FAQ, rating or review schema", () => {
    const payload = JSON.stringify([
      siteGraphJsonLd(),
      techArticleJsonLd({ path: "/docs", title: "Docs", description: "Docs", section: "Documentation" }),
      collectionPageJsonLd({ path: "/slices", title: "Slices", description: "Slices" }),
      softwareSourceCodeJsonLd({ path: "/slices/ai-core", title: "AI Core Kit", description: "Slice" }),
    ]);
    expect(payload).not.toMatch(/FAQPage|AggregateRating|Review|ratingValue|reviewCount/);
  });
});

describe("route metadata & structured data coverage", () => {
  it("wires per-route metadata and JSON-LD into every public nested page", () => {
    for (const file of PUBLIC_PAGES) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} must use buildPageMetadata`).toContain("buildPageMetadata(");
      expect(src, `${file} must render JSON-LD`).toContain("<JsonLd");
      expect(src, `${file} must import JsonLd`).toContain('from "@/components/site/json-ld"');
    }
    const home = readFileSync("app/page.tsx", "utf8");
    expect(home).toContain("buildPageMetadata(");
    const layout = readFileSync("app/layout.tsx", "utf8");
    expect(layout).toContain("siteGraphJsonLd()");
    expect(layout).toContain("<JsonLd");
  });

  it("keeps private/internal/error surfaces explicitly noindex", () => {
    for (const file of ["app/admin/layout.tsx", "app/preview/layout.tsx"]) {
      expect(readFileSync(file, "utf8")).toContain("robots: { index: false, follow: false }");
    }
    expect(readFileSync("app/admin-login/page.tsx", "utf8")).toContain(
      "robots: { index: false, follow: false }",
    );
    expect(readFileSync("app/(docs)/not-found.tsx", "utf8")).toContain(
      'content="noindex, nofollow"',
    );
  });
});

describe("soft-404 and crawl surface guards", () => {
  const policy = (path: string) =>
    proxy(
      new NextRequest(site.url + path, {
        headers: { host: new URL(site.url).host },
      }),
    );

  it("returns HTTP 404 with noindex headers for missing slice and agent slugs", () => {
    for (const path of [
      "/slices/auth",
      "/slices/does-not-exist-seo-check",
      "/agents/does-not-exist-seo-check",
    ]) {
      const res = policy(path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    }
  });

  it("keeps the sitemap canonical-only (no redirects, private paths, queries or hashes)", async () => {
    const urls = (await sitemap()).map((entry) => new URL(entry.url));
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url.origin).toBe(site.url);
      expect(url.search).toBe("");
      expect(url.hash).toBe("");
      expect(url.pathname).not.toMatch(/^\/(admin|admin-login|preview|api|recipes|layouts)(\/|$)/);
    }
  });
});
