<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-banner-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/hero-banner-light.png">
    <img src="assets/hero-banner.png" alt="jp-editorial-engine v3.0 — Japanese & Latin Editorial Typesetting + 2D Optical Contour Engine" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://jp-editorial-engine.vercel.app/"><img src="https://img.shields.io/badge/LIVE_DEMO-INTERACTIVE_SPECIMEN-1B6B5A?style=flat-square&labelColor=1C1C1C" alt="Live Interactive Demo"></a>
  <a href="SKILL.md"><img src="https://img.shields.io/badge/AGENT_SKILL-CLAUDE_%7C_CODEX_%7C_ANTIGRAVITY-2E2E2E?style=flat-square&labelColor=1C1C1C" alt="Agent Skill"></a>
  <a href="web/editorial.mjs"><img src="https://img.shields.io/badge/WEB_v3.0-NEXT.JS_%7C_ASTRO_%7C_REACT_(0KB_DICT)-2E2E2E?style=flat-square&labelColor=1C1C1C" alt="Web Next.js Astro React"></a>
  <a href="scripts/build_pdf.py"><img src="https://img.shields.io/badge/PDF-JANOME_%2B_PYMUPDF_AUDIT-2E2E2E?style=flat-square&labelColor=1C1C1C" alt="Janome + PyMuPDF"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-2E2E2E?style=flat-square&labelColor=1C1C1C" alt="MIT License"></a>
</p>

<p align="center">
  <b>Web（<code>Next.js</code> / <code>Astro</code> / <code>React</code>）と印刷 PDF の日本語・英数字混じりの文字組みを、自動で「プロの編集デザイン品質」に整える組版エンジンです。</b><br>
  <sub>Japanese &amp; Latin editorial typesetting engine for Responsive Web and Print PDF — clean line breaks, optical heading kerning, automatic Wao calibration, and vertical Hakogumi.</sub>
</p>

<p align="center">
  <a href="https://jp-editorial-engine.vercel.app/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/live-demo-banner-dark.png">
      <source media="(prefers-color-scheme: light)" srcset="assets/live-demo-banner-light.png">
      <img src="assets/live-demo-banner-light.png" alt="Live Interactive Demo — Open jp-editorial-engine.vercel.app in your browser" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <sub>Live Demo → <a href="https://jp-editorial-engine.vercel.app/">https://jp-editorial-engine.vercel.app/</a></sub>
</p>

### 導入すると何が変わるか

- **単語の途中でぶつ切りにならない**：複合語や製品名（`持続可能性`・`Next.js 15`）を守りながら、スマホ幅から PC 幅まで右端がピタッと揃う「箱組み」に整えます。
- **見出しの「空きすぎ・詰まりすぎ」が消える**：文字ごとの白い面積を自動で読み取り、ひらがなの隙間や `っ・ゃ・ー・中黒` のムラを滑らかに均します（固定の文字リスト不要）。
- **日本語と英語が自然に馴染む**：日本語フォントと欧文フォントのサイズ差・ベースライン・前後の余白を自動調整し、欧文本来のカーニング（`Ty`）や合字（`ffi`）も壊しません。
- **縦書き・長文 PDF まで同じ品質で通る**：`12月4日` や `AI` の自動縦中横、上下が揃う縦組み箱組み、A4 白書 PDF の自動組版チェックまで一貫して対応します。

---

## Before / After — 従来の CSS 組版との違い

HTML / CSS で日本語の記事・縦組みコラム・複数ページの白書を組む際、従来の手法では**「単語の分断」か「端の崩壊・字間爆発」の二択**に陥ります。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/specimen-comparison-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/specimen-comparison-light.png">
    <img src="assets/specimen-comparison.png" alt="FIG. 01 — Horizontal, Box Prose & Vertical-RL Auto-TCY Specimen Comparison" width="100%">
  </picture>
</p>

| 組版方式 | 改行・文字送り単位 | 箱組み（右端／天地揃え） | 実戦での挙動 |
| :--- | :--- | :--- | :--- |
| **A. 素のベタ組み**<br>`word-break: normal` | 任意の1文字境界 | 端だけは揃う | **× 語中分割・横倒し多発**：`持続／可能性`・`組版／品質`・`お／金` が無差別に切断され、縦組みでは `12`・`4`・`AI` が横倒しになる。 |
| **B. 文節改行単体**<br>`BudouX + keep-all` | 文節（10〜15文字） | 崩れる／間延び | **× 端の大穴・字間爆発**：長い文節が1塊になるため、左揃えでは3〜7文字の大穴が空き、`justify` 時は字間が異常に間延びする。 |
| **C. `jp-editorial-engine v3.0`**<br>`最小語 <wbr> + 2D HTLS + 微細追い込み` | **最小語（2〜4文字）**<br>＋複合語保護＋和欧分離 | **スマホ・PC・縦組みすべて端正な箱組み** | **✓ 完全両立**：語境界のみで折り返しつつ `持続可能性`・`Next.js 15` を保護し、見出しの光学カーニングと縦組み天地揃えまで一貫解決。 |

