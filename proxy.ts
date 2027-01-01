// Next.js 16 request-time proxy boundary — host-based demo
// subdomain rewriter (BR-wave, 2026-05-20).
//
// What it does:
//   demo-konsultan.rahmanef.com/         → /preview/konsultan-os/public
//   demo-konsultan.rahmanef.com/contact  → /preview/konsultan-os/public/contact
//   demo-konsultan.rahmanef.com/admin    → /preview/konsultan-os/dashboard/admin
//   demo-konsultan.rahmanef.com/admin/X  → /preview/konsultan-os/dashboard/admin/X
//
// What it does NOT do:
//   - Touch rahmanef.com (Rahman's personal site — different deployment)
//   - Redirect between Resource hosts. Publish a canonical URL during coexistence.
//   - Rewrite /_next/* (Next.js assets)
//   - Rewrite /api/* (route handlers stay accessible per subdomain)
//   - Rewrite /favicon.ico, /robots.txt, /sitemap.xml, /llms.txt
//
// Single source of truth for the subdomain map: lib/content/template-subdomains.ts.

import { NextRequest, NextResponse } from "next/server";
import { canonicalResourceUrl } from "@/lib/site-routing";
import { resolveDemoSlug, getExternalDemoUrl } from "@/lib/content/template-subdomains";
import { SESSION_COOKIE, readSession } from "@/lib/admin-auth";
import manifest from "@/packages/cli/lib/manifest.json";
import aliases from "@/lib/content/slice-aliases.json";

// Paths the proxy must NEVER rewrite — Next.js internals + APIs +
// well-known root files (sitemap/robots/og/etc).
const PASSTHROUGH_PREFIXES = [
  "/_next",
  "/api",
  "/brand-assets",
  "/static",
];
const PASSTHROUGH_EXACT = new Set([
  "/favicon.ico",
  "/robots.txt",
  "/sitemap.xml",
  "/llms.txt",
  "/manifest.webmanifest",
]);

/** Slugs that resolve to a real page. Read from the generated CLI manifest
 *  (not lib/content/slices.ts, which pulls every slice component into the
 *  edge bundle) plus the retired-slug aliases that still redirect. */
const sliceSlugs = (manifest.slices as { slug: string }[]).map((s) => s.slug);
const KNOWN_SLICE_SLUGS = new Set([...sliceSlugs, ...Object.keys(aliases)]);
// Agent pages support layouts and current slices. Only slice pages resolve retired aliases.
const KNOWN_AGENT_SLUGS = new Set([
  ...sliceSlugs,
  ...(manifest.layouts as { slug: string }[]).map((layout) => layout.slug),
]);

/** Under `cacheComponents` a `notFound()` raised inside a page body streams a
 *  200 shell before the status line is written, so detail routes cannot
 *  produce a real 404 on their own. Resolve the existence question here,
 *  before rendering, and rewrite to the not-found page with a 404 status. */
function rewriteNotFound(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = "/_not-found";
  return NextResponse.rewrite(url, {
    status: 404,
    headers: { "X-Robots-Tag": "noindex, nofollow" },
  });
}

export default function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const slug = resolveDemoSlug(host);
  const resourcePath = request.nextUrl.pathname;

  // The guards below describe the resource site itself. A demo subdomain has
  // its own /admin and /slices-shaped paths that are rewritten further down,
  // so it must not go through them.
  if (!slug) {
    // Unauthenticated admin access must be a real redirect, not a prerendered
    // 200 shell patched with a `__next-page-redirect` meta refresh — the
    // layout's own redirect() cannot set a status once PPR has flushed the
    // shell. Verify the signed session here; the layout keeps its guard as
    // defence in depth for anything that bypasses the proxy.
    if (
      (resourcePath === "/admin" || resourcePath.startsWith("/admin/")) &&
      !readSession(request.cookies.get(SESSION_COOKIE)?.value)
    ) {
      const login = request.nextUrl.clone();
      login.pathname = "/admin-login";
      return NextResponse.redirect(login, 307);
    }

    const sliceMatch = /^\/slices\/([^/]+)\/?$/.exec(resourcePath);
    if (sliceMatch && !KNOWN_SLICE_SLUGS.has(sliceMatch[1])) return rewriteNotFound(request);
    const agentMatch = /^\/agents\/([^/]+)\/?$/.exec(resourcePath);
    if (agentMatch && !KNOWN_AGENT_SLUGS.has(agentMatch[1])) return rewriteNotFound(request);
    if (/^\/(?:slices|agents)\/.+\/.+$/.test(resourcePath)) {
      // Nested paths under a detail route never exist.
      return rewriteNotFound(request);
    }
  }

  // Not a demo subdomain — pass through.
  if (!slug) {
    const response = NextResponse.next();
    const canonical = canonicalResourceUrl(request.nextUrl);
    if (canonical) response.headers.set("Link", `<${canonical.href}>; rel="canonical"`);
    return response;
  }

  // Published external demo → redirect the WHOLE subdomain to the deployed
  // Vercel app (it serves its own assets/API). Offloads demo traffic from rr;
  // rr no longer renders this template's /preview for the demo subdomain.
  const external = getExternalDemoUrl(slug);
  if (external) {
    // Build from the trusted base first, THEN assign the request path — so a
    // crafted path like "//evil.com/x" collapses onto the allowlisted origin
    // instead of being parsed as a scheme-relative URL (open-redirect guard).
    const dest = new URL(external);
    dest.pathname = request.nextUrl.pathname;
    dest.search = request.nextUrl.search;
    return NextResponse.redirect(dest, 307);
  }

  const pathname = request.nextUrl.pathname;

  // Never rewrite Next assets, API routes, or root meta files.
  if (PASSTHROUGH_EXACT.has(pathname)) return NextResponse.next();
  for (const prefix of PASSTHROUGH_PREFIXES) {
    if (pathname.startsWith(prefix)) return NextResponse.next();
  }

  // CG-wave (2026-05-21) — if the path is ALREADY correctly nested
  // under this template's /preview/<slug>/ subtree, pass through.
  // This happens when sidebar nav uses absolute hrefs like
  // `/preview/konsultan-os/dashboard/admin/clients` (the canonical
  // source URL). Without this guard, the proxy would re-rewrite to
  // /preview/<slug>/public/preview/<slug>/dashboard/admin/clients
  // and the catch-all renders notFound() → broken sidebar everywhere.
  const previewPrefix = `/preview/${slug}`;
  if (pathname === previewPrefix || pathname.startsWith(previewPrefix + "/")) {
    return NextResponse.next();
  }

  // Map subdomain paths onto the right /preview/<slug>/* sub-tree.
  //   /admin/* → /preview/<slug>/dashboard/admin/*
  //   /*       → /preview/<slug>/public/*  (default: public site)
  let target: string;
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    target = `/preview/${slug}/dashboard/admin${pathname.slice("/admin".length)}`;
  } else {
    target = `/preview/${slug}/public${pathname === "/" ? "" : pathname}`;
  }

  const url = request.nextUrl.clone();
  url.pathname = target;
  return NextResponse.rewrite(url);
}

// Run on every request. The proxy itself returns NextResponse.next()
// early when host is not a demo subdomain — fast pass-through cost.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
