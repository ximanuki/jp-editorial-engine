---
name: jp-editorial-engine
description: >-
  Japanese editorial typesetting & optical letter-spacing engine (組版・箱組み・2Dピクセル輪郭光学カーニング・和欧混植自動較正・縦組み天地箱組み・形態素改行制御)
  for both Web (Next.js App Router RSC, Astro, React, MDX/Rehype — 0 KB external dictionary)
  and Long-Form PDFs (HTML/Markdown-to-PDF reports, whitepapers, proposals, and books via Janome + PyMuPDF).
  Eliminates mid-word splits, kana white-area holes, palt over-squeezing, Wao-konshoku size/boundary mismatch, lowercase tracking leaks,
  ALL-CAPS word fusion, vertical flat-glyph holes, right/bottom-edge rag, and 1-to-5-char widow lines.
---

# Japanese Editorial & Optical Spacing Engine (`jp-editorial-engine` v3.1)

A full-spectrum Japanese, Latin, and Wao-konshoku editorial typesetting engine covering **Responsive Web (`Next.js` / `Astro` / `React`, horizontal & `vertical-rl`) and Multi-Page Print PDF (`Pandoc` + `Headless Chromium` + `PyMuPDF`)**.

---

## 1. Medium & Tier Selection Matrix

| Medium / Tier | Engine / Component | Spacing & Wrapping Discipline |
|---|---|---|
| **Web Display Headings (`h1`–`h3`)** | `<EditorialHeading>` + `<EditorialClientHydrator>` (`jp-editorial-engine/client`) / `formatOpticalHeadingHtml` | **DOM-attached `<canvas>` pairwise 2D optical gap solver** (facing-contour envelopes with `0.15em` concavity depth + `45°` closure; target = the font's own kanji rhythm; tighten-only, stopped at the font's kanji ink gap; opening only for real collisions), **unbroken native Latin GPOS `kern` & `liga` protection**, `.ed-caps-phrase` (`+0.045em` tracking + `+0.09em` `word-spacing`), half-em body retention for commas / brackets / narrow kana, the text in the markup once, so screen readers, copy and `textContent` get it as written (`a11yLayer="sr-only"` restores the former two-layer `.ed-sr-only` markup). |
| **Web Lead Copy (`.ed-lead`)** | `<EditorialLead>` / `formatEditorialLeadHtml` | Selective kana / small-kana (`っ,ゃ,ゅ,ょ`) pair kerning + `.ed-latin` / `.ed-caps` Wao isolation + morphological `<wbr>`. |
| **Web Body Prose (`.ed-prose`)** | `<EditorialText>` / `rehypeEditorial` / `formatEditorialHtml` + `observeProseHakogumi` (or `prekern_html.mjs` auto-embed) | **Zero per-char DOM bloat**: `Intl.Segmenter` (`0 KB` dict) + cross-tag phrasing `<wbr>` + block-tail `minTailChars` (`default 4`) + **smartphone-to-desktop (`>= 300px`) `justify` Hakogumi** + **Stage 1** pitch-dispersion `--ed-fit-offset` micro-fitting (`±0.016em` by default, 0 DOM mutation) + **Stage 2** zero-`<br>` Knuth-Plass paragraph balancing (auto-skips React Fiber trees unless opted in) + oversized `<code>` delimiter `<wbr>` / CSS wrap fallback + justified last-line average-pitch matching. |
| **Vertical Typesetting (`vertical-rl`)** | `vertical={true}` / `.ed-vertical` + `.ed-tcy` + `solveVerticalCanvasOpticalKerning` | **2D vertical scanline solver** (centers shallow strokes `一, 二` without character lists; preserves rotated vertical bar `ー`), automatic **1–2 digit / 2-letter acronym / `！？` / `%` Tatechuyoko (`.ed-tcy`)**, sideways multi-word Latin protection, and **Top + Bottom Flush Vertical Hakogumi (`天地揃え`)**. |
| **Long-Form A4/B5 PDF** | `scripts/build_pdf.py` (`prekern_html.mjs` + `word_segmenter.py` + `audit_typesetting.py`) | **Pre-baked `<canvas>` HTLS `h1`–`h3` kerning** + Janome POS minimal-word `<wbr>` + Stage 2 A4 print paragraph balancing (`--no-balance-print` to opt out) + `1L` fixed baseline rhythm + PyMuPDF 5-point coordinate audit & micro-fitting (`exit 0`). |

