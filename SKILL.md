---
name: jp-editorial-engine
description: >-
  Japanese editorial typesetting & optical letter-spacing engine (組版・箱組み・2Dピクセル輪郭光学カーニング・和欧混植自動較正・縦組み天地箱組み・形態素改行制御)
  for both Web (Next.js App Router RSC, Astro, React, MDX/Rehype — 0 KB external dictionary)
  and Long-Form PDFs (HTML/Markdown-to-PDF reports, whitepapers, proposals, and books via Janome + PyMuPDF).
  Eliminates mid-word splits, kana white-area holes, palt over-squeezing, Wao-konshoku size/boundary mismatch, lowercase tracking leaks,
  ALL-CAPS word fusion, vertical flat-glyph holes, right/bottom-edge rag, and 1-to-5-char widow lines.
---

# Japanese Editorial & Optical Spacing Engine (`jp-editorial-engine` v3.0)

A full-spectrum Japanese, Latin, and Wao-konshoku editorial typesetting engine covering **Responsive Web (`Next.js` / `Astro` / `React`, horizontal & `vertical-rl`) and Multi-Page Print PDF (`Pandoc` + `Headless Chromium` + `PyMuPDF`)**.

---

## 1. Medium & Tier Selection Matrix

| Medium / Tier | Engine / Component | Spacing & Wrapping Discipline |
|---|---|---|
| **Web Display Headings (`h1`–`h3`)** | `<EditorialHeading>` + `<EditorialClientHydrator>` (`jp-editorial-engine/client`) / `formatOpticalHeadingHtml` | **DOM-attached `<canvas>` HT Letterspacer 2D polygon CJK solver** (`45°` counter closure + `18%` concavity depth + BubbleKern Kanji `0em` zone + 3-char Jacobi triad), **unbroken native Latin GPOS `kern` & `liga` protection**, `.ed-caps-phrase` (`+0.045em` tracking + `+0.09em` `word-spacing`), symmetric Wao & `・` cushions, `.ed-sr-only` WAI-ARIA 1.2 safety. |
| **Web Lead Copy (`.ed-lead`)** | `<EditorialLead>` / `formatEditorialLeadHtml` | Selective kana / small-kana (`っ,ゃ,ゅ,ょ`) pair kerning + `.ed-latin` / `.ed-caps` Wao isolation + morphological `<wbr>`. |
| **Web Body Prose (`.ed-prose`)** | `<EditorialText>` / `rehypeEditorial` / `formatEditorialHtml` + `observeProseHakogumi` | **Zero per-char DOM bloat**: `Intl.Segmenter` (`0 KB` dict) + compound/suffix merger (`持続可能性`, `Next.js\u00a015`) + **smartphone-to-desktop (`>= 300px`) `justify` Hakogumi** + `--ed-fit-offset` dynamic micro-fitting (`-0.038..+0.042em`). |
| **Vertical Typesetting (`vertical-rl`)** | `vertical={true}` / `.ed-vertical` + `.ed-tcy` + `solveVerticalCanvasOpticalKerning` | **2D vertical scanline solver** (centers shallow strokes `一, 二` without character lists; preserves rotated vertical bar `ー`), automatic **1–2 digit / 2-letter acronym / `！？` / `%` Tatechuyoko (`.ed-tcy`)**, sideways multi-word Latin protection, and **Top + Bottom Flush Vertical Hakogumi (`天地揃え`)**. |
| **Long-Form A4/B5 PDF** | `scripts/build_pdf.py` (`prekern_html.mjs` + `word_segmenter.py` + `audit_typesetting.py`) | **Pre-baked `<canvas>` HTLS `h1`–`h3` kerning** + Janome POS minimal-word `<wbr>` + `1L` fixed baseline rhythm + PyMuPDF 5-point coordinate audit & micro-fitting (`exit 0`). |

---

## 2. Research-Backed Optical Spacing & Wao Architecture (v3.0)

### 2.1 Zero Lookup Tables — HT Letterspacer 2D Polygon & Native GPOS Metrics
1. **Unbroken Native Latin Metrics & GPOS `kern` / `liga` (Butterick; Glyphs; W3C CSS Text 3)**:
   - Contiguous mixed/lowercase English phrases (`Official Typography`, `The Art of Typography`, `Next.js\u00a015`) are **never** split into per-character `<span>` boxes (which severs Blink/HarfBuzz shaping runs and destroys GPOS `kern` and `ffi`/`fl` ligatures).
   - Pure-Latin headings use `.ed-latin-pure` (`100%` font size, native word-spacing). Standalone ALL-CAPS headings use `.ed-caps-phrase` (`+0.045em` tracking paired with `word-spacing: +0.09em` so inter-word spaces never fuse).
2. **DOM-Attached `<canvas>` HT Letterspacer Solver for CJK & Vertical (`web/optical-kerning.mjs`)**:
   - Attaches a hidden `1×1` `<canvas>` to `document.body` so Chromium honors OpenType `"palt" 1` (`XPlacement` + `XAdvance`).
   - Clips scanlines to the font's ideographic zone (`"国"/"東"`), clamps concavity depth at `18%`, and closes open counters at `45°` (`diagonize`).
   - Keeps standard full-body Kanji–Kanji pairs in the **BubbleKern `0em` zero-zone**, recovers over-tight `palt` walls (`しい`, `と余` in Mincho), tightens small-kana holes (`ちょっ`, `って`, `ー` in Gothic), centers `・` at symmetric `二分` (`0.50em`), and equalizes left/right Wao boundary cushions via `--ed-wao-right` (`margin-inline-end`).
