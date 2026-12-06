# A-04 engineering review: SH89

Date: 2026-12-06. Issue #428, engineering PR #441. This file records verified evidence for the source contract only. It is not Owner release authorization, final package approval, or a backup receipt.

## Exact scope

- Published SH88 source: e39e3a0a710bee04a649e06932148426f3cc2a6a.
- Published SH88 backend: 959a4e2878671add4c914c5838e5fc6f9c78cacc.
- Published SH88 canonical manifest SHA-256: 64991bdeae346e1757aa402abae7f83896c037ddf07a354d27e35c283777f3dd.
- Locked SH89 frontend: 87ce8d30a635abd31fb03101f8496a7a141c11a8.
- Locked SH89 backend: 959a4e2878671add4c914c5838e5fc6f9c78cacc.
- Candidate tree: 6931d658f5a4647386cae6469c00dd4457bb1608.
- Published source inventory: 827 -> 899 paths. 108 changed published paths; 417 environment pairs (373 inherited, 44 changed); 39 explicit non-published engineering exclusions. All 564 exact path rules checked against the Git trees. No wildcard, historic-SHA bypass or unreviewed difference rule.

## Evidence

1. Source scope: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47643215578/job/146062156611; source 899 assets, 112 tree changes, exact locked pair.
   The exact A04 source review and historical role-map link tests passed. 48 added root cabinet SVGs match historical model blobs; six root map edits only replace the non-published Draw.io anchor; 39 Draw.io/Mermaid engineering source paths remain outside the web package. Filter and recognition changes match the exact candidate scope.
2. #437, #438, #439: exact generated build-marker delta, staging-only historical snapshots and shared filter entrypoint proof. Narrow staging promotion remains an additional independent gate.
3. Root carry: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47670213798/job/146147359433; three actual SH88 generated files matched protected manifest and exact candidate.
4. Inherited bytes: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47675161378/job/146163147283; 373/373, zero failed; report artifact 15998063196. The report classifies 312 archived/staging-only paths and 61 active/support paths. It verifies exact before/after source identities, root inventory presence/absence, published root bytes and locked staging identity. For archive rows with matching published manifest hashes, manifest-bound identity is checked without claiming an individual HTTP readback. The existing feedback transformation matches the published root; generated release-status is bound to the baseline release. No inherited bytes are approved solely because they are old.
   GitHub artifact SHA-256: 51f81d2e476a4d5421e6214bc6ab5bcc3411e09aa05f0061680242f07626a617.
5. Exact cumulative protected E2E 37/37: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47665098177/job/146131160031. Base and retry provenance are independently verified by the existing verifier.
6. Frontend regression run 47644641426 attempt 3 and backend regression run 47652554801 attempt 1: the required jobs succeeded. Freshness, identity and receipts still need the existing release verifier.
7. PR #441 local and GitHub package approval and inherited-review tests: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47675161378/job/146163147283, 90/90, zero failures or skips.

## Remaining independent release requirements

The source contract must pass the existing protected-source and narrow promotion gates with a real locked worktree. The final package must pass the independent builder/package inventory gate. Actual fresh backup and isolated restore, staging attestation, exact package SHA-256 authorization by the Owner, protected release, and Production readback remain mandatory. No Production change is authorized by this file.
