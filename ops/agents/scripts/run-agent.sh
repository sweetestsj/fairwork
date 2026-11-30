#!/usr/bin/env bash
# Runs a single guarded tick for one FairWork agent: pm-y | swe-y | approver-y | tester-y

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
source "${SCRIPT_DIR}/common.sh"

usage() {
  echo "Usage: $0 <pm-y|swe-y|approver-y|tester-y>" >&2
  exit 1
}

[ $# -eq 1 ] || usage
AGENT="$1"

case "${AGENT}" in
  pm-y|swe-y|approver-y|tester-y) ;;
  *) usage ;;
esac

PROMPT_FILE="${OPS_AGENTS_DIR}/prompts/${AGENT}.md"
if [ ! -f "${PROMPT_FILE}" ]; then
  log_msg "ERROR" "Prompt file missing: ${PROMPT_FILE}"
  exit 1
fi

ensure_state_dirs
prune_old_logs

if ! acquire_lock "${AGENT}"; then
  log_msg "INFO" "${AGENT}: already running (lock held); skipping tick"
  exit 0
fi
trap 'release_lock "${AGENT}"' EXIT

require_cmd git
require_cmd gh
require_cmd jq
require_cmd curl

if ! check_ollama_ready; then
  log_msg "ERROR" "${AGENT}: Ollama is not reachable at ${OLLAMA_BASE_URL}"
  exit 1
fi

LOG_FILE="${FAIRWORK_LOG_DIR}/${AGENT}-$(date -u '+%Y%m%d-%H%M%S').log"

# Keep origin refs fresh without touching local working trees
git -C "${FAIRWORK_REPO_DIR}" fetch origin --prune >/dev/null 2>&1 || true

run_tester_deterministic_checks() {
  local test_wt="${FAIRWORK_WORKTREE_DIR}/tester-main"
  local test_log="$1"

  git -C "${FAIRWORK_REPO_DIR}" worktree prune >/dev/null 2>&1 || true
  if [ -d "${test_wt}" ]; then
    git -C "${FAIRWORK_REPO_DIR}" worktree remove --force "${test_wt}" >/dev/null 2>&1 || rm -rf "${test_wt}"
  fi
  git -C "${FAIRWORK_REPO_DIR}" worktree add --detach "${test_wt}" origin/main >/dev/null 2>&1

  local status=0
  {
    echo "=== Tester-y deterministic run on origin/main ($(git -C "${test_wt}" rev-parse --short HEAD)) ==="
    echo "--- Backend: npm ci && npm test ---"
    (cd "${test_wt}/backend" && npm ci --no-audit --no-fund && npm test)
    echo "--- Frontend: npm ci && typecheck && test && build ---"
    (cd "${test_wt}/frontend" && npm ci --no-audit --no-fund && npm run typecheck && npm test && npm run build)
  } > "${test_log}" 2>&1 || status=$?

  git -C "${FAIRWORK_REPO_DIR}" worktree remove --force "${test_wt}" >/dev/null 2>&1 || rm -rf "${test_wt}"
  return "${status}"
}

