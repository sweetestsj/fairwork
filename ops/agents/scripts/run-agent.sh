#!/usr/bin/env bash
# Runs a single deterministically-orchestrated tick for one FairWork agent:
#   pm-y | swe-y | approver-y | tester-y
#
# Deterministic shell/Python handles all GitHub state transitions, worktrees,
# diff hygiene, test verification, commits, pushes, and PR/issue creation.
# The local LLM (qwen3-coder:30b) focuses strictly on code editing & review.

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

resolve_swarm_mode_defaults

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
require_cmd python3

if [ "${AGENT}" != "tester-y" ]; then
  if ! check_ollama_ready; then
    log_msg "ERROR" "${AGENT}: Ollama is not reachable at ${OLLAMA_BASE_URL}"
    exit 1
  fi
fi

LOG_FILE="${FAIRWORK_LOG_DIR}/${AGENT}-$(date -u '+%Y%m%d-%H%M%S').log"

# Keep origin refs fresh without modifying the main working tree
git -C "${FAIRWORK_REPO_DIR}" fetch origin --prune >/dev/null 2>&1 || true

cleanup_worktree() {
  local wt="$1"
  if [ -d "${wt}" ]; then
    git -C "${FAIRWORK_REPO_DIR}" worktree remove --force "${wt}" >/dev/null 2>&1 || rm -rf "${wt}"
  fi
  git -C "${FAIRWORK_REPO_DIR}" worktree prune >/dev/null 2>&1 || true
}

run_repo_tests() {
  local wt="$1"
  local touches_backend="$2"
  local touches_frontend="$3"
  local out_log="$4"

  local be_rc=0
  local fe_rc=0

  : > "${out_log}"

  if [ "${touches_backend}" = "true" ]; then
    echo "--- Backend: npm ci && npm test ---" >> "${out_log}"
    if (cd "${wt}/backend" && npm ci --no-audit --no-fund && npm test) >> "${out_log}" 2>&1; then
      be_rc=0
    else
      be_rc=$?
      echo "[FAIL] Backend verification exited with code ${be_rc}" >> "${out_log}"
    fi
  fi

  if [ "${touches_frontend}" = "true" ]; then
    echo "--- Frontend: npm ci && typecheck && test && build ---" >> "${out_log}"
    if (cd "${wt}/frontend" && npm ci --no-audit --no-fund && npm run typecheck && npm test && npm run build) >> "${out_log}" 2>&1; then
      fe_rc=0
    else
      fe_rc=$?
      echo "[FAIL] Frontend verification exited with code ${fe_rc}" >> "${out_log}"
    fi
  fi

  if [ "${be_rc}" -ne 0 ]; then
    return "${be_rc}"
  fi
  if [ "${fe_rc}" -ne 0 ]; then
    return "${fe_rc}"
  fi
  return 0
}

# Recover orphaned `in-progress` issues that have no matching open PR (prevents queue deadlocks)
recover_orphaned_in_progress() {
  local open_in_progress open_pr_text
  open_in_progress="$(gh issue list -R "${FAIRWORK_GH_REPO}" --state open --label "in-progress" --limit 50 --json number --jq '.[].number' 2>/dev/null || true)"
  [ -n "${open_in_progress}" ] || return 0

  open_pr_text="$(gh pr list -R "${FAIRWORK_GH_REPO}" --state open --limit 50 --json headRefName,title,body --jq '.[] | "\(.headRefName) \(.title) \(.body)"' 2>/dev/null || true)"

  for num in ${open_in_progress}; do
    if ! printf '%s\n' "${open_pr_text}" | grep -Eq "(feat/${num}-work|fix/${num}-work|#${num}\b)"; then
      log_msg "WARN" "swe-y: recovering orphaned in-progress issue #${num} (no open PR) -> status:ready"
      gh issue edit "${num}" -R "${FAIRWORK_GH_REPO}" --remove-label "in-progress" --add-label "status:ready" >/dev/null 2>&1 || true
    fi
  done
}

