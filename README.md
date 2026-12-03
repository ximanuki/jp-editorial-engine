<p align="center">
  <img src="assets/hero-banner.png" alt="jp-editorial-engine — Japanese & Latin 2D Pixel-Physics Optical Letter-Spacing & Editorial Typesetting Engine" width="100%">
</p>

<p align="center">
  <a href="SKILL.md"><img src="https://img.shields.io/badge/AGENT_SKILL-CLAUDE_%7C_CODEX_%7C_ANTIGRAVITY-1E1D1B?style=flat-square" alt="Agent Skill"></a>
  <a href="web/editorial.mjs"><img src="https://img.shields.io/badge/WEB_v3.0-NEXT.JS_%7C_ASTRO_%7C_REACT_(0KB_DICT)-0F766E?style=flat-square" alt="Web Next.js Astro React"></a>
  <a href="web/optical-kerning.mjs"><img src="https://img.shields.io/badge/OPTICAL_v3.0-2D_PIXEL_CONTOUR_(CJK_%2B_LATIN)-16325C?style=flat-square" alt="2D Pixel Optical Kerning"></a>
  <a href="scripts/word_segmenter.py"><img src="https://img.shields.io/badge/PDF-CHROME_PREKERN_%2B_JANOME_%2B_PYMUPDF-3F3F46?style=flat-square" alt="Janome + PyMuPDF"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-57554F?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <b>文字名テーブル・フォント名分岐ゼロの「実グリフ2Dピクセル輪郭・3文字連立光学カーニング（和文・欧文共通）」と「スマホ幅からの動的追い込み箱組み × 任意の和欧自動較正」を統合した、Web（Next.js / Astro / React）＆長文 PDF 組版エンジン。</b><br>
  <sub>True 2D pixel-physics Japanese & Latin optical letter-spacing, universal Wao-konshoku calibration, mobile-to-desktop Hakogumi micro-fitting, and automated 4-stage visual proof / DOM / PDF coordinate auditing.</sub>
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

### One-Command Quick Start (Web Audit / 4-Stage Proof Sheet / PDF Build)

```bash
# 1. Measure & generate zero-CLS CSS for ANY (Japanese, Latin) font pair
node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro"

# 2. Audit 2D pixel-contour optical spacing (Japanese + Latin) & generate a 4-stage proofing sheet PNG
node scripts/audit_spacing.mjs --text "美しいTypographyとひらがなの呼吸" --proof spacing-proof.png

# 3. Build a Hakogumi A4 PDF (auto-running Headless Chrome 2D heading pre-kerning + 5-point PyMuPDF audit)
python3 scripts/build_pdf.py report.md -o report.pdf --audit
```

---

## What's New in `v3.0` — True 2D Pixel-Physics Optical Solver (CJK + Latin) & Mobile Hakogumi

文字ごとの決め打ちテーブルやフォント名分岐を一切持たず、**描画される実フォントの `<canvas>` 2D走査線輪郭・内部カウンター（懐）・3文字連立方程式** から和文・欧文双方のスペーシングを直接導出し、同じ物理指標で厳格監査します。

<p align="center">
  <img src="assets/spacing-proof.png" alt="4-Stage 2D Pixel-Contour Optical Letter-Spacing & Wao-Konshoku Proofing Sheet" width="100%">
</p>

1. **実グリフ2D走査線輪郭 × 3文字三対角連立ソルバー（和文・欧文共通 `solveCanvasOpticalKerning`）**  
   各書記素・合字ユニット（`ffi`, `fl`, IVS異体字, ZWJ絵文字）を `120px` でラスタライズし、2pxセリフ突起を除外した光学ステム端（8%/92%分位）・内部カウンター幅（45%分位）・2D走査線クリアランスを実測。フォント自身の `"東"/"国"`（和文）および `"H"/"n"/"o"`（欧文）を基準チャネルとし、`T-y`, `L-T`, `W-A`, `A-V` のオーバーハング噛み合わせから `A1明朝` 等 `palt` 内蔵フォントの過密防止（`しい`・`とひ`・`と和` の懐保護）まで単一の物理式で解きます。
2. **スマホ幅（`>= 300px`）からの箱組み ＆ 動的追い込み・突き出し（`fitProseParagraphs` / `observeProseHakogumi`）**  
   複合語保護（`持続可能性`・`大規模催事`・`Next.js 15`）と狭幅スマホカラムの右端揃え（箱組み）を両立。InDesign の段落コンポーザと同様に、スマホ幅で行末の字間伸び（`STRETCH`）が生じた段落のみ微細な追い込み・突き出し（`--ed-fit-offset`、欧文小文字は `0em` 固定）を自動適用し、`360px〜1280px` 全画面幅で語中分割ゼロ・字間爆発ゼロの箱組みを維持します。
