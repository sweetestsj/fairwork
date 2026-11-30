#!/usr/bin/env python3
"""Deterministic ROADMAP.md slice selector for FairWork PM-y.

Parses M1-M5 vertical slice tables from ROADMAP.md, cross-references GitHub
issues and PRs, enforces dependency ordering and non-overlapping file scope,
and prints the single next eligible slice as JSON (or "null" if none).
"""

import argparse
import json
import pathlib
import re
import subprocess
import sys

SLICE_ROW_RE = re.compile(
    r"^\|\s*\*\*(M\d+\.\d+)\*\*\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$"
)
BACKTICK_PATH_RE = re.compile(r"`([^`]+)`")
SLICE_ID_RE = re.compile(r"\bM\d+\.\d+\b")


def parse_roadmap(roadmap_text: str) -> list[dict]:
    slices = []
    for raw_line in roadmap_text.splitlines():
        line = raw_line.strip()
        m = SLICE_ROW_RE.match(line)
        if not m:
            continue
        slice_id, title, files_cell, max_loc_cell, depends_cell = m.groups()
        target_files = [
            p.strip()
            for p in BACKTICK_PATH_RE.findall(files_cell)
            if "/" in p or p in (".gitignore", "docker-compose.yml", "README.md")
        ]
        loc_match = re.search(r"(\d+)", max_loc_cell)
        max_loc = int(loc_match.group(1)) if loc_match else 250
        depends_clean = re.sub(r"\*?\([^)]*\)\*?", "", depends_cell)
        depends_on = SLICE_ID_RE.findall(depends_clean)
        slices.append(
            {
                "slice_id": slice_id,
                "title": title.strip(),
                "target_files": target_files,
                "max_loc": max_loc,
                "depends_on": depends_on,
            }
        )
    return slices


def extract_slice_ids_from_text(text: str) -> set[str]:
    return set(SLICE_ID_RE.findall(text or ""))


def select_next_slice(
    slices: list[dict],
    all_issues: list[dict],
    open_prs: list[dict],
    merged_prs: list[dict],
) -> dict | None:
    completed_ids: set[str] = set()
    open_ids: set[str] = set()
    active_files: set[str] = set()

    # Any slice referenced in a merged PR title/body is completed
    for pr in merged_prs:
        completed_ids |= extract_slice_ids_from_text(pr.get("title", ""))
        completed_ids |= extract_slice_ids_from_text(pr.get("body", ""))

    # Track open PR files and referenced slice IDs
    for pr in open_prs:
        open_ids |= extract_slice_ids_from_text(pr.get("title", ""))
        open_ids |= extract_slice_ids_from_text(pr.get("body", ""))
        for f in pr.get("files") or []:
            path = f.get("path") if isinstance(f, dict) else str(f)
            if path:
                active_files.add(path)

    # Track issues by slice ID
    slice_lookup = {s["slice_id"]: s for s in slices}
    for issue in all_issues:
        title = issue.get("title", "")
        state = (issue.get("state") or "").upper()
        labels = {
            (lbl.get("name") if isinstance(lbl, dict) else str(lbl)).lower()
            for lbl in (issue.get("labels") or [])
        }
        ids = extract_slice_ids_from_text(title)
        if not ids:
            continue

        if state == "OPEN":
            open_ids |= ids
            for sid in ids:
                if sid in slice_lookup:
                    active_files.update(slice_lookup[sid]["target_files"])
        elif state == "CLOSED":
            # Treat closed slice issues as done unless explicitly marked invalid/duplicate/wontfix
            if not (labels & {"duplicate", "invalid", "wontfix"}):
                completed_ids |= ids

    for s in slices:
        sid = s["slice_id"]
        if sid in completed_ids or sid in open_ids:
            continue
        if any(dep not in completed_ids for dep in s["depends_on"]):
            continue
        if any(f in active_files for f in s["target_files"]):
            continue

        files_md = "\n".join(f"- `{p}`" for p in s["target_files"])
        has_backend = any(p.startswith("backend/") for p in s["target_files"])
        has_frontend = any(p.startswith("frontend/") for p in s["target_files"])
        verify_cmds = []
        if has_backend:
            verify_cmds.append("cd backend && npm test")
        if has_frontend:
            verify_cmds.append("cd frontend && npm run typecheck && npm test && npm run build")
        if not verify_cmds:
            verify_cmds.append("cd backend && npm test")

        short_title = s["title"].split("(")[0].strip()
        issue_title = f"{sid}: {short_title}"
        issue_body = (
            f"## Goal\n"
            f"Implement roadmap slice **{sid}**: {s['title']}.\n\n"
            f"## Allowed Files to Touch (<= 4 files, <= {s['max_loc']} LOC)\n"
            f"{files_md}\n\n"
            f"## Guardrails\n"
            f"- Follow `CLAUDE.md` and `ARCHITECTURE.md` conventions strictly.\n"
            f"- Backend code lives in `backend/{{models,controllers,routes,services,db,tests}}` (CommonJS, NEVER `backend/src/`).\n"
            f"- Frontend code lives in `frontend/src/` (Vite + React 18 + strict TypeScript + Vitest).\n"
            f"- Never add `DROP TABLE` statements to `backend/db/init.js`.\n"
            f"- Keep all backend tests hermetic (mock `../config/database`).\n\n"
            f"## Verification Commands\n"
            f"```bash\n"
            + "\n".join(verify_cmds)
            + "\n```\n"
        )

        return {
            **s,
            "issue_title": issue_title,
            "issue_body": issue_body,
        }

    return None


def gh_json(repo: str, args: list[str]) -> list[dict]:
    cmd = ["gh", *args, "-R", repo]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return json.loads(proc.stdout or "[]")


def main() -> int:
    parser = argparse.ArgumentParser(description="Select next non-overlapping ROADMAP.md slice")
    parser.add_argument("--roadmap", required=True, help="Path to ROADMAP.md")
    parser.add_argument("--repo", required=True, help="GitHub owner/repo")
    args = parser.parse_args()

    roadmap_text = pathlib.Path(args.roadmap).read_text(encoding="utf-8")
    slices = parse_roadmap(roadmap_text)

    all_issues = gh_json(
        args.repo,
        ["issue", "list", "--state", "all", "--limit", "200", "--json", "number,title,state,labels"],
    )
    open_prs = gh_json(
        args.repo,
        ["pr", "list", "--state", "open", "--limit", "50", "--json", "number,title,body,files"],
    )
    merged_prs = gh_json(
        args.repo,
        ["pr", "list", "--state", "merged", "--limit", "100", "--json", "number,title,body"],
    )

    picked = select_next_slice(slices, all_issues, open_prs, merged_prs)
    print(json.dumps(picked, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
