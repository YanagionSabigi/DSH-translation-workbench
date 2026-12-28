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
    assert chapter.find(".//{*}blockquote") is not None
    assert not chapter.findall(".//{*}script")
    css = (folder / "book.css").read_text(encoding="utf-8")
    assert "url(" not in css and "@import" not in css and "font-size: 1.9em" in css
    assert css.count("{") == css.count("}") and "text-indent:" in css
    print(folder.parent.name, "EPUB stylesheet and chapter checked", flush=True)


def tex(base, out, group, file):
    import pymupdf
    kind, name = file.split("/")
    folder = out / (group + "-" + kind + "-" + Path(name).stem)
    folder.mkdir()
    for member in FILES[group]:
        if member.startswith(kind + "/") and (member.endswith(".tex") or member == f"{kind}/logo.pdf"):
            shutil.copyfile(base / group / member, folder / Path(member).name)
    for _ in range(2):
        subprocess.run(["xelatex", "-no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", name],
                       cwd=folder, check=True, stdout=subprocess.DEVNULL, timeout=90,
                       env={**os.environ, "openin_any": "p", "openout_any": "p"})
    log = (folder / Path(name).with_suffix(".log")).read_text(encoding="utf-8", errors="replace")
    assert "Missing character:" not in log and "There were undefined references" not in log, folder
    with pymupdf.open(folder / Path(name).with_suffix(".pdf")) as pdf:
        assert len(pdf) and any(page.get_text().strip() for page in pdf)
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
    expected_logos = {
        "openai.svg": "5a28b637ffcde9e25fcac5790b7ac24fbaa3fd591f955062ec2c6021618e400a",
        "anthropic.svg": "c89653a9edd5cb712368cde82196cd50914fb9e28a77cb5723a7f71a60ac5fc0",
        "gemini.svg": "cda2df6631d5fa227de3fa04ed78cf354f910ba92a9f086e7455655c10ad9d09",
        "qwen.svg": "31b4be86e7c19494e81823892e608ab161026c4bdd08474b55834fec1767ba8c",
    }
    assert set(FILES["aiLogos"]) == {*expected_logos, "NOTICE.md"}
    for name, expected in expected_logos.items():
        assert FILES["aiLogos"][name] == expected, name
        raw = (base / "aiLogos" / name).read_bytes()
        assert b"<!DOCTYPE" not in raw.upper() and b"<!ENTITY" not in raw.upper(), name
        root = ET.fromstring(raw)
        assert root.tag == "{http://www.w3.org/2000/svg}svg", name
        for element in root.iter():
            tag = element.tag.rsplit("}", 1)[-1].lower()
            assert tag not in {"script", "foreignobject", "iframe", "object", "embed", "animate",
                              "animatemotion", "animatetransform", "set", "a", "image"}, (name, tag)
            for key, value in element.attrib.items():
                attr = key.rsplit("}", 1)[-1].lower()
                assert not attr.startswith("on"), (name, attr)
                if attr in {"href", "src"}:
                    assert not urlsplit(value).scheme and not value.startswith("//"), (name, value)
            assert "javascript:" not in (element.text or "").lower(), name
            assert "url(" not in (element.text or "").lower() and "@import" not in (element.text or "").lower(), name
    notice = (base / "aiLogos" / "NOTICE.md").read_text(encoding="utf-8")
    for url in (
        "https://commons.wikimedia.org/wiki/File:OpenAI_wordmark_2017.svg",
        "https://commons.wikimedia.org/wiki/File:Anthropic_logo.svg",
        "https://commons.wikimedia.org/wiki/File:Google_Gemini_icon_2025.svg",
        "https://commons.wikimedia.org/wiki/File:Qwen_Logo.svg",
        "https://github.com/QwenLM/Qwen/blob/main/LICENSE",
    ):
        assert url in notice, url
    assert "Apache-2.0" in notice and "trademark" in notice.lower() and "endorsement" in notice.lower()
    print("4 exact static logo SVGs, hashes, sources and license notices checked", flush=True)
    for group in ("epub", "mathtranslations", "rosepine", "manuscript", "essays", "academic"):
        assert "README.md" in FILES[group], group
    assert [name for name in FILES["epub"] if name.endswith(".epub")] == ["reference-book/reference.epub"]
    assert FILES["mathtranslations"]["article/logo.pdf"] == FILES["mathtranslations"]["book/logo.pdf"]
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
        for group in FILES:
            for file in FILES[group]:
                if file.endswith(("/main.tex", "/white.tex")):
                    tex(base, out, group, file)


if __name__ == "__main__":
    main()
