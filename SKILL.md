---
name: jp-editorial-engine
description: >-
  Japanese editorial typesetting & optical letter-spacing engine (組版・箱組み・光学カーニング・和欧混植自動較正・形態素改行制御)
  for both Web (Next.js App Router RSC, Astro, React, MDX/Rehype — 0 KB external dictionary)
  and Long-Form PDFs (HTML/Markdown-to-PDF reports, whitepapers, proposals, and books via Janome + PyMuPDF).
  Eliminates mid-word splits, kana white-area holes, Wao-konshoku size/baseline mismatch, lowercase tracking leaks,
  right-edge rag, and 1-to-5-char widow lines, with multi-viewport DOM, 4-stage visual proofing, and PDF coordinate auditing.
---

# Japanese Editorial & Optical Spacing Engine (`jp-editorial-engine` v2.0)

A full-spectrum Japanese editorial typesetting and optical letter-spacing engine covering **both Responsive Web (`Next.js` / `Astro` / `React`) and Multi-Page Print PDF (`Pandoc` + `Headless Chromium` + `PyMuPDF`)**.

---

## 1. Medium & Tier Selection Matrix

| Medium / Tier | Engine / Component | Spacing & Wrapping Discipline |
|---|---|---|
| **Web Display Headings (`h1`–`h3`)** | `<EditorialHeading>` (`optical={true}` default) / `formatOpticalHeadingHtml` / `rehypeEditorial` | **3-char sliding-window white-area kerning** (`.ed-sr-only` + `aria-hidden="true"` WAI-ARIA 1.2 & copy-paste safe), OpenType `palt`-aware damping, `.ed-latin` ligature/kerning preservation, `.ed-caps-optical` pair kerning, semantic `<wbr>`. |
| **Web Lead Copy (`.ed-lead`)** | `<EditorialLead>` / `formatEditorialLeadHtml` | **Selective kana / small-kana (`っ,ゃ,ゅ,ょ`) pair kerning** + `.ed-latin` / `.ed-caps` Wao isolation + `<wbr>` (lightweight DOM). |
| **Web Body Prose (`.ed-prose`)** | `<EditorialText>` / `rehypeEditorial` / `formatEditorialHtml` | **Zero per-char DOM bloat**: `Intl.Segmenter` (`0 KB` dict) + grammar/UAX#14 `\u2060` merger + `minTailChars: 4` anti-widow lock + `.ed-latin` (`0em` lowercase lock) + mobile ragged-left / desktop `justify`. |
| **Vertical Copy (`vertical-rl`)** | `vertical={true}` prop / `.ed-vertical` + `.ed-tcy` | Vertical flat-glyph optical profiles (`一, 二, こ, に, へ, つ, ー`) + automatic 2–3 char **Tatechuyoko (`縦中横`, `text-combine-upright: all`)**. *(For 100+ page vertical novels with ruby, use `minitype`.)* |
| **Long-Form A4/B5 PDF** | `scripts/build_pdf.py` / `word_segmenter.py` + `audit_typesetting.py` | **Janome POS minimal-word `<wbr>`** + optical `h1`/`h2` kerning + Wao isolation + `1L` fixed rhythm + PyMuPDF coordinate micro-fitting (`±0.006–0.028em`). |

---

## 2. Six-Pillar Optical Letter-Spacing & Wao-Konshoku Architecture (v2.0)

### 2.1 White-Area Equilibration & 3-Character Method (`白い面積の等量化と3文字法`)
- **Inter-Letter Space = Perceived White Area**: Rather than equalizing mechanical bounding-box distances, `web/optical-kerning.mjs` models each glyph's left/right (or top/bottom in `vertical-rl`) open counter topology, upper/lower overhang interlock (`VA`, `丁+っ`), bottom-toe × diagonal-sweep collision guard (`と+文`, `し+い`), and identical-glyph floor (`いい`, `00`), then runs a **3-character sliding-window pass** so every middle character sits optically centered between its neighbors.
- **OpenType `palt` Awareness**: Fonts with proportional kana tables (`A1 Mincho`, `AXIS Std`, `Hiragino`) automatically receive gentle `0.28x` damping so kana are never double-crushed on top of `palt`, while full-width kana fonts (`Noto Sans JP`, `Noto Serif JP`, `BIZ UDP`) receive full `0.68x` optical tightening. In live browser/audit contexts, `measureCanvasOpticalKerning()` integrates real `<canvas>` scanline contours directly.

