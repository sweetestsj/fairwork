#!/usr/bin/env bash
# Continuous coordinator loop for the FairWork 4-agent Mac Mini swarm.
# Runs Approver-y -> SWE-y -> PM-y -> Tester-y sequentially in `full` mode,
# or ONLY Tester-y (always-on staging without Ollama/Claude) in `staging-only` mode.
#
# Usage:
#   ./ops/agents/scripts/swarm-loop.sh [--staging-only] [--mode <full|staging-only>]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./common.sh
source "${SCRIPT_DIR}/common.sh"

while [ $# -gt 0 ]; do
  case "$1" in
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
      echo "Usage: $0 [--staging-only] [--mode <full|staging-only>]"
      echo "  --staging-only             Run only tester-y (skip Ollama, approver-y, swe-y, pm-y)"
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

ensure_state_dirs

if ! acquire_lock "swarm-loop"; then
  log_msg "ERROR" "swarm-loop is already running; exiting"
  exit 1
fi

STOP_REQUESTED=0
handle_signal() {
  log_msg "INFO" "Received stop signal; finishing current step and exiting cleanly"
  STOP_REQUESTED=1
}
trap handle_signal INT TERM
trap 'release_lock "swarm-loop"' EXIT

log_msg "INFO" "Starting FairWork swarm loop (mode=${SWARM_MODE}, repo=${FAIRWORK_GH_REPO}, model=${OLLAMA_MODEL}, max_in_flight=${MAX_IN_FLIGHT}, tester_file_bug_issues=${TESTER_FILE_BUG_ISSUES})"

if [ "${SWARM_MODE}" = "staging-only" ]; then
  AGENTS=(tester-y)
else
  AGENTS=(approver-y swe-y pm-y tester-y)
fi

while [ "${STOP_REQUESTED}" -eq 0 ]; do
  if [ "${SWARM_MODE}" != "staging-only" ]; then
    if ! check_ollama_ready; then
      log_msg "WARN" "Ollama not ready at ${OLLAMA_BASE_URL}; retrying in 30s"
      sleep 30
      continue
    fi
  fi

  for agent in "${AGENTS[@]}"; do
    if [ "${STOP_REQUESTED}" -ne 0 ]; then
      break
    fi

    if ! "${SCRIPT_DIR}/run-agent.sh" "${agent}"; then
      log_msg "WARN" "${agent} exited non-zero; continuing swarm cycle"
    fi

    if [ "${STOP_REQUESTED}" -eq 0 ]; then
      sleep "${SWARM_AGENT_STAGGER_SECONDS}"
    fi
  done

  if [ "${STOP_REQUESTED}" -eq 0 ]; then
    log_msg "INFO" "Cycle complete; sleeping ${SWARM_CYCLE_INTERVAL_SECONDS}s"
    sleep "${SWARM_CYCLE_INTERVAL_SECONDS}"
  fi
done

log_msg "INFO" "FairWork swarm loop stopped"
