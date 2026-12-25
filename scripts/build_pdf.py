#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_pdf.py — One-Command Markdown-to-Hakogumi PDF Builder & Auditor

Converts a Japanese Markdown document into an editorial A4 PDF using Pandoc +
morphological <wbr> segmentation + Headless Chrome/Chromium, then optionally runs
the 5-point PyMuPDF coordinate audit.

Usage:
  python3 scripts/build_pdf.py report.md -o report.pdf --audit
  python3 scripts/build_pdf.py booklet.md -o booklet.pdf --preset luxury --tracking 0.14em --audit
"""
import os
import re
import sys
import shutil
import html as html_lib
import argparse
import subprocess

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
sys.path.insert(0, REPO_ROOT)

from scripts.word_segmenter import segment_html_for_typesetting
from scripts.fitting_helpers import (
    sanitize_pandoc_tables,
    apply_optical_headings_html,
    apply_heading_budoux,
    render_html_to_pdf,
)


def main():
    ap = argparse.ArgumentParser(
        description="Build a Japanese Hakogumi A4 PDF from Markdown and optionally run coordinate auditing."
    )
    ap.add_argument("markdown", help="Input Markdown file (.md)")
    ap.add_argument("-o", "--output", default="", help="Output PDF path (default: <input>.pdf)")
    ap.add_argument(
        "--css",
        default=os.path.join(REPO_ROOT, "assets", "editorial-hakogumi.css"),
        help="Stylesheet path (default: assets/editorial-hakogumi.css)",
    )
    ap.add_argument(
        "--preset",
        choices=("ui", "lp", "editorial", "book", "magazine", "luxury", "poster", "docs", "slide"),
        default="",
        help="Optional agent medium preset applied to <body> and forwarded to prekern_html.mjs",
    )
    ap.add_argument("--strength", default="", help="Optional heading optical strength (0..1 or preset name)")
    ap.add_argument("--tracking", default="", help="Optional orthogonal heading tracking (e.g. 0.14em or spacious)")
    ap.add_argument("--protect", nargs="*", default=[], help="Additional indivisible proper nouns")
    ap.add_argument("--audit", action="store_true", help="Run 5-point coordinate audit after building PDF")
    ap.add_argument("--expected-pages", type=int, default=0, help="Expected page count for --audit")
    ap.add_argument("--keep-html", action="store_true", help="Keep intermediate .html file next to output PDF")
    ap.add_argument(
        "--running-head",
        default=None,
        help="Running head (柱) at the top of every page but the first (default: the first h1; '' for none)",
    )
    ap.add_argument("--vertical", action="store_true", help="Set the document in vertical-rl (縦組み)")
    ap.add_argument(
        "--para",
        choices=("indent", "space"),
        default="indent",
        help="Paragraph separation on the line grid: 1-character indent (default) or one blank line",
    )
    ap.add_argument(
        "--no-grid-snap",
        action="store_true",
        help="Do not pad tables, code blocks and figures to the 15.6pt line grid (assets/hakogumi-grid.js)",
    )
    ap.add_argument(
        "--py-segmenter",
        action="store_true",
        help="Use the legacy Janome segmenter instead of the web engine (needs requirements.txt)",
    )
    ap.add_argument(
        "--no-last-line-match",
        action="store_true",
        help="Disable static print-geometry last-line average-pitch matching in prekern_html.mjs",
    )
    args = ap.parse_args()

    pandoc_bin = shutil.which("pandoc")
    if not pandoc_bin:
        sys.exit("Error: 'pandoc' not found in PATH. Install pandoc (e.g. brew install pandoc / apt install pandoc).")

    out_pdf = args.output or (os.path.splitext(args.markdown)[0] + ".pdf")
    out_html = os.path.splitext(out_pdf)[0] + ".tmp.html" if not args.keep_html else os.path.splitext(out_pdf)[0] + ".html"

    with open(args.markdown, "r", encoding="utf-8") as f:
        md_text = f.read()
    with open(args.css, "r", encoding="utf-8") as f:
        css_text = f.read()

    raw_html = subprocess.run(
        [pandoc_bin, "-f", "markdown", "-t", "html", "--wrap=none"],
        input=md_text,
        text=True,
        capture_output=True,
        check=True,
    ).stdout

    body_html = sanitize_pandoc_tables(raw_html)
    direction = "vertical" if args.vertical else "horizontal"
    engine = "python" if args.py_segmenter else "auto"
    body_html = apply_optical_headings_html(
        body_html, extra_protected=args.protect, engine=engine, direction=direction
    )
    body_html = segment_html_for_typesetting(
        body_html, extra_protected=args.protect, engine=engine, direction=direction
    )
    body_html = apply_heading_budoux(body_html)

    running_head = args.running_head
    if running_head is None:
        m = re.search(r"<h1\b[^>]*>(.*?)</h1>", raw_html, flags=re.DOTALL | re.IGNORECASE)
        running_head = html_lib.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip() if m else ""
    page_css = ""
    if running_head:
        safe = running_head.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ").replace("<", "\\3C ")
        page_css = (
            "@page { @top-left { content: \"" + safe + "\"; font-family: \"Noto Sans JP\", \"Noto Sans CJK JP\", \"Hiragino Sans\", sans-serif;"
            " font-size: 7pt; color: #71717A; vertical-align: bottom; padding-bottom: 4mm; } }\n"
        )

    body_attrs = []
    if args.preset:
        body_attrs.append(f'data-ed-preset="{args.preset}"')
    if args.para == "space":
        body_attrs.append('data-ed-para="space"')
    if args.vertical:
        body_attrs.append('class="ed-vertical"')
    body_attr = (" " + " ".join(body_attrs)) if body_attrs else ""
    grid_js = ""
    grid_js_path = os.path.join(REPO_ROOT, "assets", "hakogumi-grid.js")
    if not args.no_grid_snap and os.path.exists(grid_js_path):
        with open(grid_js_path, "r", encoding="utf-8") as f:
            grid_js = "<script>\n" + f.read().replace("</", "<\\/") + "\n</script>\n"
    full_html = (
        f'<!DOCTYPE html>\n<html lang="ja">\n<head>\n<meta charset="utf-8">\n'
        f"<style>\n{css_text}\n{page_css}</style>\n</head>\n<body{body_attr}>\n{body_html}\n{grid_js}</body>\n</html>\n"
    )

    with open(out_html, "w", encoding="utf-8") as f:
        f.write(full_html)

    try:
        node_bin = shutil.which("node")
        prekern_script = os.path.join(SCRIPT_DIR, "prekern_html.mjs")
        if node_bin and os.path.exists(prekern_script):
            cmd = [node_bin, prekern_script, out_html, "-o", out_html, "--no-embed-hakogumi"]
            if not args.no_last_line_match:
                cmd.append("--match-last-line-print")
            if args.preset:
                cmd.extend(["--preset", args.preset])
            if args.strength:
                cmd.extend(["--strength", args.strength])
            if args.tracking:
                cmd.extend(["--tracking", args.tracking])
            subprocess.run(cmd, check=True)
        render_html_to_pdf(out_html, out_pdf)
        print(f"Built PDF: {out_pdf}")
    finally:
        if not args.keep_html and os.path.exists(out_html):
            os.remove(out_html)

    if args.audit:
        from scripts.audit_typesetting import audit_pdf  # needs PyMuPDF (requirements.txt)

        rc = audit_pdf(
            pdf_path=out_pdf,
            expected_pages=args.expected_pages,
            extra_protected=tuple(args.protect),
        )
        sys.exit(1 if rc > 0 else 0)


if __name__ == "__main__":
    main()
