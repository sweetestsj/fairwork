#!/usr/bin/env bash
# Single-command launcher for the FairWork 4-agent Mac Mini swarm.
# Starts tuned Ollama in user space if not already running (in full mode), validates gh auth,
# and launches swarm-loop.sh in tmux (default), nohup fallback, or foreground (--foreground).
#
# Usage:
#   ./ops/agents/scripts/start-swarm.sh [--foreground] [--restart-ollama] [--staging-only] [--mode <full|staging-only>]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
source "${SCRIPT_DIR}/common.sh"

FOREGROUND=0
RESTART_OLLAMA=0

while [ $# -gt 0 ]; do
  case "$1" in
    --foreground)
      FOREGROUND=1
      ;;
    --restart-ollama)
      RESTART_OLLAMA=1
      ;;
    --staging-only)
      SWARM_MODE="staging-only"
      ;;
    --mode)
      if [ $# -lt 2 ] || [ -z "${2:-}" ] || [ "${2#-}" != "$2" ]; then
        echo "[ERROR] Missing value for --mode (expected 'full' or 'staging-only')" >&2
        exit 1
      fi
      SWARM_MODE="$2"
      validate_swarm_mode "${SWARM_MODE}" || exit 1
      shift
      ;;
    --mode=*)
      SWARM_MODE="${1#--mode=}"
      if [ -z "${SWARM_MODE}" ]; then
        echo "[ERROR] Missing value for --mode (expected 'full' or 'staging-only')" >&2
        exit 1
      fi
      validate_swarm_mode "${SWARM_MODE}" || exit 1
      ;;
    -h|--help)
      echo "Usage: $0 [--foreground] [--restart-ollama] [--staging-only] [--mode <full|staging-only>]"
      echo "  --foreground               Run swarm-loop.sh in the current terminal instead of tmux"
      echo "  --restart-ollama           Restart script-managed Ollama with tuned M4 Pro env vars (full mode)"
      echo "  --staging-only             Run only tester-y staging loop without Ollama or Claude Code"
      echo "  --mode <full|staging-only> Explicitly set swarm execution mode (default: full)"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

resolve_swarm_mode_defaults

require_cmd git
require_cmd gh
require_cmd jq
require_cmd curl
if [ "${SWARM_MODE}" != "staging-only" ]; then
  require_cmd ollama
  require_cmd claude
fi

ensure_state_dirs

if ! gh auth status >/dev/null 2>&1; then
  log_msg "ERROR" "gh CLI is not authenticated. Run: gh auth login"
  exit 1
fi

# 1. Ensure tuned local Ollama + model are ready (full mode only)
if [ "${SWARM_MODE}" != "staging-only" ]; then
  if [ "${RESTART_OLLAMA}" -eq 1 ]; then
    "${SCRIPT_DIR}/start-ollama.sh" --restart
  else
    "${SCRIPT_DIR}/start-ollama.sh"
  fi
else
  log_msg "INFO" "Staging-only mode enabled; skipping Ollama startup"
fi

# 2. Launch swarm loop
if [ "${FOREGROUND}" -eq 1 ]; then
  log_msg "INFO" "Running swarm-loop.sh in foreground (mode=${SWARM_MODE}, Ctrl+C to stop)"
  if [ "${SWARM_MODE}" = "staging-only" ]; then
    exec "${SCRIPT_DIR}/swarm-loop.sh" --staging-only
  else
    exec "${SCRIPT_DIR}/swarm-loop.sh"
  fi
fi

if command -v tmux >/dev/null 2>&1; then
  if tmux has-session -t "${SWARM_TMUX_SESSION}" 2>/dev/null; then
    log_msg "INFO" "tmux session '${SWARM_TMUX_SESSION}' is already running."
    echo "Attach with: tmux attach -t ${SWARM_TMUX_SESSION}"
    exit 0
  fi

  if [ "${SWARM_MODE}" = "staging-only" ]; then
    tmux new-session -d -s "${SWARM_TMUX_SESSION}" \
      env SWARM_MODE="${SWARM_MODE}" TESTER_FILE_BUG_ISSUES="${TESTER_FILE_BUG_ISSUES}" \
      "${SCRIPT_DIR}/swarm-loop.sh" --staging-only
  else
    tmux new-session -d -s "${SWARM_TMUX_SESSION}" \
      env SWARM_MODE="${SWARM_MODE}" TESTER_FILE_BUG_ISSUES="${TESTER_FILE_BUG_ISSUES}" \
      "${SCRIPT_DIR}/swarm-loop.sh"
  fi
  log_msg "INFO" "Started swarm in tmux session '${SWARM_TMUX_SESSION}' (mode=${SWARM_MODE})"
  echo "Attach with: tmux attach -t ${SWARM_TMUX_SESSION}"
  echo "Stop with  : ${SCRIPT_DIR}/stop-swarm.sh"
else
  SWARM_LOG_FILE="${FAIRWORK_LOG_DIR}/swarm.log"
  SWARM_PID_FILE="${FAIRWORK_STATE_DIR}/swarm.pid"
  if [ "${SWARM_MODE}" = "staging-only" ]; then
    nohup "${SCRIPT_DIR}/swarm-loop.sh" --staging-only >> "${SWARM_LOG_FILE}" 2>&1 &
  else
    nohup "${SCRIPT_DIR}/swarm-loop.sh" >> "${SWARM_LOG_FILE}" 2>&1 &
  fi
  echo $! > "${SWARM_PID_FILE}"
  log_msg "INFO" "tmux not installed; started swarm in background (mode=${SWARM_MODE}, PID $(cat "${SWARM_PID_FILE}")) -> ${SWARM_LOG_FILE}"
  echo "Stop with  : ${SCRIPT_DIR}/stop-swarm.sh"
fi
