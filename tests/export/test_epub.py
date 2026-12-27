"""End-to-end acceptance through the public file interface."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[2]
CLI = ROOT / "workers" / "pdf_epub.py"
NS = {"x": "http://www.w3.org/1999/xhtml", "dc": "http://purl.org/dc/elements/1.1/"}


def fixture(path):
    with pdf.open() as doc:
        first = doc.new_page(width=410, height=560)
        first.insert_text((38, 57), "第一章　河流", fontsize=21, fontname="china-s")
        first.insert_text((38, 110), "清晨，雾气从水面慢慢升起。", fontsize=13, fontname="china-s")
        first.insert_text((38, 160), "A < B & 1.25  https://example.org/a.b", fontsize=12)
        last = doc.new_page(width=410, height=560)
        last.insert_text((38, 57), "第二章　山林", fontsize=21, fontname="china-s")
        last.insert_text((38, 110), "竹叶落在石阶上。", fontsize=13, fontname="china-s")
        doc.set_toc([[1, "河流", 1], [1, "山林", 2]])
        doc.save(path)


class FileExport(unittest.TestCase):
    def setUp(self):
        folder = ROOT / ".local" / "tmp"
        folder.mkdir(exist_ok=True, parents=True)
        tmp = tempfile.TemporaryDirectory(dir=folder, prefix="中文 书籍-")
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        self.source = self.work / "江南 札记.pdf"
        fixture(self.source)
        self.out = self.work / "中文 读本.epub"

    def convert(self, *options):
        return subprocess.run([sys.executable, "-E", "-P", "-B", "-X", "utf8", str(CLI),
                               str(self.source), "--output", str(self.out), *options],
                              capture_output=True, encoding="utf-8", timeout=60)

    def test_reviewable_ranges_reflow_pictures_and_table(self):
        with pdf.open() as doc:
            p = doc.new_page(width=420, height=610)
            p.insert_text((35, 40), "第一章　初春", fontsize=22, fontname="china-s")
            p.insert_text((35, 88), "清晨，薄雾散去，透过窗户可以看到", fontsize=13, fontname="china-s")
            p.insert_text((35, 107), "成群的燕子。", fontsize=13, fontname="china-s")
            p.insert_text((35, 143), "江边有两座桥。", fontsize=13, fontname="china-s")
            for x in [35, 175, 315]:
                p.draw_line((x, 164), (x, 244))
            for y in [164, 204, 244]:
                p.draw_line((35, y), (315, y))
            for i, word in enumerate(["名称", "高度", "石桥", "三米"]):
                p.insert_text((45+140*(i % 2), 191+40*(i // 2)), word, fontsize=13, fontname="china-s")
            pix = pdf.Pixmap(pdf.csRGB, pdf.IRect(0, 0, 180, 75), False)
            pix.clear_with(130)
            p.insert_image(pdf.Rect(35, 285, 215, 360), pixmap=pix)
            last = doc.new_page(width=420, height=610)
            last.insert_text((38, 110), "另一个故事。", fontsize=13, fontname="china-s")
            doc.save(self.work / "挑选页码.pdf")
        self.source = self.work / "挑选页码.pdf"
        result = self.convert("--pages", "1")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        with ZipFile(self.out) as epub:
            bodies = [ET.fromstring(epub.read(n)) for n in epub.namelist()
                      if n.endswith(".xhtml") and not n.endswith(("nav.xhtml", "contents.xhtml"))]
            self.assertEqual(len(bodies), 1)
            body = bodies[0]
            self.assertNotIn("另一个故事", "".join(body.itertext()))
            paras = ["".join(p.itertext()) for p in body.findall(".//x:p", NS)]
            self.assertIn("清晨，薄雾散去，透过窗户可以看到成群的燕子。", paras)
            self.assertIn("江边有两座桥。", paras)
            self.assertEqual(["".join(row.itertext()) for row in body.findall(".//x:tr", NS)],
                             ["名称高度", "石桥三米"])
            images = body.findall(".//x:img", NS)
            self.assertEqual(len(images), 1)
            self.assertIn("EPUB/" + images[0].attrib["src"], epub.namelist())

    def test_blank_and_image_pages_never_disappear(self):
        self.source = self.work / "混排.pdf"
        with pdf.open() as doc:
            p = doc.new_page()
            p.insert_text((45, 105), "开头有正文。", fontname="china-s")
            doc.new_page()
            p = doc.new_page()
            p.draw_circle((100, 100), 25, fill=(0, 0, 0))
            doc.save(self.source)
        check = subprocess.run([sys.executable, "-E", "-P", "-B", "-X", "utf8", str(CLI),
                                str(self.source), "--inspect", "--json"],
                               capture_output=True, encoding="utf-8", timeout=30)
        self.assertEqual(check.returncode, 0, check.stdout + check.stderr)
        self.assertEqual(json.loads(check.stdout.splitlines()[-1])["routes"], ["native", "blank", "ocr"])
        result = self.convert("--mode", "text", "--json")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stdout.splitlines()[-1])["code"], "NEEDS_OCR")
        self.assertFalse(self.out.exists())
        result = self.convert("--pages", "1-2", "--json")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        data = json.loads(result.stdout.splitlines()[-1])
        self.assertEqual(data["pages"], 2)
        self.assertEqual(data["blank"], 1)
        self.assertEqual(data["ocr"], 0)
        self.assertFalse(data["reviewed"])

    def test_bad_input_unknown_range_and_existing_destination(self):
        self.assertNotEqual(self.convert("--pages", "2-4").returncode, 0)
        self.assertFalse(self.out.exists())
        self.source = self.work / "损坏.pdf"
        self.source.write_bytes(b"truncated")
        result = self.convert("--json")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stdout.splitlines()[-1])["code"], "INPUT")
        self.assertFalse(self.out.exists())
        self.source = self.work / "江南 札记.pdf"
        self.out.write_bytes(b"existing")
        result = self.convert("--json")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.out.read_bytes(), b"existing")

    def test_wide_tables_retain_their_text_and_narrow_screen_labels(self):
        self.source = self.work / "记录.pdf"
        with pdf.open() as doc:
            p = doc.new_page(width=500, height=580)
            for x in range(30, 471, 88):
                p.draw_line((x, 80), (x, 170))
            for y in (80, 110, 140, 170):
                p.draw_line((30, y), (470, y))
            for i, row in enumerate((["河流", "月份", "气温", "水位", "天气"],
                                     ["钱塘江", "五月", "二十度", "低", "晴"], ["湘江", "六月", "廿八度", "中", "阴"])):
                for j, value in enumerate(row):
                    p.insert_text((36+88*j, 100+30*i), value, fontsize=12, fontname="china-s")
            doc.save(self.source)
        result = self.convert()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        with ZipFile(self.out) as epub:
            chapter = next(n for n in epub.namelist()
                           if n.endswith(".xhtml") and not n.endswith(("nav.xhtml", "contents.xhtml")))
            tree = ET.fromstring(epub.read(chapter))
            records = tree.findall(".//x:dl", NS)
            self.assertEqual(len(records), 2)
            self.assertEqual([t.text for t in records[0].findall("x:dt", NS)], ["河流","月份","气温","水位","天气"])
            self.assertEqual([t.text for t in records[1].findall("x:dd", NS)], ["湘江","六月","廿八度","中","阴"])

    def test_desktop_input_repeated_use_never_replaces_previous_work(self):
        first = self.work / "江南 札记（待校对）.epub"
        first.write_bytes(b"keep original")
        second = self.work / "江南 札记（待校对）-2.epub"
        result = subprocess.run([sys.executable, "-E", "-P", "-B", "-X", "utf8", str(CLI),
                                 "--desktop", str(self.source)], encoding="utf-8", capture_output=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(first.read_bytes(), b"keep original")
        self.assertTrue(second.is_file())
        self.assertIn("待校对", result.stdout)

    def test_two_columns_follow_reading_order_even_with_tight_gutter(self):
        self.source = self.work / "双栏.pdf"
        with pdf.open() as doc:
            p = doc.new_page(width=510, height=630)
            p.insert_text((34, 45), "第一章　白鹭归来", fontsize=23, fontname="china-s")
            for i, count in enumerate("一二三四"):
                for x, side in [(35, "左"), (265, "右")]:
                    p.insert_text((x, 110+i*24), f"{side}栏第{count}行水面上还有几只飞鸟正在盘旋。",
                                  fontsize=11, fontname="china-s")
            doc.save(self.source)
        result = self.convert()
        self.assertEqual(result.returncode, 0, result.stderr)
        with ZipFile(self.out) as epub:
            chapter = next(n for n in epub.namelist()
                           if n.endswith(".xhtml") and not n.endswith(("nav.xhtml", "contents.xhtml")))
            body = "".join(ET.fromstring(epub.read(chapter)).itertext())
            self.assertLess(body.index("白鹭归来"), body.index("左栏第一行"))
            self.assertLess(body.index("左栏第四行"), body.index("右栏第一行"))
            self.assertLess(body.index("右栏第一行"), body.index("右栏第四行"))

    def test_a_vector_figure_survives_a_page_with_text(self):
        self.source = self.work / "示意图.pdf"
        with pdf.open() as doc:
            p = doc.new_page(width=390, height=580)
            p.insert_text((24, 45), "树木和种子", fontsize=22, fontname="china-s")
            p.draw_circle((120, 150), 50, fill=(.2, .6, .4))
            p.draw_line((120, 150), (120, 245), width=4)
            p.insert_text((24, 270), "图一　春天的树。", fontsize=13, fontname="china-s")
            doc.save(self.source)
        result = self.convert("--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout.splitlines()[-1])["images"], 1)
        with ZipFile(self.out) as epub:
            self.assertEqual(len([n for n in epub.namelist() if n.endswith(".png")]), 1)

    def test_keep_code_lines_and_drawing_bullets_and_join_hanging_indent(self):
        self.source = self.work / "不同段落.pdf"
        with pdf.open() as doc:
            p = doc.new_page(width=390, height=580)
            for y, text in [(60, "春天到了。"), (78, "花儿开了。"), (96, "燕子飞回。")]:
                p.draw_circle((39, y-4), 2, fill=(0, 0, 0))
                p.insert_text((55, y), text, fontsize=12, fontname="china-s")
            for y, text in [(183, "print(1)"), (201, "print(2)"), (219, "print(3)")]:
                p.insert_text((38, y), text, fontsize=12, fontname="cour")
            p.insert_text((38, 300), "1. 清晨的山路虽然很远", fontsize=12, fontname="china-s")
            p.insert_text((59, 318), "但是沿途风景很美。", fontsize=12, fontname="china-s")
            doc.set_metadata({"title": "这里是一个被截断的题目...只剩结尾"})
            doc.save(self.source)
        result = self.convert()
        self.assertEqual(result.returncode, 0, result.stderr)
        with ZipFile(self.out) as epub:
            chapter = next(n for n in epub.namelist()
                           if n.endswith(".xhtml") and not n.endswith(("nav.xhtml", "contents.xhtml")))
            body = ET.fromstring(epub.read(chapter))
            paras = ["".join(p.itertext()) for p in body.findall(".//x:p", NS)]
            self.assertIn("春天到了。", paras)
            self.assertIn("花儿开了。", paras)
            self.assertIn("燕子飞回。", paras)
            self.assertIn("print(1)\nprint(2)\nprint(3)", paras)
            self.assertIn("1. 清晨的山路虽然很远但是沿途风景很美。", paras)
        from subprocess import check_output
        raw = check_output([sys.executable, "-E", "-P", "-B", "-X", "utf8", str(CLI),
                            str(self.source), "--inspect", "--json"],encoding="utf-8")
        self.assertFalse(json.loads(raw.splitlines()[-1])["title"])

    def test_inline_icon_and_link_are_inside_the_same_sentence(self):
        self.source = self.work / "跨片段.pdf"
        with pdf.open() as doc:
            p = doc.new_page(width=410, height=520)
            p.insert_text((30, 55), "表格详见", fontsize=12, fontname="china-s")
            pix = pdf.Pixmap(pdf.csRGB, pdf.IRect(0, 0, 10, 10), False)
            pix.clear_with(120)
            p.insert_image(pdf.Rect(79, 46, 88, 55), pixmap=pix)
            p.insert_text((91, 55), "https://example.org/table", fontsize=12)
            p.insert_text((30, 75), "附表中的数值来自测量。", fontsize=12, fontname="china-s")
            doc.save(self.source)
        result = self.convert()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        with ZipFile(self.out) as epub:
            chapter = next(n for n in epub.namelist()
                           if n.endswith(".xhtml") and not n.endswith(("nav.xhtml", "contents.xhtml")))
            body = ET.fromstring(epub.read(chapter))
            para = body.find(".//x:p", NS)
            self.assertIn("表格详见", "".join(para.itertext()))
            self.assertIn("https://example.org/table", "".join(para.itertext()))
            self.assertIsNotNone(para.find("x:img", NS))

    def test_readable_chinese_without_ocr(self):
        original = hashlib.sha256(self.source.read_bytes()).hexdigest()
        result = self.convert("--title", "山川 & 草木", "--author", "林溪")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).hexdigest(), original)
        with ZipFile(self.out) as epub:
            self.assertEqual(epub.namelist()[0], "mimetype")
            self.assertEqual(epub.getinfo("mimetype").compress_type, 0)
            self.assertEqual(epub.read("mimetype"), b"application/epub+zip")
            meta = ET.fromstring(epub.read("EPUB/package.opf"))
            self.assertEqual(meta.findtext(".//dc:title", namespaces=NS), "山川 & 草木")
            self.assertEqual(meta.findtext(".//dc:creator", namespaces=NS), "林溪")
            self.assertEqual(meta.findtext(".//dc:language", namespaces=NS), "zh-CN")
            toc = ET.fromstring(epub.read("EPUB/nav.xhtml"))
            links = toc.findall(".//x:nav/x:ol/x:li/x:a", NS)
            self.assertEqual([a.text for a in links], ["河流", "山林"])
            texts = []
            for link in links:
                path = "EPUB/" + link.attrib["href"].split("#")[0]
                body = ET.fromstring(epub.read(path))
                texts.append("".join(body.itertext()))
            self.assertIn("清晨，雾气从水面慢慢升起。", texts[0])
            self.assertIn("A < B & 1.25", texts[0])
            self.assertIn("https://example.org/a.b", texts[0])
            self.assertIn("竹叶落在石阶上。", texts[1])
            self.assertNotIn("竹叶", texts[0])


if __name__ == "__main__":
    unittest.main()
