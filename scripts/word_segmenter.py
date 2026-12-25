#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
word_segmenter.py — Morphological Word-Boundary Engine for Japanese Editorial Typesetting

Uses Janome (pure-Python IPADIC morphological analyzer) to segment Japanese text into minimal
indivisible lexical word units (<wbr> + CSS `word-break: keep-all; text-align: justify;`):
  - NEVER breaks inside an atomic word (確保, 醸成, モノ, お金, 大規模, 不足, 大型, 危機, トイレ, etc.)
  - ALLOWS clean breaks between constituent words of compound nouns (安全 | 確保, 出店者 | 売上, 大規模 | 催事)
  - Glues prefixes forward and suffixes, particles, auxiliaries, and closing punctuation backward
  - Inserts Unicode WORD JOINER (\u2060) around internal brackets/hyphens where UAX #14 would leak breaks

Since 2026-12 the PDF pipeline segments HTML with the web engine itself (`scripts/segment_html.mjs`, needs Node),
so print and web share one segmenter and one set of JLREQ kinsoku rules. This Janome segmenter remains as the
fallback (`engine="python"`, or when Node is missing) and now also merges kinsoku-forbidden boundaries.
"""
import os
import re
import shutil
import subprocess
from typing import Iterable, List

try:
    from .kinsoku import merge_kinsoku_tokens
except ImportError:  # executed as a plain script
    from kinsoku import merge_kinsoku_tokens

_TOK = None


def _tokenizer():
    """Janome is only needed by the legacy Python segmenter (engine="python"); import it on first use."""
    global _TOK
    if _TOK is None:
        from janome.tokenizer import Tokenizer

        _TOK = Tokenizer()
    return _TOK

_SEGMENT_HTML_MJS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "segment_html.mjs")

OPEN_BR = set("「『（【〔〈《［｛([\"“‘")
CLOSE_BR = set("」』）】〕〉》］｝)]\"”’。、．，・：；！？!?％%")
WORD_JOINER = "\u2060"

DEFAULT_PROTECTED_TERMS = [
    "サプライチェーン", "パートナーシップ", "エレクトロニクス", "インバウンド",
    "レジリエンス", "コンベンション", "Uターン",
    "お願い申し上げます。", "まいりたいと存じます。",
]

# Optional domain dictionary (pass via `extra_protected=MUNICIPAL_EVENT_TERMS` when needed)
MUNICIPAL_EVENT_TERMS = [
    "デジタルスタンプ", "シャトルバス", "バイオトイレ", "スポーツ大会", "SA・PA",
    "市外客", "県外客", "市内客", "県内市外", "テント席", "休憩席", "手洗い場", "着脱場",
]


def is_kanji(s: str) -> bool:
    return bool(s) and all(("\u4e00" <= c <= "\u9fff") or c == "々" for c in s)


def segment_japanese_words(text: str, extra_protected: Iterable[str] = ()) -> List[str]:
    """Segment Japanese prose into minimal indivisible editorial word units."""
    terms = sorted(set(DEFAULT_PROTECTED_TERMS) | set(extra_protected), key=len, reverse=True)
    prot_re = re.compile("(" + "|".join(re.escape(w) for w in terms) + ")") if terms else None

    chunks = prot_re.split(text) if prot_re else [text]
    items = []
    for ch in chunks:
        if not ch:
            continue
        if prot_re and prot_re.fullmatch(ch):
            items.append([ch, "名詞", "固有名詞"])
            continue
        sub_parts = re.split(r"(・|／|：|\s+)", ch)
        for sp in sub_parts:
            if not sp:
                continue
            if sp.isspace():
                items.append([sp, "記号", "空白"])
                continue
            if sp in ("・", "／", "："):
                items.append([sp, "記号", "一般"])
                continue
            for t in _tokenizer().tokenize(sp):
                p = t.part_of_speech.split(",")
                items.append([t.surface, p[0], p[1]])

    # Pass 1: Merge numbers, eras, dates, units, URLs, ASCII words, and contiguous Katakana words
    m1 = []
    for surf, p0, p1 in items:
        if m1:
            ps, pp0, pp1 = m1[-1]
            if ps.startswith(("http://", "https://", "URL：http")) or (
                ps.endswith("URL：") and surf.startswith("http")
            ):
                if not re.match(r"^[\s　）)]", surf):
                    m1[-1][0] += surf
                    continue
            if re.search(r"[0-9A-Za-z.,:=\-]$", ps) and re.match(
                r"^[0-9A-Za-z.,:=\-%％万円億兆人名件店舗社回年ヶカ月日車線倍割歳号丁目番地]+$",
                surf,
            ):
                m1[-1][0] += surf
                m1[-1][1] = "名詞"
                continue
            if re.search(r"(?:令和|昭和|平成|第|約|n=|p\.|〒|国道|県道|TEL：|\d+年|\d+月|\d+丁目)$", ps) and re.match(
                r"^[0-9０-９]", surf
            ):
                m1[-1][0] += surf
                m1[-1][1] = "名詞"
                continue
            if re.search(r"[0-9０-９](?:年|月|カ|ヶ|丁)?$", ps) and re.match(
                r"^(?:年度|年|月|日|カ年|ヶ月|カ月|時間|分|秒|万|億|兆|円|％|%|人|名|件|店|店舗|回|台|車線|km|m|超|規模|強|弱|余|号|目)$",
                surf,
            ):
                m1[-1][0] += surf
                m1[-1][1] = "名詞"
                continue
            if re.search(r"[\u30A1-\u30FA\u30FC-\u30FF]$", ps) and re.match(
                r"^[\u30A1-\u30FA\u30FC-\u30FF]+$", surf
            ):
                m1[-1][0] += surf
                continue
        m1.append([surf, p0, p1])

    # Pass 2: Merge prefixes (接頭詞), demonstratives, and leading 1-kanji noun modifiers
    m2 = []
    i = 0
    while i < len(m1):
        surf, p0, p1 = m1[i]
        if i + 1 < len(m1):
            nsurf, np0, np1 = m1[i + 1]
            if p0 == "接頭詞" or surf in (
                "この", "その", "あの", "どの", "同", "各", "全", "本", "新", "旧", "現", "次", "前",
                "総", "好", "高", "多", "大", "小", "再", "未", "非", "不", "無", "一", "両", "諸",
            ):
                if not all(c in CLOSE_BR or c in OPEN_BR or c.isspace() for c in nsurf):
                    m1[i + 1][0] = surf + nsurf
                    i += 1
                    continue
            prev_is_noun = bool(m2) and m2[-1][1] == "名詞"
            if len(surf) == 1 and is_kanji(surf) and p0 == "名詞" and not prev_is_noun and np0 == "名詞":
                m1[i + 1][0] = surf + nsurf
                i += 1
                continue
        m2.append([surf, p0, p1])
        i += 1

    # Pass 3: Attach opening brackets forward
    m2b = []
    i = 0
    while i < len(m2):
        surf, p0, p1 = m2[i]
        if all(c in OPEN_BR for c in surf) and i + 1 < len(m2):
            m2[i + 1][0] = surf + m2[i + 1][0]
            i += 1
            continue
        m2b.append([surf, p0, p1])
        i += 1

    # Pass 4: Attach suffixes, 1-kanji tail nouns, auxiliaries, particles, and closing punctuation backward
    m3 = []
    for surf, p0, p1 in m2b:
        if m3:
            ps, pp0, pp1 = m3[-1]
            attach_back = False
            if all(c in CLOSE_BR for c in surf):
                attach_back = True
            elif p1 == "接尾" or (surf in ("可能", "可能性", "不能", "不可欠") and pp0 == "名詞"):
                attach_back = True
            elif p0 in ("助詞", "助動詞"):
                attach_back = True
            elif p0 in ("動詞", "形容詞") and p1 == "非自立":
                if len(surf) == 1 or not ps.endswith(("て", "で")):
                    attach_back = True
            elif pp0 == "動詞" and p0 == "動詞" and len(ps) <= 3 and not ps.endswith(("て", "で")):
                attach_back = True
            elif pp0 == "名詞" and surf in ("する", "し", "さ", "せ", "できる", "でき") and len(ps) <= 4:
                attach_back = True
            elif len(surf) == 1 and is_kanji(surf) and p0 == "名詞" and pp0 == "名詞":
                attach_back = True
            if attach_back:
                m3[-1][0] += surf
                if p0 in ("動詞", "形容詞", "助動詞", "助詞"):
                    m3[-1][1] = p0
                continue
        m3.append([surf, p0, p1])

    # JLREQ kinsoku / 分離禁止 (same rules as web/core/kinsoku.mjs): never leave a forbidden boundary.
    return merge_kinsoku_tokens([x[0] for x in m3])


def protect_internal_breaks(token: str) -> str:
    """Insert WORD JOINER (\u2060) inside indivisible tokens to block UAX #14 bracket/hyphen leaks."""
    if len(token) <= 1:
        return token
    token = re.sub(r"([」』）】〕〉》］｝)％%])(?=[^\s])", r"\1" + WORD_JOINER, token)
    token = re.sub(r"([「『（【〔〈《(])", r"\1" + WORD_JOINER, token)
    core, trail = token[:-1], token[-1]
    core = core.replace("-", "-" + WORD_JOINER).replace("〜", "〜" + WORD_JOINER)
    if "SA・PA" in token:
        return token.replace("SA・PA", f"SA{WORD_JOINER}・{WORD_JOINER}PA")
    return core + trail


