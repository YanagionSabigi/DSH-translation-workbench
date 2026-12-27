"""In-memory MinerU wire fixture. HTTPConnection is always replaced. No socket or account."""
from contextlib import ExitStack, redirect_stdout
from hashlib import sha256
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "workers"))
from document import Problem
from ocr import registry, local_tasks
from ocr.local_tasks import LocalAPI
from pipeline import convert


class Response(BytesIO):
    def __init__(self, data, status=200):
        super().__init__(data if isinstance(data, bytes) else json.dumps(data).encode())
        self.status = status

    def getheader(self, name):
        return str(len(self.getvalue()))


class Wire:
    """Exercise the real HTTP adapter and parsing without opening a listening port."""
    def __init__(self):
        self.history = []
        self.inputs = []
        self.creates = []
        self.external = False
        self.bad_identity = False
        self.port = 17099
        self.pending = False
        self.failed = None
        self.redirect = False
        self.equation = None
        self.mutate = None

    def __call__(self, host, port, timeout):
        assert (host, port) == ("127.0.0.1", self.port)
        self.data = bytearray()
        self.headers = {}
        return self

    def putrequest(self, method, path):
        self.request(method, path)

    def putheader(self, key, value):
        self.headers[key] = value

    def send(self, data):
        self.data.extend(data)

    def close(self):
        pass

    def endheaders(self):
        pass

    def request(self, method, path, body=None, headers=None):
        self.history.append((method, path))
        if method == "POST" and path == "/v1/tasks":
            self.creates.append(json.loads(body))
            self.received = False

    def getresponse(self):
        method, path = self.history[-1]
        num = len(self.creates)
        task = f"task-{num}"
        fid = f"file-{num}"
        root = f"/v1/tasks/{task}"
        url = f"http://127.0.0.1:{self.port}"
        pdf_info = self.creates[-1]["files"][0]
        if path.endswith("/cancel"):
            return Response({"task_id": task, "status": "canceled"})
        if method == "PUT":
            assert path == root + "/uploads/" + fid
            assert self.headers == {"Content-Type": "application/octet-stream", "Content-Length": str(len(self.data))}
            assert pdf_info["bytes"] == len(self.data)
            assert pdf_info["sha256sum"] == sha256(self.data).hexdigest()
            with pdf.open(stream=bytes(self.data), filetype="pdf") as doc:
                assert all(p.get_images() and not p.get_text() for p in doc)
                self.inputs.append(len(doc))
            self.received = True
            return Response({})
        if path == f"/v1/files/{fid}/content":
            output = BytesIO()
            pages = [{"page_idx": i, "blocks": [{"type": "paragraph", "bbox": [.1,.2,.7,.3],
                      "content": f"合成扫描页第{num}批第{i+1}张。"}]} for i in range(self.inputs[-1])]
            if self.equation:
                pages[0]["blocks"][0]["content"] = [{"type":"text","content":"试算"},
                    {"type":"equation_inline","content":self.equation}]
                pages[0]["blocks"].append({"type":"equation","bbox":[.1,.4,.9,.6],"content":"E=mc^2"})
            if self.mutate:
                self.mutate(pages)
            with ZipFile(output, "w") as z:
                z.writestr("middle_json.json", json.dumps({"schema":"docvortex.middle", "schema_version":"2.0", "pages":pages}))
            return Response(output.getvalue(), 302 if self.redirect else 200)
        assert path == root or (method == "POST" and path == "/v1/tasks")
        status = "waiting-file" if not self.received else (
            "failed" if self.failed == num else "running" if self.pending else "completed")
        item = {"file_id":fid, "file_name":"selected.pdf", "status":status}
        envelope = {"task_id":task, "files":[item], "status":status}
        if method == "GET":
            envelope["output_formats"] = ["default"]
            item["bytes"] = pdf_info["bytes"]
            if self.bad_identity:
                item["file_id"] = "substitute"
            if status == "waiting-file":
                item["upload"] = {"url": ("https://other.invalid" if self.external else url) + root + "/uploads/" + fid}
            if status == "completed":
                item["result_url"] = f"{url}/v1/files/{fid}/content"
        return Response(envelope)


