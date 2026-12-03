#!/usr/bin/env bash
# Shared helper library for FairWork Mac Mini 4-agent swarm scripts.
# Compatible with macOS default Bash 3.2+ and Linux Bash.

set -euo pipefail

OPS_AGENTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEFAULT_REPO_DIR="$(cd "${OPS_AGENTS_DIR}/../.." && pwd)"

# Ensure Homebrew & common user tool bins are on PATH (important inside non-login tmux shells)
export PATH="/opt/homebrew/bin:/usr/local/bin:${HOME}/.local/bin:${PATH}"

# Capture caller-supplied overrides before sourcing config.env so env vars win over config.env
_CALLER_SWARM_MODE=""
if [ -n "${SWARM_MODE:-}" ]; then
  _CALLER_SWARM_MODE="${SWARM_MODE}"
fi
_CALLER_TESTER_FILE_BUG_ISSUES=""
if [ -n "${TESTER_FILE_BUG_ISSUES:-}" ]; then
  _CALLER_TESTER_FILE_BUG_ISSUES="${TESTER_FILE_BUG_ISSUES}"
fi

# Load user config if present, then apply sanitized defaults
FAIRWORK_AGENT_CONFIG="${FAIRWORK_AGENT_CONFIG:-${HOME}/.config/fairwork-agents/config.env}"
if [ -f "${FAIRWORK_AGENT_CONFIG}" ]; then
  # shellcheck disable=SC1090
  source "${FAIRWORK_AGENT_CONFIG}"
fi

# Restore caller env overrides over config.env
if [ -n "${_CALLER_SWARM_MODE}" ]; then
  SWARM_MODE="${_CALLER_SWARM_MODE}"
fi
if [ -n "${_CALLER_TESTER_FILE_BUG_ISSUES}" ]; then
  TESTER_FILE_BUG_ISSUES="${_CALLER_TESTER_FILE_BUG_ISSUES}"
fi

FAIRWORK_GH_REPO="${FAIRWORK_GH_REPO:-sweetestsj/fairwork}"
FAIRWORK_REPO_DIR="${FAIRWORK_REPO_DIR:-${DEFAULT_REPO_DIR}}"
FAIRWORK_STATE_DIR="${FAIRWORK_STATE_DIR:-${HOME}/.local/state/fairwork-agents}"
FAIRWORK_WORKTREE_DIR="${FAIRWORK_WORKTREE_DIR:-${FAIRWORK_STATE_DIR}/worktrees}"
FAIRWORK_LOG_DIR="${FAIRWORK_STATE_DIR}/logs"
FAIRWORK_LOCK_DIR="${FAIRWORK_STATE_DIR}/locks"

OLLAMA_HOST="${OLLAMA_HOST:-127.0.0.1:11434}"
OLLAMA_BASE_URL="${OLLAMA_BASE_URL:-http://${OLLAMA_HOST}}"
OLLAMA_MODEL="${OLLAMA_MODEL:-qwen3-coder:30b}"
ANTHROPIC_AUTH_TOKEN="${ANTHROPIC_AUTH_TOKEN:-ollama}"
USE_OLLAMA_LAUNCH="${USE_OLLAMA_LAUNCH:-1}"
CLAUDE_CODE_MAX_CONTEXT_TOKENS="${CLAUDE_CODE_MAX_CONTEXT_TOKENS:-65536}"

OLLAMA_FLASH_ATTENTION="${OLLAMA_FLASH_ATTENTION:-1}"
OLLAMA_KV_CACHE_TYPE="${OLLAMA_KV_CACHE_TYPE:-q8_0}"
OLLAMA_CONTEXT_LENGTH="${OLLAMA_CONTEXT_LENGTH:-65536}"
OLLAMA_NUM_PARALLEL="${OLLAMA_NUM_PARALLEL:-1}"
OLLAMA_MAX_LOADED_MODELS="${OLLAMA_MAX_LOADED_MODELS:-1}"
OLLAMA_KEEP_ALIVE="${OLLAMA_KEEP_ALIVE:-30m}"
OLLAMA_LOAD_TIMEOUT="${OLLAMA_LOAD_TIMEOUT:-5m}"

MAX_IN_FLIGHT="${MAX_IN_FLIGHT:-2}"
MAX_ISSUE_STRIKES="${MAX_ISSUE_STRIKES:-3}"
AGENT_MAX_TURNS="${AGENT_MAX_TURNS:-30}"
AGENT_TIMEOUT_SECONDS="${AGENT_TIMEOUT_SECONDS:-900}"
CLAUDE_EXTRA_ARGS="${CLAUDE_EXTRA_ARGS:---dangerously-skip-permissions}"
CLAUDE_DISALLOWED_TOOLS="${CLAUDE_DISALLOWED_TOOLS:-Agent,Task,TodoWrite,Glob,ReportFindings,ScheduleWakeup,Skill,Workflow}"
SWARM_MODE="${SWARM_MODE:-full}"
if [ -n "${TESTER_FILE_BUG_ISSUES:-}" ]; then
  _TESTER_FILE_BUG_ISSUES_EXPLICIT=1