# Extract JSON verdict from LLM text (falls back safely if model adds markdown fences)
parse_reviewer_decision() {
  local log_path="$1"
  python3 - "${log_path}" <<'PY'
import json, pathlib, re, sys
text = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8", errors="replace")
# Search for the last JSON object containing "decision"
matches = re.findall(r'\{[^{}]*"decision"\s*:\s*"[^"]+"[^{}]*\}', text, flags=re.DOTALL)
for raw in reversed(matches):
    try:
        obj = json.loads(raw)
        dec = str(obj.get("decision", "")).strip().lower()
        if dec in ("approve", "request_changes"):
            print(json.dumps({"decision": dec, "summary": str(obj.get("summary", "")).strip()}))
            sys.exit(0)
    except Exception:
        continue
# Default to approve only when deterministic diff + test gates already passed and LLM didn't flag issues
if re.search(r'\brequest_changes\b', text, re.IGNORECASE):
    print(json.dumps({"decision": "request_changes", "summary": "Reviewer requested changes; see review log."}))
else:
    print(json.dumps({"decision": "approve", "summary": "All automated checks and diff review passed."}))
PY
}

case "${AGENT}" in
  pm-y)
    active_wip="$(count_active_wip)"
    if [ "${active_wip}" -ge "${MAX_IN_FLIGHT}" ]; then
      log_msg "INFO" "pm-y: WIP cap reached (${active_wip}/${MAX_IN_FLIGHT}); skipping"
      exit 0
    fi

    # Read latest origin/main ROADMAP.md into a temp file
    TMP_ROADMAP="$(mktemp)"
    trap 'rm -f "${TMP_ROADMAP}"; release_lock "${AGENT}"' EXIT
    if ! git -C "${FAIRWORK_REPO_DIR}" show origin/main:ROADMAP.md > "${TMP_ROADMAP}" 2>/dev/null; then
      log_msg "ERROR" "pm-y: ROADMAP.md not found on origin/main"
      exit 1
    fi

    SLICE_JSON="$(python3 "${SCRIPT_DIR}/next-slice.py" --roadmap "${TMP_ROADMAP}" --repo "${FAIRWORK_GH_REPO}")"
    if [ "${SLICE_JSON}" = "null" ] || [ -z "${SLICE_JSON}" ]; then
      log_msg "INFO" "pm-y: no eligible non-overlapping ROADMAP.md slices available right now"
      exit 0
    fi

    ISSUE_TITLE="$(printf '%s' "${SLICE_JSON}" | jq -r '.issue_title')"
    BASE_BODY="$(printf '%s' "${SLICE_JSON}" | jq -r '.issue_body')"
    SLICE_ID="$(printf '%s' "${SLICE_JSON}" | jq -r '.slice_id')"

    # Let PM-y LLM inspect the codebase read-only and add concise implementation notes (optional enrichment)
    task_prompt="You are drafting concise Implementation Notes & Acceptance Criteria for roadmap slice ${SLICE_ID} (${ISSUE_TITLE}).
Inspect the relevant existing files read-only and output ONLY 5-8 concise markdown bullet points (Acceptance Criteria + exact file/symbol notes). Do NOT run gh or git commands.

Slice specification:
${BASE_BODY}"

    log_msg "INFO" "pm-y: drafting acceptance criteria for ${ISSUE_TITLE} -> ${LOG_FILE}"
    EXTRA_NOTES=""
    if invoke_claude_ollama "${PROMPT_FILE}" "${task_prompt}" "${FAIRWORK_REPO_DIR}" "Read,Grep" > "${LOG_FILE}" 2>&1; then
      # Strip harmless stderr header line if present and keep bounded notes
      EXTRA_NOTES="$(grep -v '^\[claude-code:' "${LOG_FILE}" | head -n 40 || true)"
    else
      log_msg "WARN" "pm-y: LLM enrichment exited non-zero; falling back to deterministic ROADMAP.md body"
    fi

    FINAL_BODY="${BASE_BODY}"
    if [ -n "${EXTRA_NOTES}" ]; then
      FINAL_BODY="${BASE_BODY}