3. **任意の和欧フォントペア自動較正（`scripts/calibrate_fonts.mjs` / `autoCalibrateWao`）**  
   任意の `(和文フォント, 欧文フォント)` の実グリフ画素境界（漢字字面高 vs 欧文 Cap高・x高・単語空白幅）を計測し、CLS ゼロの `@font-face { size-adjust }` と `--ed-latin-scale` / `--ed-latin-shift` を自動算出します。
4. **和欧共通・5大物理不変条件の定量監査 ＆ 4段客観視校正シート（`scripts/audit_spacing.mjs`）**  
   ① `COUNTER_FUSION`（接触・懐とのゲシュタルト逆転・細仮名→高密度漢字の壁面圧迫）、② `TRIAD_ASYMMETRY`（3文字法の中央文字ずれ）、③ `GAP_HOLE`（白抜け穴）、④ `WAO_MISMATCH`（和欧光学サイズ不整合）、⑤ `LOWERCASE_TRACKING_LEAK`（欧文小文字への字間漏出）を `exit 0/1` で自動判定し、`@2x` PNG 校正シートを出力します。

---

## Why `jp-editorial-engine`? — Solving the Line-Wrap & Hakogumi Trilemma

HTML / CSS で日本語の Web 記事や複数ページの白書・提案書・リサーチレポートを組む際、従来の手法では**「単語の分断」か「右端の崩壊」の二択**に陥ります。

<p align="center">
  <img src="assets/specimen-comparison.png" alt="Comparison of raw beta-gumi, BudouX phrase wrapping, and jp-editorial-engine" width="100%">
</p>

| 組版方式 | 改行単位 | 右端の揃い（箱組み） | スマホ〜長文での挙動 |
| :--- | :--- | :--- | :--- |
| **A. 素のベタ組み**<br>`word-break: normal` | 任意の1文字境界 | 揃う | **× 語中分割が多発**：`安全確／保`・`基／盤`・`大／規模`・`不／足` など最小単語の内部が無差別に切断される。 |
| **B. 文節改行（スライド向け）**<br>`BudouX + keep-all` | 文節（10〜15文字） | 崩れる／間延び | **× 右端大穴・字間爆発**：長い文節が1塊になるため、左揃えでは4〜7文字の穴が空き、`justify` 時は字間が異常に開く。 |
| **C. `jp-editorial-engine v3.0`**<br>`最小語 <wbr> + 動的追い込み + 2D光学` | **最小語＋複合語保護**<br>（`持続可能性` 等を保護） | **スマホ〜PCまで箱組み** | **✓ 両立完遂**：語境界のみで折り返しつつ動的追い込みでスマホ幅の字間伸びも抑止し、見出しの和欧2D光学カーニングまで一貫解決。 |

---

## Closed-Loop Architecture

<p align="center">
  <img src="assets/architecture-flow.png" alt="4-Stage Closed-Loop Typesetting Architecture" width="100%">
</p>

---

## Web Usage (`Next.js` / `Astro` / `React` — 外部辞書 0 KB)

### 1. Next.js App Router (RSC Server Components + Client Pixel Hydrator)

`app/layout.tsx` に一度だけ `<EditorialOpticalHydrator />` を置くと、各ページの `<EditorialHeading>`・`<EditorialText>` は **Server Component のまま**、フォント読み込み完了後に `<canvas>` 2Dピクセル輪郭カーニング（和文・欧文見出し）とレスポンシブ箱組み追い込み（本文）が自動適用されます。

```tsx
// app/layout.tsx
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
// app/page.tsx (Server Component)
import { EditorialHeading, EditorialLead, EditorialText } from "jp-editorial-engine/react";

export default function FeatureSection() {
  return (
    <section>
      {/* Tier 1: 和文・欧文とも実ピクセル2D輪郭から3文字連立光学カーニング（ffi合字・WAI-ARIA・コピー保護） */}
      <EditorialHeading as="h1" fontSizePx={40} tone="neutral">
        美しいTypographyとひらがなの呼吸
      </EditorialHeading>

      {/* Tier 2: 小書き・疎な仮名ペア選択補正 + 和欧分離 */}
      <EditorialLead>
        ちょっと待って、Next.jsやAstroの日本語サイトで文字間がスカスカしていませんか。
      </EditorialLead>

      {/* Tier 3: スマホ〜PC箱組み + 複合語保護（持続可能性・Next.js 15） + 自動追い込み */}
      <EditorialText protect={["自社プロダクト名"]}>
        冬期の安全確保と住民サービスの持続可能性を両立させるため、Next.js 15やGPT-4oによる広域連携基盤を推進します。
      </EditorialText>

      {/* 縦組みコピー + 2〜3桁英数字の自動縦中横 (.ed-tcy) */}
      <EditorialHeading as="h2" vertical>
        2026年・第26回AI会議
      </EditorialHeading>
    </section>
  );
}
```

### 2. Astro / Next.js MDX（Rehype プラグイン ＋ 静的ビルド事前カーニング CLI）

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import rehypeEditorial from "jp-editorial-engine/rehype";

