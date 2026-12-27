"""Native PDF layout. Coordinates are PDF points from the unrotated top left."""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
import re

import pymupdf as fitz
from document import Block, Page, Problem, clean, record, join_text


@dataclass
class Line:
    text: str
    box: list[float]
    size: float
    styles: list[str]
    icons: list[dict] = field(default_factory=list)
    fixed: bool = False
    bullet: bool = False


def classify(page):
    """Do not treat a scan with just a page number as a native page."""
    text = re.sub(r"\s", "", page.get_text())
    area = page.rect.get_area()
    if area <= 0 or max(page.rect) > 20000:
        raise Problem("SIZE", f"第 {page.number+1} 页的尺寸异常。")
    if text:
        bad = len(re.findall(r"[\ufffd\x00\ue000-\uf8ff]", text))
        if bad and bad >= len(text) * .05:
            return "ocr"
        if len(text) < 180:
            images = page.get_image_info()
            if sum(fitz.Rect(i["bbox"]).get_area() for i in images) > .55 * area:
                return "ocr"
            # Vector text can be one compound path or thousands of glyph paths.
            drawings = page.get_cdrawings()
            dense = len(drawings) > 180 or sum(len(d["items"]) for d in drawings) > 600
            if dense:
                return "ocr"
            # A price list or grid of measurements is real searchable content.
            if (drawings or images) and re.fullmatch(r"[-—·\d第页共/]{1,16}", text):
                lines = [r for r in page.get_text("blocks") if r[6] == 0 and r[4].strip()]
                if len(lines) == 1 and len(lines[0][4].strip().splitlines()) == 1:
                    box = fitz.Rect(lines[0][:4]) * page.rotation_matrix
                    if box.y1 <= page.rect.height*.15 or box.y0 >= page.rect.height*.85:
                        return "ocr"
        return "native"
    # A vector outline can be the entire text of a page. No text != blank.
    pix = page.get_pixmap(matrix=fitz.Matrix(1, 1).prescale(800/max(page.rect), 800/max(page.rect)),
                          colorspace=fitz.csGRAY, alpha=False)
    return "blank" if pix.is_unicolor and pix.samples[0] >= 252 else "ocr"


def _read_line(raw) -> Line | None:
    spans = [s for s in raw["spans"] if s["text"].strip()]
    text = clean("".join(s["text"] for s in raw["spans"])).strip()
    if not text or not spans:
        return None
    styles = []
    for name, flag in (("bold", fitz.TEXT_FONT_BOLD), ("italic", fitz.TEXT_FONT_ITALIC)):
        if all(s["flags"] & flag for s in spans):
            styles.append(name)
    fixed = all(s["flags"] & fitz.TEXT_FONT_MONOSPACED or
                re.search(r"Consolas|Courier|Mono", s["font"], re.I) for s in spans)
    if fixed:
        text = clean("".join(s["text"] for s in raw["spans"])).rstrip()
    return Line(text, list(raw["bbox"]), max(s["size"] for s in spans), styles, fixed=fixed)


def _row_rules(paths):
    # Many printed HTML tables draw a thin rectangle per cell below each row.
    # Group only touching runs with the same column boundaries.
    by_y = defaultdict(list)
    for item in paths:
        r = item["rect"]
        if r.height < 1.6 and r.width > 14:
            by_y[round(r.y0, 1)].append((r.x0, r.x1))
    groups = []
    for y, edges in sorted(by_y.items()):
        edges = sorted(set(edges))
        if len(edges) < 2 or any(abs(a[1]-b[0]) > 1 for a, b in zip(edges, edges[1:])):
            continue
        columns = tuple(round(e[0]) for e in edges) + (round(edges[-1][1]),)
        if not groups or groups[-1][0] != columns or y-groups[-1][1][-1] > 150:
            groups.append((columns, []))
        groups[-1][1].append(y)
    for xs, ys in groups:
        if len(ys) >= 2:
            yield xs, [ys[0]-min(ys[1]-ys[0], 36), *ys]


