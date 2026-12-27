"""The only adapter that understands the DocVortex middle ZIP format."""
from __future__ import annotations

from html.parser import HTMLParser
import json
import math
import re
from pathlib import Path
from zipfile import ZipFile, BadZipFile

import pymupdf as fitz
from document import Block, Page, Problem, clean


class Table(HTMLParser):
    """Read a small data-only subset. Never copy vendor HTML or attributes into XHTML."""
    def __init__(self):
        super().__init__()
        self.rows = []
        self.cell = None
        self.attrs = {}
        self.unsupported = False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th"):
            if self.cell is not None or not self.rows:
                self.unsupported = True
            self.cell = []
            self.attrs = {"header": True} if tag == "th" else {}
            for key, value in attrs:
                if key in ("rowspan", "colspan"):
                    if not value or not value.isdecimal() or len(value) > 3 or not 1 <= int(value) <= 100:
                        self.unsupported = True
                    else:
                        self.attrs[key] = int(value)
        elif tag == "br" and self.cell is not None:
            self.cell.append("\n")
        elif tag not in ("table", "thead", "tbody", "tfoot", "b", "i", "strong", "em", "span", "p"):
            self.unsupported = True

    def handle_endtag(self, tag):
        if tag in ("th", "td"):
            if self.cell is None or not self.rows:
                self.unsupported = True
                return
            value = clean("".join(self.cell)).strip()
            self.rows[-1].append({"text": value, **self.attrs} if self.attrs else value)
            self.cell = None

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)
        elif data.strip():
            self.unsupported = True

    def read(self, html):
        self.feed(html)
        self.close()
        if self.cell is not None or self.unsupported or not self.rows or not all(self.rows):
            return []
        return self.rows


def _text(node):
    if isinstance(node, str):
        return clean(node)
    if isinstance(node, list):
        return "".join(_text(child) for child in node)
    if isinstance(node, dict):
        text = _text(node.get("content", ""))
        if node.get("type") in ("equation_inline", "inline_equation", "inline_formula"):
            expr = text.strip()
            if expr.startswith(("$", r"\(")):
                return expr
            return r"\(" + expr + r"\)"
        return text
    return ""


def _bbox(page, block):
    coords = block.get("bbox")
    if (not isinstance(coords, list) or len(coords) != 4 or
            any(type(x) not in (float, int) or not math.isfinite(x) or not 0 <= x <= 1 for x in coords)):
        raise Problem("GEOMETRY", "识别结果缺少有效位置，请核对解析版本。")
    x, y, x2, y2 = coords
    rect = fitz.Rect(x*page.rect.width, y*page.rect.height, x2*page.rect.width, y2*page.rect.height)
    if rect.is_empty:
        raise Problem("GEOMETRY", "识别结果存在无效的版面位置。")
    return list(rect * page.derotation_matrix)


def _read_block(result, page, b):
    kind = b["type"]
    box = _bbox(page, b)
    content = b.get("content", [])
    if kind in ("table", "image", "chart", "figure"):
        children = [c for c in content if isinstance(c, dict)]
        body = next((c for c in children if c["type"].endswith("_body")), {})
        caption = " ".join(_text(c) for c in children if c["type"].endswith("_caption")).strip()
        rows = Table().read(_text(body)) if kind == "table" else []
        if rows:
            result.blocks.append(Block("table", caption, box, rows=rows))
        else:
            clip = _bbox(page, body) if body.get("bbox") else box
            result.blocks.append(Block("table-image" if kind == "table" else "image", caption, clip))
            if kind == "table":
                result.issues.append(f"第 {result.number} 页复杂表格保留为原图，请核对。")
        # A caption can sit below a separate body. If a formula in this block
        # cannot render, keep the union, not just the image/table body.
        bounds = fitz.Rect(box)
        bounds.include_rect(fitz.Rect(result.blocks[-1].box))
        for child in children:
            if child["type"].endswith(("_body", "_caption")):
                if child.get("bbox"):
                    bounds.include_rect(fitz.Rect(_bbox(page, child)))
                elif child["type"].endswith("_caption") and _text(child).strip():
                    bounds = page.rect * page.derotation_matrix
        result.blocks[-1].fallback_box = list(bounds)
        for child in children:
            if not child["type"].endswith(("_body", "_caption")) and _text(child).strip():
                child_box = _bbox(page, child) if child.get("bbox") else box
                result.blocks.append(Block("paragraph", _text(child).strip(), child_box))
    elif kind in ("interline_equation", "equation", "formula", "equation_interline", "equation_block"):
        expr = (_text(content).strip() or _text(b.get("latex", "")).strip())
        for left,right in ((r"\[",r"\]"),(r"\(",r"\)"),("$$","$$"),("$","$")):
            if expr.startswith(left) and expr.endswith(right):
                expr = expr[len(left):-len(right)].strip()
                break
        if not expr:
            result.issues.append(f"第 {result.number} 页公式缺少可用源码，已保留原图，请核对。")
        result.blocks.append(Block("formula", r"\[" + expr + r"\]" if expr else "", box))
    elif kind in ("list", "reference_list") and isinstance(content, list):
        for child in content:
            text = _text(child).strip()
            if text:
                result.blocks.append(Block("paragraph", text, box))
    else:
        text = _text(content).strip()
        if kind in ("paragraph_title", "title", "heading") and text:
            major = re.match(r"^(?:[一二三四五六七八九十百]+、|第[一二三四五六七八九十百零〇\d]+[章卷篇部])", text)
            level = 1 if b.get("level") == 1 or major else 2
            result.blocks.append(Block("heading", text, box, level))
        elif text:
            result.blocks.append(Block("verse" if kind == "code" else "paragraph", text, box,
                                       is_footnote=kind in ("footnote", "page_footnote", "page_footnote_text")))
        else:
            result.blocks.append(Block("image", box=box))
            result.issues.append(f"第 {result.number} 页有未识别内容，保留该区域图片。")


