#!/usr/bin/env python3
"""Opaque-box 4-tier hermetic E2E test suite for FairWork Mac Mini Ops staging-only mode.

Executes the real Bash scripts under ops/agents/scripts/ in isolated subprocesses using:
- Per-test tempfile.TemporaryDirectory() containing a real bare git origin + cloned repo
- Isolated HOME and FAIRWORK_STATE_DIR
- Executable PATH shims (npm, docker, curl, gh, tmux) + tripwire traps (ollama, claude, colima)
- Temporary FAIRWORK_AGENT_CONFIG injecting `export PATH="<shim_dir>:${PATH}"` after common.sh:11
"""

import os
import pathlib
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[3]
SCRIPTS_DIR = REPO_ROOT / "ops" / "agents" / "scripts"


def _write_executable(path: pathlib.Path, content: str) -> None:
    path.write_text(content, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


class OpsSandbox:
    """Hermetic subprocess sandbox with real git origin/repo and executable PATH shims."""

    def __init__(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="fairwork-ops-e2e-")
        self.root = pathlib.Path(self._tmp.name)
        self.home_dir = self.root / "home"
        self.state_dir = self.root / "state"
        self.shim_dir = self.root / "shims"
        self.control_dir = self.root / "control"
        self.origin_dir = self.root / "origin.git"
        self.repo_dir = self.root / "repo"
        self.work_clone_dir = self.root / "pusher"
        self.config_file = self.root / "config.env"
        self.calls_log = self.root / "shim-calls.log"
        self.tripwire_log = self.root / "tripwire.log"
        self.gh_issues_log = self.root / "gh-issues-created.log"

        for d in (self.home_dir, self.state_dir, self.shim_dir, self.control_dir):
            d.mkdir(parents=True, exist_ok=True)

        self._init_git_repos()
        self._install_shims()
        self._write_config()

    def cleanup(self) -> None:
        self._tmp.cleanup()

    def _run_git(self, args: list[str], cwd: pathlib.Path) -> str:
        res = subprocess.run(
            ["git", *args],
            cwd=str(cwd),
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        return res.stdout.strip()

    def _init_git_repos(self) -> None:
        self.origin_dir.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["git", "init", "--bare", str(self.origin_dir)],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        self._run_git(["symbolic-ref", "HEAD", "refs/heads/main"], cwd=self.origin_dir)

        self._run_git(["clone", str(self.origin_dir), str(self.work_clone_dir)], cwd=self.root)
        self._run_git(["checkout", "-b", "main"], cwd=self.work_clone_dir)
        self._run_git(["config", "user.name", "FairWork Test"], cwd=self.work_clone_dir)
        self._run_git(["config", "user.email", "test@fairwork.local"], cwd=self.work_clone_dir)

        (self.work_clone_dir / "backend").mkdir(parents=True, exist_ok=True)
        (self.work_clone_dir / "frontend").mkdir(parents=True, exist_ok=True)
        (self.work_clone_dir / "backend" / "package.json").write_text(
            '{"name":"fairwork-backend","version":"1.0.0"}\n', encoding="utf-8"
        )
        (self.work_clone_dir / "frontend" / "package.json").write_text(
            '{"name":"fairwork-frontend","version":"1.0.0"}\n', encoding="utf-8"
        )
        (self.work_clone_dir / "docker-compose.yml").write_text(
            "services:\n  backend:\n    image: alpine\n", encoding="utf-8"
        )
        (self.work_clone_dir / "README.md").write_text("# FairWork Sandbox\n", encoding="utf-8")

        self._run_git(["add", "-A"], cwd=self.work_clone_dir)
        self._run_git(["commit", "-m", "chore: initial sandbox commit"], cwd=self.work_clone_dir)
        self._run_git(["push", "-u", "origin", "main"], cwd=self.work_clone_dir)

        # Clone the repo that ops scripts operate against
        self._run_git(["clone", str(self.origin_dir), str(self.repo_dir)], cwd=self.root)
        self._run_git(["config", "user.name", "FairWork Test"], cwd=self.repo_dir)
        self._run_git(["config", "user.email", "test@fairwork.local"], cwd=self.repo_dir)

    def head_sha(self) -> str:
        return self._run_git(["rev-parse", "refs/heads/main"], cwd=self.origin_dir)

    def push_new_commit(self, message: str, broken_backend: bool = False) -> str:
        marker_file = self.work_clone_dir / "backend" / ".backend-fail"
        if broken_backend:
            marker_file.write_text("FAIL_BACKEND\n", encoding="utf-8")
        elif marker_file.exists():
            marker_file.unlink()

        stamp = self.work_clone_dir / "README.md"
        stamp.write_text(f"# FairWork Sandbox\n{message}\n{time.time_ns()}\n", encoding="utf-8")
        self._run_git(["add", "-A"], cwd=self.work_clone_dir)
        self._run_git(["commit", "-m", message], cwd=self.work_clone_dir)
        self._run_git(["push", "origin", "main"], cwd=self.work_clone_dir)
        return self.head_sha()

    def set_flag(self, name: str, enabled: bool) -> None:
        flag = self.control_dir / name
        if enabled:
            flag.write_text("1\n", encoding="utf-8")
        elif flag.exists():
            flag.unlink()

    def _install_shims(self) -> None:
        # npm shim
        _write_executable(
            self.shim_dir / "npm",
            f"""#!/usr/bin/env bash
set -euo pipefail
printf 'npm|%s|%s\\n' "$PWD" "$*" >> "{self.calls_log}"
case "$PWD" in
  */backend)
    if [[ "$*" == *"test"* ]] && ( [ -f "$PWD/.backend-fail" ] || [ -f "{self.control_dir}/npm_backend_fail" ] ); then
      echo "BACKEND_TEST_FAILURE_MARKER: simulated backend unit test failure"
      exit 1
    fi
    echo "backend npm $* OK"
    exit 0
    ;;
  */frontend)
    if [[ "$*" == *"test"* ]] && [ -f "{self.control_dir}/npm_frontend_fail" ]; then
      echo "FRONTEND_TEST_FAILURE_MARKER: simulated frontend test failure"
      exit 1
    fi
    echo "frontend npm $* OK"
    exit 0
    ;;
  *)
    echo "generic npm $* OK"
    exit 0
    ;;
esac
""",
        )

        # docker shim
        _write_executable(
            self.shim_dir / "docker",
            f"""#!/usr/bin/env bash
set -euo pipefail
printf 'docker|%s|%s\\n' "$PWD" "$*" >> "{self.calls_log}"
if [ "${{1:-}}" = "info" ]; then
  if [ -f "{self.control_dir}/docker_down" ]; then
    echo "Cannot connect to the Docker daemon" >&2
    exit 1
  fi
  echo "Server Version: 27.0.0-sim"
  exit 0
fi
if [ "${{1:-}}" = "compose" ] && [ "${{2:-}}" = "version" ]; then
  echo "Docker Compose version v2.29.0-sim"
  exit 0
fi
if [ "${{1:-}}" = "compose" ]; then
  if [[ "$*" == *" up "* ]] || [[ "$*" == *" up" ]]; then
    if [ -f "{self.control_dir}/docker_compose_up_fail" ]; then
      echo "simulated docker compose up failure" >&2
      exit 1
    fi
    touch "{self.control_dir}/staging_up"
    echo "docker compose up succeeded"
    exit 0
  fi
  if [[ "$*" == *" logs "* ]]; then
    echo "simulated container logs"
    exit 0
  fi
fi
exit 0
""",
        )

        # curl shim
        _write_executable(
            self.shim_dir / "curl",
            f"""#!/usr/bin/env bash
set -euo pipefail
printf 'curl|%s|%s\\n' "$PWD" "$*" >> "{self.calls_log}"
url=""
for arg in "$@"; do
  case "$arg" in
    http://*|https://*) url="$arg" ;;
  esac
done

# Ollama endpoints
if [[ "$url" == *":11434"* ]] || [[ "$url" == *"/api/tags"* ]] || [[ "$url" == *"/api/ps"* ]]; then
  if [ -f "{self.control_dir}/ollama_up" ]; then
    echo '{{"models":[{{"name":"qwen3-coder:30b"}}]}}'
    exit 0
  fi
  exit 7
fi

# Staging endpoints (backend :6566 & frontend :6565)
if [[ "$url" == *"127.0.0.1:6566"* ]] || [[ "$url" == *"127.0.0.1:6565"* ]]; then
  if [ -f "{self.control_dir}/staging_up" ]; then
    if [[ "$*" == *"-w"* ]]; then
      printf '200'
    else
      echo '{{"status":"ok"}}'
    fi
    exit 0
  fi
  if [[ "$*" == *"-w"* ]]; then
    printf '000'
  fi
  exit 7
fi

exit 0
""",
        )

        # gh shim
        _write_executable(
            self.shim_dir / "gh",
            f"""#!/usr/bin/env bash
set -euo pipefail
args_flat="$*"
args_flat="${{args_flat//$'\\n'/ }}"
args_flat="${{args_flat//$'\\r'/ }}"
printf 'gh|%s|%s\\n' "$PWD" "$args_flat" >> "{self.calls_log}"
if [ "${{1:-}}" = "auth" ] && [ "${{2:-}}" = "status" ]; then
  if [ -f "{self.control_dir}/gh_unauth" ]; then
    exit 1
  fi
  echo "Logged in to github.com as fairwork-bot"
  exit 0
fi

if [ "${{1:-}}" = "issue" ] && [ "${{2:-}}" = "create" ]; then
  count=0
  if [ -f "{self.control_dir}/bugs.count" ]; then
    count="$(cat "{self.control_dir}/bugs.count")"
  fi
  count=$((count + 1))
  echo "${{count}}" > "{self.control_dir}/bugs.count"
  printf 'ISSUE_CREATE|%s\\n' "$args_flat" >> "{self.gh_issues_log}"
  echo "https://github.com/sweetestsj/fairwork/issues/$((900 + count))"
  exit 0
fi

if [ "${{1:-}}" = "issue" ] && [ "${{2:-}}" = "list" ]; then
  if ( [[ "$args_flat" == *"--label bug"* ]] || [[ "$args_flat" == *"--label=bug"* ]] || [[ "$args_flat" == *"-l bug"* ]] ) && [[ "$args_flat" == *"length"* ]]; then
    if [ -f "{self.control_dir}/bugs.count" ]; then
      cat "{self.control_dir}/bugs.count"
    else
      echo "0"
    fi
    exit 0
  fi
  if [[ "$args_flat" == *"length"* ]]; then
    echo "0"
  else
    echo "[]"
  fi
  exit 0
fi

if [ "${{1:-}}" = "pr" ] && [ "${{2:-}}" = "list" ]; then
  if [[ "$*" == *"length"* ]]; then
    echo "0"
  else
    echo "[]"
  fi
  exit 0
fi

echo "0"
exit 0
""",
        )

        # tmux shim
        _write_executable(
            self.shim_dir / "tmux",
            f"""#!/usr/bin/env bash
set -euo pipefail
printf 'tmux|%s|%s\\n' "$PWD" "$*" >> "{self.calls_log}"
if [ "${{1:-}}" = "has-session" ]; then
  exit 1
fi
exit 0
""",
        )

        # Tripwire shims: ollama, claude, colima
        for tool in ("ollama", "claude", "colima"):
            _write_executable(
                self.shim_dir / tool,
                f"""#!/usr/bin/env bash
args_flat="$*"
args_flat="${{args_flat//$'\\n'/ }}"
args_flat="${{args_flat//$'\\r'/ }}"
printf 'TRIPWIRE|%s|%s\\n' "{tool}" "$args_flat" >> "{self.calls_log}"
printf 'TRIPWIRE|%s|%s\\n' "{tool}" "$args_flat" >> "{self.tripwire_log}"
echo "TRIPWIRE: {tool} invoked unexpectedly with args: $args_flat" >&2
exit 99
""",
            )

    def _write_config(self) -> None:
        # CRITICAL: common.sh:11 prepends /opt/homebrew/bin:/usr/local/bin:${HOME}/.local/bin
        # BEFORE sourcing FAIRWORK_AGENT_CONFIG on line 17. Prepending shim_dir here guarantees
        # 100% hermetic shim precedence on both Linux and macOS.
        self.config_file.write_text(
            f"""export PATH="{self.shim_dir}:${{PATH}}"
FAIRWORK_REPO_DIR="${{FAIRWORK_REPO_DIR:-{self.repo_dir}}}"
FAIRWORK_STATE_DIR="${{FAIRWORK_STATE_DIR:-{self.state_dir}}}"
SWARM_CYCLE_INTERVAL_SECONDS="${{SWARM_CYCLE_INTERVAL_SECONDS:-1}}"
SWARM_AGENT_STAGGER_SECONDS="${{SWARM_AGENT_STAGGER_SECONDS:-0}}"
OLLAMA_HOST="${{OLLAMA_HOST:-127.0.0.1:11434}}"
STAGING_BACKEND_URL="${{STAGING_BACKEND_URL:-http://127.0.0.1:6566}}"
STAGING_FRONTEND_URL="${{STAGING_FRONTEND_URL:-http://127.0.0.1:6565}}"
""",
            encoding="utf-8",
        )

    def base_env(self, overrides: dict[str, str] | None = None) -> dict[str, str]:
        env = {
            "HOME": str(self.home_dir),
            "PATH": f"{self.shim_dir}:/usr/bin:/bin",
            "FAIRWORK_AGENT_CONFIG": str(self.config_file),
            "FAIRWORK_REPO_DIR": str(self.repo_dir),
            "FAIRWORK_STATE_DIR": str(self.state_dir),
            "SWARM_CYCLE_INTERVAL_SECONDS": "1",
            "SWARM_AGENT_STAGGER_SECONDS": "0",
        }
        if overrides:
            env.update(overrides)
        return env

    def run_script(
        self,
        script_name: str,
        args: list[str] | None = None,
        env_overrides: dict[str, str] | None = None,
        timeout: float = 20.0,
    ) -> subprocess.CompletedProcess[str]:
        cmd = ["bash", str(SCRIPTS_DIR / script_name), *(args or [])]
        proc = subprocess.Popen(
            cmd,
            cwd=str(self.repo_dir),
            env=self.base_env(env_overrides),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        try:
            stdout, stderr = proc.communicate(timeout=timeout)
            return subprocess.CompletedProcess(cmd, proc.returncode, stdout, stderr)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            stdout, stderr = proc.communicate(timeout=3.0)
            raise subprocess.TimeoutExpired(cmd, timeout, output=stdout, stderr=stderr)

    def spawn_script(
        self,
        script_name: str,
        args: list[str] | None = None,
        env_overrides: dict[str, str] | None = None,
    ) -> subprocess.Popen[str]:
        cmd = ["bash", str(SCRIPTS_DIR / script_name), *(args or [])]
        return subprocess.Popen(
            cmd,
            cwd=str(self.repo_dir),
            env=self.base_env(env_overrides),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )

    def read_calls(self) -> list[str]:
        if not self.calls_log.exists():
            return []
        return self.calls_log.read_text(encoding="utf-8").splitlines()

    def read_tripwires(self) -> list[str]:
        if not self.tripwire_log.exists():
            return []
        return [
            line
            for line in self.tripwire_log.read_text(encoding="utf-8").splitlines()
            if line.startswith("TRIPWIRE|")
        ]

    def read_created_issues(self) -> list[str]:
        if not self.gh_issues_log.exists():
            return []
        return [
            line
            for line in self.gh_issues_log.read_text(encoding="utf-8").splitlines()
            if line.startswith("ISSUE_CREATE|")
        ]

    @staticmethod
    def is_docker_info_call(call: str) -> bool:
        parts = call.split("|", 2)
        if len(parts) < 3 or parts[0] != "docker":
            return False
        tokens = parts[2].split()
        return len(tokens) > 0 and tokens[0] == "info"

    def has_docker_info_call(self, calls: list[str] | None = None) -> bool:
        entries = self.read_calls() if calls is None else calls
        return any(self.is_docker_info_call(c) for c in entries)

    @staticmethod
    def is_compose_up_build_call(call: str) -> bool:
        parts = call.split("|", 2)
        if len(parts) < 3 or parts[0] != "docker":
            return False
        tokens = parts[2].split()
        return (
            "compose" in tokens
            and "up" in tokens
            and "--build" in tokens
            and ("-d" in tokens or "--detach" in tokens)
        )

    def count_compose_up_build_calls(self, calls: list[str] | None = None) -> int:
        entries = self.read_calls() if calls is None else calls
        return sum(1 for c in entries if self.is_compose_up_build_call(c))

    def has_compose_up_build_call(self, calls: list[str] | None = None) -> bool:
        return self.count_compose_up_build_calls(calls) > 0

    def wait_for_file_content(self, path: pathlib.Path, expected: str, timeout: float = 8.0) -> bool:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if path.exists() and path.read_text(encoding="utf-8").strip() == expected:
                return True
            time.sleep(0.1)
        return False

    def stop_process_cleanly(self, proc: subprocess.Popen[str], timeout: float = 8.0) -> tuple[int, str, str]:
        if proc.poll() is None:
            proc.send_signal(signal.SIGTERM)
        try:
            stdout, stderr = proc.communicate(timeout=timeout)
            return proc.returncode, stdout, stderr
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                proc.kill()
            stdout, stderr = proc.communicate(timeout=3.0)
            return proc.returncode, stdout, stderr

    def force_cleanup_proc(self, proc: subprocess.Popen[str]) -> None:
        if proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                proc.kill()
            try:
                proc.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                pass
        for stream in (proc.stdout, proc.stderr):
            if stream is not None and not stream.closed:
                stream.close()


class TestStagingOnlyOpsE2E(unittest.TestCase):
    def setUp(self) -> None:
        self.sb = OpsSandbox()

    def tearDown(self) -> None:
        self.sb.cleanup()

    # ========================================================================
    # TIER 1 — Feature Coverage (6 tests)
    # ========================================================================

    def test_tier1_01_bash_syntax_all_scripts(self) -> None:
        scripts = sorted(SCRIPTS_DIR.glob("*.sh"))
        self.assertGreaterEqual(len(scripts), 5, "Expected at least 5 shell scripts under ops/agents/scripts/")
        for script in scripts:
            res = subprocess.run(
                ["bash", "-n", str(script)],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            self.assertEqual(res.returncode, 0, f"bash -n failed for {script.name}: {res.stderr}")

    def test_tier1_02_swarm_loop_staging_only_flag_runs_only_tester_and_clean_sigterm(self) -> None:
        sha = self.sb.head_sha()
        proc = self.sb.spawn_script("swarm-loop.sh", ["--staging-only"])
        try:
            deployed_file = self.sb.state_dir / "staging-deployed.sha"
            ok = self.sb.wait_for_file_content(deployed_file, sha, timeout=6.0)
            rc, stdout, stderr = self.sb.stop_process_cleanly(proc, timeout=5.0)
        finally:
            self.sb.force_cleanup_proc(proc)

        self.assertTrue(
            ok,
            f"swarm-loop.sh --staging-only did not deploy {sha[:7]} in time.\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}",
        )
        self.assertEqual(rc, 0, f"Expected clean exit 0 on SIGTERM, got {rc}.\nSTDERR:\n{stderr}")
        self.assertFalse((self.sb.state_dir / "locks" / "swarm-loop.lock").exists(), "swarm-loop lock must be released")

        # Must NEVER invoke ollama, claude, approver-y, swe-y, or pm-y
        tripwires = [line for line in self.sb.read_tripwires() if "|ollama|" in line or "|claude|" in line]
        self.assertEqual(tripwires, [], f"Forbidden LLM tools called: {tripwires}")
        for forbidden_agent in ("approver-y", "swe-y", "pm-y"):
            self.assertNotIn(forbidden_agent, stdout + stderr)

    def test_tier1_03_swarm_mode_env_var_triggers_staging_only(self) -> None:
        sha = self.sb.head_sha()
        proc = self.sb.spawn_script("swarm-loop.sh", [], env_overrides={"SWARM_MODE": "staging-only"})
        try:
            deployed_file = self.sb.state_dir / "staging-deployed.sha"
            ok = self.sb.wait_for_file_content(deployed_file, sha, timeout=6.0)
            rc, stdout, stderr = self.sb.stop_process_cleanly(proc, timeout=5.0)
        finally:
            self.sb.force_cleanup_proc(proc)

        self.assertTrue(
            ok,
            f"SWARM_MODE=staging-only swarm-loop.sh did not deploy {sha[:7]}.\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}",
        )
        self.assertEqual(rc, 0, f"Expected clean exit 0 on SIGTERM, got {rc}")
        tripwires = [line for line in self.sb.read_tripwires() if "|ollama|" in line or "|claude|" in line]
        self.assertEqual(tripwires, [])

    def test_tier1_04_start_swarm_staging_only_foreground_skips_ollama_and_clean_sigterm(self) -> None:
        sha = self.sb.head_sha()
        proc = self.sb.spawn_script("start-swarm.sh", ["--staging-only", "--foreground"])
        try:
            deployed_file = self.sb.state_dir / "staging-deployed.sha"
            ok = self.sb.wait_for_file_content(deployed_file, sha, timeout=6.0)
            rc, stdout, stderr = self.sb.stop_process_cleanly(proc, timeout=5.0)
        finally:
            self.sb.force_cleanup_proc(proc)

        self.assertTrue(
            ok,
            f"start-swarm.sh --staging-only --foreground did not deploy {sha[:7]}.\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}",
        )
        self.assertEqual(rc, 0, f"Expected clean exit 0 on SIGTERM, got {rc}.\nSTDERR:\n{stderr}")
        tripwires = [line for line in self.sb.read_tripwires() if "|ollama|" in line or "|claude|" in line]
        self.assertEqual(tripwires, [], f"start-swarm.sh --staging-only called forbidden tools: {tripwires}")
        self.assertFalse((self.sb.state_dir / "locks" / "swarm-loop.lock").exists())

    def test_tier1_05_healthcheck_staging_only_skips_ollama_and_exits_zero(self) -> None:
        # Staging live, Ollama STOPPED
        self.sb.set_flag("staging_up", True)
        self.sb.set_flag("ollama_up", False)

        res = self.sb.run_script("healthcheck.sh", env_overrides={"SWARM_MODE": "staging-only"})
        self.assertEqual(
            res.returncode,
            0,
            f"healthcheck.sh in staging-only mode should exit 0 when Ollama is stopped.\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )
        self.assertRegex(res.stdout.lower(), r"staging-only")
        self.assertNotIn("[FAIL] Ollama", res.stdout)
        # Must not even probe Ollama API in staging-only mode
        ollama_curls = [c for c in self.sb.read_calls() if c.startswith("curl|") and "11434" in c]
        self.assertEqual(ollama_curls, [], f"healthcheck.sh probed Ollama in staging-only mode: {ollama_curls}")

    def test_tier1_06_run_agent_tester_y_staging_only_tests_deploys_and_records_shas(self) -> None:
        sha = self.sb.head_sha()
        res = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only"},
        )
        self.assertEqual(
            res.returncode,
            0,
            f"run-agent.sh tester-y failed in staging-only mode.\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )

        tested_sha = (self.sb.state_dir / "tested-main.sha").read_text(encoding="utf-8").strip()
        deployed_sha = (self.sb.state_dir / "staging-deployed.sha").read_text(encoding="utf-8").strip()
        self.assertEqual(tested_sha, sha)
        self.assertEqual(deployed_sha, sha)

        calls = self.sb.read_calls()
        self.assertTrue(any("npm|" in c and "/backend|" in c and "test" in c for c in calls))
        self.assertTrue(any("npm|" in c and "/frontend|" in c and "typecheck" in c for c in calls))
        self.assertTrue(
            self.sb.has_compose_up_build_call(calls),
            f"Expected docker compose up --build -d call in {calls}",
        )
        # All 4 live smoke endpoints checked
        for endpoint in ("/health", "/api/services", "/api/jobs", "127.0.0.1:6565"):
            self.assertTrue(
                any(c.startswith("curl|") and endpoint in c for c in calls),
                f"Expected smoke check for {endpoint} in calls: {calls}",
            )

    # ========================================================================
    # TIER 2 — Boundary & Corner Cases (6 tests)
    # ========================================================================

    def test_tier2_01_staging_only_succeeds_with_ollama_stopped_and_tripwires_untriggered(self) -> None:
        self.sb.set_flag("ollama_up", False)
        res = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only"},
        )
        self.assertEqual(
            res.returncode,
            0,
            f"tester-y in staging-only mode must succeed with Ollama stopped.\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )
        hc = self.sb.run_script("healthcheck.sh", env_overrides={"SWARM_MODE": "staging-only"})
        self.assertEqual(hc.returncode, 0, f"healthcheck failed with Ollama stopped:\n{hc.stdout}")

        tripwires = [line for line in self.sb.read_tripwires() if "|ollama|" in line or "|claude|" in line]
        self.assertEqual(tripwires, [], f"Tripwire triggered: {tripwires}")

    def test_tier2_02_run_repo_tests_backend_failure_not_masked_by_frontend_pass(self) -> None:
        """Regression test for Bash errexit masking bug in run_repo_tests (run-agent.sh)."""
        self.sb.set_flag("npm_backend_fail", True)
        self.sb.set_flag("npm_frontend_fail", False)

        res = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only", "TESTER_FILE_BUG_ISSUES": "0"},
        )
        self.assertNotEqual(
            res.returncode,
            0,
            f"Backend npm test failed while frontend passed — tester-y MUST return non-zero!\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )
        self.assertFalse(
            (self.sb.state_dir / "tested-main.sha").exists(),
            "tested-main.sha MUST NOT be written when backend tests fail",
        )
        docker_calls = [c for c in self.sb.read_calls() if c.startswith("docker|")]
        self.assertEqual(docker_calls, [], f"Docker MUST NOT be invoked after test failure: {docker_calls}")

        check_logs = list((self.sb.state_dir / "logs").glob("tester-y-checks-*.log"))
        self.assertTrue(check_logs, "Expected tester-y check log file to be recorded")
        log_text = check_logs[-1].read_text(encoding="utf-8")
        self.assertIn("BACKEND_TEST_FAILURE_MARKER", log_text)

    def test_tier2_03_tester_file_bug_issues_gating_and_dedup(self) -> None:
        self.sb.set_flag("npm_backend_fail", True)

        # Default in staging-only (TESTER_FILE_BUG_ISSUES=0) must suppress gh issue create
        res_suppressed = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only"},
        )
        self.assertNotEqual(res_suppressed.returncode, 0)
        self.assertEqual(
            self.sb.read_created_issues(),
            [],
            "Default staging-only mode must NOT file GitHub bug issues",
        )

        # Explicit TESTER_FILE_BUG_ISSUES=1 files 1 bug issue
        res_filed = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only", "TESTER_FILE_BUG_ISSUES": "1"},
        )
        self.assertNotEqual(res_filed.returncode, 0)
        self.assertEqual(len(self.sb.read_created_issues()), 1, "Expected 1 bug issue filed when TESTER_FILE_BUG_ISSUES=1")

        # Second run with open bug already existing must deduplicate (still only 1 issue)
        res_dedup = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only", "TESTER_FILE_BUG_ISSUES": "1"},
        )
        self.assertNotEqual(res_dedup.returncode, 0)
        self.assertEqual(len(self.sb.read_created_issues()), 1, "Duplicate bug issue must be suppressed")

    def test_tier2_04_unknown_cli_flags_rejected_with_clear_stderr(self) -> None:
        res_start = self.sb.run_script("start-swarm.sh", ["--bogus-flag-xyz"], timeout=5.0)
        self.assertNotEqual(res_start.returncode, 0)
        self.assertRegex(res_start.stderr.lower(), r"unknown|invalid|usage")

        try:
            res_loop = self.sb.run_script("swarm-loop.sh", ["--bogus-flag-xyz"], timeout=3.0)
        except subprocess.TimeoutExpired:
            self.fail("swarm-loop.sh did not reject unknown flag --bogus-flag-xyz (entered loop instead of exiting non-zero)")
        self.assertNotEqual(res_loop.returncode, 0)
        self.assertRegex(res_loop.stderr.lower(), r"unknown|invalid|usage")

    def test_tier2_05_active_swarm_loop_lock_contention_exits_nonzero_preserving_lock(self) -> None:
        lock_dir = self.sb.state_dir / "locks" / "swarm-loop.lock"
        lock_dir.mkdir(parents=True, exist_ok=True)
        # Hold the lock with the current live Python process PID
        pid_file = lock_dir / "pid"
        pid_file.write_text(f"{os.getpid()}\n", encoding="utf-8")

        res = self.sb.run_script("swarm-loop.sh", ["--staging-only"])
        self.assertNotEqual(res.returncode, 0, "Contended swarm-loop.sh must exit non-zero")
        self.assertTrue(lock_dir.exists(), "Active lock directory must NOT be removed by contended invocation")
        self.assertEqual(pid_file.read_text(encoding="utf-8").strip(), str(os.getpid()))

    def test_tier2_06_docker_info_failure_fails_tester_y_without_writing_deployed_sha(self) -> None:
        sha = self.sb.head_sha()
        self.sb.set_flag("docker_down", True)

        res = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only"},
        )
        self.assertNotEqual(
            res.returncode,
            0,
            f"tester-y must exit non-zero when Docker daemon is unavailable.\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )
        tested_file = self.sb.state_dir / "tested-main.sha"
        self.assertTrue(
            tested_file.exists(),
            f"Expected repo tests to pass and write tested-main.sha before docker info check.\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )
        self.assertEqual(tested_file.read_text(encoding="utf-8").strip(), sha)

        calls = self.sb.read_calls()
        self.assertTrue(
            self.sb.has_docker_info_call(calls),
            f"Expected docker info to be invoked before failing.\nCalls: {calls}",
        )
        self.assertFalse(
            self.sb.has_compose_up_build_call(calls),
            f"docker compose up --build must NOT run when docker info fails.\nCalls: {calls}",
        )
        self.assertFalse(
            (self.sb.state_dir / "staging-deployed.sha").exists(),
            "staging-deployed.sha must NOT be written when docker info fails",
        )

    # ========================================================================
    # TIER 3 — Cross-Feature Pairwise Combinations (2 tests)
    # ========================================================================

    def test_tier3_01_full_staging_only_coordination_start_loop_tester_healthcheck(self) -> None:
        sha = self.sb.head_sha()
        proc = self.sb.spawn_script("start-swarm.sh", ["--staging-only", "--foreground"])
        try:
            deployed_file = self.sb.state_dir / "staging-deployed.sha"
            ok = self.sb.wait_for_file_content(deployed_file, sha, timeout=6.0)
            # Run healthcheck immediately while staging-only swarm is live
            hc = self.sb.run_script("healthcheck.sh", env_overrides={"SWARM_MODE": "staging-only"})
            rc, stdout, stderr = self.sb.stop_process_cleanly(proc, timeout=5.0)
        finally:
            self.sb.force_cleanup_proc(proc)

        self.assertTrue(ok, f"Staging deploy did not complete.\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}")
        self.assertEqual(hc.returncode, 0, f"healthcheck.sh failed after deploy:\n{hc.stdout}\n{hc.stderr}")
        self.assertEqual(rc, 0, f"SIGTERM shutdown exited {rc}")
        self.assertEqual((self.sb.state_dir / "tested-main.sha").read_text(encoding="utf-8").strip(), sha)
        self.assertEqual((self.sb.state_dir / "staging-deployed.sha").read_text(encoding="utf-8").strip(), sha)
        self.assertFalse((self.sb.state_dir / "locks" / "swarm-loop.lock").exists())

        tripwires = [line for line in self.sb.read_tripwires() if "|ollama|" in line or "|claude|" in line]
        self.assertEqual(tripwires, [])
        for agent in ("approver-y", "swe-y", "pm-y"):
            self.assertNotIn(agent, stdout + stderr)

    def test_tier3_02_staging_only_with_deploy_disabled_runs_tests_without_docker_or_ollama(self) -> None:
        sha = self.sb.head_sha()
        res = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only", "ENABLE_STAGING_DEPLOY": "0"},
        )
        self.assertEqual(
            res.returncode,
            0,
            f"tester-y with ENABLE_STAGING_DEPLOY=0 failed.\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}",
        )
        self.assertEqual((self.sb.state_dir / "tested-main.sha").read_text(encoding="utf-8").strip(), sha)
        self.assertFalse((self.sb.state_dir / "staging-deployed.sha").exists())
        self.assertEqual([c for c in self.sb.read_calls() if c.startswith("docker|")], [])
        self.assertEqual([c for c in self.sb.read_tripwires() if "|ollama|" in c or "|claude|" in c], [])

    # ========================================================================
    # TIER 4 — Real-World Mac Mini Workloads (2 scenarios)
    # ========================================================================

    def test_tier4_01_mac_mini_continuous_update_fast_path_and_new_commit_redeploy(self) -> None:
        sha1 = self.sb.head_sha()
        proc = self.sb.spawn_script("swarm-loop.sh", ["--staging-only"])
        try:
            deployed_file = self.sb.state_dir / "staging-deployed.sha"
            tested_file = self.sb.state_dir / "tested-main.sha"

            # Cycle 1: initial commit tested & deployed
            ok1 = self.sb.wait_for_file_content(deployed_file, sha1, timeout=6.0)
            self.assertTrue(ok1, "Cycle 1 failed to deploy initial origin/main commit")
            self.assertEqual(tested_file.read_text(encoding="utf-8").strip(), sha1)

            compose_ups_after_c1 = self.sb.count_compose_up_build_calls()
            self.assertEqual(compose_ups_after_c1, 1)

            # Cycle 2: allow at least one cycle interval to elapse with unchanged SHA -> fast path skips compose up
            time.sleep(1.5)
            compose_ups_after_c2 = self.sb.count_compose_up_build_calls()
            self.assertEqual(
                compose_ups_after_c2,
                1,
                "Fast path should skip redundant docker compose up when SHA is unchanged and staging is healthy",
            )

            # Cycle 3: push a new commit to bare origin/main -> loop detects SHA change, tests & rebuilds staging
            sha2 = self.sb.push_new_commit("feat: denton county pricing update", broken_backend=False)
            self.assertNotEqual(sha1, sha2)

            ok2 = self.sb.wait_for_file_content(deployed_file, sha2, timeout=8.0)
            rc, stdout, stderr = self.sb.stop_process_cleanly(proc, timeout=5.0)
        finally:
            self.sb.force_cleanup_proc(proc)

        self.assertTrue(ok2, f"Cycle 3 failed to deploy new commit {sha2[:7]}.\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}")
        self.assertEqual(tested_file.read_text(encoding="utf-8").strip(), sha2)
        self.assertEqual(rc, 0, f"Expected clean SIGTERM exit 0, got {rc}")

        compose_ups_final = self.sb.count_compose_up_build_calls()
        self.assertEqual(compose_ups_final, 2, "Expected exactly 2 docker compose builds (initial + new commit)")

    def test_tier4_02_broken_main_blocked_then_recovered_in_staging_only(self) -> None:
        # Step 1: initial healthy commit deployed
        sha_good1 = self.sb.head_sha()
        r1 = self.sb.run_script("run-agent.sh", ["tester-y"], env_overrides={"SWARM_MODE": "staging-only"})
        self.assertEqual(r1.returncode, 0, f"Initial healthy deploy failed:\n{r1.stdout}\n{r1.stderr}")
        self.assertEqual((self.sb.state_dir / "tested-main.sha").read_text(encoding="utf-8").strip(), sha_good1)
        self.assertEqual((self.sb.state_dir / "staging-deployed.sha").read_text(encoding="utf-8").strip(), sha_good1)

        # Step 2: broken commit pushed to origin/main -> blocked by run_repo_tests
        sha_broken = self.sb.push_new_commit("feat: broken backend regression", broken_backend=True)
        calls_before_broken = len(self.sb.read_calls())
        r2 = self.sb.run_script(
            "run-agent.sh",
            ["tester-y"],
            env_overrides={"SWARM_MODE": "staging-only", "TESTER_FILE_BUG_ISSUES": "0"},
        )
        self.assertNotEqual(r2.returncode, 0, "Broken backend commit must fail tester-y")
        self.assertEqual(
            (self.sb.state_dir / "tested-main.sha").read_text(encoding="utf-8").strip(),
            sha_good1,
            "tested-main.sha must remain at last known good SHA",
        )
        self.assertEqual(
            (self.sb.state_dir / "staging-deployed.sha").read_text(encoding="utf-8").strip(),
            sha_good1,
            "staging-deployed.sha must remain at last known good SHA",
        )
        self.assertEqual(self.sb.read_created_issues(), [], "No bug issue should be filed when TESTER_FILE_BUG_ISSUES=0")
        broken_docker_calls = [c for c in self.sb.read_calls()[calls_before_broken:] if c.startswith("docker|")]
        self.assertEqual(broken_docker_calls, [], "Must NOT deploy broken commit to staging")

        # Step 3: fix commit pushed to origin/main -> next cycle passes tests and deploys staging
        sha_fixed = self.sb.push_new_commit("fix: restore backend test pass", broken_backend=False)
        self.assertNotEqual(sha_fixed, sha_broken)
        r3 = self.sb.run_script("run-agent.sh", ["tester-y"], env_overrides={"SWARM_MODE": "staging-only"})
        self.assertEqual(r3.returncode, 0, f"Fix commit recovery failed:\n{r3.stdout}\n{r3.stderr}")
        self.assertEqual((self.sb.state_dir / "tested-main.sha").read_text(encoding="utf-8").strip(), sha_fixed)
        self.assertEqual((self.sb.state_dir / "staging-deployed.sha").read_text(encoding="utf-8").strip(), sha_fixed)


if __name__ == "__main__":
    unittest.main()
