---
name: jp-editorial-engine
description: >-
  Japanese & Latin 2D pixel-physics optical letter-spacing & editorial Hakogumi typesetting engine
  (2D実ピクセル光学カーニング・和欧混植自動較正・スマホ/PC動的追い込み箱組み・形態素改行制御)
  for both Web (Next.js App Router RSC + Client Hydrator, Astro, React, MDX/Rehype — 0 KB external dictionary)
  and Long-Form PDFs (HTML/Markdown-to-PDF reports, whitepapers, proposals, and books via Janome + Headless Chrome Pre-Kerner + PyMuPDF).
  Eliminates mid-word splits, kana/Latin white-area holes, Gestalt counter fusion, triad asymmetry, Wao mismatch,
  lowercase tracking leaks, right-edge rag, and short widows across mobile-to-desktop Web and A4 print.
---

# Japanese & Latin Pixel-Physics Editorial Engine (`jp-editorial-engine` v3.0)

A full-spectrum Japanese and Latin optical letter-spacing and Hakogumi typesetting engine covering **both Responsive Web (`Next.js` / `Astro` / `React`) and Multi-Page Print PDF (`Pandoc` + `prekern_html.mjs` + `Headless Chromium` + `PyMuPDF`)** — powered by **real 2D `<canvas>` glyph pixel contours with zero character-name tables or font-name branches**.

---

## 1. Medium & Tier Selection Matrix

| Medium / Tier | Engine / Component | Spacing & Wrapping Discipline |
|---|---|---|
| **Web Display Headings (`h1`–`h3`, CJK & Pure English)** | `<EditorialHeading>` + `<EditorialOpticalHydrator />` / `rehypeEditorial` / `prekern_html.mjs` | **2D `<canvas>` pixel-contour tridiagonal 3-char solver** covering BOTH Japanese and Latin (`Typography`, `WAVE`, preserving `ffi`/`fl` ligatures), `.ed-sr-only` WAI-ARIA 1.2 & copy-paste safe, semantic `<wbr>`. |
| **Web Lead Copy (`.ed-lead`)** | `<EditorialLead>` / `formatEditorialLeadHtml` | Selective kana / small-kana (`っ,ゃ,ゅ,ょ`) optical spacing + `.ed-latin` / `.ed-caps` Wao isolation + `<wbr>`. |
| **Web Body Prose (`.ed-prose`, Mobile & Desktop Hakogumi)** | `<EditorialText>` + `<EditorialOpticalHydrator />` (`observeProseHakogumi`) / `formatEditorialHtml` | **Zero per-char DOM bloat**: `Intl.Segmenter` (`0 KB` dict) + indivisible compounds (`持続可能性`, `Next.js 15`) + flush-right **Hakogumi from `>= 300px`** + automatic responsive micro-fitting (`追い込み / 突き出し`, `fitProseParagraphs`). |
| **Vertical Copy (`vertical-rl`)** | `vertical={true}` prop / `.ed-vertical` + `.ed-tcy` | Vertical flat-glyph optical spacing + automatic 2–3 char **Tatechuyoko (`縦中横`, `text-combine-upright: all`)**. *(For 100+ page vertical novels with ruby, use `minitype`.)* |
| **Long-Form A4/B5 PDF** | `scripts/build_pdf.py` (`prekern_html.mjs` + `word_segmenter.py` + `audit_typesetting.py`) | **Headless Chrome `<canvas>` optical heading pre-kerning** + Janome POS minimal-word `<wbr>` + `1L` fixed rhythm + PyMuPDF coordinate micro-fitting (`±0.006–0.028em`). |

---

## 2. True 2D Pixel-Physics Optical Solver & 5-Invariant Auditor (v3.0)

