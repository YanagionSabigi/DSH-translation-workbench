"""Offline, line-based OCR. Do not import Paddle or run a probe during PDF inspection."""
from __future__ import annotations

from dataclasses import dataclass
import json
import math
import os
from pathlib import Path
import re
import tempfile
from typing import Callable

import pymupdf as pdf
from document import Block, Page, Problem, clean, record, sha256
from owned import run_owned_process, ProcessError


@dataclass(frozen=True)
class Installation:
    id: str
    label: str
    program: Path
    data: Path
    profile: str


def _path(value):
    if not value or len(value) >= 2048 or value.startswith(("//", "\\\\")) or re.search(r'[\x00-\x1f"]', value):
        return None
    item = Path(value)
    return item if item.is_absolute() else None


def _model(folder):
    return ((folder/"inference.pdiparams").is_file() and (folder/"inference.yml").is_file() and
            ((folder/"inference.json").is_file() or (folder/"inference.pdmodel").is_file()))


def local_engines(env):
    """Re-check each local installation before use, including its language data."""
    suffix = ".exe" if os.name == "nt" else ""
    cli = _path(env.get("DSH_TRANSLATION_PADDLEOCR_EXE"))
    models = _path(env.get("DSH_TRANSLATION_PADDLEOCR_MODELS"))
    profile = env.get("DSH_TRANSLATION_PADDLEOCR_MODEL", "")
    if (cli and cli.name.lower() == "paddleocr"+suffix and cli.is_file() and models and
            re.fullmatch(r"PP-OCRv(?:6_(?:medium|small|tiny)|[45]_(?:server|mobile))", profile) and
            all(_model(models/(profile+"_"+part)) for part in ("det", "rec"))):
        python = next((cli.with_name(p+suffix) for p in ("python", "python3") if cli.with_name(p+suffix).is_file()), None)
        if python:
            yield Installation("paddleocr", "PaddleOCR · "+profile, python, models, profile)

    cli = _path(env.get("DSH_TRANSLATION_TESSERACT_EXE"))
    data = _path(env.get("DSH_TRANSLATION_TESSDATA"))
    language = env.get("DSH_TRANSLATION_TESSERACT_LANG", "")
    if (cli and cli.name.lower() == "tesseract"+suffix and cli.is_file() and data and
            re.fullmatch(r"chi_(?:sim|tra)(?:\+eng)?|eng", language) and
            all((data/(part+".traineddata")).is_file() for part in language.split("+"))):
        names = {"chi_sim": "简体中文", "chi_tra": "繁体中文", "eng": "英文"}
        label = "Tesseract · "+"＋".join(names[p] for p in language.split("+"))
        yield Installation("tesseract", label, cli, data, language)


def _paddle_lines(raw, image):
    data = json.loads(raw)
    if data["image"] != image:
        raise ValueError("page")
    arrays = [data[field] for field in ("rec_texts", "rec_polys", "rec_scores")]
    if not all(isinstance(v, list) for v in arrays):
        raise ValueError("OCR arrays")
    for text, poly, score in zip(*arrays, strict=True):
        if (not isinstance(text, str) or not math.isfinite(score) or len(poly) != 4 or
                any(len(point) != 2 or not all(math.isfinite(x) for x in point) for point in poly)):
            raise ValueError("OCR result")
        xs, ys = zip(*poly)
        yield text, (min(xs), min(ys), max(xs), max(ys))


def _tesseract_lines(raw):
    rows = raw.splitlines()
    header = "level page_num block_num par_num line_num word_num left top width height conf text"
    if not rows or rows[0].split("\t") != header.split():
        raise ValueError("TSV header")
    lines = {}
    for row in rows[1:]:
        fields = row.split("\t", 11)
        if len(fields) != 12 or fields[1] != "1" or fields[0] not in ("1", "2", "3", "4", "5"):
            raise ValueError("TSV page")
        if fields[0] != "5" or not fields[11].strip():
            continue
        key = tuple(int(n) for n in fields[2:5])
        x, y, width, height = map(int, fields[6:10])
        if min(x, y) < 0 or min(width, height) <= 0:
            raise ValueError("TSV box")
        words, bounds = lines.setdefault(key, ([], pdf.Rect()))
        words.append(fields[11].strip())
        bounds.include_rect(pdf.Rect(x, y, x+width, y+height))
    # Tesseract emits individual Chinese tokens. Preserve spaces between Latin words.
    cjk = r"\u3400-\u9fff\uf900-\ufaff，。、？！：；“”‘’《》（）…—"
    for words, box in lines.values():
        yield re.sub(fr"(?<=[{cjk}]) +(?=[{cjk}])", "", " ".join(words)), tuple(box)