### 1.1 Agent Playbook: Orthogonal Two-Axis Spacing & 9 Medium Presets (`jp-editorial-engine/presets`)

Good Japanese typography is **NOT** always tight (`tsume-gumi`). Wide, serene tracking (**aki-gumi / ゆとりのあるアキ組み**) needs 2D optical kerning *even more* than tight headlines: adding raw `letter-spacing: 0.14em` onto unkerned text magnifies kana/punctuation holes (`を、　東`, `く　こ`). Always control the two axes separately:

1. **Equalization (`strength` / `data-ed-strength`: `0..1`)** — how strongly pairwise contour unevenness is removed (`none: 0`, `subtle: 0.35`, `book: 0.55`, `editorial: 0.8`, `display: 1.0`, `poster: 1.0`).
2. **Overall air (`tracking` / `--ed-tracking` em, orthogonal via `margin-inline-end`)** — uniform breathing room layered *on top of* equalized pairs. Works identically in horizontal and `vertical-rl` with **zero `<canvas>` re-solve**, **zero `maxOpenEm` cap**, **zero trailing margin on `:last-child`**, native **lowercase Latin GPOS `kern`/`liga` kept at `0em`**, and **ALL-CAPS tracked proportionally** (`--ed-caps-tracking-ratio`, default `0.45`).
   - Extended `tone` presets (`data-ed-tone`, also accepts numeric `em` like `0.12`): `tight (-0.015em)`, `neutral (0em)`, `airy (+0.028em)`, `relaxed (+0.065em)`, `spacious (+0.12em)`, `monumental (+0.20em)`.

When generating any page, card, slide, or PDF, **pick one preset** (or query `recommendMediumPreset(userBrief)` from `jp-editorial-engine/presets`), set `data-ed-preset="<id>"` (or `preset="<id>"`), and override `strength` / `tracking` only if the brand asks for more or less air:

| `preset` | Target Media | Heading `strength` | Heading `tracking` | Heading LH | Prose `tracking` | Prose LH | Measure (`ic`, full-width chars) | Prose Align | Hanging |
|---|---|---:|---:|---:|---:|---:|---|---|---|
| `ui` | SaaS dashboards, web apps, admin UI | `0.85` | `0em` | `1.28` | `0.005em` | `1.65` | `28–40ic` | `left` | — |
| `lp` | Product LP, startup hero, campaign | `1.0` | `-0.01em` | `1.16` | `0.015em` | `1.78` | `30–40ic` | `justify` | — |
| `editorial` | Web articles, blogs, owned media | `0.8` | `0.01em` | `1.30` | `0.018em` | `1.85` | `32–40ic` | `justify` | — |
| `book` | Books, novels, essays, vertical-rl | `0.55` | `0.035em` | `1.42` | `0.028em` | `1.95` | `32–40ic` | `justify` | `allow-end` (Safari only) |
| `magazine` | Interviews, culture features, lifestyle | `0.9` | `0.045em` | `1.24` | `0.02em` | `1.82` | `22–34ic` | `justify` | `allow-end` (Safari only) |
| `luxury` | Museums, ryokan, hotels, architecture | `0.9` | `0.14em` | `1.45` | `0.045em` | `2.05` | `24–36ic` | `justify` | `allow-end` (Safari only) |
| `poster` | Exhibitions, film titles, poetic KV | `1.0` | `0.18em` | `1.18` | `0.03em` | `1.75` | `20–32ic` | `left` | — |
| `docs` | API docs, specs, A4 whitepaper PDF | `0.7` | `0.005em` | `1.34` | `0.012em` | `1.76` | `36–40ic` | `justify` | — |
| `slide` | Pitch decks, keynotes, X cards, OGP | `1.0` | `0.02em` | `1.22` | `0.015em` | `1.60` | `18–30ic` | `left` | — |

