#!/usr/bin/env bash
# Idempotent user-space setup for the FairWork 4-agent Mac Mini swarm.
# Touches ZERO macOS system files, LaunchAgents, or launchctl state.
#
# Usage:
#   ./ops/agents/install.sh [--dry-run]

set -euo pipefail

OPS_AGENTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${OPS_AGENTS_DIR}/../.." && pwd)"

DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      ;;
    -h|--help)
      echo "Usage: $0 [--dry-run]"
      echo "  --dry-run  Check dependencies and preview user-space directories without modifying files"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

CONFIG_DIR="${HOME}/.config/fairwork-agents"
CONFIG_FILE="${CONFIG_DIR}/config.env"
STATE_DIR="${HOME}/.local/state/fairwork-agents"

echo "=== FairWork Mac Mini Agent Setup (User-Space Only) ==="
echo "Repo dir    : ${REPO_DIR}"
echo "Config file : ${CONFIG_FILE}"
echo "State dir   : ${STATE_DIR}"
echo "Dry run     : ${DRY_RUN}"
echo ""

MISSING_DEPS=0
for dep in git gh jq curl; do
  if ! command -v "${dep}" >/dev/null 2>&1; then
    echo "[WARN] Missing dependency in PATH: ${dep}"
    MISSING_DEPS=$((MISSING_DEPS + 1))
  else
    echo "[OK] Found ${dep}: $(command -v "${dep}")"
  fi
done

for opt_dep in ollama claude; do
  if ! command -v "${opt_dep}" >/dev/null 2>&1; then
    echo "[WARN] Missing runtime tool in PATH: ${opt_dep}"
    if [ "${DRY_RUN}" -eq 0 ]; then
      MISSING_DEPS=$((MISSING_DEPS + 1))
    fi
  else
    echo "[OK] Found ${opt_dep}: $(command -v "${opt_dep}")"
  fi
done

if command -v tmux >/dev/null 2>&1; then
  echo "[OK] Found tmux: $(command -v tmux) (recommended for detached swarm sessions)"
else
  echo "[INFO] tmux not found (optional; start-swarm.sh will use --foreground or nohup)"
fi

if [ "${DRY_RUN}" -eq 0 ] && [ "${MISSING_DEPS}" -gt 0 ]; then
  echo "[ERROR] Install missing dependencies above before re-running install.sh" >&2
  exit 1
fi

if [ "${DRY_RUN}" -eq 1 ]; then
  echo ""
  echo "[DRY-RUN] Would create ${CONFIG_DIR} and ${STATE_DIR}/{logs,locks,worktrees}"
  echo "[DRY-RUN] Would copy env.example -> ${CONFIG_FILE} if absent"
  echo "[DRY-RUN] Would ensure executable bit on ops/agents scripts"
  echo "[DRY-RUN] No macOS system files or LaunchAgents are touched."
  exit 0
fi

# 1. Create user-space config and state directories
mkdir -p "${CONFIG_DIR}" "${STATE_DIR}/logs" "${STATE_DIR}/locks" "${STATE_DIR}/worktrees"

# 2. Seed config.env once (never overwrite existing user settings)
if [ ! -f "${CONFIG_FILE}" ]; then
  sed "s|^FAIRWORK_REPO_DIR=.*|FAIRWORK_REPO_DIR=\"${REPO_DIR}\"|" \
    "${OPS_AGENTS_DIR}/env.example" > "${CONFIG_FILE}"
  chmod 600 "${CONFIG_FILE}"
  echo "[OK] Created ${CONFIG_FILE}"
else
  echo "[OK] Preserved existing ${CONFIG_FILE}"
fi

# 3. Ensure executable permissions on scripts
chmod +x \
  "${OPS_AGENTS_DIR}/install.sh" \
  "${OPS_AGENTS_DIR}/scripts/common.sh" \
  "${OPS_AGENTS_DIR}/scripts/next-slice.py" \
  "${OPS_AGENTS_DIR}/scripts/verify-diff.py" \
  "${OPS_AGENTS_DIR}/scripts/start-ollama.sh" \
  "${OPS_AGENTS_DIR}/scripts/start-swarm.sh" \
  "${OPS_AGENTS_DIR}/scripts/stop-swarm.sh" \
  "${OPS_AGENTS_DIR}/scripts/run-agent.sh" \
  "${OPS_AGENTS_DIR}/scripts/swarm-loop.sh" \
  "${OPS_AGENTS_DIR}/scripts/healthcheck.sh"

echo ""
echo "Setup complete (zero system files modified)."
echo "Next steps:"
echo "  1. Review ${CONFIG_FILE}"
echo "  2. Start Ollama + swarm: ${OPS_AGENTS_DIR}/scripts/start-swarm.sh"
echo "  3. Check status       : ${OPS_AGENTS_DIR}/scripts/healthcheck.sh"
