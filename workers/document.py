"""Neutral boundary for extraction. Never pass provider markup to the reader."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
import hashlib
import json
from pathlib import Path
import re
from typing import Protocol
from uuid import uuid4


class Problem(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def identifier() -> str:
    return "n" + uuid4().hex


def clean(text: str) -> str:
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", "\ufffd", text)


def sha256(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def record(path: Path, obj):
    with path.open("x", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2, allow_nan=False)


def selection(spec: str, count: int) -> list[int]:
    if not spec or spec == "all":
        return list(range(1, count + 1))
    pages = set()
    for item in spec.replace("，", ",").split(","):
        m = re.fullmatch(r"\s*([1-9][0-9]{0,5})(?:\s*[-–]\s*([1-9][0-9]{0,5}))?\s*", item)
        if not m or not 1 <= (start := int(m[1])) <= (end := int(m[2] or m[1])) <= count:
            raise Problem("RANGE", f"页码应在 1–{count} 之间，请按 1-3,5 的形式填写。")
        pages.update(range(start, end + 1))
    return sorted(pages)


@dataclass
class Block:
    kind: str
    text: str = ""
    box: list[float] = field(default_factory=list)
    level: int = 0
    rows: list[list[str | dict]] = field(default_factory=list)
    styles: list[str] = field(default_factory=list)
    icons: list[dict] = field(default_factory=list)
    source_id: str = field(default_factory=identifier)
    fallback_box: list[float] = field(default_factory=list)
    is_footnote: bool = False


@dataclass
class Page:
    number: int
    method: str
    blocks: list[Block]
    issues: list[str] = field(default_factory=list)
    page_id: str = field(default_factory=identifier)
    background: bool = False
    preserved_scan: bool = False

    @property
    def needs_proof(self):
        return self.method == "ocr" or self.background

    def data(self):
        return asdict(self)


class Recognizer(Protocol):
    """One result per requested physical page, with unrotated PDF point boxes."""
    def recognize(self, pdf: Path, pages: list[int], work: Path) -> list[Page]: ...


def join_text(a: str, b: str) -> str:
    # No artificial spaces between Chinese lines. Preserve identifiers and URLs.
    if re.search(r"[a-zA-Z0-9]$", a) and re.match(r"[a-zA-Z0-9]", b) and not re.search(r"https?://\S+$", a):
        return a + " " + b
    return a + b
