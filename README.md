<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-banner-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/hero-banner-light.png">
    <img src="assets/hero-banner-light.png" alt="jp-editorial-engine v3.0 — Japanese & Latin Editorial Typesetting + 2D Optical Contour Engine" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://jp-editorial-engine.vercel.app/"><img src="https://img.shields.io/badge/LIVE_DEMO-INTERACTIVE_SPECIMEN-1B6B5A?style=flat-square&labelColor=1C1C1C" alt="Live Interactive Demo"></a>
  <a href="SKILL.md"><img src="https://img.shields.io/badge/AGENT_SKILL-CLAUDE_%7C_CODEX_%7C_ANTIGRAVITY-2E2E2E?style=flat-square&labelColor=1C1C1C" alt="Agent Skill"></a>
  <a href="web/editorial.mjs"><img src="https://img.shields.io/badge/WEB_v3.1-NEXT.JS_%7C_ASTRO_%7C_REACT_(0KB_DICT)-2E2E2E?style=flat-square&labelColor=1C1C1C" alt="Web Next.js Astro React"></a>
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
    <img src="assets/specimen-comparison-light.png" alt="FIG. 01 — Horizontal, Box Prose & Vertical-RL Auto-TCY Specimen Comparison" width="100%">
  </picture>
</p>

| 組版方式 | 改行・文字送り単位 | 箱組み（右端／天地揃え） | 実戦での挙動 |
| :--- | :--- | :--- | :--- |
| **A. 素のベタ組み**<br>`word-break: normal` | 任意の1文字境界 | 端だけは揃う | **× 語中分割・横倒し多発**：`持続／可能性`・`組版／品質`・`お／金` が無差別に切断され、縦組みでは `12`・`4`・`AI` が横倒しになる。 |
| **B. 文節改行単体**<br>`BudouX + keep-all` | 文節（10〜15文字） | 崩れる／間延び | **× 端の大穴・字間爆発**：長い文節が1塊になるため、左揃えでは3〜7文字の大穴が空き、`justify` 時は字間が異常に間延びする。 |
| **C. `jp-editorial-engine v3.1`**<br>`最小語 <wbr> + 2D HTLS + 微細追い込み` | **最小語（2〜4文字）**<br>＋複合語保護＋和欧分離 | **スマホ・PC・縦組みすべて端正な箱組み** | **✓ 完全両立**：語境界のみで折り返しつつ `持続可能性`・`Next.js 15` を保護し、見出しの光学カーニングと縦組み天地揃えまで一貫解決。 |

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
# 1. Measure & generate zero-CLS CSS for ANY (Japanese, Latin) font pair (matches runtime companion-Latin opsz)
node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro" --size 40

# 2. Run 9-invariant 2D optical spacing audit & output a 4-stage designer proofing sheet PNG
node scripts/audit_spacing.mjs --text "思考を止めない、新しいワークスペース。" --proof spacing-proof.png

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

      {/* Tier 1: 2D HTLS 光学カーニング + 欧文 GPOS/合字無分割保護（strength: 0..1 / book / editorial / display）。文字は 1 回だけ入り、読み上げもコピーも元の文のまま（a11yLayer="sr-only" で .ed-sr-only を足す以前の形） */}
      <EditorialHeading as="h1" fontSizePx={40} tone="neutral" strength="display">
        生成AI時代のEditorial Designと品質基準
      </EditorialHeading>

      {/* Tier 2: 小書き・疎な仮名ペア選択補正 + 和欧分離 */}
      <EditorialLead>
        見出しの光学カーニングと本文の箱組みを、最小限のマークアップで自動化します。
      </EditorialLead>

      {/* Tier 3: スマホ〜PC箱組み + 複合語 / Next.js 15 保護 + 欧文小文字 0em ロック */}
      <EditorialText protect={["自社プロダクト名", "デザインシステム"]}>
        プロダクトの信頼性は、機能の多さだけでなく画面上のテキストがストレスなく読めるかどうかで左右されます。Next.js 15やAstroなどの現代的なWeb環境でも、複合語を守りながらスマホ幅からPC幅まで端正な箱組みを維持します。
      </EditorialText>

      {/* 縦組み見出し・本文: 1〜2桁数字・AI・UI・！？・%の自動縦中横 (.ed-tcy) + 天地箱組み */}
      <EditorialHeading as="h2" vertical>
        二〇二六年12月・編集とUIをめぐる対話
      </EditorialHeading>
    </section>
  );
}
```

見出しの読み上げ：見出しは字ごとの `<span>` に分かれるため、文字だけの見出しでは包みの `<span class="ed-optical">` に `role="text"` を付け、Safari（VoiceOver）で 1 つの見出しとして続けて読まれるようにしています。Chromium はこの指定を無視するので、読む単位は分かれたままです。リンクや `<code>`・`<strong>`・`<em>` を含む見出しには付けません（リンクとして選べなくなるため）。

見出しと本文の行数：字間は、画面に出たあとに実際の書体を測って整えます。その結果、読み込み中に行数が変わり、下の内容が動くことがあります。見出しは、幅によって 1 行変わります。本文は 1 行減ることがあり、増えることはありません。割合は文と書体によりますが、1 行 18〜24 字の狭い段では多くて 8 段落に 1 つほど、28〜36 字では 30 段落に 1 つほどです。3.0 も同じ動き方でした。
動きを避けたいときは `<EditorialClientHydrator allowReflow={false} />` とします。行数が変わる見出しはサーバーが出したままの字間で残り、本文は行数を変えずに整えます。Astro などで直接呼ぶときは、`hydrateOpticalElements(document, { allowReflow: false })` と `observeProseHakogumi(document, { allowReflow: false })`（または `fitProseParagraphs`）の両方に付けます。本文だけ別にしたいときは `hakogumiOptions={{ allowReflow: true }}` のように書くと、本文ではそちらが優先されます。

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
# SSG / スタンドアロン HTML へ 1 回の Chrome 起動でバッチ事前焼き込み（レスポンシブ箱組み IIFE を既定で自動埋込。完全 JS ゼロ運用は `--no-embed-hakogumi`）
node scripts/prekern_html.mjs dist/**/*.html
node scripts/prekern_html.mjs dist/**/*.html --no-embed-hakogumi

# Next.js / React SSR 向け Hydration 安全な JSON カーニングマップ出力（<EditorialHeading kerningMap={map} />）
node scripts/prekern_html.mjs dist/**/*.html --emit-map kerning-map.json --no-write

# 媒体プリセットや任意の広い字間（アキ組み）を指定して焼き込み
node scripts/prekern_html.mjs dist/**/*.html --preset luxury --tracking 0.14em
```

