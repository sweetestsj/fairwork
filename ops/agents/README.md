# FairWork Mac Mini Agent Ops (`ops/agents/`)

Version-controlled, sanitized automation for running the 4-agent FairWork swarm (`PM-y`, `SWE-y`, `Approver-y`, `Tester-y`) on an **Apple M4 Pro Mac Mini (48 GB RAM)** using **Claude Code + Ollama 0.40.16 (`qwen3-coder:30b`)**, with manual PR review and merge oversight from a MacBook Air.

**Zero macOS system changes:** Everything runs strictly in user space—no `~/Library/LaunchAgents`, no `launchctl`, and no root/system modifications. Starting the swarm handles starting local Ollama with tuned M4 Pro settings automatically.

## Architecture & Guardrails

| Agent | Responsibility | Pre-flight Shell Gate |
| --- | --- | --- |
| **PM-y** | Plans next non-overlapping vertical slice (`<= 4` files / `<= 250` LOC) from `ROADMAP.md` & `PRODUCT.md`, deduplicates issues, applies `status:ready`. | Skips LLM if open PRs + `status:ready` + `in-progress` issues >= `MAX_IN_FLIGHT` (`2`). |
| **SWE-y** | Addresses `changes-requested` PRs first; otherwise claims one non-overlapping `status:ready` issue in an isolated git worktree (`feat/<issue>-work`), runs backend + frontend tests, opens PR. | Skips LLM if there are no `changes-requested` PRs and no actionable `status:ready` issues under the WIP cap. |
| **Approver-y** | Reviews open PRs lacking `ready-to-merge` / `changes-requested`, verifies diff size & test suite, labels `ready-to-merge` or `changes-requested`. **Never merges PRs.** | Skips LLM if no open PR needs review. |
| **Tester-y** | Runs deterministic backend Jest + frontend typecheck/Vitest/build checks on `main`; invokes LLM only on failure to file a single deduplicated `bug` issue. | Deterministic shell test run executes first; zero LLM tokens spent when `main` is green. |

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

# Restart script-managed Ollama with updated tuning env vars
./ops/agents/scripts/start-ollama.sh --restart

# Run a single agent tick manually
./ops/agents/scripts/run-agent.sh pm-y
./ops/agents/scripts/run-agent.sh swe-y
./ops/agents/scripts/run-agent.sh approver-y
./ops/agents/scripts/run-agent.sh tester-y

# Check Ollama, model readiness, gh auth, WIP counts, and recent logs
./ops/agents/scripts/healthcheck.sh
```

## Remote Oversight from MacBook Air

```bash
# Start or stop the swarm over SSH
ssh <mac-mini-host> '~/fairwork/ops/agents/scripts/start-swarm.sh'
ssh <mac-mini-host> '~/fairwork/ops/agents/scripts/stop-swarm.sh'

# Check health over SSH
ssh <mac-mini-host> '~/fairwork/ops/agents/scripts/healthcheck.sh'

# Review PRs approved by Approver-y
gh pr list -R sweetestsj/fairwork --label ready-to-merge
```
