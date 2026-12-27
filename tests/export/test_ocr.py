"""External OCR delivery is checked at the page boundary, independently of EPUB."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from zipfile import ZipFile

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "workers"))
from document import Block, Page, Problem
from pipeline import convert


class Substitute:
    def __init__(self, numbers):
        self.seen = []
        self.numbers = numbers

    def recognize(self, source, pages, work):
        self.seen = pages
        return [Page(n, "other-engine", [Block("paragraph", "纸页上的山水。")]) for n in self.numbers]


class Adapter(unittest.TestCase):
    def setUp(self):
        folder = ROOT / ".local" / "tmp"
        folder.mkdir(parents=True, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=folder)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.source = self.root / "电子与扫描.pdf"
        with pdf.open() as doc:
            p = doc.new_page(width=420, height=600)
            p.insert_text((30, 80), "首段来自文字层。", fontname="china-s")
            p = doc.new_page(width=420, height=600)
            p.draw_rect((45, 50, 200, 225), fill=(.3, .3, .3))
            doc.save(self.source)
        self.out = self.root / "成品.epub"

    def run_conversion(self, other):
        return convert(self.source, self.out, self.root / "run", title="江南", author="",
                       spec="all", mode="auto", recognizer=other, notify=lambda *a: None)

    def test_raster_proof_is_local_bidirectional_and_only_for_ocr_pages(self):
        from xml.etree import ElementTree as ET
        job = self.run_conversion(Substitute([2]))
        self.assertEqual(job["proofs"], 1)
        with ZipFile(self.out) as z:
            ns = {"x": "http://www.w3.org/1999/xhtml", "o": "http://www.idpf.org/2007/opf"}
            root = ET.fromstring(z.read("EPUB/package.opf"))
            index = {item.get("id"): item.get("href") for item in root.findall(".//o:item", ns)}
            extras = [index[i.get("idref")] for i in root.findall(".//o:itemref", ns) if i.get("linear") == "no"]
            self.assertEqual(len(extras), 1)
            proof = ET.fromstring(z.read("EPUB/"+extras[0]))
            picture = proof.find(".//x:img", ns)
            self.assertIn("第 2 页", picture.get("alt"))
            self.assertTrue(z.read("EPUB/"+picture.get("src")).startswith(b"\x89PNG"))
            chapter, anchor = proof.find(".//x:a", ns).get("href").split("#")
            body = ET.fromstring(z.read("EPUB/"+chapter))
            link = body.find(f".//x:a[@id='{anchor}']", ns)
            self.assertEqual(link.get("href"), extras[0])
            self.assertIn("纸页上的山水。", "".join(body.itertext()))

    def test_restore_single_column_order_without_flattening_table_notes(self):
        from ocr.middle import read_bundle
        path = self.root / "unordered.zip"
        def line(value, y, kind="text"):
            return {"type": kind, "bbox": [.06, y, .72, y+.05], "content": value}

        data = {"schema": "docvortex.middle", "schema_version": "2.0",
                "pages": [{"page_idx": 0, "blocks": [
                    line("丙", .8), line("甲", .06),
                    {"type": "table", "bbox": [.1, .2, .9, .45], "content": [
                        {"type": "table_body", "content": "<table><tr><td>测试</td></tr></table>"},
                        line("乙", .6, "table_footnote"), line("丁", .9, "table_footnote")]}]}]}
        with ZipFile(path, "w") as z:
            z.writestr("middle_json.json", json.dumps(data))
        page = read_bundle(path, [2], self.source)[0]
        self.assertEqual([b.text for b in page.blocks], ["甲", "", "乙", "丙", "丁"])
        self.assertGreater(page.blocks[-1].box[1], page.blocks[1].box[3])

    def test_blank_delivery_is_not_a_successful_ocr_job(self):
        class NoContent:
            def recognize(self, *args):
                return [Page(2, "other", [Block("paragraph", "  ")])]
        with self.assertRaisesRegex(Problem, "内容|空白"):
            self.run_conversion(NoContent())
        self.assertFalse(self.out.exists())

    def test_text_pages_do_not_instantiate_a_configured_engine(self):
        result = convert(self.source, self.out, self.root / "test", title="原文", author="",
                         spec="1", mode="auto", recognizer=None, notify=lambda *args: None,
                         provider=lambda: self.fail("must not import OCR on native pages"))
        self.assertEqual((result["pages"], result["proofs"]), (1, 0))

    def test_matching_bookmark_does_not_swallow_figure_or_table(self):
        from xml.etree import ElementTree as ET
        self.source = self.root / "同名题注.pdf"
        with pdf.open() as doc:
            page = doc.new_page(width=400, height=550)
            page.draw_circle((130, 135), 35, fill=(0, 0, 0))
            doc.set_toc([[1, "第一章", 1], [2, "水温记录", 1]])
            doc.save(self.source)

        class Captions:
            def recognize(self, *args):
                return [Page(1, "other", [
                    Block("paragraph", "水温记录"),
                    Block("image", "水温记录", [90, 95, 170, 176]),
                    Block("table", "水温记录", [56, 220, 315, 370], rows=[["季节", "水温"], ["夏", "二十四度"]]),
                ])]

        result = self.run_conversion(Captions())
        self.assertEqual((result["tables"], result["images"]), (1, 1))
        with ZipFile(self.out) as z:
            ns = {"x": "http://www.w3.org/1999/xhtml"}
            root = ET.fromstring(z.read("EPUB/nav.xhtml"))
            chapter = root.find(".//x:nav/x:ol/x:li/x:a", ns).get("href").split("#")[0]
            body = ET.fromstring(z.read("EPUB/"+chapter))
            self.assertIsNotNone(body.find(".//x:h2", ns))
            self.assertIsNotNone(body.find(".//x:figure/x:img", ns))
            table = body.find(".//x:table", ns)
            self.assertIsNotNone(table)
            self.assertIn("二十四度", "".join(table.itertext()))

    def test_substitute_only_receives_selected_non_native_page(self):
        other = Substitute([2])
        loaded = "ocr.mineru" in sys.modules
        result = self.run_conversion(other)
        self.assertEqual(other.seen, [2])
        self.assertEqual(result["ocr"], 1)
        self.assertEqual(loaded, "ocr.mineru" in sys.modules)
        with ZipFile(self.out) as z:
            text = "".join(z.read(n).decode() for n in z.namelist() if n.endswith(".xhtml"))
            self.assertIn("首段来自文字层。", text)
            self.assertIn("纸页上的山水。", text)

    def test_wrong_missing_or_duplicate_page_blocks_output(self):
        for i, numbers in enumerate([[], [1], [2, 2], [3]]):
            with self.subTest(numbers=numbers), self.assertRaises(Problem) as error:
                convert(self.source, self.out, self.root / str(i), title="江南", author="",
                        spec="all", mode="auto", recognizer=Substitute(numbers), notify=lambda *a: None)
            self.assertEqual(error.exception.code, "COVERAGE")
            self.assertFalse(self.out.exists())

    def test_local_delivery_never_injects_markup_and_remaps_pages(self):
        from ocr.middle import read_bundle
        delivery = self.root / "local-result.zip"
        html = '<table><tr><td>甲</td><td>乙</td></tr><tr><td colspan="2">1 &lt; 3</td></tr></table>'
        data = {"schema": "docvortex.middle", "schema_version": "2.0",
                "pages": [{"page_idx": 0, "blocks": [
                    {"type": "paragraph_title", "bbox": [0, 0, 1, .2],
                     "content": [{"type": "text", "content": "湖水"}]},
                    {"type": "table", "bbox": [.1, .2, .9, .9], "content": [
                        {"type": "table_caption", "content": [{"type": "text", "content": "表一"}]},
                        {"type": "table_body", "content": html},
                        {"type": "table_footnote", "content": [{"type": "text", "content": "<script>"}]},
                    ]}
                ]}]}
        with ZipFile(delivery, "w") as z:
            z.writestr("middle_json.json", json.dumps(data))
        result = read_bundle(delivery, [2], self.source)
        self.assertEqual([p.number for p in result], [2])
        self.assertEqual([b.kind for b in result[0].blocks], ["heading", "table", "paragraph"])
        table = result[0].blocks[1]
        self.assertEqual(table.text, "表一")
        self.assertEqual(table.rows[0], ["甲", "乙"])
        self.assertEqual(table.rows[1][0], {"text": "1 < 3", "colspan": 2})
        self.assertEqual(result[0].blocks[-1].text, "<script>")
        with self.assertRaises(Problem):
            read_bundle(delivery, [1, 2], self.source)
        data["schema_version"] = "9"
        with ZipFile(delivery, "w") as z:
            z.writestr("middle_json.json", json.dumps(data))
        with self.assertRaises(Problem):
            read_bundle(delivery, [2], self.source)


if __name__ == "__main__":
    unittest.main()