<p align="center">
  <sub>この比較を自分のテキストで試す → <a href="https://jp-editorial-engine.vercel.app/">https://jp-editorial-engine.vercel.app/</a></sub>
</p>

---

## Quick Install

### A. As an Agent Skill (Claude Code / Codex / Antigravity / Cursor)

```bash
npx skills add ximanuki/jp-editorial-engine
```

### B. As a Zero-Dependency npm Package (`Next.js` / `Astro` / `React` / `Vite`)

```bash
npm install github:ximanuki/jp-editorial-engine
```

<details>
<summary><b>Manual Installation (Claude Code / Codex / Antigravity)</b></summary>

```bash
git clone https://github.com/ximanuki/jp-editorial-engine.git ~/.agents/skills/jp-editorial-engine

# Optional symlinks for Claude Code & Codex skill loaders
ln -sfn ~/.agents/skills/jp-editorial-engine ~/.claude/skills/jp-editorial-engine
ln -sfn ~/.agents/skills/jp-editorial-engine ~/.codex/skills/jp-editorial-engine

# Python runtime dependencies for morphological segmentation & PDF coordinate auditing
pip install -r ~/.agents/skills/jp-editorial-engine/requirements.txt
```

</details>

### One-Command Quick Start (Calibrate / Proof Sheet / Web Audit / PDF Build)

```bash
# 1. Measure & generate zero-CLS CSS for ANY (Japanese, Latin) font pair
node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro"

# 2. Run 9-invariant 2D optical spacing audit & output a 4-stage designer proofing sheet PNG
node scripts/audit_spacing.mjs --text "美しいTypographyとひらがなの呼吸" --proof spacing-proof.png

# 3. Audit horizontal & vertical-rl Web Hakogumi across mobile/tablet/desktop viewports
node scripts/audit_web.mjs http://localhost:3000 --viewports 375,768,1280

# 4. Build a pre-kerned Hakogumi A4 PDF from Markdown & run 5-point PyMuPDF coordinate auditing
python3 scripts/build_pdf.py report.md -o report.pdf --audit
```

---

## Web Usage (`Next.js` / `Astro` / `React` — 外部辞書 0 KB)

### 1. Next.js App Router (RSC + Client Hydrator) / React

```tsx
import "jp-editorial-engine/css";
import { EditorialHeading, EditorialLead, EditorialText } from "jp-editorial-engine/react";
import { EditorialClientHydrator } from "jp-editorial-engine/client";

export default function FeatureSection() {
  return (
    <section className="ed-container">
      {/* document.fonts.ready 後に和欧自動較正 + 2D HTLS 光学カーニング + 動的箱組み追い込みを実行 */}
      <EditorialClientHydrator jpFont="A P-OTF A1 Mincho StdN" latinFont="Adobe Garamond Pro" />

      {/* Tier 1: 2D HTLS 光学カーニング + 欧文 GPOS/合字無分割保護 + WAI-ARIA .ed-sr-only */}
      <EditorialHeading as="h1" fontSizePx={40} tone="neutral">
        美しいTypographyと和文組版の統合設計
      </EditorialHeading>

      {/* Tier 2: 小書き・疎な仮名ペア選択補正 + 和欧分離 */}
      <EditorialLead>
        ちょっと待って、Officialな見出しや本文の文字間が崩れていませんか？
      </EditorialLead>

      {/* Tier 3: スマホ〜PC箱組み + 持続可能性 / Next.js 15 保護 + 欧文小文字 0em ロック */}
      <EditorialText protect={["自社プロダクト名"]}>
        デジタル出版における組版品質と開発速度の持続可能性を両立するため、見出しの光学カーニングから本文の箱組みまでを一貫して自動化する設計基盤が求められています。Next.js 15やAstroなどの現代的なWeb環境においても、印刷物と変わらない端正な読書体験を実現します。
      </EditorialText>

      {/* 縦組み見出し・本文: 1〜2桁数字・AI・！？の自動縦中横 (.ed-tcy) + 天地箱組み */}
      <EditorialHeading as="h2" vertical>
        12月4日開催・第38回AI会議
      </EditorialHeading>
    </section>
  );
}
```

