# Task 2.5: isolated broker cutover and recovery

This is staging only. An Actions success for the probe is not an authorization
to restore the schema, close the QA window, or publish production.

## Before opening the window

- Independently review the exact Frontend and Backend candidate SHA and the
  archived v9 package in the private Backend evidence. In staging, confirm
  project `ibclzdkxiozbzmniiygv`, broker slug `freight-qa-credential-broker`,
  active revision, package files and digests, and the QA API revision. Confirm
  the incident operator can reach the authorized staging management and
  database surfaces. No production project or credentials may be used.
- Keep OIDC browser, Task 1 + Task 2 observer, locked staging, and published
  browser workflows disabled. Check all active and queued Actions states.
  Also exclude other direct writers to the QA schema. Do not start if any
  are active. Establish and preserve the closed admission/drain window.
- At the staging-only switch, freeze other deployments. Deploy the reviewed
  three-file source bundle with the same entry point, import map and custom
  GitHub OIDC validation as the archived v9. Read back the live source,
  provider revision and digest. Set repository Actions variable
  `FREIGHT_QA_BROKER_WINDOW` to `revision:provider-sha256:eu-central-1` and
  read it back while the workflow is still disabled. Both regular jobs are
  excluded by any nonempty value. Only afterwards enable the OIDC workflow
  for the two controlled dispatches, leaving the other workflows disabled.

## Proof and recovery

- Dispatch `broker_probe` with `revision:provider-sha256:normal`, once. The
  intent artifact is uploaded before any broker call. For each observable
  response join the sanitized request ID and region from the request artifact
  with the staging Functions invocation log; confirm the actual deployment
  ID/revision matches the independently approved bundle. A missing log or
  mismatched region/revision is not proof. Optional HTTP headers or the
  Management API alone are not runtime identity.
- Before the blocked phase capture counts and deterministic row digests of
  the affected staging tables in a read-only transaction. Hold the existing
  QA advisory barrier, dispatch `revision:provider-sha256:blocked` as a fresh
  run. That run only attempts `finish` and has never issued a lease: the
  reviewed broker rejects foreign leases even when the barrier is absent.
  Require the exact 503, join the invocation to the same deployment, and
  compare the five tables (accounts, sessions, ci_credential_leases, requests,
  notifications) before/after before accepting "no write". Release the
  diagnostic barrier by rollback. Do not publish raw records or secrets.
- On cancellation, timeout, malformed response or missing proof, disable the
  OIDC workflow again and leave the variable set. Wait for in-flight calls to
  drain. Use the durable intent (project, actor, run ID and attempt) to check
  the exact synthetic account, its sessions and its lease under staging-only
  database access. A missing result or lease mismatch is not a successful
  cleanup. If the run still owns a live lease or left sessions, use the
  approved guarded staging recovery procedure to revoke those sessions,
  invalidate that synthetic credential and close only that run's lease.
  Re-read independently; never clear the variable based on timeout alone.
- If the candidate fails and rollback is needed, with admission still closed
  rebuild from the archived v9 source and manifest with the same project/slug,
  entry point, import map and custom OIDC validation. Read back all three
  files and config against the archived source. The provider may allocate a
  new revision number; do not require it to be literally v9. Do not reopen
  the QA workflow until cleanup, the rollback identity and the independent
  decision have been recorded. No production action is authorized by rollback.
- After successful normal and blocked proofs, disable the OIDC workflow and
  verify the queue is empty. Keep the existing protected QA schema transition
  and independent acceptance separate; clearing the window variable and
  reopening ordinary workflows must be separate, deliberate operations.

## Separate task 2.5 QA contour (not the shared-broker revision probe)

Keep the nonempty repository variable throughout the dedicated sequence:
`task25-prepare` for PREPARE ISOLATED 2.5, `task25-probe` for the live probe,
and `task25-full` for the standalone FULL invocation after the exact successful
probe. Give `task25_probe` the successful PREPARE run ID as `source_run_id`.
Only the Owner's first-attempt protected PREPARE run on the same main SHA,
at most 24 hours old, is accepted. Its artifact must match live API and broker
identities and package hashes before the probe can request a session. A recovery
rerun uses the original intent including its PREPARE run ID and does not download
or revalidate the possibly expired prepare artifact. Never clear the variable between phases. Ordinary and scheduled QA,
shared STAGING ONLY, manual RECOVER STAGING, legacy published browser/legacy
broker probe and maintenance QA deploys are not part of this window. An
automatic rollback already owed to a failed ordinary staging run must still
finish; drain it before opening the dedicated window.

If the dedicated probe is interrupted, retain `task25-probe` and rerun only
that original GitHub run. Its later attempt may load the saved intent and
reconcile the original fixture; it cannot issue credentials or create a FULL
receipt. If the previous upload's state remains ambiguous, stop with the
marker intact and reconcile the exact Storage object, session and lease before
any new probe. Only a new successful first-attempt probe can qualify for FULL.

The dedicated FULL source preflight verifies the three retained synthetic
SECURITY tenders and their exact participants in the dedicated schema before
credentials are issued. A missing case is a blocker, not permission to use
shared QA or skip SECURITY. Prepare only the approved synthetic fixture data
via a separately reviewed, scoped staging operation; do not copy business data.

The proposal at `scripts/release/task25-security-rehearsal.mjs` generates
SQL with a final ROLLBACK only. It reconstructs three test cases from fixed
synthetic inputs, not from shared snapshots. It includes a read-only archive
link for the finalized privacy case and neither creates a live auction nor
restores source orders, documents or selections. The pinned Backend's terminal
detail path reads the prepared snapshot; it does not require resolving a
live auction award. Review the generated SQL, verify the exact staging
project and an exclusive window, and use a strict client before any remote
dry run. Permanent writes are not included in this proposal.

Fixture presence does not replace the linked-auction schema contract needed
by the other SECURITY and BUSINESS scenarios. This staging contour must
also have the pinned award-history migration's column, constraints, indexes
and guards; review an explicitly staging-scoped adaptation separately. Never
execute the original migration with its default `freight` schema on this
contour or disable the existing guards to make a rehearsal pass.

Before entry and each handoff, read back the window value and verify relevant
current and historical QA, staging, maintenance and release queues have no
other pending, queued, requested, waiting, or in-progress runs. Keep unrelated
QA workflows disabled, including historical workflows that do not read this
variable. Repo configuration variables are read at queue time; a repository
variable change is not a way to cancel or retag queued jobs. Keep the existing
shared Actions concurrency lease; it is not a multi-run lock or a Supabase
administrative lock. Use an exclusive staging administration window with no
other dashboard, CLI, Management API or cross-repository deployment writers.

Supabase's deploy endpoint can update an existing slug. The before/after
provider reads detect drift but do not make an absent check and deploy atomic.
If administrative exclusivity cannot be established, do not create missing
slugs. If readback observes an unexpected revision or package, stop without
adopting or automatically removing it. Reopen ordinary QA only after required
cleanup and independent acceptance are recorded and all relevant queues drain.
