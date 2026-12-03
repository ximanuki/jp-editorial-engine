<p align="center">
  <img src="assets/hero-banner.png" alt="jp-editorial-engine — Japanese Editorial Typesetting & Optical Letter-Spacing Engine" width="100%">
</p>

<p align="center">
  <a href="SKILL.md"><img src="https://img.shields.io/badge/AGENT_SKILL-CLAUDE_%7C_CODEX_%7C_ANTIGRAVITY-1E1D1B?style=flat-square" alt="Agent Skill"></a>
  <a href="web/editorial.mjs"><img src="https://img.shields.io/badge/WEB_v2.0-NEXT.JS_%7C_ASTRO_%7C_REACT_(0KB_DICT)-0F766E?style=flat-square" alt="Web Next.js Astro React"></a>
  <a href="web/optical-kerning.mjs"><img src="https://img.shields.io/badge/SPACING-3--CHAR_OPTICAL_%2B_WAO_AUTO--CALIBRATE-16325C?style=flat-square" alt="Optical Kerning + Wao Calibrate"></a>
  <a href="scripts/word_segmenter.py"><img src="https://img.shields.io/badge/PDF-JANOME_%2B_PYMUPDF_AUDIT-3F3F46?style=flat-square" alt="Janome + PyMuPDF"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-57554F?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <b>「語中分割ゼロの形態素改行 × 箱組み」に加え、3文字法による「白い面積の光学カーニング」と「任意の和欧混植ペア自動較正」を統合した、Web（Next.js / Astro / React）＆長文 PDF 対応の日本語組版エンジン。</b><br>
  <sub>Full-spectrum Japanese editorial typesetting, optical letter-spacing, universal Wao-konshoku font calibration, and automated DOM / 4-stage visual proof / PDF coordinate auditing.</sub>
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

# (Linux / Ubuntu / Docker only) Ensure Japanese CJK fonts and Pandoc/Chromium are installed
# sudo apt-get install -y pandoc chromium-browser fonts-noto-cjk
```

</details>

### One-Command Quick Start (Web Audit / Proof Sheet / PDF Build)

```bash
# 1. Measure & generate zero-CLS CSS for ANY (Japanese, Latin) font pair
node scripts/calibrate_fonts.mjs --jp "Hiragino Sans" --en "Inter"

# 2. Audit optical letter-spacing & generate a 4-stage designer proofing sheet PNG
node scripts/audit_spacing.mjs --text "美しいTypographyとひらがなの呼吸" --proof spacing-proof.png

