# jp-editorial-fitting

**和文エディトリアル組版の「箱組み（右端揃え）」と「1行単位の追い込み・突き出しフィッティング」を HTML → PDF パイプラインで再現する Agent Skill ＆ 座標検査ツール**

English summary: An Agent Skill (`SKILL.md` + PyMuPDF coordinate auditor + Pandoc/HTML helpers) that brings human Japanese editorial typesetting (*Hakogumi* rectangular justification, pinpoint compound-token protection, and imperceptible per-paragraph *oikomi/tsukidashi* micro-tracking) to Chromium/HTML-to-PDF documents.

---

## 解決する課題（なぜ AI が組んだ日本語 PDF は右端がガタガタになるのか？）

HTML / CSS や Markdown（Pandoc + Headless Chrome）で複数ページの日本語白書・提案書・レポートを組む際、多くの実装が以下の罠に陥ります。

1. **`BudouX + word-break: keep-all` の長文罠**  
   スライドやバナーの短い見出し（1〜3行）では有効な文節改行（`BudouX` + `keep-all`）を A4 本文や表セルに適用すると、左揃えでは行末に **4〜8文字分の大穴（ラグ）** が空き、`text-align: justify` と併用すると字間が異常に間延びします。
2. **末尾1〜5文字落ち（短行落ち・ウィドウ）の放置**  
   `……提言いたしま / す。` や `……定着を / 実証` のように、段落や表セルの最終行に1〜5文字だけがこぼれ落ち、版面のリズムと文脈が途切れます。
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
   ├─ 1. 固定 pt ベースライングリッド（全ページ同一 font-size / line-height）
   ├─ 2. 本文は word-break: normal + line-break: strict + text-align: justify（箱組み）
   │     ※ BudouX + keep-all は見出し（h1〜h4）のみに限定
   ├─ 3. 数値＋単位・年号・電話番号・文末敬語のみピンポイント .nowrap 保護
   ├─ 4. Pandoc の <colgroup> / inline text-align 除去 ＋ table-layout: fixed 列幅設計
   ▼
PDF 出力 ──► scripts/audit_typesetting.py（PyMuPDF グリフ座標監査）
   │            ・WIDOW（末尾短行落ち）
   │            ・RAG（非最終行の右端欠け）
   │            ・STRETCH（ジャスティファイ字間開き過ぎ）
   │            ・SPLIT_NUM / SPLIT_PREFIX（数値単位割れ・元号割れ）
   ▼
検出箇所へ ±0.006em〜0.022em の微細トラッキング（追い込み / 突き出し）適用 ──► 全ページ CLEAN ＆ PNG 目視確認
```

---

## インストール（Agent Skill として導入）

### Skills CLI（Claude Code / Antigravity / Codex / Cursor 対応）

```bash
npx skills add ximanuki/jp-editorial-fitting
```

### 手動クローン

```bash
# 共通スキルディレクトリ
git clone https://github.com/ximanuki/jp-editorial-fitting.git ~/.agents/skills/jp-editorial-fitting

# Claude Code / Codex 個別ディレクトリを使う場合
ln -s ~/.agents/skills/jp-editorial-fitting ~/.claude/skills/jp-editorial-fitting
ln -s ~/.agents/skills/jp-editorial-fitting ~/.codex/skills/jp-editorial-fitting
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

- [`SKILL.md`](SKILL.md) — エージェント向け組版・箱組み・追い込み／突き出し設計ルール一式
- [`scripts/audit_typesetting.py`](scripts/audit_typesetting.py) — PyMuPDF ベースの組版座標監査 CLI
- [`scripts/fitting_helpers.py`](scripts/fitting_helpers.py) — Pandoc / HTML 前処理・ピンポイント `nowrap`・マイクロトラッキング注入ヘルパー
- [`assets/editorial-hakogumi.css`](assets/editorial-hakogumi.css) — A4 エディトリアル箱組み・固定ベースライングリッド CSS テンプレート

---

## License

MIT License