export default defineConfig({
  markdown: {
    // 和文・英語単体とも h1〜h3 を光学ユニット化し、本文に最小語 <wbr> と .ed-latin / .ed-caps 分離を適用
    rehypePlugins: [[rehypeEditorial, { protect: ["自社プロダクト名"], tone: "neutral" }]],
  },
});
```

静的 HTML に対してビルド時に Headless Chrome で2Dピクセルカーニングを焼き込むことも可能です：

```bash
node scripts/prekern_html.mjs dist/index.html -o dist/index.html
```

### 3. マルチ画面幅・2D光学スペーシング監査 CLI（外部 npm パッケージ不要）

```bash
# スマホ(360/375/430px)・タブレット(768px)・PC(1280px)の語中分割・短行落ち・字間伸び・箱組み監査
node scripts/audit_web.mjs http://localhost:3000 --viewports 360,375,430,768,1280

# 和欧5大物理不変条件（COUNTER_FUSION / TRIAD_ASYMMETRY / GAP_HOLE / WAO_MISMATCH / LEAK）監査 ＋ 4段校正PNG出力
node scripts/audit_spacing.mjs http://localhost:3000 --proof spacing-proof.png
```

---

## PDF Usage (`Pandoc` + `prekern_html.mjs` + `Headless Chromium` + `PyMuPDF`)

`scripts/build_pdf.py` は Markdown から HTML を生成した後、印刷前に自動で `scripts/prekern_html.mjs` を呼び出して実フォントの2Dピクセル輪郭カーニングを見出しへ反映し、PyMuPDF（`fitz`）で出力 PDF の実座標5項目監査を実行します。

```bash
# 1コマンドで Markdown -> 2D光学見出し＋形態素箱組み A4 PDF 生成 ＋ 5項目座標監査
python3 scripts/build_pdf.py report.md -o report.pdf --audit

# 既存 PDF の単体監査（CI / 自律エージェントループ向け --json 対応）
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --min-last 6
```

---

## Repository Structure

```text
jp-editorial-engine/
├── SKILL.md                         # Agent instructions for Web & PDF workflows (v3.0)
├── package.json                     # Zero-dependency ESM package (/react, /client, /rehype, /optical, /wao, /css)
├── requirements.txt                 # Python deps for PDF workflow (janome, pymupdf, budoux)
├── web/
│   ├── editorial.mjs (.d.ts)        # Intl.Segmenter + compound/NBSP/UAX#14/anti-widow + HTML formatters
│   ├── optical-kerning.mjs (.d.ts)  # 2D Canvas pixel-contour CJK+Latin solver + responsive Hakogumi micro-fitter
│   ├── wao-calibrate.mjs (.d.ts)    # First-principles Wao-konshoku geometry & runtime auto-calibrator
│   ├── react.mjs (.d.ts)            # Next.js RSC-safe <EditorialHeading>, <EditorialLead>, <EditorialText>
│   ├── client.mjs (.d.ts)           # "use client" <EditorialOpticalHydrator /> (2D headings + prose micro-fit)
│   └── rehype-editorial.mjs (.d.ts) # Astro / @next/mdx / Unified Rehype AST plugin
├── scripts/
│   ├── prekern_html.mjs             # Build-time & PDF Headless Chrome <canvas> 2D optical pre-kerner CLI
│   ├── calibrate_fonts.mjs          # Build-time zero-CLS (JP, Latin) font-pair calibrator CLI
│   ├── audit_spacing.mjs            # 5-invariant CJK+Latin 2D pixel auditor & --proof 4-stage PNG generator
│   ├── audit_web.mjs                # Multi-viewport (360-1280px) Chrome CDP Hakogumi & line-wrap auditor
│   ├── build_pdf.py                 # 1-command Markdown -> Pre-kerned Hakogumi PDF + coordinate audit CLI
│   ├── word_segmenter.py            # Janome POS morphological <wbr> + compound lock + Wao isolator
│   ├── audit_typesetting.py         # PyMuPDF 5-point coordinate bbox auditor CLI
│   └── fitting_helpers.py           # Optical PDF headings, Pandoc sanitizer & Chromium PDF runner
└── assets/
    ├── editorial-web.css            # Full-spectrum Web stylesheet (>=300px Hakogumi, Wao vars, dark mode, tcy)
    ├── editorial-hakogumi.css       # Reference A4 print stylesheet (1L rhythm, Wao & 2x2 grid)
    ├── hero-banner.png              # Key visual header
    ├── spacing-proof.png            # 4-stage 2D pixel-contour optical letter-spacing & Wao proofing sheet
    ├── specimen-comparison.png      # 3-way line-wrap & Hakogumi comparison
    └── architecture-flow.png        # Closed-loop pipeline diagram
```

## License

[MIT License](LICENSE) &copy; [@ximanuki](https://github.com/ximanuki)
