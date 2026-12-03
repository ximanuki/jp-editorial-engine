---
name: jp-editorial-engine
description: >-
  Japanese long-form editorial typesetting engine (組版・箱組み・形態素改行制御) and line-by-line paragraph/cell
  micro-fitting (追い込み・突き出し) for HTML-to-PDF reports, whitepapers, proposals, and books. Eliminates mid-word
  splits, right-edge rag, 1-to-5-char widow lines (短行落ち), over-stretched justification gaps, and Pandoc/BudouX
  layout traps using Janome morphological segmentation, PyMuPDF coordinate auditing, and CSS micro-tracking.
  Use when generating or polishing multi-page Japanese PDFs, whitepapers, policy proposals, or print layouts.
---

# Japanese Editorial Engine (`jp-editorial-engine`)

A discipline and automated audit workflow that reproduces how human Japanese editorial designers (*版面設計・文字組版デザイナー*) fit multi-page documents line by line: achieving **crisp rectangular right edges (*箱組み / ベタ組みジャスティファイ*)** AND **unbroken semantic flow (*追い込み・突き出しによる短行落ち解消*)** simultaneously on a locked baseline grid.

---

## 1. When to Use (vs. Slide/Card Skills)

| Medium | Wrapping Strategy | Right Edge | Why |
|---|---|---|---|
| **Slides / X Cards / Hero Copy** (1–3 short lines) | `BudouX <wbr>` (bunsetsu/phrase) + `word-break: keep-all` + `text-align: left` | Intentional phrase rag | Large display type looks best broken at wide 8–14 char semantic clauses (`文節改行`). |
| **Long-Form PDF / Whitepaper / Book / Prose Tables** (Multi-page A4/B5) | **Morphological Word-Unit `<wbr>` (`Janome` POS) + `word-break: keep-all` + `text-align: justify` + Micro-Tracking** | **Flush rectangular edge (*箱組み*) + Zero mid-word breaks (*語中分割ゼロ*)** | Naive `word-break: normal` slices inside 2-kanji words (`確/保`, `醸/成`, `不/足`, `大/規模`), while wide `BudouX` phrases blow up spacing. **2-to-4-char morphological word `<wbr>`** allows compound splits (`安全/確保`, `出店者/売上`) while forbidding atomic mid-word breaks! |

> **Core Principle — Why Neither Raw Beta-Gumi Nor BudouX Alone Works for Books:**
> 1. Raw `word-break: normal` breaks inside indivisible words (`安全確 / 保`, `お / 金`, `不 / 足`, `大 / 型`, `トイ / レ`).
> 2. `BudouX` groups 10–15-char clauses (`観光文化スポーツ部の新設による`) as one block, leaving 6-char holes on the right edge or huge justification gaps.
> 3. **Morphological Word-Unit `<wbr>` (`scripts/word_segmenter.py`) + `word-break: keep-all` + `text-align: justify`** keeps every atomic word intact (`確保`, `お金`, `不足`, `大型`, `トイレ`), permits clean breaks at constituent boundaries of compounds (`安全<wbr>確保`, `出店者<wbr>売上`, `大規模<wbr>催事`), glues particles/suffixes/closing-brackets with `\u2060` (Word Joiner), and uses micro-tracking (`.fit-tight-*` / `.fit-loose-*`) to eliminate any remaining stretch or short widow lines.

---

## 2. Five Structural Rules of Japanese HTML-to-PDF Typesetting

