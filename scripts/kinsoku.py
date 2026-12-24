#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
kinsoku.py — JLREQ line-breaking rules for the PDF pipeline (Python mirror of web/core/kinsoku.mjs).

Both implementations are checked against the same fixture (tests/fixtures/kinsoku-cases.json) by
tests/kinsoku.test.mjs and tests/test_kinsoku.py, so the web and PDF paths agree on every rule.
"""
import re
import unicodedata
from typing import Dict, List, Optional

OPENING_BRACKETS = "‘“（〔［｛〈《「『【⦅〘〖«〝([{｟"
CLOSING_BRACKETS = "’”）〕］｝〉》」』】⦆〙〗»〟)]}｠"
HYPHENS = "‐〜゠–～"
RANGE_DASHES = "〜～–"
DIVIDING_PUNCT = "？！‼⁇⁈⁉?!"
MIDDLE_DOTS = "・：；:;"
FULL_STOPS = "。．."
COMMAS = "、，,"
ITERATION_MARKS = "ヽヾゝゞ々〻"
PROLONGED_SOUND = "ー"
SMALL_KANA = "ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ"
POSTFIX_UNITS = "％%‰‱°′″℃℉¢㏄㎜㎝㎞㎏㎎㎡㍉㌔㌢㍍㌘㌧㌃㌶㍑㍗㌍㌦㌣㌫㍊"
INSEPARABLE = "—―…‥⸺⸻"

LINE_START_PROHIBITED = set(
    CLOSING_BRACKETS + HYPHENS + DIVIDING_PUNCT + MIDDLE_DOTS + FULL_STOPS + COMMAS
    + ITERATION_MARKS + PROLONGED_SOUND + SMALL_KANA + POSTFIX_UNITS
)
LINE_END_PROHIBITED = set(OPENING_BRACKETS)

_INVISIBLE = re.compile("[\u2060\u200b\u00ad\ufeff]")
_DIGIT = re.compile(r"^[0-9０-９]$")
_KANJI_DIGIT = set("〇一二三四五六七八九十百千万億兆")
_KANJI_MAGNITUDE = set("十百千万億兆")
_NUMERIC_SEPARATOR = set(",.:，．：")
_PREFIX_EXTRA = set("#＃№±＋-－+")


def _is_digit(ch: str) -> bool:
    return bool(ch) and bool(_DIGIT.match(ch))


def _is_currency(ch: str) -> bool:
    return bool(ch) and unicodedata.category(ch) == "Sc"


def _is_ideograph(ch: str) -> bool:
    if not ch:
        return False
    if ch in "々〆ヵヶ":
        return True
    cp = ord(ch)
    return (
        0x4E00 <= cp <= 0x9FFF or 0x3400 <= cp <= 0x4DBF or 0x20000 <= cp <= 0x2FA1F or 0xF900 <= cp <= 0xFAFF
    )


def check_break(before: str, after: str) -> Dict[str, Optional[str]]:
    """Can a line break between `before` (end of a line) and `after` (start of the next)?"""
    tail = list(_INVISIBLE.sub("", before or ""))[-2:]
    head = list(_INVISIBLE.sub("", after or ""))[:2]
    a = tail[-1] if tail else ""
    p2 = tail[0] if len(tail) == 2 else ""
    b = head[0] if head else ""
    n2 = head[1] if len(head) > 1 else ""
    if not a or not b or a.isspace() or b.isspace():
        return {"allowed": True, "rule": None}
    if a == b and a in INSEPARABLE:
        return {"allowed": False, "rule": "inseparable"}
    if b in LINE_START_PROHIBITED:
        return {"allowed": False, "rule": "line-start"}
    if a in LINE_END_PROHIBITED:
        return {"allowed": False, "rule": "line-end"}
    if _is_digit(a) and _is_digit(b):
        return {"allowed": False, "rule": "number"}
    if _is_digit(a) and b in _NUMERIC_SEPARATOR and _is_digit(n2):
        return {"allowed": False, "rule": "number"}
    if a in _NUMERIC_SEPARATOR and _is_digit(p2) and _is_digit(b):
        return {"allowed": False, "rule": "number"}
    if (_is_currency(a) or a in _PREFIX_EXTRA) and _is_digit(b):
        return {"allowed": False, "rule": "prefix-unit"}
    if _is_digit(a) and (_is_currency(b) or 0x3380 <= ord(b) <= 0x33FF):
        return {"allowed": False, "rule": "postfix-unit"}
    if _is_digit(a) and _is_ideograph(b):
        return {"allowed": False, "rule": "number-counter"}
    if a in _KANJI_MAGNITUDE and (_is_digit(p2) or p2 in _KANJI_DIGIT) and _is_ideograph(b) and b not in _KANJI_DIGIT:
        return {"allowed": False, "rule": "number-counter"}
    if a in _KANJI_DIGIT and b in _KANJI_DIGIT:
        return {"allowed": False, "rule": "kanji-number"}
    if a in HYPHENS and _is_digit(b) and _is_digit(p2):
        return {"allowed": False, "rule": "number-range"}
    return {"allowed": True, "rule": None}


def is_break_allowed(before: str, after: str) -> bool:
    return bool(check_break(before, after)["allowed"])


def is_range_break(before: str, after: str) -> bool:
    """A range broken right after its dash (`10:30〜／18:00`): JLREQ allows it, only segmentation avoids it."""
    dash = _INVISIBLE.sub("", before or "")[-1:]
    return bool(dash) and dash in RANGE_DASHES and check_break(before, after)["rule"] == "number-range"


def merge_kinsoku_tokens(tokens: List[str]) -> List[str]:
    """Merge adjacent tokens whose boundary JLREQ forbids as a line break (idempotent)."""
    out: List[str] = []
    for tok in tokens:
        if not tok:
            continue
        if out and not out[-1].isspace() and not tok.isspace() and not is_break_allowed(out[-1], tok):
            out[-1] += tok
            continue
        out.append(tok)
    return out


def find_kinsoku_violations(lines: List[str]) -> List[Dict[str, object]]:
    """JLREQ violations between consecutive rendered lines (visible text); `10:30〜／18:00` is not one."""
    issues = []
    for i in range(len(lines) - 1):
        raw = lines[i] or ""
        if raw[-1:].isspace():
            continue
        before = raw.rstrip()
        after = (lines[i + 1] or "").lstrip()
        if not before or not after:
            continue
        r = check_break(before, after)
        if not r["allowed"] and not is_range_break(before, after):
            issues.append({"line": i + 1, "rule": r["rule"], "context": f"…{before[-6:]} / {after[:6]}…"})
    return issues
