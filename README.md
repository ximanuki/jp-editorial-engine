<p align="center">
  <img src="assets/hero-banner.png" alt="jp-editorial-engine — Japanese & Latin Editorial Typesetting + 2D Optical Letter-Spacing Engine" width="100%">
</p>

<p align="center">
  <a href="SKILL.md"><img src="https://img.shields.io/badge/AGENT_SKILL-CLAUDE_%7C_CODEX_%7C_ANTIGRAVITY-1E1D1B?style=flat-square" alt="Agent Skill"></a>
  <a href="web/editorial.mjs"><img src="https://img.shields.io/badge/WEB_v3.0-NEXT.JS_%7C_ASTRO_%7C_REACT_(0KB_DICT)-0F766E?style=flat-square" alt="Web Next.js Astro React"></a>
  <a href="web/optical-kerning.mjs"><img src="https://img.shields.io/badge/OPTICAL-HT_LETTERSPACER_2D_%2B_GPOS_METRICS-16325C?style=flat-square" alt="HT Letterspacer 2D + GPOS Metrics"></a>
  <a href="scripts/build_pdf.py"><img src="https://img.shields.io/badge/PDF-JANOME_%2B_PYMUPDF_AUDIT-3F3F46?style=flat-square" alt="Janome + PyMuPDF"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-57554F?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <b>「語中分割ゼロの形態素改行 × スマホ〜PC・縦組み天地箱組み」に加え、HT Letterspacer 2D膜張りポリゴンによる「実ピクセル輪郭の和文光学カーニング」と「欧文 GPOS Metrics 無分割保護・和欧自動較正」を統合した、Web（Next.js / Astro / React）＆長文 PDF 対応の組版エンジン。</b><br>
  <sub>Zero-lookup-table 2D optical letter-spacing, native OpenType GPOS/ligature preservation, universal Wao-konshoku calibration, horizontal & vertical-rl Hakogumi, and automated 9-invariant DOM / PDF auditing.</sub>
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

## What's New in `v3.0` — 2D Polygon Optical Spacing, Native Latin Metrics & Vertical Hakogumi

固定の文字名リストを一切廃止し、**「実ピクセル輪郭（HT Letterspacer 45°膜張りポリゴン）」「欧文 GPOS `kern`・合字・語間の無分割保護」「スマホ幅〜PC幅および縦組み（`vertical-rl`）の天地箱組み」** を一気通貫で解決します。

<p align="center">
  <img src="assets/spacing-proof.png" alt="Optical Letter-Spacing & Wao-Konshoku Proofing Plate" width="100%">
</p>

1. **HT Letterspacer 2D 膜張りポリゴン × BubbleKern ゼロ帯域 × 3文字均衡（`web/optical-kerning.mjs`）**  
   DOM 接続 `<canvas>` で OpenType `"palt" 1` の実字幅・位置を正確に反映した上で、漢字参照帯域切り出し・凹み深さ `18%` クランプ・`45°` 対角線閉鎖（`diagonize`）により知覚白面積を算出。標準漢字同士は `0em` に固定しつつ、明朝体 `palt` 単体で過密になる `しい`・`と余`・中黒 `・` の窮屈さを回復し、ゴシック体で残る促音・拗音（`ちょっ`・`って`）の白穴を引き締めます。
2. **欧文 GPOS `kern`・合字（`ffi`/`fl`）・語間の無分割保護**  
   英単語や連続欧文フレーズを1文字 `<span>` に分割せず単一ランとして保持することで、HarfBuzz の GPOS カーニング（`WA`, `AV`, `LT`, `Ty`, `Of`）と合字を 100% 維持。純欧文見出し（`.ed-latin-pure`）の等倍維持、単独 ALL CAPS 見出し（`.ed-caps-phrase`）での字間 `+0.045em` × 語間 `word-spacing: +0.09em` 連動、および和欧境界の左右対称クッション（`--ed-wao-right`）を備えます。
3. **縦組み（`vertical-rl`）2D 垂直輪郭ソルバー・自動縦中横・天地箱組み**  
   文字リストなしで扁平字（`一`・`二`）の上下アキを均等化し、縦回転して縦棒になる長音 `ー` を正確に識別。`1〜2桁数字`・`%`・`2文字略語（AI / UI）`・`！？` は正立縦中横（`.ed-tcy`）へ、`Official Typography` や `Next.js 15` は横倒し一体保護へ自動振り分けし、縦組み本文では天（上端）・地（下端）が揃う箱組みを実現します。
4. **スマホ幅（`>= 300px`）〜デスクトップ動的箱組み追い込み（`fitProseParagraphs`）**  
   `持続可能性` や `Next.js 15` の語中分断を防ぎつつ、狭いスマホカラムや縦組み段での字間間延び・短行落ちを `-0.038em .. +0.042em` の不可視トラッキングで自動収束させます。