### 2.1 Locked Single-Unit Baseline Grid & Uniform Typographic Color (`版面設計・1L固定比率スケールと紙面密度の均一化`)
- **Page Margins (`版面マージン`)**: Give A4 pages balanced editorial margins (e.g. `margin: 18.5mm 18.5mm 17.5mm 18.5mm`) so running headers breathe and content sits gracefully inside the sheet rather than hugging the top edge.
- **Generous Reading Leading (`行送り`)**: Define **one** fixed body `font-size` and `line-height` in `pt` across the entire book — **`8.65pt / 15.6pt` (`1.80x`, `1L = 15.6pt`)** is ideal for Japanese editorial sans-serif (`AXIS Std`, `Hiragino Sans`).
- **Fixed Proportional Margin Scale (`全階層固定比率・space-between 禁止`)**: **Never** use `justify-content: space-between` across body sections on multi-page text documents — variable elastic stretching leaves dense clusters tight while creating awkward empty holes ("floating islands") between sections on sparser pages. Instead, lock every element's vertical spacing to a fixed multiple of `1L` (`15.6pt`) with a **>2.1 : 1 top-to-bottom proximity ratio** on headings:
  - `h1`: `padding: 8.5pt 0 8pt; margin: 0 0 14pt;`
  - `h2`: `margin: 18.5pt 0 8.5pt; padding-bottom: 4.5pt;` (`h2 + h3`: `margin-top: 9.5pt;` to prevent double-stacking)
  - `h3`: `margin: 15pt 0 6.8pt; padding: 1.2pt 0 1.2pt 8pt;`
  - `p`: `margin: 0 0 7.2pt;` (`~0.46L`) / `li`: `margin: 0 0 5.0pt;` (`~0.32L`, clearly wider than intra-item wrap)
- **Structural Density Harmonization (`構造によるグレーバリュー均一化`)**: When page fill ratios vary across chapters under a fixed scale, harmonize density structurally rather than distorting vertical spacing:
  - **On bottleneck dense pages (`> 95%`)**: Style table footnotes/annotations as compact `.table-note` (`7.45pt / 12.0pt`) to free global baseline breathing room without shrinking body copy.
  - **On sparse 4-item synthesis pages (`< 68%`)**: Convert flat 4-row tables into an unboxed **2×2 Four-Quadrant Editorial Grid (`.effect-grid-2x2`)** with `01–04` serif display indices, `18pt` inner column gutters, and identical `8.65pt / 15.6pt` body copy so every page lands naturally in a calm `75%–93%` gallery band.
- **Never** shrink body `font-size` or `line-height` on dense pages (`.page-dense`). Set `em { font-style: normal; }` to avoid synthetic CJK oblique shearing.

### 2.2 Morphological Hakogumi Justification + JIS Strict Kinsoku (`形態素改行 × 箱組み × 厳格禁則`)
```css
body {
  font-size: 8.65pt;
  line-height: 15.6pt;
  letter-spacing: 0.010em;
  font-feature-settings: "halt" 1; /* Half-width CJK brackets/punctuation */
  font-kerning: normal;
  text-autospace: normal;          /* Subtle 1/8em CJK-Latin spacing (Chrome 120+) */
  line-break: strict;              /* JIS X 4051 strict kinsoku (no small kana/iteration marks at line head) */
  word-break: keep-all;            /* Pair with scripts/word_segmenter.py morphological <wbr> */
  overflow-wrap: break-word;
}

p, li, blockquote p {
  text-align: justify;             /* Flush right edge; final line stays left-aligned automatically */
}
```
- Keep single-line metadata lists, TOC entries, and narrow table label/metric columns `text-align: left;`. Apply `text-align: justify;` only to wide prose columns (`> 150pt`).

### 2.3 Pinpoint Compound Token Protection (`.nowrap`)
Instead of `word-break: keep-all` on everything, wrap **only inseparable tokens** in `<span class="nowrap">` (`white-space: nowrap`) outside HTML tags and `<svg>` blocks:
1. **Numbers + Units / Counters**: `12,688,500円`, `約1,420万円`, `58.9％`, `26.6km`, `n=380`, `3カ年`, `1車線`
2. **Japanese Eras & Dates**: `令和8年度`, `令和9年2月6日`, `2026年10月`
3. **Postal / Phone / Section Refs**: `〒100-0001`, `03-1234-5678`, `p.4`
4. **Polite Sentence Closings (Preventing 1-char widows)**: `お願い申し上げます。`, `まいりたいと存じます。`