WAO_TOKEN_RE = re.compile(
    r"([A-Za-z][A-Za-z0-9.+#\-_\u2060']*(?:\s+[A-Za-z0-9][A-Za-z0-9.+#\-_\u2060']*)*)"
)


def isolate_wao_tokens_html(segment_str: str) -> str:
    """Wrap inline ALL CAPS (.ed-caps) and mixed/lowercase Latin (.ed-latin) while skipping HTML entities."""
    chunks = re.split(r"(&[A-Za-z0-9#]+;)", segment_str)
    out = []
    for ch in chunks:
        if ch.startswith("&") and ch.endswith(";"):
            out.append(ch)
            continue

        def _wrap(m):
            tok = m.group(0)
            clean = tok.replace(WORD_JOINER, "")
            if re.search(r"[a-z]", clean):
                return f'<span class="ed-latin">{tok}</span>'
            if len(re.findall(r"[A-Z]", clean)) >= 2:
                return f'<span class="ed-caps">{tok}</span>'
            return tok

        out.append(WAO_TOKEN_RE.sub(_wrap, ch))
    return "".join(out)


def segment_html_for_typesetting(
    html_str: str,
    extra_protected: Iterable[str] = (),
    wao_isolate: bool = True,
    engine: str = "auto",
    direction: str = "horizontal",
) -> str:
    """
    Segment HTML for typesetting. engine="auto" (default) uses the web engine through Node when available
    (identical output to `formatEditorialHtml`), engine="js" requires it, engine="python" forces Janome.
    """
    node = shutil.which("node")
    if engine in ("auto", "js") and node and os.path.exists(_SEGMENT_HTML_MJS):
        cmd = [node, _SEGMENT_HTML_MJS]
        if not wao_isolate:
            cmd.append("--no-wao")
        if direction == "vertical":
            cmd.append("--vertical")
        protect = [p for p in extra_protected if p]
        if protect:
            cmd += ["--protect", *protect]
        return subprocess.run(cmd, input=html_str, text=True, capture_output=True, check=True).stdout
    if engine == "js":
        raise RuntimeError("engine='js' needs Node.js (node) on PATH")
    return _segment_html_python(html_str, extra_protected=extra_protected, wao_isolate=wao_isolate)