### 3. 詰めるだけじゃない — ゆとりのあるアキ組み ＆ 9 媒体プリセット（AI エージェント対応）

良い文字組みは「詰めること」だけではありません。素のベタ組みに CSS `letter-spacing: 0.14em` を一律加算すると、もともと広い「`く　こ`」「`を、　東`」の穴がさらに目立ってバラバラになります。本エンジンは **① ペア間のムラ均等化（`strength: 0..1`）** と **② 全体の空気（`tracking` / `--ed-tracking`）** を直交分離しているため、**ムラを消したうえで横組み・縦組みとも `+0.14em` / `+0.20em` の優雅なアキ組み** が `<canvas>` 再計算ゼロ・上限クランプなしで効きます（欧文小文字は `0em` で GPOS `kern`/合字を保護し、ALL CAPS のみ連動拡大、末尾文字の余分なアキも自動除去）。

| `preset` (`data-ed-preset`) | 想定媒体 | 見出し `strength` | 見出し `tracking` | 見出し行高 | 本文 `tracking` | 本文行高 | 目安行長（全角字数） | 本文揃え |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| `ui` | SaaS・管理画面・アプリ UI | `0.85` | `0em` | `1.28` | `0.005em` | `1.65` | `28–40字（ic）` | 左揃え |
| `lp` | プロダクト LP・採用・キャンペーン | `1.0` | `-0.01em` | `1.16` | `0.015em` | `1.78` | `30–40字（ic）` | 両端揃え |
| `editorial` | Web 記事・ブログ・オウンドメディア | `0.8` | `0.01em` | `1.30` | `0.018em` | `1.85` | `32–40字（ic）` | 両端揃え |
| `book` | 書籍・小説・エッセイ・縦組み | `0.55` | `0.035em` | `1.42` | `0.028em` | `1.95` | `32–40字（ic）` | 両端揃え（ぶら下げは Safari のみ） |
| `magazine` | 雑誌・インタビュー・ライフスタイル | `0.9` | `0.045em` | `1.24` | `0.02em` | `1.82` | `22–34字（ic）` | 両端揃え（ぶら下げは Safari のみ） |
| `luxury` | 美術館・旅館・建築・ハイブランド | `0.9` | `0.14em` | `1.45` | `0.045em` | `2.05` | `24–36字（ic）` | 両端揃え（ぶら下げは Safari のみ） |
| `poster` | 展示会・映画タイトル・詩的 KV | `1.0` | `0.18em` | `1.18` | `0.03em` | `1.75` | `20–32字（ic）` | 左揃え |
| `docs` | 技術文書・仕様書・A4 白書 PDF | `0.7` | `0.005em` | `1.34` | `0.012em` | `1.76` | `36–40字（ic）` | 両端揃え |
| `slide` | プレゼン資料・X 図解・OG カード | `1.0` | `0.02em` | `1.22` | `0.015em` | `1.60` | `18–30字（ic）` | 左揃え |

```tsx
// 媒体プリセット 1 指定（個別に strength / tracking で上書き可。tone の重複指定は加算になるため不要）
<main data-ed-preset="luxury">
  <EditorialHeading as="h1" preset="luxury">静けさの輪郭を、空間に刻む。</EditorialHeading>
  <EditorialHeading as="h2" preset="luxury" tracking={0.2}>余白を設計する</EditorialHeading>
  <EditorialText className="ed-measure">…</EditorialText>
</main>
```

```js
// AI エージェント向け: 自然言語ブリーフから最適プリセットと CSS 変数を取得
import { recommendMediumPreset, formatPresetCss } from "jp-editorial-engine/presets";
const { preset } = recommendMediumPreset("京都の老舗旅館のティザーLP"); // -> luxury
console.log(formatPresetCss(preset.id));
```

#### 名前付きフォント組み合わせ（`jp-editorial-engine/pairings`）

和欧の大きさは `autoCalibrateWao()` がどの組み合わせでも実測で解きますが、見本で目で詰めて決めた組み合わせは、その値のまま呼び出せるよう名前付きで登録しています。使うかどうかは任意で、エンジンや媒体プリセットの既定値は変わりません。フォント本体は同梱せず、それぞれの配布元（Google Fonts / npm）から読み込みます（どちらも SIL OFL 1.1）。

| `pairing` | 和文 | 欧文 | `size-adjust` | 太さ（`font-weight` → 和文） | 光学サイズ | 可変軸 | 向く媒体 |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- | :--- |
| `line-seed-allo` | LINE Seed JP | Allo 1.2.5（Inter 4.1 ベース） | `98%` | `150→100` / `400` / `700` / `900→800` | `none` | `ROND 50` | `ui`・`lp`・`slide` |

- `98%` は LINE Seed JP 純正欧文との x ハイト合わせ（`92.7%`）と大文字合わせ（`102.7%`）の中間です。`computeWaoHarmonyFromMetrics()` に同じ実測値を入れても約 `97.9%` になります。
- 大きさは欧文の `@font-face { size-adjust }` で 1 回だけ掛けるため、出力 CSS は `--ed-latin-scale: 1` / `--ed-latin-shift: 0em` に固定します。同じ範囲で `autoCalibrateWao()` は併用しないでください。
- 欧文の `unicode-range` はラテン文字（`U+0020-007E, U+00A0-00FF, U+0100-017F`）だけなので、ダッシュ `——`・三点リーダー `…`・引用符は和文の全角字形のままです。

