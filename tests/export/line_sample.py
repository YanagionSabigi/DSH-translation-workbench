"""Synthetic mixed PDF for explicit local OCR tests. No fonts or books supplied by the user."""
from pathlib import Path
import sys

import pymupdf as pdf


def create(path):
    with pdf.open() as doc:
        for n in range(1, 5):
            page = doc.new_page(width=460, height=300)
            if n == 3:
                continue
            if n == 1:
                for i in range(5):
                    page.insert_text((30, 52+i*30), "The original text layer stays intact. Page 1.", fontsize=16)
                continue
            with pdf.open() as scratch:
                canvas = scratch.new_page(width=460, height=300)
                canvas.insert_text((32, 55), f"TIDE LOG 2026    PAGE {n}", fontsize=24, fontname="hebo")
                canvas.insert_text((32, 105), "海岸观测记录", fontsize=23, fontname="china-s")
                canvas.insert_text((32, 154), "The light is visible from the coast.", fontsize=20)
                canvas.insert_text((32, 204), f"Station {1700+n}   North Bay", fontsize=19)
                page.insert_image(page.rect, pixmap=canvas.get_pixmap(matrix=pdf.Matrix(3, 3), alpha=False))
        doc.save(path, deflate=True)


if __name__ == "__main__":
    create(Path(sys.argv[1]))