5. **9項目光学スペーシング監査 ＆ 4段客観視校正シート（`scripts/audit_spacing.mjs`）**  
   `COUNTER_FUSION`・`TRIAD_ASYMMETRY`・`GAP_HOLE`・`WAO_MISMATCH`・`LOWERCASE_TRACKING_LEAK`・`LATIN_METRICS_CORRUPTION`・`LATIN_OVERHANG_HOLE`・`CAPS_STEM_CLAMP`・`WORD_SPACE_FUSION` を2Dスキャンライン積分で定量判定します。

---

## Why `jp-editorial-engine`? — Solving Horizontal & Vertical Hakogumi

HTML / CSS で日本語の Web 記事・縦組みコラム・複数ページの白書を組む際、従来の手法では**「単語の分断」か「端の崩壊・字間爆発」の二択**に陥ります。

<p align="center">
  <img src="assets/specimen-comparison.png" alt="Horizontal, Mobile & Vertical Hakogumi Specimen Comparison" width="100%">
</p>

| 組版方式 | 改行・文字送り単位 | 箱組み（右端／天地揃え） | 実戦での挙動 |
| :--- | :--- | :--- | :--- |
| **A. 素のベタ組み**<br>`word-break: normal` | 任意の1文字境界 | 端だけは揃う | **× 語中分割・横倒し多発**：`持続／可能性`・`安全確／保`・`お／金` が無差別に切断され、縦組みでは `12`・`4`・`AI` が横倒しになる。 |
| **B. 文節改行単体**<br>`BudouX + keep-all` | 文節（10〜15文字） | 崩れる／間延び | **× 端の大穴・字間爆発**：長い文節が1塊になるため、左揃えでは3〜7文字の大穴が空き、`justify` 時は字間が異常に間延びする。 |
| **C. `jp-editorial-engine v3.0`**<br>`最小語 <wbr> + 2D HTLS + 微細追い込み` | **最小語（2〜4文字）**<br>＋複合語保護＋和欧分離 | **スマホ・PC・縦組みすべて端正な箱組み** | **✓ 完全両立**：`安全／確保` の語境界のみで折り返しつつ `持続可能性`・`Next.js 15` を保護し、見出しの光学カーニングと縦組み天地揃えまで一貫解決。 |

---

## Dual-Pipeline Closed-Loop Architecture

Web（外部辞書 `0 KB`・RSC / Astro 対応）と Print PDF（Janome ＋ Chromium ＋ PyMuPDF 座標監査）の双方を単一の組版原則と自動監査ループで駆動します。

<p align="center">
  <img src="assets/architecture-flow.png" alt="v3.0 Unified Web & Print PDF Closed-Loop Architecture" width="100%">
</p>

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
        冬期の安全確保と住民サービスの持続可能性を両立するため、お金の不足や大規模催事の運営課題を解消し、Next.js 15やGPT-4oによる基盤整備を推進します。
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
├── web/
│   ├── editorial.mjs (.d.ts)        # Intl.Segmenter + compound/suffix/UAX#14 merger + 3-tier formatters
│   ├── optical-kerning.mjs (.d.ts)  # Horizontal & vertical 2D <canvas> HTLS solvers + Hakogumi micro-fitter
│   ├── client.mjs (.d.ts)           # <EditorialClientHydrator> & useEditorialClient for React / Next.js
│   ├── wao-calibrate.mjs (.d.ts)    # First-principles Wao-konshoku geometry & runtime auto-calibrator
│   ├── react.mjs (.d.ts)            # Next.js RSC & React <EditorialHeading>, <EditorialLead>, <EditorialText>
│   └── rehype-editorial.mjs (.d.ts) # Astro / @next/mdx / Unified Rehype AST plugin
├── scripts/
│   ├── calibrate_fonts.mjs          # Build-time zero-CLS (JP, Latin) font-pair calibrator CLI
│   ├── prekern_html.mjs             # Build-time Headless Chrome HTLS optical pre-kerner CLI
│   ├── audit_spacing.mjs            # 9-invariant 2D scanline optical auditor & 4-stage PNG generator
│   ├── audit_web.mjs                # Multi-viewport horizontal & vertical-rl Chrome CDP Hakogumi auditor
│   ├── build_pdf.py                 # 1-command Markdown -> pre-kerned Hakogumi PDF + coordinate audit CLI
│   ├── word_segmenter.py            # Janome POS morphological <wbr> + UAX#14 \u2060 + Wao isolator
│   ├── audit_typesetting.py         # PyMuPDF 5-point coordinate bbox auditor CLI
│   └── fitting_helpers.py           # Optical PDF headings, Pandoc sanitizer & Chromium PDF runner
└── assets/
    ├── editorial-web.css            # Full-spectrum Web stylesheet (GPOS Metrics, Wao, vertical Hakogumi, tcy)
    ├── editorial-hakogumi.css       # Reference A4 print stylesheet (1L rhythm, Wao & vertical support)
    ├── hero-banner.png              # Key visual broadside header
    ├── spacing-proof.png            # Optical letter-spacing & Wao specimen plate
    ├── specimen-comparison.png      # Horizontal, mobile & vertical Hakogumi comparison broadside
    └── architecture-flow.png        # Unified Web & Print PDF closed-loop architecture diagram
```

## License

[MIT License](LICENSE) &copy; [@ximanuki](https://github.com/ximanuki)