def _segment_html_python(
    html_str: str, extra_protected: Iterable[str] = (), wao_isolate: bool = True
) -> str:
    """
    Insert <wbr> strictly at valid morphological word boundaries across HTML text nodes
    (preserving <svg>, <pre>, <code>, <style>, <script> blocks and .nowrap / .prop-badge spans untouched),
    and optionally isolate inline Latin (.ed-latin) & ALL CAPS (.ed-caps) tokens for Wao-konshoku harmony.
    Pair with CSS `word-break: keep-all; text-align: justify;`.
    """
    stashed_blocks = []

    def _stash_block(m):
        stashed_blocks.append(m.group(0))
        return f"<x-stash-{len(stashed_blocks) - 1}/>"

    staged = re.sub(
        r"<(svg|pre|code|style|script)\b[^>]*>.*?</\1>",
        _stash_block,
        html_str,
        flags=re.DOTALL | re.IGNORECASE,
    )

    parts = re.split(r"(<[^>]+>)", staged)
    skip_depth = 0
    out = []
    for idx, part in enumerate(parts):
        if part.startswith("<"):
            if re.match(r"^<span\b", part, flags=re.IGNORECASE) and (
                skip_depth > 0
                or re.search(r'class=["\'][^"\']*\b(?:nowrap|ed-nowrap|prop-badge|ed-optical)\b', part)
            ):
                skip_depth += 1
            elif re.match(r"^</span>", part, flags=re.IGNORECASE) and skip_depth > 0:
                skip_depth -= 1
            out.append(part)
        else:
            if skip_depth > 0 or not part or part.isspace():
                out.append(part)
                continue
            m_ws = re.match(r"^(\s*)(.*?)(\s*)$", part, flags=re.DOTALL)
            lead_ws, body, trail_ws = m_ws.group(1), m_ws.group(2), m_ws.group(3)
            if not body:
                out.append(part)
                continue
            from html import escape as _html_esc, unescape as _html_unesc

            raw_body = _html_unesc(body)
            words = segment_japanese_words(raw_body, extra_protected=extra_protected)
            buf = []
            for w in words:
                if w.isspace():
                    buf.append(w)
                else:
                    sw = _html_esc(protect_internal_breaks(w), quote=False)
                    if buf and not buf[-1].isspace():
                        buf.append("<wbr>")
                    buf.append(isolate_wao_tokens_html(sw) if wao_isolate else sw)
            joined = "".join(buf)
            if idx >= 2 and parts[idx - 1].startswith("</") and re.match(
                r"^[はがをにでとのへやも、。）」』】]", body
            ):
                joined = WORD_JOINER + joined
            out.append(f"{lead_ws}{joined}{trail_ws}")

    res = "".join(out)
    for i, blk in enumerate(stashed_blocks):
        res = res.replace(f"<x-stash-{i}/>", blk)
    return res


def main():
    import sys
    import argparse

    ap = argparse.ArgumentParser(
        description="Insert morphological <wbr> and UAX#14 Word Joiners into HTML for Japanese Hakogumi typesetting."
    )
    ap.add_argument("input", nargs="?", default="-", help="Input HTML file path (default: stdin '-')")
    ap.add_argument("-o", "--output", default="-", help="Output HTML file path (default: stdout '-')")
    ap.add_argument(
        "--protect",
        nargs="*",
        default=[],
        help="Additional indivisible proper nouns or phrases to protect from internal splitting",
    )
    args = ap.parse_args()

    if args.input == "-":
        src = sys.stdin.read()
    else:
        with open(args.input, "r", encoding="utf-8") as f:
            src = f.read()

    out_html = segment_html_for_typesetting(src, extra_protected=args.protect)

    if args.output == "-":
        sys.stdout.write(out_html)
    else:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(out_html)


if __name__ == "__main__":
    main()