Use `scripts/fitting_helpers.py` (`apply_editorial_nowrap` and `apply_heading_budoux`) to automate this cleanly.

### 2.4 Defeating Pandoc HTML Traps
When converting Markdown to HTML via Pandoc, ALWAYS pass **`pandoc -f markdown -t html --wrap=none`** (without `--wrap=none`, Pandoc wraps Japanese HTML lines every 72 columns with `\n`, injecting stray spaces and breaking snippet matching), and defeat three structural traps:
1. **Loose-List `<p>` Double Margin**: Nested lists output `<li><p>...</p><ul>...</ul></li>`, injecting paragraph bottom margins inside list items and breaking line-leading uniformity. Always add:
   ```css
   li > p { margin: 0 !important; padding: 0 !important; font-size: inherit !important; line-height: inherit !important; }
   li:last-child { margin-bottom: 0; }
   ```
2. **Auto `<colgroup>` & Inline `style="text-align: left;"`**: Markdown pipe tables (`| :--- |`) emit `<colgroup><col style="width: ...">` and inline `style="text-align: left;"` on every `<td>`, overriding CSS column grids and blocking `text-align: justify` in prose columns. Strip both after Pandoc conversion and use `table { width: 100%; table-layout: fixed; }` with explicit percentage column widths per table archetype.
3. **Named `@page` Margin Reset & Double Page-Break Blank Pages**: In Chromium CSS Paged Media, every named `@page chapter { ... }` block must redeclare `size: A4; margin: ...;` explicitly, and never combine an empty `<div class="page-break"></div>` with a container that already has `break-before: page;`.

---

## 3. Iterative Line-by-Line Fitting Workflow (*追い込み・突き出し*)

Human editorial designers never ship the first raw pass of text flow. Follow this closed-loop workflow until `audit_typesetting.py` reports **0 issues** AND visual PNG inspection passes every page:

### Step 1: Render PDF & Run Coordinate Audit
```bash
# Quick 1-command Markdown -> Hakogumi PDF + 5-point coordinate audit:
python3 scripts/build_pdf.py report.md -o report.pdf --audit

# Or audit any existing PDF directly:
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --min-last 6
```
*(Note for Linux / Docker / CI runners: ensure Japanese fonts are installed, e.g. `apt-get install -y fonts-noto-cjk`, so Chromium does not render tofu boxes.)*

`audit_typesetting.py` inspects actual glyph bounding boxes via PyMuPDF (`fitz`), auto-detects display covers (`--skip-pages auto`), scales tolerances proportionally from `7.2pt` to `11.5pt` (including `10.5pt` standard Japanese documents), and flags five defects:
- **`MID_WORD` (最小単語内部の語中分割)**: Line wrap cuts inside an indivisible word or UAX#14 postfix token (e.g., `安全確 / 保`, `お / 金`, `99.2％ / という`).
- **`WIDOW` (短行落ち・末尾1〜5文字落ち)**: Paragraph or cell last line has `<= N` core characters (e.g., `...提言いたしま / す。` or `...定着を / 実証`).
- **`RAG` (行末欠け)**: Non-final line in a wide column (`> 140pt`) stops `> 0.76em` short of the column's right edge.
- **`STRETCH` (字間開き過ぎ)**: Justified line expands inter-character spacing beyond `+0.16em/char` (usually caused by an overly long `.nowrap` span or URL).
- **`PAGE_COUNT` (ページ数不一致)**: Optional exact total page count assertion (`--expected-pages`).

### Step 2: Apply Micro-Tracking (*Oikomi* 追い込み / *Tsukidashi* 突き出し)
Fix each flagged paragraph, list item, or table cell individually while keeping `font-size` and `line-height` **100% unchanged**:

