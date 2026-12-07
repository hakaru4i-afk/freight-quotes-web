# Protected source review: SH90 / P0 #453

Engineering evidence only; not release authorization or backup evidence.

- Current SH89 frontend: 87ce8d30a635abd31fb03101f8496a7a141c11a8
- Current and candidate backend: 959a4e2878671add4c914c5838e5fc6f9c78cacc
- Current canonical production manifest SHA-256: 093e876475bf26b66ef7cf62404a71beb556858bff96c20bf94861fbb22feadd
- Exact candidate frontend: ca19cf7722f46745754883ba0a08f24e97419c56
- Read-only provider preflight: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47778011356/job/146489838043 — 899 published source paths on both sides, zero public deltas, unchanged excluded resources, exactly two engineering files changed.
- Candidate comparison: https://github.com/hakaru4i-afk/freight-quotes-web/compare/87ce8d30a635abd31fb03101f8496a7a141c11a8...ca19cf7722f46745754883ba0a08f24e97419c56
- Previous exact source review #441 establishes the 417 environment pairs and 39 excluded resources. The full protected inventory gate rechecks both actual trees; no new functional exceptions are introduced.
- SH89 publication readback: https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47682105173/job/146189767655.
- Current Staging 47760262632; E2E 47760875268; frontend regression 47770551966; backend regression 47770560988. Original evidence remains subject to exact-pair and freshness checks.
- The generated Production process model, map and manifest must be preserved byte-for-byte from the verified SH89 snapshot. Source identities, model relation, map footer, manifest and referenced assets are checked independently; no staging model is copied.
- Candidate source, release lock, business assets and authorization gates are unchanged.
