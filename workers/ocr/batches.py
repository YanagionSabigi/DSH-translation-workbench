"""Batch and verify selected physical pages independently of the MinerU transport."""
from __future__ import annotations

import json
from pathlib import Path
import shutil

import pymupdf as fitz

from document import Problem, record, sha256
from .middle import read_bundle

BATCH_PAGES = 8
MAX_RESULT = 384 * 1024 * 1024

def _render(source, selected, target, check):
    # The engine only sees derivatives of requested visible pages. The index map
    # in batch.json also works for non-contiguous selections and mixed files.
    with fitz.open(source) as doc, fitz.open() as subset:
        for n in selected:
            if check():
                raise Problem("CANCELLED", "已取消识别。")
            page = doc[n-1]
            w, h = page.rect.width, page.rect.height
            scale = min(3, 2450 / max(w, h))
            pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            new = subset.new_page(width=w, height=h)
            new.insert_image(new.rect, stream=pix.tobytes("png"))
        subset.save(target, deflate=True)


def _checkpoint(folder: Path, key: dict, target: Path):
    """Reuse a previously verified delivery, never an unacknowledged partial task."""
    receipt = folder / "receipt.json"
    if not receipt.is_file():
        return False
    try:
        manifest = folder / "batch.json"
        archive = folder / "result.zip"
        selected = folder / "selected.pdf"
        if (folder.is_symlink() or any(not f.is_file() or f.is_symlink() or
                f.stat().st_size > 65536 for f in (manifest,receipt))):
            raise ValueError()
        data = json.loads(manifest.read_text(encoding="utf-8"))
        previous = json.loads(receipt.read_text(encoding="utf-8"))
        if "batch_sha256" not in previous and data.get("format") is None and (
                data.get("engine") == "Windows.Media.Ocr" or "source_sha256" not in data):
            # Standalone Windows OCR and pre-checkpoint deliveries have no
            # verifiable ZIP to reuse. Perform the newly requested recognition.
            return False
        if (previous["batch_sha256"] != sha256(manifest) or
                any(not f.is_file() or f.is_symlink() for f in (archive, selected)) or
                archive.stat().st_size > MAX_RESULT):
            raise ValueError()
        if any(data.get(k) != v for k, v in key.items()):
            return False
        if (previous["sha256"] != sha256(archive) or previous["page_count"] != len(key["physical_pages"])
                or data["sha256"] != sha256(selected)):
            raise ValueError()
        shutil.copyfile(archive, target / "result.zip")
        shutil.copyfile(selected, target / "selected.pdf")
        if previous["sha256"] != sha256(target / "result.zip") or data["sha256"] != sha256(target / "selected.pdf"):
            raise ValueError()
        return True
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        raise Problem("CHECKPOINT", "上次任务的分批记录有变化。请关闭复用，重新识别。") from exc


def run_batches(source, pages, work, engine, submit, cancelled, notify, reuse=None, *, keep_empty=False):
    original = sha256(source)
    output = []
    for start in range(0, len(pages), BATCH_PAGES):
        if cancelled():
            raise Problem("CANCELLED", "已取消识别。")
        chosen = pages[start:start+BATCH_PAGES]
        label = f"ocr-{start//BATCH_PAGES+1:03}"
        group = work / label
        group.mkdir()
        key = {**engine, "format": "selected-pdf/1", "physical_pages": chosen, "source_sha256": original}
        reused = bool(reuse and _checkpoint(reuse / label, key, group))
        selected = group / "selected.pdf"
        bundle = group / "result.zip"
        if not reused:
            _render(source, chosen, selected, cancelled)
        manifest = group / "batch.json"
        record(manifest, {**key, "sha256": sha256(selected), "reused": reused})
        try:
            if not reused:
                submit(group, selected, bundle)
            if cancelled():
                raise Problem("CANCELLED", "已取消识别。")
            if not bundle.is_file() or bundle.is_symlink() or not 0 < bundle.stat().st_size <= MAX_RESULT:
                raise Problem("DELIVERY", "识别器未返回有效的结果包。")
            result = read_bundle(bundle, chosen, source, keep_empty=keep_empty)
        except Problem as error:
            if error.code == "CANCELLED":
                raise
            raise Problem(error.code, f"第 {start//BATCH_PAGES+1} 批（从 PDF 第 {chosen[0]} 页开始）{error}") from error
        record(group / "receipt.json", {"sha256": sha256(bundle), "page_count": len(chosen),
                                        "batch_sha256": sha256(manifest)})
        output.extend(result)
        notify("ocr", len(output), len(pages))
    return output
