"""Offline synthetic scan path. Only the HTTP peer is replaced, with sockets disabled."""
import os
from pathlib import Path
import runpy
import sys
from unittest.mock import patch

import pymupdf as pdf

ROOT = Path(__file__).resolve().parents[3]


def fixture(path):
    with pdf.open() as doc:
        for i in range(3):
            with pdf.open() as raster:
                sheet = raster.new_page(width=350, height=500)
                for y in range(80, 345, 17):
                    sheet.insert_text((38,y), f"Earth orbit. Observation {i+1}.")
                page = doc.new_page(width=350, height=500)
                page.insert_image(page.rect, stream=sheet.get_pixmap().tobytes("png"))
        doc.save(path)


def payload(pages):
    assert len(pages) == 3
    for i, page in enumerate(pages):
        page["blocks"] = [
            {"type":"heading","level":1,"content":f"Chapter {i+1}","bbox":[.1,.06,.8,.12]},
            {"type":"paragraph","content":f"Earth orbit. Observation {i+1}.","bbox":[.11,.3,.91,.48]},
            {"type":"equation","content":["a^2", "", r"\ce{H2O}"][i],"bbox":[.2,.5,.7,.65]}]


if __name__ == "__main__":
    if sys.argv[1] == "--fixture":
        fixture(sys.argv[2])
    else:
        sys.path.insert(0, str(ROOT / "tests" / "export"))
        from test_local_tasks import Wire, local_tasks
        wire = Wire()
        wire.mutate = payload
        os.environ["DSH_TRANSLATION_MINERU_API_URL"] = "http://127.0.0.1:17099"
        os.environ["WORKBENCH_PUBLICATION_CONFIG"] = str(ROOT/"tests"/"fixtures"/"nonexistent.json")
        os.environ.pop("DSH_TRANSLATION_MINERU_ROOT", None)
        with patch.object(local_tasks, "HTTPConnection", wire), \
                patch("socket.socket.connect", side_effect=AssertionError("network forbidden")):
            runpy.run_path(str(ROOT / "workers" / "pdf_epub.py"), run_name="__main__")
