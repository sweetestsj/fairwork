# FairWork Mac Mini Agent Ops (`ops/agents/`)

Version-controlled, sanitized automation for running the 4-agent FairWork swarm (`PM-y`, `SWE-y`, `Approver-y`, `Tester-y`) on an **Apple M4 Pro Mac Mini (48 GB RAM)** using **Claude Code + Ollama 0.40.16 (`qwen3-coder:30b`)**, with manual PR review and merge oversight from a MacBook Air.

**Zero macOS system changes:** Everything runs strictly in user space—no `~/Library/LaunchAgents`, no `launchctl`, and no root/system modifications. Starting the swarm handles starting local Ollama with tuned M4 Pro settings automatically.

## Architecture & Guardrails

Deterministic shell/Python scripts handle **all** GitHub & Git orchestration (`next-slice.py`, `verify-diff.py`, worktrees, `git commit/push`, `gh issue create`, `gh pr create`, label transitions, and orphan `in-progress` recovery). The local LLM (`qwen3-coder:30b`) focuses strictly on code editing, tests, and read-only review—preventing duplicate issues, hallucinated paths, and stranded branches.

| Agent | Deterministic Harness Responsibility | LLM (`qwen3-coder:30b`) Responsibility |
| --- | --- | --- |
| **PM-y** | Enforces `MAX_IN_FLIGHT=2`, picks next non-overlapping eligible slice from `ROADMAP.md` (`next-slice.py`), runs `gh issue create` **at most once**. | Read-only (`Read,Grep`) inspection to draft concise acceptance criteria bullets. |
| **SWE-y** | Recovers orphaned `in-progress` issues, creates isolated worktree, runs `verify-diff.py` + `backend`/`frontend` tests (with 1 automatic repair pass), then runs `git commit`, `git push`, and `gh pr create`. | Edits target files & tests inside the worktree only (never runs `git push` or `gh`). |
| **Approver-y** | Checks out PR in worktree, runs `verify-diff.py` + real test suites first (auto-rejecting failures), then posts verdict and applies `ready-to-merge` or `changes-requested`. **Never merges PRs.** | Read-only (`Read,Grep`) diff review returning JSON `approve` / `request_changes`. |
| **Tester-y** | Runs backend Jest + frontend typecheck/Vitest/build on `origin/main`; files at most 1 deduplicated `bug` issue on failure. | Zero LLM tokens spent when `main` is green. |

### Locked-in Operational Policies
- **Manual PR merges only:** Agents never run `gh pr merge`; human reviews `ready-to-merge` PRs from the MacBook Air.
- **Max 2 in flight:** At most `2` non-overlapping issues/PRs in flight simultaneously (`MAX_IN_FLIGHT=2`).
- **Local inference only:** `ANTHROPIC_BASE_URL` points to `http://127.0.0.1:11434` and `ANTHROPIC_API_KEY` is explicitly unset so Claude Code never bills external Anthropic APIs.
- **No secrets in git:** Local machine paths and overrides live in `~/.config/fairwork-agents/config.env` (created from `env.example`).

## M4 Pro 48 GB Ollama Tuning (`start-ollama.sh` / `env.example`)

Applied automatically whenever `start-swarm.sh` or `start-ollama.sh` starts `ollama serve`:

| Setting | Value | Rationale |
| --- | --- | --- |
| `OLLAMA_HOST` | `127.0.0.1:11434` | Loopback-only binding. |
| `OLLAMA_FLASH_ATTENTION` | `1` | Faster attention and lower KV memory on Apple Silicon Metal. |
| `OLLAMA_KV_CACHE_TYPE` | `q8_0` | Cuts KV cache RAM ~50% with negligible quality loss for 32k context. |
| `OLLAMA_CONTEXT_LENGTH` | `32768` | Fits Claude Code prompts, tool calls, and diffs cleanly inside 48 GB RAM. |
| `OLLAMA_NUM_PARALLEL` | `2` | Matches `MAX_IN_FLIGHT=2` without memory pressure. |
| `OLLAMA_MAX_LOADED_MODELS` | `1` | Prevents loading a second 20 GB model and swapping. |
| `OLLAMA_KEEP_ALIVE` | `30m` | Keeps `qwen3-coder:30b` resident between ticks to avoid cold-load pauses. |

## Quick Start on the Mac Mini