```js
import { formatFontPairingCss } from "jp-editorial-engine/pairings";
// npm i allo-font → fonts/webfonts/AlloVariable.woff2 を配信して src に指定
const css = formatFontPairingCss("line-seed-allo", { selector: ":root", latinSrc: "/fonts/AlloVariable.woff2" });
// 太さは --ed-font-weight-thin / -regular / -bold / -extrabold を使う（LINE Seed JP 側は 100/400/700/800 に自動で寄る）
```

### 4. 媒体ごとの改行の4段 ＆ 縦組みの数字

日本語組版のルール（JLREQ）は、書籍では厳密に、Web や UI では部分的に適用されます。本エンジンは **改行の厳しさを媒体プリセットに結びつけた4段** で持ち、マークアップは4段とも同じです（段は CSS が `data-ed-preset` から選ぶので、プリセットを替えても再レンダリング不要）。

| 改行の段 (`data-ed-break`) | プリセット | 本文の折り方 | 字間の開きの目安 |
| :--- | :--- | :--- | :--- |
| `char` 字単位（書籍の基準） | `book` `magazine` | 両端揃え。禁則と分離禁止の組のほかは字単位で折る（ベタ組み）。段落の最後が `す。` のように1字だけの行になるときは、`fitProseParagraphs` が前の行から字を送る（四分の中に収まるときだけ） | 四分（`0.25em`） |
| `auto` 段落ごと（資料） | `docs` | 両端揃え。ふだんは `word` と同じように語を守る（スクリプトが動かないときも `word` と同じ見た目）。`word` で組んだ結果、最後の行を除くいちばん開いた行の字間が `0.18em` を超える段落だけ、`fitProseParagraphs` がその段落を `char` に組み直す（`0.02em` 以上締まり、段落が長くならないときだけ）。コード・URL・英字のみなど日本語の文字数が少ない行（4 字未満）は `0.18em` 超過判定から外れる | `0.18em` 超の段落だけ `char` |
| `word` 語単位（Web本文・既定） | `editorial` `lp` `luxury`、プリセットなし | 両端揃え。語は割らない。文節の切れ目に加えて **助詞の前** と **数字の組の間**（`10:30〜／18:00`、`2026年／12月`）でだけ折る。`0.3em` を超える行が残る段落だけ、複合語の意味の切れ目（`お問い／合わせ`）でも折る | 約 `0.3em` |
| `phrase` 文節単位（UI・図解） | `ui` `slide` `poster` | 左揃え。文節の切れ目でだけ折る | —（字間は開けない） |

- **どの段でも割らないもの**: 禁則（行頭・行末禁則、分離禁止）と、数字とその区切り・通貨記号・単位・助数詞の組（`¥12,800`、`25℃`、`10:30`、`30万円`、`二〇二六`）。ブラウザーが字単位で割ってしまう組だけ `<span class="ed-nowrap" data-ed-keep>` で囲みます。`。` `、` の直後にこの囲みが来る所には、空の `<span data-ed-gap></span>` を置きます（Safari がぶら下げのときに直前の語を2行に二重に描くのを防ぐため。幅も文字も持ちません）。
- **空白ではいつでも折れる**: メールアドレスやファイル名が入った文節でも、打たれた空白の前後では折れます。離さないのは、ハイフンでつながった英数字（`info@example-clinic.jp` なら `example-clinic`）と、`」` や `％` の前後だけです（`iPhone 15台` のような「製品名の最後の1語と数」の空白は、前から改行しない空白 U+00A0 になります）。囲む長さは 1 か所ごとに 24 字までです。それより長い番号は（助数詞が付いていても）囲まないので、狭い段からはみ出しません。
- **長い URL の中で折れる所**: 空白なしで 16 字以上つながった欧文（URL、メールアドレス、場所、ファイル名、アカウント名。長さは `https://` から最後まで通して数えます）は、`/` `:` `@` のまわりに加えて `.` `_` `=` `&` `?` の**後ろ**でも折れます（`example.／com`、`report.／pdf`）。記号の両側に英数字が 2 字以上ある所だけで、数字どうしの `.`、ハイフンでつながった語の中、`Next.js` や `example.com` のような短いもの、見出し、`<code>` `<kbd>` `<samp>` `<pre>` の中では折れません。折り目は `<wbr data-ed-link>` で、本文とリードに入り、`phrase` の段では無効です。`fitProseParagraphs` は折り目を使わない組み方も試し、使うほうがはっきり良い段落でだけ使います（スクリプトが動く前は、ブラウザーが入る所まで入れて折ります）。`linkBreaks: false`（`formatEditorialHtml`・`<EditorialText>`・`<EditorialLead>`・`rehypeEditorial`）で外せます。
- **URL だけの行のために和文を開かない**: `fitProseParagraphs` は、行を見た目で目立つ順に比べます。和文の字の間が何か所も開く行がいちばん重く、1〜2 か所だけ大きく開く行はそれより軽く、欧文だけで右端に届かない行はさらに軽く数えます。URL の行が少し短くなっても、和文の行が大きく締まる組み方を選びます。
- **折り目**: 語単位の段で足される折り目は `<wbr data-ed-soft>` です。両端揃えの本文でだけ有効になり（左揃えや UI では `display: none` で無効）、CSS だけで働くので JavaScript もレイアウトシフトもありません。文節がそのまま収まる行では折り目を取り消したい場合は `fitProseParagraphs(root, { preferPhraseBreaks: true })` を使えます（属性の切り替えだけで段落の高さは変わりませんが、語が行をまたいで動くため、表示後に実行するとブラウザーはレイアウトシフトとして数えます。既定では無効です）。
- **段を個別に指定**: 祖先か段落に `data-ed-break="char | auto | word | phrase"`（React は `<EditorialText breakLevel="char">`、rehype は `rehypeEditorial({ breakLevel: "char" })`）。書いた人が付けた `data-ed-break`（例: `docs` の中の `data-ed-break="word"`）は `auto` でも上書きされません。語を守りたい段落は `.ed-prose-left`（左揃え）にすると、書籍の段の中でも語単位になります。`char` の段では、flex の中の見出しのように幅が中身で決まる所も1字の幅まで縮むので、そこには `.ed-prose-left` か `flex-shrink: 0` を使ってください。
- **表のセル**: `td` と `th`（中の段落と箇条書きも）は、どの段でも左揃えで、語を守ります。幅の狭い列で字間が開いたり、見出しの列が1字の幅までつぶれたりしません。Markdown の列の右寄せ・中央寄せ（`align`）と、長い URL の折れ目はそのまま働きます。セルか段落そのものに付けた `.ed-prose-justify`（両端揃えに戻す）と `data-ed-break`（折り方だけを選ぶ。揃えは左のまま）が優先されます。
- **語の中の切れ目（最後の手段）**: 語単位の段は語を割りませんが、語をすべて守った最良の組みでも `0.3em` を超える行が残る段落に限って、`fitProseParagraphs` が **複合語の意味の切れ目**（`お問い／合わせ`、`置き／換えます`、`引っ／越し`）でも折れるようにします。折り目は `<wbr data-ed-inner>` で、両側に2字以上残る位置にだけ入り、送り仮名の途中（`合／わせ`）・カタカナ語・欧文・`組み方` のような接尾の漢字の前には入りません。CSS だけでは折れず（常に `display: none`）、段落全体の行数を変えない組み合わせを段落最適化（Stage 2）が選び、最大の開きが狭まるときだけ `data-ed-inner="on"` にします。語を守ったまま `0.3em` 以内に収まる段落は語を割りません。`fitProseParagraphs(root, { innerFolds: false })` で無効、`innerBreaks: false`（`formatEditorialHtml`・`<EditorialText>`・`rehypeEditorial`）でマークアップからも外せます。
- **目安であって上限ではないこと**: `fitProseParagraphs` は、まず `±0.016em`（`editorial`・`magazine`・`book` は、詰める側だけベタ組みに届く値まで）の字間で行数が 1 行減ってよく締まるかを試し（`allowReflow: false` なら試しません）、決まった行数のまま選べる折り方のうち、いちばん開いた行がほぼ最小になるものを選びます（`0.3em` 以内にできる段落は `0.3em` 以内に、できない段落はいちばん閉じる折り方に）。もとの組みより広げることはありません。それでも、次の語が長くて入らない行は目安を超えます。1行18〜24字では、`PostgreSQL` のような欧文や長い数字の手前で `0.5em` を超えることがあり、18字では `1em` を超えた例もありました。書籍の段でも、割れない数字や欧文の手前だけは四分を超えることがあります（18字で最大 `0.54em`）。
- **限界**: 語の中の切れ目は Stage 2 が動く要素でだけ働きます（スクリプトなしの表示と、`data-ed-static-dom` のない React 管理下の要素では語を割らないままなので、1行20字前後で長い欧文や括弧つきの句が続くと `0.3em` を超える行が残ります）。切れ目のない語（カタカナ語など）しか動かせない行も残ります。字間を詰めて組みたい本文は `char` の段を使ってください。PDF パイプライン（`build_pdf.py`）は従来どおり文節単位です。

