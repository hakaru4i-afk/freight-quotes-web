#!/usr/bin/env bash
# No release decisions here. A depleted QA work budget yields a genuine
# nonzero exit so the ordinary evidence gate still blocks acceptance.
qa_budget_remaining() {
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
  printf '%s\n' "$remaining"
}
# A long stateful group must not be started with a demonstrably insufficient
# window. This is a failure/checkpoint, never a PASS or a longer lease.
qa_budget_require() {
  local minimum="${1:-}" remaining
  if [[ ! "$minimum" =~ ^[1-9][0-9]{0,3}$ ]] || (( minimum > 3300 )); then
    echo 'QA_WORK_BUDGET_INVALID_MINIMUM' >&2
    return 125
  fi
  remaining=$(qa_budget_remaining) || return $?
  if (( remaining < minimum )); then
    printf 'QA_WORK_BUDGET_INSUFFICIENT_FOR_GROUP remaining=%s minimum=%s\n' "$remaining" "$minimum" >&2
    return 124
  fi
}
qa_budget() {
  local remaining
  remaining=$(qa_budget_remaining) || return $?
  # GNU timeout owns a process group, including browser subprocesses.
  # The separate workflow cleanup and attestation are never wrapped.
  timeout --signal=TERM --kill-after=5s "${remaining}s" "$@"
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  qa_budget "$@"
fi
