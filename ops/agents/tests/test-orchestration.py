#!/usr/bin/env python3
"""Unit tests for deterministic Mac Mini swarm orchestration helpers."""

import importlib.util
import pathlib
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[3]
SCRIPTS_DIR = REPO_ROOT / "ops" / "agents" / "scripts"


def load_module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS_DIR / filename)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


next_slice = load_module("next_slice", "next-slice.py")
verify_diff = load_module("verify_diff", "verify-diff.py")


class TestNextSlice(unittest.TestCase):
    def setUp(self):
        roadmap_text = (REPO_ROOT / "ROADMAP.md").read_text(encoding="utf-8")
        self.slices = next_slice.parse_roadmap(roadmap_text)

    def test_parses_all_roadmap_slices(self):
        self.assertEqual(len(self.slices), 22)
        self.assertEqual(self.slices[0]["slice_id"], "M1.1")
        self.assertEqual(self.slices[-1]["slice_id"], "M5.4")

    def test_picks_m1_1_when_queue_empty(self):
        picked = next_slice.select_next_slice(self.slices, [], [], [])
        self.assertIsNotNone(picked)
        self.assertEqual(picked["slice_id"], "M1.1")
        self.assertTrue(picked["issue_title"].startswith("M1.1:"))

    def test_ignores_slice_ids_mentioned_only_in_pr_body(self):
        merged_prs = [
            {
                "number": 158,
                "title": "fix(ops): deterministic orchestration",
                "body": "Verification: next-slice.py cleanly selects M1.1: Authenticated Job Posting.",
            }
        ]
        picked = next_slice.select_next_slice(self.slices, [], [], merged_prs)
        self.assertIsNotNone(picked)
        self.assertEqual(picked["slice_id"], "M1.1")

    def test_picks_non_overlapping_m1_3_while_m1_1_open(self):
        open_issues = [
            {"number": 200, "title": "M1.1: Authenticated Job Posting", "state": "OPEN", "labels": [{"name": "status:ready"}]}
        ]
        picked = next_slice.select_next_slice(self.slices, open_issues, [], [])
        self.assertIsNotNone(picked)
        self.assertEqual(picked["slice_id"], "M1.3")

    def test_unlocks_m1_2_after_m1_1_merged(self):
        merged_prs = [
            {"number": 201, "title": "feat: M1.1: Authenticated Job Posting", "body": "Closes #200"}
        ]
        picked = next_slice.select_next_slice(self.slices, [], [], merged_prs)
        self.assertIsNotNone(picked)
        self.assertEqual(picked["slice_id"], "M1.2")

    def test_skips_slice_whose_files_overlap_open_pr(self):
        open_issues = [
            {"number": 200, "title": "M1.1: Authenticated Job Posting", "state": "OPEN", "labels": [{"name": "in-progress"}]}
        ]
        open_prs = [
            {"number": 205, "title": "unrelated", "body": "", "files": [{"path": "backend/models/Pro.js"}]}
        ]
        # M1.3 touches backend/models/Pro.js -> must be skipped in favor of M2.1
        picked = next_slice.select_next_slice(self.slices, open_issues, open_prs, [])
        self.assertIsNotNone(picked)
        self.assertEqual(picked["slice_id"], "M2.1")


class TestVerifyDiff(unittest.TestCase):
    def test_accepts_clean_backend_slice(self):
        files = [
            "backend/routes/jobs.js",
            "backend/controllers/jobController.js",
            "backend/tests/job-create.test.js",
        ]
        diff = "+++ b/backend/routes/jobs.js\n+router.post('/', authenticateToken, createJob);\n"
        res = verify_diff.validate_changes(files, diff)
        self.assertTrue(res["ok"], res["errors"])
        self.assertTrue(res["touches_backend"])
        self.assertFalse(res["touches_frontend"])

    def test_rejects_hallucinated_paths_from_overnight_incident(self):
        files = [
            "backend/src/api/profile/route.ts",
            "issue_profile_update.md",
            "package-lock.json",
        ]
        res = verify_diff.validate_changes(files, "+++ b/issue_profile_update.md\n+# hi\n")
        self.assertFalse(res["ok"])
        joined = " ".join(res["errors"])
        self.assertIn("backend/src/api/profile/route.ts", joined)
        self.assertIn("issue_profile_update.md", joined)
        self.assertIn("package-lock.json", joined)

    def test_rejects_drop_table_and_hardcoded_user_path(self):
        files = ["backend/db/init.js"]
        diff = (
            "+++ b/backend/db/init.js\n"
            "+await query('DROP TABLE IF EXISTS jobs;');\n"
            "+const p = '/Users/example/secret';\n"
        )
        res = verify_diff.validate_changes(files, diff)
        self.assertFalse(res["ok"])
        joined = " ".join(res["errors"])
        self.assertIn("DROP TABLE", joined)
        self.assertIn("hardcoded local user path", joined)

    def test_loc_cap_allows_420_lines_and_rejects_over_450(self):
        files = ["frontend/src/components/Profile.tsx", "frontend/src/test/Profile.test.tsx"]
        ok_diff = "+++ b/frontend/src/components/Profile.tsx\n" + "\n".join(
            f"+const line{i} = {i};" for i in range(420)
        )
        res_ok = verify_diff.validate_changes(files, ok_diff)
        self.assertTrue(res_ok["ok"], res_ok["errors"])

        too_big = "+++ b/frontend/src/components/Profile.tsx\n" + "\n".join(
            f"+const line{i} = {i};" for i in range(460)
        )
        res_big = verify_diff.validate_changes(files, too_big)
        self.assertFalse(res_big["ok"])
        self.assertIn("Diff exceeds LOC cap", " ".join(res_big["errors"]))


