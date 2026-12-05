# Unified QA migration — 2026-12-05

Status: implementation in progress; no production authorization.

Scope: all old, deferred and newly accepted tasks across both Freight Quotes repositories. Existing task identifiers and frozen candidate pairs are preserved. Previously passed checks are historical evidence, not automatic acceptance under the replacement system.

## Current main findings

- Frontend isolated-qa-oidc-browser.yml (957 lines) runs the primary live scenarios as steps of one real-qa job. A dependency-aware schedule is needed, with explicit isolation of credentials, data, files and reports.
- The Backend release-stabilization.yml manual regression, backup-safety and schema-transition jobs all target freight-mac-qa. The protected locked-backend-regression.yml already has hosted independent jobs; retain existing trusted execution paths and avoid redundant checks.
- Frontend release-stabilization.yml already runs two regression jobs in parallel; preserve coverage and evidence contracts.
- BUSINESS_API readiness outputs (`mode_ready`, `tender_ready`, `audit_ready`) are produced by `tests/task12-business-api.e2e.mjs`; the absence of shell-level assignments was not a defect. The dependent steps still require these outputs and successful business evidence.
- owner-portal-release.yml requires verify, backup and staging re-attestation; these are protected release gates, not candidates for removal.

## Migration acceptance

1. Read the current approved regulation and map exact A–G definitions and task registry IDs to required checks. Unclassified or unmapped tasks cannot receive acceptance.
2. Inventory all required legacy checks in both repositories. Preserve identifiers, coverage, historical candidates and evidence. Do not equate fewer jobs with fewer tests.
3. Build a dependency and shared-resource graph for each plan. Parallelize only independent isolated groups; preserve stateful chains and performance isolation. Never share mutable browser sessions, request IDs, report paths or fixture namespaces across concurrent jobs without verified safety.
4. Bind evidence to exact frontend/backend SHA, plan version, check ID and relevant fixture/environment identity. Retry failed, missing and blocked checks plus invalidated dependent checks. Reuse only independently verified, still applicable success evidence. New candidate changes require impact revalidation.
5. Report exact success/failure/skipped/cancelled/blocked/missing counts and elapsed time. Required skipped or missing checks block full acceptance. Diagnostic runs do not issue release approval.
6. Connect the common planner to actual Backend and Frontend jobs and a single protected dispatch route with automatic inputs. Preserve credential boundaries, staging/production isolation, owner approval, backup and rollback. No new keys or runners.
7. Prove behavior on a deferred task and a new test task in isolation before enabling the new route. No production publication as part of this migration.
8. Resume deferred updates only after the new system itself passes acceptance and the Owner authorizes resumption.

The first implementation is a pure dependency/resource planner with unit tests. It does not yet execute workflows, authenticate evidence or authorize release. Default maxParallel=4 is a provisional implementation limit, not a change to the regulation; choose real capacity after isolation and timing measurements.

## Normative source and diagram comparison

Approved v1.9, 04.12.2026: https://docs.google.com/document/d/1OA6Dxs-j0NAGhbhZBmzjr8cq5XzPWD_I/edit
Existing authorized infrastructure issue: Frontend #339 (F/P1), related Backend #153. No new issue.
Use Appendix C.1 and C.1.1, rather than the simplified chat diagram; the regulation also specifies cumulative verified PASS, resource-scoped locks and separate integration of independent IM. The Owner approves category and priority (§2.4); recommendations are automatic. Full regression is weekly, critical, unproven reuse or Owner-directed (§4.3), not indiscriminately for every small change. Technical acceptance requires §4.6(10): two independent candidates, concurrent groups, no drift, shared-resource collision, intentional failure and targeted retry, early orchestrator failure, integration, protected sequential release/rollback, Owner button and evidence reporting. Existing protection stays until Owner acceptance. The Owner's latest instruction defers FQ-R01 and other updates; this draft does not change their lock or publish them.

## Implementation and remaining blockers

- The new planner consumes the existing 24-group `qaGroupDependencies` from `qa-impact-plan.mjs`, not a second hand-maintained dependency list. Existing `planGroupRetry` and protected evidence validation remain intact.
- Existing PR quick checks now include an early, offline orchestrator-preflight job before the matrix. It checks dependency and resource conflicts, bounded parallelism, coverage, invalidation and status reporting. No new workflow or credential.
- Live QA still shares one credential/session namespace and scratch state; the current selector explicitly requires one real-qa job. Its execution cannot be safely split merely by changing YAML. Review the existing broker policy, fixture ID lifecycle, artifact provenance and compile/retry validation together; preserve all 24 groups and 37 required scenarios when the full suite applies. The planning core defaults to a conservative shared-state lease and cannot authorize a real execution or publication. Proposed isolated resource maps must be verified by actual runs.
- Current planning waves are a safe bounded prototype, not proof of optimal scheduling or of the P90 ≤12 minute goal. No arbitrary new resource capacity is approved.

## No-input QA continuation and additional isolation
- The default protected dispatch now checks the most recent exact-revision, same-candidate completed sources. Verified failed full runs with reusable independent groups select a targeted retry; a verified completed selected retry selects the existing cumulative compiler on the next default dispatch. Missing/stale/ambiguous/unverified evidence falls back to full coverage. Explicit diagnostic and weekly modes remain separate. This does not auto-dispatch a second run, grant release approval or publish.
- The non-Owner private-denial actor set uses a bounded two-context executor, after OWNER_ALIGNMENT has created and verified its shared read-only attachment reference. Mixed mode and Owner draft creation remain serial.
- Remaining mutable scenario chains retain the shared staging lease until their fixture and API isolation is proven. The existing final compiler, cleanup, rollback and Owner publication gates remain unchanged.

## Offline infrastructure acceptance rehearsal
The existing preflight runs two independent synthetic loopback APIs and real child processes with isolated receipt files. It checks overlap, shared lease exclusion, deliberate child failure, dependent blocking, exact targeted resume without rewriting successful evidence, and rejection before expensive execution. This is not a protected 37-scenario run and does not authorize publication. The runner executor now accepts caller-validated reusable successes; it does not trust or authenticate those successes on its own.

## Candidate verification update — 05 December

- Backend private continuation queue has passed a networkless PG17 rehearsal with synthetic cron/net adapters; actual provider scheduling and autonomous continuation remain unverified. Frontend polling is observation-only. No production migration is applied or authorized.
- Both pairs of reviewed read-only E2E groups retain parallel execution on a selected retry when both are selected; a single selected group uses its individual gate.
- CABINET_MATRIX now requires measured two-context overlap and the exact 96 role/language/viewport/screen cells in every protected execution, not just a cabinet-only diagnostic. Missing, duplicate, misassigned and non-transient failures block the group. The live protected acceptance still needs to demonstrate this; code and PR checks are not equivalent to that evidence.
- Mutable chains and two-candidate real isolation remain open; do not infer full isolation or 37/37 from PR green checks.