### 2.2 Contextual Environment Adaptation (`サイズ・ウェイト・背景光滲・トーン適応`)
- **Font-Size Curve**: Tightens large display headings (`> 20px` down to `-0.024em` at `56px`) and opens small captions (`< 14px` up to `+0.020em`) so counters stay legible.
- **Dark-Mode Irradiation Compensation**: White text on dark backgrounds blooms optically on human retinas; `@media (prefers-color-scheme: dark)` / `.dark` / `[data-theme="dark"]` / `darkMode={true}` automatically adds `+0.016em..+0.018em` and `antialiased` smoothing.
- **Tone Axis**: `tone="tight" | "neutral" | "airy"` (`data-ed-tone`) shifts overall atmosphere cleanly while **keeping English lowercase locked at `0em`**.

### 2.3 Universal First-Principles Wao-Konshoku Auto-Calibration (`任意の和欧フォントペア自動較正`)
Never rely on hardcoded font-pair tables or leak Japanese tracking onto lowercase English words:
1. **Build-Time Zero-CLS CLI (`scripts/calibrate_fonts.mjs`)**: Measures any `(JP Font, Latin Font)` pair via Headless Chrome `<canvas>` pixel bounds (`国永東` ideographic face vs Latin `H` cap-height, `x`-height, and word-space) to emit `@font-face { size-adjust; ascent-override; }` and `:root` `--ed-latin-*` CSS variables:
   ```bash
   node scripts/calibrate_fonts.mjs --jp "Hiragino Sans" --en "Inter"
   node scripts/calibrate_fonts.mjs --jp "Noto Sans JP" --en "Plus Jakarta Sans" --google-fonts
   ```
2. **Runtime `< 1ms` Probe (`autoCalibrateWao`)**: For dynamic user/CMS fonts, call `autoCalibrateWao({ jpFont, latinFont })` once after `document.fonts.ready` to set `--ed-latin-scale`, `--ed-latin-shift`, and `--ed-latin-word-space`.
3. **Strict Lowercase Protection & Symmetric ALL CAPS**: `.ed-latin` keeps contiguous English words in a single span (preserving OpenType `fi`/`fl` ligatures and `Ty`/`Av` kerning) with `letter-spacing: 0em !important`. `.ed-caps` opens ALL CAPS (`+0.045em`) and cancels trailing right overhang via negative `margin-right` so embedded acronyms (`生成AIの時代`) sit dead-center. Cursive/script font families automatically lock tracking to `0`.

---

## 3. Web Workflow (`Next.js` / `Astro` / `React`)

1. **Install (`0` runtime npm dependencies)**:
   ```bash
   npm install github:ximanuki/jp-editorial-engine
   ```
2. **Integrate Components or Rehype Plugin**:
   - **Next.js App Router (RSC — 0 bytes client JS!) / React**:
     ```tsx
     import "jp-editorial-engine/css";
     import { EditorialHeading, EditorialLead, EditorialText } from "jp-editorial-engine/react";

     export default function HeroSection() {
       return (
         <section>
           <EditorialHeading as="h1" fontSizePx={40} tone="neutral">
             美しいTypographyとひらがなの呼吸
           </EditorialHeading>
           <EditorialLead>
             ちょっと待って、Next.jsやAstroの日本語サイトで文字間がスカスカしていませんか。
           </EditorialLead>
           <EditorialText protect={["自社プロダクト名"]}>
             冬期の安全確保と住民サービスの持続可能性を両立し、PDFやWebの組版品質を自動化します。
           </EditorialText>
         </section>
       );
     }
     ```
   - **Astro / `@next/mdx` (`rehypeEditorial`)**:
     ```js
     import rehypeEditorial from "jp-editorial-engine/rehype";
     // Automatically applies optical h1-h3 kerning (with aria-label), .ed-latin/.ed-caps isolation, and <wbr>
     export default defineConfig({
       markdown: { rehypePlugins: [[rehypeEditorial, { protect: ["自社プロダクト名"], tone: "neutral" }]] },
     });
     ```
3. **Run Multi-Viewport Line-Wrap Audit AND Optical Spacing / 4-Stage Proof Audit**:
   ```bash
   # 1. Verify zero mid-word splits, widows, rag, or stretch across mobile/tablet/desktop
   node scripts/audit_web.mjs http://localhost:3000 --viewports 375,768,1280

   # 2. Audit GAP_HOLE, INK_CLUMP, WAO_MISMATCH, and LOWERCASE_TRACKING_LEAK (+ optional 4-stage PNG proof sheet!)
   node scripts/audit_spacing.mjs http://localhost:3000 --proof spacing-proof.png
   ```
   When `--proof <out.png>` is passed, **always inspect the generated 4-stage PNG (`通常表示`, `ブラー黒み検査`, `180°反転検査`, `文字間白面積ヒートマップ＆黒み濃度波形`)** to confirm smooth gray-ribbon uniformity.

