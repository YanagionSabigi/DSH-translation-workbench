"""Generate a non-private mixed PDF with visible Chinese, raster and blank pages."""
from pathlib import Path
import sys
import pymupdf as pdf


def make(path):
    with pdf.open() as doc, pdf.open() as scan:
        p = doc.new_page(width=420, height=600)
        p.insert_text((32, 60), "第一章　春日", fontsize=25, fontname="china-s")
        p.insert_text((32, 116), "河面浮着一层薄雾，远山刚刚苏醒。", fontsize=15, fontname="china-s")
        p.insert_text((32, 155), "雨停了，水珠还挂在枝头。", fontsize=15, fontname="china-s")
        p = scan.new_page(width=420, height=600)
        for y, text in [(55, "第二章　山路"), (116, "沿着山路一直走，就能听到流水的声音。"),
                        (155, "竹林深处有一座小桥。桥下是清澈的河水。"),
                        (194, "远处的山峰被白云遮住了。")]:
            p.insert_text((32, y), text, fontname="china-s", fontsize=24 if y < 60 else 16)
        scanned = doc.new_page(width=420, height=600)
        scanned.insert_image(scanned.rect, stream=p.get_pixmap(matrix=pdf.Matrix(3, 3)).tobytes())
        doc.new_page(width=420, height=600)
        p = doc.new_page(width=420, height=600)
        p.insert_text((32, 80), "第三章　黄昏", fontsize=25, fontname="china-s")
        p.insert_text((32, 135), "天色渐暗，渔船回到了岸边。", fontsize=15, fontname="china-s")
        doc.set_toc([[1, "第一章　春日", 1], [1, "第二章　山路", 2], [1, "第三章　黄昏", 4]])
        doc.save(path, deflate=True)


if __name__ == "__main__":
    make(Path(sys.argv[1]))