# 3. Build a Hakogumi A4 PDF from Markdown & run 5-point PyMuPDF coordinate auditing
python3 scripts/build_pdf.py report.md -o report.pdf --audit
```

---

## What's New in `v2.0` — Deep Optical Letter-Spacing & Wao-Konshoku

改行位置と箱組みだけでなく、タイポグラフィの核心である **「文字間の白い面積の等量化」「環境適応（サイズ・ウェイト・ダーク背景光滲・トーン）」「和欧混植の光学サイズ自動較正・欧文小文字保護」** まで一貫して自動化・定量監査します。

<p align="center">
  <img src="assets/spacing-proof.png" alt="4-Stage Letter-Spacing & Wao-Konshoku Objective Proofing Sheet" width="100%">
</p>

1. **白い面積モデル × 3文字スライディング法（`web/optical-kerning.mjs`）**  
   バウンディングボックスの機械的等間隔ではなく、隣接字間の「視覚的な端（凹みに膜を張った白い面積）」・上下オーバーハング噛み合わせ（`VA`, `丁+っ`）・下部張り出し衝突ガード（`と+文`, `し+い`）・連続同字フロア（`いい`, `00`）を計算し、3文字単位で中央文字が視覚的中心に立つよう調整します。OpenType `palt` 内蔵フォント（A1明朝・AXIS・ヒラギノ）の二重詰めも自動抑止します。
2. **任意の和欧フォントペア自動較正（`scripts/calibrate_fonts.mjs` / `autoCalibrateWao`）**  
   固定プリセット表に頼らず、任意の `(和文フォント, 欧文フォント)` の実グリフ画素境界（漢字字面高 vs 欧文 Cap高・x高・単語空白幅）を計測し、CLS ゼロの `@font-face { size-adjust }` と `--ed-latin-scale` / `--ed-latin-shift` を自動算出します。
3. **欧文小文字の側距ロック・合字保護 ＆ 大文字の対称トラッキング**  
   和文の字間調整が欧文小文字へ漏出して英単語がバラバラになる事故（`LOWERCASE_TRACKING_LEAK`）を `.ed-latin`（`letter-spacing: 0em !important` ＋ OpenType `fi`/`fl` 合字・`Ty` カーニング保持）で完全遮断。連続大文字（`.ed-caps`）は開いた上で末尾右オーバーハングを相殺し、`生成AIの時代` が左右対称の中央に収まります。
4. **3段階 Web アーキテクチャ ＋ 縦組み・縦中横（`vertical-rl` + `.ed-tcy`）**  
   - **Display（`<EditorialHeading>`）**：WAI-ARIA 1.2準拠の `.ed-sr-only`（`user-select: none`）でスクリーンリーダー・Lighthouse・SEO・コピー文字列を100%保護した1書記素光学カーニング（NFD結合濁点・IVS異体字・ZWJ絵文字・インライン `<code>`/`<strong>` 対応）
   - **Lead（`<EditorialLead>`）**：小書き文字（`っ,ゃ,ゅ,ょ`）・疎な仮名ペアのみ選択補正する軽量リード組版
   - **Body（`<EditorialText>` / `rehypeEditorial`）**：文字分割 DOM ゼロで形態素 `<wbr>` ＋ 和欧分離 ＋ 短行落ち防止ロック
   - **Vertical（`vertical` prop）**：縦組み専用の扁平字形プロファイル（`一, 二, こ, に, へ, ー`）＋ 2〜3桁英数字の自動縦中横（`.ed-tcy`）
5. **4段客観視校正シート ＆ 黒み濃度 CV 数値監査（`scripts/audit_spacing.mjs`）**  
   デザイナーが行う客観視手法（① 通常表示、② ブラー黒み検査、③ 180°上下反転検査、④ 文字間白面積ヒートマップ＆ガウシアン黒み濃度波形）を1枚の `@2x` PNG として出力し、`GAP_HOLE`・`INK_CLUMP`・`WAO_MISMATCH`・`LOWERCASE_TRACKING_LEAK` を `exit 0/1` で自動判定します。

---

## Why `jp-editorial-engine`? — Solving the Line-Wrap & Hakogumi Trilemma

HTML / CSS で日本語の Web 記事や複数ページの白書・提案書・リサーチレポートを組む際、従来の手法では**「単語の分断」か「右端の崩壊」の二択**に陥ります。

<p align="center">
  <img src="assets/specimen-comparison.png" alt="Comparison of raw beta-gumi, BudouX phrase wrapping, and jp-editorial-engine" width="100%">
</p>

| 組版方式 | 改行単位 | 右端の揃い（箱組み） | 長文・レスポンシブでの挙動 |
| :--- | :--- | :--- | :--- |
| **A. 素のベタ組み**<br>`word-break: normal` | 任意の1文字境界 | 揃う | **× 語中分割が多発**：`安全確／保`・`お／金`・`大／規模`・`不／足` など最小単語の内部が無差別に切断される。 |
| **B. 文節改行（スライド向け）**<br>`BudouX + keep-all` | 文節（10〜15文字） | 崩れる／間延び | **× 右端大穴・字間爆発**：長い文節が1塊になるため、左揃えでは4〜7文字の穴が空き、`justify` 時は字間が異常に開く。 |
| **C. `jp-editorial-engine`**<br>`最小語 <wbr> + keep-all + optical` | **最小語（2〜4文字）**<br>＋複合語境界のみ許可 | **美しい箱組み** | **✓ 両立完遂**：`安全／確保`・`大規模／催事` の語境界のみで折り返しつつ最小語内部を保護し、短行落ち・和欧不均衡・仮名の白抜けも解消。 |

---

## Closed-Loop Architecture

人間のエディトリアルデザイナーが行う「版面・和欧較正 ➔ 光学カーニング＆最小語境界制御 ➔ 実座標・黒み濃度監査 ➔ 追い込み／突き出し」を閉ループとして実装しています。

<p align="center">
  <img src="assets/architecture-flow.png" alt="4-Stage Closed-Loop Typesetting Architecture" width="100%">
</p>

---

## Web Usage (`Next.js` / `Astro` / `React` — 外部辞書 0 KB)

ブラウザおよび Node 18+ / Edge 標準搭載の `Intl.Segmenter("ja", { granularity: "word" })` を核としているため、**数MBの形態素辞書をクライアントへ配信することなく（外部 npm 依存 0 個）** 動作します。

### 1. Next.js App Router (RSC: クライアント JS 増加 0 byte) / React

```tsx
import "jp-editorial-engine/css";
import { EditorialHeading, EditorialLead, EditorialText } from "jp-editorial-engine/react";

