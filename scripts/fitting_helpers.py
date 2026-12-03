#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
fitting_helpers.py — HTML Post-Processing Utilities for Japanese Editorial Hakogumi & Micro-Fitting

Provides drop-in helpers for Pandoc / Markdown -> HTML -> Chromium PDF pipelines:
  - sanitize_pandoc_tables(): Strips Pandoc <colgroup> and inline text-align styles.
  - apply_editorial_nowrap(): Wraps compound numbers+units, Japanese dates, and polite closings
    in <span class="nowrap"> outside HTML tags without touching <svg> blocks.
  - apply_heading_budoux(): Applies BudouX phrase wrapping ONLY to headings (h1-h4), never body prose.
  - apply_micro_fitting(): Attaches .fit-tight-* / .fit-loose-* classes to targeted <p>/<li>/<td> blocks.
"""
import os
import re
import shutil
import subprocess
from typing import Iterable, Optional, Tuple

DEFAULT_NOWRAP_PATTERN = re.compile(
    r"("
    r"(?:令和|昭和|平成)\d+年(?:\d+月(?:\d+日)?|度)?"
    r"|\d{4}年(?:\d+月(?:\d+日)?)?"
    r"|約?[0-9,]+(?:\.[0-9]+)?(?:兆円|億円|万円超|万円|円|％|%|人規模|人|名|件超|件|店舗|店|社|回|カ年|車線|km|m|kg|g|台|倍|割)"
    r"|n=\d+"
    r"|p\.\d+"
    r"|〒\d{3}-\d{4}"
    r"|\d{2,4}-\d{2,4}-\d{4}"
    r"|\d+丁目\d+-\d+"
    r"|お願い申し上げます。|まいりたいと存じます。"
    r")"
)


def sanitize_pandoc_tables(html_str: str) -> str:
    """Remove Pandoc's auto-generated <colgroup> and inline text-align styles on <th>/<td>."""
    html_str = re.sub(r"<colgroup>.*?</colgroup>", "", html_str, flags=re.DOTALL)
    html_str = re.sub(r'\s+style="text-align:\s*(?:left|center|right);?"', "", html_str)
    return html_str


def apply_editorial_nowrap(
    html_str: str,
    pattern: re.Pattern = DEFAULT_NOWRAP_PATTERN,
    extra_terms: Iterable[str] = (),
) -> str:
    """Wrap inseparable compound tokens in <span class="nowrap"> outside HTML tags and <svg>."""
    active_pattern = pattern
    extra_list = [re.escape(t) for t in extra_terms if t]
    if extra_list:
        merged = pattern.pattern[:-1] + "|" + "|".join(extra_list) + ")"
        active_pattern = re.compile(merged)

    # Protect <svg>, <pre>, <code>, <style>, and <script> blocks completely
    stashed_blocks = []

    def _stash_blk(m):
        stashed_blocks.append(m.group(0))
        return f"<x-svg-{len(stashed_blocks) - 1}/>"

    staged = re.sub(
        r"<(svg|pre|code|style|script)\b[^>]*>.*?</\1>",
        _stash_blk,
        html_str,
        flags=re.DOTALL | re.IGNORECASE,
    )

    parts = re.split(r"(<[^>]+>)", staged)
    in_nowrap = 0
    out = []
    for part in parts:
        if part.startswith("<"):
            if 'class="nowrap"' in part:
                in_nowrap += 1
            elif part == "</span>" and in_nowrap > 0:
                in_nowrap -= 1
            out.append(part)
        else:
            if in_nowrap == 0 and part:
                part = active_pattern.sub(r'<span class="nowrap">\1</span>', part)
            out.append(part)

    result = "".join(out)
    for idx, blk in enumerate(stashed_blocks):
        result = result.replace(f"<x-svg-{idx}/>", blk)
    return result


def apply_heading_budoux(html_str: str, parser=None) -> str:
    """Apply BudouX phrase segmentation strictly to h1-h4 display headings (falls back gracefully if budoux is absent)."""
    if parser is None:
        try:
            import budoux
            parser = budoux.load_default_japanese_parser()
        except ImportError:
            return html_str

    def _tr(m):
        if 'class="ed-optical"' in m.group(0):
            return m.group(0)
        return parser.translate_html_string(m.group(0))

    return re.sub(r"<h[1-4][^>]*>.*?</h[1-4]>", _tr, html_str, flags=re.DOTALL)