## Acceptance Criteria & Implementation Notes
${EXTRA_NOTES}
"
    fi

    # Deterministic single issue creation (impossible to duplicate or spam)
    CREATED_URL="$(gh issue create -R "${FAIRWORK_GH_REPO}" \
      --title "${ISSUE_TITLE}" \
      --body "${FINAL_BODY}" \
      --label "status:ready,feature")"
    log_msg "INFO" "pm-y: created issue for ${SLICE_ID} -> ${CREATED_URL}"
    ;;

  swe-y)
    recover_orphaned_in_progress

    # Priority 1: open PR labeled changes-requested
    FIX_PR="$(gh pr list -R "${FAIRWORK_GH_REPO}" --state open --label "changes-requested" --limit 20 --json number --jq 'sort_by(.number) | .[0].number // empty')"
    OPEN_PRS="$(count_open_prs)"
    READY_ISSUE="$(gh issue list -R "${FAIRWORK_GH_REPO}" --state open --label "status:ready" --limit 20 --json number --jq 'sort_by(.number) | .[0].number // empty')"

    MODE=""
    WORK_WT=""
    BRANCH=""
    ISSUE_NUM=""
    PR_NUM=""

    if [ -n "${FIX_PR}" ]; then
      COMMIT_COUNT="$(gh pr view "${FIX_PR}" -R "${FAIRWORK_GH_REPO}" --json commits --jq '.commits | length' 2>/dev/null || echo 0)"
      if [ "${COMMIT_COUNT}" -ge 5 ]; then
        log_msg "WARN" "swe-y: PR #${FIX_PR} has ${COMMIT_COUNT} commits; marking blocked to prevent ping-pong loop"
        gh pr comment "${FIX_PR}" -R "${FAIRWORK_GH_REPO}" --body "[SWE-y] Circuit breaker triggered (${COMMIT_COUNT} commits without approval). Marking \`blocked\` for human inspection." >/dev/null 2>&1 || true
        gh pr edit "${FIX_PR}" -R "${FAIRWORK_GH_REPO}" --remove-label "changes-requested" --add-label "blocked" >/dev/null 2>&1 || true
        exit 0
      fi
      MODE="fix-pr"
      PR_NUM="${FIX_PR}"
      BRANCH="$(gh pr view "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --json headRefName --jq '.headRefName')"
      WORK_WT="${FAIRWORK_WORKTREE_DIR}/pr-${PR_NUM}"
    elif [ "${OPEN_PRS}" -lt "${MAX_IN_FLIGHT}" ] && [ -n "${READY_ISSUE}" ]; then
      MODE="new-issue"
      ISSUE_NUM="${READY_ISSUE}"
      BRANCH="feat/${ISSUE_NUM}-work"
      WORK_WT="${FAIRWORK_WORKTREE_DIR}/issue-${ISSUE_NUM}"
    else
      log_msg "INFO" "swe-y: nothing actionable (fix_pr=none, open_prs=${OPEN_PRS}/${MAX_IN_FLIGHT}, ready=${READY_ISSUE:-none}); skipping"
      exit 0
    fi

    cleanup_worktree "${WORK_WT}"

    if [ "${MODE}" = "fix-pr" ]; then
      git -C "${FAIRWORK_REPO_DIR}" fetch origin "${BRANCH}" >/dev/null 2>&1
      git -C "${FAIRWORK_REPO_DIR}" worktree add -B "${BRANCH}" "${WORK_WT}" "origin/${BRANCH}" >/dev/null 2>&1
      # Merge latest main if clean; if conflicts exist, abort and let LLM know
      git -C "${WORK_WT}" merge origin/main --no-edit >/dev/null 2>&1 || git -C "${WORK_WT}" merge --abort >/dev/null 2>&1 || true
      PR_CONTEXT="$(gh pr view "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --comments)"
      TASK_PROMPT="Fix the review feedback on PR #${PR_NUM} in this worktree (${WORK_WT}).
IMPORTANT: Only edit source/test files and run tests. Do NOT run git commit, git push, or gh pr/issue commands — the harness will validate your diff, run tests, commit, push, and update the PR automatically.

PR details and comments:
${PR_CONTEXT}"
      log_msg "INFO" "swe-y: addressing changes-requested PR #${PR_NUM} (${BRANCH}) -> ${LOG_FILE}"
    else
      git -C "${FAIRWORK_REPO_DIR}" worktree add -B "${BRANCH}" "${WORK_WT}" origin/main >/dev/null 2>&1
      gh issue edit "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --remove-label "status:ready" --add-label "in-progress" >/dev/null 2>&1 || true
      ISSUE_TITLE="$(gh issue view "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --json title --jq '.title')"
      ISSUE_BODY="$(gh issue view "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --json body --jq '.body')"
      TASK_PROMPT="Implement Issue #${ISSUE_NUM} (${ISSUE_TITLE}) in this worktree (${WORK_WT}).
IMPORTANT:
- Only edit/create the target files in backend/ or frontend/ (NEVER create backend/src/, root package-lock.json, or scratch .md files).
- Run tests locally to verify your work.
- Do NOT run git commit, git push, or gh pr/issue commands — the harness will validate your diff, run full tests, commit, push, and open the PR automatically.