**縦組みの数字**（`vertical-rl`）は次の形にそろえます。元の文字は変えないので、コピーや読み上げでは `2026` `10:30` のまま読まれます。

| 数字 | 組み方 |
| :--- | :--- |
| 1〜2桁（`12月`、`4日`） | 縦中横（従来どおり） |
| 記号でつながる数字（`10:30`、`¥12,800`、`3.5`、`2026/12/23`） | どのプリセットでも1組でまとめて横倒しにし、途中で列をまたがない。`10:30〜18:00` は「〜」の後ろで折れる2組 |
| 3桁以上（`2026年`、`120部`） | `book` `magazine` `docs` は全角で一字ずつ立てる。ほかのプリセットは横倒し（`data-ed-vfig="upright | sideways"` で上書き可） |

全角で立てる数字は CSS の `text-orientation: upright` と `font-variant-east-asian: full-width`（フォントの全角数字 `fwid`）で描くため、`fwid` を持たないフォントでは半角字形のまま立ちます。

欧文フォントを先頭に置いた指定（`"Newsreader", "Shippori Mincho", serif` など）では、Chromium と Safari が漢字を列の中心から右へずらして描くため、立てた数字が左へ寄って見えます。`fitProseParagraphs` と `hydrateOpticalElements` は、このずれを書体の寸法から測って `--ed-vfig-shift` に入れ、数字を漢字の中心にそろえます（単独で呼ぶときは `alignVerticalFigures(root)`）。横倒しの数字（`10:30`、`¥12,800`）は `--ed-vside-shift` で漢字の中心に寄せ、同じ列の欧文の語（`Google` など）も同じ量だけ動かすので、数字と欧文のベースラインはそろったままです。列幅も折り返しも変わりません。スクリプトなしの表示では補正されません。Safari で和文フォントを先頭に置いた指定では、横倒しの数字は動かしません（フォントごとの位置を寸法から読み取れないため。`Noto Sans JP` などでは中心から約 `0.07em` 左に残ります）。

---

<a id="performance--usage-guide"></a>
## Performance & Usage Guide — ランタイム計測 (`<canvas>`) とビルド時焼き込み (`prekern`) の使い分け

### 長文ページでも重くならない理由