```js
import { recommendMediumPreset, formatPresetCss } from "jp-editorial-engine/presets";
const { preset } = recommendMediumPreset("京都の老舗旅館のティザーLP"); // -> luxury (strength 0.9, tracking 0.14em)
const css = formatPresetCss(preset.id); // -> [data-ed-preset="luxury"] { --ed-heading-tracking: 0.14em; ... }
```
- **Precedence rule (no double-counting)**: setting `--ed-tracking` (or `tracking={0.16}` prop) **overrides** the preset's tier tracking (`--ed-heading-tracking` / `--ed-prose-tracking`); leaving it unset inherits the preset's tier tracking cleanly. **Do NOT combine `preset` with a wide `tone` (e.g. `preset="luxury" tone="spacious"`)** — `tone` adds on top of the preset (`+0.14em + 0.12em = +0.26em`). When using a `preset`, leave `tone` omitted (`neutral`) and adjust spacing with `tracking` instead.
- **Responsive air with zero re-solve**: `@media (max-width: 640px) { .hero-title { --ed-tracking: 0.06em; } }`.
- **Static build/PDF CLI**: `node scripts/prekern_html.mjs dist/**/*.html --preset luxury --tracking 0.14em` (embeds the zero-dependency Hakogumi runtime IIFE by default; pass `--no-embed-hakogumi` for strict 0 KB client JS) / `python3 scripts/build_pdf.py booklet.md -o booklet.pdf --preset luxury --audit`.
- **Justified-preset discipline (NO `text-align: left` mobile workarounds)**: Only `ui`, `poster`, and `slide` use left-aligned prose. For justified presets (`lp`, `editorial`, `book`, `magazine`, `luxury`, `docs`), **NEVER** silence narrow/mobile `STRETCH` by overriding `.ed-prose` to `text-align: left` / `.ed-prose-left`; instead keep `justify` and wire `observeProseHakogumi` (or `prekern_html.mjs` default embed), keep `minTailChars` at the block-tail default (`4`), and let long inline `<code>` tokens wrap cleanly where appropriate. Table cells are the exception: the CSS sets them left-aligned at every preset (§1.2).

### 1.2 Line-Break Levels by Medium (改行の4段) & Vertical Figures

How strictly a line may break follows the medium, the way JLREQ itself is applied strictly to books and only in part to the web and UI. The preset picks the level in CSS; the markup is the same at every level, so nothing is re-rendered when the preset changes.

| Level (`data-ed-break`) | Presets | Body text breaks | Opening aimed at |
|---|---|---|---|
| `char` (字単位, book standard) | `book`, `magazine` | justified; between any two characters kinsoku and the inseparable groups allow; `fitProseParagraphs` brings a character down where the last line would hold only one (`す。`), if every line stays within 四分 | 四分 (`0.25em`) |
| `auto` (段落ごと, docs) | `docs` | justified; starts at `word` (without JS identical to `word`); `fitProseParagraphs` switches only paragraphs whose widest non-final line opens past `0.18em` to `char` (kept when it narrows by `>= 0.02em` without lengthening). Lines with fewer than 4 Japanese characters (code, URLs, or Latin-only lines) are excluded from the `0.18em` opening check | `<= 0.18em` at `word`, else `char` |
| `word` (語単位, web body text, default) | `editorial`, `lp`, `luxury`, no preset | justified; words are kept; besides phrase boundaries only **before a particle** and **between number groups** (`<wbr data-ed-soft>`) | about `0.3em` |
| `phrase` (文節単位, UI) | `ui`, `slide`, `poster` | left-aligned; phrase boundaries only | — |