def _table_regions(page, paths):
    if len(paths) > 3000:
        return
    if any(t["rect"].width < 1.5 and t["rect"].height > 12 for t in paths):
        for table in page.find_tables(paths=paths).tables:
            xs = sorted({round(c[i], 2) for c in table.cells for i in (0, 2)})
            ys = sorted({round(c[i], 2) for c in table.cells for i in (1, 3)})
            if 3 <= len(xs) <= 31 and 3 <= len(ys) < 300:
                yield xs, ys
    yield from _row_rules(paths)


def _tables(page, lines, paths):
    used, result = set(), []
    for xs, ys in _table_regions(page, paths):
        cells = defaultdict(str)
        included = set()
        for index, line in enumerate(lines):
            x0, y0, x1, y1 = line.box
            if index in used or not (xs[0]-2 <= x0 < xs[-1] and ys[0] <= (y0+y1)/2 < ys[-1]):
                continue
            col = next(i for i, stop in enumerate(xs[1:]) if x0 < stop)
            row = next(i for i, stop in enumerate(ys[1:]) if (y0+y1)/2 < stop)
            if x1 > xs[col+1]+4:  # unverified merged cell or non-table paragraph
                included.clear()
                break
            cells[row, col] = join_text(cells[row, col], line.text)
            included.add(index)
        if not included or len({col for row, col in cells}) < 2:
            continue
        rows = [[cells[r, c] for c in range(len(xs)-1)] for r in range(len(ys)-1)]
        rows = [row for row in rows if any(row)]
        if len(rows) < 2:
            continue
        used.update(included)
        result.append(Block("table", box=[xs[0], max(ys[0], 0), xs[-1], ys[-1]], rows=rows))
    return result, [line for i, line in enumerate(lines) if i not in used]


def _level(line, size):
    if len(line.text) > 90:
        return 0
    if re.match(r"^第[〇一二三四五六七八九十百千万零两0-9]+[章卷篇部](?:\s|[、：.．]|$)", line.text):
        return 1
    if ("bold" in line.styles and line.size >= size*1.13 and
            re.match(r"^(?:\d+[.、]\s*|第[一二三四五六七八九十百\d]+步[：:])", line.text)):
        return 2
    if line.size >= size*1.32:
        if re.match(r"^[一二三四五六七八九十百]+、", line.text) or line.size >= size*1.77:
            return 1
        return 2
    return 0


def _two_columns(lines, extent, size):
    # A single header or a couple of aligned links are not evidence of columns.
    # Require two repeated text margins and an uninterrupted empty gutter.
    if len(lines) < 6:
        return None
    for fraction in (.5, .48, .52, .46, .54):
        x = extent.width*fraction
        wide = [l for l in lines if l.box[2]-l.box[0] >= 7*size]
        left = [l for l in wide if l.box[2] <= x]
        right = [l for l in wide if l.box[0] >= x]
        if min(len(left), len(right)) < 3:
            continue
        top = max(min(l.box[1] for l in col) for col in (left, right))
        bottom = min(max(l.box[3] for l in col) for col in (left, right))
        if bottom-top < 3*size:
            continue
        body = [l for l in lines if top <= (l.box[1]+l.box[3])/2 <= bottom]
        if any(l.box[0] < x < l.box[2] for l in body):
            continue
        lcol = [l for l in body if l.box[2] <= x]
        rcol = [l for l in body if l.box[0] >= x]
        if min(len(lcol), len(rcol)) < 3:
            continue
        gap = min(l.box[0] for l in rcol)-max(l.box[2] for l in lcol)
        if gap >= size and all(Counter(round(l.box[0]/size) for l in col).most_common(1)[0][1] >= 3
                               for col in (lcol, rcol)):
            return x, top-size*.5, bottom+size*.5
    return None


def _order(item, columns):
    x, y = item.box[:2]
    key = (round(y, 1), x)
    if columns:
        split, top, bottom = columns
        if y < top:
            return (0, *key)
        if y < bottom:
            return (1 if x < split else 2, *key)
        return (3, *key)
    return key