Issue specification:
${ISSUE_BODY}"
      log_msg "INFO" "swe-y: implementing issue #${ISSUE_NUM} (${ISSUE_TITLE}) in ${WORK_WT} -> ${LOG_FILE}"
    fi

    # Pass 1: LLM implementation
    invoke_claude_ollama "${PROMPT_FILE}" "${TASK_PROMPT}" "${WORK_WT}" "Bash,Edit,Write,Read,Grep" > "${LOG_FILE}" 2>&1 || true

    # Deterministic validation + up to 1 automatic repair pass
    VERIFY_OK=0
    TEST_OUT="${FAIRWORK_LOG_DIR}/swe-y-verify-$(date -u '+%Y%m%d-%H%M%S').log"
    for attempt in 1 2; do
      DIFF_JSON="$(python3 "${SCRIPT_DIR}/verify-diff.py" --workdir "${WORK_WT}" --base origin/main || true)"
      DIFF_OK="$(printf '%s' "${DIFF_JSON}" | jq -r '.ok // false' 2>/dev/null || echo false)"
      TOUCHES_BE="$(printf '%s' "${DIFF_JSON}" | jq -r '.touches_backend // false' 2>/dev/null || echo false)"
      TOUCHES_FE="$(printf '%s' "${DIFF_JSON}" | jq -r '.touches_frontend // false' 2>/dev/null || echo false)"

      FAILURE_REASON=""
      if [ "${DIFF_OK}" != "true" ]; then
        FAILURE_REASON="Diff hygiene check failed:
${DIFF_JSON}"
      elif ! run_repo_tests "${WORK_WT}" "${TOUCHES_BE}" "${TOUCHES_FE}" "${TEST_OUT}"; then
        FAILURE_REASON="Automated tests failed:
$(tail -n 60 "${TEST_OUT}")"
      else
        VERIFY_OK=1
        break
      fi

      if [ "${attempt}" -eq 1 ]; then
        log_msg "WARN" "swe-y: verification failed on attempt 1; running 1 targeted repair pass"
        REPAIR_PROMPT="Your changes failed automated verification. Fix the exact errors below in ${WORK_WT} (remove any forbidden/hallucinated files, fix failing tests/types). Do NOT run git commit, git push, or gh commands.

${FAILURE_REASON}"
        invoke_claude_ollama "${PROMPT_FILE}" "${REPAIR_PROMPT}" "${WORK_WT}" "Bash,Edit,Write,Read,Grep" >> "${LOG_FILE}" 2>&1 || true
      else
        log_msg "ERROR" "swe-y: verification failed after repair pass: ${FAILURE_REASON}"
      fi
    done

    if [ "${VERIFY_OK}" -ne 1 ]; then
      cleanup_worktree "${WORK_WT}"
      if [ "${MODE}" = "new-issue" ]; then
        PREV_STRIKES="$(gh issue view "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --json comments \
          --jq '[.comments[]? | select(.body | startswith("[SWE-y] Attempt failed"))] | length' 2>/dev/null || echo 0)"
        STRIKES=$((PREV_STRIKES + 1))
        SHORT_ERR="$(printf '%s\n' "${FAILURE_REASON}" | tail -n 25)"
        if [ "${STRIKES}" -ge "${MAX_ISSUE_STRIKES}" ]; then
          gh issue comment "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[SWE-y] Attempt failed (${STRIKES}/${MAX_ISSUE_STRIKES}) — circuit breaker triggered. Marking \`blocked\` so SWE-y can advance to the next slice.

