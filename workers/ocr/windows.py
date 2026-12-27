"""A second, independent local implementation. No third-party OCR packages."""
from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import tempfile
from typing import Callable

import pymupdf as pdf
from document import Block, Page, Problem, clean, record, sha256
from owned import run_owned_process, ProcessError


def _text(value):
    # Windows inserts a space between each Chinese token, including punctuation.
    symbols = r"\u3400-\u9fff\uf900-\ufaff，。、？！：；“”‘’《》（）…—"
    return re.sub(fr"(?<=[{symbols}]) +(?=[{symbols}])", "", clean(value).strip())


def _page(data, source, scale):
    n = source.number+1
    result = Page(n, "ocr", [], [f"第 {n} 页使用系统文字识别，仅还原文字行，请核对图表和段落。"])
    for line in data["lines"]:
        text = _text(line["text"])
        if not text:
            continue
        bounds = pdf.Rect()
        for word in line["words"]:
            x, y, w, h = word["box"]
            bounds |= pdf.Rect(x/scale, y/scale, (x+w)/scale, (y+h)/scale)
        if bounds.is_empty:
            raise Problem("DELIVERY", "系统识别缺少原始行位置。")
        box = list((bounds & source.rect) * source.derotation_matrix)
        level = 1 if len(text) < 48 and re.match(r"^第[一二三四五六七八九十百零〇\d]+[章卷篇部]", text) else 0
        result.blocks.append(Block("heading" if level else "paragraph", text, box, level))
    if not result.blocks:
        raise Problem("COVERAGE", f"第 {n} 页未识别到文字，请改用版面识别或检查原件。")
    return result


@dataclass
class WindowsZh:
    executable: Path
    cancelled: Callable[[], bool]
    notify: Callable

    def is_set(self):
        return self.cancelled()

    def recognize(self, source: Path, pages: list[int], work: Path):
        results = []
        keys = {"SYSTEMROOT", "WINDIR", "COMSPEC", "SYSTEMDRIVE", "PROGRAMFILES", "PROGRAMFILES(X86)",
                "PROGRAMDATA", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "LOCALAPPDATA", "APPDATA",
                "PATHEXT", "PATH", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"}
        env = {key: value for key, value in os.environ.items() if key.upper() in keys}
        cmd = [self.executable, "-NoLogo", "-NoProfile", "-NonInteractive", "-File",
               Path(__file__).with_name("windows.ps1").resolve()]
        with pdf.open(source) as doc, tempfile.TemporaryDirectory(prefix="dwt-win-") as temp:
            env.update(TEMP=temp, TMP=temp)
            for i in range(0, len(pages), 8):
                group = work / f"ocr-{i//8+1:03}"
                group.mkdir()
                batch = pages[i:i+8]
                scales = {}
                for n in batch:
                    if self.cancelled():
                        raise Problem("CANCELLED", "已取消识别。")
                    page = doc[n-1]
                    s = scales[n] = min(3, 2450/max(page.rect.width, page.rect.height))
                    page.get_pixmap(matrix=pdf.Matrix(s, s), alpha=False).save(group/f"page-{n:06}.png")
                record(group/"batch.json", {"physical_pages": batch, "engine": "Windows.Media.Ocr",
                                            "language": "zh-Hans-CN", "scales": scales})
                try:
                    state = run_owned_process(cmd, cwd=group, env=env, log_path=group/"process.log",
                                              timeout=300, cancel_event=self)
                except (OSError, ProcessError) as exc:
                    raise Problem("OCR_START", "本机系统文字识别未能启动。") from exc
                if self.cancelled() or state["status"] == "cancelled":
                    raise Problem("CANCELLED", "已取消识别。")
                if state["status"] != "done" or not state["cleanup_verified"]:
                    raise Problem("OCR_SETUP", "请检查 Windows 简体中文 OCR 语言包及脚本运行策略，或切换识别器。")
                try:
                    hashes = {}
                    for n in batch:
                        path = group/f"page-{n:06}.json"
                        data = json.loads(path.read_text(encoding="utf-8"))
                        results.append(_page(data, doc[n-1], scales[n]))
                        hashes[n] = sha256(path)
                    record(group/"receipt.json", {"sha256": hashes, "page_count": len(batch)})
                except (ValueError, KeyError, TypeError, OSError) as exc:
                    raise Problem("DELIVERY", "系统文字识别没有交付完整的逐页记录。") from exc
                self.notify("ocr", len(results), len(pages))
        return results