# Pre-flight deterministic shell gates prevent wasted LLM cycles and duplicate issues
case "${AGENT}" in
  pm-y)
    active_wip="$(count_active_wip)"
    if [ "${active_wip}" -ge "${MAX_IN_FLIGHT}" ]; then
      log_msg "INFO" "pm-y: WIP cap reached (${active_wip}/${MAX_IN_FLIGHT}); skipping LLM"
      exit 0
    fi
    task_prompt="Active WIP is ${active_wip}/${MAX_IN_FLIGHT} in ${FAIRWORK_GH_REPO}. Read ROADMAP.md and PRODUCT.md, check open/recent issues and PRs, and create AT MOST ONE non-overlapping status:ready vertical slice issue (<=4 files, <=250 LOC). Stop immediately once created."
    log_msg "INFO" "pm-y: starting tick (WIP ${active_wip}/${MAX_IN_FLIGHT}) -> ${LOG_FILE}"
    invoke_claude_ollama "${PROMPT_FILE}" "${task_prompt}" "${FAIRWORK_REPO_DIR}" "Bash,Read,Grep" > "${LOG_FILE}" 2>&1
    ;;

  swe-y)
    changes_req="$(count_prs_changes_requested)"
    open_prs="$(count_open_prs)"
    ready_issues="$(count_issues_with_label "status:ready")"

    if [ "${changes_req}" -eq 0 ] && { [ "${ready_issues}" -eq 0 ] || [ "${open_prs}" -ge "${MAX_IN_FLIGHT}" ]; }; then
      log_msg "INFO" "swe-y: nothing actionable (changes-requested=${changes_req}, open_prs=${open_prs}/${MAX_IN_FLIGHT}, ready=${ready_issues}); skipping LLM"
      exit 0
    fi

    task_prompt="Repository: ${FAIRWORK_GH_REPO}. Open PRs: ${open_prs}/${MAX_IN_FLIGHT}, PRs with changes-requested: ${changes_req}, status:ready issues: ${ready_issues}. Use isolated worktree under ${FAIRWORK_WORKTREE_DIR}. Handle Priority 1 (changes-requested PR) or Priority 2 (one non-overlapping status:ready issue), run required tests, push, open/update PR, and stop immediately."
    log_msg "INFO" "swe-y: starting tick (changes_req=${changes_req}, ready=${ready_issues}, open_prs=${open_prs}/${MAX_IN_FLIGHT}) -> ${LOG_FILE}"
    invoke_claude_ollama "${PROMPT_FILE}" "${task_prompt}" "${FAIRWORK_REPO_DIR}" "Bash,Edit,Write,Read,Grep" > "${LOG_FILE}" 2>&1
    ;;

  approver-y)
    pending_reviews="$(count_prs_needing_review)"
    if [ "${pending_reviews}" -eq 0 ]; then
      log_msg "INFO" "approver-y: no open PRs awaiting review; skipping LLM"
      exit 0
    fi

    task_prompt="Repository: ${FAIRWORK_GH_REPO}. There are ${pending_reviews} open PR(s) awaiting review. Review the oldest PR lacking ready-to-merge and changes-requested using a worktree under ${FAIRWORK_WORKTREE_DIR}, run tests, post feedback, and apply ready-to-merge or changes-requested. NEVER run gh pr merge. Stop immediately."
    log_msg "INFO" "approver-y: reviewing ${pending_reviews} pending PR(s) -> ${LOG_FILE}"
    invoke_claude_ollama "${PROMPT_FILE}" "${task_prompt}" "${FAIRWORK_REPO_DIR}" "Bash,Read,Grep" > "${LOG_FILE}" 2>&1
    ;;

  tester-y)
    TEST_LOG="${FAIRWORK_LOG_DIR}/tester-y-checks-$(date -u '+%Y%m%d-%H%M%S').log"
    if run_tester_deterministic_checks "${TEST_LOG}"; then
      log_msg "INFO" "tester-y: origin/main deterministic checks PASSED (${TEST_LOG}); skipping LLM"
      exit 0
    fi

    active_wip="$(count_active_wip)"
    log_msg "WARN" "tester-y: origin/main checks FAILED (${TEST_LOG}); invoking LLM for deduplicated triage -> ${LOG_FILE}"
    task_prompt="Deterministic checks on origin/main failed in ${FAIRWORK_GH_REPO} (WIP ${active_wip}/${MAX_IN_FLIGHT}). Inspect failure log ${TEST_LOG}, check open bug issues to avoid duplicates, and file AT MOST ONE reproducible bug issue (or comment on an existing matching bug). Stop immediately.

Last 40 lines of failure output:
$(tail -n 40 "${TEST_LOG}")"
    invoke_claude_ollama "${PROMPT_FILE}" "${task_prompt}" "${FAIRWORK_REPO_DIR}" "Bash,Read,Grep" > "${LOG_FILE}" 2>&1
    ;;
esac

log_msg "INFO" "${AGENT}: tick completed (${LOG_FILE})"
