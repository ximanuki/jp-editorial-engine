#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
audit_typesetting.py — Precision Japanese Editorial Hakogumi, Widow, Rag & Stretch Auditor

Inspects glyph/line bounding boxes in a rendered PDF via PyMuPDF (fitz) and detects:
  1. WIDOW (短行落ち・末尾1〜N文字落ち): Paragraph or table-cell final lines with <= N core characters.
  2. RAG (行末欠け): Non-final lines in wide columns stopping short of the right column edge.
  3. STRETCH (字間開き過ぎ): Justified lines with excessive inter-character expansion.
  4. SPLIT_NUM / SPLIT_PREFIX (数値単位割れ・接頭割れ): Numbers split from units or eras across lines.
  5. PAGE_COUNT: Optional exact page-count assertion.
  6. KINSOKU (禁則違反): JLREQ line-start/line-end prohibited characters and split inseparables or numbers
     (scripts/kinsoku.py — the same rules as the web engine, independent of the segmenter).
  7. OFF_GRID (グリッドずれ): body lines whose baseline left the page's line grid (default 1L = 15.6pt;
     `--grid-pt 0` turns it off).

Usage:
  python3 scripts/audit_typesetting.py output.pdf --expected-pages 10 --min-last 6
  python3 scripts/audit_typesetting.py output.pdf --json