def _make_executable(path: pathlib.Path, content: str) -> pathlib.Path:
    path.write_text(content, encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return path


def _build_controlled_bin_dir(
    root: pathlib.Path,
    extra_tools=(),
    exclude_tools=("ollama", "claude"),
) -> pathlib.Path:
    """Create a minimal PATH directory with symlinks to standard utilities only."""
    bin_dir = root / "bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    needed = [
        "bash",
        "sh",
        "env",
        "dirname",
        "basename",
        "mkdir",
        "rm",
        "cat",
        "date",
        "sleep",
        "kill",
        "nohup",
        "git",
        "jq",
        "python3",
        "tr",
        "wc",
        "find",
        "ls",
        "head",
        "tail",
        "grep",
        "seq",
        "sed",
        "mktemp",
    ]
    for tool in list(needed) + list(extra_tools):
        if tool in exclude_tools:
            continue
        target = shutil.which(tool)
        if target:
            link = bin_dir / tool
            if not link.exists():
                link.symlink_to(target)
    return bin_dir


def _base_env(temp_dir: pathlib.Path, bin_dir: pathlib.Path, **overrides) -> dict:
    env = {
        "HOME": str(temp_dir / "home"),
        "PATH": str(bin_dir),
        "FAIRWORK_AGENT_CONFIG": str(temp_dir / "nonexistent-config.env"),
        "FAIRWORK_STATE_DIR": str(temp_dir / "state"),
        "FAIRWORK_GH_REPO": "sweetestsj/fairwork",
        "SWARM_AGENT_STAGGER_SECONDS": "0",
        "SWARM_CYCLE_INTERVAL_SECONDS": "0",
        "ENABLE_STAGING_DEPLOY": "0",
    }
    pathlib.Path(env["HOME"]).mkdir(parents=True, exist_ok=True)
    env.update(overrides)
    return env


def _extract_run_repo_tests_fn() -> str:
    text = (SCRIPTS_DIR / "run-agent.sh").read_text(encoding="utf-8")
    match = re.search(r"^run_repo_tests\(\)\s*\{.*?^\}", text, flags=re.MULTILINE | re.DOTALL)
    assert match is not None, "Could not locate run_repo_tests() in run-agent.sh"
    return match.group(0)


