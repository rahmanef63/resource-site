# Rust vertical slices (experimental)

This is an additive backend/core profile; RR's existing React and Svelte
distribution and Convex contracts remain unchanged. No Rust toolchain is required
to install the existing JavaScript packages.

## Module-first layout

```text
rust/rr-core/src/slices/<slug>/
  mod.rs       # narrow public API
  model.rs     # typed DTOs and domain errors
  service.rs   # business logic
  tests.rs     # local tests
  slice.json   # implementation descriptor pointing to canonical contract
```

Add private handlers, repository/adapters or config only when needed.
Promote a slice to a separate crate in the workspace when independent
distribution or a stronger dependency boundary warrants it.

## Pilot

File Explorer implements the read-only list operation over a virtual tree.
It deliberately has no host filesystem access, HTTP server, credentials, or
mutation endpoint. The seed API is for trusted metadata. Its public Rust types
correspond conceptually to FsList/FsEntry but are not a serialized REST adapter.
The canonical feature contract remains in frontend/slices/file-explorer/slice.json.
Only the implemented capability is declared in the Rust descriptor.

## Verify

From this directory, with Rust stable (minimum 1.85), rustfmt and Clippy:

```sh
cargo fmt --all -- --check
cargo check --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
```

Run cargo audit after installing cargo-audit before a production release with
external dependencies. This pilot has no external Cargo dependencies.

From the repository root, run `npm run validate:rust-profile` to check the
canonical contract reference and capability subset. This check is also in
`slices:check` and does not require installing a Rust toolchain.

See [Rust vertical slice best practice](../docs/rust-vertical-slices.md).