"""
import sys
import os
import re
import json
import argparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kinsoku import find_kinsoku_violations  # noqa: E402

PUNCT_STRIP = re.compile(
    r"^[\s\u200b\u2060「『（【〔〈《［｛(\[]+|[\s\u200b\u2060。、．，・：；）」』】〕〉》］｝)\].,:;!?]+$"
)


def clean_visible(s: str) -> str:
    return re.sub(r"[\s\u200b\u2060]+", "", s)


def estimate_natural_width(vis_str: str, font_size: float) -> float:
    w = 0.0
    for ch in vis_str:
        cp = ord(ch)
        if cp < 128:
            w += font_size * 0.52
        elif ch in "「」（）【】『』〔〕〈〉《》、。．，・：；":
            w += font_size * 0.65
        else:
            w += font_size * 1.00
    return w


def find_grid_drift(line_tops, pitch_pt: float, tol_pt: float = 1.0):
    """
    Lines of one column whose top left the grid started by the first line: returns
    [(index, offset_pt)] for every line more than `tol_pt` off a multiple of `pitch_pt`.
    """
    if not line_tops or pitch_pt <= 0:
        return []
    ref = line_tops[0]
    out = []
    for i, y in enumerate(line_tops):
        off = (y - ref) % pitch_pt
        off = min(off, pitch_pt - off)
        if off > tol_pt:
            out.append((i, round(off, 2)))
    return out


def audit_pdf(
    pdf_path: str,
    min_last_chars: int = 5,
    rag_tol_pt: float = 6.5,
    stretch_tol_pt: float = 1.35,
    expected_pages: int = 0,
    skip_pages: tuple = (),
    auto_skip_cover: bool = True,
    min_font_pt: float = 7.2,
    max_font_pt: float = 11.5,
    header_y_pt: float = 45.0,
    footer_margin_pt: float = 46.0,
    extra_protected: tuple = (),
    as_json: bool = False,
    grid_pt: float = 15.6,
) -> int:
    import fitz  # PyMuPDF (imported here so the pure checks above work without it)
    from word_segmenter import segment_japanese_words

    doc = fitz.open(pdf_path)
    report = {
        "pdf": pdf_path,
        "pages": len(doc),
        "expected_pages": expected_pages or None,
        "page_count_ok": (len(doc) == expected_pages) if expected_pages else True,
        "issues_by_page": {},
        "total_issues": 0,
    }

    if not as_json:
        print(f"=== Editorial Typesetting Audit: {pdf_path} ({len(doc)} pages) ===")
        if expected_pages and len(doc) != expected_pages:
            print(
                f"  [CRITICAL/PAGE_COUNT] Expected {expected_pages} pages, got {len(doc)} pages!"
            )

    for pno in range(len(doc)):
        page_no = pno + 1
        if page_no in skip_pages:
            if not as_json:
                print(f"\nPage {page_no}: SKIPPED (cover/display page)")
            continue

        page = doc[pno]
        footer_y_pt = page.rect.height - footer_margin_pt
        pdict = page.get_text("dict")
        page_issues = []

        bullet_ys = []
        all_lines = []
        for b in pdict.get("blocks", []):
            if b.get("type") != 0:
                continue
            for ln in b.get("lines", []):
                bbox = ln["bbox"]
                if bbox[1] < header_y_pt or bbox[1] > footer_y_pt:
                    continue
                spans = ln.get("spans", [])
                txt = "".join(sp["text"] for sp in spans)
                vis = clean_visible(txt)
                if not vis:
                    continue
                # Skip pure-ASCII lines (code syntax, standalone URLs) with zero Japanese characters
                if not re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", vis):
                    continue

                def _is_mono(sp_obj) -> bool:
                    return bool(sp_obj.get("flags", 0) & 8) or any(
                        k in sp_obj.get("font", "").lower()
                        for k in ("mono", "menlo", "monaco", "consolas", "courier", "sourcecode", "firacode", "jetbrains")
                    )

                # Skip <pre><code> lines where Japanese spans themselves are rendered in a monospace font
                jp_spans = [sp for sp in spans if re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", sp.get("text", ""))]
                if jp_spans and all(_is_mono(sp) for sp in jp_spans):
                    continue
                if vis in ("•", "◦", "▪", "・", "-"):
                    bullet_ys.append((bbox[0], bbox[1]))
                    continue
                max_size = max((sp["size"] for sp in spans), default=0.0)
                if max_size < min_font_pt or max_size > max_font_pt:
                    continue
                # Skip single-line TOC entries ending with page reference like (p.4)
                if re.search(r"[（(]p\.\d+[）)]$", vis):
                    continue
                all_lines.append(
                    {
                        "x0": bbox[0],
                        "y0": bbox[1],
                        "x1": bbox[2],
                        "y1": bbox[3],
                        "width": bbox[2] - bbox[0],
                        "text": txt.strip(),
                        "vis": vis,
                        "size": max_size,
                    }
                )

        def has_bullet_marker(ln_obj) -> bool:
            max_dy = max(5.5, ln_obj["size"] * 0.75)
            for bx, by in bullet_ys:
                if -3.5 <= (by - ln_obj["y0"]) <= max_dy and -24.0 <= (bx - ln_obj["x0"]) <= 2.5:
                    return True
            return False

        # Pre-pass: Merge horizontal line fragments split by OpenType "halt" negative kerning
        all_lines.sort(key=lambda d: d["y0"])
        rows = []
        for ln in all_lines:
            placed = False
            for r in rows:
                if abs(ln["y0"] - r[0]["y0"]) < 2.4 and abs(ln["size"] - r[0]["size"]) < 1.0:
                    r.append(ln)
                    placed = True
                    break
            if not placed:
                rows.append([ln])

        merged_lines = []
        for r in rows:
            r.sort(key=lambda d: d["x0"])
            for ln in r:
                if merged_lines and abs(ln["y0"] - merged_lines[-1]["y0"]) < 2.4:
                    prev = merged_lines[-1]
                    adjacent_x = -16.0 <= (ln["x0"] - prev["x1"]) <= max(6.0, prev["size"] * 0.65)
                    same_sz = abs(ln["size"] - prev["size"]) < max(1.3, prev["size"] * 0.18)
                    if adjacent_x and same_sz:
                        prev["x1"] = max(prev["x1"], ln["x1"])
                        prev["y0"] = min(prev["y0"], ln["y0"])
                        prev["y1"] = max(prev["y1"], ln["y1"])
                        prev["width"] = prev["x1"] - prev["x0"]
                        prev["text"] = prev["text"] + ln["text"]
                        prev["vis"] = prev["vis"] + ln["vis"]
                        prev["size"] = max(prev["size"], ln["size"])
                        continue
                merged_lines.append(ln)
        all_lines = merged_lines

        # Group lines into visual paragraphs / multi-line cells
        used = [False] * len(all_lines)
        groups = []
        all_lines.sort(key=lambda d: (round(d["x0"] / 10.0), d["y0"]))

        for i, ln in enumerate(all_lines):
            if used[i]:
                continue
            grp = [ln]
            used[i] = True
            last = ln
            ref_dy = None
            for j in range(i + 1, len(all_lines)):
                if used[j]:
                    continue
                cand = all_lines[j]
                same_col = abs(cand["x0"] - last["x0"]) < 8.0
                same_sz = abs(cand["size"] - last["size"]) < 0.45
                dy = cand["y0"] - last["y0"]
                is_next_line = (last["size"] * 1.15) <= dy <= (last["size"] * 2.08)
                if ref_dy is not None and abs(dy - ref_dy) > 1.5:
                    is_next_line = False
                starts_new_item = (
                    cand["vis"].startswith(("・", "◦", "※", "①", "②", "③", "④", "【", "（1）", "（2）"))
                    or has_bullet_marker(cand)
                    or (cand["vis"].startswith("(") and cand["vis"].endswith(")"))
                    or (
                        cand["vis"].startswith("（")
                        and cand["vis"].endswith("）")
                        and len(grp) == 1
                        and cand["size"] < last["size"] - 0.15
                    )
                )
                if same_col and same_sz and is_next_line and not starts_new_item:
                    if ref_dy is None:
                        ref_dy = dy
                    grp.append(cand)
                    used[j] = True
                    last = cand
            if len(grp) >= 2:
                groups.append(grp)

        groups.sort(key=lambda g: g[0]["y0"])

        # Auto-detect Page 1 display cover on multi-page docs when no prose paragraph blocks exist
        if page_no == 1 and auto_skip_cover and len(doc) >= 2 and len(groups) <= 1 and len(all_lines) <= 6:
            if not as_json:
                print("\nPage 1: COVER (auto-detected display grid)")
            continue

        for g in groups:
            col_right = max(x["x1"] for x in g)
            col_width = col_right - g[0]["x0"]
            last = g[-1]
            last_core = PUNCT_STRIP.sub("", last["vis"])

            if col_width < 125:
                continue

            # 1. Widow / Stub last line
            if 0 < len(last_core) <= min_last_chars:
                page_issues.append(
                    {
                        "type": "WIDOW",
                        "chars": len(last_core),
                        "y": round(last["y0"], 1),
                        "context": f"...{g[-2]['vis'][-14:]} / '{last['vis']}'",
                    }
                )

            # 2. Right-edge rag on non-final lines (scale tolerance proportionally with font size)
            if col_width > 140:
                for idx, ln in enumerate(g[:-1]):
                    if ln["vis"].startswith("【") and "】" in ln["vis"] and idx == 0:
                        continue
                    eff_rag_tol = max(rag_tol_pt, ln["size"] * 0.76)
                    gap = col_right - ln["x1"]
                    if gap > eff_rag_tol:
                        page_issues.append(
                            {
                                "type": "RAG",
                                "gap_pt": round(gap, 1),
                                "line": f"L{idx+1}/{len(g)}",
                                "y": round(ln["y0"], 1),
                                "context": f"...{ln['vis'][-18:]}",
                            }
                        )

            # 3. Over-stretched justified line (scale tolerance proportionally with font size ~0.16em)
            for idx, ln in enumerate(g[:-1]):
                if len(ln["vis"]) >= 12:
                    nat = estimate_natural_width(ln["vis"], ln["size"])
                    eff_stretch_tol = max(stretch_tol_pt, ln["size"] * 0.16)
                    extra_per_char = (ln["width"] - nat) / max(1, len(ln["vis"]) - 1)
                    if extra_per_char > eff_stretch_tol:
                        page_issues.append(
                            {
                                "type": "STRETCH",
                                "extra_pt": round(extra_per_char, 2),
                                "line": f"L{idx+1}/{len(g)}",
                                "y": round(ln["y0"], 1),
                                "context": f"{ln['vis'][:22]}...",
                            }
                        )

            # 3b. JLREQ kinsoku (independent of the segmenter)
            for v in find_kinsoku_violations([ln["vis"] for ln in g]):
                page_issues.append(
                    {"type": "KINSOKU", "y": round(g[v["line"] - 1]["y0"], 1), "context": f"{v['context']} ({v['rule']})"}
                )

            # 4. Morphological Mid-Word Split Check (語中分割検査)
            full_vis = "".join(ln["vis"] for ln in g)
            valid_tokens = [
                clean_visible(t)
                for t in segment_japanese_words(full_vis, extra_protected=extra_protected)
                if clean_visible(t)
            ]
            valid_breaks = set()
            acc = 0
            for vt in valid_tokens:
                acc += len(vt)
                valid_breaks.add(acc)

            cur_pos = 0
            for idx in range(len(g) - 1):
                end_txt = g[idx]["vis"]
                next_txt = g[idx + 1]["vis"]
                cur_pos += len(end_txt)
                if cur_pos not in valid_breaks:
                    t_acc = 0
                    broken_tok = ""
                    for vt in valid_tokens:
                        if t_acc < cur_pos < t_acc + len(vt):
                            left_part = vt[: cur_pos - t_acc]
                            right_part = vt[cur_pos - t_acc :]
                            broken_tok = f"{left_part} / {right_part} (in '{vt}')"
                            break
                        t_acc += len(vt)
                    page_issues.append(
                        {
                            "type": "MID_WORD",
                            "y": round(g[idx]["y0"], 1),
                            "context": f"'{end_txt[-10:]}' / '{next_txt[:10]}' -> 語中分割: {broken_tok}",
                        }
                    )

        # 7. Baseline grid: body-size lines of the main column must stay on one grid per page
        if grid_pt > 0 and all_lines:
            sizes = {}
            for ln in all_lines:
                k = round(ln["size"], 1)
                sizes[k] = sizes.get(k, 0) + 1
            body_size = max(sizes, key=sizes.get)
            left = min(ln["x0"] for ln in all_lines if abs(ln["size"] - body_size) < 0.3)
            tops = sorted(
                {round(ln["y0"], 2) for ln in all_lines if abs(ln["size"] - body_size) < 0.3 and abs(ln["x0"] - left) < 20}
            )
            drift = find_grid_drift(tops, grid_pt)
            if drift:
                i, off = drift[0]
                page_issues.append(
                    {
                        "type": "OFF_GRID",
                        "y": tops[i],
                        "context": f"{len(drift)} body lines off the {grid_pt}pt grid (first at y={tops[i]}, {off}pt off)",
                    }
                )

        report["issues_by_page"][str(page_no)] = page_issues
        report["total_issues"] += len(page_issues)

        if not as_json:
            if page_issues:
                print(f"\nPage {page_no} ({len(page_issues)} items):")
                for iss in page_issues:
                    if iss["type"] == "WIDOW":
                        print(f"  [WIDOW/{iss['chars']}文字落ち] y={iss['y']}: {iss['context']}")
                    elif iss["type"] == "RAG":
                        print(
                            f"  [RAG/行末欠け {iss['gap_pt']}pt] {iss['line']} y={iss['y']}: {iss['context']}"
                        )
                    elif iss["type"] == "STRETCH":
                        print(
                            f"  [STRETCH/字間開き +{iss['extra_pt']}pt/字] {iss['line']} y={iss['y']}: {iss['context']}"
                        )
                    else:
                        print(f"  [{iss['type']}] y={iss['y']}: {iss['context']}")
            else:
                print(f"\nPage {page_no}: CLEAN (0 issues across {len(groups)} blocks)")

    if as_json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"\n=== Total detected fitting candidates: {report['total_issues']} ===")

    return report["total_issues"] + (0 if report["page_count_ok"] else 100)


def main():
    ap = argparse.ArgumentParser(
        description="Audit Japanese editorial PDF for widows, right-edge rag, over-stretched lines, and split tokens."
    )
    ap.add_argument("pdf", help="Path to rendered PDF file")
    ap.add_argument(
        "--min-last",
        type=int,
        default=5,
        help="Flag last lines with <= N non-punctuation characters (default: 5)",
    )
    ap.add_argument(
        "--rag-tol",
        type=float,
        default=6.5,
        help="Max allowed right-edge gap in pt on non-final lines (default: 6.5)",
    )
    ap.add_argument(
        "--stretch-tol",
        type=float,
        default=1.35,
        help="Max allowed extra inter-char spacing in pt (default: 1.35)",
    )
    ap.add_argument(
        "--expected-pages",
        type=int,
        default=0,
        help="Assert exact total page count if > 0",
    )
    ap.add_argument(
        "--skip-pages",
        type=str,
        default="auto",
        help="Pages to skip: 'auto' (default: skip Page 1 only if display cover on multi-page PDF), 'none'/'', or comma-separated 1-based pages e.g. '1,2'",
    )
    ap.add_argument(
        "--min-font",
        type=float,
        default=7.2,
        help="Minimum prose/table font size in pt to audit (default: 7.2)",
    )
    ap.add_argument(
        "--max-font",
        type=float,
        default=11.5,
        help="Maximum prose font size in pt to audit, including 10.5pt Japanese standard (default: 11.5)",
    )
    ap.add_argument(
        "--protect",
        nargs="*",
        default=[],
        help="Additional indivisible proper nouns to respect during MID_WORD checks",
    )
    ap.add_argument(
        "--grid-pt",
        type=float,
        default=15.6,
        help="Body line grid pitch in pt for the OFF_GRID check (default: 15.6 = editorial-hakogumi.css 1L; 0 disables)",
    )
    ap.add_argument("--json", action="store_true", help="Output structured JSON report")
    args = ap.parse_args()

    raw_skip = args.skip_pages.strip().lower()
    if raw_skip == "auto":
        skip = ()
        auto_cover = True
    elif raw_skip in ("", "none", "0"):
        skip = ()
        auto_cover = False
    else:
        skip = tuple(int(x) for x in raw_skip.split(",") if x.strip().isdigit())
        auto_cover = False

    rc = audit_pdf(
        pdf_path=args.pdf,
        min_last_chars=args.min_last,
        rag_tol_pt=args.rag_tol,
        stretch_tol_pt=args.stretch_tol,
        expected_pages=args.expected_pages,
        skip_pages=skip,
        auto_skip_cover=auto_cover,
        min_font_pt=args.min_font,
        max_font_pt=args.max_font,
        extra_protected=tuple(args.protect),
        as_json=args.json,
        grid_pt=args.grid_pt,
    )
    sys.exit(1 if rc > 0 else 0)


if __name__ == "__main__":
    main()
