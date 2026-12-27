"""Format-only coordinator. OCR is a dependency, not part of the book builder."""
from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Callable
import os
import shutil
import tempfile

from document import Block, Page, Problem, Recognizer, clean, record, selection, sha256
from native import classify, read_page
from export.writer import publish


def open_pdf(source: Path):
    import pymupdf as pdf
    if not source.is_file() or source.stat().st_size < 8:
        raise Problem("INPUT", "找不到有效的 PDF 文件。")
    try:
        doc = pdf.open(source)
        if doc.is_pdf and not doc.needs_pass and doc.page_count:
            return doc
        encrypted = doc.needs_pass
        doc.close()
    except (RuntimeError, ValueError, OSError, pdf.FileDataError) as exc:
        raise Problem("INPUT", "读不到 PDF，请检查文件是否损坏。") from exc
    if encrypted:
        raise Problem("LOCKED", "这是加密 PDF，请提供已解除密码保护的副本。")
    raise Problem("INPUT", "文件不是可读取的 PDF。")


def inspect_pdf(source: Path, notify: Callable):
    with open_pdf(source) as doc:
        if len(doc) > 10000:
            raise Problem("SIZE", "PDF 超过一万页，请先分册。")
        routes = []
        for i, page in enumerate(doc):
            routes.append(classify(page))
            if i % 10 == 0:
                notify("inspect", i+1, len(doc))
        title = clean((doc.metadata or {}).get("title") or "").strip()
        # Browser-print metadata can be a truncated copy of the first heading.
        if len(title.encode("utf-16-le")) > 280 or "..." in title or "…" in title or not title.isprintable():
            title = ""
        return {"pages": len(doc), "routes": routes, "title": title}


def _visible(block: Block) -> bool:
    if block.kind in ("image", "table-image", "formula"):
        return len(block.box) == 4
    if block.kind == "table":
        return any((c if isinstance(c, str) else c["text"]).strip() for row in block.rows for c in row)
    return bool(block.text.strip())


def _assemble(doc, source: Path, routes: dict[int, str], work: Path,
              recognizer: Recognizer | None, notify: Callable):
    pages = {}
    needed = [n for n, role in routes.items() if role == "ocr"]
    if needed:
        if recognizer is None:
            raise Problem("NEEDS_OCR", f"第 {needed[0]} 页起有 {len(needed)} 页需要识别。请选择本地 OCR 或缩小页码范围。")
        notify("ocr", 0, len(needed))
        received = recognizer.recognize(source, needed.copy(), work)
        for result in received:
            if (type(result.number) is not int or result.number in pages or result.number not in needed or
                    not any(_visible(block) for block in result.blocks)):
                raise Problem("COVERAGE", "识别结果有重复、未知或空白的页，请核对原件。")
            # The route, not the adapter name, identifies pages requiring a facsimile.
            result.method = "ocr"
            pages[result.number] = result
        if set(pages) != set(needed):
            raise Problem("COVERAGE", "识别结果缺页，已停止导出。")
    for i, (number, role) in enumerate(routes.items(), 1):
        notify("extract", i, len(routes))
        if role == "blank":
            pages[number] = Page(number, "blank", [], [f"第 {number} 页为空白页。"])
        elif role == "native":
            pages[number] = read_page(doc[number-1], work)
    if any(p.preserved_scan for p in pages.values()) and not any(
            p.blocks and not p.preserved_scan for p in pages.values()):
        raise Problem("COVERAGE", "全部页面均无有效识别结果，请检查选区或识别设置，未生成电子书。")
    if not any(p.blocks for p in pages.values()):
        raise Problem("EMPTY", "所选范围全为空白，未生成空书。")
    return [pages[n] for n in routes]