def _drawings(page, paths, lines, occupied, size, issues):
    # Export isolated vector art. Avoid duplicating cell borders, backgrounds
    # and page furniture, especially on PDFs printed from the web.
    if not paths or len(paths) > 1500:
        return []
    extent = page.rect * page.derotation_matrix
    results = []
    for rect in page.cluster_drawings(drawings=paths):
        if min(rect.width, rect.height) < 2*size or rect.get_area() > .8*extent.get_area():
            continue
        if any(rect.intersects(fitz.Rect(t.box)) for t in occupied):
            continue
        if any(rect.contains(fitz.Point(l.box[0], (l.box[1]+l.box[3])/2)) for l in lines):
            issues.append(f"第 {page.number+1} 页的矢量图中可能有文字，图像和可检索文字均已保留。")
        box = (rect + (-2, -2, 2, 2)) & extent
        if not box.is_empty:
            results.append(Block("image", box=list(box)))
    return results


def _row_fragments(lines, pictures, size, columns):
    # Text runs may be emitted out of order for hyperlinks and small references.
    def center(item):
        return (item.box[1]+item.box[3])/2

    rows = []
    for line in sorted(lines, key=center):
        if not rows or abs(center(line)-center(rows[-1][0])) > max(line.size, rows[-1][0].size)*.32:
            rows.append([])
        rows[-1].append(line)
    result = []
    for row in rows:
        row.sort(key=lambda x: x.box[0])
        last = None
        for line in row:
            gap = line.box[0]-last.box[2] if last else None
            crossing = last and columns and last.box[2] <= columns[0] <= line.box[0]
            if last and not crossing and -1 <= gap <= max(line.size, last.size)*2.1:
                last.text = join_text(last.text, line.text)
                last.fixed = last.fixed and line.fixed
                last.size = max(last.size, line.size)
                last.box = list(fitz.Rect(last.box) | fitz.Rect(line.box))
                last.styles = [s for s in last.styles if s in line.styles]
            else:
                result.append(line)
                last = line
            # Inline pictures in the whitespace before this text run.
            x = line.box[0]
            for image in pictures[:]:
                rect = fitz.Rect(image.box)
                if (max(rect.width, rect.height) <= 1.35*size and
                        abs(center(image)-center(line)) <= .6*size and
                        -1 <= x-rect.x1 <= size):
                    last.icons.append({"offset": len(last.text)-len(line.text), "box": image.box})
                    pictures.remove(image)
    return result


def _quote_rules(paths, lines, size, height):
    """Only a short, free-standing rule inside the text margin marks a quotation."""
    if not lines or len(paths) > 400:
        return []
    left = min(line.box[0] for line in lines)
    horizontal = [path["rect"] for path in paths
                  if path["rect"].height < .2*size and path["rect"].width > size]
    rules = []
    for path in paths:
        rect = path["rect"]
        if (len(path["items"]) != 1 or path["items"][0][0] not in ("l", "re")
                or rect.width > .24*size or not .8*size < rect.height < .5*height
                or rect.x0 <= left or (path.get("width") or 0) > .3*size):
            continue
        if any(h.x0-2 <= rect.x1 <= h.x1+2 and rect.y0-2 <= h.y0 <= rect.y1+2 for h in horizontal):
            continue
        rules.append(rect)
    return rules


def _continues(last, line, quote=False):
    size = last.size
    dx = line.box[0] - last.box[0]
    dy = line.box[1] - last.box[3]
    if line.bullet or line.fixed != last.fixed:
        return False
    hanging = bool(re.match(r"^[(（]?\d+[）)、.]\s", last.text))
    if abs(line.size-size) > size*.16 or dx > size*(3.4 if hanging or line.fixed else 1.45) or dx < -size*2.5:
        return False
    if not -size*.4 <= dy <= size*(1.15 if quote else .68):
        return False
    if re.match(r"^(?:[●•▪◆]|[(（]?\d+[）)、.] |[一二三四五六七八九十]+、)", line.text):
        return False
    if re.search(r"[。！？；：!?…][”’）】》]?$", last.text) and last.box[2]+size < line.box[2]:
        return False
    return True


