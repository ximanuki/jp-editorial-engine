<p align="center">
  <img src="assets/hero-banner.png" alt="jp-editorial-engine — Japanese Long-Form Typesetting & Micro-Fitting Engine" width="100%">
</p>

<p align="center">
  <a href="SKILL.md"><img src="https://img.shields.io/badge/AGENT_SKILL-CLAUDE_%7C_CODEX_%7C_ANTIGRAVITY-1E1D1B?style=flat-square" alt="Agent Skill"></a>
  <a href="web/editorial.mjs"><img src="https://img.shields.io/badge/WEB-NEXT.JS_%7C_ASTRO_%7C_REACT_(0KB_DICT)-0F766E?style=flat-square" alt="Web Next.js Astro React"></a>
  <a href="scripts/word_segmenter.py"><img src="https://img.shields.io/badge/PDF-JANOME_%2B_PYMUPDF_AUDIT-16325C?style=flat-square" alt="Janome + PyMuPDF"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-57554F?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <b>語中分割ゼロの「形態素改行」と「箱組み（右端揃え）」を両立し、Web（Next.js / Astro / React）と長文 PDF の双方を自動組版・実座標監査する和文組版エンジン。</b><br>
  <sub>Precision Japanese editorial typesetting (<i>Kumihan</i>, <i>Hakogumi</i> justification, and multi-viewport DOM / PDF coordinate auditing) for Next.js, Astro, React, and HTML-to-PDF pipelines.</sub>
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

### One-Command Markdown &rarr; Hakogumi PDF

```bash
python3 scripts/build_pdf.py report.md -o report.pdf --audit
```

---

## Why `jp-editorial-engine`? — The Japanese HTML-to-PDF Trilemma

HTML / CSS（Pandoc + Headless Chromium）で複数ページの日本語白書・政策提言書・リサーチレポートを組む際、従来の手法では**「単語の分断」か「右端の崩壊」の二択**に陥ります。

<p align="center">
  <img src="assets/specimen-comparison.png" alt="Comparison of raw beta-gumi, BudouX phrase wrapping, and jp-editorial-engine" width="100%">
</p>

| 組版方式 | 改行単位 | 右端の揃い（箱組み） | 長文冊子での挙動 |
| :--- | :--- | :--- | :--- |
| **A. 素のベタ組み**<br>`word-break: normal` | 任意の1文字境界 | 揃う | **× 語中分割が多発**：`安全確／保`・`お／金`・`大／規模`・`不／足` など最小単語の内部が無差別に切断される。 |
| **B. 文節改行（スライド向け）**<br>`BudouX + keep-all` | 文節（10〜15文字） | 崩れる／間延び | **× 右端大穴・字間爆発**：長い文節が1塊になるため、左揃えでは4〜7文字の穴が空き、`justify` 時は字間が異常に開く。 |
| **C. `jp-editorial-engine`**<br>`Janome <wbr> + keep-all + fit` | **最小語（2〜4文字）**<br>＋複合語境界のみ許可 | **美しい箱組み** | **✓ 両立完遂**：`安全／確保`・`大規模／催事` の語境界のみで折り返しつつ最小語内部を保護し、微細トラッキングで短行落ちも解消。 |

---

## Closed-Loop Architecture

人間のエディトリアルデザイナーが InDesign 上で行う「版面設計 ➔ 禁則・語境界制御 ➔ ゲラ赤字入れ ➔ 1行単位の追い込み／突き出し」を、4段階の閉ループとして実装しています。

<p align="center">
  <img src="assets/architecture-flow.png" alt="4-Stage Closed-Loop Typesetting Architecture" width="100%">
</p>

---

## Web Usage (`Next.js` / `Astro` / `React` — 外部辞書 0 KB)

ブラウザおよび Node 18+ / Edge 標準搭載の `Intl.Segmenter("ja", { granularity: "word" })` に「接頭辞・助詞・送り仮名・単位の結合ルール」「UAX#14 `\u2060` 保護」「レスポンシブ文末短行落ちロック（`minTailChars: 4`）」を組み合わせているため、**数MBの形態素辞書をクライアントに配信することなく（外部依存 0 個）**、スマホ幅〜PC幅まで単語分断ゼロ・1〜3文字落ちゼロの日本語組版を実現します。

### 1. Next.js App Router (RSC: クライアント JS 増加 0 byte) / React

```tsx
import "jp-editorial-engine/css";
import { EditorialHeading, EditorialText } from "jp-editorial-engine/react";

export default function FeatureSection() {
  return (
    <section>
      <EditorialHeading as="h2">地域デジタル基盤の整備と安全確保に向けた提案</EditorialHeading>
      <EditorialText protect={["自社プロダクト名"]}>
        冬期の安全確保と住民サービスの持続可能性を両立させるため、再契約意向99.2％という評価基盤を活かした広域連携を推進します。
      </EditorialText>
    </section>
  );
}
```

### 2. Astro / Next.js MDX（Rehype プラグインで全記事へ一括適用）

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import rehypeEditorial from "jp-editorial-engine/rehype";

