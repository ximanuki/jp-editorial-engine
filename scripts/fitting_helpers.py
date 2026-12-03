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


def _tokenize_optical_units_py(text: str):
    """Split text into indivisible optical units, preserving standard Latin ligatures (ffi, ffl, ff, fi, fl)."""
    units = []
    i = 0
    n = len(text)
    while i < n:
        tri = text[i : i + 3]
        if tri in ("ffi", "ffl"):
            units.append(tri)
            i += 3
            continue
        bi = text[i : i + 2]
        if bi in ("fi", "fl", "ff"):
            units.append(bi)
            i += 2
            continue
        units.append(text[i])
        i += 1
    return units


def apply_optical_headings_html(html_str: str, extra_protected: Iterable[str] = ()) -> str:
    """
    Prepare `<h1>`–`<h3>` display headings with semantic `<wbr>` boundaries, `.ed-sr-only` accessibility text,
    and `data-ed-u="1"` unit spans (covering Japanese, Wao-konshoku, and pure English headings) so
    `scripts/prekern_html.mjs` solves exact 2D `<canvas>` pixel-contour kerning before PDF rendering.
    """
    from html import escape as _esc, unescape as _unesc
    from scripts.word_segmenter import segment_japanese_words

    def _transform_heading(m):
        tag, attrs, inner = m.group(1), m.group(2) or "", m.group(3)
        if "<" in inner:
            return m.group(0)
        text = _unesc(inner).strip()
        if not text:
            return m.group(0)

        has_jp = bool(re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", text))
        word_segs = segment_japanese_words(text, extra_protected=extra_protected) if has_jp else re.split(r"(\s+)", text)
        word_segs = [w for w in word_segs if w]

        wbr_indices = set()
        acc = 0
        for w in word_segs[:-1]:
            acc += len(_tokenize_optical_units_py(w))
            if not w.isspace():
                wbr_indices.add(acc)

        units = _tokenize_optical_units_py(text)
        pieces = []
        idx = 0
        while idx < len(units):
            if idx in wbr_indices:
                pieces.append("<wbr>")
            if re.match(r"^[A-Za-z0-9]+$", units[idx]):
                j = idx + 1
                while j < len(units) and j not in wbr_indices and re.match(r"^[A-Za-z0-9.+#\-_']+$", units[j]):
                    j += 1
                grp = units[idx:j]
                joined = "".join(grp)
                cls = "ed-caps-optical" if (not re.search(r"[a-z]", joined) and len(re.findall(r"[A-Z]", joined)) >= 2) else "ed-latin-optical"
                inner_spans = "".join(f'<span data-ed-u="1">{_esc(u)}</span>' for u in grp)
                pieces.append(f'<span class="{cls}">{inner_spans}</span>')
                idx = j
                continue
            pieces.append(f'<span data-ed-u="1">{_esc(units[idx])}</span>')
            idx += 1

        return (
            f'<{tag}{attrs}><span class="ed-optical">'
            f'<span class="ed-sr-only">{_esc(text)}</span>'
            f'<span aria-hidden="true">{"".join(pieces)}</span>'
            f"</span></{tag}>"
        )

    return re.sub(r"<(h[1-3])(\s[^>]*)?>(.*?)</\1>", _transform_heading, html_str, flags=re.DOTALL | re.IGNORECASE)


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
