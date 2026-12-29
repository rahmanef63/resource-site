// @vitest-environment node
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { describe, it, expect } from "vitest";
import proxy from "../proxy";
import { site } from "../lib/content/site";
import { SLUG_ALIASES } from "../lib/content/slice-aliases";
import sitemap from "../app/sitemap";
import config from "../next.config.mjs";
import { isHidden } from "../lib/content/hidden-slugs";
import { slices } from "../lib/content/slices";
import { layouts } from "../lib/content/layouts";
import { SUBDOMAIN_TO_SLUG, getExternalDemoUrl } from "../lib/content/template-subdomains";

const policy = (origin: string, path: string, method = "GET") =>
  proxy(new NextRequest(origin + path, { headers: { host: new URL(origin).host }, method }));

describe.each([site.url, site.legacyUrl])("Resource domain policy for %s", (origin) => {
  it("publishes a path-specific link without an origin redirect", () => {
    const r = policy(origin, "/docs?q=search");
    expect(r.headers.get("location")).toBeNull();
    expect(r.headers.get("link")).toBe('<' + site.url + '/docs>; rel="canonical"');
  });

  it("uses the final destination for all retired slices", () => {
    const keys = Object.entries(SLUG_ALIASES);
    expect(keys.length).toBeGreaterThan(0);
    for (const [oldSlug, slug] of keys) {
      const r = policy(origin, "/slices/" + oldSlug + "?utm_source=legacy");
      expect(r.headers.get("link")).toBe('<' + site.url + '/slices/' + slug + '>; rel="canonical"');
    }
  });

  it("does not advertise a retired slug as an agent page", () => {
    const r = policy(origin, "/agents/files");
    expect(r.status).toBe(404);
    expect(r.headers.has("link")).toBe(false);
    expect(policy(origin, "/agents/file-upload").status).toBe(200);
  });

  it("keeps API requests on the original origin", () => {
    const r = policy(origin, "/api/knowledge", "POST");
    expect(r.headers.has("location")).toBe(false);
    expect(r.headers.has("link")).toBe(false);
  });

  it("keeps unauthenticated admin navigation local", () => {
    const r = policy(origin, "/admin");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe(origin + "/admin-login");
    expect(r.headers.has("link")).toBe(false);
  });
});

it("keeps every external demo destination, path and query unchanged", () => {
  for (const [host, slug] of Object.entries(SUBDOMAIN_TO_SLUG)) {
    const external = getExternalDemoUrl(slug);
    if (!external) continue;
    const r = policy("https://" + host + ".rahmanef.com", "/contact?tab=demo");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe(new URL("/contact?tab=demo", external).href);
    expect(r.headers.has("link")).toBe(false);
  }
});

it("keeps installation references on the canonical product origin", () => {
  expect(JSON.parse(readFileSync("packages/cli/package.json", "utf8")).homepage).toBe(site.url);
  expect(readFileSync(".env.example", "utf8")).toContain('NEXT_PUBLIC_SITE_URL="' + site.url + '"');
  expect(readFileSync("README.md", "utf8")).toContain(site.url);
});

it("keeps the sitemap unique, public and in sync with the catalog", async () => {
  const urls = (await sitemap()).map(({ url }) => url);
  expect(new Set(urls).size).toBe(urls.length);
  for (const url of urls) {
    const parsed = new URL(url);
    expect(parsed.origin).toBe(site.url);
    expect(parsed.pathname).not.toMatch(/^\/(admin|admin-login|preview|api)(\/|$)/);
    expect(policy(site.url, parsed.pathname).status).toBe(200);
  }
  for (const { slug } of [...slices, ...layouts]) {
    expect(urls.includes(site.url + "/agents/" + slug)).toBe(!isHidden(slug));
  }
  for (const { slug } of slices) {
    expect(urls.includes(site.url + "/slices/" + slug)).toBe(!isHidden(slug));
  }
  for (const act of ["ai", "content", "marketing", "media", "os-appshell", "platform"]) {
    expect(urls).toContain(site.url + "/tour/" + act);
  }
});

it("keeps old recipe redirects pointed at existing slice pages", async () => {
  if (!config.redirects) throw new Error("The legacy redirect table is missing");
  const redirects = await config.redirects();
  const paths = new Set(slices.map(({ slug }) => "/slices/" + slug));
  for (const path of ["/recipes/theme-preset-switcher", "/slices/theme-preset-switcher"]) {
    expect(redirects).toContainEqual({ source: path, destination: "/slices/theme-presets", permanent: true });
  }
  for (const { source, destination } of redirects) {
    if (!source.startsWith("/recipes/") || !destination.startsWith("/slices/")) continue;
    const slug = destination.slice("/slices/".length);
    const resolved = Object.hasOwn(SLUG_ALIASES, slug) ? "/slices/" + SLUG_ALIASES[slug] : destination;
    expect(paths.has(resolved), "Unknown slice redirect for " + source).toBe(true);
  }
});
