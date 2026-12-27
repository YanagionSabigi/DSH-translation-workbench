"""Prepare selectable text, fallback images and native TeX from one notation pass."""
from __future__ import annotations

from hashlib import sha256 as hash_bytes
import json
import os
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory

from document import Problem, record, sha256
from owned import ProcessError, run_owned_process

_HINT = re.compile(r"\$|\\[\[\(]|⟦AT:math:")


def _render(work, inputs, stop):
    helper = Path(__file__).with_name("math.cjs")
    if not helper.is_file():
        helper = Path(__file__).resolve().parents[2] / "packages" / "math" / "worker.ts"
    node = os.environ.get("DSH_TRANSLATION_NODE") or shutil.which("node")
    if not node or not helper.is_file():
        raise Problem("MATH_SETUP", "未找到离线公式排版组件。请检查 Node.js 和插件安装。")
    keys = {"SYSTEMROOT", "WINDIR", "PATH", "PATHEXT", "TEMP", "TMP", "TMPDIR", "HOME"}
    env = {k:v for k,v in os.environ.items() if k.upper() in keys}
    with TemporaryDirectory(dir=work, prefix="equations-") as folder:
        base = Path(folder)
        record(base/"input.json", inputs)
        try:
            result = run_owned_process([node, "--max-old-space-size=384", helper],
                                       cwd=base, env=env, cancel_event=stop,
                                       timeout=120, log_path=work/"math.log")
        except (ProcessError, OSError) as exc:
            raise Problem("MATH_SETUP", "不能启动离线公式排版组件，请检查 Node.js。") from exc
        if result["status"] == "cancelled":
            raise Problem("CANCELLED", "已取消公式排版。")
        output = base/"result.json"
        if (result["status"] != "done" or not result["cleanup_verified"] or not output.is_file()
                or output.stat().st_size > 100 * 1024 * 1024):
            raise Problem("MATH_SETUP", "公式排版未完成，请检查工作台安装和作业目录下的 math.log。")
        return json.loads(output.read_text(encoding="utf-8"))


def _image(work, graphic):
    import pymupdf as pdf
    raw = graphic["svg"].encode("utf-8")
    key = "math-" + hash_bytes(graphic["source"].encode() + raw).hexdigest()[:32]
    path = "media/" + key + ".png"
    dest = work / path
    dest.parent.mkdir(exist_ok=True)
    # 100 pixels per em is approximately 650 dpi at 11 pt. Cap very long equations.
    with pdf.open(stream=raw, filetype="svg") as doc:
        page = doc[0]
        zoom = min(1, 5000 / page.rect.width, 1900 / page.rect.height)
        pix = page.get_pixmap(matrix=pdf.Matrix(zoom, zoom), alpha=True)
        if not any(pix.samples[3::4]):
            raise Problem("MATH", "公式没有可见字形，请检查公式内容。")
        data = pix.tobytes("png")
        if dest.exists():
            if dest.is_symlink() or sha256(dest) != hash_bytes(data).hexdigest():
                raise Problem("CHANGED", "已有的公式图形校验失败。")
        else:
            with dest.open("xb") as out:
                out.write(data)
    return {"id": key, "path": path, "sha256": hash_bytes(data).hexdigest(),
            "alt": graphic["alt"], "math_source": graphic["source"],
            "height_em": round(graphic["height"], 5), "width_em": round(graphic["width"], 5),
            "baseline_em": round(graphic["baseline"], 5)}


def _lists(block):
    yield block["inline"]
    for row in block.get("rows", []):
        for i, cell in enumerate(row):
            if isinstance(cell, str) and _HINT.search(cell):
                cell = row[i] = {"inline": [{"text": cell}]}
            if isinstance(cell, dict):
                yield cell["inline"]


# Treat a terminal plain-text label as editorial metadata. Neither the label
# nor \tag itself needs to enter the general formula language.
_TAG = re.compile(r'(?<!\\)\\tag(\*?)\s*\{([A-Za-z0-9\u3400-\u9fff.():,，：（） \-–]{1,32})\}$')


def _tagged(value):
    text = value.strip()
    for left, right in [(r'\[', r'\]'), ('$$', '$$')]:
        if not (text.startswith(left) and text.endswith(right)):
            continue
        body = text[len(left):-len(right)].strip()
        match = _TAG.search(body)
        if match and match[2].strip():
            expr = body[:match.start()].strip()
            if expr and right not in expr and left not in expr and r'\tag' not in expr:
                return left+expr+right, match[2] if match[1] else '('+match[2]+')'
    return value, None