- **Never broken at any level**: kinsoku, and a figure with its separators, currency sign, unit or counter (`¥12,800`, `25℃`, `10:30`, `30万円`). Groups a browser would split at character level are boxed in `span.ed-nowrap[data-ed-keep]`. An empty `<span data-ed-gap>` stands between a `。` or `、` and such a box: without it Safari draws the phrase before the fold twice when its mark hangs.
- **Override**: `data-ed-break="char|auto|word|phrase"` on an ancestor or the paragraph (`<EditorialText breakLevel>`, `rehypeEditorial({ breakLevel })`); author-set `data-ed-break` (e.g. `data-ed-break="word"` inside `docs`) is never touched by `auto`. `.ed-prose-left` keeps words inside a `char` section. At the `char` level a box as wide as its content, such as a heading in a flex row, also shrinks to one character: give it `.ed-prose-left` or `flex-shrink: 0`.
- **Table cells**: `td` and `th`, with the paragraphs and lists inside them, are left-aligned with whole words at every level, so a narrow column neither opens its lines nor folds to one character. The `align` of a Markdown column and the link folds stay live. On the cell or the paragraph itself, `.ed-prose-justify` brings justified text back, and `data-ed-break` chooses where lines break (still left-aligned).
- **Inner folds (last resort at the `word` level)**: the markup also carries `<wbr data-ed-inner>` at the seam of a compound word (`お問い／合わせ`, `置き／換えます`; two characters on each side, never inside okurigana, katakana or Latin). They give no break by CSS. `fitProseParagraphs` turns one on (`data-ed-inner="on"`) only in a paragraph whose best setting with whole words still opens a line past `0.3em`, chosen by the paragraph composer for the whole paragraph with the line count unchanged. `{ innerFolds: false }` keeps every word whole; `innerBreaks: false` leaves the folds out of the markup.
- **Link folds (inside a long URL)**: Latin text of 16 characters or more without a space (URL, mail address, path, file or account name, counted from `https://` to its end) may also break after `.` `_` `=` `&` `?`, never before them, so no line begins with `.pdf`. Two letters or figures stand on each side; never after the point of a number, inside letters joined by a hyphen, in headings, or in `<code>`, `<kbd>`, `<samp>`, `<pre>`. The mark is `<wbr data-ed-link>`, in body text and leads, live at the `char` and `word` levels. `fitProseParagraphs` sets such a paragraph without them too and uses them only where that looks clearly better (`="off"` otherwise). `linkBreaks: false` leaves them out.
- **Do not** silence a loose line at the `word` level by hand-inserting `<wbr>` inside words; choose the `char` level for text that must stay tight. The openings are aims, not limits: the fitter takes the setting whose widest line is as close as the folds allow at the line count it arrives at (the served one, or one less), never looking more open than as served (a line of Latin letters alone, such as a piece of a URL, may end shorter: it has no hole, so it weighs less than Japanese text set apart), but a line before a long unbreakable word stays open (above `0.5em` before `PostgreSQL` at 18 to 24 characters per line; up to `0.54em` in `char` text at 18). Without the fit script, on React-owned elements (no `data-ed-static-dom`), or where the only movable word has no seam (a katakana word), the `word` level can still leave a line above `0.3em` at about 20 characters per line.
- **`<em>` in Web text is 圏点**: sesame dots in body text and leads at `editorial`, `magazine`, `book`, `luxury` and without a preset; upright, at the weight around it. None in headings, at `ui`, `slide`, `lp`, `docs`, `poster`, in a paragraph set tighter than 1.75, or over the Latin and the code in it. Safari shows them once `fitProseParagraphs`, `hydrateOpticalElements` or `settleEmphasisMarks(root)` has run, and only where the first font of the list leaves them by their own word (not with `Noto Sans JP` or `Shippori Mincho` first). `--ed-em-mark: filled dot | none …` sets the mark everywhere but in headings (`--ed-heading-em-mark`); `data-ed-em="bold"` or `"none"` on any ancestor goes before both.
- **Vertical figures**: one or two digits are 縦中横; a figure joined by symbols (`10:30`, `¥12,800`, `2026/12/23`) lies sideways as one group at every preset and never spans two columns; a number of three or more digits (`2026年`) stands upright, one full-width digit per character, in `book` / `magazine` / `docs` and lies sideways elsewhere (`data-ed-vfig="upright|sideways"`). The source digits are never changed, so copying and screen readers get `2026`. Behind a Latin first font, `alignVerticalFigures` (run by `fitProseParagraphs` and `hydrateOpticalElements`) sets `--ed-vfig-shift` so upright figures sit on the centre line of the ideographs, and `--ed-vside-shift` so sideways figures do too, with the Latin words moving along on the same baseline (in Safari only when a Latin font comes first); no line or width changes.

---

## 2. Research-Backed Optical Spacing & Wao Architecture (v3.0)

### 2.1 Zero Lookup Tables — HT Letterspacer 2D Polygon & Native GPOS Metrics
1. **Unbroken Native Latin Metrics & GPOS `kern` / `liga` (Butterick; Glyphs; W3C CSS Text 3)**:
   - Contiguous mixed/lowercase English phrases (`Official Typography`, `The Art of Typography`, `Next.js\u00a015`) are **never** split into per-character `<span>` boxes (which severs Blink/HarfBuzz shaping runs and destroys GPOS `kern` and `ffi`/`fl` ligatures).
   - Pure-Latin headings use `.ed-latin-pure` (`100%` font size, native word-spacing). Standalone ALL-CAPS headings use `.ed-caps-phrase` (`+0.045em` tracking paired with `word-spacing: +0.09em` so inter-word spaces never fuse).
