# 2.5: prerequisites for the dedicated FULL QA run

Scope: PR #480, current 2.5 branch. The candidate pair remains
`86de69c26830354251ff26f346e1a02afd93d4f6` (Frontend) /
`8e71a8383503337061f1a11a06aabf74313a0da5` (Backend).
Nothing here grants permission to enable workflows, merge or write remotely.
No Production, shared QA, FQ-R01, common `/test/` or shared secrets are part of this package.

| Finding | Change and evidence |
|---|---|
| B01 | Generate the three fixed synthetic tenders, their relationships and finalized snapshot in the same transaction as B02. The generator contains no data copied from shared QA or Production. Retained fixtures are checked by exact ID, status and participants in FULL preflight. |
| B02 | Bind the reviewed Backend linked-award SQL to `freight_qa_task25dec10`. The input stays in the Backend repository at the pinned candidate. Its Git blob is `554a1841c130234a36b0dfce8e3eb3b3d7ae7d01`; its digest is verified before adaptation. The existing unconditional index is replaced only after catalog validation. Add and check the validated FK, three partial indexes and guards; retain immutable history and legacy readiness 8/8. |
| B03 | Carrier preflight and refresh accept the exact dedicated receipt only on the protected workflow. Shared QA keeps its original guard. |
| B04 | MAP50 verifies the protected receipt before starting browser creation and selects the bound route for its API helper. |
| B05 | The dedicated API bundle resolves the required public facilities using reviewed OpenStreetMap feature revisions and the pinned Backend parser. It does not submit a secret or send the facility query to the shared sidecar. Other public places follow the existing Backend resolver; no private address is added to the public catalogue. Port and station buildings mapped as areas have an approximate center, never a claimed entrance or confirmed location. The catalogue and sources enter the package hashes. |
| R02 | The dedicated SECURITY scenario creates its own ordinary, unassigned shipment through the real authenticated API alongside the two auction fixtures. It checks the Owner's exact readback and verifies denial for that particular order, never chooses an arbitrary historical shipment. The ordinary QA path is unchanged. |

Public data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
Pinned [Beijing node v26](https://www.openstreetmap.org/node/269996666/history/26),
[Zabaykalsk way v10](https://www.openstreetmap.org/way/110625723/history/10),
[Kaliadzičy node v12](https://www.openstreetmap.org/node/288115364/history/12),
[Yantian way v10](https://www.openstreetmap.org/way/261283912/history/10).
Area coordinates are the centers of the source node bounds; review against those public source features.

## Protected rehearsal and handoff

1. Until independent acceptance of the exact SHA and administrative conditions of 2.5.3,
   do not enable or dispatch the workflows or execute remote SQL.
   Verify the staging project ref at both the administrative layer and the database connection.
   Establish exclusive administrative control (including the SQL-over-HTTPS path);
   wait for active requests and leases to drain. A scan showing zero active writers
   is not a guarantee against concurrent administrative writes.
2. Capture encrypted staging rollback evidence outside the repository before the rehearsal:
   exact function definitions/owners/ACLs, trigger/index definitions, affected DDL and
   fixture counts, fingerprint and protection state of the dedicated schema and its shared neighbors.
   Prepare and independently verify how to restore that exact state before any apply.
3. Extract the exact SQL from the pinned Backend commit (do not put SQL dumps or generated SQL in this PR):
   `git -C "$BACKEND_CHECKOUT" show 8e71a8383503337061f1a11a06aabf74313a0da5:staging/linked-auction-award/award-history-candidate.sql > "$PRIVATE_WORKDIR/task25-award-source.sql"`.
   Generate rollback-only SQL locally with
   `node scripts/release/task25-qa-provision-sql.mjs "$PRIVATE_WORKDIR/task25-award-source.sql" > "$PRIVATE_WORKDIR/task25-rehearsal.sql"`.
   Verify its hash and use the approved staging PostgreSQL client with
   `ON_ERROR_STOP` and a single connection. Confirm that 24 rows are visible
   inside the transaction and zero were retained after ROLLBACK, older selections
   and adjacent schemas are unchanged, and readiness reads 8/8 before and after.
   On any error, stop and roll back in that same connection; no retry on a different target.
4. Only after independent approval of rehearsal evidence and permanent dedicated QA changes,
   render `task25ProvisionSql('apply', pinnedBackendSqlBytes)` from the same reviewed source and verify
   the only byte difference is the final transaction terminator. Execute it once
   in the same protected conditions; then read back the three fixtures and the
   linked award readiness. If any validation fails, stop; do not remove audited
   records or disable immutable triggers as a recovery shortcut.
5. Proceed through protected PREPARE, authenticated probe and cleanup, then one FULL.
   Required live evidence includes exact API and broker revisions, no residual
   sessions/leases, private Storage write/read/delete with provider readback, real
   renderer and public place resolution, signing seed and PDF runtime readiness,
   all 24 mandatory groups and all 37 exact scenario results. Provider reachability
   and live performance are not established by local fixture/compile tests.