def prepare_math(work, book, stop=None, fallback=None, *, images=True, breakdown=None):
    """Convert math on a publication copy. Preserve source strings for later proofs."""
    pending = {}
    parents = []
    titles = []
    for number, chapter in enumerate(book["chapters"], 1):
        label = chapter["title"]
        if chapter.get("title_inline"):
            group = {"kind": "title", "id": chapter.get("title_source"), "inline": chapter["title_inline"]}
            titles.append((chapter, group))
            for part in group["inline"]:
                value = part.get("text", "")
                if "code" not in part.get("styles", []) and _HINT.search(value):
                    pending.setdefault(value, None)
                    parents.append((group, 0, group["inline"], part, f"第 {number} 章", value, None))
        elif _HINT.search(label):
            # Preserve display content separately from plain navigation labels.
            part = {"text":label}
            group = {"kind":"title", "id":chapter.get("title_source"), "inline":[part]}
            titles.append((chapter,group))
            pending.setdefault(label,None)
            parents.append((group,0,group["inline"],part, f"第 {number} 章", label, None))
    count = len(book["chapters"])
    for number, chapter in enumerate(book["chapters"] + book.get("notes", []), 1):
        location = f"第 {number} 章" if number <= count else f"第 {number-count} 条注释"
        for index, block in enumerate(chapter["blocks"], 1):
            if block["kind"] == "verse":
                continue
            for items in _lists(block):
                for part in items:
                    value = part.get("text", "")
                    if "code" not in part.get("styles", []) and _HINT.search(value):
                        key, label = (value, None)
                        if (len(items) == 1 and items is block["inline"] and
                                block["kind"] in ("paragraph", "formula") and not block.get("equation_label")):
                            key, label = _tagged(value)
                        pending.setdefault(key, None)
                        parents.append((block, index, items, part, location, key, label))
    if not pending:
        return _math_count(book, breakdown)
    inputs = list(pending)
    cache = {}
    for start in range(0, len(inputs), 160):
        group = inputs[start:start+160]
        result = _render(work, group, stop)
        for value, segments in zip(group, result["parts"], strict=True):
            if segments is None:
                continue
            parts = []
            for entry in segments:
                if "text" in entry:
                    parts.append(entry)
                else:
                    g = result["graphics"][entry["formula"]]
                    if g["source"] not in cache:
                        if "unicode" in g:
                            spec = {"math_source": g["source"], "formula_kind": g["kind"],
                                    "unicode": g["unicode"], "alt": g["unicode"]}
                            if "tex" in g:
                                # The explicit chemical subset is lowered to ordinary, validated TeX.
                                spec["tex_source"] = r"\[" + g["tex"] + r"\]" if g["display"] else (
                                    r"\(" + g["tex"] + r"\)")
                        else:
                            spec = _image(work, g) if images else {"math_source": g["source"], "alt": g["alt"]}
                        cache[g["source"]] = spec
                    parts.append({"asset": cache[g["source"]], "display": g["display"]})
            pending[value] = parts

    failed = set()
    for block, index, items, original, location, key, label in parents:
        if id(block) in failed:
            continue
        segments = pending[key]
        page = block.get("page")
        if page and not block.get("page_unknown"):
            location += f"，第 {page} 页"
        if label and not (segments and len(segments)==1 and segments[0].get("display")):
            segments = None
        if not segments:
            if fallback and fallback(block):
                failed.add(id(block))
                continue
            if block["kind"] == "title":
                raise Problem("MATH", f"{location}标题中的公式无法排版，请对照原件检查命令与定界符。")
            raise Problem("MATH", f"{location}，第 {index} 个正文块的公式无法排版。请在会话提示词中选择排版，对照原件修复。")
        if (len(segments)==1 and len(items)==1 and segments[0].get("display") and items is block["inline"]
                and block["kind"] in ("paragraph","formula")):
            asset = segments[0]["asset"]
            if label:
                block["equation_label"] = label
                asset = {**asset, "math_source": original["text"], "tex_source": asset.get("tex_source", key)}
            block.update(kind="formula", inline=[], asset=asset)
            continue
        if block["kind"] == "formula" and "asset" not in block:
            raise Problem("MATH", f"{location}，第 {index} 个正文块的独立公式格式有误。")
        where = next(i for i, child in enumerate(items) if child is original)
        replacement = []
        for part in segments:
            if "asset" in part:
                entry = {"asset":part["asset"]}
                if part.get("display") and items is block["inline"] and block["kind"] in ("paragraph","quote"):
                    entry["display"] = True
                replacement.append(entry)
            else:
                replacement.append({**original, **part})
        items[where:where+1] = replacement
    for chapter, group in titles:
        if id(group) in failed:
            # A scanned heading failed rendering. Keep its printed original
            # in reading order with the existing physical-page proof anchor.
            chapter.pop("title_source", None)
            chapter["title"] = f"第 {group['page']} 页标题（见原图）"
            chapter["blocks"].insert(0,group)
        elif any("asset" in part for part in group["inline"]):
            chapter["title_inline"] = group["inline"]
            chapter["title"] = "".join(part.get("text", part.get("asset", {}).get("alt", ""))
                                       for part in group["inline"])
    return _math_count(book, breakdown)


def _math_count(book, breakdown=None):
    if breakdown is not None:
        breakdown.update(mathText=0, chemistryText=0, images=0)
    def count(node):
        if isinstance(node,dict):
            if breakdown is not None and "math_source" in node:
                if node.get("unicode"):
                    breakdown["chemistryText" if node["formula_kind"] == "chemistry" else "mathText"] += 1
                elif node.get("path"):
                    breakdown["images"] += 1
            return int("math_source" in node) + sum(count(v) for v in node.values())
        if isinstance(node,list):
            return sum(count(v) for v in node)
        return 0
    return count(book["chapters"]) + count(book.get("notes", []))
