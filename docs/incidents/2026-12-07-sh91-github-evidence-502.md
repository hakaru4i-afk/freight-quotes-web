# SH91: transient GitHub API failure — 2026-12-07

- Failed production preflight: run 47857550991; diagnosis: run 47859088842, job 146767985553.
- Reproduced HTTP 502 on read-only Backend evidence job inventory (run 47842141224). Previous diagnostics suppressed stderr.
- Remediation: bounded read-only retries (2, 4, 8, 16, 32 seconds), fixed safe phase/status diagnostics, honor bounded Retry-After, discard partial artifact extraction before retry. No automatic retry of mutations or backup dispatch. Permanent errors and invalid evidence remain blocking.
- Keep immutable candidate lock and successful original evidence. Revalidate exact reports using the protected gate; no publication without verified backup and package approval.
- Status: patch proposed; protected CI and actual release preflight must pass before closure. No production changes in this patch.

## 2026-12-25 — protected evidence adoption (11.6–11.8)

The current main already contains read-only evidence retry implementation; preserve it byte-for-byte outside the mandatory job verifier. Adopt the reviewed uniqueness check and exact negative readiness/aggregate fixtures from the Stage 12 draft separately, without its portal changes. Required runtime policy invokes the negative fixtures on every PR. FAIL, missing, stale, skipped, cancelled, duplicate or wrong-attempt evidence cannot yield admission. This is engineering evidence, not a release or a live QA receipt. No lock, provider, Pages or Production changes are included.