### 2.1 Zero-Table 2D Scanline Contour & Coupled 3-Character Tridiagonal Solver (`web/optical-kerning.mjs`)
- **8th/92nd-Percentile Optical Stems & 45th-Percentile Internal Counters**: Rasterizes each grapheme/ligature unit (`ffi`, `fl`, IVS `葛󠄀`, ZWJ emojis) at `120px` with active OpenType `palt`/`liga`, trimming 2px serif spurs to locate true optical stems (`optMinX`, `optMaxX`), horizontal internal counters (`internalCounter`), and 2D scanline minimum clearances (`minClear`).
- **Font-Intrinsic Reference Anchors**: Anchors target inter-letter channels directly to each loaded font's own `"東"/"国"` (CJK) and `"H"/"n"/"o"` (Latin) metrics — **zero font-name regexes or character-specific lookup tables**.
- **2D Overhang Interlock & `palt` Compression Guard**: Computes `Interlock = minClear - bGap` to tuck diagonal/crossbar overhangs (`T-y`, `L-T`, `W-A`, `A-V`) automatically while scaling penetration by `advSum` so `palt`-compressed proportional kana (`A1 Mincho` `と = 0.68em`, `し = 0.74em`) are never double-crushed.
- **Coupled 10-Iteration 3-Character Centering**: Equalizes left/right perceived white areas across every 3-character window subject to hard scanline collision and Gestalt counter floors.

### 2.2 Five Physical Invariants Enforced Across CJK & Latin (`scripts/audit_spacing.mjs`)
1. **`COUNTER_FUSION`**: Detects stroke overlap (`minClear < 0.03em`), Gestalt internal-counter inversion (`gap < internalCounter * 0.72` on open narrow glyphs like `しい`, `とひ`), narrow-to-wide kanji wall crush (`と和`), and vertical cap-wall clamping.
2. **`TRIAD_ASYMMETRY`**: Flags 3-unit windows where the middle glyph sits off-center (`max(gL, gR) / min(gL, gR) > 1.92`).
3. **`GAP_HOLE`**: Flags inter-glyph white areas exceeding each font's own `"東"/"国"` or `"H"/"n"/"o"` reference channel (`Ty`, `ちょ`, `って`).
4. **`WAO_MISMATCH`**: Verifies rendered Latin optical height / CJK ideographic height stays inside `[0.605, 0.718]`.
5. **`LOWERCASE_TRACKING_LEAK`**: Flags nonzero tracking leaked onto lowercase English prose (`> 0.008em`).

### 2.3 Universal Wao-Konshoku Auto-Calibration (`scripts/calibrate_fonts.mjs` & `autoCalibrateWao`)
```bash
node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro"
node scripts/calibrate_fonts.mjs --jp "Noto Sans JP" --en "Plus Jakarta Sans" --google-fonts
```

---

## 3. Web Workflow (`Next.js` / `Astro` / `React`)

1. **Install (`0` runtime npm dependencies)**:
   ```bash
   npm install github:ximanuki/jp-editorial-engine
   ```
2. **Integrate Server Components + `<EditorialOpticalHydrator />` (or Rehype Plugin)**:
   - **Next.js App Router (RSC + Client Pixel Hydrator)**:
     ```tsx
     // app/layout.tsx — mount once to hydrate <canvas> 2D heading kerning & mobile/PC Hakogumi micro-fitting
     import "jp-editorial-engine/css";
     import { EditorialOpticalHydrator } from "jp-editorial-engine/client";

     export default function RootLayout({ children }: { children: React.ReactNode }) {
       return (
         <html lang="ja">
           <body>
             {children}
             <EditorialOpticalHydrator />
           </body>
         </html>
       );
     }
     ```
     ```tsx
     // app/page.tsx — 100% Server Components (works for pure English, Japanese, and mixed Wao!)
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
             冬期の安全確保と住民サービスの持続可能性を両立し、スマホからPCまで美しい箱組みを自動化します。
           </EditorialText>
         </section>
       );
     }
     ```
   - **Astro / `@next/mdx` (`rehypeEditorial` + optional static `prekern_html.mjs`)**:
     ```js
     import rehypeEditorial from "jp-editorial-engine/rehype";
     export default defineConfig({
       markdown: { rehypePlugins: [[rehypeEditorial, { protect: ["自社プロダクト名"], tone: "neutral" }]] },
     });
     ```
3. **Run Multi-Viewport Hakogumi Audit AND 2D Pixel-Physics Spacing / 4-Stage Proof Audit**:
   ```bash
   # 1. Verify zero MID_WORD, WIDOW, RAG, or STRETCH across smartphone & desktop widths
   node scripts/audit_web.mjs http://localhost:3000 --viewports 360,375,430,768,1280

   # 2. Audit all 5 CJK+Latin physical spacing invariants (+ generate @2x 4-stage PNG proof sheet)
   node scripts/audit_spacing.mjs http://localhost:3000 --proof spacing-proof.png
   ```