```css
/* Imperceptible DTP tracking range: -0.028em to +0.044em */
.fit-tight-1 { letter-spacing: 0.002em !important; }
.fit-tight-2 { letter-spacing: -0.006em !important; }
.fit-tight-3 { letter-spacing: -0.014em !important; }
.fit-tight-4 { letter-spacing: -0.022em !important; }
.fit-tight-5 { letter-spacing: -0.028em !important; }
.fit-loose-1 { letter-spacing: 0.020em !important; }
.fit-loose-2 { letter-spacing: 0.030em !important; }
.fit-loose-3 { letter-spacing: 0.044em !important; }
```

**Decision Matrix for Widows (`WIDOW`)**:
1. **1–2 char widow (`す。`, `ます。`, `置）`)**: Always **pull up (*追い込み / Oikomi*)** using `.fit-tight-1`..`4`. Saving an entire line also improves vertical breathing room.
2. **4–6 char widow (`ております。`, `し上げます。`, `果をもたらします。`)**:
   - On a 4+ line paragraph where pulling saves space cleanly → try `.fit-tight-2`..`3`.
   - On a 2–3 line paragraph where pulling would exceed `-0.024em` → **push out (*突き出し / Tsukidashi*)** using `.fit-loose-1`..`2` + `.nowrap` on the closing phrase so the final line carries a natural 10–14 character semantic unit (`お願い申し上げます。`, `挑戦を続けております。`).
3. **Multi-column table cell widows**: Tune `table-layout: fixed` column width percentages by `0.5%–2.0%` first! Often shifting `1.5%` from a spacious metric column to a prose column eliminates 3-line cell wraps across the entire table without touching tracking.
4. **Copy micro-editing (Last resort, only when permitted)**: If a 1-line bullet overflows by 3–4 chars (`25pt+`) and cannot be pulled within `-0.022em`, tighten redundant functional particles without altering meaning (e.g., `施策を共同で推進することを提言いたします` → `施策の共同推進を提言いたします`), never touching quotes, proper nouns, numbers, or locked statements.

### Step 3: Mandatory Visual Inspection (Render Every Page to PNG)
Automated bbox auditing catches geometric defects, but **never ship without inspecting rendered page PNGs (`140–150 DPI`)**:
- Check optical balance around SVG figures, callout left rules, running headers, and page folios.
- Check that no narrow table column wraps mid-parenthesis (e.g., `(25.3％)`).
- Confirm total page count matches the target specification with zero trailing blank pages.

---

## 4. Bundled Resources

- [`scripts/build_pdf.py`](scripts/build_pdf.py): One-command Markdown-to-Hakogumi PDF builder (`python3 scripts/build_pdf.py input.md -o output.pdf --audit`).
- [`scripts/word_segmenter.py`](scripts/word_segmenter.py): Morphological word-boundary `<wbr>` + `\u2060` Word Joiner engine (`segment_japanese_words`, `segment_html_for_typesetting`, plus stdin/stdout CLI) powered by `janome`. Preserves `<svg>`, `<pre>`, `<code>`, `<style>`, and `<script>` blocks untouched.
- [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py): Standalone CLI PDF auditor (`--min-last`, `--rag-tol`, `--stretch-tol`, `--expected-pages`, `--skip-pages auto`, `--protect`, `--json`) checking `MID_WORD`, `WIDOW`, `RAG`, `STRETCH`, and `PAGE_COUNT`.
- [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py): Reusable Python post-processors (`sanitize_pandoc_tables`, `apply_micro_fitting`, `apply_editorial_nowrap`, `apply_heading_budoux`, `render_html_to_pdf`).
- [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css): Reference A4 print CSS stylesheet implementing locked `1L` proportional rhythm, 2×2 four-quadrant synthesis grids, Hakogumi justification, unboxed editorial tables, Pandoc loose-list resets, and `.fit-tight-*` / `.fit-loose-*` utilities.
