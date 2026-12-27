"""Check the actual graphic bytes and XeLaTeX output of a generated synthetic proof."""
from io import BytesIO
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from PIL import Image
import pymupdf as pdf


def inspect(root: Path, expected: int):
    design = json.loads((root/"design.json").read_text(encoding="utf-8"))
    images, plain, chemistry = [], [], []
    if design["format"] == "pdf":
        assert not (root/"book.epub").exists()
        assert not list(root.rglob("math-*.png")), "unneeded math images for PDF"
    else:
        with ZipFile(root/"book.epub") as epub:
            # Archive entry names contain UUIDs. Check formulas in the actual spine order.
            package = ET.fromstring(epub.read('EPUB/package.opf'))
            files = {i.get('id'): 'EPUB/'+i.get('href') for i in package.findall('.//{*}manifest/{*}item')}
            spine = [files[i.get('idref')] for i in package.findall('.//{*}spine/{*}itemref')]
            assert spine
            for name in dict.fromkeys([*spine, *epub.namelist()]):
                if not name.endswith(".xhtml"):
                    continue
                chapter = ET.fromstring(epub.read(name))
                main = "".join(chapter.itertext())
                assert not any(raw in main for raw in (r"\frac", r"\sqrt", "⟦AT:math:", "$$", r"\(", r"\["))
                for span in chapter.iter("{http://www.w3.org/1999/xhtml}span"):
                    classes = span.get('class','').split()
                    if 'math-text' in classes or 'chemistry' in classes:
                        assert span.text and not len(span)
                        (chemistry if 'chemistry' in classes else plain).append(span.text)
                for el in chapter.iter("{http://www.w3.org/1999/xhtml}img"):
                    path = el.attrib["src"]
                    if "assets/math-" not in path:
                        continue
                    images.append(path)
                    assert el.attrib["alt"]
                    graphic = epub.read("EPUB/"+path)
                    with Image.open(BytesIO(graphic)) as img:
                        assert img.mode == "RGBA" and img.width > 25 and img.height > 20
                        assert img.getchannel("A").getextrema() == (0,255)
            report = json.loads((root/'report.json').read_text(encoding='utf-8'))
            assert report['checks']['epubFormulas'] == dict(mathText=len(plain),chemistryText=len(chemistry),images=len(images))
            assert len(images)+len(plain)+len(chemistry) == expected, (images,plain,chemistry)
            if expected == 1:
                assert plain == ['f(x)=x²+1'] and not images
            if expected == 6:
                assert plain == ['h′=h+0.12', 't', 'T'] and len(images) == 3
            if design["title"] == "航速与单价":
                assert len(plain) == 10 and not images and 'x²' in plain
            if design["title"] == "航速与单价":
                nav = ET.fromstring(epub.read("EPUB/nav.xhtml"))
                labels = ["".join(a.itertext()).strip() for a in nav.iter("{http://www.w3.org/1999/xhtml}a")]
                assert labels == ["速度 v","x","下一章"], labels
                text = "".join("".join(ET.fromstring(epub.read(n)).itertext())
                               for n in epub.namelist() if n.endswith(".xhtml"))
                assert text.count("and") == 2 and "a book" in text and "$z" not in text and "$1," not in text, text
                assert "$12" in text and "$v$" not in text and "$x" not in text and "后文仍在" in text and "结尾" in text, text
    with ZipFile(root/"source.zip") as tex:
        assert not any(n.startswith("media/math-") for n in tex.namelist())
        main = tex.read("main.tex").decode()
        assert "media/math-" not in main and "⟦AT:math:" not in main
        assert main.count(r"\(") + main.count(r"\[") == expected
        assert main.count(r"\[") == main.count(r"\]")
    with pdf.open(root/"book.pdf") as doc:
        lines = "".join(page.get_text() for page in doc)
        assert not any(raw in lines for raw in (r"\frac", r"\sqrt", "⟦AT:math:", "$$", r"\(", r"\["))
        graphics = [info for page in doc for info in page.get_image_info() if info["width"] > 20 and info["height"] > 20]
        assert not graphics, "unexpected rasterised math"
        math_fonts = {span["font"] for page in doc for b in page.get_text("dict")["blocks"]
                      for line in b.get("lines", []) for span in line["spans"]
                      if span["font"].lower().startswith(("cm","lm","msam","msbm"))}
        assert math_fonts, "missing embedded mathematical type"
    print("Verified native PDF math fonts and editable TeX. EPUB text/chemistry/pictures", len(plain), len(chemistry), len(images))


if __name__ == "__main__":
    inspect(Path(sys.argv[1]), int(sys.argv[2]))
