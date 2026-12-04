# jp-editorial-engine 開発引き継ぎ仕様書（Handoff Spec）

作成日時: 2026-12-05 (JST)
引き継ぎ元: Antigravity IDE セッション (`f7e7b0cb-8da9-4ca7-908b-c50c56448f68`)

---

## 1. リポジトリ・Orca・Linear・Vercel 正本情報

- **Orca 登録ローカルリポジトリ（正本）**: `/Users/nizom/Projects/jp-editorial-engine`（`~/Documents` の macOS TCC 制限を回避するため `~/Projects/` 配下へ配置・Orca 登録済み）
- **GitHub**: `https://github.com/ximanuki/jp-editorial-engine`
  - `main` (`8770f97`): 本番稼働中。最終確認が終わるまで未変更。
  - **`wip/darkroom-silver-gelatin`**: 引き継ぎ資産一式（`handoff/`）を Git 管理下に退避したブランチ。新しい Orca worktree を切るときは **`--base-branch wip/darkroom-silver-gelatin`** を指定すれば、`handoff/` 内の全ファイル（HTMLプロトタイプ・Lunagraph `.tsx`・レンダリング画像・合意記録）が自動で揃う。
- **Linear 正本チケット（XIMANUKI / XIM）**:
  - **`XIM-19`**: https://linear.app/ximanuki/issue/XIM-19/jp-editorial-engine-darkroom-and-silver-gelatin-ライブ標本デモ最終確認vercel本番反映
  - 依存関係: **`blocked-by XIM-18`**（`ximanuki/ui-fixer` v0.2.1: GitHub #1 フルページ高さ表示 / #2 デスクトップ左右パネル折りたたみ）
- **Vercel 本番プロジェクト（別 worktree から重複作成しないための必須情報）**:
  - Production URL: `https://jp-editorial-engine.vercel.app`
  - `projectName`: `jp-editorial-engine`
  - `projectId`: `prj_bDbLVA18EN61PwJnW962olk2yBhH`
  - `orgId`: `team_8UYk9JHQItJQCwxjyuHZfqnv`
  - **新規 worktree からデプロイする前に必ず実行**:
    ```bash
    npx vercel link --yes --project jp-editorial-engine --scope team_8UYk9JHQItJQCwxjyuHZfqnv
    ```
- **スキル同期先**: `/Users/nizom/.agents/skills/jp-editorial-engine/`（`~/.claude/skills/jp-editorial-engine` と `~/.codex/skills/jp-editorial-engine` はここへのシンボリックリンク）

---

## 2. TOMO と合意済みのデザインシステム（Darkroom & Silver Gelatin）

合意記録の原文は `handoff/alignment/ALIGNMENT_BRIEF.md` および `handoff/alignment/responses.json` を参照。

- **配色**: 10段階の無彩色グレー階調（`--tone-950 #0A0A0A` → `--tone-050 #F7F7F4`）＋画面面積 2% 以下の **Mineral Jade（翡翠）**（Darkroom `#36A58D` / Silver Paper `.light` `#1B6B5A`）。ベタ塗り色面ヒーローとヒーロー内スライダーは禁止。
- **書体 2本柱 ＋ Mono**:
  - Serif: `"Newsreader", "Shippori Mincho", serif`（映画的タイトル・和欧較正・17行縦組み）
  - Sans: `"LINE Seed JP", sans-serif`（`@fontsource/line-seed-jp` 400 / 700、実用LP見出し・UI・400字箱組み本文）
  - Mono: `"JetBrains Mono", monospace`（`SCENE 01` スレート・数値単位・CLIのみ）
- **演出・UX（ゴンドリー × スパイク・ジョーンズ × ガス・ヴァン・サント）**:
  - 各セクション直上にそのセクション専用の `SectionControlRail` を配置。
  - Prologue・Scene 01–02（Darkroom）→ Scene 03–04（`.light` Silver Paper）→ Scene 05（Darkroom）の映画的カット割り。
  - 実用アンソロジー例文（プロダクトLP・採用・カンファレンス・ライフスタイル／400字2段落箱組み／470字3段落17行縦組み＋`12`・`35`・`UI`・`AI`自動縦中横）。

---

## 3. Lunagraph Staging `0.2.1` & エクスポート済みソース

- **MCP エンドポイント**: `http://127.0.0.1:21210/mcp`
- **ポータブルヘルパー**: `handoff/lunagraph-ds/lg.mjs`（同階層の `lg_staging_session.txt` を自動管理。brain パス依存なし）
- **プロジェクト**: `jp-editorial-engine` (`01a241af-5104-7613-adb2-72413d6efddd`)
- **エクスポート済みソース（29ファイル）**: `handoff/lunagraph-ds/`（`AGENTS.md` / `app/globals.css` / `app/editorial-web.css` / `components/*.tsx` 13本＋`*.compositions.tsx` 13本）
- **目視確認済みレンダリング画像**:
  - デザインシステム: `handoff/renders/ds-jade-01..06.png`
  - 標本ページ3種: `handoff/ui-fixer-review/02_lunagraph_cinematic_1440.png` / `03_lunagraph_paper_1440.png` / `04_lunagraph_mobile_390.png`

---

## 4. 新 Bot（`Folio`）での着手順

1. `wip/darkroom-silver-gelatin` をベースに Orca worktree を作成（例: `orca worktree create --repo name:jp-editorial-engine --name cinematic-demo --base-branch wip/darkroom-silver-gelatin --linear-issue XIM-19`）。
2. `XIM-18`（`ximanuki/ui-fixer` Issue #1・#2）の反映を確認したら、新 `ui-fixer` で `handoff/ui-fixer-review/`（`01_cinematic_live.html`）をフルページ高さ表示で開き、TOMO の最終確認と微修正を行う。
3. 承認された `01_cinematic_live.html` を `demo/index.html` へ反映し（`handoff/` の一時ファイルは本番 `main` マージ時に除外または整理）、Headless Chrome で `1440px` / `390px` ともにエラー0・横はみ出し0を確認。
4. `npx vercel link --yes --project jp-editorial-engine --scope team_8UYk9JHQItJQCwxjyuHZfqnv` → Vercel 本番デプロイ → `origin/main` へプッシュ → `/Users/nizom/.agents/skills/jp-editorial-engine/` 同期 → `XIM-19` を完了へ進める。
