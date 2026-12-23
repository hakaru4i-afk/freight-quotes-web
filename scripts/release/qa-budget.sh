#!/usr/bin/env bash
# No release decisions here. A depleted QA work budget yields a genuine
# nonzero exit so the ordinary evidence gate still blocks acceptance.
qa_budget() {
  local end="${QA_E2E_STOP_EPOCH:-}" now remaining
  if [[ ! "$end" =~ ^[0-9]{10}$ ]]; then
    echo 'QA_WORK_BUDGET_MISSING' >&2
    return 125
  fi
  now=$(date +%s)
  remaining=$((end-now))
  if (( remaining <= 0 || remaining > 3300 )); then
    echo 'QA_WORK_BUDGET_EXHAUSTED' >&2
    return 124
  fi
  # GNU timeout owns a process group, including browser subprocesses.
  # The separate workflow cleanup and attestation are never wrapped.
  timeout --signal=TERM --kill-after=5s "${remaining}s" "$@"
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  qa_budget "$@"
fi