def _release(artifact: Path, target: Path, work: Path, report: dict, notify):
    # Stage on the destination volume. On Windows rename fails if a competing
    # file appeared. On POSIX use a no-replace hard link and unlink our stage.
    target.parent.mkdir(exist_ok=True, parents=True)
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".dwt-", suffix=".tmp", delete=False) as out:
            tmp = Path(out.name)
            with artifact.open("rb") as src:
                shutil.copyfileobj(src, out)
            out.flush()
            os.fsync(out.fileno())
        if tmp.stat().st_size != report["size"] or sha256(tmp) != report["sha256"]:
            raise Problem("STORAGE", "写入后的文件校验失败，未发布电子书。")
        summary = work/"summary.pending"
        record(summary, report)
        notify("verify", 1, 1)
        if os.name == "nt":
            os.rename(tmp, target)
            tmp = None
        else:
            os.link(tmp, target)
        summary.rename(work/"summary.json")
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def convert(source: Path, target: Path, work: Path, *, title: str, author: str, spec: str,
            mode: str, recognizer: Recognizer | None, notify: Callable,
            provider: Callable[[], Recognizer] | None = None, extract_only: bool = False):
    source = source.resolve()
    if work.exists() or (not extract_only and (target.exists() or target.is_symlink() or target.suffix.lower() != ".epub")):
        raise Problem("EXISTS", "输出文件或作业目录已存在，请改用新的输出名称。")
    with open_pdf(source) as doc:
        if len(doc) > 10000:
            raise Problem("SIZE", "PDF 超过一万页，请先分册。")
        original_hash = sha256(source)
        requested = selection(spec, len(doc))
        routes = {}
        for i, n in enumerate(requested, 1):
            notify("inspect", i, len(requested))
            route = classify(doc[n-1])
            routes[n] = "ocr" if mode == "ocr" and route != "blank" else route
        if "ocr" in routes.values() and recognizer is None and provider and mode != "text":
            recognizer = provider()
        if "ocr" in routes.values() and (mode == "text" or recognizer is None):
            missing = [n for n, kind in routes.items() if kind == "ocr"]
            raise Problem("NEEDS_OCR", f"第 {missing[0]} 页起有 {len(missing)} 页需要识别。请启用本地 OCR 或调整页码。")
        work.mkdir(parents=True)
        record(work / "input.json", {"source_sha256": original_hash, "page_count": len(doc),
                                     "requested": requested, "routes": routes})
        pages = _assemble(doc, source, routes, work, recognizer, notify)
        record(work / "raw.json", {"schema": "pdf-blocks/1", "source_sha256": original_hash,
                                  "coordinate_space": "unrotated-pdf-points-top-left",
                                  "pages": [p.data() for p in pages]})
        notify("package", 0, 1)
        artifact = work / ("book.json" if extract_only else "draft.epub")
        chapters = publish(source, work, None if extract_only else artifact, pages, doc, title, author, original_hash)
    if sha256(source) != original_hash:
        raise Problem("CHANGED", "转换期间原件发生变化，已停止导出。")
    notify("verify", 0, 1)
    counts = Counter(routes.values())
    blocks = [b for p in pages for b in p.blocks]
    issues = [x for p in pages for x in p.issues]
    report = {
        "status": "done", "sourceHash": original_hash, "sha256": sha256(artifact),
        "size": artifact.stat().st_size, "pages": len(pages), "chapters": chapters,
        "native": counts["native"], "ocr": counts["ocr"], "blank": counts["blank"],
        "tables": sum(b.kind == "table" for b in blocks),
        "images": sum(len(b.icons) + (b.kind in ("image", "table-image") or
                                      (b.kind == "formula" and not b.text)) for b in blocks),
        "proofs": sum(p.needs_proof for p in pages), "reviewed": False,
        "issues": issues[:24], "issueCount": len(issues),
        "preview": "\n\n".join(b.text[:500] for b in blocks[:10] if b.text)[:600],
    }
    preserved = [p.number for p in pages if p.preserved_scan]
    if preserved:
        report["preservedPages"] = preserved
    if extract_only:
        report["artifact"] = "book.json"
        notify("verify", 1, 1)
        record(work / "summary.json", report)
    else:
        _release(artifact, target, work, report, notify)
    return report
