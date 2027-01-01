"""Verify shipped references offline. Never run an uploaded book or template."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import posixpath
import shutil
import subprocess
from tempfile import mkdtemp
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_STORED

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "packages/core/flow"
FILES = json.loads((SOURCE / "template-files.json").read_text(encoding="utf-8"))


def epub(path):
    with ZipFile(path) as z:
        assert z.testzip() is None
        assert z.infolist()[0].filename == "mimetype"
        assert z.infolist()[0].compress_type == ZIP_STORED
        assert z.read("mimetype") == b"application/epub+zip"
        names = set(z.namelist())
        assert len(names) == len(z.namelist())
        container = ET.fromstring(z.read("META-INF/container.xml"))
        opf = container.find(".//{*}rootfile").attrib["full-path"]
        package = ET.fromstring(z.read(opf))
        items = {v.attrib["id"]: v.attrib for v in package.findall(".//{*}manifest/{*}item")}
        spine = [items[v.attrib["idref"]] for v in package.findall(".//{*}spine/{*}itemref")]
        assert spine and any("nav" in v.get("properties", "").split() for v in items.values())
        ids, links = {}, []
        for item in items.values():
            href = unquote(item["href"])
            file = posixpath.normpath(posixpath.join(posixpath.dirname(opf), href))
            assert file in names, file
            if item["media-type"] != "application/xhtml+xml":
                continue
            ids[file] = set()
            for tag in ET.fromstring(z.read(file)).iter():
                anchor = tag.get("id")
                if anchor:
                    assert anchor not in ids[file], anchor
                    ids[file].add(anchor)
                for key in ("href", "src", "{http://www.w3.org/1999/xlink}href"):
                    link = tag.get(key)
                    if not link:
                        continue
                    u = urlsplit(link)
                    if u.scheme or u.netloc:
                        continue
                    to = posixpath.normpath(posixpath.join(posixpath.dirname(file), unquote(u.path))) if u.path else file
                    links.append((file, to, unquote(u.fragment)))
        for ref, target, fragment in links:
            assert target in names, (ref, target)
            if target in ids and fragment:
                assert fragment in ids[target], (ref, target, fragment)
        print(path.name, len(spine), "spine items,", len(links), "internal links and resources checked", flush=True)


def studio_epub(folder):
    # References for a reflowable book, not ready-made archives.
    chapter = ET.parse(folder / "chapter.xhtml")
    assert chapter.find(".//{*}link").get("href") == "book.css"
    assert chapter.findtext(".//{*}h1") == "海潮之前"
    assert chapter.findtext(".//{*}h2") == "潮线的刻度"
    assert "两朵浪花之间" in chapter.findtext(".//{*}blockquote", "")
    assert not chapter.findall(".//{*}script")
    css = (folder / "book.css").read_text(encoding="utf-8")
    assert "url(" not in css and "@import" not in css and "font-size: 1.9em" in css
    assert css.count("{") == css.count("}") and "text-indent:" in css
    print(folder.parent.name, "EPUB stylesheet and chapter checked", flush=True)


def mathemagic_layout(pdf, kind):
    text = "".join(page.get_text() for page in pdf)
    assert "给定非零向量" in text and not set("，。？").intersection(text)
    # Measure the rendered paths. Checking the source alone misses a skewed rail or a broken frame.
    def matches(color, rgb):
        return color is not None and len(color) == 3 and all(abs(x - y) < .005 for x, y in zip(color, rgb))

    shapes = [shape for page in pdf for shape in page.get_drawings()]
    violet = (.5, 0, .5)
    rails = [s["rect"] for s in shapes if abs((s["width"] or 0) - 1.2 * 72 / 72.27) < .01
             and matches(s["color"], violet)]
    assert len(rails) >= 5 and all(r.width < .01 and r.height > 1 for r in rails), rails
    assert max(r.x0 for r in rails) - min(r.x0 for r in rails) < .05, "Proof rails drift"
    filled = [s for s in shapes if s["type"] == "f" and matches(s["fill"], violet)]
    frames = [s["rect"] for s in filled if len(s["items"]) == 8 and s["rect"].width > 360]
    labels = [s["rect"] for s in shapes if s["type"] == "f" and matches(s["fill"], (.6, .2, .6))]
    assert len(frames) == len(labels) == 9
    for frame, label in zip(frames, labels):
        assert abs(frame.x0 + .6 - rails[0].x0) < .05
        assert frame.x0 < label.x0 < label.x1 < frame.x1
        assert abs((label.y0 + label.y1) / 2 - frame.y0) < 1, "Label must straddle the top rule"
    # The fourth statement is the example, with a short rule in its lower right corner.
    example = frames[3]
    assert any(abs(s["rect"].width - example.width / 10) < .05 and
               abs(s["rect"].x1 - example.x1) < .05 and abs(s["rect"].y1 - example.y1) < .05 for s in filled)
    assert any("LatinModernMath" in f[3] for page in pdf for f in page.get_fonts())
    names = pdf.resolve_names()
    assert sum(n.startswith("theorem.") for n in names) == 9
    assert sum(n.startswith("equation.") for n in names) == 6
    links = [link for page in pdf for link in page.get_links()]
    assert len(links) == 17 and all(link.get("nameddest") in names and 0 <= link["page"] < len(pdf) for link in links)
    toc = pdf[1 if kind == "book" else 0].get_links()
    assert len(toc) == 2
    delta = abs(toc[0]["from"].x0 - toc[1]["from"].x0)
    assert delta > 100 if kind == "book" else delta < 2


def essay_quotes(pdf):
    def rgb(color):
        return tuple(round(c * 255) for c in color or ())

    count = 0
    for page in pdf:
        shapes = page.get_drawings()
        washes = [s["rect"] for s in shapes if rgb(s["fill"]) == (247, 237, 226)]
        # The cover has a 0.35 pt decorative rule in the same color.
        rails = [s for s in shapes if rgb(s["color"]) == (164, 63, 43) and s["rect"].width < .01
                 and abs((s["width"] or 0) - 1.5 * 72 / 72.27) < .01]
        assert len(washes) == len(rails)
        for bg, rail in zip(washes, rails):
            line = rail["rect"]
            assert not any(rail["lineCap"])
            assert abs(line.x0 - rail["width"] / 2 - bg.x0) < .01
            assert max(abs(line.y0 - bg.y0), abs(line.y1 - bg.y1)) < .01
            count += 1
    assert count == 2


def rosepine_colors(pdf, kind, white):
    book = kind == "book"
    spans = [(s["text"].strip(), s["color"]) for b in pdf[4 if book else 2].get_text("dict")["blocks"]
             for line in b.get("lines", []) for s in line["spans"]]
    heading = 0x8E3B52 if book else (0x464261 if white else 0x91374A)
    for text in ("层级与环境", "数学环境", "定义", "定理"):
        assert (text, heading) in spans, (kind, white, text)
    assert ("证明", 0x286983 if book or white else 0x325966) in spans
    if book:
        assert ("例", 0xA34658) in spans and ("习题", 0x79405B) in spans


def compile_twice(folder, name):
    for _ in range(2):
        subprocess.run(["xelatex", "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", name],
                       cwd=folder, check=True, stdout=subprocess.DEVNULL, timeout=90,
                       env={**os.environ, "openin_any": "p", "openout_any": "p"})
    log = (folder / Path(name).with_suffix(".log")).read_text(encoding="utf-8", errors="replace")
    assert "Missing character:" not in log and "There were undefined references" not in log, folder
    return log


def test_statement_links(base, out):
    """An entire long-titled box can move after its number has been reserved."""
    import pymupdf
    folder = out / "mathemagic-links"
    folder.mkdir()
    shutil.copyfile(base / "mathemagic/article/style.tex", folder / "style.tex")
    lines = [r"\documentclass[UTF8,11pt,oneside,notitlepage,fontset=none]{ctexart}",
             r"\input{style.tex}", r"\begin{document}", r"\section{交叉引用}"]
    heights = (.79, .81, .83, .84, .85, .86, .88, .90)
    for i, fraction in enumerate(heights, 1):
        lines.extend([r"\clearpage", "页脚附近的定理测试。", rf"\vspace*{{{fraction}\textheight}}\par",
                      r"\begin{theorem}[两个实数列分别收敛时，它们的和也收敛，且所得极限等于这两个数列的极限之和]",
                      rf"\label{{t:{i}}}断言为真。设数列各自收敛。若两个实数列分别收敛，则它们的和也收敛，且所得极限等于这两个数列的极限之和。",
                      r"\end{theorem}", rf"见定理~\ref{{t:{i}}}。"])
    lines.append(r"\end{document}")
    (folder / "links.tex").write_text("\n".join(lines), encoding="utf-8")
    compile_twice(folder, "links.tex")
    with pymupdf.open(folder / "links.pdf") as pdf:
        labels = [(p.number, p.rect.height - s["rect"].y0) for p in pdf for s in p.get_drawings()
                  if s["fill"] and tuple(round(n, 2) for n in s["fill"]) == (.6, .2, .6)]
        links = [link for page in pdf for link in page.get_links()]
        assert len(labels) == len(links) == len(heights)
        names = pdf.resolve_names()
        for i, ((page, top), link) in enumerate(zip(labels, links), 1):
            key = f"theorem.1.{i}"
            assert link.get("nameddest") == key and names[key]["page"] == page, (key, page, names[key])
            assert 0 <= names[key]["to"][1] - top < 4, "Link should reveal the whole title"
        text = "".join("".join(p.get_text().split()) for p in pdf)
        assert all(f"见定理1.{i}。" in text for i in range(1, len(labels) + 1))
        print(folder.name, len(labels), "page-break targets checked", flush=True)


def tex(base, out, group, file):
    import pymupdf
    kind, name = file.split("/")
    folder = out / (group + "-" + kind + "-" + Path(name).stem)
    folder.mkdir()
    for member in FILES[group]:
        if member.startswith(kind + "/") and (member.endswith(".tex") or member == f"{kind}/logo.pdf"):
            shutil.copyfile(base / group / member, folder / Path(member).name)
    log = compile_twice(folder, name)
    with pymupdf.open(folder / Path(name).with_suffix(".pdf")) as pdf:
        assert len(pdf) and any(page.get_text().strip() for page in pdf)
        if group == "mathemagic":
            assert "Overfull" not in log and "LaTeX Warning:" not in log, folder
            mathemagic_layout(pdf, kind)
        if group == "essays":
            essay_quotes(pdf)
        if group == "rosepine":
            rosepine_colors(pdf, kind, name == "white.tex")
        if group == "mathtranslations":
            with pymupdf.open(folder / "logo.pdf") as logo:
                bounds = tuple(logo[0].rect)
            # XeLaTeX includes the original PDF as a Form XObject. Check the
            # page and the number of placements, not just the source path.
            pages = [page.number for page in pdf for _, _, parent, bbox in page.get_xobjects()
                     if parent == 0 and tuple(bbox) == bounds]
            assert pages == [0], (folder, pages)
            assert "Overfull" not in log and "LaTeX Warning:" not in log, folder
        if kind == "print":
            expected = (176, 250) if group == "academic" else (148, 210)
            for page in pdf:
                assert tuple(round(n * 25.4 / 72) for n in page.rect[2:]) == expected
            assert "海潮之前" in "".join("".join(page.get_text().split()) for page in pdf)
        print(folder.name, len(pdf), "pages", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tex", action="store_true")
    args = parser.parse_args()
    base = ROOT / "packages/adapters/dsh/dist/templates"
    for group, entries in FILES.items():
        for file, expected in entries.items():
            path = base / group / file
            assert not path.is_symlink() and path.resolve().is_relative_to(base.resolve())
            assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, path
    print(sum(map(len, FILES.values())), "packaged resources match the archive manifest", flush=True)
    from PIL import Image
    for file in ("style.tex", "sample.tex", "warm.tex"):
        assert FILES["mathemagic"]["book/" + file] == FILES["mathemagic"]["article/" + file]
    magic = {f"mathemagic{tone}.{kind}.webp" for tone in ("", ".warm") for kind in ("book", "article")}
    assert magic <= FILES["preview"].keys()
    assert len(FILES["preview"]) == 23
    for file in FILES["preview"]:
        path = base / "preview" / file
        assert path.stat().st_size <= 180 * 1024
        with Image.open(path) as image:
            assert image.format == "WEBP" and not image.is_animated and image.width == 850 and image.height > 900
            image.load()
            if file in magic:
                paper = (250, 244, 237) if ".warm." in file else (255, 255, 255)
                assert all(abs(a - b) <= 3 for a, b in zip(image.getpixel((3, 3)), paper)), file
    icons = base / "aiLogos"
    notice = (icons / "NOTICE.md").read_text(encoding="utf-8")
    assert "@lobehub/icons-static-png 2.13.0" in notice and "MIT License" in notice
    assert "Copyright (c) 2023 LobeHub" in notice and "trademark" in notice and "endorsement" in notice
    expected_logos = {
        "anthropic.png": "389105af72687ae02e5dfbbafe24ed99a84a77a6cf6ea339c13993615b64b37e",
        "baidu.png": "614bfb32f798a8ac6edd63a3f956fa6f65d209b0523a626e7f8bcc2ea45865d4",
        "bytedance.png": "ab75ae358258a3306d9ca024cf420abd00c9dee8c6e5b2aea82bac6a3139edc3",
        "deepseek.png": "f98596fd7802ca0c5290c498fec578fa823988646332ee36c43b7920dc4936eb",
        "gemini.png": "10c628f55d22a9725b9f9fccce7cf062b9fb68da5f7736e87010e0594d7ba6db",
        "kimi.png": "4e223a0e1f363d1caeddf21065e08d3f84f5a7acb199ec2463b6d8e45334f310",
        "meta.png": "144fab9ba427c7d8f7ee415e5a9113a3a66538ca4fc79fb0e01502978af29a41",
        "minimax.png": "9e596627348deb4030938a948243cc94e96cc1548d645ce4faf1de0e51b9043a",
        "mistral.png": "f3b97d586f84e68b8031c74b34bebe4651ee0cb130831ac9b97cb64e1820a2ef",
        "openai.png": "8a33312f6bb17c1edddf8f9d7fbac09ce1d1d697d6601f37227afa879e94c52e",
        "qwen.png": "50f7672cff425da125586b4d737b41d13c758411a976937b00020168b63f5add",
        "tencent.png": "dc11c354f1d7c55df90318d435916b0dacf3b2a435bb36563c8d793c42287a87",
        "xai.png": "402a3e4a6f8fc8b07cd22a24c11d94631cfcdbd02399787f8f1916a06cab47e6",
        "zhipu.png": "612dca42bba94fd6e760eea79bb34ee8f40f23e24944e58075d6a9ff43b6801a",
    }
    assert set(FILES["aiLogos"]) == {*expected_logos, "NOTICE.md"}
    for name, expected in expected_logos.items():
        assert FILES["aiLogos"][name] == expected and expected in notice, name
        assert (icons / name).stat().st_size < 24 * 1024
        with Image.open(icons / name) as image:
            assert image.format == "PNG" and image.size == (640, 640) and not image.is_animated
            alpha = image.convert("RGBA").getchannel("A")
            assert alpha.getextrema() == (0, 255), name
            if name == "gemini.png":
                # The sparkle must not become a solid square when printed without SVG mask support.
                assert alpha.getpixel((320, 320)) == 255
                assert all(alpha.getpixel((x, y)) == 0 for x in (96, 544) for y in (96, 544))
    print(len(expected_logos), "static PNG logos, transparency, hashes and license checked", flush=True)
    for group in ("epub", "mathtranslations", "rosepine", "mathemagic", "manuscript", "essays", "academic"):
        assert "README.md" in FILES[group], group
    assert [name for name in FILES["epub"] if name.endswith(".epub")] == ["reference-book/reference.epub"]
    assert FILES["mathtranslations"]["article/logo.pdf"] == FILES["mathtranslations"]["book/logo.pdf"]
    assert FILES["epub"]["chapter.xhtml"] == FILES["manuscript"]["epub/chapter.xhtml"]
    studio_epub(base / "epub")
    for group in ("manuscript", "essays", "academic"):
        studio_epub(base / group / "epub")
    for file in FILES["epub"]:
        if file.endswith(".epub"):
            epub(base / "epub" / file)
    if args.tex:
        evidence = ROOT / ".local/evidence"
        evidence.mkdir(parents=True, exist_ok=True)
        out = Path(mkdtemp(prefix="templates-", dir=evidence))
        print(out.name, flush=True)
        test_statement_links(base, out)
        for group in FILES:
            for file in FILES[group]:
                if file.endswith(("/main.tex", "/white.tex", "/warm.tex")):
                    tex(base, out, group, file)


if __name__ == "__main__":
    main()
