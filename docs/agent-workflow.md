# Multi-agent development protocol

## Scope and release objective
Work only in rahmanef63/resource-site. The release objective is a documented, tested, reusable SvelteKit + Rust profile with native frontend/backend implementations where applicable, a clean scaffold, CLI/MCP distribution and a verified catalog coverage matrix. Existing Next.js remains supported. No downstream repository synchronization, comparison, PR, migration or deployment is part of this program. Consumer adoption requires a later explicit request. Use in-repository fixtures and temporary clean projects for acceptance tests.

## RR-001 reviewed baseline

The integration base is `rahmanef63/resource-site` at [`e5c5a9b3e1629b86d4b2b8a2325bdab77019406a`](https://github.com/rahmanef63/resource-site/commit/e5c5a9b3e1629b86d4b2b8a2325bdab77019406a). [Claim #65](https://github.com/rahmanef63/resource-site/issues/65) covers only this review. Production deployment, feature work and consumer adoption require separate evidence and authorization.

| Input | Review and evidence |
| --- | --- |
| [Rust pilot #61](https://github.com/rahmanef63/resource-site/pull/61) merged at `3dbd33f0c03d1e9cf01e9ede2dfd9c5e27b488d6` | The [Rust job](https://github.com/rahmanef63/resource-site/actions/runs/46153138727) passed. The [web gate](https://github.com/rahmanef63/resource-site/actions/runs/46153138706) on this historical merge was cancelled. Use the later combined baseline for web verification. |
| [Governance #63](https://github.com/rahmanef63/resource-site/pull/63) merged at `e5c5a9b3e1629b86d4b2b8a2325bdab77019406a` | All eight checks on the combined commit passed, including [task validation](https://github.com/rahmanef63/resource-site/actions/runs/46153433910), [web and CLI checks](https://github.com/rahmanef63/resource-site/actions/runs/46153433928) and [Rust verification](https://github.com/rahmanef63/resource-site/actions/runs/46153433973). |

The experimental [Rust profile](../rust/profile.json) exposes only `file-explorer.list` against virtual memory. Its [implementation descriptor](../rust/rr-core/src/slices/file_explorer/slice.json) references the [canonical slice](../frontend/slices/file-explorer/slice.json). The profile has no transport or host filesystem access. The existing Next.js runtime and SvelteKit distribution remain supported.

To reproduce the baseline review, run `node scripts/validation/validate-agent-tasks.mjs` and `node scripts/validation/validate-rust-profile.mjs` from the repository root. At this revision the checks cover 30 task definitions and one Rust implementation. The GitHub claim records active ownership. An independent P0 reviewer must confirm the evidence before dependent work begins.

## Canonical records
- AGENTS.md: binding common policy; CLAUDE.md: existing RR-specific conventions.
- agent-tasks.json: versioned planned backlog (IDs, priorities, roles, write scopes, dependencies, acceptance); status here is planning status, not a live claim system.
- Live claim ledger: use one GitHub issue/PR thread per task or the orchestrator's atomic claim store, with a single integrator as authority. Never treat Markdown edits as atomic distributed locks.
- Each agent receives only task ID, relevant contracts, exact base SHA, approved paths, test commands and acceptance. No credentials or private context in task handoffs.

## Start / claim / finish
1. Integrator verifies target and current main; review RR governance #63 and Rust pilot #61 before dependent work; #62 is optional historical maintenance, not a prerequisite unless a specific current implementation requires it. Do not spend the program reconciling stale branches.
2. Integrator assigns a ready task only when all dependencies have accepted PR evidence. Record owner/run ID, actual provider/model, base SHA, branch, exclusive write paths, lease/heartbeat and expiry in the live ledger. An expired lease is not automatic permission to edit: inspect branch and checkpoint first.
3. Agent creates an isolated worktree from the approved base, checks clean status, reads relevant code and reuses established patterns. Declare any extra paths before editing. Stop on overlapping ownership, unexpected sensitive data or changed contract.
4. One task = one narrow branch/PR by default. A child task uses accepted base or an explicitly stacked PR; do not develop against speculative contracts.
5. Agent posts checkpoint: task, commit SHA, paths, command outcomes, evidence links, failures, next action. Close claim only after handoff; reviewer verifies independently. Requeue failures with context; no endless retries.
6. Integrator merges only authorized, tested, nonconflicting changes in DAG order. Re-run on combined head. Record rollback ref and deploy only when explicitly in scope.

## Provider routing (recommended, not availability claim)
| Role | Model tier | Typical provider |
|---|---|---|
| Integrator / security / architecture | high reasoning | OpenAI, Anthropic, or equivalent verified capability |
| Rust / contracts / complex debugging | high reasoning | OpenAI, Anthropic, or equivalent |
| TypeScript / Svelte / CLI / MCP implementation | medium or high based on complexity | Any connected coding provider with required tool access |
| Tests / docs / catalog / inventory | medium or low for mechanical work | Any verified provider |
| Independent QA | medium/high, preferably different model/provider from implementer | Any verified provider |

Start with at most 4-6 ready agents, increase only when machine capacity and claims permit. Use high-tier models for critical reasoning, not simple inventory. No assumption of model access, quotas or execution. Independent P0 review must not be the implementing agent.

## Parallel schedule
- Wave 0: RR-001 baseline and RR-002 threat model; RR-004 and RR-026 catalog inventory after baseline. Integrator accepts contract design before dependent code.
- Wave 1: RR-003 contract and RR-025 applicability roadmap; then RR-005 core, RR-008 registry, RR-011 web and RR-027 Svelte starter when dependencies allow. These may proceed in parallel once their dependencies are accepted.
- Wave 2: RR-006 pilot, RR-007 template, RR-018 audits, RR-021 docs, then RR-009 CLI and RR-013 catalog when ready.
- Wave 3: RR-010 MCP, RR-012 builder, RR-014 transport security design, RR-019 CI, RR-020 regression, RR-022 audit docs.
- Wave 4: RR-015 Rust transport and RR-016 TS adapter in parallel only after RR-014; RR-017 Svelte after TS. RR-006 and RR-015 share a write scope and must be serialized.
- Wave 5: RR-028 hybrid starter, RR-029 catalog completion (generate scoped per-slice child tasks from inventory; all must be accepted), RR-023 independent QA and RR-024 integration/release review. RR-030 prepares downstream adoption documentation only, after release readiness; no consumer changes.
Dependency graph, not wave labels, is authoritative. Same-path conflicts override concurrency.

## PR requirements
- Task ID, source/target repository, exact base and head commit, affected paths.
- Description of behavior and existing implementation reused.
- P0/P1 compliance or documented P1 exception, negative tests, regression matrix.
- Commands and outcomes (pass/fail/not run), evidence links, limitations, rollback, reviewer and blockers.
- No claim of deployment from a stale alias or a green build alone.

Run node scripts/validation/validate-agent-tasks.mjs to check backlog structure and dependency cycles. This does not enforce live locks or branch protections. Native project gates still apply.
