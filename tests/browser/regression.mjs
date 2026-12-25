#!/usr/bin/env node
/**
 * tests/browser/regression.mjs — cross-browser rendering regression (Chromium, Firefox, WebKit) via Playwright.
 *
 * Assertion-based, not pixel baselines: each check measures what the engine promises in the real layout engine,
 * so it holds across fonts and platforms. Screenshots of every page are written to --out for a human look.
 *
 *   npm install --no-save playwright && npx playwright install --with-deps chromium firefox webkit
 *   node tests/browser/regression.mjs --browsers chromium,firefox,webkit --out artifacts/browser
 *
 * Checks
 *   1. kinsoku   — no line ever starts with a JLREQ line-start-prohibited character, `——`/`……` and numbers
 *                  never split, across column widths 10ic…30ic (step 0.25ic)
 *   2. integrity — no U+2060 in the text; an optical heading's textContent equals its source exactly once
 *   3. emphasis  — `em` shows sesame dots (text-emphasis) in body text and leads of the four presets for reading, and
 *                  keeps the paragraph's line pitch (±1.5px; WebKit ±0.5px), horizontal and vertical. In headings and
 *                  the other five presets it is plain text, set as the same text without `<em>`. WebKit sets no dots
 *                  before scripts run, nor with a tall first font; a paragraph with a `line-height` in its `style` has
 *                  none before scripts run in any browser, and none after where the lines are tight (below 1.75). `--ed-em-mark` sets them everywhere but in headings,
 *                  `--ed-heading-em-mark` there; `data-ed-em` goes before both
 *   4. ruby      — lines with ruby keep the paragraph's line pitch (±1.5px)
 *   5. measure   — `.ed-measure` under `data-ed-preset="editorial"` is 40 full-width characters wide
 *   6. punct     — engine output is never wider than the plain text with the browser's own trimming
 *   7. cls       — client hydration + prose fitting keep CLS under 0.05 (Chromium only: Layout Instability API), by
 *                  the default and with `allowReflow: false`. Paragraph balancing may still move text inside a paragraph
 *                  (≈0.002 per paragraph), which pre-computing with scripts/prekern_html.mjs avoids entirely.
 *   8. justify   — after `fitProseParagraphs`, every non-final line of justified prose ends within 1px of the box edge,
 *                  at 16–40ic, horizontal and vertical (WebKit does not widen gaps between ideographs; the engine's
 *                  Stage 4 line fill does it there, and is a no-op where the browser justifies)
 *   9. words     — across the same widths no line breaks inside a word or its okurigana (お問い合わせくだ／さい,
 *                  置き／換えます, 30万／円 …)
 *  10. levels    — 改行の3段 at 20 characters per line: the book standard (`char`) stays within 四分 (0.25em) with
 *                  kinsoku and inseparable groups intact; web body text (`word`) keeps words and stays within about
 *                  0.3em on ordinary and number-heavy prose; UI text (`phrase`) is left-aligned with soft folds dormant
 *  11. vfigures  — vertical text: `10:30`, `¥12,800` and `2026/12/23` lie sideways as one group that never spans two
 *                  columns, at any preset; `10:30〜18:00` is two groups; one- and two-digit numbers stay
 *                  縦中横, `2026` stands upright one digit per character in the book preset and lies sideways elsewhere
 *  12. dark      — a dark background opens body text and its capitals by the same 0.018em (0.016em from the system
 *                  setting alone); a light background leaves it as it is
 *  13. verbatim  — the line fill never widens a space inside `<code>` or `<kbd>`, and when it gives up on a line it
 *                  leaves no element behind (10–40ic)
 *  14. allowance — web body text (`word`; editorial, lp, luxury) at 18–36 characters per line: the widest line of a
 *                  fitted paragraph is within 0.03em of the least that any choice of breaks with the same number of
 *                  lines allows (folds inside words included), or within 0.3em where that is in reach, and never wider
 *                  than the browser set it. So by the default, where no paragraph grows, and with `allowReflow: false`,
 *                  where every one keeps its height. The page works the least out itself from the plain setting, so no list of
 *                  expected breaks is kept. A `<code>` folds at its spaces, and they do not count as places that open.
 *                  At 12–32 characters, the offset a paragraph is given stays within ±0.016em (tighter at `editorial`,
 *                  -0.018em, `magazine`, -0.02em, and `book`, -0.028em, which is solid setting), and within
 *                  `fitOffsetMaxEm` where that is set
 *  15. last line — book text (`char`) at 16–40 characters per line, horizontal and vertical: no paragraph ends in a
 *                  line of one character (`す。`); the line count stays (or falls, by the default), no line opens past 四分 to get there, and a
 *                  paragraph whose last line is longer is set as before
 *  16. fig centre — vertical text: the ink of upright figures (`12`, `4`, `2026`) is centred within 0.05em of the ink
 *                  of the ideographs above it, with a Latin font first in the list, with the Japanese font alone and
 *                  with one that loads after the first layout, in body text and in headings; centring them moves no
 *                  box and changes no line. So are sideways runs (`10:30`, `Web`), but for a Japanese font first in
 *                  the list in WebKit. The digits of an upright `2026` stand clear of each other and of the text
 *  17. hanging   — a phrase that ends in a hanging 、 or 。 is drawn once, as served and after the fit
 *  18. ends      — horizontal and vertical, web and book text: a line that ends at a `<br>` or at a newline of
 *                  `white-space: pre-line` (on the paragraph or on an element in it), at an `\A` of `::before` or
 *                  `::after` or at a U+2028 (WebKit), and the last line of a block inside the paragraph or list item,
 *                  keep the pitch they had before `fitProseParagraphs`; an icon after a word stays on the line of the word
 *  19. headings  — across column widths, `hydrateOpticalElements` kerns every heading, also where that changes the line
 *                  count; with `allowReflow: false` such a heading stays as served and no heading changes its size
 *  20. columns   — paragraphs in two and three columns, with borders and padding, 12–32 characters per column, horizontal
 *                  and vertical, web and book text: no line passes the edge of its own column by more than 1px
 *  21. openings  — the same settings, for text with URLs, file names, code, ruby, form controls and `inline-block`s: after
 *                  the fit the widest line opens no further than the allowance of the preset (0.25em or 0.3em) or than
 *                  the browser set it, whichever is wider (+0.02em). A line opens by the room it has left over the
 *                  number of places that can take it; two places weigh as three, one as 2.5, and a line of Latin letters
 *                  alone, which ends short and has no hole, as if it had eight (`seenOpening`). The text inside an
 *                  `inline-block` keeps its pitch
 *  22. parents   — a table cell, a grid or flex item or a `fit-content` box around a paragraph keeps its width (±2px)
 *  23. links     — the same settings, web text with mail addresses, URLs, paths and long numbers: checks 20 and 21 hold,
 *                  and in nine of ten the widest line is within 0.1em of the least that any choice of breaks with the
 *                  same number of lines allows, at the folds of the text and those the browser takes after a `/` or a `-`.
 *                  Settings where a word is wider than the column and cut in two are left out of that count, and
 *                  no more than a few may be. The log lists every setting that stays further off, with its lines
 *  24. folds     — text with a long URL, address or file name at the same settings, web and book text, with its link folds
 *                  (`<wbr data-ed-link>`, after `.` `_` `=` `&` `?`) and without: some lines open far less with them, and
 *                  with as many lines no more than one in twenty opens more (by 0.1em; a `<wbr>` ends the kerning beside
 *                  it). Both keep to checks 20 and 21, but for a `.` that hangs in Safari. The text selected for copying
 *                  is the source text
 *  25. marks     — vertical web text at the same settings: the widest line of a paragraph with 圏点 is within 0.05em of the
 *                  one without `<em>`, on as many lines, and the paragraph does not grow (with `allowReflow: false` it
 *                  keeps its size)
 *  26. tables    — 360px tables, horizontal and vertical, at `docs`, `book`, `magazine` and `editorial`, with the text in
 *                  the cell, in a paragraph or in a list: no word is cut, no heading of a row is folded, no line opens by
 *                  more than 0.15em, and a long URL folds inside its cell. `.ed-prose-justify`, `data-ed-break` and the
 *                  `align` of a column win. In Safari nothing in a vertical cell is positioned (it is drawn in another row)
 *  27. reflow    — web body text at 18–22 characters per line: by the default some paragraphs come out a line shorter and
 *                  their lines closer, none more open than with its lines kept; with `allowReflow: false` every one keeps its height. Another width and back
 *                  gives the same lines, and `observeProseHakogumi` writes nothing once they stand
 *  28. solid     — `editorial` and `book` text of Japanese characters alone in lines of exactly 20em, horizontal and
 *                  vertical: each line holds the 20 characters written for it
 *  29. dark fit  — the same text on a dark background (the system setting, `.dark`, `data-theme="dark"`): the tracking
 *                  added there is not taken away, no paragraph is tightened by more than 0.016em
 *  30. last pitch — `book`, `editorial` and `magazine` text at 18–36 characters per line, horizontal and vertical: the last
 *                  line (of 6 characters or more) is not set wider than the widest line above it, by more than 0.02em
 *  31. docs auto  — `docs` (`auto`) starts as `word` without JS and switches only paragraphs whose `word` setting opens
 *                  past 0.18em to `char` (with `data-ed-break-auto`), ignoring lines with fewer than 4 Japanese characters
 *                  so code/Latin lines neither block mixed paragraphs nor switch Latin-only ones; explicit `data-ed-break="word"`
 *                  (on paragraph or ancestor), table cells, and non-`docs` presets (including presets nested inside `docs`)
 *                  never switch; fitting twice and resizing wide-and-back give the exact same lines and attributes;
 *                  `unwrapParagraphBalance` removes the marker and attribute
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import {
  formatEditorialHtml,
  formatOpticalHeadingHtml,
  segmentJapaneseBreaks,
} from "../../web/editorial.mjs";
import rehypeEditorial from "../../web/rehype-editorial.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const argVal = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const BROWSERS = argVal("--browsers", "chromium,firefox,webkit").split(",").filter(Boolean);
const OUT = path.resolve(argVal("--out", path.join(ROOT, "artifacts/browser")));
const CHROMIUM_PATH = argVal("--chromium-executable", process.env.CHROME_BIN || "");
fs.mkdirSync(OUT, { recursive: true });

const KINSOKU_CASES = [
  { id: "dash", text: "彼は言った——「待って……」。そして長い沈黙が続いた。", pairs: ["——", "……"] },
  { id: "temp", text: "今日の最高気温は25℃で、湿度は68％でした。", pairs: ["25℃", "68％"] },
  { id: "yen", text: "新しいモデルの価格は¥12,800からで、送料は$9.99です。", pairs: ["¥1", "2,8", "$9", "9.9"] },
  // `10:30〜／18:00`: between number groups a line may break at the word level (after the dash, never before it)
  { id: "tilde", text: "受付は毎日10:30〜18:00で、発売は3月1日〜です。", pairs: ["0〜", "日〜"] },
  { id: "kana", text: "ちょっとしたキャッシュレス決済のアップデートで、ユーザー体験はぐっと良くなった。", pairs: ["ャッ", "ッシ", "ュレ", "ップ", "ーザ", "ザー"] },
  { id: "close", text: "詳細は（注１）を参照し、「ここ」は飛ばしてください。", pairs: [] },
];
const PROSE = "組版の行長は、読みやすさを左右します。横組みの本文では一行あたり四十字以内が目安とされ、短すぎても長すぎても目の移動が増えます。";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const page = (title, body, extraHead = "") => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${title}</title>
<link rel="stylesheet" href="/assets/editorial-web.css">
<style>body{margin:16px;font:16px/1.85 "Noto Sans CJK JP","Noto Sans JP","Hiragino Sans",sans-serif;color:#111;background:#fff} section{margin:0 0 18px} p{margin:0}</style>${extraHead}
</head><body class="ed-container">${body}</body></html>`;

const PAGES = {
  "kinsoku.html": page(
    "kinsoku",
    KINSOKU_CASES.map((c) => `<section data-case="${c.id}"><p class="ed-prose">${formatEditorialHtml(esc(c.text))}</p></section>`).join("\n")
  ),
  "features.html": page(
    "features",
    [
      `<section><h2 class="ed-heading" id="heading" style="font-size:32px">${formatOpticalHeadingHtml("和文組版の新しい基準とAI", { fontSizePx: 32 })}</h2></section>`,
      `<section><p class="ed-prose" id="em" style="width:20em">${formatEditorialHtml(PROSE.replace("目安", "<em>大事な目安</em>"))}</p></section>`,
      `<section style="height:21em"><p class="ed-prose ed-vertical" id="em-v" style="height:20em">${formatEditorialHtml(PROSE.replace("目安", "<em>大事な目安</em>"), { direction: "vertical" })}</p></section>`,
      `<section><p class="ed-prose" id="ruby" style="width:20em">${formatEditorialHtml(PROSE.replace("行長", "<ruby>行長<rt>ぎょうちょう</rt></ruby>").replace("目安", "<ruby>目安<rt>めやす</rt></ruby>"))}</p></section>`,
      `<section data-ed-preset="editorial"><p class="ed-prose ed-measure" id="measure">${formatEditorialHtml(PROSE)}</p></section>`,
      `<section><p class="ed-prose" id="punct-raw" style="display:inline-block;white-space:nowrap">「ここ」「そこ」と言った。（「注」）。</p><br><p class="ed-prose" id="punct-engine" style="display:inline-block;white-space:nowrap">${formatEditorialHtml("「ここ」「そこ」と言った。（「注」）。")}</p></section>`,
    ].join("\n")
  ),
  "dark.html": page(
    "dark",
    [["none", ""], ["prop", " ed-on-dark"], ["class", ""], ["data", ""]]
      .map(([id, cls]) => {
        const host = id === "class" ? ' class="dark"' : id === "data" ? ' data-theme="dark"' : "";
        return `<section${host}><p class="ed-prose${cls}" id="dark-${id}" style="font-size:20px">${formatEditorialHtml("本文とAIの字間")}</p></section>`;
      })
      .join("\n")
  ),
  "cls.html": page(
    "cls",
    [1, 2, 3, 4]
      .map(
        (i) =>
          `<h2 class="ed-heading" style="font-size:34px">${formatOpticalHeadingHtml("和文組版の新しい基準と、AI時代のEditorial Design " + i, { fontSizePx: 34 })}</h2><p class="ed-prose">${formatEditorialHtml(PROSE + PROSE + "価格は¥12,800で、受付は10:30〜18:00です。")}</p>`
      )
      .join("\n") +
      `<script type="module">import { hydrateOpticalElements, fitProseParagraphs } from "/web/optical-kerning.mjs"; const o = location.search === "?still" ? { allowReflow: false } : {}; await hydrateOpticalElements(document, o); fitProseParagraphs(document, o); window.__done = true;</script>`,
    `<script>window.__cls=0;try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__cls+=e.value}).observe({type:"layout-shift",buffered:true});window.__clsSupported=true}catch(e){window.__clsSupported=false}</script>`
  ),
};

// Emphasis: each text twice, with `<em>` and with `<span data-word>` in its place
const EM_PRESETS = ["", "editorial", "magazine", "book", "luxury", "ui", "slide", "lp", "docs", "poster"];
const EM_TEXTS = {
  prose: "駅前の古い喫茶店では、朝の七時から<em>焼きたて</em>のパンが並びます。昼を過ぎると席が空くので、本を読むなら<em>雨の<span>午後</span></em>がいちばんよい時間です。",
  heading: "川ぞいの町で見つけた、<em>小さな</em>本屋と<em>灯り</em>のこと",
};
const emSection = (key, attrs, css = "") =>
  ["horizontal", "vertical"]
    .map((direction) => {
      const cls = direction === "vertical" ? " ed-vertical" : "";
      const size = direction === "vertical" ? "height" : "width";
      const pair = (tag, kind, t, css) =>
        ["em", "span"]
          .map((w) => `<${tag} class="${kind}${cls}" data-as="${w}" style="${size}:14em;${css}">${formatEditorialHtml(w === "em" ? t : t.replaceAll("<em>", "<span data-word>").replaceAll("</em>", "</span>"), { direction })}</${tag}>`)
          .join("");
      return `<section data-em="${key} ${direction}" ${attrs}${direction === "vertical" ? ' style="writing-mode:vertical-rl"' : ""}>${pair("p", "ed-prose", EM_TEXTS.prose, css)}${pair("p", "ed-lead", EM_TEXTS.prose, css)}${pair("h2", "ed-heading", EM_TEXTS.heading, "font-size:28px")}</section>`;
    })
    .join("\n");
PAGES["emphasis.html"] = page(
  "emphasis",
  [
    ...EM_PRESETS.map((p) => emSection(p || "no preset", p ? `data-ed-preset="${p}"` : "")),
    emSection("tall font", 'data-ed-preset="book" class="em-tall"'),
    emSection("own tight", 'data-ed-preset="editorial"', "line-height:1.5"),
    emSection("own loose", 'data-ed-preset="editorial"', "line-height:2"),
    `<div style="--ed-em-mark:filled dot">${emSection("asked", 'data-ed-preset="docs"')}${emSection("asked, tall font", 'data-ed-preset="book" class="em-tall"')}${emSection("bold", 'data-ed-preset="book" data-ed-em="bold"')}${emSection("plain", 'data-ed-preset="book" data-ed-em="none"')}</div>`,
    `<div style="--ed-heading-em-mark:filled dot">${emSection("asked for headings", 'data-ed-preset="ui"')}</div>`,
  ].join("\n") + `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = () => m.fitProseParagraphs(document, { force: true }); window.__ready = true;</script>`,
  `<style>@font-face{font-family:TallFirst;src:url(/tests/fixtures/box-latin.ttf)} .em-tall :is(p,h2){font-family:TallFirst,"Noto Sans CJK JP","Noto Sans JP","Hiragino Sans",sans-serif !important}</style>`
);

const JUSTIFY_PROSE = [
  "XBRは、問い合わせフォームの「お問い合わせください」を、その場で金額が出るQuote Simulatorに置き換えます。導入は最短2週間、初期費用は30万円から。SlackやGoogle Sheets、kintoneともつながり、月120件の見積もりを8割ほど自動化した例もあります。",
  "和文と欧文を混ぜて組むとき、まず目につくのは大きさと太さの差です。数字の読みやすさと丸み（ROND軸）を細かく選べるからです。v1.2.5では、等幅数字や字形の切り替えも使えます。",
  "箱組みは、行頭と行末を一直線に揃え、本文を一枚の四角い面として見せる組み方です。「、」や「。」を行頭に置かず、語の途中でも折り返さず、ひとかたまりのまま保ちます。",
  "私たちは知らないうちに視線の速さを測っています。読む人は文字の並びを意識せずに内容へ入っていけます。この見本では、縦に組んだときの収まりも確かめています。",
];
const JUSTIFY_WORDS = ["ください", "置き換えます", "30万円", "2週間", "読みやすさ", "細かく", "置かず", "折り返さず", "測っています", "意識せずに", "入っていけます", "確かめています", "目につく"];
// Where a listed word has an inner fold (`置き／換えます`): the only place it may break, and only while the fitter
// has that fold on, which it does for a paragraph whose best whole-word setting opens a line past 0.3em.
const JUSTIFY_SEAMS = Object.fromEntries(
  JUSTIFY_WORDS.map((w) => [w, segmentJapaneseBreaks(w, { minTailChars: 0 }).length === 1 ? segmentJapaneseBreaks(w, { minTailChars: 0 })[0].inner : []])
);
PAGES["justify.html"] = page(
  "justify",
  JUSTIFY_PROSE.map((t, i) => `<section><p class="ed-prose" data-j="${i}" style="font-size:17px">${formatEditorialHtml(esc("　" + t), { protect: ["Quote Simulator", "Google Sheets"] })}</p></section>`).join("\n") +
    `<section style="height:24em"><p class="ed-prose ed-vertical" data-jv style="font-size:17px;height:20em">${formatEditorialHtml(esc("　" + JUSTIFY_PROSE[3]), { direction: "vertical" })}</p></section>` +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__open = (p) => m.measureLineOpenings(p); window.__ready = true;</script>`
);

// 改行の3段: the same two texts under the three levels, set to 20 characters per line in the page
const LEVEL_TEXTS = {
  prose:
    "スマートフォンの画面で長い文章を読むとき、行の折り返しかたひとつで読みやすさは大きく変わります。この記事では、文章を組む作業を、誰が担当しても同じ品質で進められるよう、三つの基準に分けて説明します。基準は媒体ごとに決まっていて、書籍と記事と画面では、求められるものが少しずつ違います。",
  numbers:
    "説明会は12月4日の14:00から、本社3階の会議室で開きます。定員は先着80名です。当日は10:30〜18:00で受付を行い、参加費は¥12,800、懇親会は別に3,000円です。会場の室温は25℃前後に保ち、資料は2026年版を120部用意します。初期費用は30万円からです。",
};
// A paragraph that whole words cannot keep within 0.3em at 20 characters: `「お問い合わせください」` is too long to follow
// the line before it. The fitter may split it at its seam there (`お問い／合わせ`), in web body text only.
const LEVEL_SEAM_TEXT = JUSTIFY_PROSE[0];
const LEVEL_GROUPS = ["¥12,800", "10:30", "18:00", "14:00", "25℃", "3,000", "30万円", "12月", "4日", "3階", "80名", "2026年", "120部"];
const LEVEL_WORDS = ["スマートフォン", "折り返し", "読みやすさ", "大きく", "変わります", "進められる", "説明します", "決まっていて", "求められる", "会議室", "開きます", "懇親会", "用意します"];
PAGES["levels.html"] = page(
  "levels",
  ["book", "editorial", "ui"]
    .map((preset) =>
      Object.entries(LEVEL_TEXTS)
        .map(([key, text]) => `<section data-ed-preset="${preset}"><p class="ed-prose" data-lv="${preset}-${key}">${formatEditorialHtml(esc(text))}</p></section>`)
        .join("\n")
    )
    .join("\n") +
    ["book", "editorial", "ui"]
      .map((preset) => `<section data-ed-preset="${preset}"><p class="ed-prose" data-seam="${preset}">${formatEditorialHtml(esc(LEVEL_SEAM_TEXT), { protect: ["Quote Simulator", "Google Sheets"] })}</p></section>`)
      .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__open = (p) => m.measureLineOpenings(p); window.__ready = true;</script>`
);
const VFIG_TEXT = "説明会は12月4日の14:00から開きます。当日は10:30〜18:00で受付を行い、参加費は¥12,800です。資料は2026年版を120部用意します。";
PAGES["vfigures.html"] = page(
  "vfigures",
  ["book", "editorial"]
    .map((preset) => `<section data-ed-preset="${preset}" style="height:22em"><p class="ed-prose ed-vertical" data-vf="${preset}" style="height:20em">${formatEditorialHtml(esc(VFIG_TEXT), { direction: "vertical" })}</p></section>`)
    .join("\n")
);

// Figures joined by symbols, set at every column height: each lies sideways, whole, in one column
const VGROUP_GROUPS = ["2026/12/23", "2026-12-23", "2026／12／23", "10:30", "18:00", "12/4", "12/23", "03-1234-5678", "¥12,800", "4/3"];
const VGROUP_TEXT = "発行は2026/12/23です。改訂は2026-12-23付、旧版は2026／12／23の刊行です。受付は10:30〜18:00、会期は12/4〜12/23です。電話は03-1234-5678、参加費は¥12,800、比率は4/3です。";
// 国国12国国 in one column each. The first list mixes a Latin font with a Japanese one (Newsreader where installed)
const CENTRE_FONTS = {
  mixed: "Newsreader, 'Liberation Serif', 'Times New Roman', 'Shippori Mincho', 'Noto Sans CJK JP', 'Hiragino Mincho ProN', serif",
  japanese: "'Shippori Mincho', 'Noto Sans CJK JP', 'Hiragino Mincho ProN', serif",
  // A Japanese font that arrives after the first layout, as a web font does
  late: "LateJapanese, 'Liberation Serif', 'Times New Roman', serif",
  // A web font of one weight, served in slices: its headings are synthetic bold
  sliced: "SlicedJapanese, serif",
};
const CENTRE_FIGURES = ["12", "4", "8", "25", "2026", "120", "10:30"];
// Sideways: a long number at a preset that does not stand it up, and a group beside Latin words on its baseline
const CENTRE_SIDEWAYS = ["2026", "10:30国Web"];
PAGES["figure-centre.html"] = page(
  "figure centre",
  `<style>
@font-face { font-family: SlicedJapanese; font-weight: 400; src: url(/tests/fixtures/box-latin.ttf); unicode-range: U+0-7F; }
@font-face { font-family: SlicedJapanese; font-weight: 400; src: url(/tests/fixtures/box-han.ttf); unicode-range: U+4E00-9FFF; }
[data-fc] { position: absolute !important; top: 0; margin: 0 !important; padding: 0 !important; width: 72px; height: 400px; font-size: 36px !important; line-height: 72px !important; text-indent: 0 !important; }
.fc-row { position: relative; height: 360px; }
</style>
` +
    Object.entries(CENTRE_FONTS)
      .map(([k, family]) => `<div class="fc-row" data-ed-preset="book">` + CENTRE_FIGURES.map((n, i) => {
        const at = (x) => `style="left:${x * 72}px;font-family:${family} !important"`;
        return `<p class="ed-prose ed-vertical" data-fc="${k} body ${n}" ${at(i)}>${formatEditorialHtml(`国国${n}国国`, { direction: "vertical" })}</p>` +
          `<h2 class="ed-heading ed-vertical" data-fc="${k} heading ${n}" ${at(i + CENTRE_FIGURES.length)}>${formatOpticalHeadingHtml(`国国${n}国国`, { direction: "vertical" })}</h2>`;
      }).join("") +
        CENTRE_SIDEWAYS.map((n, i) => `<p class="ed-prose ed-vertical" data-ed-preset="editorial" data-fc="${k} sideways ${n}" style="left:${(CENTRE_FIGURES.length * 2 + i) * 72}px;font-family:${family} !important">${formatEditorialHtml(`国国${n}国国`, { direction: "vertical" })}</p>`).join("") +
        `</div>`)
      .join("\n") +
    `<script type="module">
import { hydrateOpticalElements, fitProseParagraphs } from "/web/optical-kerning.mjs";
await document.fonts.ready;
document.body.offsetHeight;
await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
const late = new FontFace("LateJapanese", "local('Hiragino Mincho ProN W3'), local('HiraMinProN-W3'), local('Noto Sans CJK JP'), local('Noto Sans CJK JP Regular'), local('NotoSansCJKjp-Regular')");
window.__late = await late.load().then((f) => (document.fonts.add(f), true), () => false);
await document.fonts.ready;
window.__boxes = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return [el.getBoundingClientRect(), b].map((q) => [q.top, q.height].map((v) => v.toFixed(1)).join()).join("|"); };
await hydrateOpticalElements(document);
for (const el of document.querySelectorAll("[data-fc]")) el.querySelectorAll("[style]").forEach((f) => ["--ed-vfig-shift", "--ed-vside-shift"].forEach((v) => f.style.removeProperty(v)));
for (const el of document.querySelectorAll("[data-fc]")) el.__before = window.__boxes(el);
await hydrateOpticalElements(document);
fitProseParagraphs(document, { force: true });
window.__ready = true;
</script>`
);

PAGES["vgroups.html"] = page(
  "vgroups",
  ["book", "magazine", "docs", "editorial", "lp", "luxury", "ui", "slide", "poster", ""]
    .map((preset) => `<section${preset ? ` data-ed-preset="${preset}"` : ""} style="height:26em"><p class="ed-prose ed-vertical" data-vg="${preset || "none"}">${formatEditorialHtml(esc(VGROUP_TEXT), { direction: "vertical" })}</p></section>`)
    .join("\n")
);

const VERBATIM_PROSE = [
  '手順は<code>git commit -m "fix"</code>です。次に<code>npm run build -- --watch</code>を実行し、<kbd>Ctrl C</kbd>で止めます。',
  "Visual Studio Code Insidersで<code>const a = 1;</code>と書き、Claude Code for Visual Studioを開きます。",
  "Next.js App Router、React Server Components、Tailwind CSS v4、Visual Studio Code Insidersなどを使います。",
];
PAGES["verbatim.html"] = page(
  "verbatim",
  VERBATIM_PROSE.map((t) => `<section><p class="ed-prose" style="font-size:17px">${formatEditorialHtml(t)}</p></section>`).join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__ready = true;</script>`,
  // `give-up`: every widened space grows so much that its line must rewrap, so the fill has to take it back
  `<style>.give-up span[data-ed-line-fill][style*="word-spacing"]{padding-inline:3em}</style>`
);

// Ordinary web copy of several kinds (procedure, product, dialogue, figures, developer text): the check asks the page
// what each paragraph can reach, so any text will do here
const ALLOWANCE_PROSE = [
  "市役所の新しい窓口は、平日の朝8時半から夕方5時15分まで開いています。引っ越しの届け出と保険証の切り替えは、同じ番号札で続けて手続きできます。混み合う月末は、午前中の早い時間にお越しいただくと待ち時間が短くなります。",
  "このアプリケーションは、スマートフォンのカメラで撮影したレシートを読み取り、カテゴリーごとに支出を自動で集計します。クラウドストレージにバックアップしておけば、機種変更のときもデータをそのまま引き継げます。",
  "「急がなくていいですよ」と店主は言った。「豆を挽く音を聞きながら待つのも、コーヒーの楽しみのうちですから」。窓の外では雪が降り始めていて、通りを歩く人の足音がいつもより静かに聞こえた。",
  "2025年度の売上高は前年比12.4％増の38億5,000万円、営業利益は4億2,000万円でした。海外事業の伸びが全体を押し上げ、北米向けの出荷は前の年の1.8倍になりました。来期は3つの新製品を投入し、売上高45億円を目指します。",
  "送料は全国一律550円（税込）で、5,000円以上のお買い上げなら無料です。お届けは注文の翌日から3日以内、離島は5日ほどかかります。返品は商品の到着から14日以内に、マイページの「返品・交換」からお申し込みください。",
  "データベースのインデックスは、検索を速くする代わりに書き込みを少し遅くします。どの列に付けるかは、実際のクエリーを計測してから決めるのが確実です。PostgreSQLならEXPLAIN ANALYZEで実行計画と所要時間を確かめられます。",
  "睡眠の質を高めるには、起きる時刻をそろえることが何より大切だといわれています。休日に寝だめをすると体内時計がずれ、月曜の朝がつらくなります。どうしても眠いときは、昼過ぎまでに20分ほどの仮眠をとるのがおすすめです。",
  "会議の議事録は、決まったこと、決まらなかったこと、次に誰が何をするかの三つに分けて書きます。発言をすべて書き起こす必要はありません。終わってから30分以内に共有すると、記憶が新しいうちに誤りを直せます。",
  "不具合を見つけたときは、再現の手順、期待した動き、実際の動きを書いて報告してください。画面の写真があると原因の特定が早まります。担当者は2営業日以内に返信し、修正の見込みをお伝えします。",
  "気温が35℃を超える日は、屋外での作業を午前10時までに終えるようにしています。水分と塩分をこまめに取り、30分ごとに日陰で休憩します。体調がすぐれないときは無理をせず、すぐに周りの人へ声をかけてください。",
  ...JUSTIFY_PROSE,
  LEVEL_TEXTS.prose,
  LEVEL_TEXTS.numbers,
  "図書館では、年末年始の休館にあわせて本の返却期限を延長します。休館中も入口横の返却ポストは使えますので、読み終えた本はそちらへお返しください。予約した本の受け取りは、開館日の窓口でお願いします。",
];
// The same with inline tags. Set tight, a line with emphasis dots is taller than the others, so there only the height of
// the paragraph is checked (Chromium kept 2px of a trial setting)
// Commands with spaces in them: the lines around fold inside the `<code>`, at its spaces
const CODE_PROSE = [
  "接続を確かめるには、手元の端末で<code>ping -c 4 example.com</code>と打ちます。返事がなければ、配線から見直してください。",
  "画像をまとめて縮めたいときは、フォルダーの中で<code>sips -Z 1200 *.jpg</code>を使うと、元の比率のまま小さくなります。",
  "書きかけの文章は<code>git add -p</code>で少しずつ選べます。選んだ内容は<code>git diff --staged</code>で見直せます。",
  "記録の終わりだけを見るなら<code>tail -n 50 app.log</code>で足ります。増え続ける記録を追うときは<code>tail -f</code>にします。",
];
const ALLOWANCE_TAGGED = [
  "このアプリは<strong>スマートフォンのカメラ</strong>で撮ったレシートを読み取り、<em>カテゴリーごと</em>に支出を集計します。<a href='#'>クラウドストレージ</a>に保存すれば、機種変更のときも<strong>そのまま引き継げます</strong>。",
  ...CODE_PROSE,
];
PAGES["allowance.html"] = page(
  "allowance",
  [["editorial", 16], ["editorial", 17], ["lp", 16], ["luxury", 16]]
    .map(([preset, px]) => {
      const body = [...ALLOWANCE_PROSE.map(esc), ...ALLOWANCE_TAGGED].map((t, i) => `<p class="ed-prose" data-al="${preset} ${px}px #${i}" style="font-size:${px}px">${formatEditorialHtml(t)}</p>`);
      const tight = ALLOWANCE_TAGGED.map((t, i) => `<p class="ed-prose" data-al="tight ${preset} ${px}px #${i}" style="font-size:${px}px;line-height:1.5">${formatEditorialHtml(t)}</p>`);
      return `<section data-ed-preset="${preset}">${[...body, ...tight].join("\n")}</section>`;
    })
    .join("\n") +
    // The served markup is kept before the module script runs
    `<script>window.__src = [...document.querySelectorAll("[data-al]")].map((p) => p.innerHTML);</script>` +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__observe = () => m.observeProseHakogumi(document); window.__open = (p) => m.measureLineOpenings(p); window.__ready = true;</script>`
);

// Set solid, a line of N em holds N characters. Each line of this text is 20 characters and ends in a word of four or
// more that does not part, which would leave a hole as wide: no way to weigh the lines finds another setting better, if
// only 20 characters fit
const SOLID_LINES = ["古い町並みの残る通りの奥でやっと見つけた", "小さな喫茶店の黒板に書かれたチョコレート", "と温かいコーヒーを頼んで窓の外をながめた", "午後だった。"];
const SOLID_PROSE = SOLID_LINES.join("");
PAGES["solid.html"] = page(
  "solid",
  ["editorial", "magazine", "book"]
    .flatMap((preset) =>
      ["horizontal", "vertical"].map(
        (direction) =>
          `<section data-ed-preset="${preset}"><p class="ed-prose${direction === "vertical" ? " ed-vertical" : ""}" data-so="${preset} ${direction}" style="font-size:16px;margin:0 0 16px;${direction === "vertical" ? "height" : "width"}:320px">${formatEditorialHtml(esc(SOLID_PROSE), { direction })}</p></section>`
      )
    )
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__open = (p) => m.measureLineOpenings(p); window.__ready = true;</script>`
);
PAGES["darkfit.html"] = page(
  "dark fit",
  [["system", ""], ["class", ' class="dark"'], ["data", ' data-theme="dark"']]
    .flatMap(([id, host]) =>
      ["", "docs", "ui", "book"].flatMap((preset) =>
        ["horizontal", "vertical"].map(
          (direction) =>
            `<section${host}${preset ? ` data-ed-preset="${preset}"` : ""}><p class="ed-prose${direction === "vertical" ? " ed-vertical" : ""}" data-df="${id} ${preset || "none"} ${direction}" style="font-size:16px;margin:0 0 16px;${direction === "vertical" ? "height" : "width"}:320px">${formatEditorialHtml(esc(SOLID_PROSE), { direction })}</p></section>`
        )
      )
    )
    .join("\n") + `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__ready = true;</script>`
);

const LAST_LINE_PROSE = [
  ...ALLOWANCE_PROSE.slice(0, 4),
  "山あいの集落では、春になると用水路の掃除に住民が総出で集まる。冬の間に積もった落ち葉をかき出し、石垣の崩れを直し、水門の具合を確かめる。昼には持ち寄ったおにぎりを広げて、田植えの日取りを相談するのが習わしだ。",
  ...ALLOWANCE_PROSE.slice(6, 10),
  LEVEL_TEXTS.prose,
  LEVEL_TEXTS.numbers,
  "図書館では、年末年始の休館にあわせて本の返却期限を延長します。休館中も入口横の返却ポストは使えますので、読み終えた本はそちらへお返しください。予約した本の受け取りは、開館日の窓口でお願いします。",
].map(esc);
// The end of a paragraph inside, across and right after a tag
LAST_LINE_PROSE.push(
  "閉館の時刻は季節によって変わります。お越しになる前に、館内の案内か図書館のページで<strong>必ずお確かめください</strong>。",
  "貸し出しは一人十冊まで、期間は二週間です。続けて借りたいときは、窓口か電話で<strong>延長の手続き</strong>を。",
  ...CODE_PROSE
);
PAGES["last-pitch.html"] = page(
  "last pitch",
  ["book", "editorial", "magazine"]
    .flatMap((preset) =>
      ["horizontal", "vertical"].flatMap((direction) =>
        [0, 1, 4, 9, 11].map(
          (i) =>
            `<section data-ed-preset="${preset}"><p class="ed-prose${direction === "vertical" ? " ed-vertical" : ""}" data-lp="${preset} ${direction} #${i}" style="font-size:17px">${formatEditorialHtml(LAST_LINE_PROSE[i], { direction })}</p></section>`
        )
      )
    )
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__plain = (p) => { m.unwrapLineFill(p); m.unwrapLastLineSpans(p); }; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__ready = true;</script>`
);
PAGES["last-line.html"] = page(
  "last-line",
  LAST_LINE_PROSE.map((t, i) => `<section data-ed-preset="book"><p class="ed-prose" data-ll="${i}" style="font-size:17px">${formatEditorialHtml(t)}</p></section>`).join("\n") +
    `<section data-ed-preset="book" style="height:46em">${LAST_LINE_PROSE.map((t, i) => `<p class="ed-prose ed-vertical" data-ll="v${i}" style="font-size:17px">${formatEditorialHtml(t, { direction: "vertical" })}</p>`).join("\n")}</section>` +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__unwrap = (p) => { m.unwrapLastLineSpans(p); m.unwrapParagraphBalance(p); }; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__open = (p) => m.measureLineOpenings(p); window.__ready = true;</script>`
);

// Paragraphs whose inner lines are last lines too: broken by hand, or with blocks inside
const hast = (tagName, ...children) => ({
  type: "element",
  tagName,
  properties: {},
  children: children.map((c) => (typeof c === "string" ? { type: "text", value: c } : c)),
});
const hastHtml = (n) => {
  if (n.type === "text") return esc(n.value);
  const inner = (n.children || []).map(hastHtml).join("");
  if (n.type === "root") return inner;
  const attrs = Object.entries(n.properties || {}).map(([k, v]) => ` ${k === "className" ? "class" : k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${[].concat(v).join(" ").replace(/"/g, "&quot;")}"`);
  return `<${n.tagName}${attrs.join("")}>${/^w?br$/.test(n.tagName) ? "" : `${inner}</${n.tagName}>`}`;
};
const ENDS_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" style="vertical-align:-2px"><rect x="1" y="1" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"></rect></svg>';
const endsCases = (direction) => {
  const f = (t) => formatEditorialHtml(t, { direction });
  const cls = direction === "vertical" ? "ed-prose ed-vertical" : "ed-prose";
  const md = (...children) => {
    const tree = { type: "root", children };
    rehypeEditorial({ direction })(tree);
    return hastHtml(tree);
  };
  const address = ["神奈川県横浜市中区海岸通", "電話は平日の9時から17時まで", "くわしいことは窓口でおたずねください。"];
  const kept = (tag, t) => `<${tag} style="white-space:pre-line">${t}</${tag}>`;
  const lines = address.join("\n");
  return {
    ...Object.fromEntries(["span", "strong", "a", "em"].map((tag) => [`newlines in ${tag}`, `<p class="${cls}">${f(kept(tag, lines))}</p>`])),
    "newlines in nested tags": `<p class="${cls}">${f(kept("span", `<strong>${address[0]}\n</strong>${address[1]}\n<a href="#"><b>${address[2]}</b></a>`))}</p>`,
    "newlines in a part": `<p class="${cls}">${f(`${kept("span", `${address[0]}\n${address[1]}\n`)}${address[2]}`)}</p>`,
    "newlines in span, li": `<ul><li class="${cls}">${f(kept("span", lines))}</li></ul>`,
    "newlines in span, td": `<table><tr><td class="${cls}">${f(kept("span", lines))}</td></tr></table>`,
    "newlines in span, div": `<div class="${cls}"><p>${f(kept("span", lines))}</p></div>`,
    "::after": `<p class="${cls}">${f(address.map((t) => `<span class="break-after">${t}</span>`).join(""))}</p>`,
    "::before": `<p class="${cls}">${f(address.map((t, i) => (i ? `<span class="break-before">${t}</span>` : t)).join(""))}</p>`,
    "U+2028": `<p class="${cls}">${f(address.join("\u2028"))}</p>`,
    "p with br": `<p class="${cls}">${f(address.join("<br>"))}</p>`,
    "p with newlines": `<p class="${cls}" style="white-space:pre-line">${f(address.join("\n"))}</p>`,
    "markdown br": md(hast("p", "受け付けは朝の9時からです。", hast("br"), "雨の日は体育館で行います。上履きと飲み物を持って、始まる15分前までに集まってください。", hast("br"), "自転車では来られません。")),
    "markdown nested list": md(
      hast(
        "ul",
        hast("li", "用意する物", hast("ul", hast("li", "軍手とタオル"), hast("li", "雨具の上と下"))),
        hast("li", "出かける前に、次の戸締まりがすんでいるかを確かめてください。鍵は受付の箱へ戻します。", hast("ol", hast("li", "裏口の扉"), hast("li", "倉庫の窓"))),
        hast("li", "名札は返却します")
      )
    ),
    "markdown blockquote": md(hast("blockquote", "急ぐ旅ほど、よく休む。", hast("footer", "山小屋の主人のことば"))),
    "markdown table": md(hast("table", hast("tbody", hast("tr", hast("td", "火曜から土曜", hast("br"), "日曜と祝日"), hast("td", "午前9時から午後7時まで", hast("br"), "午前9時から午後4時まで"))))),
    "ul.ed-prose": `<ul class="${cls}">${["締め切りは3月9日まで", "席は80名分、申し込み順", "雨天のときは中止"].map((t) => `<li>${f(t)}</li>`).join("")}</ul>`,
    "div.ed-prose": `<div class="${cls}">${["はじめの段落。", "次の段落は、もう少しだけ長く書いて二行にします。終わりの行は短くなります。", "これで終わりです。"].map((t) => `<p>${f(t)}</p>`).join("")}</div>`,
    icon: `<p class="${cls}">${f("引っ越しの前に、役所の案内と")}<a href="#">${f("手続きの一覧")}${ENDS_ICON}</a>${f("を見ておいてください。")}</p>`,
  };
};
PAGES["ends.html"] = page(
  "ends",
  ["horizontal", "vertical"]
    .flatMap((direction) =>
      ["editorial", "book"].flatMap((preset) =>
        Object.entries(endsCases(direction)).map(([k, html]) => `<section class="ends ${direction}" data-ed-preset="${preset}" data-en="${direction} ${preset} ${k}">${html}</section>`)
      )
    )
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (el, o) => m.fitProseParagraphs(el, { force: true, ...o }); window.__ready = true;</script>`,
  `<style>.ends{font-size:17px} .ends.vertical{writing-mode:vertical-rl} .ends ul,.ends ol{margin:0;padding-inline-start:1.4em} .ends blockquote{margin:0} .ends table{border-collapse:collapse;inline-size:100%} .ends td{border:1px solid #bbb;padding:4px 8px;vertical-align:top} .break-after::after,.break-before::before{content:"\\A";white-space:pre}</style>`
);

// Table cells: what Markdown makes, and paragraphs and lists inside a cell
const TABLE_ROWS = [
  ["項目", "くわしく"],
  ["申し込み", "ホームページから24時間受け付けています。締め切りは12月10日です。"],
  ["支払い", "クレジットカードか銀行振り込みをお選びください。手数料は220円です。"],
  ["取り消し", "開催日の3日前まで無料です。それ以降は料金の50%をいただきます。"],
];
const TABLE_URL = "https://files.example.com/downloads/annual_report_2031.final.pdf";
const tableCases = (direction) => {
  const f = (t) => formatEditorialHtml(t, { direction });
  const cls = direction === "vertical" ? "ed-prose ed-vertical" : "ed-prose";
  const md = (rows, attrs = {}) => {
    const cells = (r, tag) => hast("tr", ...r.map((c, i) => ({ ...hast(tag, c), properties: { ...attrs[i] } })));
    const tree = { type: "root", children: [hast("table", hast("thead", cells(rows[0], "th")), hast("tbody", ...rows.slice(1).map((r) => cells(r, "td"))))] };
    rehypeEditorial({ direction })(tree);
    return hastHtml(tree);
  };
  const html = (rows, cell) => `<table>${rows.map((r, i) => `<${i ? "tbody" : "thead"}><tr>${r.map(cell).join("")}</tr></${i ? "tbody" : "thead"}>`).join("")}</table>`;
  const own = (attr, inner = "") => html(TABLE_ROWS.slice(1, 2), (c, i) => (inner ? `<td><p class="${cls}${i ? inner : ""}"${i ? attr : ""}>${f(c)}</p></td>` : `<td class="${cls}"${i ? attr : ""}>${f(c)}</td>`));
  return {
    markdown: md(TABLE_ROWS),
    paragraphs: html(TABLE_ROWS, (c) => `<td><p class="${cls}">${f(c.replace("無料", "<em>無料</em>"))}</p></td>`),
    lists: html(TABLE_ROWS, (c) => `<td><ul><li class="${cls}">${f(c)}</li></ul></td>`),
    container: `<div class="ed-container${direction === "vertical" ? " ed-vertical" : ""}">${html(TABLE_ROWS, (c, i) => (i ? `<td><p>${f(c)}</p></td>` : `<td>${f(c)}</td>`))}</div>`,
    link: md([TABLE_ROWS[0], ["資料", TABLE_URL]]),
    right: md(TABLE_ROWS, { 1: { align: "right" } }),
    center: md(TABLE_ROWS, { 1: { align: "center" } }),
    "own justify": own("", "").replace(new RegExp(`<td class="${cls}">(?!.*<td)`), `<td class="${cls} ed-prose-justify">`),
    "own justify, paragraph": own("", " ed-prose-justify"),
    "own char": own(' data-ed-break="char"'),
    "own char, paragraph": own(' data-ed-break="char"', " "),
  };
};
PAGES["tables.html"] = page(
  "tables",
  ["horizontal", "vertical"]
    .flatMap((direction) =>
      ["docs", "book", "magazine", "editorial"].flatMap((preset) =>
        Object.entries(tableCases(direction)).map(([k, html]) => `<section class="tb ${direction}" data-ed-preset="${preset}" data-tb="${direction} ${preset} ${k}">${html}</section>`)
      )
    )
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; m.fitProseParagraphs(document, { force: true }); window.__ready = true;</script>`,
  `<style>.tb{font-size:16px;inline-size:360px;float:left;margin:0 16px 16px 0} .tb.vertical{writing-mode:vertical-rl} .tb table{border-collapse:collapse} .tb :is(td,th){border:1px solid #bbb;padding:6px 10px;font-weight:400;vertical-align:top} .tb ul{margin:0;padding:0;list-style:none}</style>`
).replace('<body class="ed-container">', "<body>");

const DOCS_AUTO_TEXTS = [
  "複数チームで運用するドキュメント基盤やヘルプセンターでは、執筆者ごとに改行位置を手作業で調整することは現実的ではありません。そこでビルド時の静的処理と最小語境界の自動分割を組み合わせます。",
  "このアプリケーションは、スマートフォンのカメラで撮影したレシートを読み取り、カテゴリーごとに支出を自動で集計します。クラウドストレージにバックアップしておけば、機種変更のときもデータをそのまま引き継げます。",
  "データベースのインデックスは、検索を速くする代わりに書き込みを少し遅くします。どの列に付けるかは、実際のクエリーを計測してから決めるのが確実です。PostgreSQLならEXPLAIN ANALYZEで実行計画と所要時間を確かめられます。",
  "会議の議事録は、決まったこと、決まらなかったこと、次に誰が何をするかの三つに分けて書きます。発言をすべて書き起こす必要はありません。終わってから30分以内に共有すると、記憶が新しいうちに誤りを直せます。",
  "古い町並みの残る通りの奥でやっと見つけた小さな喫茶店の黒板に書かれたメニューをながめながら、温かいコーヒーを頼んで窓の外をゆっくりながめた静かな午後だった。",
];
const DOCS_AUTO_CODE_MIXED =
  "See <code>npx tsc --noEmit</code> and <code>EditorialClientHydrator</code>. " + esc(DOCS_AUTO_TEXTS[2]);
const DOCS_AUTO_LATIN_ONLY =
  "Use EditorialClientHydrator with observeProseHakogumi and hydrateOpticalElements when configuring client hydration in technical documentation.";
PAGES["docs-auto.html"] = page(
  "docs auto",
  [
    `<section id="docs-sec" data-ed-preset="docs">` +
      DOCS_AUTO_TEXTS.map((t, i) => `<p class="ed-prose" data-da="docs-${i}" style="width:328px;font-size:16px">${formatEditorialHtml(esc(t))}</p>`).join("\n") +
      `<p class="ed-prose" data-da="code-mixed" style="width:328px;font-size:16px">${formatEditorialHtml(DOCS_AUTO_CODE_MIXED)}</p>` +
      `<p class="ed-prose" data-da="latin-only" style="width:328px;font-size:16px">${formatEditorialHtml(esc(DOCS_AUTO_LATIN_ONLY))}</p>` +
      `<p class="ed-prose" data-da="own-word" data-ed-break="word" style="width:328px;font-size:16px">${formatEditorialHtml(esc(DOCS_AUTO_TEXTS[2]))}</p>` +
      `<div data-ed-break="word"><p class="ed-prose" data-da="parent-word" style="width:328px;font-size:16px">${formatEditorialHtml(esc(DOCS_AUTO_TEXTS[1]))}</p></div>` +
      `<div data-ed-preset="editorial"><p class="ed-prose" data-da="nested-editorial" style="width:328px;font-size:16px">${formatEditorialHtml(esc(DOCS_AUTO_TEXTS[2]))}</p></div>` +
      `<table style="width:328px"><tbody><tr><td class="ed-prose ed-prose-justify" data-da="docs-td">${formatEditorialHtml(esc(DOCS_AUTO_TEXTS[2]))}</td></tr></tbody></table>` +
      `</section>`,
    `<section id="explicit-auto" data-ed-preset="editorial"><p class="ed-prose" data-da="explicit-auto-0" data-ed-break="auto" style="width:328px;font-size:16px">${formatEditorialHtml(esc(DOCS_AUTO_TEXTS[2]))}</p></section>`,
    ...["editorial", "lp", "luxury", "book", "magazine", "ui", "slide", "poster"].map(
      (preset) =>
        `<section data-ed-preset="${preset}">` +
        [1, 2].map((i) => `<p class="ed-prose" data-other="${preset}-${i}" style="width:328px;font-size:16px">${formatEditorialHtml(esc(DOCS_AUTO_TEXTS[i]))}</p>`).join("\n") +
        `</section>`
    ),
  ].join("\n") +
    `<script type="module">
      import * as m from "/web/optical-kerning.mjs";
      await document.fonts.ready;
      const p0 = document.querySelector('[data-da="docs-0"]');
      const cs0 = getComputedStyle(p0);
      window.__beforeFit = { wordBreak: cs0.wordBreak, soft: cs0.getPropertyValue("--ed-soft-wbr").trim(), charOver: cs0.getPropertyValue("--ed-char-over").trim() };
      window.__fit = (root, o) => m.fitProseParagraphs(root || document, o);
      window.__unwrap = (root) => { m.unwrapLastLineSpans(root || document); m.unwrapParagraphBalance(root || document); };
      window.__open = (p) => m.measureLineOpenings(p);
      window.__ready = true;
    </script>`
);

// What surrounds a paragraph, and what stands in it, in forms the fit has no rule for
const GUARD_TEXTS = [
  "図書館の入口は建物の北側にあります。開館は平日の9時から19時まで、土曜と日曜は17時までです。はじめての方は、受付で利用カードを作ってください。",
  "本は1人10冊まで、2週間借りられます。返す日を過ぎると、次の本が借りられません。延長は1回だけ、Webの画面からも申し込めます。",
  "朝の散歩は川ぞいの道を選ぶ。橋を渡ると、古い町の屋根が続き、魚を焼くにおいがどこからか流れてくる。角の豆腐屋はもう店を開けていた。",
];
const guardBoxes = (display, phrases) => phrases.map((t) => `<span style="display:${display}">${t}</span>`).join("");
const GUARD_COLUMNS = {
  // [columns, style of the box with the columns, style of the paragraph, px of border and padding in a column]
  "2 columns": [2, "columns:2"],
  "3 columns": [3, "columns:3"],
  "2 columns, border and padding": [2, "columns:2", "border:10px solid #999;padding:0;padding-inline:12px;box-sizing:border-box", 44],
  "2 columns in the paragraph": [2, "", "columns:2;column-gap:34px"],
};
const GUARD_INLINE = {
  URL: "申し込みは https://example.com/events/2026/winter/entry/form から受け付けます。定員になりしだい締め切ります。",
  "long URL": "くわしくは https://example.com/library/guide/opening-hours/2026/december をご覧ください。開館は平日の9時から19時まで、土曜と日曜は17時までです。",
  "URL and mail": "ブラウザーの設定は https://github.com/example/very-long-repository-name から取れます。更新は月に1回です。困ったときは support@example.co.jp へ送ってください。",
  "file name": "設定は ~/Library/Application Support/example/config.json に保存されます。消すと最初の状態に戻ります。ログは /var/log/example/2026-12-25.log にあります。",
  "inline-block phrases": guardBoxes("inline-block", ["図書館の入口は", "建物の", "北側に", "あります。", "開館は", "平日の", "9時から", "19時まで、", "土曜と", "日曜は", "17時までです。"]),
  "inline-block words": `図書館の入口は${guardBoxes("inline-block", ["建物の北側"])}にあります。開館は${guardBoxes("inline-block", ["平日の9時から"])}19時まで、土曜と日曜は17時までです。はじめての方は、受付で利用カードを作ってください。`,
  "inline-flex": `図書館の入口は${guardBoxes("inline-flex", ["建物の北側"])}にあります。開館は平日の9時から19時まで、土曜と日曜は17時までです。`,
  ruby: "<ruby>図書館<rt>としょかん</rt></ruby>の<ruby>入口<rt>いりぐち</rt></ruby>は建物の<ruby>北側<rt>きたがわ</rt></ruby>にあります。開館は平日の9時から19時まで、<ruby>土曜<rt>どよう</rt></ruby>と日曜は17時までです。",
  "sup and sub": "水は H<sub>2</sub>O、面積は 10m<sup>2</sup>です。図書館の入口は建物の北側にあります。開館は平日の9時から19時まで、土曜と日曜は17時までです。",
  code: "まず <code>git switch -c feature/login</code> で枝を作ります。次に<code>npm install --save-dev playwright</code>を動かし、終わるまで待ちます。",
};
// Long Latin words among Japanese text, as in manuals and notices, and a number longer than a narrow column
const GUARD_LINKS = {
  mail: "予約の変更は reservation-desk@example.co.jp までお知らせください。お返事には2日ほどかかります。急ぎのときは電話でお願いします。",
  "PDF by URL": "申込書は https://www.example.or.jp/files/2026/application-form.pdf にあります。印刷して、名前と住所を書いてから窓口へ出してください。",
  query: "検索の結果は https://shop.example.com/items?category=stationery&sort=price のように、住所の後ろへ条件が付きます。並べ方もここで変わります。",
  path: "書体の設定は /usr/local/share/example/fonts/settings.yaml にまとめてあります。直したあとは、いちど画面を閉じて開き直してください。",
  "log in code": "動きがおかしいときは <code>/var/log/example-server/error.log</code> の終わりの10行を見ます。時刻と番号が書いてあります。",
  "package in code": "はじめに <code>@example/text-layout-tools</code> を入れます。終わったら <code>layout.config.mjs</code> を開き、用紙の大きさを決めます。",
  repository: "見本の一式は github.com/example-studio/vertical-writing-samples にあります。気づいた点は、だれでも書きこめます。",
  "long number": "受付の番号は 1234567890123-20270115-000042 です。お問い合わせのときに、この番号をお伝えください。",
};
// How many of the 112 settings have to stay comparable, a little under the 107, 104 and 90 of today: WebKit cuts more words
const LINKS_WEIGHED = { chromium: 98, firefox: 95, webkit: 80 };
const GUARD_FOLDS = {
  "museum by URL": "展示の一覧は https://collection.example-museum.or.jp/works/2027_spring_list.html で見られます。写真は撮れません。音声の案内は受付で借りられます。",
  "form by mail": "用紙は membership.renewal@office.example.co.jp まで送ってください。届いたら、三日のうちに確かめの返事をします。",
  "backup name": "控えは monthly_backup_photos_and_videos.tar.gz という名前で残します。古いものから順に消えるので、要るものは先に移しておきます。",
};
// The dots of 圏点 say nothing about the lines: a vertical paragraph is set with them as without them
const GUARD_MARKS = {
  north: "図書館の入口は建物の<em>北側</em>にあります。開館は平日の9時から19時まで、土曜と日曜は17時までです。はじめての方は、受付で利用カードを作ってください。",
  "two weeks": "本は1人10冊まで、<em>2週間</em>借りられます。返す日を過ぎると、次の本が借りられません。延長は1回だけ、Webの画面からも申し込めます。",
  medicine: "薬は<em>食事のあと</em>に、水でのんでください。のみ忘れたときは、気づいた時に1回分だけのみます。2回分を<em>まとめて</em>のむことはしないでください。",
};
const GUARD_PARENTS = {
  "grid auto auto": (p, q) => `<div style="display:grid;grid-template-columns:auto auto;gap:8px;inline-size:calc(var(--ic) * 34px)">${p}${q}</div>`,
  "flex": (p, q) => `<div style="display:flex;gap:8px;inline-size:calc(var(--ic) * 34px)">${p}${q}</div>`,
  "table": (p, q) => `<table style="border-collapse:collapse;inline-size:calc(var(--ic) * 34px + 68px)"><tr><td>項目の名前</td><td style="padding:0">${p}</td><td style="padding:0">${q}</td></tr></table>`,
  "fit-content": (p) => `<div style="inline-size:calc(var(--ic) * 17px + 60px)"><div style="inline-size:fit-content;max-inline-size:calc(var(--ic) * 17px)">${p}</div></div>`,
};
PAGES["guards.html"] = page(
  "guards",
  ["horizontal", "vertical"]
    .flatMap((direction) => {
      const p = (t, style = "", options = {}) => `<p class="ed-prose${direction === "vertical" ? " ed-vertical" : ""}" style="font-size:17px;${style}">${formatEditorialHtml(t, { direction, ...options })}</p>`;
      const own = "inline-size:calc(var(--ic) * 17px)";
      const cells = (preset) => [
        ...Object.entries(GUARD_COLUMNS).map(([k, [n, box, style = "", pad = 0]]) => {
          const inline = `inline-size:calc((var(--ic) * 17px + ${pad}px) * ${n} + ${(n - 1) * 34}px)`;
          const text = GUARD_TEXTS.slice(0, n).join("");
          return ["columns", k, box ? `<div style="${box};column-gap:34px;${inline}">${p(text, style)}</div>` : p(text, `${style};${inline}`)];
        }),
        ...Object.entries({ plain: GUARD_TEXTS[0], ...GUARD_INLINE }).map(([k, t]) => ["openings", k, p(t, own)]),
        ...Object.entries(preset === "editorial" ? GUARD_LINKS : {}).map(([k, t]) => ["links", k, p(t, own)]),
        ...Object.entries(GUARD_FOLDS).flatMap(([k, t]) => [true, false].map((linkBreaks) => ["folds", `${linkBreaks ? "with" : "without"} ${k}`, p(t, own, { linkBreaks })])),
        ...Object.entries(direction === "vertical" && preset === "editorial" ? GUARD_MARKS : {}).flatMap(([k, t]) =>
          [true, false].map((em) => ["marks", `${em ? "with" : "without"} ${k}`, p(em ? t : t.replace(/<\/?em>/g, ""), `${own};--ed-em-mark:filled sesame`)])
        ),
        ["openings", "10px border", p(GUARD_TEXTS[0], "border:10px solid #999;box-sizing:content-box;" + own)],
        ...Object.entries(GUARD_PARENTS).map(([k, wrap]) => ["parents", k, wrap(p(GUARD_TEXTS[0]), p(GUARD_TEXTS[1]))]),
      ];
      return ["editorial", "book"].flatMap((preset) =>
        cells(preset).map(([check, k, html]) => `<section class="guard ${direction}" data-ed-preset="${preset}" data-gu="${check}" data-gk="${direction} ${preset} ${k}">${html}</section>`)
      );
    })
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (el, o) => m.fitProseParagraphs(el, { force: true, ...o }); window.__ready = true;</script>`,
  // Each on its own, so that fitting one lays out one
  `<style>.guard{contain:strict;overflow:hidden;font-size:17px;inline-size:1900px;block-size:900px} .guard.vertical{writing-mode:vertical-rl} .guard table{font-size:17px} .guard.bare em{-webkit-text-emphasis:none!important;text-emphasis:none!important;--ed-em-drop:0!important}</style>`
);

// Headings that come to take a line more or fewer once kerned, at some of the widths
const HEADING_TEXTS = [
  "雨の日の図書館で、静かに本を読む。",
  "台所の道具を減らして、「使う」をふやす。",
  "3つの町を歩いて見つけた、小さな本屋",
  "Webで学ぶ、はじめてのデザイン",
];
PAGES["headings.html"] = page(
  "headings",
  ["horizontal", "vertical"]
    .flatMap((direction) => HEADING_TEXTS.map((t, i) => `<h2 class="ed-heading${direction === "vertical" ? " ed-vertical" : ""}" data-hd="${direction} ${i}" style="font-size:32px;margin:0 0 12px">${formatOpticalHeadingHtml(t, { direction, fontSizePx: 32 })}</h2>`))
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__hydrate = (o) => m.hydrateOpticalElements(document, o); window.__ready = true;</script>`
);

// Phrases ending in 、 or 。 with a figure, a bracket or an acronym right after the fold
const HANGING_PROSE = [
  "駅前の店は朝が早い。「焼きたて」の札が出ると、すぐに列ができる。10〜14時は席も埋まるので、早めに行くのがよい。USB-Cの差し込み口もある。",
  "値上げは見送りになった。30％の割引は続く。（税込）の表示も変わらない。「お試し」の期間は、2週間のまま。二〇二六年の春に、あらためて決める。",
  "荷物は軽い。3kgもない。12月の旅なら、これで足りる。「予備」は要らない。<strong>AIの案内に、任せてみる。</strong>0.5泊という、妙な数え方もある。",
  "会は短く終わった。5人が残り、片づけをした。椅子を、20脚ほど運ぶ。机は、「倉庫」へ戻す。鍵は、1本だけ預かる。",
  "新しい棚は前のものより6kg軽くなりました。2段目までなら1人で組み立てられます。板は、8枚あります。",
];
PAGES["hanging.html"] = page(
  "hanging",
  ["book", "luxury"]
    .map((preset) =>
      HANGING_PROSE.map((t, i) => `<section data-ed-preset="${preset}"><p class="ed-prose" data-hg="${preset} ${i}" style="font-size:17px">${formatEditorialHtml(t)}</p></section>`).join("\n") +
      `<section data-ed-preset="${preset}" style="height:46em">${HANGING_PROSE.map((t, i) => `<p class="ed-prose ed-vertical" data-hg="${preset} v${i}" style="font-size:17px">${formatEditorialHtml(t, { direction: "vertical" })}</p>`).join("\n")}</section>`)
    .join("\n") +
    `<script type="module">import * as m from "/web/optical-kerning.mjs"; window.__fit = (o) => m.fitProseParagraphs(document, { force: true, ...o }); window.__open = (p) => m.measureLineOpenings(p); window.__ready = true;</script>`
);

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  if (PAGES[url.slice(1)]) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(PAGES[url.slice(1)]);
  }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end();
  }
  const type = file.endsWith(".css") ? "text/css" : file.endsWith(".mjs") || file.endsWith(".js") ? "text/javascript" : "application/octet-stream";
  res.writeHead(200, { "content-type": type });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---- in-page probes -------------------------------------------------------------------------------------------
const PROBE = `
window.__chars = (root) => {
  const out = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n.parentElement.closest("rt, rp, .ed-sr-only")) continue;
    for (let i = 0; i < n.nodeValue.length; i++) {
      const ch = n.nodeValue[i];
      if (ch === "\\u2060" || ch === "\\u200b") continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
      const rs = r.getClientRects();
      if (!rs.length) continue;
      out.push({ ch, top: rs[0].top, h: rs[0].height });
    }
  }
  return out;
};
window.__lines = (root) => {
  const lines = []; let cur = null;
  for (const c of window.__chars(root)) {
    if (/\\s/.test(c.ch)) { if (cur) cur.text += c.ch; continue; }
    if (!cur || c.top - cur.top > Math.max(4, c.h * 0.45)) { cur = { top: c.top, text: "" }; lines.push(cur); }
    cur.text += c.ch;
  }
  return lines;
};
// The first character drawn twice, on two lines. WebKit does it when a \`normal\` span inside a \`nowrap\` one wraps, and
// when a phrase that fits only with its 。 hanging is followed by a \`nowrap\` box
window.__doubled = (root) => {
  const range = document.createRange();
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    for (let i = 0; i < n.nodeValue.length; i++) {
      if (/[\\s\\u2060\\u200b]/.test(n.nodeValue[i])) continue;
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      if ([...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1).length > 1) return n.nodeValue[i];
    }
  }
  return "";
};
`;
const LINE_START_BAD = "、。，．）」』】〕〉》］｝・：；！？ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々〜℃％‰°′″";

const failures = [];
const fail = (browser, check, msg) => {
  failures.push(`[${browser}] ${check}: ${msg}`);
  console.log(`  ✗ ${check}: ${msg}`);
};
const pass = (check, msg = "") => console.log(`  ✓ ${check}${msg ? ` (${msg})` : ""}`);

const pw = await import("playwright");
for (const name of BROWSERS) {
  console.log(`\n== ${name}`);
  const type = pw[name];
  const launchOpts = name === "chromium" && CHROMIUM_PATH ? { executablePath: CHROMIUM_PATH } : {};
  const browser = await type.launch(launchOpts);
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 2 });
  const tab = await ctx.newPage();
  console.log(`  ${await browser.version()}`);

  // 1. kinsoku sweep
  await tab.goto(`${BASE}/kinsoku.html`);
  await tab.evaluate(() => document.fonts.ready);
  await tab.addScriptTag({ content: PROBE });
  const sweep = await tab.evaluate(
    ({ cases, bad }) => {
      const issues = [];
      for (const c of cases) {
        const p = document.querySelector(`[data-case="${c.id}"] p`);
        for (let ic = 10; ic <= 30; ic += 0.25) {
          p.style.width = ic + "em";
          const lines = window.__lines(p).map((l) => l.text.trim());
          for (let i = 1; i < lines.length; i++) {
            const prev = lines[i - 1], head = lines[i][0], tail = prev[prev.length - 1];
            if (bad.includes(head)) issues.push(`${c.id}@${ic}ic: line starts with ${head} (…${prev.slice(-4)} / ${lines[i].slice(0, 4)})`);
            if ("—…‥".includes(head) && head === tail) issues.push(`${c.id}@${ic}ic: split ${tail}${head}`);
            if (/[0-9]/.test(head) && /[0-9¥$,.:]/.test(tail)) issues.push(`${c.id}@${ic}ic: number split ${tail}|${head}`);
          }
          const flat = lines.join("|");
          for (const pair of c.pairs) {
            const joined = flat.replace(/\|/g, "");
            if (joined.includes(pair) && !flat.includes(pair) && flat.includes(pair[0] + "|" + pair.slice(1))) {
              issues.push(`${c.id}@${ic}ic: pair ${pair} split`);
            }
          }
        }
        p.style.width = "";
      }
      return issues;
    },
    { cases: KINSOKU_CASES, bad: LINE_START_BAD }
  );
  if (sweep.length) fail(name, "kinsoku", `${sweep.length} violations, e.g. ${sweep.slice(0, 3).join("; ")}`);
  else pass("kinsoku", "6 paragraphs × 81 widths");
  await tab.screenshot({ path: path.join(OUT, `${name}-kinsoku.png`), fullPage: true });

  // 2–6. features
  await tab.goto(`${BASE}/features.html`);
  await tab.evaluate(() => document.fonts.ready);
  await tab.addScriptTag({ content: PROBE });
  const f = await tab.evaluate(() => {
    const pitch = (el) => {
      const tops = window.__lines(el).map((l) => l.top);
      const d = tops.slice(1).map((t, i) => t - tops[i]);
      return { min: Math.min(...d), max: Math.max(...d), n: d.length };
    };
    // From the middle of one column to the middle of the next
    const columns = (el) => {
      const at = [];
      const range = document.createRange();
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        for (let i = 0; i < n.nodeValue.length; i++) {
          if (/[\s\u2060\u200b]/.test(n.nodeValue[i])) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const b = range.getBoundingClientRect();
          const x = (b.left + b.right) / 2;
          if (!at.length || at[at.length - 1] - x > b.width * 0.8) at.push(x);
        }
      }
      const d = at.slice(1).map((x, i) => at[i] - x);
      return { min: Math.min(...d), max: Math.max(...d), n: d.length };
    };
    const em = document.querySelector("#em em");
    const ecs = getComputedStyle(em);
    const mark = ecs.textEmphasisStyle || ecs.webkitTextEmphasisStyle || "";
    const measure = document.querySelector("#measure");
    return {
      wj: (document.body.textContent.match(/\u2060/g) || []).length,
      heading: document.querySelector("#heading").textContent,
      emMark: mark,
      emWeight: ecs.fontWeight,
      emPitch: pitch(document.querySelector("#em")),
      emPitchV: columns(document.querySelector("#em-v")),
      rubyPitch: pitch(document.querySelector("#ruby")),
      measurePx: measure.getBoundingClientRect().width,
      fontPx: parseFloat(getComputedStyle(measure).fontSize),
      punctRaw: document.querySelector("#punct-raw").getBoundingClientRect().width,
      punctEngine: document.querySelector("#punct-engine").getBoundingClientRect().width,
    };
  });
  if (f.wj) fail(name, "integrity", `${f.wj} U+2060 in the page text`);
  else pass("integrity: no U+2060");
  if (f.heading !== "和文組版の新しい基準とAI") fail(name, "integrity", `heading textContent is ${JSON.stringify(f.heading)}`);
  else pass("integrity: heading text once");
  // This page runs no script: WebKit sets no marks until one has looked at the font
  if (/sesame|dot|circle/.test(f.emMark) !== (name !== "webkit")) fail(name, "emphasis", `marks without scripts: ${f.emMark}`);
  else pass("emphasis without scripts", f.emMark);
  if (f.emPitch.max - f.emPitch.min > (name === "webkit" ? 0.5 : 1.5)) fail(name, "emphasis", `line pitch ${f.emPitch.min}–${f.emPitch.max}px`);
  else pass("emphasis keeps line pitch", `${f.emPitch.min.toFixed(1)}–${f.emPitch.max.toFixed(1)}px`);
  if (!(f.emPitchV.n > 1) || f.emPitchV.max - f.emPitchV.min > (name === "webkit" ? 0.5 : 1.5)) fail(name, "emphasis", `vertical: line pitch ${f.emPitchV.min}–${f.emPitchV.max}px`);
  else pass("emphasis keeps line pitch, vertical", `${f.emPitchV.min.toFixed(1)}–${f.emPitchV.max.toFixed(1)}px`);
  if (f.rubyPitch.max - f.rubyPitch.min > 1.5) fail(name, "ruby", `line pitch ${f.rubyPitch.min}–${f.rubyPitch.max}px`);
  else pass("ruby keeps line pitch", `${f.rubyPitch.min.toFixed(1)}–${f.rubyPitch.max.toFixed(1)}px`);
  if (Math.abs(f.measurePx - 40 * f.fontPx) > 1) fail(name, "measure", `${f.measurePx}px, expected ${40 * f.fontPx}px (40ic)`);
  else pass("measure 40ic", `${f.measurePx}px`);
  if (f.punctEngine > f.punctRaw + 1) fail(name, "punct", `engine ${f.punctEngine}px wider than plain ${f.punctRaw}px`);
  else pass("punctuation spacing", `engine ${f.punctEngine.toFixed(1)}px, plain ${f.punctRaw.toFixed(1)}px`);
  await tab.screenshot({ path: path.join(OUT, `${name}-features.png`), fullPage: true });

  // 3. emphasis, by preset
  await tab.goto(`${BASE}/emphasis.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const eg = await tab.evaluate((webkit) => {
    const out = { issues: [], total: 0, dotted: 0 };
    const range = document.createRange();
    // Where every character of a paragraph stands, and the centre of each line from those outside the emphasis
    const read = (el, vertical) => {
      const box = el.getBoundingClientRect();
      const places = [];
      const lines = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        for (let i = 0; i < n.nodeValue.length; i++) {
          if (!/[ぁ-んァ-ヶ一-龠]/.test(n.nodeValue[i])) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const b = range.getBoundingClientRect();
          const at = vertical ? box.right - (b.left + b.right) / 2 : (b.top + b.bottom) / 2 - box.top;
          places.push([at, vertical ? b.top - box.top : b.left - box.left]);
          if (n.parentElement.closest("em, [data-word]")) continue;
          if (!lines.length || at - lines[lines.length - 1] > (vertical ? b.width : b.height) * 0.6) lines.push(at);
        }
      }
      const steps = lines.slice(1).map((x, i) => x - lines[i]);
      return { places, spread: Math.max(...steps) - Math.min(...steps), lines: lines.length };
    };
    const markOf = (el) => {
      const cs = getComputedStyle(el);
      return cs.textEmphasisStyle || cs.webkitTextEmphasisStyle || "none";
    };
    // How far the first font of the list reaches above the baseline
    const tall = (el) => {
      const probe = document.createElement("div");
      probe.style.cssText = `position:absolute;visibility:hidden;writing-mode:horizontal-tb;line-height:normal;font:100px ${getComputedStyle(el).fontFamily}`;
      probe.innerHTML = '<span>国</span><i style="display:inline-block"></i>';
      document.body.appendChild(probe);
      const up = (probe.lastChild.getBoundingClientRect().bottom - probe.firstChild.getBoundingClientRect().top) / 100;
      probe.remove();
      return up;
    };
    const check = (when) => {
      for (const sec of document.querySelectorAll("[data-em]")) {
        const [, key, direction] = sec.dataset.em.match(/^(.*) (\w+)$/);
        const vertical = direction === "vertical";
        const reading = /^(no preset|editorial|magazine|book|luxury|tall font|own tight|own loose)$/.test(key);
        for (const el of sec.querySelectorAll('[data-as="em"]')) {
          const heading = el.classList.contains("ed-heading");
          const id = `${when} ${key} ${direction} ${el.className.split(" ")[0]}`;
          const em = el.querySelector("em");
          const mark = markOf(em);
          const dotted = mark !== "none";
          const cs = getComputedStyle(em);
          const own = getComputedStyle(el);
          const leading = parseFloat(own.lineHeight) / parseFloat(own.fontSize);
          let want = heading ? key === "asked for headings" : reading || /^asked(, tall font)?$/.test(key);
          if (reading && want) {
            // A line height in the `style` of the paragraph: no dots until the script has seen it
            if (leading < 1.749 || (when === "before" && key.startsWith("own"))) want = false;
            if (webkit) {
              const up = tall(el);
              if (when === "before" || up > 1.05) want = false;
              // In between, whether the dots stand nearer to their own word decides
              else if (up > 0.95 || leading < 1.8) want = dotted;
            }
          }
          out.total++;
          if (dotted) out.dotted++;
          if (dotted !== want) out.issues.push(`${id}: ${mark}`);
          if (dotted && /^asked/.test(key) && !/dot/.test(mark)) out.issues.push(`${id}: ${mark} for a filled dot`);
          if (cs.fontStyle !== "normal") out.issues.push(`${id}: ${cs.fontStyle}`);
          const weight = key === "bold" ? "700" : own.fontWeight;
          if (cs.fontWeight !== weight) out.issues.push(`${id}: weight ${cs.fontWeight}, not ${weight}`);
          // Asked for between lines set tight: the room there is the author's to give
          if (dotted && want && leading < 1.749) continue;
          const a = read(el, vertical);
          const b = read(el.nextElementSibling, vertical);
          if (a.lines < 2) out.issues.push(`${id}: ${a.lines} line`);
          if (!heading && a.spread > (webkit ? 0.5 : 1.5)) out.issues.push(`${id}: line pitch varies by ${a.spread.toFixed(2)}px`);
          const off = Math.max(...a.places.map((p, i) => Math.max(Math.abs(p[0] - b.places[i][0]), Math.abs(p[1] - b.places[i][1]))));
          if (key !== "bold" && off > (dotted ? 1.5 : 0.1)) out.issues.push(`${id}: ${off.toFixed(2)}px from the text without em`);
        }
      }
    };
    check("before");
    window.__fit();
    check("after");
    return out;
  }, name === "webkit");
  await tab.screenshot({ path: path.join(OUT, `${name}-emphasis.png`) });
  if (eg.issues.length) fail(name, "emphasis", `${eg.issues.length} of ${eg.total}, e.g. ${eg.issues.slice(0, 6).join("; ")}`);
  else pass("emphasis by preset", `${eg.dotted} of ${eg.total} words marked, the others set as without em`);

  // 8–9. justify + words
  await tab.setViewportSize({ width: 1000, height: 1400 });
  await tab.goto(`${BASE}/justify.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const jr = await tab.evaluate(({ words, seams }) => {
    const issues = [];
    const wordIssues = [];
    let seamBreaks = 0;
    let lines = 0;
    let worst = 0;
    let keptAki = 0;
    const measure = (p, vertical) => {
      const cs = getComputedStyle(p);
      const box = p.getBoundingClientRect();
      const edge = vertical ? box.bottom - parseFloat(cs.paddingBottom) : box.right - parseFloat(cs.paddingRight);
      const r = document.createRange();
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const chars = [];
      let n;
      while ((n = w.nextNode())) {
        if (n.parentElement.closest("rt, rp, .ed-sr-only")) continue;
        let i = 0;
        for (const ch of n.nodeValue) {
          if (!/[\s\u2060\u200b]/.test(ch)) {
            r.setStart(n, i); r.setEnd(n, i + ch.length);
            const b = r.getClientRects()[0];
            if (b) chars.push({ ch, lo: vertical ? b.left : b.top, hi: vertical ? b.right : b.bottom, end: vertical ? b.bottom : b.right, asEnd: Boolean(n.parentElement.closest(".ed-as-e:not([data-ed-as-edge])")) });
          }
          i += ch.length;
        }
      }
      const ls = [];
      for (const c of chars) {
        const L = ls[ls.length - 1];
        if (L && c.lo < L.hi - 2 && c.hi > L.lo + 2) { L.text += c.ch; L.end = Math.max(L.end, c.end); L.lo = Math.min(L.lo, c.lo); L.hi = Math.max(L.hi, c.hi); L.asEnd = c.asEnd; }
        else ls.push({ text: c.ch, end: c.end, lo: c.lo, hi: c.hi, asEnd: c.asEnd });
      }
      return { edge, ls, fs: parseFloat(cs.fontSize) };
    };
    const ps = [...document.querySelectorAll("[data-j]")];
    const pv = document.querySelector("[data-jv]");
    for (let ic = 14; ic <= 40; ic += 2) {
      ps.forEach((p) => (p.style.width = ic + "em"));
      pv.style.height = Math.min(ic, 24) + "em";
      window.__fit();
      for (const [p, vertical] of [...ps.map((x) => [x, false]), [pv, true]]) {
        const { edge, ls, fs } = measure(p, vertical);
        // Below 16ic a Latin-heavy line can have too few Japanese gaps to fill within 1em each (as native justify)
        if (ic >= 16) ls.slice(0, -1).forEach((L) => {
          lines++;
          const d = Math.abs(edge - L.end);
          // A line that ends before Latin keeps its 1/8 em 和欧アキ when dropping it would pull the next word up
          if (d > 1 && L.asEnd && d <= fs * 0.13) { keptAki++; return; }
          worst = Math.max(worst, d);
          if (d > 1) issues.push(`${vertical ? "V" : "H"}@${ic}ic ${d.toFixed(1)}px …${L.text.slice(-6)}`);
        });
        const flat = ls.map((L) => L.text).join("|");
        const foldOn = p.querySelector('wbr[data-ed-inner="on"]') !== null;
        for (const wd of words) {
          for (let k = 1; k < wd.length; k++) {
            if (!flat.includes(wd.slice(0, k) + "|" + wd.slice(k))) continue;
            if (foldOn && seams[wd].includes(k)) seamBreaks++;
            else wordIssues.push(`${vertical ? "V" : "H"}@${ic}ic ${wd.slice(0, k)}／${wd.slice(k)}`);
          }
        }
      }
      // A fold inside a word is on only where whole words leave a line open past 0.3em, and only if it closes it. With
      // `allowReflow: false` it leaves the line count as it is; by the default whole words may save a line and still open
      // one past 0.3em, so there the paragraph is only held to the lines it was served with
      const opened = (p) => {
        // The opening against the natural width of the text: what the fit offset adds between the characters counts
        const o = window.__open(p);
        return { ...o, maxOpeningEm: o.maxOpeningEm + Math.max(0, parseFloat(p.style.getPropertyValue("--ed-fit-offset")) || 0) };
      };
      window.__fit({ allowReflow: false, innerFolds: false });
      const served = new Map([...ps, pv].map((p) => [p, opened(p).lines.length]));
      for (const mode of [{}, { allowReflow: false }]) {
        window.__fit(mode);
        const folded = [...ps, pv].filter((p) => p.querySelector('wbr[data-ed-inner="on"]'));
        if (!folded.length) continue;
        const fitted = folded.map(opened);
        window.__fit({ ...mode, innerFolds: false });
        folded.forEach((p, i) => {
          const whole = opened(p);
          const tag = `${p === pv ? "V" : "H"}@${ic}ic${mode.allowReflow === false ? " (allowReflow: false)" : ""}`;
          if (p.querySelector('wbr[data-ed-inner="on"]')) wordIssues.push(`${tag} innerFolds: false left a fold on`);
          if (!(whole.maxOpeningEm > 0.3 - 1e-3)) wordIssues.push(`${tag} a word was split although whole words open only ${whole.maxOpeningEm}em`);
          if (!(fitted[i].maxOpeningEm < whole.maxOpeningEm)) wordIssues.push(`${tag} a word was split for no gain (${whole.maxOpeningEm}em -> ${fitted[i].maxOpeningEm}em)`);
          const was = mode.allowReflow === false ? whole.lines.length : served.get(p);
          if (mode.allowReflow === false ? fitted[i].lines.length !== was : fitted[i].lines.length > was) wordIssues.push(`${tag} a split word changed the line count (${was} -> ${fitted[i].lines.length})`);
        });
      }
    }
    return { issues, wordIssues, seamBreaks, lines, worst, keptAki };
  }, { words: JUSTIFY_WORDS, seams: JUSTIFY_SEAMS });
  if (jr.issues.length) fail(name, "justify", `${jr.issues.length} of ${jr.lines} lines miss the edge, e.g. ${jr.issues.slice(0, 3).join("; ")}`);
  else pass("justify", `${jr.lines} lines, worst ${jr.worst.toFixed(2)}px; ${jr.keptAki} kept a 1/8em 和欧アキ at the line end`);
  if (jr.wordIssues.length) fail(name, "words", `${jr.wordIssues.length} breaks inside a word, e.g. ${jr.wordIssues.slice(0, 3).join("; ")}`);
  else pass("words", `no break inside a word at 14–40ic${jr.seamBreaks ? `, except ${jr.seamBreaks} at a seam (置き／換えます) where whole words opened a line past 0.3em` : ""}`);
  await tab.screenshot({ path: path.join(OUT, `${name}-justify.png`), fullPage: true });

  // 10. levels: 改行の3段 at 20 characters per line
  await tab.setViewportSize({ width: 1000, height: 1400 });
  await tab.goto(`${BASE}/levels.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  await tab.addScriptTag({ content: PROBE });
  const lv = await tab.evaluate(({ groups, wordList, bad }) => {
    const issues = [];
    const stats = {};
    for (const p of document.querySelectorAll("[data-lv], [data-seam]")) {
      const cs = getComputedStyle(p);
      p.style.width = (20 * (parseFloat(cs.fontSize) + (parseFloat(cs.letterSpacing) || 0)) + 0.5).toFixed(2) + "px";
    }
    // Inner folds (a word split at its seam): first every word whole, then the default fit, to compare the two
    const everyP = [...document.querySelectorAll("[data-lv], [data-seam]")];
    const tagOf = (p) => p.dataset.lv || `${p.dataset.seam}-seam`;
    const onFolds = (p) => [...p.querySelectorAll('wbr[data-ed-inner="on"]')].map((w) => {
      const r = document.createRange();
      r.setStart(p, 0);
      r.setEndBefore(w);
      const at = r.toString().length;
      return p.textContent.slice(at - 3, at) + "／" + p.textContent.slice(at, at + 3);
    });
    const snap = (p) => ({ open: window.__open(p), lines: window.__lines(p).map((l) => l.text.trim()), on: onFolds(p), height: p.getBoundingClientRect().height });
    if (!document.querySelector("wbr[data-ed-inner]")) issues.push("the markup carries no inner fold");
    if (everyP.some((p) => onFolds(p).length)) issues.push("an inner fold is on before the fitter ran");
    window.__fit({ innerFolds: false });
    const whole = everyP.map(snap);
    window.__fit();
    const seam = {};
    everyP.forEach((p, i) => {
      const id = tagOf(p);
      const w = whole[i];
      const f = snap(p);
      if (w.on.length) issues.push(`${id}: innerFolds: false left a fold on`);
      if (Math.abs(f.height - w.height) > 0.5) issues.push(`${id}: a split word changed the height`);
      if (f.on.length) {
        if (!id.startsWith("editorial")) issues.push(`${id}: a word was split outside web body text (${f.on.join(" ")})`);
        if (!(w.open.maxOpeningEm > 0.3 - 1e-3)) issues.push(`${id}: a word was split although whole words open only ${w.open.maxOpeningEm}em`);
        if (!(f.open.maxOpeningEm < w.open.maxOpeningEm)) issues.push(`${id}: a word was split for no gain (${w.open.maxOpeningEm}em -> ${f.open.maxOpeningEm}em)`);
        if (f.lines.length !== w.lines.length) issues.push(`${id}: a split word changed the line count (${w.lines.length} -> ${f.lines.length})`);
      } else if (f.lines.join("|") !== w.lines.join("|")) {
        issues.push(`${id}: lines differ from the whole-word setting although no fold is on`);
      }
      if (p.dataset.seam) seam[p.dataset.seam] = { whole: Number(w.open.maxOpeningEm.toFixed(3)), fitted: Number(f.open.maxOpeningEm.toFixed(3)), on: f.on, lines: f.lines };
    });
    {
      // The seam paragraph: groups and kinsoku hold at every level, and a book page stays within 四分
      for (const [preset, r] of Object.entries(seam)) {
        const flat = r.lines.join("|");
        for (let i = 1; i < r.lines.length; i++) if (bad.includes(r.lines[i][0])) issues.push(`${preset}-seam: line starts with ${r.lines[i][0]}`);
        // A figure binds to the one counter ideograph after it (`2週`); `2週／間` is an ordinary character-level break
        for (const g of ["30万円", "2週", "120件", "8割", "Quote", "Simulator", "Google", "Sheets", "Slack", "kintone", "XBR"]) if (!flat.includes(g)) issues.push(`${preset}-seam: ${g} split`);
        if (preset !== "book" && !flat.includes("2週間")) issues.push(`${preset}-seam: 2週／間`);
        if (preset !== "book") for (const wd of ["フォーム", "ください", "その場で", "金額", "導入", "最短", "費用", "見積もり", "自動化", "あります"]) {
          for (let k = 1; k < wd.length; k++) if (flat.includes(wd.slice(0, k) + "|" + wd.slice(k))) issues.push(`${preset}-seam: ${wd.slice(0, k)}／${wd.slice(k)}`);
        }
        // The one seam this text has in reach is `お問い／合わせ`: never `問／い`, `合／わせ`, or inside the first `問い合わせ`
        if (preset !== "book") for (const badSplit of ["お|問い", "お問|い", "合|わせ", "合わ|せ", "問|い合わせ", "問い|合わせフォーム", "置|き", "置き換|え"]) if (flat.includes(badSplit)) issues.push(`${preset}-seam: ${badSplit.replace("|", "／")}`);
      }
      // A dormant inner fold gives no break: a line ends at a seam only where the fitter turned that fold on
      for (const preset of ["editorial", "ui"]) {
        if (!seam[preset]) continue;
        const atSeam = (seam[preset].lines.join("|").match(/問い\|合わせ|置き\|換え/g) || []).length;
        if (atSeam !== seam[preset].on.length) issues.push(`${preset}-seam: ${atSeam} line(s) end at a seam, ${seam[preset].on.length} fold(s) on`);
      }
      if (seam.book && seam.book.fitted > 0.25 + 1e-6) issues.push(`book-seam: opens ${seam.book.fitted}em, more than 四分`);
      if (seam.editorial && seam.editorial.on.some((t) => !["お問い／合わせ", "置き／換えま"].includes(t))) issues.push(`editorial-seam: unexpected fold ${seam.editorial.on.join(" ")}`);
    }
    for (const p of document.querySelectorAll("[data-lv]")) {
      const id = p.dataset.lv;
      const level = id.split("-")[0];
      const cs = getComputedStyle(p);
      const lines = window.__lines(p).map((l) => l.text.trim());
      const flat = lines.join("|");
      const joined = lines.join("");
      const open = window.__open(p);
      stats[id] = open ? Number(open.maxOpeningEm.toFixed(3)) : null;
      for (let i = 1; i < lines.length; i++) if (bad.includes(lines[i][0])) issues.push(`${id}: line starts with ${lines[i][0]} (…${lines[i - 1].slice(-4)} / ${lines[i].slice(0, 4)})`);
      for (const g of groups) {
        if (joined.includes(g) && !flat.includes(g)) issues.push(`${id}: group ${g} split`);
      }
      if (level === "book") {
        if (cs.wordBreak !== "normal") issues.push(`${id}: word-break is ${cs.wordBreak}, expected normal`);
        if (!open || open.maxOpeningEm > 0.25 + 1e-6) issues.push(`${id}: opens ${open && open.maxOpeningEm}em, more than 四分`);
      } else {
        if (cs.wordBreak !== "keep-all") issues.push(`${id}: word-break is ${cs.wordBreak}, expected keep-all`);
        for (const wd of wordList) {
          for (let k = 1; k < wd.length; k++) if (flat.includes(wd.slice(0, k) + "|" + wd.slice(k))) issues.push(`${id}: ${wd.slice(0, k)}／${wd.slice(k)}`);
        }
      }
      if (level === "editorial") {
        if (!open || open.maxOpeningEm > 0.3 + 1e-6) issues.push(`${id}: opens ${open && open.maxOpeningEm}em, more than 0.3em`);
        if (cs.getPropertyValue("--ed-soft-wbr").trim() !== "inline") issues.push(`${id}: soft folds are not live`);
      }
      if (level === "ui") {
        const align = cs.textAlign;
        if (align === "justify") issues.push(`${id}: UI text is justified`);
        // Dormant folds give no break: a particle never starts a line after a content word
        for (const pair of ["読みやすさ|は", "会議室|で", "参加費|は", "懇親会|は", "説明会|は", "基準|は"]) if (flat.includes(pair)) issues.push(`${id}: dormant fold broke ${pair}`);
      }
    }
    return { issues, stats, seam };
  }, { groups: LEVEL_GROUPS, wordList: LEVEL_WORDS, bad: LINE_START_BAD });
  const es = lv.seam.editorial || { whole: NaN, fitted: NaN, on: [] };
  const seamNote = es.on.length ? `${es.whole}em with whole words, ${es.fitted}em split at ${es.on.join(" ")}` : `${es.fitted}em, no word split`;
  if (lv.issues.length) fail(name, "levels", `${lv.issues.length} issue(s), e.g. ${lv.issues.slice(0, 4).join("; ")}`);
  else pass("levels", `20ic; widest opening book ${Math.max(lv.stats["book-prose"], lv.stats["book-numbers"])}em, web ${Math.max(lv.stats["editorial-prose"], lv.stats["editorial-numbers"])}em; a paragraph whole words cannot fit: ${seamNote}`);
  await tab.screenshot({ path: path.join(OUT, `${name}-levels.png`), fullPage: true });

  // 11. vertical figures
  await tab.goto(`${BASE}/vfigures.html`);
  await tab.evaluate(() => document.fonts.ready);
  const vf = await tab.evaluate(() => {
    const issues = [];
    for (const p of document.querySelectorAll("[data-vf]")) {
      const preset = p.dataset.vf;
      const fs = parseFloat(getComputedStyle(p).fontSize);
      if (p.textContent.replace(/\s/g, "").indexOf("10:30〜18:00") < 0 || !p.textContent.includes("2026年")) issues.push(`${preset}: source figures changed`);
      const spans = [...p.querySelectorAll(".ed-latin, .ed-tcy")];
      const find = (t) => spans.find((el) => el.textContent === t);
      for (const g of ["10:30", "18:00", "14:00", "¥12,800"]) {
        const el = find(g);
        if (!el || el.classList.contains("ed-tcy")) { issues.push(`${preset}: ${g} is not one sideways group`); continue; }
        const r = el.getBoundingClientRect();
        // One run lying along the line: longer than it is wide, and on a single line
        if (!(r.height > r.width && r.width < fs * 1.6)) issues.push(`${preset}: ${g} box ${r.width.toFixed(0)}×${r.height.toFixed(0)}px is not a sideways run`);
      }
      for (const t of ["12", "4"]) {
        const el = find(t);
        if (!el || !el.classList.contains("ed-tcy")) issues.push(`${preset}: ${t} is not 縦中横`);
      }
      const year = find("2026");
      if (!year || !year.classList.contains("ed-vnum")) { issues.push(`${preset}: 2026 is not marked as a long number`); continue; }
      const yr = year.getBoundingClientRect();
      const orient = getComputedStyle(year).textOrientation;
      if (preset === "book") {
        if (orient !== "upright") issues.push(`book: 2026 text-orientation is ${orient}`);
        if (yr.height < fs * 3.6) issues.push(`book: 2026 is ${(yr.height / fs).toFixed(2)}em tall, expected one em per digit`);
      } else {
        if (orient === "upright") issues.push(`${preset}: 2026 stands upright outside the book standard`);
        if (yr.height > fs * 3.2) issues.push(`${preset}: 2026 is ${(yr.height / fs).toFixed(2)}em tall, expected a sideways run`);
      }
    }
    return issues;
  });
  if (vf.length) fail(name, "vfigures", `${vf.length} issue(s), e.g. ${vf.slice(0, 4).join("; ")}`);
  else pass("vfigures", "groups sideways, 1–2 digits 縦中横, 2026 upright in book only");
  await tab.screenshot({ path: path.join(OUT, `${name}-vfigures.png`), fullPage: true });

  await tab.goto(`${BASE}/vgroups.html`);
  await tab.evaluate(() => document.fonts.ready);
  const vg = await tab.evaluate((groups) => {
    const issues = new Set();
    for (const p of document.querySelectorAll("[data-vg]")) {
      const fs = parseFloat(getComputedStyle(p).fontSize);
      for (let ic = 10; ic <= 24; ic++) {
        p.style.height = ic + "em";
        for (const g of groups) {
          const el = [...p.querySelectorAll(".ed-latin")].find((x) => x.textContent === g);
          if (!el) { issues.add(`${p.dataset.vg}: ${g} is not one group`); continue; }
          if (getComputedStyle(el).textOrientation === "upright") issues.add(`${p.dataset.vg}: ${g} stands upright`);
          if (el.getClientRects().length !== 1) issues.add(`${p.dataset.vg}: ${g} spans two columns at ${ic}em`);
          const r = el.getBoundingClientRect();
          if (!(r.width < fs * 1.6 && r.height > r.width)) issues.add(`${p.dataset.vg}: ${g} box ${r.width.toFixed(0)}×${r.height.toFixed(0)}px is not a sideways run`);
        }
      }
    }
    return [...issues];
  }, VGROUP_GROUPS);
  if (vg.length) fail(name, "vfigures", `${vg.length} issue(s), e.g. ${vg.slice(0, 6).join("; ")}`);
  else pass("vfigures: joined figures", `${VGROUP_GROUPS.length} kinds, whole and sideways at 10 presets × 15 column heights`);
  await tab.screenshot({ path: path.join(OUT, `${name}-vgroups.png`), fullPage: true });

  // 12. dark backgrounds
  const opened = async (scheme) => {
    await tab.emulateMedia({ colorScheme: scheme });
    await tab.goto(`${BASE}/dark.html`);
    return tab.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll("p[id]")].map((p) => {
          const caps = p.querySelector(".ed-caps");
          const em = (el) => parseFloat(getComputedStyle(el).letterSpacing) / parseFloat(getComputedStyle(el).fontSize);
          return [p.id.slice(5), { body: em(p) - 0.012, caps: em(caps) - 0.045 }];
        })
      )
    );
  };
  for (const [scheme, base] of [["light", 0], ["dark", 0.016]]) {
    const got = await opened(scheme);
    const off = Object.entries(got).filter(([id, v]) => {
      const want = id === "none" ? base : 0.018;
      return Math.abs(v.body - want) > 0.001 || Math.abs(v.caps - want) > 0.001;
    });
    if (off.length) fail(name, "dark", `${scheme} system setting: ${JSON.stringify(Object.fromEntries(off))}`);
    else pass(`dark: body and capitals open together (${scheme} system setting)`);
  }
  await tab.emulateMedia({ colorScheme: "light" });

  // 13. verbatim
  await tab.goto(`${BASE}/verbatim.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const vb = await tab.evaluate(() => {
    const out = { inside: [], left: [], widened: 0 };
    for (const giveUp of [false, true]) {
      document.body.classList.toggle("give-up", giveUp);
      for (let ic = 10; ic <= 40; ic += 0.5) {
        document.querySelectorAll("p").forEach((p) => (p.style.width = ic + "em"));
        window.__fit();
        for (const host of document.querySelectorAll("code, kbd")) {
          if (host.querySelector("[data-ed-line-fill]")) out.inside.push(`${ic}ic ${host.outerHTML}`);
        }
        for (const sp of document.querySelectorAll("span[data-ed-line-fill]")) {
          if (sp.style.wordSpacing) out.widened++;
          else if (!sp.style.letterSpacing) out.left.push(`${ic}ic ${sp.outerHTML}`);
        }
      }
    }
    return out;
  });
  if (vb.inside.length) fail(name, "verbatim", `${vb.inside.length} fills inside code, e.g. ${vb.inside[0]}`);
  else pass("verbatim: spaces in code and kbd untouched", `${vb.widened} word spaces widened elsewhere`);
  if (vb.left.length) fail(name, "verbatim", `${vb.left.length} empty spans left after giving up, e.g. ${vb.left[0]}`);
  else pass("verbatim: a line the fill gives up on is restored");

  // 14. allowance
  await tab.setViewportSize({ width: 1000, height: 1400 });
  await tab.goto(`${BASE}/allowance.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const al = await tab.evaluate(() => {
    const JA = /[\u2e80-\u2fdf\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff01-\uff60]/;
    const PUNCT = /[\s、。，．！？」』）〉》]/;
    const out = { issues: [], within: 0, total: 0, worst: 0, moved: [] };
    const all = [...document.querySelectorAll("[data-al]")];
    const range = document.createRange();
    // Every character with its place, and the number of characters before each fold
    const read = (p) => {
      const chars = [];
      const folds = new Set();
      const w = document.createTreeWalker(p, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        if (n.nodeType === 1) {
          if (n.tagName === "WBR") folds.add(chars.length);
          continue;
        }
        for (let i = 0; i < n.nodeValue.length; i++) {
          if (/[\u2060\u200b]/.test(n.nodeValue[i])) continue;
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const b = range.getBoundingClientRect();
          const code = !!n.parentElement.closest("code");
          chars.push({ ch: n.nodeValue[i], a: b.left, z: b.right, y: (b.top + b.bottom) / 2, code });
          if (code && n.nodeValue[i] === " ") folds.add(chars.length);
        }
      }
      return { chars, folds };
    };
    const starts = (p, fs) => {
      const at = [0];
      const { chars } = read(p);
      let last = chars[0];
      chars.forEach((c, i) => {
        if (/\s/.test(c.ch)) return;
        if (c.y - last.y > fs * 0.9) at.push(i);
        last = c;
      });
      return at;
    };
    // How far the characters i..j-1 have to open to fill `width`: what they leave free, over the places that open
    // (on both sides of a Japanese character and at a word space, not at the line edges)
    const opening = (cs, i, j, width, fs) => {
      while (j > i && /\s/.test(cs[j - 1].ch)) j--;
      while (i < j && /\s/.test(cs[i].ch)) i++;
      let gaps = 0;
      let open = true;
      for (let k = i; k < j; k++) {
        const ja = JA.test(cs[k].ch);
        if (ja) gaps += open ? 1 : 2;
        else if (/\s/.test(cs[k].ch) && !cs[k].code) gaps++;
        open = ja || (/\s/.test(cs[k].ch) && !cs[k].code);
      }
      const free = width - (cs[j - 1].z - cs[i].a);
      return { free, em: free / Math.max(1, gaps - (open ? 1 : 0)) / fs };
    };
    // The least a paragraph's widest line has to open, over every choice of `lines` lines at the folds that leaves four
    // characters or more on the last one
    const reach = ({ chars, folds }, width, fs, lines) => {
      const n = chars.length;
      const at = [...folds].filter((k) => k > 0 && k < n).sort((a, b) => a - b).concat(n);
      const from = [0, ...at.slice(0, -1)];
      let best = new Map();
      for (const i of from) {
        const core = chars.slice(i).filter((c) => !PUNCT.test(c.ch)).length;
        if (core >= 4 && opening(chars, i, n, width, fs).free >= 0) best.set(i, 0);
      }
      for (let k = 2; k <= lines; k++) {
        const next = new Map();
        for (const i of from) {
          let v = Infinity;
          for (const j of at) {
            if (j <= i || j === n) continue;
            const o = opening(chars, i, j, width, fs);
            if (o.free < 0) break;
            if (best.has(j)) v = Math.min(v, Math.max(o.em, best.get(j)));
          }
          if (v < Infinity) next.set(i, v);
        }
        best = next;
      }
      return best.has(0) ? best.get(0) : Infinity;
    };
    const px = all.map((p) => parseFloat(getComputedStyle(p).fontSize));
    const cell = all.map((p, i) => px[i] + (parseFloat(getComputedStyle(p).letterSpacing) || 0));
    const served = all.map((p) => {
      p.style.width = "max-content";
      p.style.whiteSpace = "nowrap";
      p.style.textAlign = "start";
      const r = read(p);
      p.style.whiteSpace = "";
      p.style.textAlign = "";
      return r;
    });
    // Once with the lines kept as many as served, once by the default, where a paragraph may come out a line shorter
    for (const still of [true, false]) for (const ic of [18, 19, 20, 21, 22, 23, 24, 28, 36]) {
      all.forEach((p, i) => {
        p.innerHTML = window.__src[i];
        p.style.removeProperty("--ed-fit-offset");
        p.style.width = (ic * cell[i] + 0.5).toFixed(2) + "px";
      });
      const plain = all.map((p, i) => ({ at: starts(p, px[i]), height: p.getBoundingClientRect().height }));
      window.__fit(still ? { allowReflow: false } : {});
      all.forEach((p, i) => {
        const { chars } = served[i];
        const width = p.clientWidth;
        const widest = (at) => Math.max(0, ...at.slice(0, -1).map((a, k) => opening(chars, a, at[k + 1], width, px[i]).em));
        const at = starts(p, px[i]);
        const got = widest(at);
        const tag = `${p.dataset.al}@${ic}ic${still ? " (allowReflow: false)" : ""}`;
        // A line with `<code>` is a fraction of a pixel taller; layout shifts count from 3px
        const longer = p.getBoundingClientRect().height - plain[i].height;
        if ((still ? Math.abs(longer) : longer) > (p.querySelector("code") ? 2.9 : 0.5)) out.moved.push(tag);
        if (tag.startsWith("tight")) return;
        out.total++;
        if (got <= 0.3) {
          out.within++;
          return;
        }
        const was = widest(plain[i].at);
        const least = reach(served[i], width, px[i], at.length);
        out.worst = Math.max(out.worst, got);
        // 0.003em of room: the plain setting and the justified one round to pixels differently
        if (got > (least <= 0.297 ? 0.303 : Math.max(0.3, least) + 0.03)) out.issues.push(`${tag} opens ${got.toFixed(3)}em, ${least.toFixed(3)}em is in reach`);
        if (got > was + 0.005) out.issues.push(`${tag} opens ${got.toFixed(3)}em, ${was.toFixed(3)}em as served`);
      });
    }
    return out;
  });
  if (al.issues.length) fail(name, "allowance", `${al.issues.length} issue(s) in ${al.total} settings, e.g. ${al.issues.slice(0, 6).join("; ")}`);
  else pass("allowance", `${al.within} of ${al.total} settings within 0.3em, the others as close as their folds allow (widest ${al.worst.toFixed(3)}em)`);
  if (al.moved.length) fail(name, "allowance", `${al.moved.length} paragraphs changed height or grew, e.g. ${al.moved[0]}`);
  else pass("allowance: every paragraph keeps its height with allowReflow: false, and none grows without it");

  // The offset a paragraph is given (`--ed-fit-offset`) stays within ±0.016em, or within `fitOffsetMaxEm`
  const caps = await tab.evaluate(() => {
    const all = [...document.querySelectorAll("[data-al]")];
    const px = all.map((p) => parseFloat(getComputedStyle(p).fontSize));
    const out = { total: 0, used: 0, over: [] };
    for (const [cap, options] of [[0.016, {}], [0.008, { fitOffsetMaxEm: 0.008 }]]) {
      for (const ic of [12, 14, 16, 18, 20, 25, 32]) {
        all.forEach((p, i) => {
          p.innerHTML = window.__src[i];
          p.style.removeProperty("--ed-fit-offset");
          p.style.width = ic * px[i] + "px";
        });
        window.__fit(options);
        for (const p of all) {
          const offset = parseFloat(p.style.getPropertyValue("--ed-fit-offset")) || 0;
          out.total++;
          if (offset) out.used++;
          // `editorial` may be tightened as far as solid setting
          if (offset > cap + 1e-6 || -offset > (cap === 0.016 && p.dataset.al.includes("editorial") ? 0.0182 : cap) + 1e-6) out.over.push(`${p.dataset.al}@${ic}ic: ${offset}em over ±${cap}em`);
        }
      }
    }
    return out;
  });
  if (caps.over.length || !caps.used) fail(name, "allowance", `${caps.over.length} of ${caps.total} settings take an offset past the limit (${caps.used} take one), e.g. ${caps.over.slice(0, 6).join("; ")}`);
  else pass("allowance: offsets", `${caps.used} of ${caps.total} settings take one, all within ±0.016em (editorial from -0.018em), or ±0.008em where that is the limit`);

  // 27. reflow: by the default some paragraphs come out a line shorter and closer, and they stay so
  const rf = await tab.evaluate(async () => {
    const out = { issues: [], shorter: 0, total: 0, gain: 0, records: 0 };
    const all = [...document.querySelectorAll("[data-al]")].filter((p) => !/^tight/.test(p.dataset.al));
    const cell = all.map((p) => parseFloat(getComputedStyle(p).fontSize) + (parseFloat(getComputedStyle(p).letterSpacing) || 0));
    const width = (ic) => all.forEach((p, i) => (p.style.width = (ic * cell[i] + 0.5).toFixed(2) + "px"));
    const reset = () =>
      document.querySelectorAll("[data-al]").forEach((p, i) => {
        p.innerHTML = window.__src[i];
        p.style.removeProperty("--ed-fit-offset");
      });
    const look = () =>
      all.map((p) => {
        const { lines, maxOpeningEm } = window.__open(p);
        return { lines: lines.map((l) => l.text), open: maxOpeningEm, height: p.getBoundingClientRect().height };
      });
    const first = {};
    for (const ic of [18, 20, 22]) {
      reset();
      width(ic);
      const served = look();
      window.__fit({ allowReflow: false });
      const still = look();
      reset();
      window.__fit();
      first[ic] = look();
      all.forEach((p, i) => {
        const [s, k, f] = [served[i], still[i], first[ic][i]];
        const tag = `${p.dataset.al}@${ic}ic`;
        out.total++;
        if (Math.abs(k.height - s.height) > (p.querySelector("code") ? 2.9 : 0.5)) out.issues.push(`${tag} changed its height with allowReflow: false`);
        if (f.lines.length >= s.lines.length) return;
        if (f.open > Math.max(0.3, s.open) + 0.02) out.issues.push(`${tag} opens ${f.open.toFixed(2)}em with a line less, ${s.open.toFixed(2)}em as served`);
        if (f.open > Math.max(0.3, k.open) + 0.03) out.issues.push(`${tag} opens ${f.open.toFixed(2)}em with a line less, ${k.open.toFixed(2)}em with its lines kept`);
        if (f.open < k.open - 0.02) out.shorter++;
        out.gain = Math.max(out.gain, k.open - f.open);
      });
    }
    // Under the observer: another width and back gives the same lines, and once they stand nothing is written any more
    reset();
    width(20);
    const stop = window.__observe();
    const rest = (ms) => new Promise((r) => setTimeout(r, ms));
    await rest(400);
    for (const ic of [23, 20]) {
      width(ic);
      await rest(400);
    }
    look().forEach((l, i) => l.lines.join("|") !== first[20][i].lines.join("|") && out.issues.push(`${all[i].dataset.al} is set otherwise after a change of width and back`));
    const mo = new MutationObserver((list) => (out.records += list.length));
    await rest(200);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    await rest(600);
    mo.disconnect();
    stop();
    if (out.records) out.issues.push(`${out.records} changes after the lines stood`);
    return out;
  });
  if (!rf.shorter) rf.issues.push("no paragraph comes out a line shorter and closer than with allowReflow: false");
  if (rf.issues.length) fail(name, "reflow", `${rf.issues.length} issue(s) in ${rf.total} settings, e.g. ${rf.issues.slice(0, 6).join("; ")}`);
  else pass("reflow", `${rf.shorter} of ${rf.total} settings are a line shorter and closer, by up to ${rf.gain.toFixed(2)}em; with allowReflow: false none is`);

  // 28. solid: 20 characters stand in a line of 20em
  await tab.goto(`${BASE}/solid.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const so = await tab.evaluate(() => {
    const issues = [];
    // Solid setting, and the 0.0002em that Chromium's rounding of widths needs
    const LIMIT = { editorial: 0.0182, magazine: 0.0202, book: 0.0282 };
    const all = [...document.querySelectorAll("[data-so]")];
    const offset = (p) => parseFloat(p.style.getPropertyValue("--ed-fit-offset")) || 0;
    window.__fit();
    for (const p of all) {
      const [preset] = p.dataset.so.split(" ");
      const lines = window.__open(p).lines.slice(0, -1).map((l) => l.text.replace(/[\s\u2060\u200b]/g, ""));
      if (preset !== "magazine" && lines.some((l) => l.length !== 20)) issues.push(`${p.dataset.so}: lines of ${lines.map((l) => l.length).join(", ")} characters in 20em (${lines.join("／")}; ${offset(p)}em)`);
      if (offset(p) < -LIMIT[preset] - 1e-6 || offset(p) > 0.016 + 1e-6) issues.push(`${p.dataset.so} takes ${offset(p)}em`);
    }
    window.__fit({ fitOffsetMaxEm: 0.016 });
    for (const p of all) if (Math.abs(offset(p)) > 0.016 + 1e-6) issues.push(`${p.dataset.so} takes ${offset(p)}em with fitOffsetMaxEm: 0.016`);
    return issues;
  });
  if (so.length) fail(name, "solid", so.join("; "));
  else pass("solid", "20 characters stand in a line of 20em at editorial and book, horizontal and vertical");

  // 29. dark fit: the tracking added on a dark background stays
  const df = [];
  for (const scheme of ["dark", "light"]) {
    await tab.emulateMedia({ colorScheme: scheme });
    await tab.goto(`${BASE}/darkfit.html`);
    await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
    await tab.evaluate(() => document.fonts.ready);
    df.push(
      ...(await tab.evaluate((scheme) => {
        const issues = [];
        window.__fit();
        for (const p of document.querySelectorAll("[data-df]")) {
          const dark = scheme === "dark" || !p.dataset.df.startsWith("system");
          if (!dark) continue;
          const at = `${p.dataset.df} (${scheme} system setting)`;
          if (!(parseFloat(getComputedStyle(p).getPropertyValue("--ed-irradiation-offset")) > 0)) issues.push(`${at} is not on a dark background`);
          const offset = parseFloat(p.style.getPropertyValue("--ed-fit-offset")) || 0;
          if (offset < -0.016 - 1e-6) issues.push(`${at} takes ${offset}em`);
        }
        return issues;
      }, scheme))
    );
  }
  await tab.emulateMedia({ colorScheme: "light" });
  if (df.length) fail(name, "dark fit", `${df.length} issue(s), e.g. ${df.slice(0, 8).join("; ")}`);
  else pass("dark fit", "no preset, docs, ui and book are tightened by 0.016em at the most: system setting, .dark and data-theme");

  // 30. last pitch: the last line is not set wider than the lines above it
  await tab.goto(`${BASE}/last-pitch.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const lp = await tab.evaluate(() => {
    const out = { issues: [], total: 0, most: 0 };
    const FS = 17;
    const all = [...document.querySelectorAll("[data-lp]")];
    const html = all.map((p) => p.innerHTML);
    const range = document.createRange();
    // Where the characters of each line start. Safari gives whole pixels, so the way from the first character to the last
    // is up to 1px off however long the line is, where a sum of boxes is off by up to 1px for each of them
    const linesOf = (p) => {
      const v = p.dataset.lp.includes("vertical");
      const lines = [];
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        for (let i = 0; i < node.data.length; i++) {
          if (/[\u2060\u200b\n]/.test(node.data[i])) continue;
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rects = range.getClientRects();
          if (!rects.length) continue;
          const b = rects[rects.length - 1];
          const at = v ? b.top : b.left;
          const across = v ? -(b.left + b.right) / 2 : (b.top + b.bottom) / 2;
          let line = lines[lines.length - 1];
          if (!line || (across - line.across > FS * 0.85 && at < line.last)) lines.push((line = { across, first: at, last: at, text: "" }));
          line.last = at;
          line.text += node.data[i];
        }
      }
      return lines;
    };
    for (let ic = 18; ic <= 36; ic++) {
      all.forEach((p, i) => {
        p.innerHTML = html[i];
        p.removeAttribute("data-ed-fill-align");
        p.style.cssText = `font-size:${FS}px;${p.dataset.lp.includes("vertical") ? "height" : "width"}:${ic * FS}px`;
      });
      window.__fit();
      const set = all.map(linesOf);
      for (const p of all) {
        window.__plain(p);
        p.style.setProperty("text-align", "start", "important");
      }
      const plain = all.map(linesOf);
      all.forEach((p, i) => {
        const tag = `${p.dataset.lp}@${ic}ic`;
        if (set[i].map((l) => l.text).join("|") !== plain[i].map((l) => l.text).join("|")) return out.issues.push(`${tag}: the lines are not the same without the fill`);
        const lines = set[i].map((l, k) => {
          const gaps = l.text.slice(0, -1).replace(/[!-~]/g, "").length;
          return { gaps, open: gaps ? (l.last - l.first - (plain[i][k].last - plain[i][k].first)) / gaps / FS : 0 };
        });
        const last = lines.pop();
        if (!lines.length || set[i][lines.length].text.length < 6) return;
        out.total++;
        const over = last.open - Math.max(...lines.map((l) => l.open));
        out.most = Math.max(out.most, over);
        // 1px for each of the two readings of the last line
        if (over > 0.02 + 2 / last.gaps / FS) out.issues.push(`${tag}: the last line (${set[i][lines.length].text}) opens ${last.open.toFixed(3)}em, ${over.toFixed(3)}em more than any above`);
      });
    }
    return out;
  });
  if (lp.issues.length) fail(name, "last pitch", `${lp.issues.length} of ${lp.total}, e.g. ${lp.issues.slice(0, 6).join("; ")}`);
  else pass("last pitch", `${lp.total} last lines, ${lp.most.toFixed(3)}em at the most past the widest line above`);

  // 15. last line
  await tab.goto(`${BASE}/last-line.html`);
  await tab.addScriptTag({ content: PROBE });
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const ll = await tab.evaluate(({ bad }) => {
    const core = (t) => t.replace(/[\s、。，．！？」』）〉》]/g, "").length;
    const out = { issues: [], total: 0, plain: 0 };
    const all = [...document.querySelectorAll("[data-ll]")];
    const doubled = window.__doubled;
    const html = all.map((p) => p.innerHTML);
    const cell = all.map((p) => parseFloat(getComputedStyle(p).fontSize));
    for (const still of [true, false]) for (let ic = 16; ic <= 40; ic++) {
      all.forEach((p, i) => {
        p.innerHTML = html[i];
        p.style.removeProperty("--ed-fit-offset");
        p.style[p.dataset.ll[0] === "v" ? "height" : "width"] = ic * cell[i] + "px";
      });
      const size = (p) => p.getBoundingClientRect()[p.dataset.ll[0] === "v" ? "width" : "height"];
      const plain = all.map((p) => ({ size: size(p), open: window.__open(p) }));
      window.__fit(still ? { allowReflow: false } : {});
      all.forEach((p, i) => {
        const tag = `#${p.dataset.ll}@${ic}ic${still ? " (allowReflow: false)" : ""}`;
        const was = plain[i].open.lines.map((l) => l.text);
        const open = window.__open(p);
        const lines = open.lines.map((l) => l.text);
        out.total++;
        const stub = core(was[was.length - 1]) === 1;
        if (stub) out.plain++;
        if (core(lines[lines.length - 1]) === 1) {
          out.issues.push(`${tag} ends in the line ${lines[lines.length - 1]}`);
        }
        const longer = size(p) - plain[i].size;
        if ((still ? Math.abs(longer) : longer) > (p.querySelector("code") ? 2.9 : 0.5)) out.issues.push(`${tag} changed its size`);
        // A paragraph set tighter to save a line opens its lines by that much more for the same gaps, and by the 0.01em the
        // fit allows itself where letters and figures in the line get tighter too
        const tighter = still ? 0 : Math.max(0, -(parseFloat(p.style.getPropertyValue("--ed-fit-offset")) || 0));
        if (stub && open.maxOpeningEm - tighter > Math.max(0.25, plain[i].open.maxOpeningEm) + (still ? 1e-3 : 0.01)) out.issues.push(`${tag} opens ${open.maxOpeningEm.toFixed(2)}em`);
        for (const l of lines.slice(1)) if (bad.includes(l.trim()[0])) out.issues.push(`${tag} line starts with ${l.trim()[0]}`);
        if (lines.join("").length !== was.join("").length) out.issues.push(`${tag} lost text`);
        if (stub && doubled(p)) out.issues.push(`${tag} draws ${doubled(p)} twice`);
        window.__unwrap(p);
        // Figures stay on the centre line of the column (check 16): that is no part of the line glue taken out here
        for (const f of p.querySelectorAll(".ed-tcy[style], .ed-latin[style], .ed-caps[style]")) {
          for (const v of ["--ed-vfig-shift", "--ed-vside-shift"]) f.style.removeProperty(v);
          if (!f.getAttribute("style")) f.removeAttribute("style");
        }
        if (p.innerHTML !== html[i]) out.issues.push(`${tag} does not go back to the markup it was served with`);
      });
    }
    return out;
  }, { bad: LINE_START_BAD });
  if (ll.issues.length) fail(name, "last line", `${ll.issues.length} issue(s), e.g. ${ll.issues.slice(0, 6).join("; ")}`);
  else pass("last line", `${ll.plain} of ${ll.total} settings would end in one character, none does`);

  // 16. figure centre: measured on the picture, since a glyph's box does not tell where its ink is
  await tab.setViewportSize({ width: 1200, height: 1700 });
  await tab.goto(`${BASE}/figure-centre.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const fcShot = (await tab.screenshot()).toString("base64");
  // WebKit on Linux is not Safari. It draws every combined or sideways run about 0.055em (0.042 to 0.063em) left of the
  // ideographs, moved or not, at every version of this engine. And behind a Latin first font it advances upright
  // digits by half an em, in body text too, so there only the lists with a Japanese font first are checked for overlap.
  const linuxWebKit = name === "webkit" && process.platform === "linux";
  const room = linuxWebKit ? 0.07 : 0.05;
  const fc = await tab.evaluate(async ({ png, isWebKit, linuxWebKit, room }) => {
    const im = new Image();
    im.src = `data:image/png;base64,${png}`;
    await im.decode();
    const k = im.width / window.innerWidth;
    const cv = document.createElement("canvas");
    cv.width = im.width;
    cv.height = im.height;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.drawImage(im, 0, 0);
    // The ink of a box: per pixel row, its first and last dark pixel (`null`: a white row)
    const inkRows = (x, y, w, h) => {
      const d = cx.getImageData(Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k));
      return Array.from({ length: d.height }, (_, r) => {
        let row = null;
        for (let c = 0; c < d.width; c++) if (d.data[(r * d.width + c) * 4] < 128) row = [row ? row[0] : c, c];
        return row;
      });
    };
    const centre = (rows) => {
      const ink = rows.filter(Boolean);
      return (Math.min(...ink.map((r) => r[0])) + Math.max(...ink.map((r) => r[1])) + 1) / 2 / k;
    };
    // The box of a figure takes in the edge of the ideograph above or below it: ink that runs on from the box's edge
    // for less than an eighth of an em is not the figure's
    const withoutNeighbours = (rows, fs) => {
      const lead = rows.findIndex((r) => !r);
      const tail = [...rows].reverse().findIndex((r) => !r);
      const edge = (n) => (n > 0 && n < (fs * k) / 8 ? n : 0);
      return rows.slice(edge(lead), rows.length - edge(tail));
    };
    const out = { issues: [], stacked: [], stacks: 0, total: 0, max: 0, moved: 0, late: window.__late };
    const SIDEWAYS = ".ed-latin, .ed-caps";
    for (const el of document.querySelectorAll("[data-fc]")) {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      const fig = el.querySelector(`.ed-tcy, ${SIDEWAYS}`);
      const runs = [...el.querySelectorAll(SIDEWAYS)].map((x) => x.style.getPropertyValue("--ed-vside-shift"));
      if (new Set(runs).size > 1) out.issues.push(`${el.dataset.fc}: figures and words moved apart (${runs.join(", ")})`);
      // WebKit places the sideways runs of a Japanese first font by the font's own tables; they are left as they are
      if (isWebKit && !el.dataset.fc.startsWith("mixed") && getComputedStyle(fig).textOrientation !== "upright" && !fig.classList.contains("ed-tcy")) continue;
      const r = el.getBoundingClientRect();
      const f = fig.getBoundingClientRect();
      const off = (centre(withoutNeighbours(inkRows(r.left, f.top, r.width, f.height), fs)) - centre(inkRows(r.left, r.top, r.width, fs))) / fs;
      out.total++;
      if (parseFloat(fig.style.getPropertyValue("--ed-vfig-shift")) || parseFloat(fig.style.getPropertyValue("--ed-vside-shift"))) out.moved++;
      if (!(Math.abs(off) <= room)) out.issues.push(`${el.dataset.fc} is ${off.toFixed(3)}em off centre`);
      else out.max = Math.max(out.max, Math.abs(off));
      if (window.__boxes(el) !== el.__before) out.issues.push(`${el.dataset.fc} changed its layout`);
    }
    // Upright digits one below the other: down the column, every character's ink stands apart from the next one's
    for (const el of document.querySelectorAll("[data-fc]")) {
      const num = el.querySelector(".ed-vnum");
      if (!num || getComputedStyle(num).textOrientation !== "upright") continue;
      if (linuxWebKit && el.dataset.fc.startsWith("mixed")) continue;
      const r = el.getBoundingClientRect();
      const rows = inkRows(r.left, r.top, r.width, 360 - 2);
      const marks = rows.filter((row, i) => row && !rows[i - 1]).length;
      out.stacks++;
      if (marks !== el.textContent.length) out.stacked.push(`${el.dataset.fc}: ${marks} marks for ${el.textContent.length} characters`);
    }
    return out;
  }, { png: fcShot, isWebKit: name === "webkit", linuxWebKit, room });
  await tab.screenshot({ path: path.join(OUT, `${name}-figure-centre.png`) });
  if (fc.issues.length) fail(name, "figure centre", `${fc.issues.length} of ${fc.total}, e.g. ${fc.issues.slice(0, 6).join("; ")}`);
  else pass("figure centre", `${fc.total} figures within ${fc.max.toFixed(3)}em of the ideographs (${fc.moved} moved${fc.late ? "" : "; no local Japanese font to load late"})`);

  if (fc.stacked.length || !fc.stacks) fail(name, "upright digits", `${fc.stacked.length} of ${fc.stacks} run into each other, e.g. ${fc.stacked.slice(0, 6).join("; ")}`);
  else pass("upright digits", `${fc.stacks} numbers, each digit clear of its neighbours`);

  // 17. hanging marks: as served and after the fit
  await tab.goto(`${BASE}/hanging.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.addScriptTag({ content: PROBE });
  await tab.evaluate(() => document.fonts.ready);
  const hg = await tab.evaluate(() => {
    const out = { issues: [], total: 0 };
    const all = [...document.querySelectorAll("[data-hg]")];
    const html = all.map((p) => p.innerHTML);
    const letter = /^[ぁ-んァ-ヶ一-龥]$/;
    for (let ic = 16; ic <= 40; ic++) {
      all.forEach((p, i) => {
        p.innerHTML = html[i];
        p.style.removeProperty("--ed-fit-offset");
        p.style[/ v/.test(p.dataset.hg) ? "height" : "width"] = ic * 17 + "px";
      });
      for (const step of ["as served", "after the fit"]) {
        if (step !== "as served") window.__fit();
        for (const p of all) {
          const tag = `#${p.dataset.hg}@${ic}ic ${step}`;
          out.total++;
          const twice = window.__doubled(p);
          if (twice) out.issues.push(`${tag} draws ${twice} twice`);
          if (step === "as served" || !p.dataset.hg.startsWith("book")) continue;
          // Book text breaks anywhere: a line with room for two more characters has no reason to end
          const { lines } = window.__open(p);
          lines.slice(0, -1).forEach((l, i) => {
            const next = [...lines[i + 1].text.trim()];
            if (l.openingEm > 0.25 && l.openingEm * ([...l.text].length - 1) > 2 && next.slice(0, 3).every((c) => letter.test(c))) out.issues.push(`${tag} opens ${l.openingEm.toFixed(2)}em before ${next.slice(0, 3).join("")}`);
          });
        }
      }
    }
    return out;
  });
  if (hg.issues.length) fail(name, "hanging marks", `${hg.issues.length} issue(s), e.g. ${hg.issues.slice(0, 6).join("; ")}`);
  else pass("hanging marks", `${hg.total} settings, each character drawn once`);

  // 18. ends: lines that end by themselves inside a paragraph
  await tab.goto(`${BASE}/ends.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const en = await tab.evaluate((webkit) => {
    const JA = /[ぁ-んァ-ヶ一-龠]/;
    const out = { issues: [], total: 0, icons: 0 };
    const all = [...document.querySelectorAll("[data-en]")];
    const html = all.map((el) => el.innerHTML);
    const range = document.createRange();
    // The text of an element, cut at each <br>, kept newline and edge of a block; of each piece the step from one
    // Japanese character to the next on its last line and on the lines of its block above. An icon is a character of its line
    const ends = (el) => {
      const v = el.classList.contains("vertical");
      const fs = parseFloat(getComputedStyle(el).fontSize);
      const pieces = [[]];
      const cut = () => pieces[pieces.length - 1].length && pieces.push([]);
      const add = (ch, b) => pieces[pieces.length - 1].push({ ch, a: v ? b.top : b.left, mid: v ? (b.left + b.right) / 2 : (b.top + b.bottom) / 2 });
      const walk = (node) => {
        if (node.nodeType === 3) {
          const keeps = /^(pre|break)/.test(getComputedStyle(node.parentElement).whiteSpace);
          for (let i = 0; i < node.nodeValue.length; i++) {
            const ch = node.nodeValue[i];
            if ((keeps && ch === "\n") || (webkit && ch === "\u2028")) cut();
            if (/[\s\u2060\u200b]/.test(ch)) continue;
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const b = range.getBoundingClientRect();
            if (b.width && b.height) add(ch, b);
          }
          return;
        }
        if (node.nodeType !== 1) return;
        if (node.localName === "br") return void cut();
        if (node.localName === "svg") return add("▢", node.getBoundingClientRect());
        const { display } = getComputedStyle(node);
        if (display === "none") return;
        const edge = () => {
          if (/^inline/.test(display)) return;
          cut();
          pieces[pieces.length - 1].first = true;
        };
        edge();
        if (node.classList.contains("break-before")) cut();
        node.childNodes.forEach(walk);
        if (node.classList.contains("break-after")) cut();
        edge();
      };
      walk(el);
      let above = 0;
      return pieces.filter((p) => p.length).map((p) => {
        if (p.first) above = 0;
        const lines = [];
        for (const c of p) {
          const last = lines[lines.length - 1];
          if (last && Math.abs(last[last.length - 1].mid - c.mid) < fs * 0.8 && c.a > last[last.length - 1].a) last.push(c);
          else lines.push([c]);
        }
        // The mean, as WebKit gives the places of characters in whole pixels
        const step = (l) => {
          const d = l.slice(1).flatMap((c, i) => (JA.test(c.ch) && JA.test(l[i].ch) ? [(c.a - l[i].a) / fs] : []));
          return d.length ? d.reduce((x, y) => x + y, 0) / d.length : 0;
        };
        above = Math.max(above, ...lines.slice(0, -1).map(step));
        const last = step(lines[lines.length - 1]);
        const end = { lines: lines.map((l) => l.map((c) => c.ch).join("")), last, above };
        above = Math.max(above, last);
        return end;
      });
    };
    const set = (ic, list = all) =>
      list.forEach((el) => {
        el.innerHTML = html[all.indexOf(el)];
        el.style[el.classList.contains("vertical") ? "height" : "width"] = ic * 17 + "px";
      });
    for (let ic = 14; ic <= 26; ic++) {
      set(ic);
      const before = all.map(ends);
      window.__fit(document);
      all.forEach((el, i) => {
        if (el.dataset.en.endsWith("icon")) return;
        const after = ends(el);
        if (after.length !== before[i].length) return void out.issues.push(`${el.dataset.en}@${ic}ic: ${before[i].length} ends became ${after.length}`);
        after.forEach((p, k) => {
          out.total++;
          const was = before[i][k];
          // The fit tracks a paragraph by a few hundredths, and a last line with others above it may follow theirs
          const room = 0.06 + Math.max(0, Math.min(0.25, p.above - was.last));
          if (was.last && p.last > was.last + room) out.issues.push(`${el.dataset.en}@${ic}ic: ${p.lines[p.lines.length - 1]} from ${was.last.toFixed(2)} to ${p.last.toFixed(2)}em`);
        });
      });
    }
    // An icon at the end of a line: in some of these widths it just fits
    const alone = (el) => ends(el).some((p) => p.lines.some((l) => l[0] === "▢"));
    const icons = all.filter((el) => el.dataset.en.endsWith("icon"));
    for (let ic = 16; ic <= 24; ic += 0.125) {
      set(ic, icons);
      const before = icons.map(alone);
      icons.forEach((el, i) => {
        window.__fit(el);
        out.icons++;
        if (!before[i] && alone(el)) out.issues.push(`${el.dataset.en}@${ic}ic: the icon left its word`);
      });
    }
    return out;
  }, name === "webkit");
  await tab.screenshot({ path: path.join(OUT, `${name}-ends.png`) });
  if (en.issues.length) fail(name, "ends", `${en.issues.length} of ${en.total} line ends and ${en.icons} icons, e.g. ${en.issues.slice(0, 6).join("; ")}`);
  else pass("ends", `${en.total} lines that end by themselves keep their pitch, ${en.icons} icons stay with their word`);

  // 19. headings: kerned at every width, unless `allowReflow: false` asks for the lines as served
  await tab.goto(`${BASE}/headings.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const hd = await tab.evaluate(async () => {
    const out = { issues: [], total: 0, reflow: 0, kept: 0 };
    const all = [...document.querySelectorAll("[data-hd]")];
    const html = all.map((h) => h.innerHTML);
    const vertical = (h) => h.classList.contains("ed-vertical");
    const size = (h) => h.getBoundingClientRect()[vertical(h) ? "width" : "height"];
    const state = (h) => h.querySelector(".ed-optical").getAttribute("data-ed-hydrated");
    for (let px = 200; px <= 640; px += 5) {
      const run = async (opts) => {
        all.forEach((h, i) => {
          h.innerHTML = html[i];
          h.style[vertical(h) ? "height" : "width"] = px + "px";
        });
        const served = all.map(size);
        await window.__hydrate(opts);
        return all.map((h, i) => ({ tag: `${h.dataset.hd}@${px}px`, state: state(h), moved: Math.abs(size(h) - served[i]) > 0.5 }));
      };
      const free = await run();
      const still = await run({ allowReflow: false });
      free.forEach((r, i) => {
        out.total++;
        if (!/^htls/.test(r.state)) out.issues.push(`${r.tag} is left as served (${r.state})`);
        if (r.moved) out.reflow++;
        const s = still[i];
        if (s.moved) out.issues.push(`${s.tag} changed its size with allowReflow: false`);
        if ((s.state === "kept-ssr") !== r.moved) out.issues.push(`${s.tag} is ${s.state} with allowReflow: false`);
        if (s.state === "kept-ssr") out.kept++;
      });
    }
    return out;
  });
  if (hd.issues.length || !hd.reflow) fail(name, "headings", `${hd.issues.length} issue(s) in ${hd.total} settings (${hd.reflow} change their lines), e.g. ${hd.issues.slice(0, 6).join("; ")}`);
  else pass("headings", `${hd.total} kerned, ${hd.reflow} of them with other lines; those ${hd.kept} stay as served with allowReflow: false`);

  // 20–25. columns, openings, parents, links, folds, marks: what stands around a paragraph and in it
  await tab.goto(`${BASE}/guards.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const gu = await tab.evaluate(() => {
    const JA = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff60々〆]/;
    const FS = 17;
    const range = document.createRange();
    const out = { columns: { issues: [], total: 0 }, openings: { issues: [], total: 0 }, links: { issues: [], far: [], log: [], weighed: 0, total: 0 }, folds: { issues: [], set: {}, total: 0 }, marks: { issues: [], set: {}, total: 0 }, parents: { issues: [], total: 0 } };
    const all = [...document.querySelectorAll("[data-gu]")];
    const html = all.map((el) => el.innerHTML);
    const upright = (el) => el.classList.contains("vertical");
    const chars = (el) => {
      const v = upright(el);
      const list = [];
      // (Safari gives the places of vertical text with dots 0.9em beside where it draws it)
      el.classList.add("bare");
      const w = document.createTreeWalker(el.querySelector(".ed-prose"), NodeFilter.SHOW_TEXT);
      let space = false;
      let after = false;
      for (let n; (n = w.nextNode()); ) {
        const host = n.parentElement;
        if (host.closest("rt")) continue;
        const box = host.closest('[style*="display:inline-"],[style*="display: inline-"]');
        const tcy = v && host.closest(".ed-tcy");
        const verbatim = Boolean(host.closest("code"));
        for (let i = 0; i < n.nodeValue.length; i++) {
          const ch = n.nodeValue[i];
          if (/[\u2060\u200b\n]/.test(ch)) continue;
          if (/\s/.test(ch)) {
            space = !verbatim;
            after = true;
            continue;
          }
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const b = tcy ? tcy.getBoundingClientRect() : [...range.getClientRects()].filter((r) => r.width > 0.01 || r.height > 0.01).pop() || range.getBoundingClientRect();
          list.push({ ch, a: v ? b.top : b.left, z: v ? b.bottom : b.right, mid: v ? (b.left + b.right) / 2 : (b.top + b.bottom) / 2, space, after, box, ja: JA.test(ch) && !host.closest(".ed-tcy, .ed-latin, code") });
          space = after = false;
        }
      }
      el.classList.remove("bare");
      return list;
    };
    // [index of the first, index of the last] character of each line; a column begins further on, but as high as the last
    const linesOf = (cs, width) => {
      const lines = [];
      cs.forEach((c, i) => {
        const line = lines[lines.length - 1];
        const q = line && cs[line[1]];
        if (q && c.a >= q.a - 2 && c.a <= cs[line[0]].a + width + 12 && Math.abs(q.mid - c.mid) < 13) line[1] = i;
        else lines.push([i, i]);
      });
      return lines;
    };
    const reset = (ic) =>
      all.forEach((el, i) => {
        el.innerHTML = html[i];
        el.style.setProperty("--ic", ic);
      });
    // Set on one line, each character has its natural place
    reset(12);
    const nat = all.map((el) => {
      if (!/openings|links|folds|marks/.test(el.dataset.gu)) return null;
      const p = el.querySelector(".ed-prose");
      for (const [k, x] of [["position", "absolute"], ["inline-size", "max-content"], ["max-inline-size", "none"], ["text-align", "start"], ["white-space", "nowrap"]]) p.style.setProperty(k, x, "important");
      return chars(el);
    });
    // How open a line looks: the room it has left over the places that can take it. Two places count as three, one as
    // 2.5, and a line of Latin letters alone, which ends short and has no hole, as if it had eight (`seenOpening` in the engine)
    const gap = (N, j) => !(N[j].box && N[j].box === N[j + 1].box) && (N[j + 1].space || N[j].ja || N[j + 1].ja);
    const seen = (free, places) => Math.max(0, free) / (places > 1 ? Math.max(3, places) : places ? 2.5 : 8) / FS;
    const widest = (cs, N, width) =>
      Math.max(
        0,
        ...linesOf(cs, width)
          .slice(0, -1)
          .map(([from, to]) => {
            let places = 0;
            for (let j = from; j < to; j++) if (gap(N, j)) places++;
            return seen(width - (N[to].z - N[from].a), places);
          })
      );
    for (const el of all.filter((x) => x.dataset.gu === "folds")) {
      getSelection().selectAllChildren(el.querySelector(".ed-prose"));
      if (getSelection().toString().trim() !== el.textContent.trim()) out.folds.issues.push(`${el.dataset.gk}: selected as ${getSelection()}`);
    }
    getSelection().removeAllRanges();
    // The characters a line may begin with at any width: after a `<wbr>` or a space
    const starts = (el, N) => {
      const w = document.createTreeWalker(el.querySelector(".ed-prose"), NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      const at = new Set([0]);
      let count = 0;
      for (let n; (n = w.nextNode()); ) {
        if (n.nodeType === 3) count += n.nodeValue.replace(/[\u2060\u200b\s]/g, "").length;
        else if (n.tagName === "WBR") at.add(count);
      }
      N.forEach((c, k) => c.after && at.add(k));
      return at;
    };
    // The least the widest line of a paragraph has to look open, over every way to set it on `lines` lines, and the
    // characters those lines begin with
    const reach = (N, at, width, lines) => {
      const from = [...at].filter((k) => k < N.length).sort((a, b) => a - b);
      let best = new Map();
      for (const i of from) if (N.length - i >= 5 && N[N.length - 1].z - N[i].a <= width) best.set(i, [0, [i]]);
      for (let k = 2; k <= lines; k++) {
        const next = new Map();
        for (const i of from) {
          let v = [Infinity];
          let places = 0;
          for (let j = i; j + 1 < N.length; j++) {
            const free = width - (N[j].z - N[i].a);
            if (free < 0) break;
            const rest = best.get(j + 1);
            const most = rest ? Math.max(seen(free, places), rest[0]) : Infinity;
            if (most < v[0]) v = [most, [i, ...rest[1]]];
            if (gap(N, j)) places++;
          }
          if (v[0] < Infinity) next.set(i, v);
        }
        best = next;
      }
      return best.get(0) || [Infinity, []];
    };
    // Lines by their first characters, for the log: `text [px to the edge as set on one line / places]`
    const show = (N, from, width) =>
      from.map((a, k) => {
        const b = (from[k + 1] ?? N.length) - 1;
        let places = 0;
        for (let j = a; j < b; j++) if (gap(N, j)) places++;
        const free = width - (N[b].z - N[a].a);
        const text = N.slice(a, b + 1).map((c, j) => (j && c.after ? " " : "") + c.ch).join("");
        return { places, free, line: `${text} [${free.toFixed(1)}/${places}]` };
      });
    const inner = (el) => {
      const v = upright(el);
      return [...el.querySelectorAll(".ed-prose, td, div")].map((x) => x.getBoundingClientRect()[v ? "height" : "width"]);
    };
    for (const ic of [12, 14, 16, 18, 20, 25, 32]) {
      reset(ic);
      const width = ic * FS;
      // …and those a line begins with at this width: a browser folds a long word at a `-`, a `/` or a `?`, or where it must
      const served = all.map((el) => (el.dataset.gu === "links" ? linesOf(chars(el), width).map(([from]) => from) : null));
      const before = all.map((el, i) => (el.dataset.gu === "parents" ? inner(el) : nat[i] ? widest(chars(el), nat[i], width) : null));
      all.forEach((el, i) => {
        const o = out[el.dataset.gu];
        const tag = `${el.dataset.gk}@${ic}ic`;
        o.total++;
        const size = () => el.querySelector(".ed-prose").getBoundingClientRect()[upright(el) ? "width" : "height"];
        const shown = el.dataset.gu === "marks" ? size() : 0;
        if (shown) {
          window.__fit(el, { allowReflow: false });
          if (Math.abs(size() - shown) > 2.9) o.issues.push(`${tag}: ${shown.toFixed(1)}px became ${size().toFixed(1)}px with allowReflow: false`);
          el.innerHTML = html[i];
        }
        try {
          window.__fit(el);
        } catch (e) {
          return void o.issues.push(`${tag}: ${e.message}`);
        }
        if (el.dataset.gu === "parents") {
          const d = Math.max(...inner(el).map((x, k) => Math.abs(x - before[i][k])));
          if (d > 2) o.issues.push(`${tag}: a width changed by ${d.toFixed(1)}px`);
          return;
        }
        const cs = chars(el);
        if (/columns|links|folds/.test(el.dataset.gu)) {
          for (const [from, to] of linesOf(cs, width)) {
            // A hanging 、 or 。 stands outside, and so does the `.` of a link fold in Safari
            const end = (el.dataset.gu === "folds" ? /[、。.]/ : /[、。]/).test(cs[to].ch) && cs[to].a - cs[from].a <= width + 1 ? cs[to].a : cs[to].z;
            const past = end - cs[from].a - width;
            if (past > 1) o.issues.push(`${tag}: ${cs.slice(from, to + 1).map((c) => c.ch).join("")} passes its column by ${past.toFixed(1)}px`);
          }
          if (el.dataset.gu === "columns") return;
        }
        const N = nat[i];
        const open = widest(cs, N, width);
        const limit = Math.max(el.dataset.edPreset === "book" ? 0.25 : 0.3, before[i]);
        if (open > limit + 0.02) o.issues.push(`${tag}: opens to ${open.toFixed(2)}em, ${before[i].toFixed(2)}em before`);
        if (el.dataset.gu === "marks" && size() - shown > 2.9) o.issues.push(`${tag}: ${shown.toFixed(1)}px became ${size().toFixed(1)}px`);
        if (/folds|marks/.test(el.dataset.gu)) o.set[tag] = [open, linesOf(cs, width).length];
        if (el.dataset.gu === "links") {
          const from = linesOf(cs, width).map(([k]) => k);
          // A word wider than the column is cut where its line happens to end. That place follows from the line before,
          // so no choice of folds can be held against such a setting
          const cut = (k) => k > 0 && !N[k].after && /[a-z0-9]/i.test(N[k].ch) && /[a-z0-9]/i.test(N[k - 1].ch);
          if (![...served[i], ...from].some(cut)) {
            const [least, best] = reach(N, new Set([...starts(el, N), ...served[i], ...from]), width, from.length);
            o.weighed++;
            if (open > Math.max(0.3, least) + 0.1) {
              o.far.push(`${tag}: opens to ${open.toFixed(2)}em, ${least.toFixed(2)}em is in reach`);
              const now = show(N, from, width);
              const worst = now.slice(0, -1).reduce((a, b) => (seen(b.free, b.places) > seen(a.free, a.places) ? b : a));
              const lines = (list) => list.map((x) => x.line).join(" | ");
              o.log.push(
                `${tag}: ${open.toFixed(2)}em, ${least.toFixed(2)}em is in reach; ${from.join() === served[i].join() ? "SAME LINES as served" : "other lines than served"}, ` +
                  `offset ${el.querySelector(".ed-prose").style.getPropertyValue("--ed-fit-offset") || 0}, widest line ${worst.free.toFixed(1)}px over ${worst.places} places`,
                `  served ${lines(show(N, served[i], width))}`,
                `  fitted ${lines(now)}`,
                `  best   ${lines(show(N, best, width))}`
              );
            }
          }
        }
        // Box by box and line by line, since WebKit gives the places of characters in whole pixels
        const runs = new Map();
        for (let j = 0; j + 1 < cs.length; j++) {
          if (!cs[j].box || cs[j].box !== cs[j + 1].box || cs[j + 1].a < cs[j].a) continue;
          const r = runs.get(cs[j].box) || [0, 0];
          runs.set(cs[j].box, [r[0] + (cs[j + 1].a - cs[j].a) - (N[j + 1].a - N[j].a), r[1] + 1]);
        }
        for (const [sum, n] of runs.values()) if (Math.abs(sum) / n / FS > 0.02 && Math.abs(sum) > 1.01) o.issues.push(`${tag}: the text in a box is set ${(sum / n / FS).toFixed(2)}em wider`);
      });
    }
    return out;
  });
  const pairs = Object.entries(gu.folds.set).filter(([tag]) => / with /.test(tag)).map(([tag, at]) => [tag, ...at, ...gu.folds.set[tag.replace(" with ", " without ")]]);
  const closer = pairs.filter(([, open, , bare]) => open < bare - 0.3).length;
  for (const [tag, [open, lines]] of Object.entries(gu.marks.set)) {
    const [plain, plainLines] = gu.marks.set[tag.replace(" with ", " without ")];
    if (lines !== plainLines) gu.marks.issues.push(`${tag}: ${lines} lines, ${plainLines} without its dots`);
    if (Math.abs(open - plain) > 0.05) gu.marks.issues.push(`${tag}: opens to ${open.toFixed(2)}em, ${plain.toFixed(2)}em without its dots`);
  }
  // A `<wbr>` ends the kerning between the two letters beside it, so a line that only just fits may come to set otherwise
  gu.folds.far = pairs.filter(([, open, lines, bare, bareLines]) => lines === bareLines && open > bare + 0.1).map(([tag, open, , bare]) => `${tag}: opens to ${open.toFixed(2)}em, ${bare.toFixed(2)}em without its link folds`);
  gu.folds.log = gu.folds.far;
  if (gu.folds.far.length > pairs.length / 20) gu.folds.issues.push(...gu.folds.far);
  if (closer < 6) gu.folds.issues.push(`only ${closer} of ${pairs.length} settings are closer by 0.3em with link folds`);
  await tab.screenshot({ path: path.join(OUT, `${name}-guards.png`) });
  for (const [check, what] of [["columns", "paragraphs stay in their columns"], ["openings", "paragraphs open no further than allowed or served"], ["links", `paragraphs with URLs and file names, ${gu.links.weighed - gu.links.far.length} of ${gu.links.weighed} without a cut word as closed as their folds allow`], ["folds", `paragraphs, ${closer} of ${pairs.length} pairs closer by 0.3em with link folds and ${gu.folds.far.length} wider by 0.1em`], ["marks", "vertical paragraphs set with 圏点 as without them"], ["parents", "boxes keep their width"]]) {
    const { issues, total, far = [], log = [], weighed } = gu[check];
    // One in ten may stay further off: the folds inside a word come last, and a few of them are not tried
    if (far.length * 10 > weighed) issues.push(...far);
    // …and the count is worth something only while most settings are weighed
    if (weighed < LINKS_WEIGHED[name]) issues.push(`only ${weighed} settings weighed, ${LINKS_WEIGHED[name]} expected`);
    if (issues.length || !total) fail(name, check, `${issues.length} issue(s) in ${total} settings, e.g. ${issues.slice(0, 6).join("; ")}`);
    else pass(check, `${total} ${what}`);
    // Every setting that stays further off, whether the check passes or not
    if (log.length) console.log(`    ${far.length} of ${weighed ?? pairs.length} further off (px to the edge / places that open):\n${log.map((x) => `      ${x}`).join("\n")}`);
  }

  // 26. tables
  await tab.setViewportSize({ width: 1600, height: 1400 });
  await tab.goto(`${BASE}/tables.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.evaluate(() => document.fonts.ready);
  const tb = await tab.evaluate(() => {
    const JA = /[ぁ-んァ-ヶー一-龠]/;
    const out = { issues: [], cells: 0, lines: 0 };
    const r = document.createRange();
    for (const box of document.querySelectorAll("[data-tb]")) {
      const v = box.classList.contains("vertical");
      const kind = box.dataset.tb.split(" ").slice(2).join(" ");
      const bad = (what) => out.issues.push(`${box.dataset.tb}: ${what}`);
      const size = box.firstElementChild.getBoundingClientRect()[v ? "height" : "width"];
      if (size > 361) bad(`the table is ${size.toFixed(0)}px long in 360px`);
      if (!kind.startsWith("own") && box.querySelector('wbr[data-ed-inner="on"], [data-ed-kp-join], [data-ed-kp-wbr]')) bad("the fit moved a break in a cell");
      // WebKit draws what is positioned in the place of another row (its rectangles, and what it finds at a point, do not tell)
      if (v && CSS.supports("hanging-punctuation", "first")) {
        for (const el of box.querySelectorAll(".ed-tcy, .ed-latin, em")) {
          if (getComputedStyle(el).position !== "static") bad(`${el.textContent} is positioned, and drawn in another row`);
        }
      }
      for (const cell of box.querySelectorAll("td, th")) {
        out.cells++;
        const text = cell.querySelector(".ed-prose, p") || cell;
        // Lines of characters: from where to where each stands, and whether a word is cut before it
        const lines = [];
        let fold = true;
        const w = document.createTreeWalker(text, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (n.nodeType === 1) {
            if (n.tagName === "WBR" && getComputedStyle(n).display !== "none") fold = true;
            continue;
          }
          for (let i = 0; i < n.data.length; i++) {
            if (/[\s\u2060\u200b]/.test(n.data[i])) { fold = true; continue; }
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            const b = r.getBoundingClientRect();
            const c = { ch: n.data[i], a: v ? b.top : b.left, z: v ? b.bottom : b.right, m: v ? -(b.left + b.right) / 2 : (b.top + b.bottom) / 2 };
            const l = lines[lines.length - 1];
            if (l && c.a > l[l.length - 1].a - 2 && Math.abs(c.m - l[l.length - 1].m) < 10) l.push(c);
            else {
              if (!fold && JA.test(c.ch) && lines.length && JA.test(l[l.length - 1].ch)) lines.cut = `${l[l.length - 1].ch}／${c.ch}`;
              lines.push([c]);
            }
            fold = false;
          }
        }
        out.lines += lines.length;
        const cs = getComputedStyle(text);
        const fs = parseFloat(cs.fontSize);
        const track = parseFloat(cs.letterSpacing) || 0;
        const gap = Math.max(0, ...lines.flatMap((l) => l.slice(1).map((c, i) => (JA.test(c.ch) && JA.test(l[i].ch) ? (c.a - l[i].a - fs - track) / fs : 0))));
        const label = lines.map((l) => l.map((c) => c.ch).join("")).join("／");
        const b = cell.getBoundingClientRect();
        const pad = 11; // the padding, and the border
        const start = (v ? b.top : b.left) + pad;
        const end = (v ? b.bottom : b.right) - pad;
        const spare = lines.map((l) => [l[0].a - start, end - l[l.length - 1].z]);
        const chosen = kind.startsWith("own") && cell.previousElementSibling;
        if (chosen && kind.includes("justify")) {
          // Every line but the last reaches both edges, by the browser or by the line fill of the engine, which marks the
          // text it has set to start alignment; hanging punctuation may stand past the end
          const justified = cs.textAlign === "justify" || text.hasAttribute("data-ed-fill-align");
          if (!justified || spare.slice(0, -1).some(([, e]) => e > 2)) bad(`.ed-prose-justify has no effect (${label})`);
          continue;
        }
        if (gap > 0.15) bad(`a line opens by ${gap.toFixed(2)}em (${label})`);
        if (chosen) {
          if (cs.wordBreak !== "normal") bad(`data-ed-break="char" has no effect (${label})`);
          continue;
        }
        if (lines.cut) bad(`a word is cut at ${lines.cut} (${label})`);
        if (!cell.previousElementSibling && lines.length > 1) bad(`a heading is folded (${label})`);
        const side = cell.getAttribute("align");
        if (side === "right" && spare.some(([, e]) => Math.abs(e) > fs * 0.75)) bad(`align="right" has no effect (${label})`);
        if (side === "center" && spare.some(([a, e]) => Math.abs(a - e) > fs * 0.75)) bad(`align="center" has no effect (${label})`);
      }
    }
    return out;
  });
  if (tb.issues.length) fail(name, "tables", `${tb.issues.length} issue(s) in ${tb.cells} cells, e.g. ${tb.issues.slice(0, 6).join("; ")}`);
  else pass(`tables (${tb.cells} cells, ${tb.lines} lines: words whole, no line opened, what a cell chooses for itself kept)`);
  await tab.screenshot({ path: path.join(OUT, `${name}-tables.png`), fullPage: true });

  // 31. docs auto: per-paragraph word -> char fallback above 0.18em
  await tab.setViewportSize({ width: 1000, height: 1200 });
  await tab.goto(`${BASE}/docs-auto.html`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await tab.addScriptTag({ content: PROBE });
  const da = await tab.evaluate(() => {
    const snap = (els) =>
      els.map((el) => ({
        id: el.dataset.da || el.dataset.other,
        brk: el.getAttribute("data-ed-break"),
        auto: el.hasAttribute("data-ed-break-auto"),
        wb: getComputedStyle(el).wordBreak,
        fit: el.style.getPropertyValue("--ed-fit-offset"),
        lines: window.__lines(el).map((l) => l.text),
      }));
    const docsEls = [...document.querySelectorAll('[data-da^="docs-"]:not([data-da="docs-td"])')];
    const codeMixed = document.querySelector('[data-da="code-mixed"]');
    const latinOnly = document.querySelector('[data-da="latin-only"]');
    const wordEls = [document.querySelector('[data-da="own-word"]'), document.querySelector('[data-da="parent-word"]')];
    const otherEls = [
      ...document.querySelectorAll("[data-other]"),
      document.querySelector('[data-da="nested-editorial"]'),
      document.querySelector('[data-da="docs-td"]'),
    ];
    const explicitAuto = document.querySelector('[data-da="explicit-auto-0"]');
    const JA_RE = /[ぁ-んァ-ヶー一-龠]/g;
    const jaMaxOpen = (p) => {
      const lsEm = (parseFloat(getComputedStyle(p).letterSpacing) || 0) / (parseFloat(getComputedStyle(p).fontSize) || 16);
      const jaLines = window.__open(p).lines.slice(0, -1).filter((l) => (l.text.match(JA_RE) || []).length >= 4);
      return jaLines.length ? Math.max(0, ...jaLines.map((l) => l.openingEm)) + Math.max(0, lsEm) : 0;
    };

    // Measure what word alone would open to on each docs paragraph
    [...docsEls, codeMixed].forEach((p) => p.setAttribute("data-ed-break", "word"));
    window.__fit(document, { force: true });
    const wordOpen = docsEls.map((p) => {
      const lsEm = (parseFloat(getComputedStyle(p).letterSpacing) || 0) / (parseFloat(getComputedStyle(p).fontSize) || 16);
      return window.__open(p).maxOpeningEm + Math.max(0, lsEm);
    });
    const codeMixedWordJaOpen = jaMaxOpen(codeMixed);
    const latinWordOpen = window.__open(latinOnly).maxOpeningEm;
    window.__unwrap(document);
    [...docsEls, codeMixed].forEach((p) => {
      p.removeAttribute("data-ed-break");
      p.style.removeProperty("--ed-fit-offset");
    });

    // Run 1 at 328px
    window.__fit(document, { force: true });
    const first = snap(docsEls);
    const codeMixedSnap = snap([codeMixed])[0];
    const codeMixedAutoJaOpen = jaMaxOpen(codeMixed);
    const latinOnlySnap = snap([latinOnly])[0];
    const wordKept = snap(wordEls);
    const others = snap(otherEls);
    const expSwitched = explicitAuto.getAttribute("data-ed-break") === "char" && explicitAuto.hasAttribute("data-ed-break-auto");

    // Run 2 (without force, and with force: true) — idempotence
    window.__fit(document);
    const secondCached = snap(docsEls);
    window.__fit(document, { force: true });
    const secondForced = snap(docsEls);

    // Resize wide (560px) and back (328px)
    docsEls.forEach((p) => (p.style.width = "560px"));
    window.__fit(document);
    const wide = snap(docsEls);
    docsEls.forEach((p) => (p.style.width = "328px"));
    window.__fit(document);
    const back = snap(docsEls);

    // Unwrap restores attributes cleanly (removing auto-added data-ed-break while preserving author data-ed-break="auto")
    window.__unwrap(document);
    const unwrappedClean =
      [...docsEls, codeMixed, latinOnly].every((p) => !p.hasAttribute("data-ed-break") && !p.hasAttribute("data-ed-break-auto")) &&
      explicitAuto.getAttribute("data-ed-break") === "auto" &&
      !explicitAuto.hasAttribute("data-ed-break-auto") &&
      wordEls[0].getAttribute("data-ed-break") === "word";

    // Re-fit once more for the screenshot
    window.__fit(document, { force: true });
    return {
      beforeFit: window.__beforeFit,
      wordOpen,
      first,
      codeMixedSnap,
      codeMixedWordJaOpen,
      codeMixedAutoJaOpen,
      latinOnlySnap,
      latinWordOpen,
      wordKept,
      others,
      expSwitched,
      secondCached,
      secondForced,
      wide,
      back,
      unwrappedClean,
    };
  });

  // (1) Selective switching in docs (+ word fallback without JS, + unwrap cleanup)
  {
    const issues = [];
    if (da.beforeFit.wordBreak !== "keep-all" || da.beforeFit.soft !== "inline" || da.beforeFit.charOver !== "0.18em") {
      issues.push(`before JS expected word defaults + 0.18em, got ${JSON.stringify(da.beforeFit)}`);
    }
    const switched = da.first.filter((x) => x.auto && x.brk === "char" && x.wb === "normal");
    const kept = da.first.filter((x) => !x.auto && x.brk === null && x.wb === "keep-all");
    const wideKept = da.wide.filter((x) => !x.auto && x.brk === null && x.wb === "keep-all");
    if (!switched.length) issues.push("no over-open paragraph switched to char at 328px");
    if (!kept.length && !wideKept.length) issues.push("tight paragraphs never stayed at word");
    if (wideKept.length !== da.wide.length) issues.push(`at 560px expected all ${da.wide.length} to stay word, got ${wideKept.length}`);
    da.first.forEach((x, i) => {
      if (da.wordOpen[i] <= 0.175 && x.auto) issues.push(`${x.id} switched although word opened only ${da.wordOpen[i].toFixed(3)}em`);
    });
    if (!da.expSwitched) issues.push('explicit data-ed-break="auto" inside editorial did not switch');
    if (!da.unwrappedClean) issues.push("unwrapParagraphBalance did not restore data-ed-break / data-ed-break-auto");
    if (issues.length) fail(name, "docs auto (1: selective switch)", issues.join("; "));
    else pass("docs auto (1: selective switch)", `${switched.length}/${da.first.length} switched at 328px, 0/${da.wide.length} at 560px, unwrap clean`);
  }
  // (2) Explicit data-ed-break="word" never switches
  {
    const bad = da.wordKept.filter((x) => x.auto || x.wb !== "keep-all" || (x.id === "own-word" && x.brk !== "word"));
    if (bad.length) fail(name, "docs auto (2: explicit word)", JSON.stringify(bad));
    else pass("docs auto (2: explicit word)", "paragraph and ancestor data-ed-break=\"word\" stay keep-all");
  }
  // (3) Resize wide and back produces identical result
  {
    const diffs = da.first.filter((x, i) => JSON.stringify(x) !== JSON.stringify(da.back[i]));
    if (diffs.length) fail(name, "docs auto (3: resize round-trip)", JSON.stringify(diffs[0]));
    else pass("docs auto (3: resize round-trip)", "328px -> 560px -> 328px matches lines, attributes and offset");
  }
  // (4) Fitting twice produces identical result
  {
    const diffs = da.first.filter(
      (x, i) => JSON.stringify(x) !== JSON.stringify(da.secondCached[i]) || JSON.stringify(x) !== JSON.stringify(da.secondForced[i])
    );
    if (diffs.length) fail(name, "docs auto (4: idempotent refit)", JSON.stringify(diffs[0]));
    else pass("docs auto (4: idempotent refit)", "cached and forced second pass match first pass");
  }
  // (5) Non-docs presets (and nested presets / table cells inside docs) never switch
  {
    const bad = da.others.filter((x) => x.auto || x.brk !== null);
    if (bad.length) fail(name, "docs auto (5: non-docs untouched)", JSON.stringify(bad));
    else pass("docs auto (5: non-docs untouched)", `${da.others.length} paragraphs across 8 presets, nested editorial and td untouched`);
  }
  // (6) Code / Latin-only lines (< 4 Japanese chars) excluded from auto opening check
  {
    const issues = [];
    if (!(da.codeMixedSnap.auto && da.codeMixedSnap.brk === "char" && da.codeMixedSnap.wb === "normal")) {
      issues.push(`code-mixed did not switch to char: ${JSON.stringify(da.codeMixedSnap)}`);
    }
    if (!(da.codeMixedWordJaOpen > 0.18 && da.codeMixedAutoJaOpen <= da.codeMixedWordJaOpen - 0.02)) {
      issues.push(`code-mixed Japanese opening did not narrow (word ${da.codeMixedWordJaOpen.toFixed(3)}em -> auto ${da.codeMixedAutoJaOpen.toFixed(3)}em)`);
    }
    if (da.latinOnlySnap.auto || da.latinOnlySnap.brk !== null || da.latinOnlySnap.wb !== "keep-all") {
      issues.push(`latin-only did not stay word: ${JSON.stringify(da.latinOnlySnap)}`);
    }
    if (!(da.latinWordOpen > 0.18)) {
      issues.push(`latin-only fixture did not open past 0.18em (${da.latinWordOpen.toFixed(3)}em)`);
    }
    if (issues.length) fail(name, "docs auto (6: code & Latin exclusion)", issues.join("; "));
    else
      pass(
        "docs auto (6: code & Latin exclusion)",
        `code+JA switched (${da.codeMixedWordJaOpen.toFixed(3)}em -> ${da.codeMixedAutoJaOpen.toFixed(3)}em), Latin-only (${da.latinWordOpen.toFixed(3)}em) kept word`
      );
  }
  await tab.screenshot({ path: path.join(OUT, `${name}-docs-auto.png`), fullPage: true });

  // 7. CLS (Layout Instability API is Chromium-only)
  for (const [width, still] of [[390, false], [390, true], [1100, false], [1100, true]]) {
    const at = `${width}px${still ? ", allowReflow: false" : ""}`;
    await tab.setViewportSize({ width, height: 1000 });
    await tab.goto(`${BASE}/cls.html${still ? "?still" : ""}`);
    await tab.waitForFunction(() => window.__done === true, null, { timeout: 30000 });
    await tab.waitForTimeout(300);
    const cls = await tab.evaluate(() => ({ supported: window.__clsSupported, value: window.__cls }));
    if (!cls.supported) {
      pass(`cls @${at}`, "Layout Instability API not available, skipped");
    } else if (cls.value > 0.05) fail(name, "cls", `${cls.value.toFixed(4)} at ${at}`);
    else pass(`cls @${at}`, cls.value.toFixed(4));
    await tab.screenshot({ path: path.join(OUT, `${name}-cls-${width}${still ? "-still" : ""}.png`), fullPage: true });
  }
  await browser.close();
}
server.close();

console.log(failures.length ? `\n${failures.length} failure(s)` : "\nAll browser checks passed");
process.exit(failures.length ? 1 : 0);