export default defineConfig({
  markdown: {
    rehypePlugins: [[rehypeEditorial, { protect: ["自社プロダクト名"] }]],
  },
});
// ※ 共通レイアウト側で `import "jp-editorial-engine/css";` を読み込んでください
```

### 3. CMS / 動的 HTML 文字列 & マルチ画面幅ブラウザ監査 CLI

```ts
import { formatEditorialHtml } from "jp-editorial-engine";

// <code> / <pre> / <svg> を壊さずに <wbr> と \u2060 を挿入
const safeHtml = formatEditorialHtml(cmsBodyHtml);
```

Playwright 等の追加インストール不要で、ローカルの Chrome / Chromium を使って **スマホ（`375px`）・タブレット（`768px`）・PC（`1280px`）の実描画行ボックスを一括監査**できます：

```bash
node scripts/audit_web.mjs http://localhost:3000 --viewports 375,768,1280
```

```text
=== Web Editorial Typesetting Audit: http://localhost:3000 ===
Viewport 375px: CLEAN (0 issues across 12 blocks)
Viewport 768px: CLEAN (0 issues across 12 blocks)
Viewport 1280px: CLEAN (0 issues across 12 blocks)
=== Total detected Web typesetting issues: 0 ===
```

---

## PDF Usage (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

### 1. 5-Point PDF Coordinate Auditor (`scripts/audit_typesetting.py`)

PyMuPDF（`fitz`）で出力 PDF の実グリフ座標（`x0, y0, x1, y1`）を走査し、OpenType `"halt"`（約物半角詰め）による行分割アーティファクトを自動結合した上で、5種類の組版欠陥を検出します。

```bash
# 全10ページ厳守 ＋ 6文字以下の短行落ち・語中分割・右端欠け・字間開きを検査
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --min-last 6

# CI / 自律エージェントループ向け JSON 出力（欠陥残存時は exit code 1、完遂時は 0）
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --json
```

| 監査コード | 検出対象 | 判定ロジック |
| :--- | :--- | :--- |
| **`MID_WORD`** | 最小単語内部の語中分割 | 行末と次行頭を結合し Janome 最小語境界と照合（例：`安全確 / 保`、`99.2％ / という` を検出） |
| **`WIDOW`** | 段落・表セル末尾の短行落ち | 最終行の実文字数（句読点・括弧除く）が閾値以下（例：`...寄せられて / おります。`） |
| **`RAG`** | 非最終行の右端欠け | 広幅カラム（`> 140pt`）の非最終行が右端基準線より `> 6.5pt` 手前で途切れている行 |
| **`STRETCH`** | ジャスティファイ字間開き過ぎ | 実描画幅が自然文字幅合計より `+1.35pt/字` 以上間延びしている行 |
| **`PAGE_COUNT`** | ページ溢れ・白紙ページ混入 | `--expected-pages` 指定値との不一致 |

```text
# Before micro-fitting (exit code 1)
Page 6 (3 items):
  [MID_WORD] y=258.3: '再訪意向99.2％' / 'という実証済みの基盤' -> 語中分割: 99.2％ / という
  [STRETCH/字間開き +1.54pt/字] L2/5 y=271.7: 来場者を中心市街地・駅周辺・温泉地へと...
  [WIDOW/4文字落ち] y=488.4: ...良かった」と実感できる賑わいを / '育みます。'

# After word_segmenter UAX#14 joiner + .fit-tight-4 (exit code 0)
Page 6: CLEAN (0 issues)
=== Total detected fitting candidates: 0 ===
```

### 2. Morphological Segmentation & Pandoc Helpers (`scripts/`)

```python
import subprocess
from scripts.word_segmenter import segment_html_for_typesetting
from scripts.fitting_helpers import (
    sanitize_pandoc_tables,
    apply_micro_fitting,
    apply_heading_budoux,
    render_html_to_pdf,
)

# 1. Always pass --wrap=none so Pandoc never injects 72-col newlines inside Japanese text
raw_html = subprocess.run(
    ["pandoc", "-f", "markdown", "-t", "html", "--wrap=none"],
    input=markdown_src, text=True, capture_output=True, check=True
).stdout

# 2. Strip Pandoc auto <colgroup> and inline style="text-align: left;"
html = sanitize_pandoc_tables(raw_html)

# 3. Apply per-paragraph / per-cell micro-tracking (Oikomi / Tsukidashi)
html = apply_micro_fitting(html, [
    ("経済波及を広げる好循環の創出が期待されます。", "fit-tight-4"),  # -0.022em (追い込み)
    ("広域観光動線への組込みを図ります。", "fit-loose-1"),            # +0.020em (突き出し)
])

# 4. Insert morphological <wbr> + UAX#14 \u2060 Word Joiners (skips <svg> and .nowrap)
html = segment_html_for_typesetting(html, extra_protected=["地域ブランド名"])