1. **本文（`.ed-prose` / `<EditorialText>`）では `<canvas>` 計測を一切行いません（`0回`）**。  
   本文の改行制御はブラウザ標準の `Intl.Segmenter` による軽量なテキスト分割（外部辞書 `0 KB`）のみで完結します。`fitProseParagraphs` は、段落ごとに行の位置を読み、折れる所と字間を決めて、結果を測り直します。`canvas` は使いませんが、レイアウトの計算は何度か走ります。Apple M4 Pro での実測は、100 段落（幅 340px、`editorial` と `book` が半分ずつ）をまとめて組んで Chromium が約 0.5〜0.7 秒、WebKit が約 1.2〜1.6 秒です。とても長いページでは、`<EditorialClientHydrator fitProse={false} />` で止められます。  
   `docs`（`auto`）も初回の実行時間は狭い幅・長文で `editorial`（`word`）と同程度（`0.18em` を超えた段落だけ `char` を試す分が加わり、同じ幅・内容の 2 回目以降は段落キャッシュにより数 ms）で、非常に長い資料で止めたい場合は `<EditorialClientHydrator fitProse={false} />`（静的焼き込みは `prekern_html.mjs --no-embed-hakogumi`）で本文の追い込み自体を止めるか、祖先・段落の `data-ed-break="word"` / `"char"`（React は `<EditorialText breakLevel="word">`）で段落ごとの切り替えを外せます。
2. **`<canvas>` 2D スキャンライン計測が走るのは見出し（`.ed-optical`：`h1`〜`h3`）のみ**です。  
   `(フォント, OpenType 特徴量, バリアブル軸, 文字)` 単位でピクセル輪郭をメモリキャッシュ（`_GLYPH_CACHE`）し、インク外接矩形のみを読み出すため、実測（Chrome / `LINE Seed JP`・`Shippori Mincho`）では **初回キャッシュ構築込みで約 7〜17 ms / 見出し、キャッシュ後は約 0.2 ms / 見出し**（見出し 5〜15 個でも合計数 ms、`document.fonts.ready` 後に 1 回のみ、スクロール中の再計算ゼロ）で完了します。
3. **安全弁（Safety Valves）**：  
   - `<EditorialHeading maxOpticalLength={180}>`：誤って長文段落を見出しコンポーネントに渡した場合でも、180 文字超で自動的に軽量な Tier 2 リード処理へフォールバックします。
   - `<EditorialClientHydrator fitProse={false} />`：1 万字超の単一長文ドキュメントなどで `ResizeObserver` による段落測定すら省きたい場合に無効化できます。

### 3つの導入パターン早見表（迷ったらこれ）

| パターン | おすすめの用途・ページ規模 | クライアント負荷 / JS 量 | 使う API・コマンド |
| :--- | :--- | :--- | :--- |
| **① ランタイム自動補正**<br>（まず試す標準構成） | LP・コーポレートサイト・ブログ記事・CMS 連携などの動的ページ（1 ページの見出し `〜25 個` 目安） | `document.fonts.ready` 後に **初回 `約 7〜17 ms` / 見出し**<br>キャッシュ後は **`約 0.2 ms` / 見出し**（本文 `<canvas>` 計測ゼロ） | `<EditorialHeading>` + `<EditorialText>` + `<EditorialClientHydrator />`<br>※ 事前に `calibrate_fonts.mjs` の CSS を貼ると和欧 CLS もゼロ |
| **② ビルド時事前焼き込み (`prekern`)**<br>（長文・SSG・スタンドアロン HTML） | 見出しが **`30 個以上`** 並ぶ長文ドキュメント／書籍ページ、Astro・Next.js 静的書き出し（SSG）、スタンドアロン HTML、PDF 生成 | **見出し `<canvas>` 実行 `0 ms`**<br>（既定で軽量箱組み IIFE を埋込。完全 `0 KB` JS は `--no-embed-hakogumi`） | ビルド後に `node scripts/prekern_html.mjs dist/**/*.html`（完全 JS ゼロ時は `--no-embed-hakogumi`）＋ `node scripts/calibrate_fonts.mjs` |
| **③ 本文箱組み＋和欧較正のみ**<br>（フィード・大量テキスト一覧） | SNS タイムライン、検索結果、数百件のカード一覧など、見出しの 1 文字光学カーニングが不要で「語中分割ゼロの改行＋和欧サイズ調和」だけ効かせたい場面 | **ブラウザ計測 `0 ms`**<br>（純粋な `<wbr>` 分割 ＋ CSS のみ） | `<EditorialText>` / `rehypeEditorial` ＋ `calibrate_fonts.mjs`（Hydrator 不要） |

---

## What's New in `v3.0` — 2D Polygon Optical Spacing, Native Latin Metrics & Vertical Hakogumi

固定の文字名リストを一切廃止し、**「実ピクセル輪郭（HT Letterspacer 45°膜張りポリゴン）」「欧文 GPOS `kern`・合字・語間の無分割保護」「スマホ幅〜PC幅および縦組み（`vertical-rl`）の天地箱組み」** を一気通貫で解決します。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/spacing-proof-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/spacing-proof-light.png">
    <img src="assets/spacing-proof-light.png" alt="FIG. 02 — 2D Pairwise Optical Contour & Companion-Latin WAO Proofing Plate" width="100%">
  </picture>
</p>