def table_fixture(rows):
    # A normal table needs textual data-label values. A wide table repeats
    # the typeset first row when rendered as readable records on narrow screens.
    blocks = []
    for cols in (3, 5):
        names = ["站点","速度 $v$","时间","水深","日期"][:cols]
        cells = ["东港","$2 xy$","上午","六米","周三"][:cols]
        table = "<table><tr>"+"".join("<th>"+s+"</th>" for s in names)+"</tr>"
        table += "<tr>"+"".join("<td>"+s+"</td>" for s in cells)+"</tr></table>"
        start = .1 if cols == 3 else .55
        blocks.append({"type":"table","bbox":[.1,start,.9,start+.36],"content":[
            {"type":"table_caption","content":f"表 {cols}  航速 $v(t)$"},
            {"type":"table_body","content":table}]})
    rows[0]["blocks"] = blocks


class SyntheticAPI(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        parent = ROOT/".local"/"tmp"
        parent.mkdir(parents=True, exist_ok=True)
        self.folder = Path(stack.enter_context(tempfile.TemporaryDirectory(dir=parent)))
        self.wire = Wire()
        stack.enter_context(patch.object(local_tasks, "HTTPConnection", self.wire))
        stack.enter_context(patch("socket.socket.connect", side_effect=AssertionError("network forbidden")))
        self.source = self.folder/"示例.pdf"
        with pdf.open() as doc:
            for index in range(11):
                page = doc.new_page(width=120, height=150)
                page.draw_rect((12,13,85,93),fill=(.3,.3,.3))
                page.insert_text((15,120), f"test data {index}")
            doc.save(self.source)
        self.progress = []
        self.provider = LocalAPI(self.wire.port, lambda: False, lambda *args:self.progress.append(args))

    def run_book(self, folder, spec="1-8,10,11"):
        return convert(self.source, self.folder/(folder+".epub"), self.folder/folder, title="合成页",
                       author="", spec=spec, mode="ocr", recognizer=self.provider, notify=lambda *args:None)

    def test_only_selected_pages_verified_and_assembled(self):
        report = self.run_book("first")
        self.assertEqual((report["pages"], report["ocr"], report["proofs"]), (10,10,10))
        self.assertEqual(self.wire.inputs, [8,2])
        self.assertEqual(self.progress, [("ocr",8,10),("ocr",10,10)])
        self.assertTrue(all(v["ocr_mode"]=="ocr" and v["output_formats"]==["default"] for v in self.wire.creates))
        self.assertTrue((self.folder/"first.epub").is_file())
        meta = json.loads((self.folder/"first"/"ocr-002"/"batch.json").read_text())
        self.assertEqual(meta["physical_pages"], [10,11])
        with ZipFile(self.folder/"first.epub") as archive:
            text = "".join(archive.read(f).decode() for f in archive.namelist() if f.endswith(".xhtml"))
            self.assertIn("合成扫描页第2批第2张", text)

    def test_seventeen_scans_resume_only_last_page_and_reject_different_source(self):
        self.source = self.folder/"十七张扫描件.pdf"
        with pdf.open() as doc:
            for i in range(17):
                page = doc.new_page(width=140,height=220)
                page.draw_rect((12,22,84+i,100),fill=(.2,.3,.4))
            doc.save(self.source)
        original = sha256(self.source.read_bytes()).hexdigest()
        self.wire.failed = 3
        with self.assertRaisesRegex(Problem,"第 3 批.*第 17 页"):
            self.run_book("third-fails", "1-17")
        self.assertEqual(self.wire.inputs, [8,8,1])
        self.provider.reuse = self.folder/"third-fails"
        self.wire.failed = None
        result = self.run_book("resumed", "1-17")
        self.assertEqual(self.wire.inputs, [8,8,1,1])
        self.assertEqual((result["pages"],result["ocr"],result["proofs"]), (17,17,17))
        self.assertFalse(any("使用本地识别" in i for i in result["issues"]))
        receipt = self.folder/"resumed"
        for index,pages in enumerate([range(1,9),range(9,17),[17]], 1):
            meta = json.loads((receipt/f"ocr-{index:03}"/"batch.json").read_text(encoding="utf-8"))
            self.assertEqual(meta["reused"], index != 3)
            self.assertEqual(meta["physical_pages"], list(pages))
            self.assertEqual(meta["source_sha256"], original)
        self.assertEqual(original, sha256(self.source.read_bytes()).hexdigest())
        other = self.folder/"another.pdf"
        with pdf.open(self.source) as doc:
            doc[0].draw_rect((5,6,15,16))
            doc.save(other)
        self.source = other
        self.provider.reuse = receipt
        self.run_book("changed-source","1-17")
        self.assertEqual(self.wire.inputs, [8,8,1,1,8,8,1])

    def test_failed_batch_resumes_in_new_folder_and_detects_tampering(self):
        self.wire.failed = 2
        with self.assertRaisesRegex(Problem,"第 2 批"):
            self.run_book("interrupted")
        self.assertFalse((self.folder/"interrupted.epub").exists())
        self.provider.reuse = self.folder/"interrupted"
        self.run_book("retry")
        self.assertEqual(self.wire.inputs, [8,2,2])
        self.assertTrue(json.loads((self.folder/"retry"/"ocr-001"/"batch.json").read_text())["reused"])
        (self.provider.reuse/"ocr-001"/"result.zip").write_bytes(b"invalid")
        with self.assertRaisesRegex(Problem, "分批记录"):
            self.run_book("tampered")
        self.assertEqual(len(self.wire.creates), 3)

    def test_redirect_wrong_identity_and_off_host_disabled(self):
        for name in ["external", "bad_identity", "redirect"]:
            setattr(self.wire, name, True)
            with self.assertRaises(Problem):
                self.run_book(name,"2")
            setattr(self.wire, name, False)
            self.assertFalse((self.folder/(name+".epub")).exists())
        self.assertEqual(self.wire.inputs, [1])
        self.assertEqual(len(self.wire.creates), 3)
        self.assertEqual(sum(1 for _,path in self.wire.history if path.endswith("/cancel")), 2)

    def test_cancellation_stops_task_and_no_automatic_duplicate_create(self):
        self.wire.pending = True
        self.provider.cancelled = lambda: bool(self.wire.inputs)
        with self.assertRaisesRegex(Problem,"取消"):
            self.run_book("cancel", "2")
        self.assertEqual(self.wire.history[-1], ("POST","/v1/tasks/task-1/cancel"))
        self.assertEqual(len(self.wire.creates), 1)

    def test_docvortex_math_is_visible_and_unrenderable_notation_preserves_region(self):
        self.wire.equation = r"\frac{x^2+1}{2}"
        self.run_book("math","1")
        work = self.folder/"math"
        book = json.loads((work/"book.json").read_text(encoding="utf8"))
        first, display = book["chapters"][0]["blocks"]
        self.assertEqual(first["inline"][1]["asset"]["math_source"], r"\(\frac{x^2+1}{2}\)")
        self.assertEqual(display["kind"], "formula")
        self.assertEqual(display["asset"]["math_source"], r"\[E=mc^2\]")
        self.assertIn(r"\\frac", (work/"raw.json").read_text(encoding="utf8"))
        with ZipFile(self.folder/"math.epub") as z:
            item = "".join(z.read(n).decode() for n in z.namelist() if n.endswith(".xhtml"))
            self.assertIn("formula-inline",item)
            self.assertIn('class="formula"',item)
            self.assertNotIn(r"\frac",item)
        self.wire.equation = r"\input{private}"
        report = self.run_book("unknown","2")
        self.assertTrue(any("保留原图" in msg for msg in report["issues"]))
        with ZipFile(self.folder/"unknown.epub") as z:
            item = "".join(z.read(n).decode() for n in z.namelist() if n.endswith(".xhtml"))
            self.assertNotIn("private",item)
            self.assertIn("原页含公式的段落",item)

    def test_cli_requires_the_confirmed_port_and_uses_only_explicit_selection(self):
        import pdf_epub
        config = self.folder/"standalone.json"
        config.write_text('{"ocr":[]}')
        env = {"WORKBENCH_PUBLICATION_CONFIG": str(config), "DSH_TRANSLATION_MINERU_ROOT": "",
               "DSH_TRANSLATION_MINERU_API_URL": "http://127.0.0.1:17099"}
        def call(*args):
            stdout = StringIO()
            argv = ["pdf_epub.py",str(self.source),"--json",*args]
            with patch.object(sys,"argv",argv), patch.dict(os.environ, env), redirect_stdout(stdout):
                status = pdf_epub.main()
            return status, json.loads(stdout.getvalue().splitlines()[-1])
        status, ready = call("--inspect")
        self.assertEqual(status, 0)
        self.assertEqual(ready["engines"][0]["apiPort"], self.wire.port)
        self.assertFalse(self.wire.history)
        for flags in [[],["--api-port","17098"]]:
            status, rejected = call("--engine","mineru-api","--mode","ocr","--pages","1",*flags)
            self.assertEqual((status, rejected["code"]), (1, "OCR_SETUP"))
            self.assertFalse(self.wire.history)
        status, done = call("--engine","mineru-api","--mode","ocr","--pages","2,4","--api-port","17099")
        self.assertEqual((status,done["ocr"],done["pages"]), (0,2,2))
        self.assertEqual(self.wire.inputs,[2])

    def test_block_legacy_cli_if_plugin_discovery_did_not_approve_it(self):
        config = self.folder/"legacy.json"
        config.write_text(json.dumps({"ocr":[{"id":"mineru","root":str(self.folder)}]}))
        binary = self.folder/".venv"/"Scripts"
        binary.mkdir(parents=True)
        (self.folder/"models").mkdir()
        (binary/"mineru-kit.exe").touch()
        (binary/"python.exe").touch()
        with patch.dict(os.environ, {"WORKBENCH_PUBLICATION_CONFIG": str(config)}, clear=True):
            self.assertIn("mineru",registry.configured(None,None))
            os.environ["WORKBENCH_TOOLS_MANAGED"] = "1"
            self.assertNotIn("mineru",registry.configured(None,None))
            os.environ["DSH_TRANSLATION_MINERU_ROOT"] = str(self.folder)
            self.assertIn("mineru",registry.configured(None,None))

    def test_rerun_under_different_port_or_page_selection_does_not_recycle_the_wrong_pages(self):
        self.run_book("original","2")
        self.provider.reuse = self.folder/"original"
        self.run_book("different","3")
        self.provider.port = self.wire.port = 17098
        self.run_book("changed","2")
        self.assertEqual(self.wire.inputs, [1,1,1])
        batch = self.provider.reuse/"ocr-001"/"batch.json"
        batch.write_text('{"physical_pages":[5]}')
        with self.assertRaisesRegex(Problem,"分批记录"):
            self.run_book("edited","5")
        self.assertEqual(len(self.wire.creates), 3)

    def test_explicit_empty_scan_permission_is_not_permission_to_lose_pages(self):
        self.wire.mutate = lambda rows: rows[-1].update(blocks=[])
        with self.assertRaisesRegex(Problem,"未返回任何"):
            self.run_book("default","1,4")
        self.provider.keep_empty = True
        report = self.run_book("allow","1,4")
        self.assertEqual(report["preservedPages"],[4])
        self.assertEqual(report["proofs"],2)
        with ZipFile(self.folder/"allow.epub") as z:
            html = "".join(z.read(f).decode() for f in z.namelist() if f.endswith(".xhtml"))
            self.assertIn("原 PDF 第 4 页 · 仅保留原图",html)
            self.assertIn("合成扫描页第2批第1张",html)
        self.provider.reuse = self.folder/"allow"
        self.provider.keep_empty = False
        before = len(self.wire.creates)
        with self.assertRaisesRegex(Problem,"未返回任何"):
            self.run_book("strict","1,4")
        self.assertEqual(len(self.wire.creates),before)
        self.provider.keep_empty = True
        self.provider.reuse = None
        with self.assertRaisesRegex(Problem,"全部页面"):
            self.run_book("blank","1")
        for i,change in enumerate([lambda rows: rows.pop(),lambda rows: rows[-1].update(page_idx=0),
                                 lambda rows: rows[-1].update(blocks={}),lambda rows: rows[-1].pop("blocks")]):
            self.wire.mutate = change
            with self.assertRaises(Problem):
                self.run_book("bad"+str(i),"1,4")
            self.assertFalse((self.folder/("bad"+str(i)+".epub")).exists())

    def test_image_fallback_includes_an_external_caption_and_complex_table(self):
        for kind in ["image","table"]:
            def change(rows):
                rows[0]["blocks"] = [{"type":kind, "bbox":[.1,.2,.9,.5],"content":[
                    {"type":kind+"_body","bbox":[.1,.2,.9,.5],"content":"no-grid"},
                    {"type":kind+"_caption","bbox":[.1,.7,.9,.9],
                     "content":[{"type":"text","content":"图注"},
                                {"type":"equation_inline","content":r"\unknownXYZ{x}"}]}]}]
            self.wire.mutate = change
            report = self.run_book(kind,"3")
            self.assertTrue(any("保留原图" in msg for msg in report["issues"]))
            work = self.folder/kind
            raw = json.loads((work/"raw.json").read_text(encoding="utf8"))
            block = raw["pages"][0]["blocks"][0]
            self.assertEqual(block["box"],[12,30,108,75])
            self.assertEqual(block["fallback_box"],[12,30,108,135])
            book = json.loads((work/"book.json").read_text(encoding="utf8"))
            published = book["chapters"][0]["blocks"][0]
            pix = pdf.Pixmap(str(work/published["asset"]["path"]))
            self.assertEqual((pix.width,pix.height),(288,315))
            # Verify the bottom text printed on the source at y=120pt survived.
            self.assertLess(min(pix.samples[255*pix.stride:]),180)

    def test_mineru_after_windows_ocr_does_not_reuse_unrelated_files(self):
        previous = self.folder/"windows"/"ocr-001"
        previous.mkdir(parents=True)
        (previous/"batch.json").write_text('{"engine":"Windows.Media.Ocr","physical_pages":[3]}')
        (previous/"receipt.json").write_text('{"sha256":{},"page_count":1}')
        self.provider.reuse = previous.parent
        self.run_book("next","3")
        self.assertEqual(self.wire.inputs,[1])

    def test_ocr_heading_with_math_is_visible_even_if_the_notation_cannot_render(self):
        def change(rows):
            rows[0]["blocks"].insert(0, {"type":"heading","level":1, "bbox":[.1,.05,.8,.17],
                "content":[{"type":"text","content":"速度 "},{"type":"equation_inline","content":self.expression}]})
        self.wire.mutate = change
        for name,self.expression in [("heading","v"),("unrenderable",r"\unsupported{x}")]:
            self.run_book(name,"3")
            work = self.folder/name
            book = json.loads((work/"book.json").read_text(encoding="utf8"))
            chapter = book["chapters"][0]
            if name=="heading":
                self.assertEqual(chapter["title"],"速度 v")
                self.assertEqual(chapter["title_inline"][1]["asset"]["math_source"],r"\(v\)")
            else:
                self.assertEqual(chapter["blocks"][0]["kind"],"image")
                self.assertIn("见原图",chapter["title"])
            with ZipFile(self.folder/(name+".epub")) as z:
                html = "".join(z.read(f).decode() for f in z.namelist() if f.endswith(".xhtml"))
                self.assertNotIn("unsupported",html)
                self.assertIn("核对第 3 页原图",html)

    def test_reflowing_table_headers_and_table_captions_do_not_lose_equations(self):
        self.wire.mutate = table_fixture
        self.run_book("table-math","3")
        with ZipFile(self.folder/"table-math.epub") as z:
            text = "".join(z.read(name).decode() for name in z.namelist() if name.endswith(".xhtml"))
            self.assertNotIn("$v",text)
            self.assertNotIn("$2",text)
            self.assertIn('data-label="速度 v"',text)
            self.assertIn("表 5",text)
            self.assertIn("表 3",text)
            self.assertRegex(text,r'<dt>速度\s*<span class="math-text">v</span>')
            self.assertEqual(text.count('class="math-text"'),6)
            self.assertNotIn('assets/math-', text)
        book = json.loads((self.folder/"table-math"/"book.json").read_text(encoding="utf8"))
        self.assertEqual(book["extraction"]["formulas"],6)
        from export.typeset import typeset
        design = {"title":"海岸","author":"试排","subtitle":"","series":"","settings":{
            "rules":{"punctuation":"full"},"layout":{"paper":"a5","font":"song","size":11.5,
                "leading":1.65,"indent":True,"palette":"lake","cover":"none","header":"chapter",
                "customHeader":"","folio":"outer","number":"dash","start":1,"quote":"frame","rule":True}}}
        tex = typeset(book,design)
        self.assertNotIn("media/math-", tex)
        self.assertEqual(tex.count(r"\("),6)
        self.assertIn("表 5",tex)
        self.assertIn("表 3",tex)
        self.assertNotIn("$v",tex)

    def test_registry_does_not_implicitly_select_network(self):
        for address in ["https://example.org", "http://127.0.0.1:99999", "http://user@127.0.0.1:8000"]:
            with patch.dict(os.environ, {"DSH_TRANSLATION_MINERU_API_URL":address},clear=True):
                self.assertNotIn("mineru-api",registry.configured(None,None))
        with patch.dict(os.environ, {"DSH_TRANSLATION_MINERU_API_URL":"http://127.0.0.1:17099/v1",
                "WORKBENCH_PUBLICATION_CONFIG":str(self.folder/"missing.json")},clear=True):
            providers=registry.configured(None,None)
            self.assertIsNone(registry.choose(providers,None))
            self.assertEqual(registry.choose(providers,"mineru-api").api_port,17099)
            self.assertFalse(self.wire.history)


if __name__ == "__main__":
    unittest.main()