def _init_temp_git_repo(root: pathlib.Path) -> pathlib.Path:
    """Create a bare origin repo and a local clone with backend/ and frontend/ dirs."""
    bare = root / "origin.git"
    repo = root / "repo"
    subprocess.run(["git", "init", "--bare", "-b", "main", str(bare)], check=True, capture_output=True)
    subprocess.run(["git", "init", "-b", "main", str(repo)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.email", "test@example.com"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.name", "Test User"], check=True, capture_output=True)
    (repo / "backend").mkdir()
    (repo / "frontend").mkdir()
    (repo / "backend" / "package.json").write_text('{"name":"be"}\n', encoding="utf-8")
    (repo / "frontend" / "package.json").write_text('{"name":"fe"}\n', encoding="utf-8")
    subprocess.run(["git", "-C", str(repo), "add", "backend/package.json", "frontend/package.json"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-m", "initial"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "remote", "add", "origin", str(bare)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "push", "-u", "origin", "main"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "fetch", "origin"], check=True, capture_output=True)
    return repo


class TestShellSyntax(unittest.TestCase):
    def test_all_scripts_pass_bash_n(self):
        scripts = sorted(SCRIPTS_DIR.glob("*.sh"))
        self.assertGreaterEqual(len(scripts), 5)
        for script in scripts:
            proc = subprocess.run(["bash", "-n", str(script)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, f"bash -n failed for {script.name}: {proc.stderr}")


class TestSwarmModeValidationAndDefaults(unittest.TestCase):
    def test_common_mode_defaults_and_overrides(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            bin_dir = _build_controlled_bin_dir(root)
            cfg = root / "config.env"
            cfg.write_text('SWARM_MODE="full"\n', encoding="utf-8")

            def eval_common(bash_snippet: str, extra_env=None):
                env = _base_env(root, bin_dir, FAIRWORK_AGENT_CONFIG=str(cfg))
                if extra_env:
                    env.update(extra_env)
                cmd = f'source "{SCRIPTS_DIR / "common.sh"}"; {bash_snippet}'
                return subprocess.run(["bash", "-c", cmd], env=env, capture_output=True, text=True)

            # Default full mode -> TESTER_FILE_BUG_ISSUES=1
            p = eval_common('resolve_swarm_mode_defaults; printf "%s|%s" "$SWARM_MODE" "$TESTER_FILE_BUG_ISSUES"')
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(p.stdout, "full|1")

            # CLI flag override after sourcing common.sh -> TESTER_FILE_BUG_ISSUES defaults to 0
            p = eval_common(
                'SWARM_MODE="staging-only"; resolve_swarm_mode_defaults; printf "%s|%s" "$SWARM_MODE" "$TESTER_FILE_BUG_ISSUES"'
            )
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(p.stdout, "staging-only|0")

            # Explicit TESTER_FILE_BUG_ISSUES=1 survives CLI --staging-only switch
            p = eval_common(
                'SWARM_MODE="staging-only"; resolve_swarm_mode_defaults; printf "%s|%s" "$SWARM_MODE" "$TESTER_FILE_BUG_ISSUES"',
                {"TESTER_FILE_BUG_ISSUES": "1"},
            )
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(p.stdout, "staging-only|1")

            # Explicit TESTER_FILE_BUG_ISSUES=0 respected in full mode
            p = eval_common(
                'resolve_swarm_mode_defaults; printf "%s|%s" "$SWARM_MODE" "$TESTER_FILE_BUG_ISSUES"',
                {"TESTER_FILE_BUG_ISSUES": "0"},
            )
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(p.stdout, "full|0")

            # Caller env SWARM_MODE=staging-only wins over config.env SWARM_MODE="full"
            p = eval_common(
                'resolve_swarm_mode_defaults; printf "%s|%s" "$SWARM_MODE" "$TESTER_FILE_BUG_ISSUES"',
                {"SWARM_MODE": "staging-only"},
            )
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(p.stdout, "staging-only|0")

            # Invalid TESTER_FILE_BUG_ISSUES rejected
            p = eval_common("resolve_swarm_mode_defaults", {"TESTER_FILE_BUG_ISSUES": "yes"})
            self.assertNotEqual(p.returncode, 0)
            self.assertIn("Invalid TESTER_FILE_BUG_ISSUES", p.stderr)

    def test_invalid_swarm_mode_and_unknown_flags_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            bin_dir = _build_controlled_bin_dir(root)
            env = _base_env(root, bin_dir)

            # Invalid SWARM_MODE env var across all 4 scripts
            bad_env = dict(env, SWARM_MODE="bogus-mode")
            for cmd in (
                [str(SCRIPTS_DIR / "swarm-loop.sh")],
                [str(SCRIPTS_DIR / "start-swarm.sh")],
                [str(SCRIPTS_DIR / "run-agent.sh"), "tester-y"],
                [str(SCRIPTS_DIR / "healthcheck.sh")],
            ):
                proc = subprocess.run(cmd, env=bad_env, capture_output=True, text=True)
                self.assertNotEqual(proc.returncode, 0, f"Expected failure for {cmd}")
                self.assertIn("Invalid SWARM_MODE", proc.stderr)

            # Unknown flags and invalid/missing --mode across CLI scripts
            for script_name in ("swarm-loop.sh", "start-swarm.sh", "healthcheck.sh"):
                script = str(SCRIPTS_DIR / script_name)
                for bad_args in (
                    ["--unknown-flag"],
                    ["--mode"],
                    ["--mode="],
                    ["--mode", "invalid"],
                    ["--mode=invalid"],
                ):
                    proc = subprocess.run([script] + bad_args, env=env, capture_output=True, text=True)
                    self.assertNotEqual(
                        proc.returncode,
                        0,
                        f"Expected non-zero exit for {script_name} {bad_args}",
                    )
                    self.assertTrue(proc.stderr.strip(), f"Expected stderr message for {script_name} {bad_args}")

    def test_help_succeeds_even_with_invalid_config_swarm_mode_and_unset_bug_flag_safe(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            bin_dir = _build_controlled_bin_dir(root)
            cfg = root / "config.env"
            cfg.write_text('SWARM_MODE="broken-config-mode"\n', encoding="utf-8")
            env = _base_env(root, bin_dir, FAIRWORK_AGENT_CONFIG=str(cfg))

            for script_name in ("swarm-loop.sh", "start-swarm.sh", "healthcheck.sh"):
                proc = subprocess.run(
                    [str(SCRIPTS_DIR / script_name), "--help"],
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                self.assertEqual(proc.returncode, 0, f"{script_name} --help failed: {proc.stderr}")
                self.assertIn("Usage:", proc.stdout)

            # Unsetting TESTER_FILE_BUG_ISSUES after sourcing common.sh must fail cleanly under set -u
            cmd = (
                f'set -euo pipefail; source "{SCRIPTS_DIR / "common.sh"}"; '
                'SWARM_MODE="full"; _TESTER_FILE_BUG_ISSUES_EXPLICIT=1; unset TESTER_FILE_BUG_ISSUES; '
                "resolve_swarm_mode_defaults"
            )
            p = subprocess.run(["bash", "-c", cmd], env=_base_env(root, bin_dir), capture_output=True, text=True)
            self.assertNotEqual(p.returncode, 0)
            self.assertIn("Invalid TESTER_FILE_BUG_ISSUES", p.stderr)
            self.assertNotIn("unbound variable", p.stderr)


class TestSwarmLoopStagingOnly(unittest.TestCase):
    def _setup_loop_sandbox(self, root: pathlib.Path, curl_should_succeed: bool):
        scripts = root / "scripts"
        scripts.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SCRIPTS_DIR / "common.sh", scripts / "common.sh")
        shutil.copy2(SCRIPTS_DIR / "swarm-loop.sh", scripts / "swarm-loop.sh")

        bin_dir = _build_controlled_bin_dir(root)
        curl_log = root / "curl.log"
        agent_log = root / "agents.log"

        _make_executable(
            bin_dir / "curl",
            f"""#!/usr/bin/env bash
echo "$*" >> "{curl_log}"
exit {0 if curl_should_succeed else 1}
""",
        )

        # Stub run-agent.sh records agent + exported mode/bug vars and signals SIGTERM on tester-y
        _make_executable(
            scripts / "run-agent.sh",
            f"""#!/usr/bin/env bash
echo "$1|${{SWARM_MODE:-}}|${{TESTER_FILE_BUG_ISSUES:-}}" >> "{agent_log}"
if [ "$1" = "tester-y" ]; then
  kill -TERM "$PPID"
fi
exit 0
""",
        )
        return scripts / "swarm-loop.sh", bin_dir, agent_log, curl_log

    def test_staging_only_runs_only_tester_and_skips_ollama(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            loop_script, bin_dir, agent_log, curl_log = self._setup_loop_sandbox(root, curl_should_succeed=False)
            env = _base_env(root, bin_dir)

            proc = subprocess.run([str(loop_script), "--staging-only"], env=env, capture_output=True, text=True, timeout=15)
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("mode=staging-only", proc.stdout)
            lines = agent_log.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(lines, ["tester-y|staging-only|0"])
            self.assertFalse(curl_log.exists(), "Ollama check (curl) must not be called in staging-only mode")

    def test_staging_only_mode_flag_with_explicit_bug_filing_override(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            loop_script, bin_dir, agent_log, curl_log = self._setup_loop_sandbox(root, curl_should_succeed=False)
            env = _base_env(root, bin_dir, TESTER_FILE_BUG_ISSUES="1")

            proc = subprocess.run(
                [str(loop_script), "--mode=staging-only"], env=env, capture_output=True, text=True, timeout=15
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("mode=staging-only", proc.stdout)
            lines = agent_log.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(lines, ["tester-y|staging-only|1"])
            self.assertFalse(curl_log.exists())

            # Space-separated `--mode staging-only` also works
            agent_log.unlink()
            proc_space = subprocess.run(
                [str(loop_script), "--mode", "staging-only"], env=env, capture_output=True, text=True, timeout=15
            )
            self.assertEqual(proc_space.returncode, 0, proc_space.stdout + proc_space.stderr)
            self.assertEqual(agent_log.read_text(encoding="utf-8").strip().splitlines(), ["tester-y|staging-only|1"])
            self.assertFalse(curl_log.exists())

    def test_full_mode_runs_all_four_agents_and_checks_ollama(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            loop_script, bin_dir, agent_log, curl_log = self._setup_loop_sandbox(root, curl_should_succeed=True)
            env = _base_env(root, bin_dir)

            proc = subprocess.run([str(loop_script)], env=env, capture_output=True, text=True, timeout=15)
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("mode=full", proc.stdout)
            lines = agent_log.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(
                lines,
                [
                    "approver-y|full|1",
                    "swe-y|full|1",
                    "pm-y|full|1",
                    "tester-y|full|1",
                ],
            )
            self.assertTrue(curl_log.exists(), "Ollama readiness check must run in full mode")
            self.assertIn("/api/tags", curl_log.read_text(encoding="utf-8"))

    def test_mode_invalid_or_flag_value_before_staging_only_aborts_immediately(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            loop_script, bin_dir, agent_log, curl_log = self._setup_loop_sandbox(root, curl_should_succeed=False)
            env = _base_env(root, bin_dir)

            for bad_args in (
                ["--mode", "--staging-only"],
                ["--mode", "invalid", "--staging-only"],
                ["--mode=invalid", "--staging-only"],
                ["--mode=", "--staging-only"],
            ):
                with self.subTest(args=bad_args):
                    proc = subprocess.run(
                        [str(loop_script)] + bad_args,
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=15,
                    )
                    self.assertNotEqual(proc.returncode, 0, f"Expected failure for swarm-loop.sh {bad_args}")
                    self.assertTrue(proc.stderr.strip(), f"Expected stderr for swarm-loop.sh {bad_args}")
                    self.assertFalse(agent_log.exists(), f"Agents must not run for invalid args {bad_args}")
                    self.assertFalse(curl_log.exists(), f"Ollama must not be checked for invalid args {bad_args}")

    def test_valid_mode_flag_ordering_last_valid_flag_wins(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            loop_script, bin_dir, agent_log, curl_log = self._setup_loop_sandbox(root, curl_should_succeed=True)
            env = _base_env(root, bin_dir)

            # --staging-only followed by --mode full -> full mode wins
            proc_full = subprocess.run(
                [str(loop_script), "--staging-only", "--mode", "full"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc_full.returncode, 0, proc_full.stdout + proc_full.stderr)
            self.assertIn("mode=full", proc_full.stdout)
            self.assertEqual(
                agent_log.read_text(encoding="utf-8").strip().splitlines(),
                ["approver-y|full|1", "swe-y|full|1", "pm-y|full|1", "tester-y|full|1"],
            )
            self.assertTrue(curl_log.exists())

            # --mode full followed by --staging-only -> staging-only mode wins
            agent_log.unlink()
            curl_log.unlink()
            proc_staging = subprocess.run(
                [str(loop_script), "--mode", "full", "--staging-only"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc_staging.returncode, 0, proc_staging.stdout + proc_staging.stderr)
            self.assertIn("mode=staging-only", proc_staging.stdout)
            self.assertEqual(
                agent_log.read_text(encoding="utf-8").strip().splitlines(),
                ["tester-y|staging-only|0"],
            )
            self.assertFalse(curl_log.exists())


class TestStartSwarmStagingOnly(unittest.TestCase):
    def _setup_start_sandbox(self, root: pathlib.Path, with_fake_tmux: bool):
        scripts = root / "scripts"
        scripts.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SCRIPTS_DIR / "common.sh", scripts / "common.sh")
        shutil.copy2(SCRIPTS_DIR / "start-swarm.sh", scripts / "start-swarm.sh")

        bin_dir = _build_controlled_bin_dir(root, exclude_tools=("ollama", "claude", "tmux"))
        ollama_log = root / "start-ollama.log"
        loop_log = root / "swarm-loop.log"
        tmux_log = root / "tmux.log"

        _make_executable(
            bin_dir / "gh",
            """#!/usr/bin/env bash
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then
  exit 0
fi
exit 0
""",
        )
        _make_executable(
            bin_dir / "curl",
            """#!/usr/bin/env bash
exit 1
""",
        )
        _make_executable(
            scripts / "start-ollama.sh",
            f"""#!/usr/bin/env bash
echo "called:$*" >> "{ollama_log}"
exit 0
""",
        )
        _make_executable(
            scripts / "swarm-loop.sh",
            f"""#!/usr/bin/env bash
echo "args=$*|mode=${{SWARM_MODE:-}}|bugs=${{TESTER_FILE_BUG_ISSUES:-}}" >> "{loop_log}"
exit 0
""",
        )
        if with_fake_tmux:
            _make_executable(
                bin_dir / "tmux",
                f"""#!/usr/bin/env bash
if [ "$1" = "has-session" ]; then
  exit 1
fi
printf '%s\\n' "$*" >> "{tmux_log}"
exit 0
""",
            )
        return scripts / "start-swarm.sh", bin_dir, ollama_log, loop_log, tmux_log

    def test_foreground_staging_only_without_ollama_or_claude(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            start_script, bin_dir, ollama_log, loop_log, _ = self._setup_start_sandbox(root, with_fake_tmux=False)
            env = _base_env(root, bin_dir)

            proc = subprocess.run(
                [str(start_script), "--staging-only", "--foreground"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertFalse(ollama_log.exists(), "start-ollama.sh must NOT be called in staging-only mode")
            self.assertEqual(loop_log.read_text(encoding="utf-8").strip(), "args=--staging-only|mode=staging-only|bugs=0")

    def test_tmux_staging_only_forwards_flag_and_env(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            start_script, bin_dir, ollama_log, _, tmux_log = self._setup_start_sandbox(root, with_fake_tmux=True)
            env = _base_env(root, bin_dir)

            proc = subprocess.run(
                [str(start_script), "--staging-only"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertFalse(ollama_log.exists())
            tmux_cmd = tmux_log.read_text(encoding="utf-8")
            self.assertIn("new-session", tmux_cmd)
            self.assertIn("SWARM_MODE=staging-only", tmux_cmd)
            self.assertIn("TESTER_FILE_BUG_ISSUES=0", tmux_cmd)
            self.assertIn("--staging-only", tmux_cmd)

    def test_nohup_staging_only_via_env_forwards_flag(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            start_script, bin_dir, ollama_log, loop_log, _ = self._setup_start_sandbox(root, with_fake_tmux=False)
            env = _base_env(root, bin_dir, SWARM_MODE="staging-only")

            proc = subprocess.run([str(start_script)], env=env, capture_output=True, text=True, timeout=15)
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertFalse(ollama_log.exists())

            deadline = time.time() + 5.0
            while not loop_log.exists() and time.time() < deadline:
                time.sleep(0.05)
            self.assertTrue(loop_log.exists(), "Background nohup swarm-loop.sh did not run")
            self.assertEqual(loop_log.read_text(encoding="utf-8").strip(), "args=--staging-only|mode=staging-only|bugs=0")

    def test_full_mode_requires_ollama_and_claude(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            start_script, bin_dir, ollama_log, _, _ = self._setup_start_sandbox(root, with_fake_tmux=False)
            env = _base_env(root, bin_dir)

            proc = subprocess.run([str(start_script), "--foreground"], env=env, capture_output=True, text=True, timeout=15)
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("Required command not found in PATH: ollama", proc.stdout + proc.stderr)
            self.assertFalse(ollama_log.exists())

    def test_mode_flag_swallowing_and_invalid_mode_do_not_launch_swarm(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            start_script, bin_dir, ollama_log, loop_log, tmux_log = self._setup_start_sandbox(
                root, with_fake_tmux=True
            )
            env = _base_env(root, bin_dir)

            for bad_args in (
                ["--mode", "--foreground", "--staging-only"],
                ["--mode", "invalid", "--staging-only"],
                ["--mode=invalid", "--staging-only"],
                ["--mode=", "--staging-only"],
            ):
                with self.subTest(args=bad_args):
                    proc = subprocess.run(
                        [str(start_script)] + bad_args,
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=15,
                    )
                    self.assertNotEqual(proc.returncode, 0, f"Expected failure for start-swarm.sh {bad_args}")
                    self.assertTrue(proc.stderr.strip(), f"Expected stderr for start-swarm.sh {bad_args}")
                    self.assertFalse(tmux_log.exists(), f"Must not launch background tmux for {bad_args}")
                    self.assertFalse(loop_log.exists(), f"Must not launch swarm-loop.sh for {bad_args}")
                    self.assertFalse(ollama_log.exists(), f"Must not start Ollama for {bad_args}")


class TestRunRepoTestsAndTesterY(unittest.TestCase):
    def test_run_repo_tests_exit_code_matrix(self):
        fn_def = _extract_run_repo_tests_fn()
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            wt = root / "wt"
            (wt / "backend").mkdir(parents=True)
            (wt / "frontend").mkdir(parents=True)
            bin_dir = _build_controlled_bin_dir(root)

            _make_executable(
                bin_dir / "npm",
                """#!/usr/bin/env bash
dir_name="$(basename "$PWD")"
cmd="$*"
echo "fake-npm[${dir_name}]: ${cmd}"
if [ "${dir_name}" = "backend" ]; then
  if [ "$1" = "ci" ]; then exit "${FAKE_BE_CI_RC:-0}"; fi
  if [ "$1" = "test" ]; then exit "${FAKE_BE_TEST_RC:-0}"; fi
fi
if [ "${dir_name}" = "frontend" ]; then
  if [ "$1" = "ci" ]; then exit "${FAKE_FE_CI_RC:-0}"; fi
  if [ "$1" = "run" ] && [ "$2" = "typecheck" ]; then exit "${FAKE_FE_TC_RC:-0}"; fi
  if [ "$1" = "test" ]; then exit "${FAKE_FE_TEST_RC:-0}"; fi
  if [ "$1" = "run" ] && [ "$2" = "build" ]; then exit "${FAKE_FE_BUILD_RC:-0}"; fi
fi
exit 0
""",
            )

            cases = [
                # (name, touches_be, touches_fe, npm_env, expected_rc)
                ("backend_fails_frontend_untouched", "true", "false", {"FAKE_BE_TEST_RC": "1"}, 1),
                ("backend_fails_frontend_passes", "true", "true", {"FAKE_BE_TEST_RC": "1"}, 1),
                ("backend_ci_fails_frontend_untouched", "true", "false", {"FAKE_BE_CI_RC": "2"}, 2),
                ("backend_passes_frontend_fails", "true", "true", {"FAKE_FE_BUILD_RC": "3"}, 3),
                ("both_pass", "true", "true", {}, 0),
            ]

            for name, touches_be, touches_fe, npm_env, expected_rc in cases:
                with self.subTest(case=name):
                    out_log = root / f"{name}.log"
                    env = _base_env(root, bin_dir, **npm_env)
                    # Invoke inside `if ! run_repo_tests ...` (where errexit is disabled, matching run-agent.sh)
                    script = f"""set -euo pipefail
{fn_def}
rc=0
if run_repo_tests "{wt}" "{touches_be}" "{touches_fe}" "{out_log}"; then
  rc=0
else
  rc=$?
fi
exit "${{rc}}"
"""
                    proc = subprocess.run(["bash", "-c", script], env=env, capture_output=True, text=True, timeout=15)
                    self.assertEqual(
                        proc.returncode,
                        expected_rc,
                        f"{name}: expected rc={expected_rc}, got {proc.returncode}; log:\n{out_log.read_text(encoding='utf-8') if out_log.exists() else ''}",
                    )
                    log_text = out_log.read_text(encoding="utf-8")
                    if touches_be == "true":
                        self.assertIn("--- Backend: npm ci && npm test ---", log_text)
                    if touches_fe == "true":
                        self.assertIn("--- Frontend: npm ci && typecheck && test && build ---", log_text)

    def _setup_run_agent_sandbox(self, root: pathlib.Path, backend_test_rc: int):
        repo = _init_temp_git_repo(root)
        bin_dir = _build_controlled_bin_dir(root)
        gh_log = root / "gh.log"
        curl_log = root / "curl.log"

        _make_executable(
            bin_dir / "curl",
            f"""#!/usr/bin/env bash
echo "$*" >> "{curl_log}"
exit 1
""",
        )
        _make_executable(
            bin_dir / "gh",
            f"""#!/usr/bin/env bash
echo "$*" >> "{gh_log}"
if [ "$1" = "issue" ] && [ "$2" = "list" ]; then
  echo "0"
  exit 0
fi
if [ "$1" = "issue" ] && [ "$2" = "create" ]; then
  echo "https://github.com/sweetestsj/fairwork/issues/999"
  exit 0
fi
exit 0
""",
        )
        _make_executable(
            bin_dir / "npm",
            f"""#!/usr/bin/env bash
dir_name="$(basename "$PWD")"
echo "npm[${{dir_name}}]: $*"
if [ "${{dir_name}}" = "backend" ] && [ "$1" = "test" ]; then
  exit {backend_test_rc}
fi
exit 0
""",
        )
        return repo, bin_dir, gh_log, curl_log

    def test_run_agent_tester_y_passes_without_ollama(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            repo, bin_dir, gh_log, curl_log = self._setup_run_agent_sandbox(root, backend_test_rc=0)
            env = _base_env(root, bin_dir, FAIRWORK_REPO_DIR=str(repo), ENABLE_STAGING_DEPLOY="0")

            proc = subprocess.run(
                [str(SCRIPTS_DIR / "run-agent.sh"), "tester-y"],
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("origin/main unit/build checks PASSED", proc.stdout)
            self.assertFalse(curl_log.exists(), "tester-y must not call Ollama readiness check")
            self.assertFalse(gh_log.exists(), "No gh issue should be filed when checks pass")
            self.assertTrue((root / "state" / "tested-main.sha").exists())

    def test_run_agent_non_tester_requires_ollama(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            repo, bin_dir, _, curl_log = self._setup_run_agent_sandbox(root, backend_test_rc=0)
            env = _base_env(root, bin_dir, FAIRWORK_REPO_DIR=str(repo))

            proc = subprocess.run(
                [str(SCRIPTS_DIR / "run-agent.sh"), "swe-y"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("Ollama is not reachable", proc.stdout + proc.stderr)
            self.assertTrue(curl_log.exists())

    def test_tester_y_bug_filing_matrix_on_backend_failure(self):
        # Also verifies end-to-end that backend failure is NOT masked when frontend passes!
        matrix = [
            ("staging_only_default_suppresses", {"SWARM_MODE": "staging-only"}, False),
            ("full_mode_explicit_0_suppresses", {"SWARM_MODE": "full", "TESTER_FILE_BUG_ISSUES": "0"}, False),
            ("full_mode_default_files_bug", {"SWARM_MODE": "full"}, True),
            ("staging_only_explicit_1_files_bug", {"SWARM_MODE": "staging-only", "TESTER_FILE_BUG_ISSUES": "1"}, True),
        ]
        for name, mode_env, expect_issue_created in matrix:
            with self.subTest(case=name):
                with tempfile.TemporaryDirectory() as td:
                    root = pathlib.Path(td)
                    repo, bin_dir, gh_log, curl_log = self._setup_run_agent_sandbox(root, backend_test_rc=1)
                    env = _base_env(root, bin_dir, FAIRWORK_REPO_DIR=str(repo), ENABLE_STAGING_DEPLOY="0", **mode_env)

                    proc = subprocess.run(
                        [str(SCRIPTS_DIR / "run-agent.sh"), "tester-y"],
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=30,
                    )
                    self.assertNotEqual(proc.returncode, 0, f"{name}: backend failure must exit non-zero")
                    self.assertFalse(curl_log.exists(), "tester-y must not require Ollama")
                    gh_calls = gh_log.read_text(encoding="utf-8") if gh_log.exists() else ""
                    if expect_issue_created:
                        self.assertIn("issue create", gh_calls)
                    else:
                        self.assertNotIn("issue create", gh_calls)
                        self.assertIn("auto bug filing disabled", proc.stdout)


class TestHealthcheckStagingOnly(unittest.TestCase):
    def _setup_healthcheck_sandbox(self, root: pathlib.Path):
        bin_dir = _build_controlled_bin_dir(root)
        _make_executable(
            bin_dir / "gh",
            """#!/usr/bin/env bash
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then
  exit 0
fi
echo "0"
exit 0
""",
        )
        _make_executable(
            bin_dir / "curl",
            """#!/usr/bin/env bash
exit 1
""",
        )
        return bin_dir

    def test_healthcheck_staging_only_passes_without_ollama(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            bin_dir = self._setup_healthcheck_sandbox(root)
            env = _base_env(root, bin_dir, FAIRWORK_REPO_DIR=str(root / "no-repo"), ENABLE_STAGING_DEPLOY="0")

            # Via --staging-only flag
            proc = subprocess.run(
                [str(SCRIPTS_DIR / "healthcheck.sh"), "--staging-only"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("Mode: staging-only", proc.stdout)
            self.assertIn("[INFO] Ollama check skipped (staging-only mode)", proc.stdout)
            self.assertIn("Healthcheck PASSED.", proc.stdout)

            # Via SWARM_MODE env var
            proc_env = subprocess.run(
                [str(SCRIPTS_DIR / "healthcheck.sh")],
                env=dict(env, SWARM_MODE="staging-only"),
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc_env.returncode, 0, proc_env.stdout + proc_env.stderr)
            self.assertIn("Mode: staging-only", proc_env.stdout)
            self.assertIn("Healthcheck PASSED.", proc_env.stdout)

    def test_healthcheck_full_mode_fails_when_ollama_unreachable(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            bin_dir = self._setup_healthcheck_sandbox(root)
            env = _base_env(root, bin_dir, FAIRWORK_REPO_DIR=str(root / "no-repo"), ENABLE_STAGING_DEPLOY="0")

            proc = subprocess.run(
                [str(SCRIPTS_DIR / "healthcheck.sh")],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("Mode: full", proc.stdout)
            self.assertIn("[FAIL] Ollama API unreachable", proc.stdout)

    def test_healthcheck_rejects_flag_or_invalid_mode_before_staging_only(self):
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            bin_dir = self._setup_healthcheck_sandbox(root)
            env = _base_env(root, bin_dir, FAIRWORK_REPO_DIR=str(root / "no-repo"), ENABLE_STAGING_DEPLOY="0")

            for bad_args in (
                ["--mode", "--staging-only"],
                ["--mode", "invalid", "--staging-only"],
                ["--mode=invalid", "--staging-only"],
                ["--mode=", "--staging-only"],
            ):
                with self.subTest(args=bad_args):
                    proc = subprocess.run(
                        [str(SCRIPTS_DIR / "healthcheck.sh")] + bad_args,
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=15,
                    )
                    self.assertNotEqual(proc.returncode, 0, f"Expected failure for healthcheck.sh {bad_args}")
                    self.assertTrue(proc.stderr.strip(), f"Expected stderr for healthcheck.sh {bad_args}")
                    self.assertNotIn("Healthcheck PASSED.", proc.stdout)

            # Valid flag ordering: last valid flag wins
            proc_staging = subprocess.run(
                [str(SCRIPTS_DIR / "healthcheck.sh"), "--mode", "full", "--staging-only"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc_staging.returncode, 0, proc_staging.stdout + proc_staging.stderr)
            self.assertIn("Mode: staging-only", proc_staging.stdout)
            self.assertIn("Healthcheck PASSED.", proc_staging.stdout)

            proc_full = subprocess.run(
                [str(SCRIPTS_DIR / "healthcheck.sh"), "--staging-only", "--mode", "full"],
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertNotEqual(proc_full.returncode, 0)
            self.assertIn("Mode: full", proc_full.stdout)
            self.assertIn("[FAIL] Ollama API unreachable", proc_full.stdout)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
