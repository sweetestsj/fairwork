#!/usr/bin/env python3
"""Unit tests for deterministic Mac Mini swarm orchestration helpers."""

import importlib.util
import pathlib
import sys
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


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