# 5. Phrase-wrap display headings (h1-h4) only & render PDF (macOS / Linux / Windows Chrome auto-detected)
html = apply_heading_budoux(html)
with open("output.html", "w", encoding="utf-8") as f:
    f.write(full_document_html(html))
render_html_to_pdf("output.html", "output.pdf")
```

シェルスクリプトやパイプラインから単体 CLI としても利用できます：

```bash
pandoc report.md -f markdown -t html --wrap=none \
  | python3 scripts/word_segmenter.py --protect 地域ブランド名 > body.html
```

---

## Core Design System Principles (`SKILL.md`)

1. **`1L` 基準の固定比率余白スケール（`justify-content: space-between` の禁止）**  
   複数ページ文書でセクション間に可変 `space-between` をかけると、密な塊とポカンと空いた穴が混在する「島浮き」が起きます。本文 `8.65pt / 15.6pt（1L）` を単一基準とし、見出し近接比（`上 : 下 ≒ 2.1 : 1`）・段落間・箇条書き間をすべて固定比率で統一します。
2. **構造による紙面密度（グレーバリュー）の均一化**  
   ページごとの情報量差は、文字サイズ縮小や余白の引き伸ばしではなく構造で吸収します。最密ページの表注は `.table-note`（`7.45pt / 12.0pt`）へ整理し、情報量が少ない4項目総括ページは `01〜04` の明朝インデックス付き **2列×2段（4象限）エディトリアル・グリッド（`.effect-grid-2x2`）** へ展開します。
3. **Unicode UAX #14 の抜け穴封じ（`\u2060` Word Joiner）**  
   `word-break: keep-all` 下でも、閉じ括弧 `）」』】` やパーセント記号 `％`（Postfix Numeric）の直後はブラウザが勝手に改行を許可します。`word_segmenter.py` はトークン内部へ `\u2060` を自動挿入し、`99.2％／という` や `」／は、` の分断を完全に防ぎます。
4. **Pandoc の3大組版トラップ解除**  
   `--wrap=none` による72桁改行防止、`li > p { margin: 0 !important; }` によるネストリスト二重マージン解除、`<colgroup>` 除去＋`table-layout: fixed` による列幅・箱組み制御を標準化しています。
5. **不可視域（`-0.028em` 〜 `+0.044em`）のマイクロトラッキング**  
   人間の視覚で字間変化と気づかれない DTP 標準レンジ内で、段落・セル単位の追い込み（`.fit-tight-1..5`）と突き出し（`.fit-loose-1..3`）を行います。

---

## Ecosystem & Scope

| 用途・媒体 | 推奨ツール / スキル |
| :--- | :--- |
| **1〜3行のスライド見出し・SNS図解カード** | `BudouX` + `word-break: keep-all` + `text-align: left`（文節ラグ組） |
| **日本語 Web サイト・LP・技術ブログ（`Next.js` / `Astro` / `React`）** | **`jp-editorial-engine`（`web/` モジュール ＋ `audit_web.mjs`）** |
| **A4/B5 横書き複数ページ白書・提案書・レポート（HTML → PDF）** | **`jp-editorial-engine`（`scripts/` パイプライン ＋ `audit_typesetting.py`）** |
| **縦書き・ルビ・学術組版・本格書籍組版** | [`minitype`](https://typeset.jp/)（TypeScript ヘッドレス組版エンジン） |

---

## Repository Structure

```text
jp-editorial-engine/
├── SKILL.md                       # Agent instructions for both Web & PDF workflows
├── package.json                   # Zero-dependency ESM package (/react, /rehype, /css)
├── requirements.txt               # Python deps for PDF workflow (janome, pymupdf, budoux)
├── web/
│   ├── editorial.mjs (.d.ts)      # Intl.Segmenter + grammar/UAX#14/anti-widow engine (0 KB dict)
│   ├── react.mjs (.d.ts)          # Next.js RSC & React <EditorialText> / <EditorialHeading>
│   └── rehype-editorial.mjs       # Astro / @next/mdx / Unified Rehype AST plugin
├── scripts/
│   ├── audit_web.mjs              # Multi-viewport (375/768/1280px) Chrome CDP DOM auditor
│   ├── build_pdf.py               # 1-command Markdown -> Hakogumi PDF + coordinate audit CLI
│   ├── word_segmenter.py          # Janome POS morphological <wbr> + UAX#14 \u2060 engine
│   ├── audit_typesetting.py       # PyMuPDF 5-point coordinate bbox auditor CLI
│   └── fitting_helpers.py         # Pandoc sanitizer, cross-OS Chromium runner & micro-tracking
└── assets/
    ├── editorial-web.css          # Responsive Web stylesheet (mobile left / desktop Hakogumi)
    ├── editorial-hakogumi.css     # Reference A4 print stylesheet (1L rhythm & 2x2 grid)
    ├── hero-banner.png            # Key visual specimen plate
    ├── specimen-comparison.png    # 3-way typesetting comparison plate
    └── architecture-flow.png      # 4-stage pipeline diagram
```

## License

[MIT License](LICENSE) &copy; [@ximanuki](https://github.com/ximanuki)
