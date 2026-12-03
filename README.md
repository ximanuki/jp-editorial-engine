# jp-editorial-engine

**和文エディトリアル組版の「形態素改行制御 × 箱組み（右端揃え）× 1行単位の追い込み・突き出しフィッティング」を HTML → PDF パイプラインで再現する組版エンジン ＆ Agent Skill**

English summary: An Agent Skill (`SKILL.md` + PyMuPDF coordinate auditor + Pandoc/HTML helpers) that brings human Japanese editorial typesetting (*Hakogumi* rectangular justification, pinpoint compound-token protection, and imperceptible per-paragraph *oikomi/tsukidashi* micro-tracking) to Chromium/HTML-to-PDF documents.

---

## 解決する課題（なぜ従来の HTML → PDF 組版は「右端ガタガタ」か「単語ブツ切り」の二択になるのか？）

HTML / CSS や Markdown（Pandoc + Headless Chrome）で複数ページの日本語白書・提案書・レポートを組む際、従来のアプローチは以下の**二律背反の罠**に陥ります。

1. **素のベタ組み（`word-break: normal`）の罠＝「語中ブツ切り」**  
   右端は揃うものの、`安全確 / 保`、`誇り醸 / 成`、`お / 金`、`大 / 規模`、`不 / 足`、`大 / 型`、`トイ / レ` のように、**絶対に切ってはいけない最小単語のど真ん中**で行送りされてしまいます。
2. **文節改行（`BudouX + word-break: keep-all`）の長文罠＝「行末大穴・字間スカスカ」**  
   `BudouX` は複合語や助詞まで含めた長い文節（10〜15文字）を1塊にするため、左揃えでは行末に **4〜8文字分の大穴（ラグ）** が空き、`justify` と併用すると字間が異常に間延びします。
3. **人間のエディトリアルデザイナーの解＝「形態素（最小語）境界 `<wbr>` × 箱組み × 1段落ごとの追い込み・突き出し」**  
   - **複合語の語境界（`安全 / 確保`、`出店者 / 売上`、`大規模 / 催事`）では改行を許可**しつつ、**最小単語の内部（`確 / 保`、`お / 金`、`不 / 足`）では絶対に割らない**形態素 `<wbr>` 制御（Janome 品詞解析＋`\u2060` Word Joiner）。
   - その上で `text-align: justify`（箱組み）をかけ、短行落ち（`WIDOW`）や字間開き（`STRETCH`）が出た段落・表セルだけを PyMuPDF 座標監査で特定し、`±0.006em〜0.022em` の不可視トラッキングで1行ずつフィッティングします。
3. **Pandoc 固有の組版破壊**  
   - ネストリストで `<li><p>...</p><ul>` が出力され、行送りが二重に開く。
   - パイプ表で `<colgroup>` とインライン `style="text-align: left;"` が自動付与され、CSS の列幅設計と箱組み（`justify`）が無効化される。
4. **ページごとの文字サイズ縮小による行送りドリフト**  
   情報量の多いページだけ `.dense` 等で本文フォントサイズや `line-height` を縮めると、見開き・ページめくり時に強い違和感が生じます。

---

## アプローチ：人間のエディトリアルデザイナーの手順をコード化する

```
Markdown / HTML
   │
   ├─ 1. 1L 基準の固定比率ベースライングリッド（space-between による不自然な引き伸ばし禁止）
   ├─ 2. 本文は scripts/word_segmenter.py（形態素 <wbr> ＋ \u2060）＋ word-break: keep-all ＋ text-align: justify
   │     ※ BudouX + keep-all は見出し（h1〜h4）のみに限定
   ├─ 3. 疎密差は構造で均一化（密ページの表注スリム化 .table-note ／ 4項目総括ページの 2×2 4象限グリッド化）
   ├─ 4. Pandoc (--wrap=none) の <colgroup> / inline text-align 除去 ＋ table-layout: fixed 列幅設計
   ▼
PDF 出力 ──► scripts/audit_typesetting.py（PyMuPDF グリフ座標監査）
   │            ・MID_WORD（最小単語内部の語中分割）
   │            ・WIDOW（末尾短行落ち）
   │            ・RAG（非最終行の右端欠け）
   │            ・STRETCH（ジャスティファイ字間開き過ぎ）
   │            ・PAGE_COUNT（厳格ページ数一致）
   ▼
検出箇所へ ±0.006em〜0.028em の微細トラッキング（追い込み / 突き出し）適用 ──► 全ページ CLEAN ＆ PNG 目視確認
```

