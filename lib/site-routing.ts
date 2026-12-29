import { site } from "./content/site";
import { SLUG_ALIASES } from "./content/slice-aliases";

const legacyHost = new URL(site.legacyUrl).hostname;
const canonicalHost = new URL(site.url).hostname;

// Keep both hosts callable until legacy dependencies and cached redirects
// have been accounted for. Never forward a request body across origins.
/** Per-page HTTP canonical, excluding private, preview, API and asset surfaces. */
export function canonicalResourceUrl(requestUrl: URL): URL | null {
  if (requestUrl.hostname !== canonicalHost && requestUrl.hostname !== legacyHost) return null;
  const path = requestUrl.pathname;
  if (/^\/(?:api|admin|admin-login|preview|_next|brand-assets)(?:\/|$)/.test(path)) return null;
  if (/\.[a-z0-9]+$/i.test(path)) return null;
  const target = new URL(site.url);
  const slug = /^\/slices\/([^/]+)\/?$/.exec(path)?.[1];
  target.pathname = slug && Object.hasOwn(SLUG_ALIASES, slug)
    ? "/slices/" + SLUG_ALIASES[slug]
    : path;
  return target;
}
