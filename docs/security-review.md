# RR-002 security review for SvelteKit and Rust

[Assignment #68](https://github.com/rahmanef63/resource-site/issues/68#issuecomment-8203102065) covers `rahmanef63/resource-site` at the historical baseline [`62c4d6777cefca5eadb78171180e9435a78f85c4`](https://github.com/rahmanef63/resource-site/tree/62c4d6777cefca5eadb78171180e9435a78f85c4). All source paths below refer to that revision. Evidence is limited to tracked files and GitHub Actions results. No new tests, production requests or consumer operations were performed.

## Threat model and observed boundaries

| Boundary | What needs protection | Evidence at the reviewed revision |
| --- | --- | --- |
| Browser and demo hosts → RR administration | Admin identity, sessions and private responses must stay isolated from anonymous visitors and demo users. | `proxy.ts` distinguishes demo routes from RR administration. `app/admin/layout.tsx` also checks the session. `lib/admin-auth.ts` signs a readable email and expiry payload for 24 hours. `app/api/admin/login/route.ts` sets a Secure, HttpOnly, SameSite=Lax cookie and falls back to per-instance throttling if Convex fails. |
| Client → server and MCP | Untrusted inputs must have bounded processing cost and must never grant additional capabilities. | The login handler calls `req.json()` and converts fields to strings without an explicit local byte limit. `packages/mcp/src/http-helpers.mjs` caps JSON bodies at 1 MiB. `packages/mcp/src/http-transport.mjs` sets 10-second header and 30-second request timeouts. These limits apply to that HTTP implementation. |
| Application → Rust core | A caller must only see authorized virtual metadata. | Under `rust/rr-core/src/slices/file_explorer/`, `slice.json` declares only `file-explorer.list`, virtual memory and no transport. `service.rs` seeds trusted metadata, validates paths and collects direct children. It sets no explicit path, node or result count limits. `tests.rs` contains path, listing and error cases. |
| Registry and dependencies → installed code | Untrusted metadata or packages must not change the selected capability, expose secrets or overwrite owned files. | `packages/cli/lib/load-contract.mjs` reads the folded contract. `packages/mcp/package.json` specifies a packaged runtime sync check. `rust/Cargo.lock` lists only `rr-core`. |

## Open gates

- **Dependency audit.** [CI run 52634533684](https://github.com/rahmanef63/resource-site/actions/runs/52634533684) failed the root audit and skipped the CLI audit. [Maintenance #69](https://github.com/rahmanef63/resource-site/issues/69) reports seven production dependency entries and owns the root and `packages/cli/` copies of `package.json` and `package-lock.json`. Require both audit results on the corrected revision under [the existing workflow](https://github.com/rahmanef63/resource-site/blob/62c4d6777cefca5eadb78171180e9435a78f85c4/.github/workflows/ci.yml) and `scripts/security-audit.mjs`. Preserve the threshold and existing exception scope.
- **Rust exposure.** Keep the [pilot](https://github.com/rahmanef63/resource-site/blob/62c4d6777cefca5eadb78171180e9435a78f85c4/rust/rr-core/src/slices/file_explorer/service.rs) isolated pending RR-006 bounds evidence and the RR-014 transport contract. Require explicit limits and tenant authorization before enabling RR-015. Host access and remote seeding remain outside scope.

## Planned negative tests

Use synthetic identities, two isolated virtual roots, mocked providers and disposable RR fixtures. Pair each rejection with a valid control. Record the exact candidate SHA, fixture, command, expected and actual result, and any skipped case.

### Administration and routing

- [ ] Request protected SvelteKit pages, server data, actions and endpoints directly with absent, invalid, expired and unauthorized sessions. Expect a login redirect for documents and denial for protected operations, with no private response, shared cache entry or mutation.
- [ ] Reject cross-origin state changes. Verify logout clears the cookie. Confirm demo hosts cannot reach RR administration and redirects stay on approved origins. Check `lib/content/site.ts` and `lib/site-routing.ts` against the intended `resource.rahmanef.com` origin. The reviewed source designates that host as legacy.
- [ ] Mock limiter failure and missing configuration. Confirm the fallback returns 429 with `Retry-After` beyond five attempts in 15 minutes per instance. Missing authentication configuration must never issue a session.

### Inputs, transport and virtual files

- [ ] Reject malformed bodies, wrong field types, unsupported versions and undeclared operations before dispatch. Test configured byte, depth, time and output limits at the boundary and one unit beyond. Include streamed bodies without a declared length. Confirm bounded errors and cancellation of unfinished work.
- [ ] Derive identity, tenant and root from trusted server state. Reject cross-root listings, mutations and remote `seed` requests. Verify responses contain only direct children and cannot disclose another root through parent metadata or errors.
- [ ] Extend `tests.rs` with control characters, malformed segments, excessive path depth and oversized trees or listings. Verify stable errors, unchanged state and zero host filesystem calls. Reject symlink escapes separately in the CLI copy fixture.

### Secrets and distribution

- [ ] Use synthetic secret markers and inspect client bundles, rendered HTML, serialized server data, logs, errors, MCP results and package contents. Expect no markers or session tokens. With optional providers disabled, expect no provider calls.
- [ ] Reject inconsistent slug, version, capability or source path across the canonical contract, manifest and packaged runtime. Verify dry runs write nothing and failed installs preserve existing files.
- [ ] Check lockfile integrity, package origins, lifecycle scripts and packed contents against the reviewed source. Fail on unexpected dependency changes or incomplete audit reports. Run locked Rust checks and require `cargo audit` before production release with external crates.

An independent non-author reviewer must verify the evidence and open gates under [the agent workflow](agent-workflow.md). This document grants no release approval. Rollback consists of reverting `docs/security-review.md` alone.
