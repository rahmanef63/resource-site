# Rust Vertical Slice Architecture (experimental profile)

RR's existing folded slice.json contract stays the feature identity and
composition source of truth. Rust is a backend/core implementation target,
not a replacement for the Next.js or SvelteKit renderer. Each implementation
declares its own supported capabilities and points at the canonical contract;
do not claim frontend parity for a partial backend implementation.

## Rules

- P0: deny by default; authorization and validation at transport boundaries;
  do not expose unrestricted host filesystem or secrets. Prefer safe Rust,
  forbid unsafe in reusable pilot core. Treat OS paths, command input and
  symlinks as untrusted. Do not expose host paths through a virtual adapter.
- P1: module-first vertical slices; private internals, narrow public exports;
  transport handlers delegate to domain logic. No imports into another
  slice's private modules. Explicit dependencies via Cargo and public APIs.
- P2: rustfmt, Clippy, consistent names; 200 LOC is a review threshold, not
  an automatic reason to split cohesive code.
- Reuse-first: copy and own feature source when customization is required;
  depend on versioned crates for shared, stable behavior.
- Dynamic-first: typed configuration and registries where needed; avoid
  runtime abstraction when static dispatch is simpler.
- Contracts: existing slice.json schema remains intact. The experimental Rust
  implementation descriptor references the canonical contract and advertises
  a subset of its provides.tools. Keep transport serialization and OpenAPI/IPC
  compatibility explicit in future adapters.

## Distribution status

Rust source is available for manual inspection/copy only. No Rust flag in the
published rr CLI, no MCP catalog support, and no automatic UI integration yet.
Never add a Rust-only backend under frontend.frameworks as though it rendered
React or Svelte components.

## Quality gates

See [rust/README.md](../rust/README.md). The pilot workspace is isolated from
the existing Node packages. CI must verify fmt, check, Clippy and tests before
promoting this experimental profile. Validate capability/contract references
before adding a Rust installer. Production adapters require authorization,
bounded I/O, a capability-based filesystem design and integration tests.

## Promotion path

1. Validate the pilot.
2. Extend the existing registry and manifests with backend implementation
   metadata; keep the generated CLI/MCP/Builder surfaces in sync.
3. Verify the experimental Best Practice selector and generated AI prompts
   with compatibility regression tests for all current profiles.
4. Add copy installer and integration tests, then transport adapters.
5. Release only after CI, package compatibility and docs checks pass.
