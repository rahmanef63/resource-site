import { describe, expect, it } from "vitest";
import { canonicalResourceUrl } from "./site-routing";
import { site } from "./content/site";
import { resolveDemoSlug, SUBDOMAIN_TO_SLUG } from "./content/template-subdomains";

import { readFileSync } from "node:fs";
import { buildPageMetadata } from "./seo";
import robots from "../app/robots";

describe("Rahman Resources canonical domain", () => {
  it("uses the RR brand and the owner domain consistently", () => {
    expect(site.name).toBe("Rahman Resources");
    expect(site.shortName).toBe("RR");
    expect(site.publisher).toBe("Rahman Fakhru");
    expect(site.author).toBe("Rahman Fakhru");
    expect(site.url).toBe("https://resource.rahmanef.com");
    expect(site.legacyUrl).toBe("https://resource.manef.dev");
    expect(robots()).toMatchObject({ host: site.url, sitemap: site.url + "/sitemap.xml" });
    const manifest = JSON.parse(readFileSync("app/manifest.webmanifest", "utf8"));
    expect([manifest.name, manifest.short_name]).toEqual([site.name, site.shortName]);
  });

  it("does not forward requests between hosts during coexistence", () => {
    const proxy = readFileSync("proxy.ts", "utf8");
    expect(proxy).not.toContain("legacyResourceRedirect");
    expect(proxy).not.toContain("site.legacyUrl");
    expect(proxy).toContain("canonicalResourceUrl(request.nextUrl)");
  });

  it.each(["/", "/slices/ai-core", "/docs"])("keeps the public path %s", (path) => {
    for (const host of [site.url, site.legacyUrl]) {
      const input = new URL(host + path + "?tab=code&framework=sveltekit");
      const original = input.href;
      expect(canonicalResourceUrl(input)?.href).toBe(site.url + path);
      expect(input.href).toBe(original);
    }
  });

  it("keeps the trusted origin for a scheme-relative path", () => {
    const target = canonicalResourceUrl(new URL(site.legacyUrl + "//evil.example/path?q=1"));
    expect(target?.origin).toBe(site.url);
    expect(target?.pathname).toBe("//evil.example/path");
    expect(target?.search).toBe("");
  });

  it.each(["rahmanef.com", "resource.rahmanef.com.evil.example", "resource.manef.dev.evil.example"])(
    "ignores unrelated hosts such as %s", (host) => {
      expect(canonicalResourceUrl(new URL("https://" + host + "/docs"))).toBeNull();
    },
  );

  it.each(["slices", "docs", "installation", "agents", "tour", "changelog", "mcp"])(
    "matches metadata and canonical routing helpers for /%s", (slug) => {
      const path = "/" + slug;
      expect(canonicalResourceUrl(new URL(site.url + path))?.href).toBe(site.url + path);
      const page = buildPageMetadata({ path, title: slug, description: "Example" });
      expect(page.openGraph?.url).toBe(site.url + path);
      expect(page.alternates?.canonical).toBe(site.url + path);
    },
  );

  it("keeps all eight existing demo-host mappings separate", () => {
    expect(Object.keys(SUBDOMAIN_TO_SLUG)).toHaveLength(8);
    for (const [host, slug] of Object.entries(SUBDOMAIN_TO_SLUG)) {
      const url = new URL(`https://${host}.rahmanef.com/contact`);
      expect(canonicalResourceUrl(url)).toBeNull();
      expect(resolveDemoSlug(url.host)).toBe(slug);
    }
  });
  it("uses a per-page canonical without tracking query parameters", () => {
    expect(canonicalResourceUrl(new URL(`${site.url}/docs?utm_source=old`))?.href).toBe(`${site.url}/docs`);
  });
  it.each(["/admin", "/admin-login", "/api/knowledge", "/preview/slices/ai-core", "/brand-assets/icon.svg"]) (
    "does not add public canonical headers to %s", (path) => {
      for (const host of [site.url, site.legacyUrl]) {
        expect(canonicalResourceUrl(new URL(host + path))).toBeNull();
      }
    },
  );
});
