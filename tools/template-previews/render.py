"""Render only the repository's public samples. See README.md for prerequisites."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import mkdtemp
from zipfile import ZipFile

import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests/export"))
import prompt_templates as samples

TEMPLATES = samples.SOURCE / "templates"
DEST = TEMPLATES / "preview"
CLASSICS = ("manuscript", "essays", "academic")
WIDTH = 850


def verify_sources(requested):
    # Verify bytes before passing any source to XeLaTeX or Chromium.
    groups = {
        "all": ("rosepine", "mathemagic", "mathtranslations", "epub", *CLASSICS),
        "epub": ("epub", *CLASSICS),
        "classic": CLASSICS,
        "rosepine": ("rosepine",),
        "mathemagic": ("mathemagic",),
        "mathtranslations": ("mathtranslations",),
    }
    for group in groups[requested]:
        for name, expected in samples.FILES[group].items():
            source = TEMPLATES / group / name
            if (source.is_symlink() or not source.resolve().is_relative_to(TEMPLATES.resolve())
                    or hashlib.sha256(source.read_bytes()).hexdigest() != expected):
                raise ValueError(f"Unexpected template {group}/{name}")


def save(image, path):
    height = round(WIDTH * image.height / image.width)
    page = image.convert("RGB").resize((WIDTH, height), Image.Resampling.LANCZOS)
    page.save(path, "WEBP", quality=92, method=6)
    with Image.open(path) as result:
        result.load()
        if result.size != page.size or result.is_animated or result.info.keys() & {"exif", "xmp", "icc_profile"}:
            raise ValueError(f"Invalid page image {path.name}")


def print_pages(out, key, source, pages):
    # Reuse the two-pass, no-shell-escape smoke test in a fresh directory.
    group, kind, name = source.split("/")
    stem = Path(name).stem
    samples.tex(TEMPLATES, out, group, f"{kind}/{name}")
    folder = out / f"{group}-{kind}-{stem}"
    with pymupdf.open(folder / f"{stem}.pdf") as pdf:
        for index, (number, marker) in enumerate(pages, 1):
            page = pdf[number - 1]
            text = "".join(page.get_text().split())
            if marker not in text or "??" in text:
                raise ValueError(f"Review {key} page {number} before changing the sample")
            scale = 2 * WIDTH / page.rect.width
            pixels = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
            image = Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples)
            target = out / (key + ("" if index == 1 else f".{index}") + ".webp")
            save(image, target)
            print(f"{target.name} <- {folder.name}/{stem}.pdf p. {number}", flush=True)


def epub_pages(out):
    # The standard EPUB includes a whole book. Use chapter two for the table,
    # block quote and endnote. The other three presets ship one XHTML chapter.
    standard = TEMPLATES / "epub"
    with ZipFile(standard / "reference-book/reference.epub") as archive:
        chapter = archive.read("EPUB/chapter-two.xhtml").decode("utf-8")
    pages = {"epub": [chapter, (standard / "book.css").read_text(encoding="utf-8")]}
    for name in CLASSICS:
        base = TEMPLATES / name / "epub"
        pages["epub." + name] = [(base / file).read_text(encoding="utf-8")
                                  for file in ("chapter.xhtml", "book.css")]
    subprocess.run(["node", Path(__file__).with_name("epub.mjs")], cwd=out,
                   input=json.dumps(pages).encode("utf-8"), check=True, timeout=90)
    for key in pages:
        with Image.open(out / f"{key}.png") as image:
            save(image, out / f"{key}.webp")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence-dir", type=Path, default=ROOT / ".local/template-previews")
    parser.add_argument("--group", choices=("all", "epub", "classic", "rosepine", "mathemagic", "mathtranslations"),
                        default="all")
    parser.add_argument("--write", action="store_true", help="Update the UI's checked-in samples")
    args = parser.parse_args()
    verify_sources(args.group)
    args.evidence_dir.mkdir(parents=True, exist_ok=True)
    out = Path(mkdtemp(prefix="run-", dir=args.evidence_dir.resolve()))
    print(out, flush=True)
    if args.group in ("all", "epub"):
        epub_pages(out)
    if args.group in ("all", "rosepine"):
        for key, name in (("rosepine", "main.tex"), ("rosepine.white", "white.tex")):
            print_pages(out, key + ".book", "rosepine/book/" + name, [(5, "数学环境"), (9, "定理2.4")])
            print_pages(out, key + ".article", "rosepine/article/" + name, [(3, "数学环境"), (4, "公式与图表")])
    if args.group in ("all", "mathemagic"):
        for key, name in (("mathemagic", "main.tex"), ("mathemagic.warm", "warm.tex")):
            print_pages(out, key + ".book", "mathemagic/book/" + name, [(3, "直线上的正交投影")])
            print_pages(out, key + ".article", "mathemagic/article/" + name, [(2, "直线上的正交投影")])
    if args.group in ("all", "mathtranslations"):
        print_pages(out, "mathtranslations.book", "mathtranslations/book/main.tex",
                    [(5, "数学环境"), (6, "公式与图表")])
        print_pages(out, "mathtranslations.article", "mathtranslations/article/main.tex",
                    [(3, "数学环境"), (4, "公式与图表")])
    if args.group in ("all", "classic"):
        for name in CLASSICS:
            print_pages(out, name, f"{name}/print/main.tex", [(2, "海潮之前")])
    files = sorted(out.glob("*.webp"))
    print(len(files), "pages,", sum(f.stat().st_size for f in files), "bytes")
    if args.write:
        DEST.mkdir(parents=True, exist_ok=True)
        if DEST.resolve() != DEST:
            raise ValueError("Unexpected preview destination")
        for page in files:
            target = DEST / page.name
            if target.is_symlink() or (target.exists() and target.stat().st_nlink != 1):
                raise ValueError(f"Linked preview {page.name}")
            if not target.exists() or target.read_bytes() != page.read_bytes():
                shutil.copyfile(page, target)


if __name__ == "__main__":
    main()
