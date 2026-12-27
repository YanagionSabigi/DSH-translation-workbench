#!/usr/bin/env python3
"""One-shot XeLaTeX infrastructure check; no DSH application API is implemented."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone


def file_hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path: Path, value: object) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def read_inventory(name: str) -> str:
    return (Path("/opt/renderer") / name).read_text(encoding="utf-8").strip()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tex", default="smoke.tex", help="Relative .tex path under /input")
    parser.add_argument("--output-stem", default="smoke", help="ASCII output basename")
    parser.add_argument("--timeout-seconds", type=int, default=120)
    args = parser.parse_args()

    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", args.output_stem):
        parser.error("--output-stem must contain 1-64 ASCII letters, digits, dashes or underscores")
    if not 1 <= args.timeout_seconds <= 3600:
        parser.error("--timeout-seconds must be between 1 and 3600")
    relative_tex = Path(args.tex)
    if relative_tex.is_absolute() or ".." in relative_tex.parts or relative_tex.suffix.lower() != ".tex":
        parser.error("--tex must be a relative .tex path without '..'")

    input_dir = Path("/input")
    output_dir = Path("/output")
    if not input_dir.is_dir() or not output_dir.is_dir():
        print("/input and /output must be existing mounted directories", file=sys.stderr)
        return 2
    if any(output_dir.iterdir()):
        print("Refusing to overwrite a non-empty /output; use a fresh task directory", file=sys.stderr)
        return 2
    if not os.access(output_dir, os.W_OK):
        print("/output is not writable by the configured container user", file=sys.stderr)
        return 2

    started_at = datetime.now(timezone.utc).isoformat()
    began = time.monotonic()
    work = Path(tempfile.mkdtemp(prefix="render-", dir="/work"))
    staged = work / "source"
    build = work / "build"
    build.mkdir()
    compiler_log = work / "compile.log"
    compiler_log.touch()
    source_files: list[dict[str, str]] = []
    return_codes: list[int] = []
    status = "failed"
    error = None
    pdf = build / f"{args.output_stem}.pdf"
    engine_log = build / f"{args.output_stem}.log"
    pdf_exists = False
    missing_glyphs = False

    try:
        for path in sorted(input_dir.rglob("*")):
            if path.is_symlink():
                raise ValueError(f"Input snapshot must not contain symlinks: {path.relative_to(input_dir)}")
            if path.is_file():
                source_files.append({"path": path.relative_to(input_dir).as_posix(), "sha256": file_hash(path)})
        if not (input_dir / relative_tex).is_file():
            raise ValueError(f"Missing input TeX file: {relative_tex}")
        shutil.copytree(input_dir, staged)
        source = staged / relative_tex
        source.resolve().relative_to(staged.resolve())
        for name in ("HOME", "XDG_CACHE_HOME", "TEXMFVAR", "TEXMFCONFIG"):
            value = os.environ.get(name)
            if value:
                Path(value).mkdir(parents=True, exist_ok=True)

        command = [
            "xelatex", "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode",
            "-file-line-error", f"-output-directory={build}",
            f"-jobname={args.output_stem}", str(source),
        ]
        deadline = time.monotonic() + args.timeout_seconds
        with compiler_log.open("a", encoding="utf-8") as log:
            for pass_number in (1, 2):
                log.write(f"\nCompilation pass {pass_number}\n")
                log.flush()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("Compilation timeout reached")
                result = subprocess.run(
                    command, cwd=source.parent, stdin=subprocess.DEVNULL,
                    stdout=log, stderr=subprocess.STDOUT, timeout=remaining, check=False,
                )
                return_codes.append(result.returncode)
                if result.returncode != 0:
                    raise RuntimeError(f"XeLaTeX pass {pass_number} exited with {result.returncode}")
        pdf_exists = pdf.is_file() and pdf.stat().st_size > 0
        if not pdf_exists:
            raise RuntimeError("Compiler returned without a PDF")
        with pdf.open("rb") as stream:
            if stream.read(5) != b"%PDF-":
                raise RuntimeError("Output lacks a PDF header")
        log_text = compiler_log.read_text(encoding="utf-8", errors="replace")
        if engine_log.is_file():
            log_text += "\n" + engine_log.read_text(encoding="utf-8", errors="replace")
        missing_glyphs = "Missing character:" in log_text
        if missing_glyphs:
            raise RuntimeError("Compiler reported missing characters; inspect compile.log and engine.log")
        shutil.copy2(pdf, output_dir / pdf.name)
        status = "passed"
    except (OSError, ValueError, RuntimeError, TimeoutError, subprocess.TimeoutExpired) as exc:
        error = f"{type(exc).__name__}: {exc}"

    shutil.copy2(compiler_log, output_dir / "compile.log")
    if engine_log.is_file():
        shutil.copy2(engine_log, output_dir / "engine.log")
    shutil.copy2(Path("/opt/renderer/packages.tsv"), output_dir / "packages.tsv")
    base_image = read_inventory("base-image.txt")
    checks = {
        "schema_version": 1,
        "scope": "infrastructure_smoke_only",
        "task_id": os.environ.get("RENDER_TASK_ID", "unspecified"),
        "status": status,
        "error": error,
        "compiler_exit_codes": return_codes,
        "pdf_exported": status == "passed",
        "missing_character_warning": missing_glyphs,
        "book_rules": "not_implemented",
        "visual_inspection": "not_performed",
        "epub_validation": "not_applicable",
    }
    manifest = {
        "schema_version": 1,
        "started_at": started_at,
        "duration_seconds": round(time.monotonic() - began, 3),
        "image_ref": os.environ.get("RENDER_IMAGE_REF", "unspecified"),
        "actual_image_id": "record_separately_with_docker_image_inspect",
        "base_image": base_image,
        "base_image_digest_pinned": "@sha256:" in base_image,
        "engine": read_inventory("xelatex-version.txt"),
        "os_release": read_inventory("os-release.txt"),
        "packages_file": "packages.tsv",
        "packages_sha256": file_hash(output_dir / "packages.tsv"),
        "source_files": source_files,
        "output_sha256": file_hash(output_dir / pdf.name) if status == "passed" else None,
        "build_reproducibility": "base_and_installed_packages_recorded; apt_resolution_not_fully_locked",
    }
    write_json(output_dir / "checks.json", checks)
    write_json(output_dir / "build-manifest.json", manifest)
    print(json.dumps({"status": status, "output": "/output", "error": error}, ensure_ascii=False))
    return 0 if status == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