### 2. Astro / Next.js MDX（Rehype プラグイン）＆ 静的 HTML ビルド時事前解決

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import rehypeEditorial from "jp-editorial-engine/rehype";

export default defineConfig({
  markdown: {
    rehypePlugins: [[rehypeEditorial, { protect: ["自社プロダクト名"], tone: "neutral" }]],
  },
});
```

```bash
# SSG 出力後の静的 HTML に <canvas> HTLS 光学値と和欧 CSS 変数を事前焼き込み（クライアント JS ゼロ運用も可能）
node scripts/prekern_html.mjs dist/index.html
```

---

<a id="performance--usage-guide"></a>
## Performance & Usage Guide — ランタイム計測 (`<canvas>`) とビルド時焼き込み (`prekern`) の使い分け

### 長文ページでも重くならない理由

1. **本文（`.ed-prose` / `<EditorialText>`）では `<canvas>` 計測を一切行いません（`0回`）**。  
   本文の改行制御はブラウザ標準の `Intl.Segmenter` による軽量なテキスト分割（外部辞書 `0 KB`）のみで完結し、`fitProseParagraphs` も段落の行数・伸縮率を軽量チェックするだけです。
2. **`<canvas>` 2D スキャンライン計測が走るのは見出し（`.ed-optical`：`h1`〜`h3`）のみ**です。  
   さらに `(フォント, OpenType 特徴量, 文字)` 単位でピクセル輪郭をメモリキャッシュ（`_GLYPH_CACHE`）するため、一般的な記事ページ（見出し 5〜15 個・ユニーク 40〜80 文字）での実行時間は **`約 2〜6 ms`**（`document.fonts.ready` 後に 1 回のみ、スクロール中の再計算ゼロ）です。
3. **安全弁（Safety Valves）**：  
   - `<EditorialHeading maxOpticalLength={180}>`：誤って長文段落を見出しコンポーネントに渡した場合でも、180 文字超で自動的に軽量な Tier 2 リード処理へフォールバックします。
   - `<EditorialClientHydrator fitProse={false} />`：1 万字超の単一長文ドキュメントなどで `ResizeObserver` による段落測定すら省きたい場合に無効化できます。

### 3つの導入パターン早見表（迷ったらこれ）

| パターン | おすすめの用途・ページ規模 | クライアント負荷 / JS 量 | 使う API・コマンド |
| :--- | :--- | :--- | :--- |
| **① ランタイム自動補正**<br>（まず試す標準構成） | LP・コーポレートサイト・ブログ記事・CMS 連携などの動的ページ（1 ページの見出し `〜25 個` 目安） | `document.fonts.ready` 後に **`約 2〜6 ms`**<br>（本文 `<canvas>` 計測ゼロ） | `<EditorialHeading>` + `<EditorialText>` + `<EditorialClientHydrator />`<br>※ 事前に `calibrate_fonts.mjs` の CSS を貼ると和欧 CLS もゼロ |
| **② ビルド時事前焼き込み (`prekern`)**<br>（長文・SSG・JS ゼロ運用） | 見出しが **`30 個以上`** 並ぶ長文ドキュメント／書籍ページ、Astro・Next.js 静的書き出し（SSG）、**クライアント JS `0 KB`・完全ゼロ CLS** を求める本番サイト、PDF 生成 | **ブラウザ実行 `0 ms`**<br>（HTML に `letter-spacing` と和欧変数を静的出力済み） | ビルド後に `node scripts/prekern_html.mjs dist/**/*.html` ＋ `node scripts/calibrate_fonts.mjs` |
| **③ 本文箱組み＋和欧較正のみ**<br>（フィード・大量テキスト一覧） | SNS タイムライン、検索結果、数百件のカード一覧など、見出しの 1 文字光学カーニングが不要で「語中分割ゼロの改行＋和欧サイズ調和」だけ効かせたい場面 | **ブラウザ計測 `0 ms`**<br>（純粋な `<wbr>` 分割 ＋ CSS のみ） | `<EditorialText>` / `rehypeEditorial` ＋ `calibrate_fonts.mjs`（Hydrator 不要） |

---

## What's New in `v3.0` — 2D Polygon Optical Spacing, Native Latin Metrics & Vertical Hakogumi

固定の文字名リストを一切廃止し、**「実ピクセル輪郭（HT Letterspacer 45°膜張りポリゴン）」「欧文 GPOS `kern`・合字・語間の無分割保護」「スマホ幅〜PC幅および縦組み（`vertical-rl`）の天地箱組み」** を一気通貫で解決します。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/spacing-proof-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/spacing-proof-light.png">
    <img src="assets/spacing-proof.png" alt="FIG. 02 — 2D Pairwise Optical Contour & Companion-Latin WAO Proofing Plate" width="100%">
  </picture>
</p>

1. **ペア単位の 2D 光学ギャップ解法（`web/optical-kerning.mjs`）**  
   DOM 接続 `<canvas>` に実際の書体・ウェイト・`palt`・オプティカルサイズで描いた字形から、走査線ごとの白（送り幅の端からインクまでの距離）を読み取ります。各字は自分の凹みの白を深さ `0.15em` までだけ持ち、インクのない走査線は `45°` で閉じます（HT Letterspacer の `setDepth` / `diagonize` を、隣り合う 2 字の向かい合う輪郭に対して評価）。知覚上のアキは「平均の白」と「最接近距離」の合成で、目標値はその書体自身の漢字（`国東永書`）どうしのリズムから実測します。字種別の目標値や文字・ペアの対応表は持ちません。詰めは余分な白を取るだけで、その書体の漢字間のインク間隔（走査線上の最接近と字面の水平距離の両方）で止まり、開けるのは書体の送り幅のままでは衝突する組だけです。幅が半角に満たない字（読点・句点・中黒、括弧、一本棒の仮名）は、設計された半角ボディの一部を残します。送り幅の片側に寄せて置かれた字（左右のサイドベアリングの差が `0.25〜0.45em` 以上ある字。読点・句点・括弧がこれに当たりますが、文字の一覧ではなく字形の寸法で判定します）は、開いている側に間を残します。残す量は、詰めの下限に `0.08em` と字形に応じた分を足した値で、背の低い記号はシルエット面積の平方根の `0.8` 倍（句点は読点より大きいので、句点の後ろの方が広くなります）、背の高い括弧はインク幅の `0.35` 倍です。このため括弧の外側は内側より広く残ります。同じ側に寄った字が続く所（`。」`、`（「`）はベタで組み、開いた側どうしが向き合う所（`」「`）で残す間の下限は、2 つ分の和ではなく大きい方の 1 つ分です（1 か所で詰める量の上限 `0.8em` は変えていないので、実際の間はこれより広く残ることがあります）。また、インクの外接矩形どうしの距離がその書体の漢字間の半分ほどを下回り、しかも輪郭が別の高さですれ違っている組（濁点と横棒など）は、漢字間と同じ距離まで開けます。
2. **欧文 GPOS `kern`・合字（`ffi`/`fl`）・語間の無分割保護**  
   英単語や連続欧文フレーズを1文字 `<span>` に分割せず単一ランとして保持することで、HarfBuzz の GPOS カーニング（`WA`, `AV`, `LT`, `Ty`, `Of`）と合字を 100% 維持。純欧文見出し（`.ed-latin-pure`）の等倍維持、単独 ALL CAPS 見出し（`.ed-caps-phrase`）での字間 `+0.045em` × 語間 `word-spacing: +0.09em` 連動、および和欧境界の左右対称クッション（`--ed-wao-right`）を備えます。
3. **縦組み（`vertical-rl`）2D 垂直輪郭ソルバー・自動縦中横・天地箱組み**  
   文字リストなしで扁平字（`一`・`二`）の上下アキを均等化し、縦回転して縦棒になる長音 `ー` を正確に識別。`1〜2桁数字`・`%`・`2文字略語（AI / UI）`・`！？` は正立縦中横（`.ed-tcy`）へ、`Official Typography` や `Next.js 15` は横倒し一体保護へ自動振り分けし、縦組み本文では天（上端）・地（下端）が揃う箱組みを実現します。
4. **スマホ幅（`>= 300px`）〜デスクトップ動的箱組み追い込み（`fitProseParagraphs`）**  
   `持続可能性` や `Next.js 15` の語中分断を防ぎつつ、狭いスマホカラムや縦組み段での字間間延び・短行落ちを `-0.038em .. +0.042em` の不可視トラッキングで自動収束させます。
5. **9項目光学スペーシング監査 ＆ 4段客観視校正シート（`scripts/audit_spacing.mjs`）**  
   `COUNTER_FUSION`・`TRIAD_ASYMMETRY`・`GAP_HOLE`・`WAO_MISMATCH`・`LOWERCASE_TRACKING_LEAK`・`LATIN_METRICS_CORRUPTION`・`LATIN_OVERHANG_HOLE`・`CAPS_STEM_CLAMP`・`WORD_SPACE_FUSION` を2Dスキャンライン積分で定量判定します。

---

## Dual-Pipeline Closed-Loop Architecture

Web（外部辞書 `0 KB`・RSC / Astro 対応）と Print PDF（Janome ＋ Chromium ＋ PyMuPDF 座標監査）の双方を単一の組版原則と自動監査ループで駆動します。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-flow-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-flow-light.png">
    <img src="assets/architecture-flow.png" alt="FIG. 03 — Unified Web Runtime, Static Prekern & Print PDF Closed-Loop Architecture" width="100%">
  </picture>
</p>

---

## PDF Usage (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

```bash
# 1コマンドで Markdown -> 事前2D光学カーニング見出し＋形態素箱組み PDF 生成 ＋ 5項目座標監査
python3 scripts/build_pdf.py report.md -o report.pdf --audit