2. **DOM-Attached `<canvas>` Pairwise Optical Gap Solver (`web/optical-kerning.mjs`)**:
   - Attaches a hidden `1×1` `<canvas>` to `document.body` so Chromium honors OpenType `"palt" 1` (`XPlacement` + `XAdvance`).
   - Reads a per-scanline white profile for each glyph side at the real font, weight, `palt` state and optical size; each glyph owns the white of its own concavities up to `0.15em` and open scanlines close at `45°` (`setDepth` + `diagonize`, evaluated on the facing contours of the actual pair).
   - Perceived gap = `(1 - w) * mean area + w * closest approach`. The target is the font's own rhythm measured on its full-face ideographs (`国東永書`) — no per-category targets, no character or pair tables. The area is read on the ideographic face; collisions are read on every row, so bracket arms and descenders outside the face still count.
   - Tsume only removes excess white and stops at the font's own kanji ink gap (2D approach and horizontal projection). White is added only where the font's own advances collide (a capital stem against a kanji wall). Full-body pairs are damped because the em grid already spaces them.
   - Ink narrower than half an em (commas, full stops, middle dots, brackets, one-stem kana) keeps part of its designed half-em body, so punctuation still reads as a pause and runs of narrow kana do not bunch up. A one-sided opening bracket at the line start is trimmed so the line starts on ink.
   - A glyph set against one edge of its advance (one sidebearing `0.25–0.45em` wider than the other: commas, full stops, both halves of a bracket pair — read from the sidebearings, not from a character list) keeps a pause on its open side: the tightening floor + `0.08em` + a share of its own ink (`0.8 ×` the square root of a short mark's silhouette area, so a full stop keeps a longer pause than a comma; `0.35 ×` the ink width of a tall stroke, so the outside of a bracket stays wider than its inside). Two glyphs hugging the same edge (`。」`, `（「`) set solid; open sides facing each other (`」「`) are floored at one pause, the larger, not the sum (the `maxTightenEm` clamp can leave more).
   - Ink boxes the font left under about half of its own kanji box gap while the contours pass on different rows (a dakuten above a crossbar) are opened back to that box gap; pairs the font merely set snug are untouched.
   - Between two formed glyphs (not beside an edge-set glyph or a small mark) five 2D contour terms are read from the raw scanline profiles, still without any character or pair table: **vertical bypass** (inks on different rows may tuck over each other: the box floor is relieved in proportion to how far the same-row approach exceeds the box gap), **2D Euclidean stop** (parallel diagonals keep `1.1 ×` the font's own 2D ink clearance, not just a scanline gap), **open forms** (two mutually sparse silhouettes, a thin bar meeting a wall head-on, and sparse glyphs of a heavy face keep extra air; a centroid-pitch floor keeps the cadence of narrow syllabary stems), **silhouette-based full body** (a rounded kana that spans the face but covers `< 72%` of the reference silhouette is not damped as a full face) and **script switch by contour** (two parallel walls across scripts are opened towards the rhythm; a wedge whose near point sits at the edge of the face — a foot, an arm tip — is let closer; a bowl keeps the air of a wall). Two formed inks are never left closer than `0.08em` in 2D.
   - A plain-text heading carries `role="text"` on its `.ed-optical` wrapper, so Safari/VoiceOver reads it as one unit; Chromium ignores the role and still exposes one unit per kerned span. Headings with inline elements (`<a>`, `<code>`, `<strong>`, `<em>`) and the PDF pipeline go without it — do not add it there, it would flatten the link.
   - Display lines set their Latin figures proportionally (`.ed-optical .ed-latin { font-variant-numeric: proportional-nums }`), and the canvas measures the same glyphs (`"pnum" 1`).
   - Exposed as pure functions for testing and custom pipelines (`web/core/optical-model.mjs`, re-exported from `web/optical-kerning.mjs` and `jp-editorial-engine/model`): `buildSideEnvelope`, `measurePairGap`, `measureEdgePause`, `solveOpticalGaps`, `measureReferenceRhythm`, `measureSameRowGap`, `measureInkClearance`, `measureEuclidStop`, `buildOpticalSide`, `solveOpticalLine`, `OPTICAL_MODEL`. `measureOpticalLineGeometry` and `measureVerticalOpticalLineGeometry` return lines as plain numbers and typed arrays solvable anywhere by `solveOpticalLine` — both horizontal and vertical (`vertical-rl`) share this single pure-math 2D model (open/close vertical punctuation stays locked where horizontal `<canvas>` lacks `vert` corner repositioning).
3. **Universal First-Principles Wao Auto-Calibration (`web/wao-calibrate.mjs`)**:
   - Build-time zero-CLS CLI (`node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro"`) or `< 1ms` runtime `autoCalibrateWao({ jpFont, latinFont })`.
   - Both runtime `autoCalibrateWao()` and build-time `scripts/calibrate_fonts.mjs` use `probeFontPairOnCanvas()` to match the Latin font to the Japanese face's OWN companion Latin (従属欧文: cap height, x-height, baseline) at the optical size the text is rendered (`fontSizePx` / `--size`), so a face paired with its own Latin solves to exactly `scale 1 / shift 0`. ALL-CAPS tracking is the measured difference between the ideograph side gap and the capital side gap (`0 .. 0.055em`). Faces without a companion Latin fall back to the ideographic face-ratio formula (`reference: "face-ratio"`). Both measure the Latin size at weight 400 and keep it at every weight (`weightMode: "family"`, `scaleWeight: 400`; CLI: `--weight-mode`, `--scale-weight`), so `--weight 700` loads 400 and 700. The word-space adjustment only trims a space wider than `0.245em` (by at most `0.08em`); a compact space is never inflated (`wordSpaceAdjustEm <= 0`).
   - **Named pairings (`jp-editorial-engine/pairings`)**: when the brief names a pair that is already registered (e.g. LINE Seed JP + Allo -> `line-seed-allo`), use `formatFontPairingCss(id, { selector, latinSrc })` instead of re-calibrating; it fixes the eye-proofed size (`size-adjust`), weight mapping, variable axes and `font-optical-sizing`, and pins `--ed-latin-scale: 1` so `.ed-latin` spans do not scale twice.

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
           生成AI時代のEditorial Designと品質基準
         </EditorialHeading>
         <EditorialText>
           プロダクトの信頼性は、機能の多さだけでなく画面上のテキストがストレスなく読めるかどうかで左右されます。Next.js 15やAstroなどの現代的なWeb環境でも、複合語を守りながら端正な箱組みを維持します。
         </EditorialText>
         <EditorialHeading as="h2" vertical>
           二〇二六年12月・編集とUIをめぐる対話
         </EditorialHeading>
       </main>
     );
   }
   ```
3. **Runtime `<canvas>` vs. Build-Time `prekern_html.mjs` & Standalone HTML Selection**:
   - Body prose (`.ed-prose` / `<EditorialText>`) executes **0 `<canvas>` calls**. `<canvas>` HTLS runs only on `.ed-optical` headings (`h1`–`h3`) with padded-bbox readback and `_GLYPH_CACHE` memoization (`~7–17 ms` cold per heading after `document.fonts.ready`, `~0.2 ms` warm).
   - `<EditorialClientHydrator />` (alias: `<EditorialOpticalHydrator />`) tracks SPA route transitions and dynamic DOM additions via `MutationObserver` (`observeMutations={true}` by default). Every heading is kerned, even where that changes its line count, and body text may come out a line shorter while the page loads (up to about one paragraph in eight at 18–24 characters per line and one in thirty at 28–36, depending on the text and the font; never longer; 3.0 did the same). Pass `allowReflow={false}` to keep such a heading as served and every paragraph at the line count it was served with, so that nothing below them moves; `hakogumiOptions.allowReflow` goes before it for body text. Without React, give `{ allowReflow: false }` to both `hydrateOpticalElements` and `fitProseParagraphs` / `observeProseHakogumi`.
   - **Standalone / Static HTML**: Run `node scripts/prekern_html.mjs dist/**/*.html` (single-Chrome batch; supports `--emit-map kerning-map.json` for Hydration-safe SSR). By default, `prekern_html.mjs` idempotently embeds the zero-dependency classic IIFE Hakogumi runtime (`<script data-ed-hakogumi="1">`, `~16.5 KB` gzipped — works on `file://`, offline single-file HTML, tabs/accordions/`<details>`, and Light↔Dark toggles, with Stage 1 pitch-dispersion fit scoring, Stage 2 zero-`<br>` Knuth-Plass paragraph balancing, oversized `<code>` mitigation, and justified last-line pitch matching). Pass `--no-embed-hakogumi` when strict `0 KB` client JS is required, or `--no-balance-print` to disable Stage 2 balancing during A4 print pre-kerning (`--match-last-line-print`, handled automatically by `build_pdf.py`). Pass `fitProse={false}` to `<EditorialClientHydrator />` if ResizeObserver checks should be skipped on massive single-page docs.
   - **Two-Stage Paragraph Pitch Uniformity (`web/core/hakogumi-fit.mjs`)**:
     - **Stage 1 (Pitch-Dispersion Fit Scoring)**: selects `--ed-fit-offset` (within `±0.016em` by default, and at `editorial`, `magazine` and `book` down to solid setting, `-0.018em`, `-0.02em` and `-0.028em`, but not where a dark background or a tone brings the tracking past `0.02em`; `fitOffsetMaxEm` to change) to minimize inter-line pitch `spread` and `stdDev` across justified preceding lines (`0..N-2`) while guarding against line-count expansion and river multiplication (an offset that saves a line may be chosen, unless `allowReflow: false`). Zero DOM mutation — runs safely everywhere including dynamic React screens.
     - **Stage 2 (Zero-`<br>` Knuth-Plass Paragraph Balancing)**: keeps 100% native `text-align: justify` and the line count `N` Stage 1 arrived at, rebalancing slack across lines via reversible `[data-ed-kp-join="1"]` / `[data-ed-kp-wbr="1"]` glue (zero `\n`/`<br>`, byte-identical copy-paste `innerText`, reversible via `unwrapParagraphBalance`). Controlled by `balanceParagraph: "auto" | "force" | false` (default `"auto"` / `true`): automatically skips DOM node mutations on React Fiber-managed elements (while keeping Stage 1 active) unless `data-ed-static-dom` or `balanceParagraph: "force"` is explicitly set. At the `word` level, a paragraph that still has a line past `--ed-stretch-max` (`0.3em`) gets its breaks chosen again with the widest line as the first concern (same folds, same line count, at least four characters on the last line or as many as it had); the result is kept only if the lines, measured again, really close.
     - **Oversized Inline `<code>` Pre-Code River Mitigation**: when an unbreakable inline `<code>` triggers a severe pre-code river (`> 0.45em`), reversibly inserts soft `<wbr data-ed-kp-codewbr="1">` hints after `_`, `/`, `-`, `.` on non-React DOM, falling back to reversible CSS `overflow-wrap: anywhere; word-break: break-all` (`data-ed-kp-codewrap="1"`) for delimiter-free tokens or React-owned elements when a `> 0.60em` river remains. Cleaned completely by `unwrapParagraphBalance` and `prekern_html.mjs` Web serialization.
   - **Block-Tail `minTailChars`**: `minTailChars` (`default 4` on Web prose, `5` on headings/leads, `0` for fixed PDF) applies strictly to paragraph/block-end tails (never merging mid-paragraph clauses across sentences).