---

## インストール（Agent Skill として導入）

### Skills CLI（Claude Code / Antigravity / Codex / Cursor 対応）

```bash
npx skills add ximanuki/jp-editorial-engine
```

### 手動クローン

```bash
# 共通スキルディレクトリ
git clone https://github.com/ximanuki/jp-editorial-engine.git ~/.agents/skills/jp-editorial-engine

# Claude Code / Codex 個別ディレクトリを使う場合
ln -s ~/.agents/skills/jp-editorial-engine ~/.claude/skills/jp-editorial-engine
ln -s ~/.agents/skills/jp-editorial-engine ~/.codex/skills/jp-editorial-engine
```

---

## 同梱スクリプトの使い方

### 1. 組版座標監査 CLI（`scripts/audit_typesetting.py`）

PyMuPDF（`fitz`）で PDF 内の全行バウンディングボックスを解析し、OpenType `"halt"`（約物半角詰め）による行分割アーティファクトを自動結合した上で、フィッティング候補行を検出します。

```bash
pip install pymupdf

# 10ページ厳守 ＋ 6文字以下の短行落ち・右端欠け・字間開き・単位割れを検査
python3 scripts/audit_typesetting.py path/to/document.pdf --expected-pages 10 --min-last 6

# CI / エージェント連携向け JSON 出力（課題ありの場合は exit code 1）
python3 scripts/audit_typesetting.py path/to/document.pdf --json
```

**出力例（修正前 → 修正後）：**

```text
Page 4 (2 items):
  [WIDOW/1文字落ち] y=185.8: ...へと発展させるために提言しま / 'す。'
  [WIDOW/2文字落ち] y=419.0: ...固定ファン層の定着を / '実証'
```
↓ `.fit-tight-1`（`-0.008em` 追い込み）と表列幅比率の調整後：
```text
Page 4: CLEAN (0 issues)
=== Total detected fitting candidates: 0 ===
```

### 2. Pandoc / HTML 組版ヘルパー（`scripts/fitting_helpers.py`）

```python
from scripts.fitting_helpers import (
    sanitize_pandoc_tables,
    apply_micro_fitting,
    apply_editorial_nowrap,
    apply_heading_budoux,
)

html = sanitize_pandoc_tables(raw_pandoc_html)
html = apply_micro_fitting(html, [
    ("持続的な観光・経済振興へと発展させるために提言します。", "fit-tight-1"),
    ("双方を支える重要な基盤強化につながります。", "fit-loose-1"),
])
html = apply_editorial_nowrap(html)   # 数値+単位・日付・敬語末尾のみピンポイント保護（<svg>内は自動スキップ）
html = apply_heading_budoux(html)     # 見出し h1〜h4 のみ文節保護
```

---

## ファイル構成

- [`SKILL.md`](SKILL.md) — エージェント向け組版・形態素改行・固定比率余白・追い込み／突き出し設計ルール一式
- [`scripts/word_segmenter.py`](scripts/word_segmenter.py) — Janome 品詞解析＋UAX#14 `\u2060` 保護による最小語境界 `<wbr>` エンジン
- [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py) — PyMuPDF ベースの組版座標監査 CLI（`MID_WORD` / `WIDOW` / `RAG` / `STRETCH` / `PAGE_COUNT`）
- [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py) — Pandoc / HTML 前処理・ピンポイント `nowrap`・マイクロトラッキング注入ヘルパー
- [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css) — A4 エディトリアル箱組み・1L 固定比率ベースライングリッド・4象限グリッド CSS テンプレート

---

## License

MIT License