def read_bundle(path: Path, selected: list[int], source: Path, *, keep_empty=False):
    """The OCR input contains just the selected pages in order, starting at zero."""
    try:
        with ZipFile(path) as z:
            entries = [f for f in z.infolist() if f.filename == "middle_json.json"]
            if len(entries) != 1 or entries[0].file_size > 40*1024*1024:
                raise Problem("DELIVERY", "识别包中没有唯一可用的版面文件。")
            data = json.loads(z.read(entries[0]))
        if data.get("schema") != "docvortex.middle" or data.get("schema_version") != "2.0":
            raise Problem("SCHEMA", "本地识别器的输出版本不受支持。")
        pages = data["pages"]
        if (len(pages) != len(selected) or any(type(p["page_idx"]) is not int for p in pages) or
                sorted(p["page_idx"] for p in pages) != list(range(len(selected)))):
            raise Problem("COVERAGE", "识别器返回的页码和请求不一致。")
        output = []
        with fitz.open(source) as doc:
            for entry in sorted(pages, key=lambda v: v["page_idx"]):
                number = selected[entry["page_idx"]]
                page = Page(number, "ocr", [], [])
                blocks = entry["blocks"]
                if not isinstance(blocks, list):
                    raise Problem("DELIVERY", f"第 {number} 页返回的版面格式不正确。")
                for b in blocks:
                    _read_block(page, doc[number-1], b)
                if keep_empty and not blocks:
                    # Do not infer a blank leaf. Preserve the complete visible area
                    # only when this exact physical page has an explicit empty list.
                    pdf_page = doc[number-1]
                    box = list(pdf_page.rect * pdf_page.derotation_matrix)
                    page.preserved_scan = True
                    page.issues = [f"第 {number} 页没有识别结果，已整页保留原图，请核对。"]
                    page.blocks.append(Block("image", f"原 PDF 第 {number} 页 · 仅保留原图", box))
                if not page.blocks:
                    raise Problem("COVERAGE", f"第 {number} 页有可见内容，识别器未返回任何文字或图像。"
                                  + ("若是空白夹页，可在重新选页后勾选保留原图。" if not blocks else ""))
                # Correct out-of-order table footnotes only when the page
                # really is a single column. Work in displayed coordinates.
                visible = [(fitz.Rect(b.box)*doc[number-1].rotation_matrix, b) for b in page.blocks]
                left = max(rect.x0 for rect, _ in visible)
                right = min(rect.x1 for rect, _ in visible)
                if left < right:
                    page.blocks = [b for rect, b in sorted(visible, key=lambda item: item[0].y0)]
                output.append(page)
        return output
    except (BadZipFile, ValueError, KeyError, TypeError, AttributeError, IndexError) as exc:
        raise Problem("DELIVERY", "识别包损坏或格式不兼容，请检查解析器。") from exc
