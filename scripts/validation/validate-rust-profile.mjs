import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const load = (relative) => JSON.parse(readFileSync(resolve(root, relative), "utf8"));
const profile = load("rust/profile.json");
const ids = new Set();
for (const slug of profile.slices) {
  if (!/^[a-z][a-z0-9-]*$/.test(slug) || ids.has(slug)) {
    throw new Error("Invalid or duplicate Rust slice slug: " + slug);
  }
  ids.add(slug);
  const canonicalPath = "frontend/slices/" + slug + "/slice.json";
  const descriptor = load("rust/rr-core/src/slices/" + slug.replaceAll("-", "_") + "/slice.json");
  const canonical = load(canonicalPath);
  if (descriptor.slug !== slug || canonical.slug !== slug ||
      descriptor.canonicalContract !== canonicalPath ||
      descriptor.implementation !== profile.id ||
      !Array.isArray(descriptor.provides) || descriptor.provides.length === 0 ||
      !descriptor.provides.every((cap) => canonical.contract?.provides?.tools?.includes(cap))) {
    throw new Error("Rust contract mismatch: " + slug);
  }
}
if (!ids.size) throw new Error("No Rust slices found");
console.log("Rust implementation contracts verified: " + ids.size);