def _page(rows, source, scale, engine):
    n = source.number+1
    page = Page(n, "ocr", [], [f"第 {n} 页使用 {engine} 按行识别，请对照原图核对分栏、图表和公式。"])
    for value, bounds in rows:
        text = clean(value).strip()
        if not text:
            continue
        x0, y0, x1, y1 = (v/scale for v in bounds)
        if not (-1 <= x0 < x1 <= source.rect.width+1 and -1 <= y0 < y1 <= source.rect.height+1):
            raise ValueError("line outside page")
        rect = (pdf.Rect(x0, y0, x1, y1) & source.rect) * source.derotation_matrix
        if rect.is_empty:
            raise ValueError("empty line")
        level = int(len(text) < 48 and bool(re.match(r"^第[一二三四五六七八九十百零〇\d]+[章卷篇部]", text)))
        page.blocks.append(Block("heading" if level else "paragraph", text, list(rect), level))
    if not page.blocks:
        raise Problem("COVERAGE", f"第 {n} 页未识别到文字，请检查语言和原件，或切换识别器。")
    return page


def _environment(temp):
    allowed = {"SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE", "PROGRAMFILES", "PROGRAMFILES(X86)",
               "PROGRAMDATA", "PATHEXT", "PATH", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"}
    env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
    # Keep caches local to this run. Models are mandatory and supplied explicitly.
    env.update(TEMP=temp, TMP=temp, TMPDIR=temp, HOME=temp, USERPROFILE=temp, APPDATA=temp, LOCALAPPDATA=temp,
               XDG_CACHE_HOME=temp, PADDLE_PDX_CACHE_HOME=temp, PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK="True",
               HF_HUB_OFFLINE="1", MODELSCOPE_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
               HF_HUB_DISABLE_TELEMETRY="1", CUDA_VISIBLE_DEVICES="-1", OMP_THREAD_LIMIT="4",
               OMP_NUM_THREADS="4", MKL_NUM_THREADS="4")
    return env


@dataclass
class LineOCR:
    config: Installation
    cancelled: Callable[[], bool]
    notify: Callable

    def is_set(self):
        return self.cancelled()

    def _run(self, args, root, env, timeout):
        name = self.config.label.split(" · ")[0]
        try:
            state = run_owned_process([self.config.program, *args], cwd=root, env=env,
                                      log_path=root/"process.log", timeout=timeout, cancel_event=self)
        except (OSError, ProcessError) as exc:
            raise Problem("OCR_START", f"{name} 未能启动，请重新扫描本机工具。") from exc
        if self.cancelled() or state["status"] == "cancelled":
            raise Problem("CANCELLED", "已取消识别。")
        if state["status"] == "timeout":
            raise Problem("OCR_TIMEOUT", f"{name} 识别超时，请检查本机运行环境或缩小页码范围。")
        if state["status"] != "done" or not state["cleanup_verified"]:
            raise Problem("OCR_FAILED", f"{name} 未能完成识别，请检查本地安装和识别配置。")

    def recognize(self, source: Path, pages: list[int], work: Path):
        results = []
        config = self.config
        paddle = config.id == "paddleocr"
        with pdf.open(source) as doc, tempfile.TemporaryDirectory(prefix="dwt-ocr-") as temp:
            env = _environment(temp)
            for i in range(0, len(pages), 8):
                batch = pages[i:i+8]
                group = work/f"ocr-{i//8+1:03}"
                group.mkdir()
                images, scales = {}, {}
                for n in batch:
                    if self.cancelled():
                        raise Problem("CANCELLED", "已取消识别。")
                    page = doc[n-1]
                    s = scales[n] = min(3, 2800/max(page.rect.width, page.rect.height))
                    images[n] = f"page-{n:06}.png"
                    page.get_pixmap(matrix=pdf.Matrix(s, s), alpha=False).save(group/images[n])
                record(group/"batch.json", {"physical_pages": batch, "engine": config.id,
                                            "profile": config.profile, "scales": scales})
                if paddle:
                    runner = Path(__file__).with_name("paddle_runner.py").resolve()
                    self._run(["-I", "-B", "-X", "utf8", runner, config.data, config.profile, *images.values()],
                              group, env, 180+120*len(batch))
                hashes = {}
                for n, image in images.items():
                    if self.cancelled():
                        raise Problem("CANCELLED", "已取消识别。")
                    stem = Path(image).stem
                    if not paddle:
                        self._run([image, stem, "--tessdata-dir", config.data, "-l", config.profile,
                                   "--dpi", str(max(70, round(scales[n]*72))), "-c", "tessedit_create_tsv=1"],
                                  group, env, 180)
                    path = group/(stem+(".json" if paddle else ".tsv"))
                    try:
                        if path.is_symlink() or not path.is_file() or path.stat().st_size > 16*1024*1024:
                            raise ValueError("invalid delivery")
                        raw = path.read_text(encoding="utf-8-sig")
                        rows = _paddle_lines(raw, image) if paddle else _tesseract_lines(raw)
                        results.append(_page(rows, doc[n-1], scales[n], config.label))
                        hashes[n] = sha256(path)
                    except (ValueError, OSError, KeyError, TypeError, OverflowError) as exc:
                        raise Problem("DELIVERY", f"第 {n} 页的本机识别结果不完整，请重新识别。") from exc
                    self.notify("ocr", len(results), len(pages))
                record(group/"receipt.json", {"sha256": hashes, "page_count": len(batch)})
        return results