def read_page(page, work=None) -> Page:
    raw = page.get_text("dict", flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)
    lines = [_read_line(l) for b in raw["blocks"] if b["type"] == 0 for l in b["lines"]]
    lines = sorted((l for l in lines if l), key=lambda l: (round(l.box[1], 1), l.box[0]))
    if not lines:
        raise Problem("NO_TEXT", f"第 {page.number+1} 页没有可用的文字层。")
    if work:
        record(work / f"native-{page.number+1}.json", raw)
    sizes = Counter()
    for line in lines:
        sizes[round(line.size, 1)] += len(line.text)
    size = max(sizes.most_common(1)[0][0], .1)
    paths = page.get_drawings()
    tables, lines = _tables(page, lines, paths)
    issues = []
    blocks = tables[:]
    seen = set()
    pictures = []
    background = len(paths) > 1500 or any(
        d["rect"].get_area() > .80*page.rect.get_area() and
        not (len(d["items"]) == 1 and d["items"][0][0] == "re" and d.get("type") == "f")
        for d in paths)
    for image in page.get_image_info():
        box = fitz.Rect(image["bbox"]) & (page.rect * page.derotation_matrix)
        if box.is_empty or tuple(box) in seen:
            continue
        seen.add(tuple(box))
        if box.get_area() > .82 * page.rect.get_area():
            background = True
        else:
            pictures.append(Block("image", box=list(box)))
    if background:
        issues.append(f"第 {page.number+1} 页含大型底图或复杂绘图，已附原页供核对。")
    pictures.extend(_drawings(page, paths, lines, tables+pictures, size, issues))
    columns = _two_columns(lines, page.rect * page.derotation_matrix, size)
    if columns:
        issues.append(f"第 {page.number+1} 页检测到双栏，已先左后右排列，请核对阅读顺序。")
    lines = _row_fragments(lines, pictures, size, columns)
    lines.sort(key=lambda line: _order(line, columns))
    blocks.extend(pictures)
    if "\ufffd" in "".join(l.text for l in lines):
        issues.append(f"第 {page.number+1} 页有未识别字符，请对照原文。")
    last = None
    paragraph = None
    quotes = _quote_rules(paths, lines, size, page.rect.height)
    last_rule = None
    dots = [r["rect"] for r in paths if size*.18 <= r["rect"].width <= size*.52
            and abs(r["rect"].width-r["rect"].height) < size*.12]
    for line in lines:
        line.bullet = len(dots) > 1 and any(0 < line.box[0]-r.x1 < size*1.8 and
                          line.box[1] <= (r.y0+r.y1)/2 <= line.box[3] for r in dots)
        heading = 0 if line.fixed or line.bullet else _level(line, size)
        mid = (line.box[1]+line.box[3])/2
        rule = None if heading or line.fixed or line.bullet else next((
            i for i, rect in enumerate(quotes)
            if rect.y0 <= mid <= rect.y1 and .25*size < line.box[0]-rect.x1 < 2.5*size
        ), None)
        same_block = rule == last_rule
        if not heading and paragraph and same_block and _continues(last, line, rule is not None) and not any(
            last.box[3] <= other.box[1] < line.box[1] for other in tables
        ):
            if line.fixed:
                paragraph.text += "\n"+line.text
            else:
                paragraph.text = join_text(paragraph.text, line.text)
            paragraph.icons.extend({"offset": len(paragraph.text)-len(line.text)+icon["offset"],
                                    "box": icon["box"]} for icon in line.icons)
            paragraph.box = list(fitz.Rect(paragraph.box) | fitz.Rect(line.box))
            paragraph.styles = [s for s in paragraph.styles if s in line.styles or s == "list-marker"]
        else:
            styles = line.styles + (["list-marker"] if line.bullet else [])
            kind = ("verse" if line.fixed else "heading" if heading else
                    "quote" if rule is not None else "paragraph")
            block = Block(kind, line.text, line.box[:], level=heading, styles=styles, icons=line.icons)
            blocks.append(block)
            paragraph = None if heading else block
        last_rule = rule
        last = line
    blocks.sort(key=lambda b: _order(b, columns))
    return Page(page.number+1, "native", blocks, issues, background=background)
