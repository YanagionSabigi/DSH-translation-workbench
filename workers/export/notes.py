"""Link only explicitly typed, unambiguous OCR notes. Raw pages stay untouched."""
from collections import defaultdict
import re
from unicodedata import normalize

from document import identifier

_DIGITS = r"[0-9０-９]{1,3}"
_MARK = rf"\[{_DIGITS}\]|［{_DIGITS}］|〔{_DIGITS}〕|【{_DIGITS}】|[①-⑳]"
_PREFIX = re.compile(rf"(?P<mark>{_MARK}|{_DIGITS}(?:[.．](?=\s)|、))\s*")
_TOKEN = re.compile(r"(?i:https?://|www\.)\S+|\\[()[\]$]|\$\$?|`+|⟦|⟧|(?P<mark>"+_MARK+")")
_PAIRS = {r"\(": r"\)", r"\[": r"\]", "$": "$", "$$": "$$", "⟦": "⟧"}


def _label(match):
    return normalize("NFKC", match["mark"]).strip("[]〔〕【】.、")


def _references(text):
    end = None
    for m in _TOKEN.finditer(text):
        token = m[0]
        if end:
            if token == end:
                end = None
        elif token in _PAIRS:
            end = _PAIRS[token]
        elif token.startswith("`"):
            end = token
        elif m["mark"]:
            yield m


def attach_notes(book, pages):
    candidates = {b.source_id for page in pages for b in page.blocks if b.is_footnote}
    if not candidates:
        return
    unresolved = defaultdict(int)
    for chapter in book["chapters"]:
        blocks = chapter["blocks"]
        bodies, counts = defaultdict(list), defaultdict(int)
        for b in blocks:
            if b["id"] not in candidates:
                continue
            parts = b["inline"]
            text = parts[0].get("text", "") if parts else ""
            match = _PREFIX.match(text)
            if not match or (len(parts) == 1 and not text[match.end():].strip()):
                unresolved[b["page"]] += 1
                continue
            bodies[b["page"], _label(match)].append((b, match.end()))
        refs = []
        for b in blocks:
            if b["kind"] not in ("paragraph", "quote") or b["id"] in candidates:
                continue
            for part in b["inline"]:
                if "code" in part.get("styles", ()):
                    continue
                for match in _references(part.get("text", "")):
                    key = b["page"], _label(match)
                    if key in bodies:
                        refs.append((b, part, match, key))
                        counts[key] += 1
        for key, entries in bodies.items():
            if len(entries) != 1 or counts[key] != 1:
                unresolved[key[0]] += len(entries)

        # Different pages may restart numbering. Keep the printed marker as evidence.
        removed, replacements = set(), defaultdict(list)
        for b, part, match, key in refs:
            if len(bodies[key]) != 1 or counts[key] != 1:
                continue
            body, offset = bodies[key][0]
            first = body["inline"][0]
            first["text"] = first["text"][offset:]
            if not first["text"]:
                body["inline"].pop(0)
            removed.add(body["id"])
            nid, label = identifier(), str(len(removed))
            book["notes"].append(dict(id=nid, chapter=chapter["id"], label=label,
                original_label=match[0], blocks=[body],
                association_evidence=f"page {key[0]}, unique mark {match[0]} in block {b['id']}"))
            replacements[id(part)].append((match, dict(id=identifier(), note=nid, label=label,
                                                       original_label=match[0])))
        chapter["blocks"] = [b for b in blocks if b["id"] not in removed]
        for b in chapter["blocks"]:
            updated = []
            for part in b["inline"]:
                edits = replacements.get(id(part))
                if not edits:
                    updated.append(part)
                    continue
                text, start = part["text"], 0
                for match, ref in edits:
                    if match.start() > start:
                        updated.append({**part, "text": text[start:match.start()]})
                    updated.append(ref)
                    start = match.end()
                if start < len(text):
                    updated.append({**part, "text": text[start:]})
            b["inline"] = updated

    warnings = []
    for page in pages:
        if count := unresolved.get(page.number):
            warning = f"第 {page.number} 页有 {count} 条脚注无法唯一对应同章同页的正文注号，已在原位保留，请核对。"
            page.issues.insert(0, warning)
            warnings.append(warning)
    book["issues"][:0] = warnings