```bash
# 1. One-time user-space setup (creates ~/.config/fairwork-agents/config.env & state dirs)
./ops/agents/install.sh

# 2. Trigger the swarm (auto-starts tuned Ollama + pulls model if missing + launches tmux session)
./ops/agents/scripts/start-swarm.sh

# 3. Watch live output (detach anytime with Ctrl+B then D)
tmux attach -t fairwork-swarm

# 4. Stop the swarm (add --all to also stop script-managed Ollama)
./ops/agents/scripts/stop-swarm.sh
```

Other handy commands:

```bash
# Run in foreground without tmux
./ops/agents/scripts/start-swarm.sh --foreground

# Run in staging-only mode (runs ONLY Tester-y; no Ollama/Claude required, no competing PRs/issues)
./ops/agents/scripts/start-swarm.sh --staging-only
./ops/agents/scripts/start-swarm.sh --staging-only --foreground
./ops/agents/scripts/swarm-loop.sh --staging-only

# Restart script-managed Ollama with updated tuning env vars
./ops/agents/scripts/start-ollama.sh --restart

# Run a single agent tick manually
./ops/agents/scripts/run-agent.sh pm-y
./ops/agents/scripts/run-agent.sh swe-y
./ops/agents/scripts/run-agent.sh approver-y
./ops/agents/scripts/run-agent.sh tester-y

# Check Ollama, model readiness, gh auth, WIP counts, and recent logs
./ops/agents/scripts/healthcheck.sh
./ops/agents/scripts/healthcheck.sh --staging-only
```

## Staging-Only Mode (`SWARM_MODE=staging-only`)

Use `staging-only` mode when cloud agents or human developers are actively opening PRs and you want the Mac Mini to keep the always-on Docker Compose staging stack updated without running `PM-y`, `SWE-y`, `Approver-y`, or local Ollama/Claude Code:

- **Runs only `Tester-y`:** `swarm-loop.sh` restricts `AGENTS=(tester-y)` and skips `approver-y`, `swe-y`, and `pm-y`.
- **Zero LLM / Ollama footprint:** `start-swarm.sh`, `swarm-loop.sh`, `run-agent.sh tester-y`, and `healthcheck.sh` do not require `ollama` or `claude` on `PATH` and skip `start-ollama.sh` and Ollama API readiness checks.
- **No competing bug issues by default:** `TESTER_FILE_BUG_ISSUES` automatically defaults to `0` in `staging-only` mode (and `1` in `full` mode), logging failures without calling `gh issue create`.

```bash
# Start staging-only via CLI flag (tmux by default; add --foreground to stay attached)
./ops/agents/scripts/start-swarm.sh --staging-only

# Or via environment variable / ~/.config/fairwork-agents/config.env
SWARM_MODE=staging-only ./ops/agents/scripts/start-swarm.sh
SWARM_MODE=staging-only ./ops/agents/scripts/healthcheck.sh

# Explicitly override automatic bug issue filing in either mode
TESTER_FILE_BUG_ISSUES=1 ./ops/agents/scripts/start-swarm.sh --staging-only
TESTER_FILE_BUG_ISSUES=0 ./ops/agents/scripts/run-agent.sh tester-y
```

## Remote Oversight & Live Staging Access from MacBook Air

`Tester-y` keeps a live Docker Compose staging stack (`:8807` frontend, `:8808` backend, `:8809` Postgres host — derived from browser-safe 4-digit `sha256("fairwork")[:8] % 9000 + 1000 = 8807`) running 24/7 on the Mac Mini and automatically rebuilds it whenever `main` updates. To browse it from your MacBook Air:

```bash
# Option A (Direct LAN / Tailscale): open http://<mac-mini-host>:8807 in your browser

# Option B (SSH tunnel): forward frontend (:8807) and backend (:8808), then open http://localhost:8807
ssh -N -L 8807:127.0.0.1:8807 -L 8808:127.0.0.1:8808 <mac-mini-host>

# Start or stop the swarm over SSH (add --staging-only to run Tester-y staging only)
ssh <mac-mini-host> '~/projects/fairwork/ops/agents/scripts/start-swarm.sh'
ssh <mac-mini-host> '~/projects/fairwork/ops/agents/scripts/start-swarm.sh --staging-only'
ssh <mac-mini-host> '~/projects/fairwork/ops/agents/scripts/stop-swarm.sh'

# Check health (including live staging status) over SSH
ssh <mac-mini-host> '~/projects/fairwork/ops/agents/scripts/healthcheck.sh'
ssh <mac-mini-host> '~/projects/fairwork/ops/agents/scripts/healthcheck.sh --staging-only'

# Review PRs approved by Approver-y
gh pr list -R sweetestsj/fairwork --label ready-to-merge
```
