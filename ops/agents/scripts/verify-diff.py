#!/usr/bin/env python3
"""Deterministic diff hygiene validator for FairWork SWE-y and Approver-y.

Blocks hallucinated paths (e.g. backend/src/*, root package-lock.json, scratch
markdown files), secrets, DROP TABLE statements in db/init.js, oversized diffs,
and empty diffs before pushing or approving a PR.
"""

import argparse
import json
import pathlib
import re
import subprocess
import sys

FORBIDDEN_PATH_PATTERNS = [
    re.compile(r"^backend/src/"),
    re.compile(r"^package-lock\.json$"),
    re.compile(r"^package\.json$"),
    re.compile(r"^issue_.*\.md$", re.IGNORECASE),
    re.compile(r"(^|/)node_modules/"),
    re.compile(r"(^|/)dist/"),
    re.compile(r"(^|/)build/"),
    re.compile(r"(^|/)\.env(\..+)?$"),
]

ALLOWED_ROOT_FILES = {
    "docker-compose.yml",
    ".gitignore",
    "README.md",
    "ARCHITECTURE.md",
    "ROADMAP.md",
    "PRODUCT.md",
    "CLAUDE.md",
}

SECRET_PATTERNS = [
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
    re.compile(r"gho_[A-Za-z0-9]{20,}"),
    re.compile(r"sk-ant-[A-Za-z0-9_-]{10,}"),
    re.compile(r"/Users/[A-Za-z0-9._-]+/"),
]


def validate_changes(
    changed_files: list[str],
    diff_text: str,
    max_files: int = 6,
    max_loc: int = 350,
) -> dict:
    errors: list[str] = []

    if not changed_files:
        errors.append("No modified or untracked files detected.")
        return {"ok": False, "errors": errors, "changed_files": [], "added_lines": 0}

    non_lock_files = [f for f in changed_files if not f.endswith("package-lock.json")]
    if len(non_lock_files) > max_files:
        errors.append(
            f"Too many changed files ({len(non_lock_files)} > max {max_files}): {', '.join(non_lock_files)}"
        )

    for path in changed_files:
        for pat in FORBIDDEN_PATH_PATTERNS:
            if pat.search(path):
                errors.append(f"Forbidden/hallucinated path detected: {path}")
                break

        if "/" not in path and path not in ALLOWED_ROOT_FILES:
            errors.append(f"Unexpected root-level file created/modified: {path}")

    # Count added lines in diff (excluding lockfiles)
    added_lines = 0
    current_file = ""
    for line in diff_text.splitlines():
        if line.startswith("+++ b/"):
            current_file = line[6:].strip()
            continue
        if line.startswith("+") and not line.startswith("+++"):
            if not current_file.endswith("package-lock.json"):
                added_lines += 1
            if current_file == "backend/db/init.js" and re.search(r"DROP\s+TABLE", line, re.IGNORECASE):
                errors.append("Forbidden DROP TABLE added to backend/db/init.js")
            for sec_pat in SECRET_PATTERNS:
                if sec_pat.search(line):
                    errors.append(f"Potential secret or hardcoded local user path in {current_file}")
                    break

    if added_lines > max_loc:
        errors.append(f"Diff exceeds LOC cap ({added_lines} added lines > max {max_loc})")

    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "changed_files": changed_files,
        "added_lines": added_lines,
        "touches_backend": any(f.startswith("backend/") for f in changed_files),
        "touches_frontend": any(f.startswith("frontend/") for f in changed_files),
    }


def collect_git_changes(workdir: pathlib.Path, base_ref: str) -> tuple[list[str], str]:
    # Include both committed changes since base_ref and uncommitted/untracked working tree changes
    def run_git(*args: str) -> str:
        proc = subprocess.run(
            ["git", "-C", str(workdir), *args],
            capture_output=True,
            text=True,
            check=True,
        )
        return proc.stdout

    tracked = set(
        line.strip()
        for line in run_git("diff", "--name-only", base_ref).splitlines()
        if line.strip()
    )
    untracked = set(
        line.strip()
        for line in run_git("ls-files", "--others", "--exclude-standard").splitlines()
        if line.strip()
    )
    all_files = sorted(tracked | untracked)

    diff_text = run_git("diff", base_ref)
    for uf in sorted(untracked):
        fpath = workdir / uf
        if fpath.is_file():
            try:
                content = fpath.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            diff_text += f"\n+++ b/{uf}\n"
            diff_text += "\n".join(f"+{ln}" for ln in content.splitlines()) + "\n"

    return all_files, diff_text


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate worktree diff hygiene")
    parser.add_argument("--workdir", required=True, help="Git worktree path")
    parser.add_argument("--base", default="origin/main", help="Base git ref")
    parser.add_argument("--max-files", type=int, default=6)
    parser.add_argument("--max-loc", type=int, default=350)
    args = parser.parse_args()

    workdir = pathlib.Path(args.workdir)
    changed_files, diff_text = collect_git_changes(workdir, args.base)
    result = validate_changes(
        changed_files,
        diff_text,
        max_files=args.max_files,
        max_loc=args.max_loc,
    )
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
