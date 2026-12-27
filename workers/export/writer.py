"""Map provider-neutral pages to the embedded pdf-to-epub book format."""
from __future__ import annotations

from pathlib import Path
import re
from types import SimpleNamespace

from document import Block, Page, Problem, clean, identifier, record, sha256
from .notes import attach_notes
from .skill.epub_build import build


def _picture(box, number, work, doc, alt=""):
    import pymupdf as pdf
    page = doc[number-1]
    clip = pdf.Rect(box) * page.rotation_matrix & page.rect
    if clip.is_empty:
        raise Problem("IMAGE", f"第 {number} 页的图像范围无效。")
    # Render the visible region instead of trusting PDF attachments, paths or HTML.
    scale = min(3, 2200/max(clip.width, clip.height))
    name = f"media/{identifier()}.png"
    (work / "media").mkdir(exist_ok=True)
    page.get_pixmap(clip=clip, matrix=pdf.Matrix(scale, scale), alpha=False).save(work / name)
    return {"id": identifier(), "path": name, "sha256": sha256(work / name),
                     "alt": alt or f"原 PDF 第 {number} 页插图"}


def _page_proof(number, anchor, work, doc):
    """Offline facsimile of an identified page, outside the continuous reading order."""
    import pymupdf as pdf
    page = doc[number-1]
    scale = min(3, 2300/max(page.rect.width, page.rect.height))
    pix = page.get_pixmap(matrix=pdf.Matrix(scale, scale), alpha=False)
    image = pix.tobytes("png")
    name = f"media/page-{number}.png"
    if len(image) > 1200000:
        image = pix.tobytes("jpeg", jpg_quality=90)
        name = f"media/page-{number}.jpg"
    (work / "media").mkdir(exist_ok=True)
    with (work / name).open("xb") as out:
        out.write(image)
    return {"page": number, "source_id": anchor, "file": f"page-{number}.xhtml",
            "asset": {"id": identifier(), "path": name, "sha256": sha256(work/name),
                      "alt": f"原 PDF 第 {number} 页，供核对图文"}}


def _inline(block, number, work, doc):
    parts = []
    offset = 0
    for icon in block.icons:
        position = icon["offset"]
        if position > offset:
            parts.append({"text": block.text[offset:position], "styles": block.styles})
        picture = _picture(icon["box"], number, work, doc, "行内图标")
        picture.update(height_em=.9, baseline_em=-.08)
        parts.append({"asset": picture})
        offset = position
    if offset < len(block.text):
        parts.append({"text": block.text[offset:], "styles": block.styles})
    return parts


def _cell(cell):
    if isinstance(cell, str):
        return cell
    return {"inline": [{"text": cell["text"]}],
            **{k: cell[k] for k in ("rowspan", "colspan", "header") if k in cell}}


def _column_labels(rows):
    # Only stack rectangular tables with a short, distinct, textual first row.
    if len(rows) < 2 or len(rows[0]) < 3:
        return []
    for row in rows:
        if len(row)==1 and isinstance(row[0], dict) and row[0].get("colspan") == len(rows[0]):
            continue
        if len(row) != len(rows[0]) or any(
                isinstance(c, dict) and (c.get("colspan", 1) != 1 or c.get("rowspan", 1) != 1)
                for c in row):
            return []
    labels = [(c if isinstance(c, str) else c["text"]).strip() for c in rows[0]]
    if len(set(labels)) != len(labels) or not all(0 < len(s) <= 54 and any(v.isalpha() for v in s)
                                                  for s in labels):
        return []
    return labels


def _item(block: Block, number: int, work: Path, doc):
    item = {"id": block.source_id, "kind": block.kind, "page": number,
            "inline": _inline(block, number, work, doc)}
    if block.kind == "heading":
        item["level"] = max(2, min(block.level, 6))
    elif block.kind == "table":
        labels = _column_labels(block.rows)
        if labels:
            # A long path can force even a three-column table off-screen in
            # readers without overflow-wrap support.
            long_cells = any(re.search(r"[A-Za-z0-9_./-]{22,}", c if isinstance(c, str) else c["text"])
                             for row in block.rows for c in row)
            item.update(header_rows=1, column_labels=labels, long_cells=long_cells)
        item.update(rows=[[_cell(c) for c in row] for row in block.rows],
                    table_evidence=f"source page {number}, extracted grid {block.box}")
    elif block.kind == "formula" and block.text:
        # The recognised source is still available. prepare_math will supply
        # EPUB text or a graphic, leaving math_source attached for XeLaTeX.
        pass
    elif block.kind in ("image", "formula", "table-image"):
        item["asset"] = _picture(block.box, number, work, doc, block.text)
    elif block.kind not in ("paragraph", "verse", "quote"):
        raise Problem("BLOCK", f"第 {number} 页出现未支持的内容类型。")
    return item


