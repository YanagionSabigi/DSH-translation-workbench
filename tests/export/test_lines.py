"""Offline tests for line-based OCR. No real executable, shell, model or account is used."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import os
import sys
import unittest

import pymupdf as pdf

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"workers"))
from document import Problem
from ocr import lines, registry

HEADER = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
WORDS = HEADER + ("5\t1\t1\t1\t1\t1\t12\t18\t35\t36\t95\t海\n"
                  "5\t1\t1\t1\t1\t2\t52\t20\t21\t33\t96\t岸\n"
                  "5\t1\t1\t1\t2\t1\t13\t80\t50\t22\t91\tNorth\n"
                  "5\t1\t1\t1\t2\t2\t70\t80\t30\t22\t89\tBay\n")


def paddle(image):
    return {"image": image, "rec_texts": ["第一章 启程"], "rec_scores": [0.96],
            "rec_polys": [[[12, 18], [78, 18], [78, 54], [12, 54]]]}


class LineOcrTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.source = self.root/"原始输入.pdf"
        with pdf.open() as doc:
            for n in range(10):
                page = doc.new_page(width=200, height=100)
                page.insert_text((15, 45), "Synthetic text "+str(n+1))
                if n == 3:
                    page.set_rotation(90)
            doc.save(self.source)
        self.work = self.root/"识别记录"
        self.work.mkdir()
        self.events = []
        self.cancelled = False

    def config(self, engine):
        return lines.Installation(engine, engine, self.root/"never-run", self.root,
                                  "PP-OCRv6_medium" if engine == "paddleocr" else "chi_sim+eng")

    def recognize(self, engine, pages):
        return lines.LineOCR(self.config(engine), lambda: self.cancelled,
                             lambda *a: self.events.append(a)).recognize(self.source, pages, self.work)

    def fake(self, cmd, *, cwd, env, **_):
        self.assertFalse(any(k for k in env if "KEY" in k or "SECRET" in k or "DSH_" in k))
        self.assertEqual(env["PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK"], "True")
        self.assertNotIn(str(self.source), list(map(str, cmd)))
        for image in (s for s in cmd if str(s).endswith(".png")):
            if "-I" in cmd:
                path = (cwd/image).with_suffix(".json")
                path.write_text(json.dumps(paddle(image)), encoding="utf-8")
            else:
                (cwd/image).with_suffix(".tsv").write_text(WORDS, encoding="utf-8")
        return {"status": "done", "cleanup_verified": True}

    def test_selected_physical_pages_batches_and_unrotated_point_boxes(self):
        original = self.source.read_bytes()
        wanted = [1, 2, 4, 5, 6, 7, 8, 9, 10]
        with patch.object(lines, "run_owned_process", side_effect=self.fake) as spawn:
            pages = self.recognize("paddleocr", wanted)
        self.assertEqual(spawn.call_count, 2)
        self.assertEqual([p.number for p in pages], wanted)
        self.assertEqual(pages[0].blocks[0].kind, "heading")
        self.assertEqual(pages[0].blocks[0].box, [4, 6, 26, 18])
        self.assertEqual(pages[2].blocks[0].box, [6, 74, 18, 96])
        self.assertEqual(self.events[-1], ("ocr", 9, 9))
        self.assertEqual(json.loads((self.work/"ocr-002/receipt.json").read_text())["page_count"], 1)
        self.assertEqual(self.source.read_bytes(), original)

    def test_tsv_spacing_order_and_enclosing_box(self):
        with patch.object(lines, "run_owned_process", side_effect=self.fake):
            pages = self.recognize("tesseract", [2, 4])
        self.assertEqual([p.number for p in pages], [2, 4])
        self.assertEqual([b.text for b in pages[0].blocks], ["海岸", "North Bay"])
        self.assertAlmostEqual(pages[0].blocks[0].box[2], 73/3, places=4)
        self.assertEqual(self.events, [("ocr", 1, 2), ("ocr", 2, 2)])

    def test_bad_delivery_does_not_create_a_receipt(self):
        for i, data in enumerate([None, {"image": "wrong.png"}, {"rec_scores": []},
                                   {"rec_polys": [[[0, 0], [1, 1], [10000, 20], [0, 40]]]},
                                   {"rec_texts": [" "]}]):
            def run(cmd, *, cwd, **kwargs):
                if data is not None:
                    image = cmd[-1]
                    (cwd/image).with_suffix(".json").write_text(json.dumps({**paddle(image), **data}), encoding="utf-8")
                return {"status": "done", "cleanup_verified": True}
            with self.subTest(case=i), patch.object(lines, "run_owned_process", side_effect=run):
                self.work = self.root/str(i)
                self.work.mkdir()
                with self.assertRaises(Problem) as exc:
                    self.recognize("paddleocr", [1])
                self.assertIn(exc.exception.code, ["COVERAGE", "DELIVERY"])
                self.assertFalse((self.work/"ocr-001/receipt.json").exists())
        for invalid in ["", "bad header", WORDS.replace("5\t1", "5\t2"), WORDS.replace("\t35\t", "\t-1\t")]:
            with self.assertRaises(ValueError):
                list(lines._tesseract_lines(invalid))

    def test_cancellation_timeout_and_unverified_cleanup_fail_closed(self):
        for status, code in [("cancelled", "CANCELLED"), ("timeout", "OCR_TIMEOUT"),
                             ("failed", "OCR_FAILED"), ("done", "OCR_FAILED")]:
            self.work = self.root/status
            self.work.mkdir()
            with patch.object(lines, "run_owned_process", return_value={"status": status, "cleanup_verified": False}):
                with self.assertRaises(Problem) as exc:
                    self.recognize("tesseract", [1])
                self.assertEqual(exc.exception.code, code)
        self.cancelled = True
        with patch.object(lines, "run_owned_process") as spawn:
            self.work = self.root/"early"
            self.work.mkdir()
            with self.assertRaises(Problem) as exc:
                self.recognize("paddleocr", [1])
            self.assertEqual(exc.exception.code, "CANCELLED")
            spawn.assert_not_called()

    def test_registration_rechecks_files_and_never_accepts_commands(self):
        t = self.root/("tesseract.exe" if os.name == "nt" else "tesseract")
        t.touch()
        (self.root/"eng.traineddata").touch()
        env = {"DSH_TRANSLATION_TESSERACT_EXE": str(t), "DSH_TRANSLATION_TESSDATA": str(self.root),
               "DSH_TRANSLATION_TESSERACT_LANG": "eng"}
        with patch.dict(os.environ, env, clear=True), patch.object(lines, "run_owned_process") as spawn:
            self.assertIn("tesseract", registry.configured(None, None))
            for lang in ["chi_sim+eng", "eng --psm 3", "../../bad", "eng+"]:
                os.environ["DSH_TRANSLATION_TESSERACT_LANG"] = lang
                self.assertNotIn("tesseract", registry.configured(None, None))
            os.environ["DSH_TRANSLATION_TESSERACT_LANG"] = "eng"
            for program in ["./tesseract", "//share/tesseract.exe", str(self.source)]:
                os.environ["DSH_TRANSLATION_TESSERACT_EXE"] = program
                self.assertNotIn("tesseract", registry.configured(None, None))
            spawn.assert_not_called()


if __name__ == "__main__":
    unittest.main()