4. **Static HTML Pre-Kerning & Multi-Viewport Light+Dark / 9-Invariant Optical Auditing**:
   ```bash
   # Build-time pre-kerning for static HTML (bakes <canvas> HTLS & Wao vars + idempotent Hakogumi IIFE; pass --no-embed-hakogumi for strict 0 KB JS)
   node scripts/prekern_html.mjs dist/index.html

   # Multi-viewport Light + Dark horizontal & vertical-rl Hakogumi audit (MID_WORD, WIDOW, RAG, STRETCH incl. pre-<code>, MISSING_TCY)
   node scripts/audit_web.mjs http://localhost:3000 --viewports 375,430,768,1280 --color-scheme both

   # 9-invariant 2D scanline optical spacing audit + 4-stage visual proofing PNG
   node scripts/audit_spacing.mjs http://localhost:3000 --proof spacing-proof.png
   ```
   > **Dark Mode Verification Note**: Because `--ed-irradiation-offset` (`+0.016em` under `prefers-color-scheme: dark`, `+0.018em` under `.dark` / `[data-theme="dark"]`) expands lines by `~0.4–0.7em` to counter dark-background halation (body text, leads, headings and `.ed-caps` alike, also through `darkMode` / `.ed-on-dark`), always audit Dark-capable pages with `--color-scheme both` (use `--media-only` to test `@media (prefers-color-scheme: dark)` without toggling `html.dark`).