export default function FeatureSection() {
  return (
    <section>
      {/* Tier 1: 3文字光学カーニング + aria-label 保護 + ダーク背景/トーン適応 */}
      <EditorialHeading as="h1" fontSizePx={40} tone="neutral">
        美しいTypographyとひらがなの呼吸
      </EditorialHeading>

      {/* Tier 2: 小書き・疎な仮名ペアのみ選択カーニング + 和欧分離 */}
      <EditorialLead>
        ちょっと待って、Next.jsやAstroの日本語サイトで文字間がスカスカしていませんか。
      </EditorialLead>

      {/* Tier 3: DOM肥大ゼロの形態素 <wbr> + 欧文小文字ロック + 文末短行落ち防止 */}
      <EditorialText protect={["自社プロダクト名"]}>
        冬期の安全確保と住民サービスの持続可能性を両立させるため、再契約意向99.2％という評価基盤を活かした広域連携を推進します。
      </EditorialText>

      {/* 縦組みコピー + 2〜3桁英数字の自動縦中横 (.ed-tcy) */}
      <EditorialHeading as="h2" vertical>
        2026年・第26回AI会議
      </EditorialHeading>
    </section>
  );
}
```

### 2. 任意の和欧フォントペア自動較正（ビルド時 Zero-CLS ＆ ランタイム `< 1ms`）

```bash
# システムフォントや Google Fonts の実グリフ寸法を計測し、@font-face size-adjust と CSS変数を出力
node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro"
node scripts/calibrate_fonts.mjs --jp "Noto Sans JP" --en "Inter" --google-fonts
```

動的フォント環境ではクライアント側で1行呼ぶだけで自動較正できます：

```ts
import { autoCalibrateWao } from "jp-editorial-engine/wao";

// document.fonts.ready 後に < 1ms で実測し --ed-latin-scale / --ed-latin-shift を反映
await document.fonts.ready;
autoCalibrateWao({ jpFont: "Hiragino Sans", latinFont: "Inter" });
```

### 3. Astro / Next.js MDX（Rehype プラグインで全記事へ一括適用）

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import rehypeEditorial from "jp-editorial-engine/rehype";

export default defineConfig({
  markdown: {
    // h1〜h3 の光学カーニング（aria-label保護）、本文の最小語 <wbr>、.ed-latin / .ed-caps 分離を一括適用
    rehypePlugins: [[rehypeEditorial, { protect: ["自社プロダクト名"], tone: "neutral" }]],
  },
});
// ※ 共通レイアウト側で `import "jp-editorial-engine/css";` を読み込んでください
```

### 4. マルチ画面幅・光学スペーシング監査 CLI（Playwright 等不要）

ローカルの Chrome / Chromium（CDP 標準 WebSocket）だけで、スマホ〜PC幅の改行・箱組み監査と4段客観視校正シート出力を実行できます：

```bash
# スマホ(375px)・タブレット(768px)・PC(1280px)の語中分割・短行落ち・箱組み監査
node scripts/audit_web.mjs http://localhost:3000 --viewports 375,768,1280

# 白抜け穴(GAP_HOLE)・黒ダマ(INK_CLUMP)・和欧不均衡(WAO_MISMATCH)・小文字漏出の数値監査 ＋ 4段校正PNG出力
node scripts/audit_spacing.mjs http://localhost:3000 --proof spacing-proof.png
```

---

## PDF Usage (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

### 1. 5-Point PDF Coordinate Auditor (`scripts/audit_typesetting.py`)

PyMuPDF（`fitz`）で出力 PDF の実グリフ座標（`x0, y0, x1, y1`）を走査し、5種類の組版欠陥を検出します。

```bash
# 1コマンドで Markdown -> 光学見出し＋形態素箱組み PDF 生成 ＋ 5項目座標監査
python3 scripts/build_pdf.py report.md -o report.pdf --audit

# 既存 PDF の単体監査（CI / 自律エージェントループ向け --json 対応）
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --min-last 6
```

| 監査コード | 検出対象 | 判定ロジック |
| :--- | :--- | :--- |
| **`MID_WORD`** | 最小単語内部の語中分割 | 行末と次行頭を結合し Janome 最小語境界と照合（例：`安全確 / 保`、`99.2％ / という` を検出） |
| **`WIDOW`** | 段落・表セル末尾の短行落ち | 最終行の実文字数（句読点・括弧除く）が閾値以下（例：`...寄せられて / おります。`） |
| **`RAG`** | 非最終行の右端欠け | 広幅カラム（`> 140pt`）の非最終行が右端基準線より `> 0.76em` 手前で途切れている行 |
| **`STRETCH`** | ジャスティファイ字間開き過ぎ | 実描画幅が自然文字幅合計より `+0.16em/字` 以上間延びしている行 |
| **`PAGE_COUNT`** | ページ溢れ・白紙ページ混入 | `--expected-pages` 指定値との不一致 |