3. **Universal First-Principles Wao Auto-Calibration (`web/wao-calibrate.mjs`)**:
   - Build-time zero-CLS CLI (`node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro"`) or `< 1ms` runtime `autoCalibrateWao({ jpFont, latinFont })`.

---

## 3. Web Workflow (`Next.js` / `Astro` / `React`)

1. **Install (`0` runtime npm dependencies)**:
   ```bash
   npm install github:ximanuki/jp-editorial-engine
   ```
2. **Next.js App Router (RSC + Client Hydrator) / React**:
   ```tsx
   import "jp-editorial-engine/css";
   import { EditorialHeading, EditorialLead, EditorialText } from "jp-editorial-engine/react";
   import { EditorialClientHydrator } from "jp-editorial-engine/client";

   export default function Page() {
     return (
       <main className="ed-container">
         <EditorialClientHydrator jpFont="A P-OTF A1 Mincho StdN" latinFont="Adobe Garamond Pro" />
         <EditorialHeading as="h1" fontSizePx={38}>
           美しいTypographyと和文組版の統合設計
         </EditorialHeading>
         <EditorialText>
           デジタル出版における組版品質と開発速度の持続可能性を両立するため、Next.js 15やAstroなどの現代的なWeb環境においても印刷物と変わらない端正な読書体験を実現します。
         </EditorialText>
         <EditorialHeading as="h2" vertical>
           12月4日開催・第38回AI会議
         </EditorialHeading>
       </main>
     );
   }
   ```
3. **Runtime `<canvas>` vs. Build-Time `prekern_html.mjs` Selection**:
   - Body prose (`.ed-prose` / `<EditorialText>`) executes **0 `<canvas>` calls**. `<canvas>` HTLS runs only on `.ed-optical` headings (`h1`–`h3`) with `_GLYPH_CACHE` memoization (`~2–6 ms` once after `document.fonts.ready`).
   - Use `<EditorialClientHydrator />` (alias: `<EditorialOpticalHydrator />`) for dynamic SSR/CMS pages (`<= 25` headings/page); use `node scripts/prekern_html.mjs dist/**/*.html` + `node scripts/calibrate_fonts.mjs` for SSG, `30+` heading long-form docs, or 0 KB client JS / zero-CLS deployments; pass `fitProse={false}` if ResizeObserver checks should be skipped on massive single-page docs.
4. **Static HTML Pre-Kerning & Multi-Viewport / 9-Invariant Optical Auditing**:
   ```bash
   # Optional build-time pre-kerning for static HTML (bakes <canvas> HTLS & Wao vars into static HTML)
   node scripts/prekern_html.mjs dist/index.html

   # Multi-viewport horizontal & vertical-rl Hakogumi audit (MID_WORD, WIDOW, RAG, STRETCH, MISSING_TCY)
   node scripts/audit_web.mjs http://localhost:3000 --viewports 375,768,1280

   # 9-invariant 2D scanline optical spacing audit + 4-stage visual proofing PNG
   node scripts/audit_spacing.mjs http://localhost:3000 --proof spacing-proof.png
   ```

---

## 4. Long-Form PDF Workflow (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

1. **One-Command Build + Pre-Kerning + 5-Point Coordinate Audit**:
   ```bash
   python3 scripts/build_pdf.py report.md -o report.pdf --audit
   ```
   `build_pdf.py` automatically runs Pandoc (`--wrap=none`), applies optical heading markup, Morphological `Janome` `<wbr>` + `\u2060` + `.nowrap` protection, pre-solves exact `<canvas>` HTLS kerning via `prekern_html.mjs`, renders via Headless Chromium with `assets/editorial-hakogumi.css`, and verifies **`0 issues`** via `audit_typesetting.py`.
2. **Visual Inspection Gate**: Always rasterize and visually inspect rendered PDF pages (`150–220 DPI`) alongside `exit 0` coordinate verification.

---

## 5. Bundled Resources

- [`web/editorial.mjs`](web/editorial.mjs) (`.d.ts`): Core morphological segmenter (`0 KB` dict), compound/suffix merger, UAX#14 `\u2060` joiners, and 3-tier HTML formatters.
- [`web/optical-kerning.mjs`](web/optical-kerning.mjs) (`.d.ts`): Horizontal & vertical 2D `<canvas>` HT Letterspacer solvers (`solveCanvasOpticalKerning`, `solveVerticalCanvasOpticalKerning`), `hydrateOpticalElements`, and responsive `fitProseParagraphs` / `observeProseHakogumi`.
- [`web/client.mjs`](web/client.mjs) (`.d.ts`): `<EditorialClientHydrator>` & `useEditorialClient` for Next.js App Router / React hydration.
- [`web/wao-calibrate.mjs`](web/wao-calibrate.mjs) (`.d.ts`): Universal `(JP, Latin)` font-pair optical calibrator.
- [`web/react.mjs`](web/react.mjs) (`.d.ts`) & [`web/rehype-editorial.mjs`](web/rehype-editorial.mjs) (`.d.ts`): React RSC primitives & Astro/MDX Rehype plugin.
- [`scripts/audit_spacing.mjs`](scripts/audit_spacing.mjs), [`scripts/audit_web.mjs`](scripts/audit_web.mjs), [`scripts/prekern_html.mjs`](scripts/prekern_html.mjs), [`scripts/calibrate_fonts.mjs`](scripts/calibrate_fonts.mjs): Zero-Playwright Chrome CDP CLIs.
- [`scripts/build_pdf.py`](scripts/build_pdf.py), [`scripts/word_segmenter.py`](scripts/word_segmenter.py), [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py), [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py): Print PDF suite.
- [`assets/editorial-web.css`](assets/editorial-web.css) & [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css): Web & A4 Print stylesheets.