---

## 4. Long-Form PDF Workflow (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

1. **One-Command Build + Pre-Kerning + 5-Point Coordinate Audit**:
   ```bash
   python3 scripts/build_pdf.py report.md -o report.pdf --audit
   python3 scripts/build_pdf.py booklet.md -o booklet.pdf --preset luxury --tracking 0.14em --audit
   ```
   `build_pdf.py` automatically runs Pandoc (`--wrap=none`), applies optical heading markup, Morphological `Janome` `<wbr>` + `\u2060` + `.nowrap` protection, pre-solves exact `<canvas>` HTLS kerning via `prekern_html.mjs`, renders via Headless Chromium with `assets/editorial-hakogumi.css`, and verifies **`0 issues`** via `audit_typesetting.py`.
   Segmentation uses the same engine as the web (`scripts/segment_html.mjs` → `web/editorial.mjs`) when Node is available; `--py-segmenter` (or no Node) falls back to Janome. Both apply the shared kinsoku table (`scripts/kinsoku.py` mirrors `web/core/kinsoku.mjs`; `tests/fixtures/kinsoku-cases.json` keeps them in step).
   Layout: 1L = 15.6pt line grid (h1/h2 3行取り, h3 2行取り, lists one blank line around, tables/code/figures padded to the grid by `assets/hakogumi-grid.js`, text area a whole number of lines), running head (`--running-head`, default first h1) and folio, 1-character paragraph indent (`--para space` for a blank line), `<em>` as sesame dots, `--vertical` for 縦組み. The auditor adds `KINSOKU` and `OFF_GRID` (`--grid-pt`).