_SMALL_KANA_PY = set("ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ")
_OPEN_BOTH_PY = set("いりこにへノハト")
_OPEN_L_PY = set("くしつてとらるろわをんスフマムヤユヨラリルレロワヲン")
_OPEN_R_PY = set("くしつてとへらりるれろイクトヒフヘホリルレ")


def _py_glyph_profile(ch: str):
    cp = ord(ch)
    if ch in _SMALL_KANA_PY:
        return ("small_kana", 0.25, 0.23, 0.35)
    if ch in ("ー", "〜", "—"):
        return ("chouon", 0.14, 0.14, 0.34)
    if 0x3041 <= cp <= 0x3096:
        l_edge = 0.21 if ch in _OPEN_BOTH_PY else (0.19 if ch in _OPEN_L_PY else 0.13)
        r_edge = 0.21 if ch in _OPEN_BOTH_PY else (0.20 if ch in _OPEN_R_PY else 0.13)
        if ch in "まもむめぬねあおうわ":
            l_edge, r_edge = 0.11, 0.12
        return ("hiragana", l_edge, r_edge, 0.54)
    if 0x30A1 <= cp <= 0x30FA:
        l_edge = 0.22 if ch in _OPEN_BOTH_PY else (0.20 if ch in _OPEN_L_PY else 0.15)
        r_edge = 0.22 if ch in _OPEN_BOTH_PY else (0.21 if ch in _OPEN_R_PY else 0.15)
        return ("katakana", l_edge, r_edge, 0.50)
    if 0x4E00 <= cp <= 0x9FFF or ch == "々":
        if ch in "一二三七十厂刀力":
            return ("kanji", 0.12, 0.12, 0.45)
        return ("kanji", 0.06, 0.06, 0.88)
    if 0x41 <= cp <= 0x5A:
        return ("latin_upper", 0.10, 0.10, 0.68)
    if 0x61 <= cp <= 0x7A:
        return ("latin_lower", 0.08, 0.08, 0.64)
    return ("other", 0.09, 0.09, 0.65)


def apply_optical_headings_html(html_str: str, extra_protected: Iterable[str] = ()) -> str:
    """
    Apply 3-character sliding-window optical kerning + Wao `.ed-latin` / `.ed-caps` isolation
    + semantic `<wbr>` boundaries to plain-text `<h1>` and `<h2>` headings for PDF parity (v2.0).
    """
    from html import escape as _esc, unescape as _unesc
    from scripts.word_segmenter import segment_japanese_words

    def _transform_heading(m):
        tag, attrs, inner = m.group(1), m.group(2) or "", m.group(3)
        if "<" in inner:
            return m.group(0)
        text = _unesc(inner).strip()
        if not text or not re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", text):
            return m.group(0)

        word_segs = segment_japanese_words(text, extra_protected=extra_protected)
        wbr_indices = set()
        acc = 0
        for w in word_segs[:-1]:
            acc += len(w)
            wbr_indices.add(acc)

        chars = list(text)
        profs = [_py_glyph_profile(c) for c in chars]
        n_pairs = len(chars) - 1
        raw_k = [0.0] * max(0, n_pairs)
        palt_overtrimmed = set("としらりくてへちこにょゅゃっ")

        for i in range(n_pairs):
            k1 = profs[i][0]
            k2 = profs[i + 1][0]
            c1 = chars[i]
            if k1 == "latin_lower" and k2 == "latin_lower":
                raw_k[i] = 0.0
                continue
            if k1 == "latin_upper" and k2 == "latin_upper":
                raw_k[i] = 0.042
                continue
            if (k1 in ("kanji", "hiragana", "katakana", "small_kana", "chouon")) != (
                k2 in ("kanji", "hiragana", "katakana", "small_kana", "chouon")
            ):
                raw_k[i] = 0.0
                continue
            # Display headings in editorial-hakogumi.css use Mincho (`A1 Mincho` / `Hiragino Mincho`) with `"palt" 1, "kern" 1`,
            # which ALREADY shaves -20%..-32% off narrow kana (`と`, `し`, `ら`)! Restore calm personal space especially at `kana <-> kanji` (`と和`, `行と`)!
            if k1 == "kanji" and k2 == "kanji":
                raw_k[i] = 0.024
            elif (k1 == "kanji") != (k2 == "kanji") and k2 not in ("chouon",) and k1 not in ("chouon",):
                raw_k[i] = 0.048 if c1 == "と" else (0.042 if c1 in palt_overtrimmed else 0.028)
            elif k1 == "chouon" or k2 == "chouon":
                raw_k[i] = -0.008
            elif k1 == "small_kana" or k2 == "small_kana":
                raw_k[i] = 0.010
            elif k1 == "hiragana" and k2 == "hiragana":
                raw_k[i] = 0.044 if c1 == "と" else (0.036 if c1 in palt_overtrimmed else 0.022)
            else:
                raw_k[i] = 0.014

        # 3-char sliding-window smoothing across CJK triads
        bal = list(raw_k)
        for _ in range(2):
            nxt = list(bal)
            for i in range(1, n_pairs):
                if all(
                    profs[j][0] in ("kanji", "hiragana", "katakana", "small_kana", "chouon")
                    for j in (i - 1, i, i + 1)
                ):
                    diff = bal[i] - bal[i - 1]
                    nxt[i - 1] = round(max(-0.045, min(0.085, nxt[i - 1] + diff * 0.18)), 4)
                    nxt[i] = round(max(-0.045, min(0.085, nxt[i] - diff * 0.18)), 4)
            bal = nxt

        pieces = []
        idx = 0
        while idx < len(chars):
            if idx in wbr_indices:
                pieces.append("<wbr>")
            if re.match(r"[A-Za-z]", chars[idx]):
                j = idx + 1
                while j < len(chars) and j not in wbr_indices and re.match(r"[A-Za-z0-9.+#\-_']", chars[j]):
                    j += 1
                run_txt = "".join(chars[idx:j])
                if re.search(r"[a-z]", run_txt):
                    pieces.append(f'<span class="ed-latin">{_esc(run_txt)}</span>')
                    idx = j
                    continue
                if len(re.findall(r"[A-Z]", run_txt)) >= 2:
                    pieces.append(f'<span class="ed-caps">{_esc(run_txt)}</span>')
                    idx = j
                    continue
            tr = bal[idx] if idx < n_pairs else 0.0
            esc_c = _esc(chars[idx])
            if abs(tr) >= 0.008:
                pieces.append(f'<span style="letter-spacing:{tr}em">{esc_c}</span>')
            else:
                pieces.append(esc_c)
            idx += 1

        return f'<{tag}{attrs}><span class="ed-optical">{"".join(pieces)}</span></{tag}>'

    return re.sub(r"<(h[12])(\s[^>]*)?>(.*?)</\1>", _transform_heading, html_str, flags=re.DOTALL | re.IGNORECASE)


