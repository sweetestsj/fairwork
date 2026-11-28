#!/usr/bin/env bash
# Cleanly stops the FairWork 4-agent swarm (and optionally script-managed Ollama with --all).
#
# Usage:
#   ./ops/agents/scripts/stop-swarm.sh [--all]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
source "${SCRIPT_DIR}/common.sh"

STOP_ALL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --all)
      STOP_ALL=1
      ;;
    -h|--help)
      echo "Usage: $0 [--all]"
      echo "  --all  Also stop script-managed Ollama started by start-ollama.sh"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

STOPPED_ANY=0

# 1. Stop swarm loop via its lock PID first for graceful SIGTERM shutdown
SWARM_LOCK_PID="${FAIRWORK_LOCK_DIR}/swarm-loop.lock/pid"
if [ -f "${SWARM_LOCK_PID}" ]; then
  pid="$(cat "${SWARM_LOCK_PID}" 2>/dev/null || true)"
  if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
    log_msg "INFO" "Sending SIGTERM to swarm-loop (PID ${pid})"
    kill -TERM "${pid}" 2>/dev/null || true
    STOPPED_ANY=1
  fi
fi

# 2. Stop tmux session if still present
if command -v tmux >/dev/null 2>&1 && tmux has-session -t "${SWARM_TMUX_SESSION}" 2>/dev/null; then
  sleep 1
  if tmux has-session -t "${SWARM_TMUX_SESSION}" 2>/dev/null; then
    log_msg "INFO" "Closing tmux session '${SWARM_TMUX_SESSION}'"
    tmux kill-session -t "${SWARM_TMUX_SESSION}" 2>/dev/null || true
    STOPPED_ANY=1
  fi
fi

# 3. Stop background PID file if present
SWARM_PID_FILE="${FAIRWORK_STATE_DIR}/swarm.pid"
if [ -f "${SWARM_PID_FILE}" ]; then
  pid="$(cat "${SWARM_PID_FILE}" 2>/dev/null || true)"
  if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
    log_msg "INFO" "Sending SIGTERM to background swarm (PID ${pid})"
    kill -TERM "${pid}" 2>/dev/null || true
    STOPPED_ANY=1
  fi
  rm -f "${SWARM_PID_FILE}"
fi

if [ "${STOPPED_ANY}" -eq 0 ]; then
  log_msg "INFO" "No running swarm-loop found"
fi

# 4. Optionally stop script-managed Ollama
if [ "${STOP_ALL}" -eq 1 ]; then
  OLLAMA_PID_FILE="${FAIRWORK_STATE_DIR}/ollama.pid"
  if [ -f "${OLLAMA_PID_FILE}" ]; then
    pid="$(cat "${OLLAMA_PID_FILE}" 2>/dev/null || true)"
    if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
      log_msg "INFO" "Stopping script-managed Ollama (PID ${pid})"
      kill -TERM "${pid}" 2>/dev/null || true
    fi
    rm -f "${OLLAMA_PID_FILE}"
  else
    log_msg "INFO" "No script-managed Ollama PID file found (leaving external Ollama untouched)"
  fi
fi