### 2. Python Pipeline Helpers (`scripts/`)

```python
import subprocess
from scripts.word_segmenter import segment_html_for_typesetting
from scripts.fitting_helpers import (
    sanitize_pandoc_tables,
    apply_optical_headings_html,
    apply_micro_fitting,
    apply_heading_budoux,
    render_html_to_pdf,
)

raw_html = subprocess.run(
    ["pandoc", "-f", "markdown", "-t", "html", "--wrap=none"],
    input=markdown_src, text=True, capture_output=True, check=True
).stdout

html = sanitize_pandoc_tables(raw_html)
html = apply_optical_headings_html(html, extra_protected=["地域ブランド名"])
html = apply_micro_fitting(html, [
    ("経済波及を広げる好循環の創出が期待されます。", "fit-tight-4"),  # -0.022em (追い込み)
    ("広域観光動線への組込みを図ります。", "fit-loose-1"),            # +0.020em (突き出し)
])
html = segment_html_for_typesetting(html, extra_protected=["地域ブランド名"])
html = apply_heading_budoux(html)
```

---

## Ecosystem & Scope

| 用途・媒体 | 推奨ツール / スキル |
| :--- | :--- |
| **1〜3行のスライド単体・SNS図解カード** | `BudouX` + `word-break: keep-all` + `text-align: left` |
| **日本語 Web サイト・LP・メディア・ブログ（`Next.js` / `Astro` / `React`）** | **`jp-editorial-engine`（`web/` 3段階組版 ＋ `calibrate_fonts.mjs` ＋ `audit_web.mjs` / `audit_spacing.mjs`）** |
| **縦組みヒーロー見出し・縦書きセクション（Web / PDF 部分縦組み）** | **`jp-editorial-engine`（`vertical` prop ＋ `.ed-vertical` / `.ed-tcy`）** |
| **A4/B5 横書き複数ページ白書・提案書・レポート（HTML → PDF）** | **`jp-editorial-engine`（`scripts/` パイプライン ＋ `audit_typesetting.py`）** |
| **100ページ超の縦書き小説・総ルビ・学術書籍組版** | [`minitype`](https://typeset.jp/)（TypeScript ヘッドレス書籍組版エンジン） |

---

## Repository Structure

```text
jp-editorial-engine/
├── SKILL.md                         # Agent instructions for Web & PDF workflows (v2.0)
├── package.json                     # Zero-dependency ESM package (/react, /rehype, /optical, /wao, /css)
├── requirements.txt                 # Python deps for PDF workflow (janome, pymupdf, budoux)
├── web/
│   ├── editorial.mjs (.d.ts)        # Intl.Segmenter + grammar/UAX#14/anti-widow + 3-tier HTML formatters
│   ├── optical-kerning.mjs (.d.ts)  # 4-axis white-area 3-char solver + Canvas contour integrator
│   ├── wao-calibrate.mjs (.d.ts)    # First-principles Wao-konshoku geometry & runtime auto-calibrator
│   ├── react.mjs (.d.ts)            # Next.js RSC & React <EditorialHeading>, <EditorialLead>, <EditorialText>
│   └── rehype-editorial.mjs (.d.ts) # Astro / @next/mdx / Unified Rehype AST plugin
├── scripts/
│   ├── calibrate_fonts.mjs          # Build-time zero-CLS (JP, Latin) font-pair calibrator CLI
│   ├── audit_spacing.mjs            # Optical spacing / Wao auditor & --proof 4-stage PNG generator
│   ├── audit_web.mjs                # Multi-viewport (375/768/1280px) Chrome CDP line-wrap auditor
│   ├── build_pdf.py                 # 1-command Markdown -> Hakogumi PDF + coordinate audit CLI
│   ├── word_segmenter.py            # Janome POS morphological <wbr> + UAX#14 \u2060 + Wao isolator
│   ├── audit_typesetting.py         # PyMuPDF 5-point coordinate bbox auditor CLI
│   └── fitting_helpers.py           # Optical PDF headings, Pandoc sanitizer & Chromium PDF runner
└── assets/
    ├── editorial-web.css            # Full-spectrum Web stylesheet (Wao vars, dark irradiation, tone, tcy)
    ├── editorial-hakogumi.css       # Reference A4 print stylesheet (1L rhythm, Wao & 2x2 grid)
    ├── hero-banner.png              # Key visual header
    ├── spacing-proof.png            # 4-stage optical letter-spacing & Wao proofing sheet
    ├── specimen-comparison.png      # 3-way line-wrap & Hakogumi comparison
    └── architecture-flow.png        # Closed-loop pipeline diagram
```

## License

[MIT License](LICENSE) &copy; [@ximanuki](https://github.com/ximanuki)