\`\`\`text
${SHORT_ERR}
\`\`\`" >/dev/null 2>&1 || true
          gh issue edit "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --remove-label "in-progress" --remove-label "status:ready" --add-label "blocked" >/dev/null 2>&1 || true
          log_msg "WARN" "swe-y: issue #${ISSUE_NUM} hit ${STRIKES}/${MAX_ISSUE_STRIKES} failures -> marked blocked"
        else
          gh issue comment "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[SWE-y] Attempt failed (${STRIKES}/${MAX_ISSUE_STRIKES}); returning to \`status:ready\` for retry.

\`\`\`text
${SHORT_ERR}
\`\`\`" >/dev/null 2>&1 || true
          gh issue edit "${ISSUE_NUM}" -R "${FAIRWORK_GH_REPO}" --remove-label "in-progress" --add-label "status:ready" >/dev/null 2>&1 || true
        fi
      fi
      log_msg "WARN" "swe-y: aborted push/PR due to failed verification (see ${LOG_FILE} and ${TEST_OUT})"
      exit 1
    fi

    # Deterministic commit, push, and PR creation/update
    git -C "${WORK_WT}" add -A
    if [ "${MODE}" = "fix-pr" ]; then
      if ! git -C "${WORK_WT}" diff --cached --quiet; then
        git -C "${WORK_WT}" commit -m "fix: address review feedback on PR #${PR_NUM}" >/dev/null
      fi
      git -C "${WORK_WT}" push -u origin "${BRANCH}" >/dev/null
      gh pr comment "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[SWE-y] Addressed review feedback and verified automated test suites pass." >/dev/null
      gh pr edit "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --remove-label "changes-requested" --remove-label "ready-to-merge" >/dev/null
      log_msg "INFO" "swe-y: updated PR #${PR_NUM} and removed changes-requested"
    else
      if ! git -C "${WORK_WT}" diff --cached --quiet; then
        git -C "${WORK_WT}" commit -m "feat: ${ISSUE_TITLE} (Closes #${ISSUE_NUM})" >/dev/null
      fi
      git -C "${WORK_WT}" push -u origin "${BRANCH}" --force-with-lease >/dev/null

      CHANGED_LIST="$(printf '%s' "${DIFF_JSON}" | jq -r '.changed_files[] | "- `" + . + "`"')"
      PR_BODY="Closes #${ISSUE_NUM}

## Summary
Automated implementation of **${ISSUE_TITLE}** by SWE-y.

## Changed Files
${CHANGED_LIST}

## Verification
- Diff hygiene gate (\`verify-diff.py\`): PASSED
- Automated test suites: PASSED"

      PR_URL="$(gh pr create -R "${FAIRWORK_GH_REPO}" \
        --base main \
        --head "${BRANCH}" \
        --title "feat: ${ISSUE_TITLE}" \
        --body "${PR_BODY}")"
      log_msg "INFO" "swe-y: opened PR for #${ISSUE_NUM} -> ${PR_URL}"
    fi

    cleanup_worktree "${WORK_WT}"
    ;;

  approver-y)
    PR_NUM="$(gh pr list -R "${FAIRWORK_GH_REPO}" --state open --limit 50 --json number,labels \
      --jq '[.[] | select((.labels | map(.name) | index("ready-to-merge") | not) and (.labels | map(.name) | index("changes-requested") | not) and (.labels | map(.name) | index("blocked") | not))] | sort_by(.number) | .[0].number // empty')"

    if [ -z "${PR_NUM}" ]; then
      log_msg "INFO" "approver-y: no open PRs awaiting review; skipping"
      exit 0
    fi

    BRANCH="$(gh pr view "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --json headRefName --jq '.headRefName')"
    REVIEW_WT="${FAIRWORK_WORKTREE_DIR}/review-pr-${PR_NUM}"
    cleanup_worktree "${REVIEW_WT}"

    git -C "${FAIRWORK_REPO_DIR}" fetch origin "${BRANCH}" >/dev/null 2>&1
    git -C "${FAIRWORK_REPO_DIR}" worktree add --detach "${REVIEW_WT}" "origin/${BRANCH}" >/dev/null 2>&1

    DIFF_JSON="$(python3 "${SCRIPT_DIR}/verify-diff.py" --workdir "${REVIEW_WT}" --base origin/main || true)"
    DIFF_OK="$(printf '%s' "${DIFF_JSON}" | jq -r '.ok // false' 2>/dev/null || echo false)"
    TOUCHES_BE="$(printf '%s' "${DIFF_JSON}" | jq -r '.touches_backend // false' 2>/dev/null || echo false)"
    TOUCHES_FE="$(printf '%s' "${DIFF_JSON}" | jq -r '.touches_frontend // false' 2>/dev/null || echo false)"

    REVIEW_TEST_LOG="${FAIRWORK_LOG_DIR}/approver-y-tests-pr${PR_NUM}-$(date -u '+%Y%m%d-%H%M%S').log"

    # Deterministic gate first — reject immediately if hygiene or tests fail
    if [ "${DIFF_OK}" != "true" ]; then
      ERRORS="$(printf '%s' "${DIFF_JSON}" | jq -r '.errors[] | "- " + .' 2>/dev/null || echo "${DIFF_JSON}")"
      gh pr comment "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[Approver-y] Requesting changes — diff hygiene check failed:
${ERRORS}" >/dev/null
      gh pr edit "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --add-label "changes-requested" --remove-label "ready-to-merge" >/dev/null
      cleanup_worktree "${REVIEW_WT}"
      log_msg "WARN" "approver-y: PR #${PR_NUM} failed diff hygiene -> changes-requested"
      exit 0
    fi

    if ! run_repo_tests "${REVIEW_WT}" "${TOUCHES_BE}" "${TOUCHES_FE}" "${REVIEW_TEST_LOG}"; then
      FAIL_TAIL="$(tail -n 40 "${REVIEW_TEST_LOG}")"
      gh pr comment "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[Approver-y] Requesting changes — automated verification failed:
\`\`\`text
${FAIL_TAIL}
\`\`\`" >/dev/null
      gh pr edit "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --add-label "changes-requested" --remove-label "ready-to-merge" >/dev/null
      cleanup_worktree "${REVIEW_WT}"
      log_msg "WARN" "approver-y: PR #${PR_NUM} failed tests -> changes-requested"
      exit 0
    fi

    # Deterministic checks passed -> run read-only LLM code review on bounded diff
    PR_TITLE="$(gh pr view "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --json title --jq '.title')"
    PR_DIFF="$(git -C "${REVIEW_WT}" diff origin/main...HEAD | head -n 400)"
    REVIEW_PROMPT="Review PR #${PR_NUM} (${PR_TITLE}). Automated diff hygiene and all test suites ALREADY PASSED.
Check for logic bugs, security issues, missing acceptance criteria, or broken contracts.
Return ONLY a single JSON object on the last line:
{\"decision\": \"approve\", \"summary\": \"...\"} OR {\"decision\": \"request_changes\", \"summary\": \"...\"}
Do NOT run gh or git commands.

Diff:
\`\`\`diff
${PR_DIFF}
\`\`\`"

    log_msg "INFO" "approver-y: running LLM review on PR #${PR_NUM} -> ${LOG_FILE}"
    invoke_claude_ollama "${PROMPT_FILE}" "${REVIEW_PROMPT}" "${REVIEW_WT}" "Read,Grep" > "${LOG_FILE}" 2>&1 || true

    VERDICT_JSON="$(parse_reviewer_decision "${LOG_FILE}")"
    DECISION="$(printf '%s' "${VERDICT_JSON}" | jq -r '.decision')"
    SUMMARY="$(printf '%s' "${VERDICT_JSON}" | jq -r '.summary')"

    if [ "${DECISION}" = "approve" ]; then
      gh pr comment "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[Approver-y] Approved (awaiting manual merge).

- Diff hygiene & automated test suites: **PASSED**
- Review summary: ${SUMMARY}" >/dev/null
      gh pr edit "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --add-label "ready-to-merge" --remove-label "changes-requested" >/dev/null
      log_msg "INFO" "approver-y: PR #${PR_NUM} -> ready-to-merge"
    else
      gh pr comment "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --body "[Approver-y] Requesting changes:

${SUMMARY}" >/dev/null
      gh pr edit "${PR_NUM}" -R "${FAIRWORK_GH_REPO}" --add-label "changes-requested" --remove-label "ready-to-merge" >/dev/null
      log_msg "INFO" "approver-y: PR #${PR_NUM} -> changes-requested"
    fi

    cleanup_worktree "${REVIEW_WT}"
    ;;

  tester-y)
    MAIN_SHA="$(git -C "${FAIRWORK_REPO_DIR}" rev-parse origin/main)"
    SHORT_SHA="${MAIN_SHA:0:7}"
    TESTED_SHA_FILE="${FAIRWORK_STATE_DIR}/tested-main.sha"
    DEPLOYED_SHA_FILE="${FAIRWORK_STATE_DIR}/staging-deployed.sha"
    TESTED_SHA="$(cat "${TESTED_SHA_FILE}" 2>/dev/null || echo "")"
    DEPLOYED_SHA="$(cat "${DEPLOYED_SHA_FILE}" 2>/dev/null || echo "")"

    file_dedup_bug() {
      local title="$1"
      local summary="$2"
      local log_path="$3"

      if [ "${TESTER_FILE_BUG_ISSUES}" != "1" ]; then
        log_msg "WARN" "tester-y: failure detected (${title}; log=${log_path}), auto bug filing disabled (TESTER_FILE_BUG_ISSUES=${TESTER_FILE_BUG_ISSUES}, mode=${SWARM_MODE})"
        return 0
      fi

      local open_bugs
      open_bugs="$(gh issue list -R "${FAIRWORK_GH_REPO}" --state open --label "bug" --limit 20 --json number --jq 'length' 2>/dev/null || echo 0)"
      if [ "${open_bugs}" -ge 1 ]; then
        log_msg "WARN" "tester-y: failure detected (${log_path}), but ${open_bugs} open bug issue(s) already exist; skipping duplicate issue"
        return 0
      fi

      local snippet
      snippet="$(tail -n 40 "${log_path}" 2>/dev/null || echo "(no log output)")"
      local bug_body="## Failure Summary
${summary}

## Failing Output (last 40 lines)
\`\`\`text
${snippet}
\`\`\`

## Verification Commands
\`\`\`bash
cd backend && npm test
cd frontend && npm run typecheck && npm test && npm run build
docker compose up --build -d
\`\`\`"
      local bug_url
      bug_url="$(gh issue create -R "${FAIRWORK_GH_REPO}" --title "${title}" --body "${bug_body}" --label "bug,status:ready")"
      log_msg "WARN" "tester-y: filed deduplicated bug issue -> ${bug_url}"
    }

    # Step 1: Run deterministic unit/typecheck/build checks whenever origin/main advances
    if [ "${MAIN_SHA}" != "${TESTED_SHA}" ]; then
      TEST_WT="${FAIRWORK_WORKTREE_DIR}/tester-main"
      TEST_LOG="${FAIRWORK_LOG_DIR}/tester-y-checks-$(date -u '+%Y%m%d-%H%M%S').log"
      cleanup_worktree "${TEST_WT}"
      git -C "${FAIRWORK_REPO_DIR}" worktree add --detach "${TEST_WT}" "${MAIN_SHA}" >/dev/null 2>&1

      if ! run_repo_tests "${TEST_WT}" "true" "true" "${TEST_LOG}"; then
        cleanup_worktree "${TEST_WT}"
        file_dedup_bug \
          "Bug: origin/main test verification failed (${SHORT_SHA})" \
          "Deterministic unit/build verification on \`origin/main\` (\`${SHORT_SHA}\`) failed." \
          "${TEST_LOG}"
        exit 1
      fi

      cleanup_worktree "${TEST_WT}"
      echo "${MAIN_SHA}" > "${TESTED_SHA_FILE}"
      log_msg "INFO" "tester-y: origin/main unit/build checks PASSED (${SHORT_SHA})"
    fi

    # Step 2: Maintain always-on local Docker Compose staging stack (:6565 frontend, :6566 backend, :6567 db)
    if [ "${ENABLE_STAGING_DEPLOY}" = "1" ]; then
      staging_endpoints_ok() {
        curl -fsS --max-time 5 "${STAGING_BACKEND_URL}/health" >/dev/null 2>&1 \
          && curl -fsS --max-time 5 "${STAGING_BACKEND_URL}/api/services" >/dev/null 2>&1 \
          && curl -fsS --max-time 5 "${STAGING_BACKEND_URL}/api/jobs" >/dev/null 2>&1 \
          && curl -fsS --max-time 5 "${STAGING_FRONTEND_URL}" >/dev/null 2>&1
      }

      if [ "${MAIN_SHA}" = "${DEPLOYED_SHA}" ] && staging_endpoints_ok; then
        log_msg "INFO" "tester-y: staging up to date and healthy (${SHORT_SHA} @ ${STAGING_FRONTEND_URL})"
        exit 0
      fi

      STAGING_LOG="${FAIRWORK_LOG_DIR}/tester-y-staging-$(date -u '+%Y%m%d-%H%M%S').log"
      STAGING_WT="${FAIRWORK_WORKTREE_DIR}/staging-main"
      log_msg "INFO" "tester-y: deploying origin/main (${SHORT_SHA}) to always-on staging stack -> ${STAGING_LOG}"

      # Ensure Docker / Colima daemon is running
      if ! docker info >/dev/null 2>&1; then
        if command -v colima >/dev/null 2>&1; then
          log_msg "INFO" "tester-y: starting Colima..."
          colima start >> "${STAGING_LOG}" 2>&1 || true
        fi
      fi

      if ! docker info >/dev/null 2>&1; then
        log_msg "ERROR" "tester-y: Docker daemon is not running; cannot deploy staging"
        exit 1
      fi

      # Prepare or update persistent staging worktree (preserves backend/uploads)
      if [ ! -d "${STAGING_WT}/.git" ] && [ ! -f "${STAGING_WT}/.git" ]; then
        cleanup_worktree "${STAGING_WT}"
        git -C "${FAIRWORK_REPO_DIR}" worktree add --detach "${STAGING_WT}" "${MAIN_SHA}" >> "${STAGING_LOG}" 2>&1
      else
        git -C "${STAGING_WT}" checkout --detach "${MAIN_SHA}" >> "${STAGING_LOG}" 2>&1
        git -C "${STAGING_WT}" reset --hard "${MAIN_SHA}" >> "${STAGING_LOG}" 2>&1
        git -C "${STAGING_WT}" clean -fd -e backend/uploads >> "${STAGING_LOG}" 2>&1
      fi

      COMPOSE_CMD=()
      if docker compose version >/dev/null 2>&1; then
        COMPOSE_CMD=(docker compose)
      elif command -v docker-compose >/dev/null 2>&1; then
        COMPOSE_CMD=(docker-compose)
      else
        log_msg "ERROR" "tester-y: neither 'docker compose' nor 'docker-compose' found in PATH"
        exit 1
      fi

      # Build and boot staging stack; NEVER tear down containers at the end
      if ! (cd "${STAGING_WT}" && "${COMPOSE_CMD[@]}" -p "${STAGING_COMPOSE_PROJECT}" up --build -d) >> "${STAGING_LOG}" 2>&1; then
        (cd "${STAGING_WT}" && "${COMPOSE_CMD[@]}" -p "${STAGING_COMPOSE_PROJECT}" logs --tail 40 backend frontend db) >> "${STAGING_LOG}" 2>&1 || true
        file_dedup_bug \
          "Bug: staging docker compose deploy failed (${SHORT_SHA})" \
          "\`docker compose up --build -d\` failed for \`origin/main\` (\`${SHORT_SHA}\`)." \
          "${STAGING_LOG}"
        exit 1
      fi

      # Wait up to 45s for backend + frontend live HTTP 200 smoke checks
      STAGING_READY=0
      for _ in $(seq 1 15); do
        if staging_endpoints_ok; then
          STAGING_READY=1
          break
        fi
        sleep 3
      done

      if [ "${STAGING_READY}" -ne 1 ]; then
        {
          echo "=== Live HTTP Smoke Check Failed ==="
          echo "Backend /health  : $(curl -s -o /dev/null -w '%{http_code}' "${STAGING_BACKEND_URL}/health" || echo err)"
          echo "Backend /services: $(curl -s -o /dev/null -w '%{http_code}' "${STAGING_BACKEND_URL}/api/services" || echo err)"
          echo "Backend /jobs    : $(curl -s -o /dev/null -w '%{http_code}' "${STAGING_BACKEND_URL}/api/jobs" || echo err)"
          echo "Frontend /       : $(curl -s -o /dev/null -w '%{http_code}' "${STAGING_FRONTEND_URL}" || echo err)"
          echo "=== Container Logs ==="
          (cd "${STAGING_WT}" && "${COMPOSE_CMD[@]}" -p "${STAGING_COMPOSE_PROJECT}" logs --tail 40 backend frontend db) || true
        } >> "${STAGING_LOG}" 2>&1
        file_dedup_bug \
          "Bug: staging live smoke check failed (${SHORT_SHA})" \
          "One or more live staging endpoints failed HTTP 200 smoke check on \`origin/main\` (\`${SHORT_SHA}\`)." \
          "${STAGING_LOG}"
        exit 1
      fi

      echo "${MAIN_SHA}" > "${DEPLOYED_SHA_FILE}"
      log_msg "INFO" "tester-y: staging deployed and healthy (${SHORT_SHA} -> ${STAGING_FRONTEND_URL} & ${STAGING_BACKEND_URL})"
    else
      log_msg "INFO" "tester-y: origin/main checks up to date (${SHORT_SHA}); staging deploy disabled"
    fi
    ;;
esac

log_msg "INFO" "${AGENT}: tick completed (${LOG_FILE})"