---

## 4. Long-Form PDF Workflow (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

### 4.1 Five Structural Rules for Print Hakogumi
1. **Locked `1L` Baseline Grid (`space-between` Prohibited)**: Lock body copy to `8.65pt / 15.6pt` (`1L = 15.6pt`) and fixed `1L`-multiple heading/list margins (`上 : 下 ≒ 2.1 : 1`). Harmonize sparse vs. dense pages structurally (`.table-note` for footnotes; `.effect-grid-2x2` 4-quadrant grid for 4-pillar pages).
2. **Morphological `<wbr>` + `word-break: keep-all` + `text-align: justify`**: Pair `scripts/word_segmenter.py` (`Janome` POS + `\u2060` Word Joiner + `.ed-latin`/`.ed-caps` isolation) with `assets/editorial-hakogumi.css`.
3. **Pinpoint `.nowrap` Compound Protection**: Wrap numbers+units (`約1,420万円`, `99.2％`), Japanese dates (`令和8年度`), refs (`p.4`), and polite closings (`お願い申し上げます。`) via `apply_editorial_nowrap()`.
4. **Defeat Pandoc HTML Traps**: Always run `pandoc -f markdown -t html --wrap=none`, strip auto `<colgroup>` and inline `text-align` via `sanitize_pandoc_tables()`, reset `li > p { margin: 0 !important; }`, and redeclare `size: A4; margin: ...;` on named `@page` blocks.
5. **Closed-Loop Coordinate Audit & Micro-Fitting (`±0.006–0.028em`)**:
   ```bash
   # One-command Markdown -> Hakogumi PDF (with optical h1/h2 kerning + Wao isolation) + 5-point PyMuPDF audit:
   python3 scripts/build_pdf.py report.md -o report.pdf --audit

   # Or audit an existing PDF directly:
   python3 scripts/audit_typesetting.py output.pdf --expected-pages 10 --min-last 6
   ```
   Resolve any `WIDOW`, `RAG`, `STRETCH`, or `MID_WORD` items using `.fit-tight-1..5` (*追い込み*) or `.fit-loose-1..3` (*突き出し*) until `audit_typesetting.py` reports **`0 issues`**, then visually inspect rendered page PNGs (`140–150 DPI`).

---

## 5. Bundled Resources

- [`web/editorial.mjs`](web/editorial.mjs) (`.d.ts`): Zero-dep core (`segmentJapaneseWords`, `formatEditorialHtml`, `formatOpticalHeadingHtml`, `formatEditorialLeadHtml`, plus re-exports of optical & Wao APIs).
- [`web/optical-kerning.mjs`](web/optical-kerning.mjs) (`.d.ts`): Tier-A 4-axis/3-char optical kerning solver (`solveOpticalKerning`), Tier-B `<canvas>` contour white-area integrator (`measureCanvasOpticalKerning`), and semantic run grouper (`groupOpticalRuns`).
- [`web/wao-calibrate.mjs`](web/wao-calibrate.mjs) (`.d.ts`): First-principles Wao-konshoku geometry solver (`computeWaoHarmonyFromMetrics`, `autoCalibrateWao`, `formatCalibratedCss`).
- [`web/react.mjs`](web/react.mjs) (`.d.ts`): Next.js RSC / React `<EditorialHeading>`, `<EditorialLead>`, and `<EditorialText>` components.
- [`web/rehype-editorial.mjs`](web/rehype-editorial.mjs) (`.d.ts`): Astro / `@next/mdx` / Unified Rehype AST plugin.
- [`scripts/calibrate_fonts.mjs`](scripts/calibrate_fonts.mjs): Build-time zero-CLS Wao font-pair calibrator CLI (`jp-editorial-calibrate`).
- [`scripts/audit_spacing.mjs`](scripts/audit_spacing.mjs): Optical spacing / Wao auditor & `--proof` 4-stage visual proofing sheet PNG generator (`jp-editorial-proof`).
- [`scripts/audit_web.mjs`](scripts/audit_web.mjs): Multi-viewport (`375/768/1280px`) Chrome CDP Web line-wrap & Hakogumi auditor (`jp-editorial-audit-web`).
- [`scripts/build_pdf.py`](scripts/build_pdf.py), [`scripts/word_segmenter.py`](scripts/word_segmenter.py), [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py), [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py): Complete print PDF build, morphological segmentation, micro-fitting, and PyMuPDF coordinate audit suite.
- [`assets/editorial-web.css`](assets/editorial-web.css) & [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css): Production Web and A4 Print stylesheets.
