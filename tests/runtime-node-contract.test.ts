// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const dockerfile = readFileSync("Dockerfile", "utf8");
const sanitize = JSON.parse(readFileSync("node_modules/sanitize-html/package.json", "utf8"));

describe("production Node runtime contract", () => {
  it("uses Node 22 for both site build and runner because patched sanitize-html requires it", () => {
    const bases = [...dockerfile.matchAll(/^FROM node:(\d+)-alpine(?: AS \w+)?$/gm)].map((match) => Number(match[1]));
    expect(bases).toEqual([22, 22]);
    const manifest = JSON.parse(readFileSync("package.json", "utf8"));
    const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
    expect(sanitize.version).toBe("2.19.0");
    expect(manifest.dependencies["sanitize-html"]).toBe(sanitize.version);
    expect(lock.packages["node_modules/sanitize-html"].version).toBe(sanitize.version);
    expect(sanitize.engines?.node).toContain(">=22.12.0");
  });

  it("keeps production site context free of tests and MCP package source", () => {
    const dockerignore = readFileSync(".dockerignore", "utf8");
    expect(dockerignore.split(/\r?\n/)).toContain("tests");
    expect(dockerignore.split(/\r?\n/)).toContain("packages");
  });

  it("keeps the standalone MCP container independent on its own Node base", () => {
    const mcpDockerfile = readFileSync("packages/mcp/Dockerfile", "utf8");
    expect(mcpDockerfile).toContain("FROM node:20-alpine");
  });
});
