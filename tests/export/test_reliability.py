"""Regression checks for mixed native layers, interruptions and output integrity."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "workers"))
from pipeline import convert, inspect_pdf


class Reliability(unittest.TestCase):
    def setUp(self):
        folder = ROOT / ".local" / "tmp"
        folder.mkdir(exist_ok=True, parents=True)
        tmp = tempfile.TemporaryDirectory(dir=folder)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.source = self.root / "原稿.pdf"
        self.target = self.root / "test.epub"
        self.job = self.root / "work"

    def run_worker(self):
        return convert(self.source, self.target, self.job, title="游记", author="",
                       spec="all", mode="auto", recognizer=None, notify=lambda *args: None)

    def chapter(self):
        with ZipFile(self.target) as book:
            name = next(n for n in book.namelist() if n.endswith(".xhtml") and
                        not n.endswith(("contents.xhtml", "nav.xhtml")))
            return fromstring(book.read(name))

    def test_outlined_body_and_native_folio_require_ocr(self):
        with pdf.open() as doc:
            page = doc.new_page(width=420, height=600)
            page.insert_text((202, 575), "19", fontsize=11)
            shape = page.new_shape()
            for y in range(60, 486, 18):
                for x in range(35, 366, 14):
                    shape.draw_rect((x, y, x+10, y+11))
                    shape.draw_line((x, y+4), (x+10, y+4))
            shape.finish(width=.85)
            shape.commit()
            doc.save(self.source)
        self.assertEqual(inspect_pdf(self.source, lambda *args: None)["routes"], ["ocr"])

    def test_diagram_with_text_label_keeps_both(self):
        with pdf.open() as doc:
            page = doc.new_page(width=350, height=560)
            page.insert_text((38, 54), "春日游园", fontname="china-s", fontsize=15)
            page.draw_circle((130, 150), 55, fill=(.6, .9, .8))
            page.insert_text((115, 151), "湖心", fontname="china-s", fontsize=13)
            doc.save(self.source)
        result = self.run_worker()
        self.assertEqual(result["images"], 1)
        chapter = self.chapter()
        self.assertIn("湖心", "".join(chapter.itertext()))
        self.assertIsNotNone(chapter.find(".//{http://www.w3.org/1999/xhtml}img"))

    def test_an_already_searchable_scan_retains_the_background_for_comparison(self):
        with pdf.open() as doc:
            page = doc.new_page(width=420, height=600)
            pix = pdf.Pixmap(pdf.csRGB, pdf.IRect(0, 0, 210, 300), False)
            pix.clear_with(218)
            page.insert_image(page.rect, pixmap=pix)
            for n in range(14):
                page.insert_text((24, 48+n*24), "原本就可以搜索的文字层也应当保留底图。", fontname="china-s", fontsize=12)
            doc.save(self.source)
        result = self.run_worker()
        self.assertEqual((result["native"], result["ocr"], result["proofs"]), (1, 0, 1))
        self.assertGreater(result["issueCount"], 0)
        with ZipFile(self.target) as book:
            self.assertIn("EPUB/page-1.xhtml", book.namelist())

    def test_plain_print_background_is_not_a_facsimile(self):
        with pdf.open() as doc:
            page = doc.new_page()
            page.draw_rect(page.rect, color=None, fill=(.99, .99, .99))
            page.insert_text((40, 60), "这份材料可以直接提取。", fontname="china-s")
            doc.save(self.source)
        self.assertEqual(self.run_worker()["proofs"], 0)

    def test_all_numeric_grid_is_not_a_page_number_on_an_outline_scan(self):
        with pdf.open() as doc:
            page = doc.new_page(width=420, height=600)
            for x in [40, 140, 240, 340]:
                page.draw_line((x, 100), (x, 220))
            for y in [100, 140, 180, 220]:
                page.draw_line((40, y), (340, y))
            for i in range(9):
                page.insert_text((52+(i%3)*100, 123+(i//3)*40), str(1000+i))
            doc.save(self.source)
        self.assertEqual(inspect_pdf(self.source,lambda *args: None)["routes"], ["native"])
        result = self.run_worker()
        self.assertEqual((result["tables"],result["ocr"]), (1,0))
        self.assertIn("1008", "".join(self.chapter().itertext()))

    def test_four_digits_in_a_grid_at_the_top_are_content(self):
        # Within the length and position limits for a folio, but in multiple cells.
        with pdf.open() as doc:
            page = doc.new_page(width=300, height=600)
            for x in (42, 122, 202):
                page.draw_line((x, 10), (x, 80))
            for y in (10, 45, 80):
                page.draw_line((42, y), (202, y))
            for i in range(4):
                page.insert_text((52+(i%2)*80, 32+(i//2)*35), str(i+1))
            doc.save(self.source)
        self.assertEqual(inspect_pdf(self.source, lambda *args: None)["routes"], ["native"])
        result = self.run_worker()
        self.assertEqual((result["tables"], result["ocr"]), (1, 0))
        cells = self.chapter().findall(".//{http://www.w3.org/1999/xhtml}td")
        self.assertEqual(["".join(cell.itertext()) for cell in cells], ["1", "2", "3", "4"])

    def test_code_preserves_space_indentation(self):
        with pdf.open() as doc:
            page = doc.new_page()
            page.insert_text((53, 80), "if ready:", fontname="cour", fontsize=12)
            page.insert_text((53, 98), "    publish()", fontname="cour", fontsize=12)
            doc.save(self.source)
        self.run_worker()
        self.assertIn("if ready:\n    publish()", "".join(self.chapter().itertext()))

    def test_shortened_attachment_name_is_not_an_attributed_quote(self):
        with pdf.open() as doc:
            page = doc.new_page()
            for y, text in [(55, "你说："), (100, "早春游记（规划稿）…"), (135, "PDF"),
                            (185, "她写道："), (225, "站在河岸等春天。")]:
                page.insert_text((40, y), text, fontsize=12, fontname="china-s")
            doc.save(self.source)
        self.run_worker()
        chapter = self.chapter()
        quotes = chapter.findall(".//{http://www.w3.org/1999/xhtml}blockquote")
        self.assertEqual(["".join(q.itertext()) for q in quotes], ["站在河岸等春天。"])

    def test_failed_copy_publishes_neither_partial_file_nor_success(self):
        with pdf.open() as doc:
            page = doc.new_page()
            page.insert_text((20, 40), "一行文字", fontname="china-s")
            doc.save(self.source)

        import shutil
        real_copy = shutil.copyfileobj
        def fail_copy(src, dst, *args, **kwargs):
            if str(getattr(src, "name", "")).endswith("draft.epub"):
                dst.write(src.read(64))
                raise OSError("no space")
            return real_copy(src, dst, *args, **kwargs)

        with patch("pipeline.shutil.copyfileobj", side_effect=fail_copy):
            with self.assertRaises(OSError):
                self.run_worker()
        self.assertFalse(self.target.exists())
        self.assertFalse((self.job/"summary.json").exists())
        self.assertTrue((self.job/"raw.json").exists())

    def test_destination_created_during_copy_is_never_replaced(self):
        with pdf.open() as doc:
            page = doc.new_page()
            page.insert_text((20, 40), "不会覆盖已有的图书", fontname="china-s")
            doc.save(self.source)
        import shutil
        real_copy = shutil.copyfileobj
        def intervening_copy(src, dst, *args, **kwargs):
            real_copy(src, dst, *args, **kwargs)
            if str(getattr(src, "name", "")).endswith("draft.epub"):
                with self.target.open("xb") as previous:
                    previous.write(b"original")
        with patch("pipeline.shutil.copyfileobj", side_effect=intervening_copy):
            with self.assertRaises(FileExistsError):
                self.run_worker()
        self.assertEqual(self.target.read_bytes(), b"original")
        self.assertFalse((self.job/"summary.json").exists())


if __name__ == "__main__":
    unittest.main()
