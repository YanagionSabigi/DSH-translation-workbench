"""The only place that selects installed OCR providers. Never import a name from a PDF or a request."""
from __future__ import annotations

from dataclasses import dataclass
import json
import os
import re
from pathlib import Path
from typing import Callable

from document import Problem, Recognizer


@dataclass(frozen=True)
class Registration:
    label: str
    create: Callable[[], Recognizer]
    api_port: int | None = None
    profile: str | None = None


def _mineru(root, check, notify, reuse, keep_empty):
    from .mineru import LocalMinerU
    return LocalMinerU(root, check, notify, reuse, keep_empty)


def _api(port, check, notify, reuse, keep_empty):
    from .local_tasks import LocalAPI
    return LocalAPI(port, check, notify, reuse, keep_empty)


def _windows(exe, check, notify):
    from .windows import WindowsZh
    return WindowsZh(exe, check, notify)


def configured(check, notify, path=None, reuse=None, *, keep_empty=False) -> dict[str, Registration]:
    default = Path(__file__).resolve().parents[2] / ".local" / "publication.json"
    config = path or Path(os.environ.get("WORKBENCH_PUBLICATION_CONFIG") or default)
    try:
        items = json.loads(config.read_text(encoding="utf-8-sig")).get("ocr", [])
    except (OSError, ValueError, AttributeError):
        items = []
    found = {}
    root_hint = os.environ.get("DSH_TRANSLATION_MINERU_ROOT") if not path else None
    if root_hint or (not path and os.environ.get('WORKBENCH_TOOLS_MANAGED') == '1'):
        entries = items if isinstance(items, list) else []
        items = [{"id": "mineru", "root": root_hint}] + [
            item for item in entries if isinstance(item, dict) and item.get("id") != "mineru"]
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict):
            continue
        key = item.get("id")
        if key == "mineru" and isinstance(item.get("root"), str):
            root = Path(item["root"])
            bin_dir = root / ".venv" / "Scripts"
            if (root.is_absolute() and (bin_dir / "mineru-kit.exe").is_file() and
                    (bin_dir / "python.exe").is_file() and (root / "models").is_dir()):
                found[key] = Registration("MinerU · 本地 CLI（CPU）", lambda r=root: _mineru(r, check, notify, reuse, keep_empty))
        elif key == "windows-zh" and os.name == "nt":
            exe = Path(os.environ.get("SYSTEMROOT", "")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
            if exe.is_absolute() and exe.is_file():
                found[key] = Registration("Windows · 简体中文行识别", lambda e=exe: _windows(e, check, notify))
    address = os.environ.get("DSH_TRANSLATION_MINERU_API_URL", "") if not path else ""
    match = re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})(?:/v1)?/?", address)
    if match and 1024 <= (port := int(match[1])) <= 65535:
        found["mineru-api"] = Registration(f"MinerU · 本机 API（端口 {port}）",
                                           lambda: _api(port, check, notify, reuse, keep_empty), port)
    # These paths are private host variables. A publication request only supplies the id.
    if not path and (os.environ.get("DSH_TRANSLATION_PADDLEOCR_EXE") or
                     os.environ.get("DSH_TRANSLATION_TESSERACT_EXE")):
        from .lines import LineOCR, local_engines
        for config in local_engines(os.environ):
            found[config.id] = Registration(config.label, lambda c=config: LineOCR(c, check, notify),
                                            profile=config.profile)
    return found


def choose(providers, engine):
    if not providers and not engine:
        return None
    if not engine:
        # The legacy automatic selection must never direct a book to a service.
        return next((v for v in providers.values() if v.api_port is None), None)
    choice = providers.get(engine)
    if not choice:
        raise Problem("OCR_SETUP", "所选的本地识别器未配置或已不可用，请检查配置。")
    return choice