---

## 4. Long-Form PDF Workflow (`Pandoc` + `prekern_html.mjs` + `Headless Chromium` + `PyMuPDF`)

1. **Locked `1L` Baseline Grid (`space-between` Prohibited)**: Lock body copy to `8.65pt / 15.6pt` (`1L = 15.6pt`) with fixed `1L`-multiple heading margins (`上 : 下 ≒ 2.1 : 1`).
2. **Automatic `<canvas>` Heading Pre-Kerning + Morphological `<wbr>`**: `scripts/build_pdf.py` automatically runs `scripts/prekern_html.mjs` in Headless Chrome before printing so PDF `h1`–`h3` headings receive exact 2D pixel-contour kerning alongside `word_segmenter.py` (`Janome` POS + indivisible compounds).
3. **Closed-Loop Coordinate Audit & Micro-Fitting (`±0.006–0.028em`)**:
   ```bash
   python3 scripts/build_pdf.py report.md -o report.pdf --audit
   python3 scripts/audit_typesetting.py output.pdf --expected-pages 10 --min-last 6
   ```

---

## 5. Bundled Resources

- [`web/editorial.mjs`](web/editorial.mjs) (`.d.ts`): Zero-dep core (`segmentJapaneseWords`, `formatEditorialHtml`, `formatOpticalHeadingHtml`, `formatEditorialLeadHtml`, plus re-exports).
- [`web/optical-kerning.mjs`](web/optical-kerning.mjs) (`.d.ts`): 2D `<canvas>` pixel-contour CJK+Latin solver (`solveCanvasOpticalKerning`), live hydrator (`hydrateOpticalElements`), and responsive Hakogumi paragraph micro-fitter (`fitProseParagraphs`, `observeProseHakogumi`).
- [`web/wao-calibrate.mjs`](web/wao-calibrate.mjs) (`.d.ts`): First-principles Wao-konshoku geometry solver (`computeWaoHarmonyFromMetrics`, `autoCalibrateWao`, `formatCalibratedCss`).
- [`web/react.mjs`](web/react.mjs) (`.d.ts`): Next.js RSC-safe `<EditorialHeading>`, `<EditorialLead>`, and `<EditorialText>`.
- [`web/client.mjs`](web/client.mjs) (`.d.ts`): `"use client"` `<EditorialOpticalHydrator />` for Next.js App Router / React.
- [`web/rehype-editorial.mjs`](web/rehype-editorial.mjs) (`.d.ts`): Astro / `@next/mdx` / Unified Rehype AST plugin (CJK & pure-Latin `h1–h3` + body `<wbr>`).
- [`scripts/prekern_html.mjs`](scripts/prekern_html.mjs): Build-time & PDF pipeline Headless Chrome `<canvas>` optical pre-kerner CLI (`jp-editorial-prekern`).
- [`scripts/calibrate_fonts.mjs`](scripts/calibrate_fonts.mjs): Build-time zero-CLS Wao font-pair calibrator CLI (`jp-editorial-calibrate`).
- [`scripts/audit_spacing.mjs`](scripts/audit_spacing.mjs): Zero-font-branch 5-invariant CJK+Latin optical spacing auditor & `--proof` 4-stage PNG generator (`jp-editorial-proof`).
- [`scripts/audit_web.mjs`](scripts/audit_web.mjs): Multi-viewport (`360–1280px`) Chrome CDP Web Hakogumi & line-wrap auditor (`jp-editorial-audit-web`).
- [`scripts/build_pdf.py`](scripts/build_pdf.py), [`scripts/word_segmenter.py`](scripts/word_segmenter.py), [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py), [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py): Print PDF build, morphological segmentation, micro-fitting, and PyMuPDF coordinate audit suite.
- [`assets/editorial-web.css`](assets/editorial-web.css) & [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css): Production Web (`>= 300px` Hakogumi, Wao vars, dark irradiation, tone, `tcy`) and A4 Print stylesheets.
