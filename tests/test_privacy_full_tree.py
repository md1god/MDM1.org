#!/usr/bin/env python3
"""Run the deploy privacy scrubber against an isolated copy of the full repository tree."""
from __future__ import annotations
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXCLUDED = {".git", "node_modules", "_site", "dist", "build", "coverage", ".venv", "__pycache__"}

def ignore(directory: str, names: list[str]) -> set[str]:
    return {name for name in names if name in EXCLUDED or name.startswith(".venv")}

def main() -> int:
    with tempfile.TemporaryDirectory(prefix="mdm1-privacy-audit-") as temp:
        copy = Path(temp) / "repository"
        shutil.copytree(ROOT, copy, ignore=ignore)
        subprocess.run(
            [sys.executable, str(copy / "scripts" / "privacy_build_scrub.py"), "--root", str(copy)],
            check=True,
            cwd=copy,
        )
    print("PASS: deploy privacy scrubber completed on an isolated copy of the full repository tree.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
