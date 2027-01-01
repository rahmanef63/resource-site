import { defineConfig, type Plugin } from "vite";
import vinext, { type VinextOptions } from "vinext";
import appConfig from "./next.config.mjs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { kvDataAdapter } from "@vinext/cloudflare/cache/kv-data-adapter";
import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const sharedBases = ["components/shared", "lib/shared", "shared"];
const exts = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
const COMP_SHARED_RE = new RegExp("(^|/)components/shared/(.+)$");

function resolveShared(rest: string): string | null {
  for (const base of sharedBases) {
    for (const ext of exts) {
      const candidate = path.join(root, base, rest + ext);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return null;
}

function sharedAliasFallback(): Plugin {
  return {
    name: "shared-alias-fallback",
    enforce: "pre",
    resolveId(source) {
      if (source.startsWith("@/shared/")) {
        return resolveShared(source.slice("@/shared/".length));
      }
      const m = source.match(COMP_SHARED_RE);
      if (m) {
        return resolveShared(m[2]);
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [
    sharedAliasFallback(),
    vinext({
      cache: { data: kvDataAdapter() },
      nextConfig: { ...appConfig, output: undefined } as VinextOptions["nextConfig"],
    }),
    cloudflare({
      configPath: "wrangler.worker.jsonc",
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
  environments: {
    rsc: { build: { rolldownOptions: { output: { entryFileNames: "[name].js" } } } },
    ssr: { build: { rolldownOptions: { output: { entryFileNames: "[name].js" } } } },
  },
});