1. **ペア単位の 2D 光学ギャップ解法（`web/optical-kerning.mjs`）**  
   DOM 接続 `<canvas>` に実書体・ウェイト・`palt`・オプティカルサイズで描画した字形から走査線ごとの白を読み取り、隣り合う 2 字の向かい合う輪郭を直接解きます。各字の凹みは深さ `0.15em` まで保持して `45°` で閉じ（HT Letterspacer の `setDepth` / `diagonize`）、**平均の白**と**最接近距離**の合成をその書体自身の漢字（`国東永書`）のリズムへ合わせます。字種別の目標値や文字・ペアの対応表は一切持ちません。

   <details>
   <summary>約物・括弧・すれ違い輪郭の幾何ルール詳細（定数と条件）</summary>

   - **詰めと開きの境界**: 詰めは余分な白を取り除くだけで、その書体の漢字間のインク間隔（走査線上の最接近と字面の水平距離の両方）で止めます。開けるのは、書体の送り幅のままでは衝突する組だけです。
   - **半角未満の字形**: 読点・句点・中黒・括弧・一本棒の仮名のようにインク幅が半角に満たない字は、設計された半角ボディの一部を残します。
   - **片寄り字形（約物・括弧）の「間」**: 左右のサイドベアリング差が `0.25〜0.45em` 以上ある字は、文字一覧ではなく寸法から判定し、開いている側に「詰めの下限 ＋ `0.08em` ＋ 字形に応じた分」を残します。
     - 背の低い記号: シルエット面積の平方根 × `0.8`（句点は読点より大きいため、句点の後ろの方が広く残ります）
     - 背の高い括弧: インク幅 × `0.35`（括弧の外側が内側より広く残ります）
   - **連続約物・括弧の扱い**: 同じ側に寄った字が続く所（`。」`、`（「`）はベタで組み、開いた側どうしが向き合う所（`」「`）で残す下限は 2 つ分の和ではなく大きい方の 1 つ分です（1 か所の詰め上限 `0.8em` は共通のため、実際の間は下限より広く残ることがあります）。
   - **異高さすれ違いの補修**: インクの外接矩形どうしの距離が漢字間の半分ほどを下回り、かつ輪郭が別の高さですれ違う組（濁点と横棒など）は、漢字間と同じ距離まで開けます。
   - **端の局所突起緩和（`pinch`）**: 上端または下端のごく狭い高さ帯（`13%` 未満）だけが最接近し、残りの胴体側に広い白が残る同字種ペア（例: 明朝体の `だけ`・`ばけ`・`ぎ落`）は、文字名を使わず 2D 走査線の占有率から判定してアプローチ／2D 床を最大 `0.06em` まで緩和します（`minInkClearanceEm = 0.084em` の絶対衝突下限と長い壁ペアは維持）。

   </details>
2. **欧文 GPOS `kern`・合字（`ffi`/`fl`）・語間の無分割保護**  
   英単語や連続欧文フレーズを1文字 `<span>` に分割せず単一ランとして保持することで、HarfBuzz の GPOS カーニング（`WA`, `AV`, `LT`, `Ty`, `Of`）と合字を 100% 維持。純欧文見出し（`.ed-latin-pure`）の等倍維持、単独 ALL CAPS 見出し（`.ed-caps-phrase`）での字間 `+0.045em` × 語間 `word-spacing: +0.09em` 連動、および和欧境界の左右対称クッション（`--ed-wao-right`）を備えます。 和欧の大きさ（`size-adjust`）は組み合わせごとに 1 つで、既定では Regular（400）で測った値を全ウェイトに使います。LINE Seed JP のように和文フォントの欧文が太いほど大きくなる書体でも、太い見出しだけ欧文が大きくなりません（ベースラインと語間は実際のウェイトで測ります。従来どおりウェイトごとに測るには `weightMode: "per-weight"`）。
3. **縦組み（`vertical-rl`）統一 2D 垂直輪郭ソルバー・自動縦中横・天地箱組み**  
   横組みと同一の純粋 2D モデル（`web/core/optical-model.mjs`）へ `colTop`/`colBot` を 90° 転置して入力（文字リスト・字種別係数なし）。扁平字（`一`・`二`）の上下アキを自然に均等化し、縦回転する長音 `ー` を正確に識別。`1〜2桁数字`・`%`・`2文字略語（AI / UI）`・`！？` は正立縦中横（`.ed-tcy`）へ（`tcy: false` で無効化可）、`Official Typography` や `Next.js 15` は横倒し一体保護へ自動振り分けし、縦組み本文では天（上端）・地（下端）が揃う箱組みを実現します。
4. **2段階ピッチ均等化箱組み（Stage 1 分散スコア追い込み ＋ Stage 2 ゼロ `<br>` Knuth-Plass 段落均等化 / `fitProseParagraphs`）**  
   - **Stage 1（DOM 非変更・全環境安全）**：`持続可能性` や `Next.js 15` の語中分断を防ぎつつ、先行行の字間ばらつき（`spread`・`stdDev`）を最小化する `--ed-fit-offset`（既定は `±0.016em`。`editorial`・`magazine`・`book` は、詰める側だけベタ組みに届く値 `-0.018em`・`-0.02em`・`-0.028em` まで。暗い背景や `data-ed-tone` で字間を足した段落は、合計が `0.02em` を超えれば `±0.016em` のまま。`fitOffsetMaxEm` で変更可）を自動選定します。字間が締まるなら 1 行減る値も選び、行が増える値は選びません（`allowReflow: false` で行数を固定）。DOM ノードを一切書き換えないため、動的 React 画面でも安全に動作します。
   - **Stage 2（ネイティブ `text-align: justify` × ゼロ `<br>` Knuth-Plass 段落均等化）**：Stage 1 で決まった総行数を維持したまま、可逆な非改行グルー（`unwrapParagraphBalance` で完全復元）により行間の余白ムラを再配分し、コピー＆ペースト時の `innerText` を 100% 無傷（`\n`・`<br>` なし）に保ちます。`balanceParagraph: "auto" | "force" | false`（既定 `"auto"`）で制御でき、React Fiber 管理要素では自動で Stage 1 のみへフォールバック（静的コンテナは `data-ed-static-dom` または `balanceParagraph: "force"` で明示有効化）します。語単位の段で `0.3em`（`--ed-stretch-max`）を超える行が残った段落は、**いちばん開いた行を狭めることを最優先**にして折る場所を選び直します。行数と段落の高さは変えず、最後の行は句読点を除いて4字以上（もとがそれより短ければもとの字数以上）を保ち、測り直して本当に狭まったときだけ採用します。
   - **Stage 4（Safari / WebKit の行ごとの追い込み）**：WebKit は `text-align: justify` で欧文の語間しか広げず、`word-break: keep-all` の和文は語の切れ目で折り返した行が短いまま残ります（見本ページで 26 字詰め最大 50px、スマホ幅 130px）。このときWebKitは余りを欧文の語間だけに流し込む（`LINE　　Seed　　JP`）ため、和字の間を広げないブラウザだと一度だけ判定したら、段落を行頭揃えにして各行の和字のあいだに `letter-spacing` を行単位で配ります（和字が少なく上限に届く行だけ、残りを語間へ）。改行位置は一切動かしません（動くなら元に戻す）。欧文・大文字・縦中横・コード・ルビの字間は触りません。Chromium・Firefox は自前で揃えるので何もしません。`lineFill: true | "force" | false`、上限 `lineFillMaxEm`（既定 1em）。行頭・行末に来た和欧間のアキ（1/8em）も外します（外すと次の語が繰り上がる行だけは残します）。
   - **長大インライン `<code>` の事前川緩和 ＆ A4 印刷対応**：長い `<code>` 識別子が直前行に極端な空白の川を作る場合、非 React DOM では `_` / `/` / `-` / `.` の直後に可逆な `<wbr>` を補い、区切り文字なしや React 管理要素では可逆な CSS 折り返しへフォールバックします。A4 印刷 PDF（`scripts/prekern_html.mjs --match-last-line-print` / `build_pdf.py`）でも自動統合され、`--no-balance-print` で無効化できます。