def apply_micro_fitting(html_str: str, rules: Iterable[Tuple[str, str]]) -> str:
    """
    Attach micro-tracking classes (e.g. 'fit-tight-2', 'fit-loose-1') to <p>, <li>, or <td>
    elements containing a unique target text snippet.
    """
    for snippet, cls_name in rules:
        if snippet in html_str:
            pat = re.compile(
                r"<(p|li|td)(\s[^>]*)?>((?:(?!</?\1\b).)*?"
                + re.escape(snippet)
                + r"(?:(?!</?\1\b).)*?)</\1>",
                flags=re.DOTALL,
            )

            def _inject(m):
                tag, attrs, inner = m.group(1), m.group(2) or "", m.group(3)
                if 'class="' in attrs:
                    attrs = re.sub(r'class="([^"]*)"', rf'class="\1 {cls_name}"', attrs, count=1)
                else:
                    attrs = f'{attrs} class="{cls_name}"'
                return f"<{tag}{attrs}>{inner}</{tag}>"

            html_str = pat.sub(_inject, html_str)
    return html_str


def find_chromium_binary() -> str:
    """Locate Chrome / Chromium across macOS, Linux, and Windows (or $CHROME_BIN)."""
    env_bin = os.environ.get("CHROME_BIN")
    if env_bin and os.path.exists(env_bin):
        return env_bin

    for cmd in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"):
        found = shutil.which(cmd)
        if found:
            return found

    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path

    raise FileNotFoundError(
        "Could not locate Chrome/Chromium binary. Install Google Chrome or Chromium, or set CHROME_BIN=/path/to/chrome."
    )


def render_html_to_pdf(html_path: str, pdf_path: str, chrome_bin: Optional[str] = None) -> None:
    """Render an HTML file to PDF via Headless Chrome/Chromium across macOS, Linux, and Windows."""
    binary = chrome_bin or find_chromium_binary()
    abs_html = os.path.abspath(html_path)
    abs_pdf = os.path.abspath(pdf_path)
    cmd = [
        binary,
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        f"--print-to-pdf={abs_pdf}",
        abs_html,
    ]
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        cmd.insert(1, "--no-sandbox")
    subprocess.run(cmd, check=True)