2. **Visual Inspection Gate**: Always rasterize and visually inspect rendered PDF pages (`150–220 DPI`) alongside `exit 0` coordinate verification.

---

## 5. Bundled Resources

- [`web/editorial.mjs`](web/editorial.mjs) (`.d.ts`): Core morphological segmenter (`0 KB` dict), compound/suffix merger, UAX#14 `\u2060` joiners, and 3-tier HTML formatters.
- [`web/core/presets.mjs`](web/core/presets.mjs) ([`web/presets.d.ts`](web/presets.d.ts), export `jp-editorial-engine/presets`): 9 agent-ready medium presets (`ui`, `lp`, `editorial`, `book`, `magazine`, `luxury`, `poster`, `docs`, `slide`), `recommendMediumPreset()`, `resolveMediumPreset()`, `formatPresetCss()`, and `SPACING_TONE_PRESETS` resolvers.
- [`web/optical-kerning.mjs`](web/optical-kerning.mjs) (`.d.ts`): Horizontal & vertical 2D `<canvas>` HT Letterspacer solvers (`solveCanvasOpticalKerning`, `solveVerticalCanvasOpticalKerning`), `hydrateOpticalElements`, and responsive `fitProseParagraphs` / `observeProseHakogumi`.
- [`web/client.mjs`](web/client.mjs) (`.d.ts`): `<EditorialClientHydrator>` & `useEditorialClient` for Next.js App Router / React hydration.
- [`web/wao-calibrate.mjs`](web/wao-calibrate.mjs) (`.d.ts`): Universal `(JP, Latin)` font-pair optical calibrator.
- [`web/core/font-pairings.mjs`](web/core/font-pairings.mjs) ([`web/font-pairings.d.ts`](web/font-pairings.d.ts), export `jp-editorial-engine/pairings`): Named, eye-tuned `(JP, Latin)` pairings that pin size, weight mapping, axes and optical sizing (`line-seed-allo`: LINE Seed JP + Allo, `size-adjust: 98%`, weights `150/400/700/900`, `ROND 50`, `font-optical-sizing: none`), `getFontPairing()`, `formatFontPairingCss()`. Opt-in: no engine default changes; do not combine with `autoCalibrateWao()` on the same scope.
- [`web/react.mjs`](web/react.mjs) (`.d.ts`) & [`web/rehype-editorial.mjs`](web/rehype-editorial.mjs) (`.d.ts`): React RSC primitives & Astro/MDX Rehype plugin.
- [`scripts/audit_spacing.mjs`](scripts/audit_spacing.mjs), [`scripts/audit_web.mjs`](scripts/audit_web.mjs), [`scripts/prekern_html.mjs`](scripts/prekern_html.mjs), [`scripts/calibrate_fonts.mjs`](scripts/calibrate_fonts.mjs): Zero-Playwright Chrome CDP CLIs.
- [`scripts/build_pdf.py`](scripts/build_pdf.py), [`scripts/word_segmenter.py`](scripts/word_segmenter.py), [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py), [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py): Print PDF suite.
- [`assets/editorial-web.css`](assets/editorial-web.css) & [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css): Web & A4 Print stylesheets.