else
  _TESTER_FILE_BUG_ISSUES_EXPLICIT=0
  if [ "${SWARM_MODE}" = "staging-only" ]; then
    TESTER_FILE_BUG_ISSUES="0"
  else
    TESTER_FILE_BUG_ISSUES="1"
  fi
fi
SWARM_CYCLE_INTERVAL_SECONDS="${SWARM_CYCLE_INTERVAL_SECONDS:-180}"
SWARM_AGENT_STAGGER_SECONDS="${SWARM_AGENT_STAGGER_SECONDS:-10}"
SWARM_TMUX_SESSION="${SWARM_TMUX_SESSION:-fairwork-swarm}"
ENABLE_STAGING_DEPLOY="${ENABLE_STAGING_DEPLOY:-1}"
STAGING_COMPOSE_PROJECT="${STAGING_COMPOSE_PROJECT:-fairwork}"
STAGING_FRONTEND_URL="${STAGING_FRONTEND_URL:-http://127.0.0.1:3001}"
STAGING_BACKEND_URL="${STAGING_BACKEND_URL:-http://127.0.0.1:3000}"
LOG_RETENTION_DAYS="${LOG_RETENTION_DAYS:-14}"

validate_swarm_mode() {
  local mode
  if [ $# -gt 0 ]; then
    mode="$1"
  else
    mode="${SWARM_MODE:-}"
  fi
  case "${mode}" in
    full|staging-only)
      return 0
      ;;
    *)
      echo "Invalid SWARM_MODE: '${mode}' (expected 'full' or 'staging-only')" >&2
      return 1
      ;;
  esac
}

resolve_swarm_mode_defaults() {
  validate_swarm_mode "${SWARM_MODE:-}" || return 1

  if [ "${_TESTER_FILE_BUG_ISSUES_EXPLICIT:-0}" -ne 1 ]; then
    if [ "${SWARM_MODE}" = "staging-only" ]; then
      TESTER_FILE_BUG_ISSUES="0"
    else
      TESTER_FILE_BUG_ISSUES="1"
    fi
  fi

  case "${TESTER_FILE_BUG_ISSUES:-}" in
    0|1)
      ;;
    *)
      echo "Invalid TESTER_FILE_BUG_ISSUES: '${TESTER_FILE_BUG_ISSUES:-}' (expected '0' or '1')" >&2
      return 1
      ;;
  esac

  export SWARM_MODE TESTER_FILE_BUG_ISSUES
}

ensure_state_dirs() {
  mkdir -p "${FAIRWORK_LOG_DIR}" "${FAIRWORK_LOCK_DIR}" "${FAIRWORK_WORKTREE_DIR}"
}

log_msg() {
  local level="$1"
  shift
  printf '[%s] [%s] %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "${level}" "$*"
}

require_cmd() {
  local cmd="$1"
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    log_msg "ERROR" "Required command not found in PATH: ${cmd}"
    return 1
  fi
}

# Portable atomic lock using mkdir with stale-PID recovery
acquire_lock() {
  local name="$1"
  local lock_path="${FAIRWORK_LOCK_DIR}/${name}.lock"
  local pid_file="${lock_path}/pid"

  ensure_state_dirs

  if mkdir "${lock_path}" 2>/dev/null; then
    echo "$$" > "${pid_file}"
    return 0
  fi

  # Check if existing lock belongs to a dead process
  if [ -f "${pid_file}" ]; then
    local existing_pid
    existing_pid="$(cat "${pid_file}" 2>/dev/null || true)"
    if [ -n "${existing_pid}" ] && ! kill -0 "${existing_pid}" 2>/dev/null; then
      log_msg "WARN" "Removing stale lock for ${name} (dead PID ${existing_pid})"
      rm -rf "${lock_path}"
      if mkdir "${lock_path}" 2>/dev/null; then
        echo "$$" > "${pid_file}"
        return 0
      fi
    fi
  fi

  return 1
}

release_lock() {
  local name="$1"
  local lock_path="${FAIRWORK_LOCK_DIR}/${name}.lock"
  rm -rf "${lock_path}"
}

check_ollama_ready() {
  curl -fsS --max-time 5 "${OLLAMA_BASE_URL}/api/tags" >/dev/null 2>&1
}