def _chapters(pages, doc, work, title):
    # Use physical destinations, not the ordinal position in a selected subset.
    starts, headings = {}, {}
    for level, label, n in doc.get_toc():
        label = clean(label).strip()
        if label and level in (1, 2) and n > 0:
            (starts if level == 1 else headings).setdefault(n, label)
    chapters = []

    def begin(label, page):
        chapters.append({"id": identifier(), "title": label, "first_page": page, "blocks": []})

    for page in pages:
        number = page.number
        if number in starts:
            begin(starts[number], number)
        for block in page.blocks:
            if (block.kind == "heading" and block.level == 1 and not starts and
                    (not chapters or chapters[-1]["blocks"])):
                begin(block.text, number)
                chapters[-1]["title_source"] = block.source_id
                continue
            if not chapters:
                begin(title, number)
            chapter = chapters[-1]
            if (block.kind == "heading" and not chapter["blocks"] and
                    re.sub(r"\s+", "", block.text) == re.sub(r"\s+", "", chapter["title"])):
                chapter["title_source"] = block.source_id
                continue
            item = _item(block, number, work, doc)
            if (not block.is_footnote and block.kind in ("paragraph", "heading") and number in headings and
                    block.text.strip() == headings[number]):
                item.update(kind="heading", level=2)
            chapter["blocks"].append(item)
    return chapters


def publish(pdf: Path, work: Path, target: Path | None, pages: list[Page], doc,
            title: str, author: str, original_hash: str):
    chapters = _chapters(pages, doc, work, title)
    proofs = [_page_proof(p.number, p.blocks[0].source_id, work, doc)
              for p in pages if p.needs_proof]
    book = {"page_proofs": proofs, "source_name": pdf.name, "source_sha256": original_hash,
            "metadata": {"title": title, "language": "zh-CN", "creator": author},
            "labels": {"contents": "目录", "notes": "注释"}, "reviewed": False,
            "review_evidence": [], "raw_sha256": sha256(work / "raw.json"),
            "selected_pages": [p.number for p in pages], "chapters": chapters,
            "notes": [], "omissions": [], "issues": [x for p in pages for x in p.issues],
            "structure_rules": {"punctuation_mode": "source"},
            "extraction": {"operation": "format_only", "schema": "pdf-blocks/1"}}
    if target is None:
        attach_notes(book, pages)
        # Keep the exact recognition text, even invalid TeX can be corrected
        # by the reader before publication. No EPUB or formula art is built.
        book["extraction"]["operation"] = "extract"
        if pages[0].number == 1 and not pages[0].needs_proof:
            # Optional design reference, never a page in the reading order.
            book["cover_reference"] = _page_proof(1, None, work, doc)
        record(work / "book.json", book)
        record(work / "state.json", {"source_path": str(pdf), "stage": "extracted"})
        return len(chapters)
    # A scan may contain notation outside the supported math subset. In that
    # case retain its real printed region instead of publishing raw math source.
    from .math_assets import prepare_math
    by_id = {b.source_id: (page,b) for page in pages for b in page.blocks}

    def fallback(block):
        if block.get("id") not in by_id:
            return False
        page, source = by_id[block["id"]]
        bounds = source.fallback_box or source.box
        if len(bounds) != 4:
            return False
        warning = f"第 {page.number} 页有无法排版的公式，该区域已保留原图，请核对。"
        picture = _picture(bounds, page.number, work, doc, "原页含公式的段落")
        block.clear()
        block.update(id=source.source_id, page=page.number, kind="image", inline=[], asset=picture)
        page.issues.append(warning)
        book["issues"].append(warning)
        return True

    book["extraction"]["formulas"] = prepare_math(work, book, fallback=fallback)
    attach_notes(book, pages)
    record(work / "book.json", book)
    record(work / "state.json", {"source_path": str(pdf), "stage": "extracted"})
    build(SimpleNamespace(work=work, output=target, formula_renderer=None, allow_unreviewed=True))
    return len(chapters)
