"""Inspect embedded PDF annotations locally, without modifying or rendering a book."""
import json
import sys

import pymupdf as pdf


def quoted(page, note):
    if note.type[1] not in ("Highlight", "Underline", "StrikeOut", "Squiggly"):
        return ""
    points = note.vertices or []
    lines = []
    for start in range(0, min(len(points) - 3, 4 * 12), 4):
        rect = pdf.Quad(points[start:start + 4]).rect
        if not rect.is_empty and not rect.is_infinite:
            lines.append(page.get_textbox(rect).strip())
    return " ".join(lines)[:600]


def inspect(path):
    sample = []
    total = 0
    limited = False
    with pdf.open(path, filetype="pdf") as doc:
        if not doc.is_pdf or doc.needs_pass:
            raise ValueError("Cannot read this PDF")
        for page in doc:
            for note in page.annots() or []:
                if note.type[1] in ("Popup", "Link", "Widget"):
                    continue
                total += 1
                if len(sample) >= 12:
                    continue
                try:
                    quote = quoted(page, note)
                except (ValueError, RuntimeError, TypeError):
                    quote = ""
                sample.append(dict(page=page.number + 1, kind=note.type[1], quote=quote,
                                   comment=(note.info.get("content") or "")[:1000],
                                   reply=bool(note.irt_xref)))
            if total >= 50000:
                limited = page.number + 1 < doc.page_count
                break
        return dict(pages=doc.page_count, total=total, sample=sample, limited=limited)


if __name__ == "__main__":
    print(json.dumps(inspect(sys.argv[1]), ensure_ascii=False))