5. **9項目光学スペーシング監査 ＆ 4段客観視校正シート（`scripts/audit_spacing.mjs`）**  
   `COUNTER_FUSION`・`TRIAD_ASYMMETRY`・`GAP_HOLE`・`WAO_MISMATCH`・`LOWERCASE_TRACKING_LEAK`・`LATIN_METRICS_CORRUPTION`・`LATIN_OVERHANG_HOLE`・`CAPS_STEM_CLAMP`・`WORD_SPACE_FUSION` を2Dスキャンライン積分で定量判定します。

---

## Dual-Pipeline Closed-Loop Architecture

Web（外部辞書 `0 KB`・RSC / Astro 対応）と Print PDF（Janome ＋ Chromium ＋ PyMuPDF 座標監査）の双方を単一の組版原則と自動監査ループで駆動します。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-flow-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-flow-light.png">
    <img src="assets/architecture-flow-light.png" alt="FIG. 03 — Unified Web Runtime, Static Prekern & Print PDF Closed-Loop Architecture" width="100%">
  </picture>
</p>

---

## PDF Usage (`Pandoc` + `Headless Chromium` + `PyMuPDF`)

```bash
# 1コマンドで Markdown -> 事前2D光学カーニング見出し＋形態素箱組み PDF 生成 ＋ 5項目座標監査
python3 scripts/build_pdf.py report.md -o report.pdf --audit

# 既存 PDF の単体座標監査（MID_WORD / WIDOW / RAG / STRETCH / PAGE_COUNT / KINSOKU / OFF_GRID）
python3 scripts/audit_typesetting.py path/to/output.pdf --expected-pages 10 --min-last 6

# 縦組み・段落の区切りを1行アキに・柱を指定
python3 scripts/build_pdf.py report.md -o report.pdf --vertical --para space --running-head "社内報 12月号"
```

- **分かち書きは Web と同じエンジン**：`build_pdf.py` は Node があれば `scripts/segment_html.mjs`（`web/editorial.mjs` と同じ禁則・分離禁止）で `<wbr>` を入れます。Node がない環境や `--py-segmenter` では従来の Janome（`requirements.txt`）を使い、どちらも `scripts/kinsoku.py` の同じ禁則表で行頭・行末・数字と単位の分離を防ぎます。
- **行取り**：本文 1 行 = 15.6pt。見出しは 3 行取り（h1・h2）/ 2 行取り（h3）、リストは前後 1 行アキ、表・コード・図は `assets/hakogumi-grid.js` が後ろを詰め物して次の行に揃えます。版面の高さも行の整数倍（A4 で 48 行、1 ページ目 47 行）なので、ページをまたいでも本文の行位置は揃います。`--no-grid-snap` で表まわりの調整だけ外せます。
- **柱とノンブル**：2 ページ目以降の左上に柱（既定は最初の h1、`--running-head ''` で無し）、下中央にノンブル。
- **段落**：既定は 1 字下げ（書籍・白書の流儀）。`--para space` で 1 行アキ。
- **強調**：PDF では、本文の `<em>` に圏点（ゴマ）が付きます。見出しには付きません。Web では次のとおりです。
  - **付く所**：`editorial`・`magazine`・`book`・`luxury`（と、プリセットの指定がないとき）の本文（`.ed-prose`）とリード（`.ed-lead`）。
  - **付かない所**：見出し、`ui`・`slide`・`lp`・`docs`・`poster`、行の高さが文字の 1.75 倍に満たない段落。`<em>` は直立で、太さもまわりと同じです。圏点の付く `<em>` の中でも、欧文と `<code>`・`<kbd>`・`<samp>` には付きません。
  - **Safari**：点の高さが、`font-family` の先頭のフォントで決まります。点が自分の文字から離れて隣の行に寄るフォント（`Noto Sans JP`、`Shippori Mincho` など）が先頭なら付けません。確かめるのは `fitProseParagraphs` と `hydrateOpticalElements` なので（単独なら `settleEmphasisMarks(root)`）、スクリプトが動くまでと、動かないページでは付きません。段落の `style` に `line-height` を直接書いたときは、どのブラウザーでも同じように、確かめてから付けます。
  - **指定のしかた**：`--ed-em-mark: filled dot`（`filled sesame`・`open sesame` など）で印の形を選びます。この指定がある本文とリードには、プリセット・行間・ブラウザーによらず付きます。`--ed-em-mark: none` で無し。見出しに付けるときは `--ed-heading-em-mark` を使い、行間を広めに取ってください。`data-ed-em="bold"` で太字、`data-ed-em="none"` で印なしになり、どちらも `--ed-em-mark` より優先します。
- **ルビ**：親文字の半分の大きさで、行送りを乱しません。

---

## Repository Structure

