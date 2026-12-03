"""Write the hash-pinned lock the core payload installs Mem0 from (full review 2026-12-02, L35).

`mem0-plugin-requirements.txt` names Mem0's packages with ranges; resolved again from PyPI
at every payload build, they reached the installer unchecked, while the MCP payload installs
with `--require-hashes`. This resolves them once — constrained to the pinned core's lock,
for Windows x64 and the core's Python — and writes every package with its hashes to
`mem0-plugin-lock.txt`, plus the patched `av` (installed `--no-deps`) to `av-lock.txt`.
`stage_core.py` installs both with `--require-hashes` and refuses a lock whose header does
not match the requirements file and the core pin it was made from.

Re-run after changing `mem0-plugin-requirements.txt` or lifting the core pin:
    runtime/core/venv/Scripts/python.exe runtime/payload/lock_mem0.py
(any Python 3.11+ works; `uv` comes from PATH or `--uv`).
"""

from __future__ import annotations

import argparse
import hashlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

RUNTIME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from stage_core import (  # noqa: E402
    CORE_SRC,
    EXTRAS,
    MEM0_REQUIREMENTS,
    OVERRIDES,
    pinned_sha,
)

MEM0_LOCK = RUNTIME / "mem0-plugin-lock.txt"
AV_LOCK = RUNTIME / "av-lock.txt"
PYTHON_VERSION = "3.14"
PLATFORM = "x86_64-pc-windows-msvc"


def lock_header(requirements: Path) -> str:
    """The first line of both locks: what they were made from."""
    digest = hashlib.sha256(requirements.read_bytes()).hexdigest()
    return f"# made from {requirements.name} sha256={digest} core={pinned_sha()}"


def _compile(uv: str, source: Path, out: Path, extra: list[str]) -> None:
    subprocess.run(
        [
            uv,
            "pip",
            "compile",
            "--quiet",
            "--no-header",
            "--generate-hashes",
            "--python-version",
            PYTHON_VERSION,
            "--python-platform",
            PLATFORM,
            *extra,
            source.name,
            "--output-file",
            out.name,
        ],
        cwd=source.parent,
        check=True,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--uv", default=shutil.which("uv") or "uv")
    uv = parser.parse_args().uv
    header = lock_header(MEM0_REQUIREMENTS)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        constraints = work / "core-constraints.txt"
        subprocess.run(
            [
                uv,
                "export",
                "--frozen",
                "--no-dev",
                "--no-hashes",
                "--no-emit-project",
                "--quiet",
                *[arg for extra in EXTRAS for arg in ("--extra", extra)],
                "--output-file",
                str(constraints),
            ],
            cwd=CORE_SRC,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        requirements = work / "mem0-requirements.txt"
        shutil.copyfile(MEM0_REQUIREMENTS, requirements)
        mem0 = work / "mem0-lock.txt"
        _compile(uv, requirements, mem0, ["--constraint", constraints.name])
        (line,) = [
            line.strip()
            for line in OVERRIDES.read_text(encoding="utf-8").splitlines()
            if line.startswith("av==")
        ]
        av_source = work / "av.txt"
        av_source.write_text(line + "\n", encoding="utf-8")
        av = work / "av-lock.txt"
        _compile(uv, av_source, av, ["--no-deps"])
        for made, target in ((mem0, MEM0_LOCK), (av, AV_LOCK)):
            body = made.read_text(encoding="utf-8")
            target.write_text(f"{header}\n{body}", encoding="utf-8", newline="\n")
            print(f"wrote {target.relative_to(RUNTIME.parent)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
