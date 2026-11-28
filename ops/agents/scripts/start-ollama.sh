#!/usr/bin/env bash
# Starts local Ollama in user space with tuned Apple M4 Pro (48 GB) environment variables.
# Touches ZERO macOS system files or LaunchAgents.
#
# Usage:
#   ./ops/agents/scripts/start-ollama.sh [--restart]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
source "${SCRIPT_DIR}/common.sh"

RESTART=0
while [ $# -gt 0 ]; do
  case "$1" in
    --restart)
      RESTART=1
      ;;
    -h|--help)
      echo "Usage: $0 [--restart]"
      echo "  --restart  Stop any script-managed Ollama process and start fresh with tuned env vars"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

require_cmd ollama
require_cmd curl
ensure_state_dirs

OLLAMA_PID_FILE="${FAIRWORK_STATE_DIR}/ollama.pid"
OLLAMA_LOG_FILE="${FAIRWORK_LOG_DIR}/ollama.log"

stop_managed_ollama() {
  if [ -f "${OLLAMA_PID_FILE}" ]; then
    local pid
    pid="$(cat "${OLLAMA_PID_FILE}" 2>/dev/null || true)"
    if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
      log_msg "INFO" "Stopping managed Ollama process (PID ${pid})"
      kill -TERM "${pid}" 2>/dev/null || true
      for _ in 1 2 3 4 5 6 7 8 9 10; do
        if ! kill -0 "${pid}" 2>/dev/null; then
          break
        fi
        sleep 1
      done
    fi
    rm -f "${OLLAMA_PID_FILE}"
  fi
}

if [ "${RESTART}" -eq 1 ]; then
  stop_managed_ollama
fi

if check_ollama_ready; then
  log_msg "INFO" "Ollama already running at ${OLLAMA_BASE_URL}"
else
  log_msg "INFO" "Starting Ollama (${OLLAMA_HOST}, ctx=${OLLAMA_CONTEXT_LENGTH}, parallel=${OLLAMA_NUM_PARALLEL}, kv=${OLLAMA_KV_CACHE_TYPE}) -> ${OLLAMA_LOG_FILE}"
  (
    export OLLAMA_HOST
    export OLLAMA_FLASH_ATTENTION
    export OLLAMA_KV_CACHE_TYPE
    export OLLAMA_CONTEXT_LENGTH
    export OLLAMA_NUM_PARALLEL
    export OLLAMA_MAX_LOADED_MODELS
    export OLLAMA_KEEP_ALIVE
    export OLLAMA_LOAD_TIMEOUT

    nohup ollama serve >> "${OLLAMA_LOG_FILE}" 2>&1 &
    echo $! > "${OLLAMA_PID_FILE}"
  )

  READY=0
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if check_ollama_ready; then
      READY=1
      break
    fi
    sleep 1
  done

  if [ "${READY}" -ne 1 ]; then
    log_msg "ERROR" "Ollama failed to become ready at ${OLLAMA_BASE_URL} (see ${OLLAMA_LOG_FILE})"
    exit 1
  fi
  log_msg "INFO" "Ollama ready at ${OLLAMA_BASE_URL} (PID $(cat "${OLLAMA_PID_FILE}"))"
fi

# Ensure required model is pulled
if ! ollama list 2>/dev/null | awk '{print $1}' | grep -Fxq "${OLLAMA_MODEL}"; then
  log_msg "INFO" "Pulling model ${OLLAMA_MODEL}..."
  ollama pull "${OLLAMA_MODEL}"
else
  log_msg "INFO" "Model available: ${OLLAMA_MODEL}"
fi
