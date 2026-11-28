#!/usr/bin/env bash
# Single-command launcher for the FairWork 4-agent Mac Mini swarm.
# Starts tuned Ollama in user space if not already running, validates gh auth,
# and launches swarm-loop.sh in tmux (default) or foreground (--foreground).
#
# Usage:
#   ./ops/agents/scripts/start-swarm.sh [--foreground] [--restart-ollama]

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
    -h|--help)
      echo "Usage: $0 [--foreground] [--restart-ollama]"
      echo "  --foreground      Run swarm-loop.sh in the current terminal instead of tmux"
      echo "  --restart-ollama  Restart script-managed Ollama with tuned M4 Pro env vars"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

require_cmd git
require_cmd gh
require_cmd jq
require_cmd curl
require_cmd ollama
require_cmd claude

ensure_state_dirs

if ! gh auth status >/dev/null 2>&1; then
  log_msg "ERROR" "gh CLI is not authenticated. Run: gh auth login"
  exit 1
fi

# 1. Ensure tuned local Ollama + model are ready
if [ "${RESTART_OLLAMA}" -eq 1 ]; then
  "${SCRIPT_DIR}/start-ollama.sh" --restart
else
  "${SCRIPT_DIR}/start-ollama.sh"
fi

# 2. Launch swarm loop
if [ "${FOREGROUND}" -eq 1 ]; then
  log_msg "INFO" "Running swarm-loop.sh in foreground (Ctrl+C to stop)"
  exec "${SCRIPT_DIR}/swarm-loop.sh"
fi

if command -v tmux >/dev/null 2>&1; then
  if tmux has-session -t "${SWARM_TMUX_SESSION}" 2>/dev/null; then
    log_msg "INFO" "tmux session '${SWARM_TMUX_SESSION}' is already running."
    echo "Attach with: tmux attach -t ${SWARM_TMUX_SESSION}"
    exit 0
  fi

  tmux new-session -d -s "${SWARM_TMUX_SESSION}" "${SCRIPT_DIR}/swarm-loop.sh"
  log_msg "INFO" "Started swarm in tmux session '${SWARM_TMUX_SESSION}'"
  echo "Attach with: tmux attach -t ${SWARM_TMUX_SESSION}"
  echo "Stop with  : ${SCRIPT_DIR}/stop-swarm.sh"
else
  SWARM_LOG_FILE="${FAIRWORK_LOG_DIR}/swarm.log"
  SWARM_PID_FILE="${FAIRWORK_STATE_DIR}/swarm.pid"
  nohup "${SCRIPT_DIR}/swarm-loop.sh" >> "${SWARM_LOG_FILE}" 2>&1 &
  echo $! > "${SWARM_PID_FILE}"
  log_msg "INFO" "tmux not installed; started swarm in background (PID $(cat "${SWARM_PID_FILE}")) -> ${SWARM_LOG_FILE}"
  echo "Stop with  : ${SCRIPT_DIR}/stop-swarm.sh"
fi
