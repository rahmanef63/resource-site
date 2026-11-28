import { describe, expect, it } from "vitest";
import { activeBestPracticeTechs, bestPracticeSelectionKey } from "../lib/content/best-practice-techs";
import { buildBestPracticesPrompt } from "../lib/content/best-practices-prompt";

describe("experimental Rust best-practice profile", () => {
  for (const frontend of ["nextjs", "svelte"] as const) {
    for (const convex of [false, true]) {
      it(`preserves ${frontend} + convex=${convex} when Rust is disabled`, () => {
        const base = { frontend, convex };
        expect(bestPracticeSelectionKey({ ...base, rust: false })).toBe(bestPracticeSelectionKey(base));
        expect(activeBestPracticeTechs(base)).not.toContain("rust");
        expect(buildBestPracticesPrompt(base)).not.toContain("Rust guard:");
      });
      it(`adds Rust to ${frontend} + convex=${convex}`, () => {
        const selection = { frontend, convex, rust: true };
        expect(activeBestPracticeTechs(selection)).toContain("rust");
        expect(bestPracticeSelectionKey(selection)).toMatch(/\+rust$/);
        const prompt = buildBestPracticesPrompt(selection);
        expect(prompt).toContain("Module-first vertical slices");
        expect(prompt).toContain("cargo clippy");
        expect(prompt).toContain("experimental backend/core");
      });
    }
  }
});
