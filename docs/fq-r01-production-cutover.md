# FQ-R01 production cutover — BLOCKED pending protected transition
Дата: 04.12.2026. Runtime lock: frontend `1ea6e81aa2557fe165af13d353891d4c124fdcdf`, backend `fcde6f8915a788dc0548bcd013c6d0b120ec5b62`.

## Previous broad candidate acceptance — historical only
The following three receipts belong to the superseded pair `fb34bbec2993d0683da3a995a7faebe01603729d` / `b19d1d0a358ddc0ff5b2ab7f672830c863c2555c`. They are not release evidence for the narrow pair. New protected evidence is mandatory.

## Historical evidence
- Authenticated cumulative E2E: run 47412248459, 37/37, protected receipt.
- Frontend: run 47414409344, both regression jobs successful.
- Backend: run 47417471915, regression, backup-safety and schema-transition successful.
- Last verified published root: SH-01.30.88 v, run 47352876480. The new notes propose SH-01.30.89; the live manifest must independently confirm the predecessor before release.

## Production read-only observation
The production catalog shows zero of three new award_id columns, zero of two composite keys, the linked-auction column present, the old booking index present and the new registration guard absent. The protected FQ-R01 production guard remains mandatory. Supabase inventory observed 18 active API functions and one geo-import function. Counts are an observation, not an allowlist or proof of readiness.

## Preparation, not publication
Use the existing Maintenance provider bundle-only verification workflow, mode `fq-r01-prepare`, only after Owner-approved merge. The root audit and provider preparation run independently. The provider job must compile exact fenced legacy and original rollback packages for every current API, preserve all active function identities, versions and bundles, and report productionAuthorized=false. The geo importer and direct database/storage/background writers require separate verified coverage. Do not treat compile-only success as a deployed fence, verified backup, or authorization.

## Required protected switch (not implemented by this PR)
1. Prove complete current writer inventory and compatible fence source, including background writers, stale sessions and browser drafts; verify actual provider bundle readback and rehearsal of activation/rollback without live writes.
2. Establish the release-day encrypted backup, ciphertext readback and isolated recovery evidence. Keep the existing protected release credentials and exact-pair approvals. Confirm all three acceptance receipts remain valid.
3. Before changing the schema, prove every legacy API rejects new requests during migration and in-flight requests drain under the same advisory lock. Freeze or otherwise account for all other writers using existing reviewed maintenance controls. No unreviewed deployment or direct SQL change.
4. Execute the exact digest-bound FQ-R01 transaction using the existing backend packager; preserve and compare all historical rows within the transaction. Confirm the full production catalog and target API identity independently.
5. Verify the new authenticated Owner cabinet and compatible root before allowing business writes. Confirm the published root, API and database pair. Reject stale clients.
6. Before the schema commit, recovery may restore unchanged legacy packages only if the legacy catalog and data are proven intact. After commit, never blindly restore old Pages or old API writers. After any new-schema business write, only forward-compatible recovery is allowed unless the Owner approves a separate data-preserving recovery plan supported by tested recovery evidence. The existing generic Pages-only rollback does not satisfy this requirement.

No production change or approval is made by this preparation. `FQ_R01_PRODUCTION_SCHEMA_TRANSITION_NOT_AUTHORIZED` stays in place. Do not close FQ-R01 or start other development on the strength of the preparation alone.