```text
jp-editorial-engine/
├── .github/workflows/ci.yml         # Unit/invariant tests, demo build, npm pack & .d.ts typecheck CI
├── SKILL.md                         # Agent instructions for Web & PDF workflows (v3.1)
├── package.json                     # Zero-dependency ESM package (/react, /client, /rehype, /optical, /model, /hakogumi, /wao, /css)
├── requirements.txt                 # Python deps for PDF workflow (janome, pymupdf, budoux)
├── vercel.json                      # Vercel static deployment config for the live interactive demo
├── demo/
│   ├── index.html                   # 1-page interactive specimen (2D HTLS, WAO input/copy, width slider, vertical-rl)
│   └── build.mjs                    # Zero-dependency static builder for demo/dist (excluded from npm pack)
├── web/
│   ├── core/
│   │   ├── optical-model.mjs        # Pure-math ASCII-only 2D pairwise contour gap model (zero DOM / zero tables)
│   │   ├── hakogumi-fit.mjs         # Stage 1 pitch-dispersion fitter + Stage 2 zero-<br> Knuth-Plass composer (0 canvas)
│   │   ├── presets.mjs              # 9 agent-ready medium presets, `recommendMediumPreset()`, `formatPresetCss()`
│   │   ├── break-levels.mjs         # Line-break levels by medium (char / word / phrase), soft folds, chunk boxes
│   │   ├── font-pairings.mjs        # Named eye-tuned (JP, Latin) pairings (`line-seed-allo`), `formatFontPairingCss()`
│   │   └── wao-tokens.mjs           # Shared Wao/TCY tokenizer, `<wbr>` aligner, `strength` & `tone`/`tracking` resolvers
│   ├── presets.d.ts                 # TypeScript declarations for `jp-editorial-engine/presets`
│   ├── font-pairings.d.ts           # TypeScript declarations for `jp-editorial-engine/pairings`
│   ├── editorial.mjs (.d.ts)        # Intl.Segmenter + compound/suffix/UAX#14 merger + 3-tier formatters + ruby guard
│   ├── optical-kerning.mjs (.d.ts)  # Horizontal & vertical 2D <canvas> HTLS facade + `hydrateOpticalElements`
│   ├── client.mjs (.d.ts)           # <EditorialClientHydrator> (MutationObserver SPA tracking + ResizeObserver)
│   ├── wao-calibrate.mjs (.d.ts)    # First-principles companion-Latin Wao geometry & runtime auto-calibrator
│   ├── react.mjs (.d.ts)            # Next.js RSC & React <EditorialHeading>, <EditorialLead>, <EditorialText>
│   └── rehype-editorial.mjs (.d.ts) # Astro / @next/mdx / Unified Rehype AST plugin
├── tests/
│   ├── invariants.test.mjs          # Full-module ASCII pure-math / zero-table / GPOS / 0-canvas prose tests
│   ├── optical-model.test.mjs       # 2D contour envelope, bypass, Euclidean stop & symmetry unit tests
│   ├── wao-calibrate.test.mjs       # Companion-Latin scaling, baseline shift & word-space clamp tests
│   ├── font-pairings.test.mjs       # Named pairing values, CSS weight matching, solver agreement & emitted CSS tests
│   ├── hakogumi-audit.test.mjs      # Stage 1 dispersion, Stage 2 Knuth-Plass, React guard, code mitigation & prekern tests
│   └── editorial-api.test.mjs       # API parity, `tcy: false`, `strength`, `kerningMap`, `<ruby>`, CLI parser tests
├── scripts/
│   ├── lib/cdp.mjs                  # Shared zero-dependency Chrome/Chromium launcher & CDP client
│   ├── calibrate_fonts.mjs          # Build-time zero-CLS (JP, Latin) calibrator CLI (`probeFontPairOnCanvas` unified)
│   ├── prekern_html.mjs             # Single-Chrome batch HTML pre-kerner CLI + `--emit-map` JSON exporter
│   ├── audit_spacing.mjs            # 9-invariant 2D scanline optical auditor & 4-stage PNG generator
│   ├── audit_web.mjs                # Multi-viewport horizontal & vertical-rl Chrome CDP Hakogumi auditor
│   ├── kern_calibrator.mjs          # Interactive kerning calibration studio launcher (uses scripts/kern-calibrator/)
│   ├── kern-calibrator/             # Browser UI assets for pairwise optical ground-truth calibration
│   ├── build_pdf.py                 # 1-command Markdown -> pre-kerned Hakogumi PDF + coordinate audit CLI
│   ├── word_segmenter.py            # Janome POS morphological <wbr> + UAX#14 \u2060 + optional domain term lists
│   ├── audit_typesetting.py         # PyMuPDF 5-point coordinate bbox auditor CLI
│   └── fitting_helpers.py           # Optical PDF headings, Pandoc sanitizer & Chromium PDF runner
├── tools/
│   ├── render_readme_assets.mjs     # Dev-only Headless Chrome README & OGP asset renderer
│   └── render_banner_pills.mjs      # Dev-only Headless Chrome Pill Live Demo banner renderer
└── assets/
    ├── editorial-web.css            # `@layer editorial` Web stylesheet (GPOS, Wao, vertical Hakogumi, tcy, `.ed-hanging`)
    ├── editorial-hakogumi.css       # Reference A4 print stylesheet (v3.0 parity, `--ed-font-latin-display`)
    ├── hero-banner-{dark,light}.png # Darkroom & Silver Paper masthead monograph header (Dark / Light)
    ├── live-demo-banner-{dark,light}.png # Transparent RGBA Inverted Editorial Pill README demo banner (Dark / Light)
    ├── specimen-comparison-light.png # FIG. 01 Before/After heading, box prose & vertical-rl plate
    ├── spacing-proof-light.png      # FIG. 02 2D pairwise optical contour & WAO proof plate
    ├── architecture-flow-light.png  # FIG. 03 Unified Web & Print PDF closed-loop schematic
    ├── og-image.png                 # 1200x630 Web / X OGP card (live 2D optical specimen)
    └── github-social-preview.png    # 1280x640 GitHub repository Social preview card
```

## License

[MIT License](LICENSE) &copy; [@ximanuki](https://github.com/ximanuki)