# 既存 PDF の単体座標監査（MID_WORD / WIDOW / RAG / STRETCH / PAGE_COUNT）
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --min-last 6
```

---

## Repository Structure

```text
jp-editorial-engine/
├── SKILL.md                         # Agent instructions for Web & PDF workflows (v3.0)
├── package.json                     # Zero-dependency ESM package (/react, /client, /rehype, /optical, /wao, /css)
├── requirements.txt                 # Python deps for PDF workflow (janome, pymupdf, budoux)
├── vercel.json                      # Vercel static deployment config for the live interactive demo
├── demo/
│   ├── index.html                   # 1-page interactive specimen (2D HTLS, width slider, vertical-rl)
│   └── build.mjs                    # Zero-dependency static builder for demo/dist (excluded from npm pack)
├── web/
│   ├── editorial.mjs (.d.ts)        # Intl.Segmenter + compound/suffix/UAX#14 merger + 3-tier formatters
│   ├── optical-kerning.mjs (.d.ts)  # Horizontal & vertical 2D <canvas> HTLS solvers + Hakogumi micro-fitter
│   ├── client.mjs (.d.ts)           # <EditorialClientHydrator>, <EditorialOpticalHydrator> & useEditorialClient
│   ├── wao-calibrate.mjs (.d.ts)    # First-principles Wao-konshoku geometry & runtime auto-calibrator
│   ├── react.mjs (.d.ts)            # Next.js RSC & React <EditorialHeading>, <EditorialLead>, <EditorialText>
│   └── rehype-editorial.mjs (.d.ts) # Astro / @next/mdx / Unified Rehype AST plugin
├── scripts/
│   ├── calibrate_fonts.mjs          # Build-time zero-CLS (JP, Latin) font-pair calibrator CLI
│   ├── prekern_html.mjs             # Build-time Headless Chrome HTLS optical pre-kerner CLI
│   ├── audit_spacing.mjs            # 9-invariant 2D scanline optical auditor & 4-stage PNG generator
│   ├── audit_web.mjs                # Multi-viewport horizontal & vertical-rl Chrome CDP Hakogumi auditor
│   ├── render_readme_assets.mjs     # Reproducible Headless Chrome Darkroom & Silver Paper README asset renderer
│   ├── render_banner_pills.mjs      # Reproducible Headless Chrome Pill Live Demo banner renderer
│   ├── build_pdf.py                 # 1-command Markdown -> pre-kerned Hakogumi PDF + coordinate audit CLI
│   ├── word_segmenter.py            # Janome POS morphological <wbr> + UAX#14 \u2060 + Wao isolator
│   ├── audit_typesetting.py         # PyMuPDF 5-point coordinate bbox auditor CLI
│   └── fitting_helpers.py           # Optical PDF headings, Pandoc sanitizer & Chromium PDF runner
└── assets/
    ├── editorial-web.css            # Full-spectrum Web stylesheet (GPOS Metrics, Wao, vertical Hakogumi, tcy)
    ├── editorial-hakogumi.css       # Reference A4 print stylesheet (1L rhythm, Wao & vertical support)
    ├── hero-banner-{dark,light}.png # Masthead monograph header (Darkroom / Silver Paper + hero-banner.png fallback)
    ├── live-demo-banner-{dark,light}.png # Inverted Editorial Pill clickable README demo banner (Darkroom / Silver Paper)
    ├── specimen-comparison-{dark,light}.png # FIG. 01 Before/After heading, box prose & vertical-rl plate
    ├── spacing-proof-{dark,light}.png # FIG. 02 2D pairwise optical contour & WAO proof plate
    ├── architecture-flow-{dark,light}.png # FIG. 03 Unified Web & Print PDF closed-loop schematic
    └── og-image.png                 # 1280x640 GitHub Social Preview & Vercel OGP card
```

## License

[MIT License](LICENSE) &copy; [@ximanuki](https://github.com/ximanuki)