count_open_prs() {
  gh pr list -R "${FAIRWORK_GH_REPO}" --state open --limit 50 --json number --jq 'length'
}

count_issues_with_label() {
  local label="$1"
  gh issue list -R "${FAIRWORK_GH_REPO}" --state open --label "${label}" --limit 50 --json number --jq 'length'
}

count_active_wip() {
  local open_prs ready_issues in_progress_issues
  open_prs="$(count_open_prs)"
  ready_issues="$(count_issues_with_label "status:ready")"
  in_progress_issues="$(count_issues_with_label "in-progress")"
  echo $((open_prs + ready_issues + in_progress_issues))
}

count_prs_needing_review() {
  gh pr list -R "${FAIRWORK_GH_REPO}" --state open --limit 50 --json number,labels \
    --jq '[.[] | select((.labels | map(.name) | index("ready-to-merge") | not) and (.labels | map(.name) | index("changes-requested") | not))] | length'
}

count_prs_changes_requested() {
  gh pr list -R "${FAIRWORK_GH_REPO}" --state open --label "changes-requested" --limit 50 --json number --jq 'length'
}

# Run a command with a wall-clock timeout and process-group cleanup (prevents hung locks on macOS)
run_with_timeout() {
  local seconds="$1"
  shift

  if command -v timeout >/dev/null 2>&1; then
    timeout --kill-after=10 "${seconds}" "$@"
    return $?
  fi

  if command -v gtimeout >/dev/null 2>&1; then
    gtimeout --kill-after=10 "${seconds}" "$@"
    return $?
  fi

  if command -v python3 >/dev/null 2>&1; then
    python3 -c '
import os, signal, subprocess, sys
timeout = float(sys.argv[1])
cmd = sys.argv[2:]
proc = subprocess.Popen(cmd, start_new_session=True)

def terminate_group():
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass

def handle_term(signum, _frame):
    terminate_group()
    sys.exit(128 + signum)

signal.signal(signal.SIGTERM, handle_term)
try:
    sys.exit(proc.wait(timeout=timeout))
except subprocess.TimeoutExpired:
    terminate_group()
    sys.stderr.write(f"[timeout] Command exceeded {int(timeout)}s and process group was terminated.\n")
    sys.exit(124)
except KeyboardInterrupt:
    terminate_group()
    sys.exit(130)
' "${seconds}" "$@"
    return $?
  fi

  "$@"
}

# Invoke Claude Code strictly against local Ollama via `ollama launch claude` (avoids unrecognized_model / autocompact thrashing)
invoke_claude_ollama() {
  local prompt_file="$1"
  local task_prompt="$2"
  local workdir="${3:-${FAIRWORK_REPO_DIR}}"
  local allowed_tools="${4:-Bash,Read,Grep}"

  require_cmd claude

  local system_prompt
  system_prompt="$(cat "${prompt_file}")"

  local extra_args=()
  if [ -n "${CLAUDE_EXTRA_ARGS}" ]; then
    # shellcheck disable=SC2206
    extra_args=(${CLAUDE_EXTRA_ARGS})
  fi

  local claude_flags=(
    -p "${task_prompt}"
    --append-system-prompt "${system_prompt}"
    --allowedTools "${allowed_tools}"
    --disallowedTools "${CLAUDE_DISALLOWED_TOOLS}"
    --max-turns "${AGENT_MAX_TURNS}"
    "${extra_args[@]}"
  )

  (
    cd "${workdir}"
    unset ANTHROPIC_API_KEY
    export ANTHROPIC_BASE_URL="${OLLAMA_BASE_URL}"
    export ANTHROPIC_AUTH_TOKEN="${ANTHROPIC_AUTH_TOKEN}"
    export CLAUDE_CODE_MAX_CONTEXT_TOKENS="${CLAUDE_CODE_MAX_CONTEXT_TOKENS}"
    export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1

    if [ "${USE_OLLAMA_LAUNCH}" = "1" ] && command -v ollama >/dev/null 2>&1; then
      run_with_timeout "${AGENT_TIMEOUT_SECONDS}" \
        ollama launch claude --model "${OLLAMA_MODEL}" -- "${claude_flags[@]}"
    else
      run_with_timeout "${AGENT_TIMEOUT_SECONDS}" \
        claude --model "${OLLAMA_MODEL}" "${claude_flags[@]}"
    fi
  )
}

prune_old_logs() {
  if [ -d "${FAIRWORK_LOG_DIR}" ]; then
    find "${FAIRWORK_LOG_DIR}" -type f -name '*.log' -mtime "+${LOG_RETENTION_DAYS}" -delete 2>/dev/null || true
  fi
}
