// Line-break levels by medium (改行の3段) and vertical figures (縦組みの数字).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  BREAK_LEVELS,
  BREAK_LEVEL_NAMES,
  DEFAULT_BREAK_LEVEL,
  resolveBreakLevel,
  findSoftBreakOffsets,
  findInnerBreakOffsets,
  planChunkBoxes,
  findKeepRanges,
  segmentJapaneseWords,
  segmentJapaneseBreaks,
  formatEditorialHtml,
  formatOpticalHeadingHtml,
  tokenizeOpticalUnits,
  computeLineOpenings,
  unwrapSoftFolds,
  measureLineOpenings,
  solveKnuthPlassLineBreaks,
} from "../web/editorial.mjs";
import {
  MEDIUM_PRESETS,
  MEDIUM_PRESET_NAMES,
  resolveMediumPreset,
  formatPresetCss,
  formatBreakLevelCss,
} from "../web/core/presets.mjs";
import * as fit from "../web/core/hakogumi-fit.mjs";
const { lineOpening, solveBreaksWithinAllowance } = fit;
import { tokenizeWaoSegment, waoTokenClass, NUMBER_GROUP_RE } from "../web/core/wao-tokens.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";
import { evaluateBlockIssues, estimateNaturalEm } from "../scripts/audit_web.mjs";
import { findChrome, launchChromeCdp } from "../scripts/lib/cdp.mjs";

const readRel = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const words = (t, o = {}) => segmentJapaneseWords(t, { softSplit: true, minTailChars: 0, ...o }).join("|");
const textOf = (html) => html.replace(/<[^>]+>/g, "");

const LEVEL_OF = {
  book: "char",
  magazine: "char",
  docs: "auto",
  editorial: "word",
  lp: "word",
  luxury: "word",
  ui: "phrase",
  slide: "phrase",
  poster: "phrase",
};

test("levels: four levels, 四分 for the book standard, per-paragraph 0.18em fallback for docs, about 0.3em for web body text, none for left-aligned UI", () => {
  assert.deepEqual([...BREAK_LEVEL_NAMES], ["char", "auto", "word", "phrase"]);
  assert.equal(BREAK_LEVELS.char.maxStretchEm, 0.25);
  assert.equal(BREAK_LEVELS.char.charOverEm, null);
  assert.equal(BREAK_LEVELS.char.wordBreak, "normal");
  assert.equal(BREAK_LEVELS.auto.maxStretchEm, 0.3);
  assert.equal(BREAK_LEVELS.auto.charOverEm, 0.18);
  assert.equal(BREAK_LEVELS.auto.softBreaks, true);
  assert.equal(BREAK_LEVELS.auto.linkBreaks, true);
  assert.equal(BREAK_LEVELS.auto.wordBreak, "keep-all");
  assert.equal(BREAK_LEVELS.word.maxStretchEm, 0.3);
  assert.equal(BREAK_LEVELS.word.charOverEm, null);
  assert.equal(BREAK_LEVELS.word.softBreaks, true);
  assert.equal(BREAK_LEVELS.word.wordBreak, "keep-all");
  assert.equal(BREAK_LEVELS.phrase.justify, false);
  assert.equal(BREAK_LEVELS.phrase.charOverEm, null);
  assert.equal(BREAK_LEVELS.phrase.softBreaks, false);
  assert.equal(DEFAULT_BREAK_LEVEL, "word");
  assert.equal(resolveBreakLevel(" CHAR "), "char");
  assert.equal(resolveBreakLevel(" AUTO "), "auto");
  assert.equal(resolveBreakLevel("nope"), "word");
  assert.equal(resolveBreakLevel(undefined, "phrase"), "phrase");
});

test("levels: every preset picks its level, in presets.mjs and in editorial-web.css alike", () => {
  const css = readRel("../assets/editorial-web.css");
  assert.deepEqual([...MEDIUM_PRESET_NAMES].sort(), Object.keys(LEVEL_OF).sort());
  for (const name of MEDIUM_PRESET_NAMES) {
    const p = MEDIUM_PRESETS[name];
    const upright = name === "book" || name === "magazine" || name === "docs";
    assert.equal(p.prose.breakLevel, LEVEL_OF[name], `${name} level`);
    // A level that justifies belongs to a justified preset, and the other way round
    assert.equal(BREAK_LEVELS[p.prose.breakLevel].justify, p.prose.justify, `${name} justify`);
    assert.equal(p.prose.verticalFigures, upright ? "upright" : "sideways", `${name} vertical figures`);
    const block = css.match(new RegExp(`\\[data-ed-preset="${name}"\\] \\{[^}]*\\}`));
    assert.ok(block, `${name} block`);
    for (const line of formatBreakLevelCss(LEVEL_OF[name])) assert.ok(block[0].includes(line.trim()), `${name}: ${line.trim()}`);
    assert.ok(block[0].includes(`--ed-vfig-up: ${upright ? 1 : 0};`), `${name} vfig`);
    for (const line of formatBreakLevelCss(LEVEL_OF[name])) assert.ok(formatPresetCss(name).includes(line), `${name} formatPresetCss`);
  }
  for (const lv of BREAK_LEVEL_NAMES) {
    const block = css.match(new RegExp(`\\[data-ed-break="${lv}"\\] \\{[^}]*\\}`));
    assert.ok(block, `[data-ed-break="${lv}"]`);
    for (const line of formatBreakLevelCss(lv)) assert.ok(block[0].includes(line.trim()), `${lv}: ${line.trim()}`);
  }
  const r = resolveMediumPreset("book");
  assert.deepEqual([r.breakLevel, r.maxStretchEm, r.charOverEm, r.verticalFigures], ["char", 0.25, null, "upright"]);
  const docs = resolveMediumPreset("docs");
  assert.deepEqual([docs.breakLevel, docs.maxStretchEm, docs.charOverEm, docs.verticalFigures], ["auto", 0.3, 0.18, "upright"]);
  assert.equal(resolveMediumPreset("book", { breakLevel: "word" }).breakLevel, "word");
  assert.equal(resolveMediumPreset("editorial", { breakLevel: "auto" }).charOverEm, 0.18);
  assert.equal(resolveMediumPreset(null).breakLevel, "word", "no preset: web body text");
  assert.equal(resolveMediumPreset("ui").maxStretchEm, null);
});

test("levels: auto sets --ed-char-over: 0.18em with word CSS defaults, and every non-auto preset or data-ed-break cancels it", () => {
  const css = readRel("../assets/editorial-web.css");
  // Without JS, auto has the exact word-level CSS custom properties plus --ed-char-over: 0.18em
  const wordVars = formatBreakLevelCss("word").filter((l) => !l.includes("--ed-char-over:"));
  const autoVars = formatBreakLevelCss("auto");
  for (const line of wordVars) assert.ok(autoVars.includes(line), `auto shares word declaration: ${line}`);
  assert.ok(autoVars.includes("  --ed-char-over: 0.18em;"));
  // Every non-docs preset cancels --ed-char-over so nested presets never inherit docs's 0.18em
  for (const name of MEDIUM_PRESET_NAMES) {
    const block = css.match(new RegExp(`\\[data-ed-preset="${name}"\\] \\{[^}]*\\}`))[0];
    const expected = name === "docs" ? "--ed-char-over: 0.18em;" : "--ed-char-over: none;";
    assert.ok(block.includes(expected), `[data-ed-preset="${name}"] must include ${expected}`);
  }
  // Every non-auto [data-ed-break] cancels --ed-char-over so nested overrides inside docs stay fixed
  for (const lv of ["char", "word", "phrase"]) {
    const block = css.match(new RegExp(`\\[data-ed-break="${lv}"\\] \\{[^}]*\\}`))[0];
    assert.ok(block.includes("--ed-char-over: none;"), `[data-ed-break="${lv}"] must cancel --ed-char-over`);
  }
  const autoBlock = css.match(/\[data-ed-break="auto"\] \{[^}]*\}/)[0];
  assert.ok(autoBlock.includes("--ed-char-over: 0.18em;"), '[data-ed-break="auto"] must set --ed-char-over: 0.18em');
});

test("stylesheet: the level decides word-break, the glue and whether soft folds are live", () => {
  const css = readRel("../assets/editorial-web.css");
  assert.match(css, /word-break: var\(--ed-word-break, keep-all\);/);
  assert.match(css, /wbr\[data-ed-soft\] \{\s*display: var\(--ed-soft-wbr, none\);/);
  assert.match(css, /wbr\[data-ed-soft="off"\] \{\s*display: none;/);
  assert.match(css, /\.ed-nowrap\[data-ed-glue\] \{\s*white-space: var\(--ed-glue-ws, nowrap\);/);
  assert.match(css, /\.ed-nowrap\[data-ed-glue\]\[data-ed-split\] \{\s*white-space: var\(--ed-split-ws, nowrap\);/);
  // Soft folds are live only where the paragraph is justified; a left-aligned paragraph keeps its words
  const left = css.match(/\.ed-prose-left \{[^}]*\}/)[0];
  assert.ok(left.includes("word-break: keep-all;") && left.includes("--ed-soft-wbr: none;"), left);
  // An inseparable group stays nowrap at every level: no rule releases `[data-ed-keep]`
  assert.ok(!/\[data-ed-keep\][^{]*\{[^}]*white-space/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")));
  // Print (PDF pipeline) stays at phrase level: soft folds give no break there
  assert.match(readRel("../assets/editorial-hakogumi.css"), /wbr\[data-ed-soft\] \{\s*display: none;/);
  // Inner folds are dormant in every stylesheet state; only the fitter's `="on"` makes one a break opportunity
  assert.match(css, /wbr\[data-ed-inner\] \{\s*display: none;/);
  assert.match(css, /wbr\[data-ed-inner="on"\] \{\s*display: inline;/);
  assert.match(readRel("../assets/editorial-hakogumi.css"), /wbr\[data-ed-inner\] \{\s*display: none;/);
});

test("word level: a line may also break before a particle that follows a content word", () => {
  assert.equal(words("読みやすさは大きく変わります。"), "読みやすさ|は|大きく|変わります。");
  assert.equal(words("見積もりを出します。"), "見積もり|を|出します。");
  assert.equal(words("東京から大阪まで、新幹線より速い。"), "東京|から|大阪|まで、|新幹線|より|速い。");
  assert.equal(words("書籍と記事と画面では違います。"), "書籍|と|記事|と|画面|では|違います。");
  assert.equal(words("Quote Simulatorに置き換えます。", { protect: ["Quote Simulator"] }), "Quote Simulator|に|置き換えます。");
  // Without `softSplit` the chunks are the phrase units, unchanged
  assert.equal(segmentJapaneseWords("読みやすさは大きく変わります。", { minTailChars: 0 }).join("|"), "読みやすさは|大きく|変わります。");
});

test("word level: no fold inside an inflection or a word, and never a single character left alone", () => {
  // Inflections and adverbs the dictionary cuts apart stay whole
  assert.equal(words("静かに読んで、急いで帰る。"), "静かに|読んで、|急いで|帰る。");
  // The copula is not a particle
  assert.equal(words("68％でした。"), "68％でした。");
  assert.equal(words("これがそれです。いいですね。行きますよ。"), "これ|が|それです。|いいですね。|行きますよ。");
  // One character is not left alone before a fold
  assert.equal(words("目につくものを特に選び、本を読む。"), "目につく|もの|を|特に|選び、|本を|読む。");
  assert.equal(words("行の折り返し"), "行の|折り返し");
  // The pure function agrees: boundaries the dictionary found inside `静かに` give no fold
  assert.deepEqual(findSoftBreakOffsets("静かに", [2]), []);
  assert.deepEqual(findSoftBreakOffsets("見積もりを", [4]), [4]);
  assert.deepEqual(findSoftBreakOffsets("気温は", [2]), [2]);
});

test("word level: a line may break between number groups, never inside one", () => {
  assert.equal(words("受付は10:30〜18:00です。"), "受付|は|10:30〜|18:00です。");
  assert.equal(words("2026年12月4日に開きます。"), "2026年|12月|4日|に|開きます。");
  for (const t of ["¥12,800です。", "25℃前後", "10:30から", "30万円から"]) {
    const soft = segmentJapaneseBreaks(t, { minTailChars: 0 }).flatMap((c) => c.soft.map((o) => c.text.slice(0, o)));
    for (const head of soft) assert.ok(!/[0-9¥:,.]$/.test(head) || /[0-9]$/.test(head), `${t}: fold after ${head}`);
    assert.ok(!soft.some((h) => /^(?:¥|¥12|¥12,|10|10:|25|30|30万)$/.test(h)), `${t}: ${soft}`);
  }
});

test("word level: the last line of a block never ends up as a stub", () => {
  const tail = segmentJapaneseBreaks("とても長い説明のあとで結論を言う。", { minTailChars: 4 });
  const last = tail[tail.length - 1];
  for (const off of last.soft) assert.ok(Array.from(last.text.slice(off).replace(/[。、]/g, "")).length >= 4, last.text);
});

const dictBounds = (w) => {
  const out = [];
  let at = 0;
  for (const part of new Intl.Segmenter("ja", { granularity: "word" }).segment(w)) {
    if (at > 0) out.push(at);
    at += part.segment.length;
  }
  return out;
};
const innerOf = (w) => {
  const soft = findSoftBreakOffsets(w, dictBounds(w));
  const inner = findInnerBreakOffsets(w, dictBounds(w), soft);
  let out = "";
  let at = 0;
  for (const off of inner) {
    out += w.slice(at, off) + "／";
    at = off;
  }
  return out + w.slice(at);
};

test("inner folds: only at the seam of a compound, two characters on each side, never inside okurigana or katakana", () => {
  // A kanji that follows a kanji stem and its okurigana opens a new part of the compound
  assert.equal(innerOf("お問い合わせください"), "お問い／合わせください");
  assert.equal(innerOf("置き換えます。"), "置き／換えます。");
  assert.equal(innerOf("折り返さず、"), "折り／返さず、");
  assert.equal(innerOf("引っ越しの"), "引っ／越しの");
  assert.equal(innerOf("取り扱いを"), "取り／扱いを");
  // Never inside okurigana, an inflection or a hiragana word; never inside katakana or Latin
  assert.equal(innerOf("読みやすさは"), "読みやすさは");
  assert.equal(innerOf("入っていけます"), "入っていけます");
  assert.equal(innerOf("進められるよう、"), "進められるよう、");
  assert.equal(innerOf("スマートフォンの"), "スマートフォンの");
  assert.equal(innerOf("Simulatorに"), "Simulatorに");
  // A kanji that only closes the word before it is no seam (`組み方`, `買い物`, `使い方`)
  assert.equal(innerOf("組み方です。"), "組み方です。");
  assert.equal(innerOf("買い物を"), "買い物を");
  assert.equal(innerOf("使い方を"), "使い方を");
  // A one-character prefix is not left alone, and hiragana alone is no stem (`その場で`)
  assert.equal(innerOf("お知らせします"), "お知らせします");
  assert.equal(innerOf("その場で"), "その場で");
  // Never where a soft fold already is, and the last line of a block keeps its tail
  assert.deepEqual(findInnerBreakOffsets("取り扱いを", dictBounds("取り扱いを"), [2]), []);
  assert.deepEqual(findInnerBreakOffsets("置き換えます。", dictBounds("置き換えます。"), [], { minTailChars: 6 }), []);
});

test("inner folds: in the markup they are dormant wbr of their own; chunks and split helpers carry them", () => {
  const chunks = segmentJapaneseBreaks("フォームの「お問い合わせください」を、Quote Simulatorに置き換えます。", { protect: ["Quote Simulator"], minTailChars: 0 });
  const withInner = chunks.filter((c) => c.inner.length).map((c) => c.text.slice(0, c.inner[0]) + "／" + c.text.slice(c.inner[0]));
  assert.deepEqual(withInner, ["「お問い／合わせ", "置き／換えます。"]);
  assert.equal(
    segmentJapaneseWords("語の途中でも折り返さず、保ちます。", { softSplit: true, innerSplit: true, minTailChars: 0 }).join("|"),
    "語の|途中|でも|折り|返さず、|保ちます。"
  );
  const src = "<p>問い合わせフォームの「お問い合わせください」を、その場で置き換えます。</p>";
  const html = formatEditorialHtml(src);
  assert.equal(textOf(html), textOf(src));
  assert.ok(html.includes("「お問い<wbr data-ed-inner>合わせ"), html);
  assert.ok(html.includes("置き<wbr data-ed-inner>換えます。"), html);
  assert.ok(!/data-ed-inner="on"/.test(html), "never on in the markup");
  assert.equal(formatEditorialHtml(html), html, "idempotent");
  assert.ok(!formatEditorialHtml(src, { innerBreaks: false }).includes("data-ed-inner"));
  assert.ok(formatEditorialHtml(src, { innerBreaks: false }).includes("data-ed-soft"));
  assert.ok(!formatEditorialHtml(src, { softBreaks: false }).includes("data-ed-inner"), "phrase-level markup has neither fold");
  // No nowrap box spans an inner fold, and a fold never falls inside an inseparable group
  const plan = planChunkBoxes("「ここ」を取り扱い", [4], { inner: [7] });
  assert.deepEqual(plan.parts.map((p) => p.fold), [null, "soft", "inner"]);
  assert.equal(plan.outerGlue && plan.split, true, "the outer box is the one the level opens");
  assert.deepEqual(planChunkBoxes("30万円から", [], { inner: [2] }).parts.map((p) => p.fold), [null]);
});

test("inseparable groups: figure + unit or counter and kanji numbers get a box only where the browser would break", () => {
  const t = "初期費用は30万円、5㎜と二〇二六年と25℃と¥12,800";
  const kept = findKeepRanges(t).map(([a, b]) => t.slice(a, b));
  assert.deepEqual(kept, ["30万円、", "5㎜", "二〇二六"]);
  // Natively unbreakable figures need no box
  assert.deepEqual(findKeepRanges("25℃"), []);
  assert.deepEqual(findKeepRanges("¥12,800"), []);
  assert.deepEqual(findKeepRanges("10:30"), []);
  // A protected term is one group
  assert.deepEqual(findKeepRanges("新製品の青空文庫です", { protect: ["青空文庫"] }), [[4, 8]]);
  // A space inside a protected term stays a break opportunity, and a part in Latin letters needs no box
  assert.deepEqual(findKeepRanges("表はGoogle Sheetsに置く", { protect: ["Google Sheets"] }), []);
  assert.deepEqual(findKeepRanges("XBR 見積もりシステムを使う", { protect: ["XBR 見積もりシステム"] }), [[4, 12]]);
});

test("boxes: keep spans hold at every level, split glue opens with its fold, plain chunks get no box", () => {
  assert.deepEqual(planChunkBoxes("気温は", [2]), {
    outerGlue: false,
    split: false,
    parts: [
      { glue: false, fold: null, runs: [{ text: "気温", keep: false }] },
      { glue: false, fold: "soft", runs: [{ text: "は", keep: false }] },
    ],
  });
  // `」／は`: the browser would break there anyway, so the box must open while the fold is live
  const split = planChunkBoxes("「ここ」は", [4]);
  assert.equal(split.outerGlue, true);
  assert.equal(split.split, true);
  // A fold never falls inside an inseparable group
  const kept = planChunkBoxes("30万円から", [2, 4]);
  assert.deepEqual(kept.parts.map((p) => p.runs.map((r) => (r.keep ? `[${r.text}]` : r.text)).join("")), ["[30万円]", "から"]);
});

test("markup: one markup for all levels; soft folds are marked, text is untouched, output is idempotent", () => {
  const src = "<p>説明会は12月4日の14:00から、本社3階の会議室で開きます。参加費は¥12,800、初期費用は30万円からです。</p>";
  const html = formatEditorialHtml(src);
  assert.equal(textOf(html), textOf(src), "text unchanged");
  assert.ok(html.includes("説明会<wbr data-ed-soft>"), html);
  assert.ok(html.includes('<span class="ed-nowrap" data-ed-keep>'), html);
  assert.ok(/data-ed-keep>(?:<[^>]+>)*30(?:<[^>]+>)*万円/.test(html), `30万円 boxed: ${html}`);
  assert.ok(!/¥<wbr|12<wbr|,<wbr|14<wbr|14:<wbr/.test(html), `no opportunity inside a figure: ${html}`);
  assert.equal(formatEditorialHtml(html), html, "idempotent");
  // Phrase-level markup on request
  const phrase = formatEditorialHtml(src, { softBreaks: false });
  assert.ok(!phrase.includes("data-ed-soft"), phrase);
  assert.equal(textOf(phrase), textOf(src));
  // A fold inside an input that already carries soft folds is not doubled
  assert.equal((formatEditorialHtml(html).match(/data-ed-soft/g) || []).length, (html.match(/data-ed-soft/g) || []).length);
});

test("markup: a second pass gives the same HTML where a glued chunk holds an inner fold", () => {
  for (const src of ["<p>「お問い合わせ」は無料です。</p>", "<p>「引っ越し」を手伝う。</p>"]) {
    for (const opts of [{}, { direction: "vertical" }]) {
      const once = formatEditorialHtml(src, opts);
      assert.ok(once.includes("<wbr data-ed-inner>"), once);
      assert.equal(formatEditorialHtml(once, opts), once);
    }
  }
  // A fold the fitter turned on or off is derived again too, and leaves with the option that emits it
  const saved = formatEditorialHtml("<p>「引っ越し」を手伝う。</p>").replace("data-ed-inner>", 'data-ed-inner="on">').replace("data-ed-soft>", 'data-ed-soft="off">');
  assert.equal(formatEditorialHtml(saved), formatEditorialHtml("<p>「引っ越し」を手伝う。</p>"));
  assert.ok(!formatEditorialHtml(saved, { innerBreaks: false }).includes("data-ed-inner"));
});

test("markup: an empty box parts a mark that may hang from a nowrap box after the fold, and only there", () => {
  const gap = "<span data-ed-gap></span>";
  const html = formatEditorialHtml("<p>軽くなりました。1回の充電で、USB-Cでも使えます。約8万人が、この5年で。</p>");
  assert.equal(html.split(gap).length - 1, 2, html);
  assert.ok(html.includes(`軽くなりました。<wbr>${gap}<span class="ed-nowrap" data-ed-keep>`), html);
  assert.ok(html.includes("約<span class=\"ed-nowrap\" data-ed-keep>"), html);
  assert.equal(formatEditorialHtml(html), html, "a second pass adds nothing");
  assert.equal(html.replace(/<[^>]+>/g, ""), "軽くなりました。1回の充電で、USB-Cでも使えます。約8万人が、この5年で。");
  assert.ok(formatEditorialHtml("<p><b>任せる。</b>0.5泊です。</p>").includes(`。</b><wbr>${gap}<span class="ed-nowrap"`));
  assert.ok(!formatEditorialHtml("<p>任せる。Slackで、送ります。明日は（税込）です。</p>").includes(gap));
});

test("markup: rehype emits the same folds and boxes as the HTML formatter", () => {
  const kebab = (k) => k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
  const toHtml = (n) => {
    if (n.type === "text") return n.value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (n.type === "root") return n.children.map(toHtml).join("");
    let attrs = "";
    for (const [k, v] of Object.entries(n.properties || {})) {
      if (k === "className") attrs += ` class="${[].concat(v).join(" ")}"`;
      else attrs += v === "" ? ` ${kebab(k)}` : ` ${kebab(k)}="${v}"`;
    }
    return n.tagName === "wbr" ? `<wbr${attrs}>` : `<${n.tagName}${attrs}>${(n.children || []).map(toHtml).join("")}</${n.tagName}>`;
  };
  const T = (value) => ({ type: "text", value });
  const El = (tagName, children) => ({ type: "element", tagName, properties: {}, children });
  for (const kids of [
    [T("詳細は「ここ」は68％でした。受付は10:30〜18:00です。")],
    [T("価格は"), El("strong", [T("12,800円")]), T("です。見積もり"), El("em", [T("を")]), T("出します。")],
    [T("軽くなりました。1回の充電で、USB-Cでも使えます。約8万人が、この5年で。"), El("strong", [T("任せる。")]), T("0.5泊です。")],
    [T("フォームの「お問い合わせください」を、その場で置き換えます。語の途中でも折り返さず、保ちます。")],
  ]) {
    const tree = { type: "root", children: [El("p", JSON.parse(JSON.stringify(kids)))] };
    rehypeEditorial({ preset: "editorial", breakLevel: "char" })(tree);
    const viaRehype = toHtml(tree);
    const viaHtml = formatEditorialHtml(toHtml({ type: "root", children: [El("p", kids)] }));
    assert.ok(viaRehype.startsWith('<p class="ed-prose" data-ed-preset="editorial" data-ed-break="char">'), viaRehype);
    assert.equal(viaRehype.replace(/^<p[^>]*>/, "<p>"), viaHtml);
  }
  const noSoft = { type: "root", children: [El("p", [T("受付は10:30〜18:00です。")])] };
  rehypeEditorial({ softBreaks: false })(noSoft);
  assert.ok(!JSON.stringify(noSoft).includes("dataEdSoft"));
  const inner = (opts) => {
    const tree = { type: "root", children: [El("p", [T("語の途中でも折り返さず、保ちます。")])] };
    rehypeEditorial(opts)(tree);
    return JSON.stringify(tree).includes("dataEdInner");
  };
  assert.equal(inner({}), true);
  assert.equal(inner({ innerBreaks: false }), false);
  assert.equal(inner({ softBreaks: false }), false);
});

test("markup: React element mode emits the same folds and boxes, and breakLevel sets data-ed-break", () => {
  // Runs in a separate Node process with a minimal stand-in for "react", like the client test, so it needs no
  // node_modules.
  const stub = `
    export const Fragment = Symbol.for("stub.fragment");
    const mk = (type, props, children) => { const p = { ...(props || {}) }; const key = p.key ?? null; delete p.key;
      if (children.length === 1) p.children = children[0]; else if (children.length > 1) p.children = children;
      return { $$stub: true, type, props: p, key }; };
    export function createElement(type, props, ...children) { return mk(type, props, children); }
    export function isValidElement(x) { return !!x && typeof x === "object" && x.$$stub === true; }
    export function cloneElement(el, props, ...children) { return mk(el.type, { ...el.props, ...(props || {}) }, children); }
    const flat = (c, out = []) => { if (c == null || typeof c === "boolean") return out; if (Array.isArray(c)) { for (const x of c) flat(x, out); return out; } out.push(c); return out; };
    export const Children = { toArray: (c) => flat(c), forEach: (c, fn) => flat(c).forEach(fn) };
    export default { Fragment, createElement, isValidElement, cloneElement, Children };
  `;
  const stubUrl = `data:text/javascript;base64,${Buffer.from(stub).toString("base64")}`;
  const hook = `export async function resolve(s, c, n) { if (s === "react") return { shortCircuit: true, url: ${JSON.stringify(stubUrl)} }; return n(s, c); }`;
  const hookUrl = `data:text/javascript;base64,${Buffer.from(hook).toString("base64")}`;
  const reactUrl = new URL("../web/react.mjs", import.meta.url).href;
  const editorialUrl = new URL("../web/editorial.mjs", import.meta.url).href;
  const probe = `
    import { register } from "node:module";
    register(${JSON.stringify(hookUrl)});
    const { Fragment, createElement } = await import(${JSON.stringify(stubUrl)});
    const R = await import(${JSON.stringify(reactUrl)});
    const E = await import(${JSON.stringify(editorialUrl)});
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const toHtml = (node) => {
      if (node == null || typeof node === "boolean") return "";
      if (Array.isArray(node)) return node.map(toHtml).join("");
      if (typeof node === "string" || typeof node === "number") return esc(node);
      if (node.type === Fragment) return toHtml(node.props.children);
      if (typeof node.type === "function") return toHtml(node.type(node.props));
      const { children, className, style, dangerouslySetInnerHTML, suppressHydrationWarning, ...rest } = node.props;
      let attrs = className ? ' class="' + className + '"' : "";
      for (const [k, v] of Object.entries(rest)) attrs += v === "" ? " " + k : " " + k + '="' + v + '"';
      if (node.type === "wbr") return "<wbr" + attrs + ">";
      return "<" + node.type + attrs + ">" + (dangerouslySetInnerHTML ? dangerouslySetInnerHTML.__html : toHtml(children)) + "</" + node.type + ">";
    };
    for (const t of ["詳細は「ここ」は68％でした。受付は10:30〜18:00です。", "説明会は12月4日の14:00から、初期費用は30万円からです。", "軽くなりました。1回の充電で、USB-Cでも使えます。約8万人が、この5年で。"]) {
      const a = E.formatEditorialHtml(t);
      const b = toHtml(R.renderEditorialNodes(t, {}));
      if (a !== b) throw new Error("React differs from HTML:\\n" + a + "\\n" + b);
      const v = "発行日は2026/12/23、改訂は2026-12-23付です。";
      if (E.formatEditorialHtml(v, { direction: "vertical" }) !== toHtml(R.renderEditorialNodes(v, { direction: "vertical" }))) throw new Error("React differs from HTML in vertical text");
      if (toHtml(R.renderEditorialNodes(t, { softBreaks: false })).includes("data-ed-soft")) throw new Error("softBreaks: false still emits folds");
    }
    const el = toHtml(createElement(R.EditorialText, { preset: "book", breakLevel: "word", htmlMode: false }, "価格は", createElement("strong", null, "12,800円"), "です。"));
    if (!el.startsWith('<p class="ed-prose" data-ed-preset="book" data-ed-break="word">')) throw new Error(el);
    if (!el.includes('<strong><span class="ed-nowrap" data-ed-keep><span class="ed-num ed-as-s ed-as-e" data-ed-as>12,800</span>円</span></strong>')) throw new Error(el);
    const plain = toHtml(createElement(R.EditorialText, { preset: "editorial" }, "受付は10:30〜18:00です。"));
    if (!plain.includes("data-ed-soft") || plain.includes("data-ed-break")) throw new Error(plain);
    console.log("REACT_OK");
  `;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", probe], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.ok(out.includes("REACT_OK"), out);
});

test("fitter: line openings are slack over gaps, the last line is free; soft folds cost a little and unwrap is inert without a DOM", () => {
  const lines = [
    { endPx: 950, units: 21, endsWithUnit: true }, // 50px short over 20 gaps at 16px = 0.15625em
    { endPx: 1000, units: 20, endsWithUnit: true },
    { endPx: 400, units: 8, endsWithUnit: true },
  ];
  const o = computeLineOpenings(lines, 1000, 16);
  assert.ok(Math.abs(o[0] - 50 / 20 / 16) < 1e-9, String(o[0]));
  assert.equal(o[1], 0);
  assert.equal(o[2], 0, "last line");
  assert.equal(unwrapSoftFolds(null), 0);
  assert.equal(measureLineOpenings(null), null);
  // Two ways to set four chunks on three lines, equally good: the solver breaks at the phrase boundary, not the fold
  const seg = (i, softAfter) => ({ startPx: i * 100, endPx: i * 100 + 100, visLen: 5, coreLen: 5, justSlots: 5, softAfter });
  const solve = (softIdx) =>
    solveKnuthPlassLineBreaks([0, 1, 2, 3].map((i) => seg(i, i === softIdx)), { targetLines: 3, contentDimPx: 205, fontSizePx: 20, minLastCore: 1 }).breaks;
  assert.deepEqual(solve(-1), [0, 2], "no folds: first chunk alone");
  assert.deepEqual(solve(0), [1, 2], "a fold after the first chunk: the break moves to the phrase boundary");
  assert.deepEqual(solve(1), [0, 2]);
  // An inner fold splits a word: the composer takes it to close a wide-open line, not for a small gain.
  // Three lines of 10em. The second and third chunk are one word with a fold between them: with whole words the first
  // line holds 6em (0.8em per gap), with the fold it holds 9em.
  const chunk = (startEm, widthEm, innerAfter = false) => ({ startPx: startEm * 20, endPx: (startEm + widthEm) * 20, visLen: widthEm, coreLen: widthEm, justSlots: widthEm, innerAfter });
  const wide = (cost) =>
    solveKnuthPlassLineBreaks([chunk(0, 6), chunk(6, 3, true), chunk(9, 4), chunk(13, 3), chunk(16, 5), chunk(21, 4)], {
      targetLines: 3, contentDimPx: 205, fontSizePx: 20, minLastCore: 1, ...(cost === undefined ? {} : { innerBreakCost: cost }),
    }).breaks;
  assert.deepEqual(wide(), [1, 3], "the fold closes a line that would open 0.8em");
  assert.deepEqual(wide(1e6), [0, 3], "priced out, every word stays whole");
  // Where whole words already set well, the fold is left alone: 9 + 9 + 4 against 5|4 + 9 + 4
  const fine = solveKnuthPlassLineBreaks([chunk(0, 5, true), chunk(5, 4), chunk(9, 9), chunk(18, 4), chunk(22, 3)], {
    targetLines: 3, contentDimPx: 205, fontSizePx: 20, minLastCore: 1,
  }).breaks;
  assert.deepEqual(fine, [1, 2]);
});

test("fitter: a line's opening counts every gap the browser widens, and no space it does not", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  // 32px short at 16px (2em). 11 Japanese characters, the last one at the line end: 10 gaps
  const line = { slackPx: 32, units: 11, endsWithUnit: true, seams: 0, spaces: 0 };
  near(lineOpening(line, 16).openEm, 0.2);
  near(lineOpening(line, 16).peakEm, 0.2);
  // `は¥12,800（税込）`: the seam after the figures opens too, and the character there carries two spaces in its box
  near(lineOpening({ ...line, units: 10, seams: 1 }, 16).openEm, 0.2);
  near(lineOpening({ ...line, units: 10, seams: 1 }, 16).peakEm, 0.4);
  // Where the engine fills the line itself (Stage 4), only the space after Japanese characters opens
  near(lineOpening({ ...line, seams: 5, spaces: 3 }, 16, { afterUnitsOnly: true }).openEm, 0.2);
  // `form.pdf に`: nothing after a Japanese character to open, so the browser opens the word space
  const one = { slackPx: 40, units: 1, endsWithUnit: true, seams: 1, spaces: 1 };
  near(lineOpening(one, 16, { afterUnitsOnly: true }).seenEm, 1);
  near(lineOpening({ ...one, spaces: 0 }, 16, { afterUnitsOnly: true }).seenEm, 0.3125);
  near(lineOpening({ ...line, slackPx: -3 }, 16).openEm, 0);
});

test("fitter: a line of Latin letters alone weighs less than Japanese text set apart", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  // The same 6em: eight places, one place, none (a piece of a URL)
  assert.ok(typeof fit.seenOpening === "function", "lines are weighed by how open they look");
  near(fit.seenOpening(6, 8), 0.75);
  near(fit.seenOpening(6, 2), 2);
  near(fit.seenOpening(6, 1), 2.4);
  near(fit.seenOpening(6, 0), 0.75);
  near(fit.seenOpening(-1, 0), 0);
  // A space inside a `<code>` is a place a browser opens, where the line has no other
  const code = { slackPx: 48, units: 0, endsWithUnit: false, seams: 0, spaces: 0, codeSpaces: 1 };
  near(lineOpening(code, 16).seenEm, 1);
  near(lineOpening({ ...code, codeSpaces: 0 }, 16).seenEm, 3 / 8);

  // `案内は` + a URL that folds after its host + Japanese text, on lines of 200px at 10px. Japanese segments are given by
  // their length in characters, Latin ones by their width
  const ja = (n) => ({ w: n * 10, coreLen: n, units: n, firstUnit: true, lastUnit: true });
  const latin = (w) => ({ w, coreLen: Math.round(w / 6), units: 0, firstUnit: false, lastUnit: false });
  const plan = (list, extra) => {
    let at = 0;
    const segs = list.map(({ w, ...g }) => {
      const seg = { startPx: at, endPx: at + w, seams: 0, spaces: 0, ...g };
      at += w;
      return seg;
    });
    return solveBreaksWithinAllowance(segs, { targetLines: 3, contentDimPx: 200, fontSizePx: 10, minLastCore: 1, safetyMarginPx: 0, ...extra });
  };
  // The URL (40px + 110px) can stand alone, 5em short, below 17 characters that close to the edge; or take in the last
  // 5 of them, and the 12 left over stand 0.73em apart
  const got = plan([ja(12), ja(5), latin(40), latin(110), ja(8), ja(9)]);
  assert.deepEqual(got.breaks, [1, 3]);
  near(got.maxSeenEm, 5 / 8);
  // Where it ends far short, it counts: 9em
  assert.deepEqual(plan([ja(12), ja(5), latin(110), ja(10), ja(8)]).breaks, [0, 2]);
});

test("fitter: past the allowance, the widest line comes first and evenness second; the line count never changes", () => {
  // Chunks of whole characters at 10px, on lines of 200px (20 characters)
  const plan = (widths, targetLines, extra = {}) => {
    let at = 0;
    const segs = widths.map((w) => {
      const seg = { startPx: at, endPx: at + w * 10, coreLen: w, units: w, seams: 0, spaces: 0, firstUnit: true, lastUnit: true };
      at += w * 10;
      return seg;
    });
    return solveBreaksWithinAllowance(segs, { targetLines, contentDimPx: 200, fontSizePx: 10, minLastCore: 1, safetyMarginPx: 0, ...extra });
  };
  // Every other way to set the same chunks on the same number of lines
  const everyWay = (widths, lines) => {
    const out = [];
    const walk = (i, left, worst) => {
      let n = 0;
      for (let j = i; j < widths.length; j++) {
        n += widths[j];
        if (n > 20) return;
        if (left === 1) {
          if (j === widths.length - 1) out.push(worst);
        } else if (j < widths.length - 1) walk(j + 1, left - 1, Math.max(worst, (20 - n) / (n - 1)));
      }
    };
    walk(0, lines, 0);
    return out;
  };
  let seed = 7;
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  let solved = 0;
  let improved = 0;
  for (let k = 0; k < 400; k++) {
    const widths = Array.from({ length: 8 + next(6) }, () => 3 + next(9));
    // The browser's own lines (first fit) give the line count
    const first = [];
    for (const w of widths) {
      if (first.length && first[first.length - 1] + w <= 20) first[first.length - 1] += w;
      else first.push(w);
    }
    const plain = Math.max(0, ...first.slice(0, -1).map((n) => (20 - n) / (n - 1)));
    const sol = plan(widths, first.length);
    if (first.length < 2) continue;
    assert.ok(sol, `${widths}: first fit is itself a way to set it`);
    assert.equal(sol.lineRanges.length, first.length);
    assert.deepEqual(sol.lineRanges.map(([a, b]) => b - a + 1).reduce((x, y) => x + y, 0), widths.length);
    const least = Math.min(...everyWay(widths, first.length));
    assert.ok(sol.maxOpenEm <= Math.max(0.3, least) + 1e-9, `${widths} on ${first.length}: ${sol.maxOpenEm}em, ${least}em is possible`);
    solved++;
    if (plain > 0.3 && sol.maxOpenEm < plain - 0.05) improved++;
  }
  assert.ok(solved > 300 && improved > 30, `${solved} solved, ${improved} closed a line`);
  // Nothing fits in too few lines, or in more lines than there are chunks
  assert.equal(plan([19, 19, 19], 2), null);
  assert.equal(plan([19, 19], 3), null);
  assert.equal(solveBreaksWithinAllowance(null, { targetLines: 2, contentDimPx: 100 }), null);
});

test("fitter: tracking counts as opening, a tightening one lets a line take more, and words can be kept whole", () => {
  // Chunks of whole characters at 10px on lines of 200px; `inner` lists the chunks that end inside a word
  const segsOf = (widths, inner = []) => {
    let at = 0;
    return widths.map((w, i) => {
      const seg = { startPx: at, endPx: at + w * 10, coreLen: w, units: w, seams: 0, spaces: 0, firstUnit: true, lastUnit: true, tracked: w, innerAfter: inner.includes(i) };
      at += w * 10;
      return seg;
    });
  };
  const plan = (segs, extra) => solveBreaksWithinAllowance(segs, { targetLines: 2, contentDimPx: 200, fontSizePx: 10, minLastCore: 1, safetyMarginPx: 0, ...extra });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

  // 16 characters leave 40px over 15 gaps, whether the justification opens them or the tracking does
  near(plan(segsOf([10, 6, 5, 9])).maxOpenEm, 40 / 15 / 10);
  near(plan(segsOf([10, 6, 5, 9]), { offsetPx: 0.4 }).maxOpenEm, 40 / 15 / 10);
  // 20.5 characters fit only when each gives up 0.25px, and what they give up goes to the gaps
  assert.deepEqual(plan(segsOf([10, 10.5, 9])).breaks, [0]);
  const tight = plan(segsOf([10, 10.5, 9]), { offsetPx: -0.25 });
  assert.deepEqual(tight.breaks, [1]);
  near(tight.maxOpenEm, (200 - 205 + 0.25 * 20.5) / 19.5 / 10);
  // A tracking that would push a line past the edge is not planned for
  assert.deepEqual(plan(segsOf([10, 10, 9]), { offsetPx: 0.1 }).breaks, [0]);

  // The fold inside the word closes the line; with whole words the line stays open
  const split = segsOf([12, 8, 6, 4], [1]);
  assert.deepEqual(plan(split).breaks, [1]);
  assert.deepEqual(plan(split, { wholeWords: true }).breaks, [0]);
  // …and nothing is planned where only that fold would do
  assert.equal(plan(segsOf([12, 8, 15], [0, 1]), { wholeWords: true }), null);
});

test("audit: character-level text is not reported as split words; soft folds are legitimate at the word level", () => {
  const line = (text, top) => ({ text, top, left: 0, right: 320, width: 320 });
  const blk = (extra) => ({
    tag: "p",
    textAlign: "left",
    fontSize: 16,
    contentWidth: 320,
    rawText: "読みやすさは大きく変わります。",
    lines: [line("読みやすさ", 0), line("は大きく変わります。", 30)],
    ...extra,
  });
  assert.ok(evaluateBlockIssues(blk({})).some((i) => i.type === "MID_WORD"), "phrase level: 読みやすさ／は is a split");
  assert.ok(!evaluateBlockIssues(blk({ softBreaks: true })).some((i) => i.type === "MID_WORD"), "word level: a fold");
  const charBlk = blk({ wordBreak: "normal", lines: [line("読みやす", 0), line("さは大きく変わります。", 30)] });
  assert.ok(!evaluateBlockIssues(charBlk).some((i) => i.type === "MID_WORD"), "char level");
  // Kinsoku still applies at the char level
  const bad = blk({ wordBreak: "normal", rawText: "変わります。そして", lines: [line("変わります", 0), line("。そして", 30)] });
  assert.ok(evaluateBlockIssues(bad).some((i) => i.type === "KINSOKU"));
});

test("vertical figures: a figure joined by symbols is one sideways run; 1–2 digits stay 縦中横; 3+ digits are marked", () => {
  const v = (t) =>
    tokenizeWaoSegment(t, { direction: "vertical" })
      .map((x) => (x.type === "text" ? x.value : `[${x.type}${x.figure ? ":" + x.figure : ""} ${x.value}]`))
      .join("");
  assert.equal(v("当日は10:30〜18:00で受付"), "当日は[latin:group 10:30]〜[latin:group 18:00]で受付");
  assert.equal(v("参加費は¥12,800、別に3,000円"), "参加費は[latin:group ¥12,800]、別に[latin:group 3,000]円");
  assert.equal(v("2026/12/23と03-1234-5678と$9.99と12.5%"), "[latin:group 2026/12/23]と[latin:group 03-1234-5678]と[latin:group $9.99]と[latin:group 12.5%]");
  assert.equal(v("12月4日に68％"), "[tcy 12]月[tcy 4]日に[tcy 68][tcy ％]");
  assert.equal(v("2026年版を120部"), "[latin:long 2026]年版を[latin:long 120]部");
  assert.equal(waoTokenClass({ type: "latin", value: "2026", figure: "long" }), "ed-latin ed-vnum");
  assert.equal(waoTokenClass({ type: "latin", value: "10:30", figure: "group" }), "ed-latin");
  assert.ok(NUMBER_GROUP_RE.test("¥12,800") && NUMBER_GROUP_RE.test("10:30") && !NUMBER_GROUP_RE.test("2026") && !NUMBER_GROUP_RE.test("12"));
  // Horizontal text is unchanged: figures stay plain text
  const horizontal = tokenizeWaoSegment("当日は10:30で¥12,800と2026年", {});
  assert.ok(horizontal.every((x) => x.type === "text" && !x.figure), JSON.stringify(horizontal));
  assert.equal(horizontal.map((x) => x.value).join(""), "当日は10:30で¥12,800と2026年");
});

test("vertical figures: a date is one group in running text, at every level; a range is two; horizontal text is unchanged", () => {
  const v = (t) => formatEditorialHtml(t, { direction: "vertical" });
  const group = (g) => `<span class="ed-latin">${g}</span>`;
  assert.equal(v("発行日は2026/12/23です。"), `発行日<wbr data-ed-soft>は<wbr>${group("2026/12/23")}です。`);
  // Hyphens and full-width symbols: a browser may break there at the character level, so the group has its own box
  assert.ok(v("版は2026-12-23付け。").includes(`<span class="ed-nowrap" data-ed-keep>${group("2026-12-23")}付</span>`), v("版は2026-12-23付け。"));
  assert.ok(v("電話は03-1234-5678まで。").includes(`<span class="ed-nowrap" data-ed-keep>${group("03-1234-5678")}</span>`));
  assert.ok(v("旧版は2026／12／23の刊行").includes(`<span class="ed-nowrap" data-ed-keep>${group("2026／12／23")}</span>`));
  // A line may still break after the dash of a range, and only there
  assert.ok(v("会期は12/4〜12/23です。").includes(`${group("12/4")}〜<wbr data-ed-soft>${group("12/23")}`), v("会期は12/4〜12/23です。"));
  assert.ok(v("受付は10:30〜18:00です。").includes(`${group("10:30")}〜<wbr data-ed-soft>${group("18:00")}`));
  // Counted figures keep their own setting; the digits of a product code are not a group
  assert.ok(v("2026年12月4日の120部").includes('<span class="ed-latin ed-vnum">2026</span>年'));
  assert.ok(v("型番はAB-1234/56です。").includes('<span class="ed-caps">AB-1234</span>'));
  for (const t of ["発行日は2026/12/23です。", "旧版は2026／12／23の刊行"]) assert.equal(v(v(t)), v(t), "idempotent");
  assert.ok(formatEditorialHtml("発行日は2026/12/23です。").includes("2026<wbr>/<wbr>12<wbr>/<wbr>"), "horizontal text");
  // rehype takes the same path
  const tree = { type: "root", children: [{ type: "element", tagName: "p", properties: {}, children: [{ type: "text", value: "発行日は2026/12/23、改訂は2026-12-23付。" }] }] };
  rehypeEditorial({ direction: "vertical" })(tree);
  const json = JSON.stringify(tree);
  assert.ok(json.includes('"value":"2026/12/23"') && json.includes('"value":"2026-12-23"') && !json.includes("ed-tcy"), json);
});

test("vertical figures: body and heading markup keep the source text; the stylesheet stands long numbers upright by preset", () => {
  const src = "<p>当日は10:30〜18:00で受付を行い、参加費は¥12,800です。資料は2026年版を120部、12月4日に配ります。</p>";
  const html = formatEditorialHtml(src, { direction: "vertical" });
  assert.equal(textOf(html), textOf(src), "copy and screen readers get the source figures");
  assert.ok(html.includes('<span class="ed-latin">10:30</span>'), html);
  assert.ok(html.includes('<span class="ed-latin">¥12,800</span>'), html);
  assert.ok(html.includes('<span class="ed-latin ed-vnum">2026</span>'), html);
  assert.ok(html.includes('<span class="ed-tcy">12</span>') && html.includes('<span class="ed-tcy">4</span>'), html);
  assert.ok(!/ed-tcy">(?:10|30|18|00|800)</.test(html), `no part of a group stands alone: ${html}`);
  assert.equal(formatEditorialHtml(html, { direction: "vertical" }), html, "idempotent");
  assert.ok(!formatEditorialHtml(src).includes("ed-vnum"), "horizontal text gets no vertical classes");

  assert.deepEqual(tokenizeOpticalUnits("受付は10:30、¥12,800", { direction: "vertical" }), ["受", "付", "は", "10:30", "、", "¥12,800"]);
  assert.deepEqual(tokenizeOpticalUnits("受付は10:30", {}), ["受", "付", "は", "10", ":", "30"], "horizontal headings unchanged");
  const heading = formatOpticalHeadingHtml("2026年12月4日 10:30開場", { direction: "vertical" });
  assert.equal(textOf(heading), "2026年12月4日 10:30開場");
  assert.ok(/class="ed-latin ed-vnum" data-ed-u[^>]*>2026</.test(heading), heading);
  assert.ok(/class="ed-latin" data-ed-u[^>]*>10:30</.test(heading), heading);
  assert.ok(/class="ed-tcy" data-ed-u[^>]*>12</.test(heading), heading);

  const css = readRel("../assets/editorial-web.css");
  const rule = css.match(/\.ed-vertical \.ed-latin\.ed-vnum \{[^}]*\}/)[0];
  assert.ok(rule.includes("text-orientation: var(--ed-vfig-orientation, mixed);"), rule);
  assert.ok(rule.includes("font-variant-east-asian: var(--ed-vfig-width, normal);"), rule);
  assert.match(css, /\[data-ed-vfig="upright"\] \{[^}]*--ed-vfig-orientation: upright;[^}]*--ed-vfig-width: full-width;/);
  assert.match(css, /\[data-ed-vfig="sideways"\] \{[^}]*--ed-vfig-orientation: mixed;/);
  // Proportional figures only where the number lies: upright ones take a full em each (macOS WebKit piled them up)
  assert.match(css, /\.ed-vertical \.ed-optical \.ed-latin\.ed-vnum \{[^}]*font-variant-numeric: var\(--ed-vfig-numeric, proportional-nums\);/);
  const pairs = [...css.matchAll(/--ed-vfig-orientation: (\w+);[^}]*--ed-vfig-numeric: ([\w-]+);/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.equal(pairs.length, (css.match(/--ed-vfig-orientation: \w+;/g) || []).length);
  assert.deepEqual([...new Set(pairs)].sort(), ["mixed proportional-nums", "upright normal"]);
  // The audit's width estimate follows: a sideways group is Latin-wide, upright digits take an em each
  assert.equal(estimateNaturalEm("受付は10:30から12月", true), 9.6);
  assert.equal(estimateNaturalEm("2026年版", true, { uprightFigures: true }), 6);
});

test("emphasis in Safari: a word with marks is hung lower on its line and drawn back by the same amount", () => {
  // Playwright's WebKit does not widen the line, so the browser regression would not miss this rule
  const css = readRel("../assets/editorial-web.css");
  const block = css.slice(css.indexOf("@supports (hanging-punctuation: first)", css.indexOf("\n.ed-prose em,")));
  const safari = block.slice(0, block.indexOf("\n}"));
  const ruleOf = (sel) => safari.slice(safari.indexOf(sel), safari.indexOf("}", safari.indexOf(sel)));
  const shift = (rule, prop) => Number(rule.match(new RegExp(`\\b${prop}: calc\\(var\\(--ed-em-drop, 0\\) \\* (-?[\\d.]+)em\\)`))[1]);
  const across = ruleOf(".ed-prose em,");
  const down = ruleOf(".ed-vertical em {");
  assert.match(across, /line-height: 0;/);
  assert.ok(shift(across, "vertical-align") < 0, across);
  assert.equal(shift(across, "vertical-align"), shift(across, "top"), across);
  assert.ok(shift(down, "vertical-align") < 0, down);
  assert.equal(shift(down, "vertical-align") + shift(down, "left"), 0, down);
  assert.match(down, /\btop: 0;/);
  // Only with marks: without them the word stays where plain text stands, to the pixel
  assert.match(ruleOf('em[style*="--ed-em-fits:"]'), /--ed-em-drop: 1/);
  assert.match(css, /:is\(h1[^{]*\) em \{[^}]*--ed-em-drop: 0/);
});

let hasChrome = false;
try {
  findChrome();
  hasChrome = true;
} catch {
  hasChrome = false;
}

test(
  "Chromium: 20 characters per line — char level stays within 四分 and never splits a group; word level keeps words; phrase level is untouched",
  { skip: !hasChrome },
  async () => {
    const repoRoot = fileURLToPath(new URL("..", import.meta.url));
    const css = readRel("../assets/editorial-web.css");
    const hakUrl = pathToFileURL(path.join(repoRoot, "web", "core", "hakogumi-fit.mjs")).href;
    const texts = {
      prose:
        "スマートフォンの画面で長い文章を読むとき、行の折り返しかたひとつで読みやすさは大きく変わります。この記事では、文章を組む作業を、誰が担当しても同じ品質で進められるよう、三つの基準に分けて説明します。基準は媒体ごとに決まっていて、書籍と記事と画面では、求められるものが少しずつ違います。",
      numbers:
        "説明会は12月4日の14:00から、本社3階の会議室で開きます。定員は先着80名です。当日は10:30〜18:00で受付を行い、参加費は¥12,800、懇親会は別に3,000円です。会場の室温は25℃前後に保ち、資料は2026年版を120部用意します。初期費用は30万円からです。",
    };
    const phraseEndsOf = (text) => {
      const out = [];
      let acc = 0;
      for (const w of segmentJapaneseWords(text, { minTailChars: 0 })) {
        acc += w.length;
        out.push(acc);
      }
      return out;
    };
    const cdp = await launchChromeCdp({ prefix: "jp-ed-levels-", extraArgs: ["--allow-file-access-from-files"] });
    const tmpHtml = path.join(cdp.tmpDir, "levels.html");
    try {
      let body = "";
      for (const preset of ["book", "editorial", "ui"]) {
        for (const [key, text] of Object.entries(texts)) {
          body += `<section data-ed-preset="${preset}"><p class="ed-prose" id="${preset}-${key}">${formatEditorialHtml(text)}</p></section>`;
        }
      }
      // A left-aligned paragraph inside a book section keeps its words
      body += `<section data-ed-preset="book"><p class="ed-prose ed-prose-left" id="book-left">${formatEditorialHtml(texts.prose)}</p></section>`;
      fs.writeFileSync(
        tmpHtml,
        `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>${css}
          body { font-family: "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "IPAGothic", sans-serif; font-size: 16px; line-height: 1.85; margin: 16px; }
          p { margin: 0 0 16px; }</style></head><body>${body}</body></html>`,
        "utf8"
      );
      const { targetInfos } = await cdp.call("Target.getTargets");
      const { sessionId } = await cdp.call("Target.attachToTarget", {
        targetId: targetInfos.find((t) => t.type === "page").targetId,
        flatten: true,
      });
      await cdp.call("Page.enable", {}, sessionId);
      await cdp.call("Runtime.enable", {}, sessionId);
      await cdp.call("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1400, deviceScaleFactor: 1, mobile: false }, sessionId);
      // A dark system setting would open the text (`--ed-irradiation-offset`) and move the line ends
      await cdp.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, sessionId);
      await cdp.navigateAndWait(pathToFileURL(tmpHtml).href, sessionId);
      const evalRes = await cdp.call(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            const hak = await import(${JSON.stringify(hakUrl)});
            await document.fonts.ready;
            // 20 full-width characters per line, at each paragraph's own tracking
            for (const p of document.querySelectorAll("p")) {
              const cs = getComputedStyle(p);
              const fs = parseFloat(cs.fontSize);
              p.style.width = (20 * (fs + (parseFloat(cs.letterSpacing) || 0)) + 0.5).toFixed(2) + "px";
            }
            const heightBefore = Object.fromEntries(Array.from(document.querySelectorAll("p"), (p) => [p.id, p.getBoundingClientRect().height]));
            hak.fitProseParagraphs(document, { force: true });
            const linesOf = (p) => {
              const out = [];
              const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
              const range = document.createRange();
              let node, lastTop = null;
              while ((node = walker.nextNode())) {
                for (let i = 0; i < node.nodeValue.length; i++) {
                  range.setStart(node, i); range.setEnd(node, i + 1);
                  const rects = range.getClientRects();
                  if (!rects.length) continue;
                  const r = rects[rects.length - 1];
                  if (r.width === 0) continue;
                  if (lastTop === null || Math.abs(r.top - lastTop) > 4) { out.push(""); lastTop = r.top; }
                  out[out.length - 1] += node.nodeValue[i];
                }
              }
              return out;
            };
            // Lines that end at a soft fold rather than at a phrase boundary (offsets passed in from Node)
            const phraseEnds = new Set(${JSON.stringify(phraseEndsOf(texts.prose))});
            const softEnds = (lines) => {
              let acc = 0, n = 0;
              for (let i = 0; i + 1 < lines.length; i++) { acc += lines[i].length; if (!phraseEnds.has(acc)) n++; }
              return n;
            };
            const res = {};
            for (const p of document.querySelectorAll("p")) {
              const cs = getComputedStyle(p);
              const open = hak.measureLineOpenings(p);
              res[p.id] = {
                align: cs.textAlign,
                wordBreak: cs.wordBreak,
                soft: cs.getPropertyValue("--ed-soft-wbr").trim(),
                lines: linesOf(p),
                maxOpeningEm: open ? open.maxOpeningEm : null,
                foldsOff: p.querySelectorAll('wbr[data-ed-soft="off"]').length,
                heightSame: Math.abs(p.getBoundingClientRect().height - heightBefore[p.id]) < 0.5,
                text: p.textContent,
              };
            }
            // Folds are never taken back unless asked: fitting alone moves no word across a fold
            res.foldsOffByDefault = document.querySelectorAll('wbr[data-ed-soft="off"]').length;
            // Opt-in Stage 0 across wider columns: where a phrase fits, its fold is taken back, within the allowance,
            // and the paragraph keeps its lines and its height
            const wide = document.getElementById("editorial-prose");
            const quiet = { force: true, fitOffset: false, balanceParagraph: false, matchLastLine: false, lineFill: false };
            const fsWide = parseFloat(getComputedStyle(wide).fontSize);
            const lsWide = parseFloat(getComputedStyle(wide).letterSpacing) || 0;
            res.optIn = { foldsOff: 0, problems: [], softEndsBefore: 0, softEndsAfter: 0 };
            for (let ic = 24; ic <= 44; ic++) {
              wide.style.width = (ic * (fsWide + lsWide) + 0.5).toFixed(2) + "px";
              hak.unwrapParagraphBalance(wide);
              hak.fitProseParagraphs(wide.parentNode, quiet);
              const before = linesOf(wide);
              const heightBefore = wide.getBoundingClientRect().height;
              const openBefore = hak.measureLineOpenings(wide).maxOpeningEm;
              hak.fitProseParagraphs(wide.parentNode, { ...quiet, preferPhraseBreaks: true });
              const after = linesOf(wide);
              const off = wide.querySelectorAll('wbr[data-ed-soft="off"]').length;
              const openAfter = hak.measureLineOpenings(wide).maxOpeningEm;
              res.optIn.foldsOff += off;
              if (after.length !== before.length) res.optIn.problems.push(ic + "ic: line count " + before.length + " -> " + after.length);
              if (Math.abs(wide.getBoundingClientRect().height - heightBefore) > 0.5) res.optIn.problems.push(ic + "ic: height changed");
              if (openAfter > Math.max(0.3, openBefore) + 1e-3) res.optIn.problems.push(ic + "ic: opening " + openBefore + " -> " + openAfter);
              if (after.join("") !== before.join("")) res.optIn.problems.push(ic + "ic: text changed");
              res.optIn.softEndsBefore += softEnds(before);
              res.optIn.softEndsAfter += softEnds(after);
            }
            hak.unwrapParagraphBalance(document);
            res.restored = Array.from(document.querySelectorAll("p")).every((p) => !p.querySelector('wbr[data-ed-soft="off"], [data-ed-split="off"]'));
            return res;
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
      assert.equal(evalRes.exceptionDetails, undefined, JSON.stringify(evalRes.exceptionDetails));
      const r = evalRes.result.value;
      const { findKinsokuViolations } = await import("../web/core/kinsoku.mjs");
      const breaksOf = (lines) => {
        const set = [];
        let acc = 0;
        for (let i = 0; i + 1 < lines.length; i++) {
          acc += lines[i].length;
          set.push(acc);
        }
        return set;
      };

      for (const key of ["prose", "numbers"]) {
        // 1. Book standard: character level, justified, within 四分, kinsoku and groups intact
        const book = r[`book-${key}`];
        assert.equal(book.wordBreak, "normal");
        assert.equal(book.align, "justify");
        assert.equal(book.text, texts[key], "text unchanged");
        assert.ok(book.maxOpeningEm <= 0.25 + 1e-6, `book ${key}: ${book.maxOpeningEm}em\n${book.lines.join("\n")}`);
        assert.deepEqual(findKinsokuViolations(book.lines), [], book.lines.join("\n"));
        const joined = book.lines.join("\n");
        for (const group of ["¥12,800", "10:30", "18:00", "14:00", "25℃", "3,000", "30万円", "12月", "4日", "3階", "80名", "2026年", "120部"]) {
          if (!texts[key].includes(group)) continue;
          assert.ok(joined.includes(group), `book ${key}: ${group} must stay on one line\n${joined}`);
        }

        // 2. Web body text: words kept — every break is a phrase boundary or a soft fold
        const web = r[`editorial-${key}`];
        assert.equal(web.wordBreak, "keep-all");
        assert.equal(web.soft, "inline", "soft folds live in justified text");
        assert.equal(web.text, texts[key]);
        const legal = new Set();
        let acc = 0;
        for (const w of segmentJapaneseWords(texts[key], { softSplit: true, minTailChars: 0 })) {
          acc += w.length;
          legal.add(acc);
        }
        for (const b of breaksOf(web.lines)) assert.ok(legal.has(b), `editorial ${key}: break inside a word\n${web.lines.join("\n")}`);
        assert.deepEqual(findKinsokuViolations(web.lines), [], web.lines.join("\n"));
        assert.ok(web.maxOpeningEm <= 0.3 + 1e-6, `editorial ${key}: ${web.maxOpeningEm}em\n${web.lines.join("\n")}`);
        assert.equal(web.heightSame, true, "fitting never changes the paragraph's height");
        assert.equal(book.heightSame, true);

        // 3. UI: left-aligned, phrase boundaries only, folds dormant
        const ui = r[`ui-${key}`];
        assert.notEqual(ui.align, "justify");
        assert.equal(ui.soft, "none");
        const phrase = new Set();
        acc = 0;
        for (const w of segmentJapaneseWords(texts[key], { minTailChars: 0 })) {
          acc += w.length;
          phrase.add(acc);
        }
        for (const b of breaksOf(ui.lines)) assert.ok(phrase.has(b), `ui ${key}: break inside a phrase\n${ui.lines.join("\n")}`);
        assert.equal(ui.foldsOff, 0);
      }
      // A left-aligned paragraph keeps its words even inside a book section
      assert.equal(r["book-left"].wordBreak, "keep-all");
      assert.equal(r["book-left"].soft, "none");
      assert.equal(r.foldsOffByDefault, 0, "by default the fitter takes no fold back (no word moves, no layout shift)");
      assert.ok(r.optIn.foldsOff > 0, `preferPhraseBreaks takes folds back where the phrase fits: ${JSON.stringify(r.optIn)}`);
      assert.deepEqual(r.optIn.problems, [], "same lines, same height, same text, openings within the allowance");
      assert.ok(r.optIn.softEndsAfter < r.optIn.softEndsBefore, `fewer lines end at a fold: ${JSON.stringify(r.optIn)}`);
      assert.equal(r.restored, true, "unwrapParagraphBalance puts soft folds back");
    } finally {
      await cdp.close();
    }
  }
);

test(
  "Chromium: inner folds — a word is split at a seam only in a paragraph that opens past 0.3em; lines and height stay",
  { skip: !hasChrome },
  async () => {
    const repoRoot = fileURLToPath(new URL("..", import.meta.url));
    const css = readRel("../assets/editorial-web.css");
    const hakUrl = pathToFileURL(path.join(repoRoot, "web", "core", "hakogumi-fit.mjs")).href;
    const texts = {
      // `「お問い合わせください」` does not fit on the first line and cannot fold: that line opens far past 0.3em
      mixed:
        "XBRは、問い合わせフォームの「お問い合わせください」を、その場で金額が出るQuote Simulatorに置き換えます。導入は最短2週間、初期費用は30万円から。SlackやGoogle Sheets、kintoneともつながり、月120件の見積もりを8割ほど自動化した例もあります。",
      // Stays within 0.3em with every word whole, although it holds seams too (`折り／返し`)
      prose:
        "スマートフォンの画面で長い文章を読むとき、行の折り返しかたひとつで読みやすさは大きく変わります。この記事では、文章を組む作業を、誰が担当しても同じ品質で進められるよう、三つの基準に分けて説明します。基準は媒体ごとに決まっていて、書籍と記事と画面では、求められるものが少しずつ違います。",
    };
    const protect = ["Quote Simulator", "Google Sheets"];
    const cdp = await launchChromeCdp({ prefix: "jp-ed-inner-", extraArgs: ["--allow-file-access-from-files"] });
    const tmpHtml = path.join(cdp.tmpDir, "inner.html");
    try {
      let body = "";
      for (const [key, text] of Object.entries(texts)) {
        body += `<section data-ed-preset="editorial"><p class="ed-prose" id="web-${key}">${formatEditorialHtml(text, { protect })}</p></section>`;
        body += `<section data-ed-preset="ui"><p class="ed-prose" id="ui-${key}">${formatEditorialHtml(text, { protect })}</p></section>`;
      }
      fs.writeFileSync(
        tmpHtml,
        `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>${css}
          body { font-family: "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "IPAGothic", sans-serif; font-size: 16px; line-height: 1.85; margin: 16px; }
          p { margin: 0 0 16px; }</style></head><body>${body}</body></html>`,
        "utf8"
      );
      const { targetInfos } = await cdp.call("Target.getTargets");
      const { sessionId } = await cdp.call("Target.attachToTarget", {
        targetId: targetInfos.find((t) => t.type === "page").targetId,
        flatten: true,
      });
      await cdp.call("Page.enable", {}, sessionId);
      await cdp.call("Runtime.enable", {}, sessionId);
      await cdp.call("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1400, deviceScaleFactor: 1, mobile: false }, sessionId);
      // A dark system setting would open the text (`--ed-irradiation-offset`) and move the line ends
      await cdp.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, sessionId);
      await cdp.navigateAndWait(pathToFileURL(tmpHtml).href, sessionId);
      const evalRes = await cdp.call(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            const hak = await import(${JSON.stringify(hakUrl)});
            await document.fonts.ready;
            for (const p of document.querySelectorAll("p")) {
              const cs = getComputedStyle(p);
              const fs = parseFloat(cs.fontSize);
              p.style.width = (20 * (fs + (parseFloat(cs.letterSpacing) || 0)) + 0.5).toFixed(2) + "px";
            }
            const snap = () => Object.fromEntries(Array.from(document.querySelectorAll("p"), (p) => {
              const open = hak.measureLineOpenings(p);
              const on = Array.from(p.querySelectorAll('wbr[data-ed-inner="on"]'), (w) => {
                const r = document.createRange();
                r.setStart(p, 0);
                r.setEndBefore(w);
                const at = r.toString().length;
                return p.textContent.slice(at - 2, at) + "／" + p.textContent.slice(at, at + 2);
              });
              return [p.id, { max: open.maxOpeningEm, lines: open.lines.map((l) => l.text), on, height: p.getBoundingClientRect().height, text: p.textContent }];
            }));
            const natural = snap();
            hak.fitProseParagraphs(document, { force: true, innerFolds: false });
            const whole = snap();
            hak.fitProseParagraphs(document, { force: true });
            const fitted = snap();
            hak.unwrapParagraphBalance(document);
            const restored = document.querySelectorAll('wbr[data-ed-inner="on"]').length === 0;
            return { natural, whole, fitted, restored, dormant: document.querySelectorAll("wbr[data-ed-inner]").length };
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
      assert.equal(evalRes.exceptionDetails, undefined, JSON.stringify(evalRes.exceptionDetails));
      const r = evalRes.result.value;
      assert.ok(r.dormant > 0, "the markup carries inner folds");
      for (const id of Object.keys(r.natural)) {
        assert.deepEqual(r.natural[id].on, [], "nothing is on before the fitter runs");
        assert.deepEqual(r.whole[id].on, [], "innerFolds: false keeps every word whole");
        assert.equal(r.fitted[id].text, r.natural[id].text, "text unchanged");
        assert.ok(Math.abs(r.fitted[id].height - r.natural[id].height) < 0.5, `${id}: the paragraph keeps its height`);
        assert.equal(r.fitted[id].lines.length, r.natural[id].lines.length, `${id}: the paragraph keeps its line count`);
      }
      // The paragraph that cannot stay within 0.3em with whole words: one seam is taken, and it closes the line
      const mixed = r.fitted["web-mixed"];
      assert.ok(r.whole["web-mixed"].max > 0.3, `whole words leave a line open: ${r.whole["web-mixed"].max}em`);
      assert.deepEqual(mixed.on, ["問い／合わ"], mixed.lines.join("\n"));
      assert.ok(mixed.lines[0].endsWith("「お問い") && mixed.lines[1].startsWith("合わせください」"), mixed.lines.join("\n"));
      assert.ok(mixed.max <= 0.3 + 1e-6 && mixed.max < r.whole["web-mixed"].max - 0.1, `${r.whole["web-mixed"].max}em -> ${mixed.max}em\n${mixed.lines.join("\n")}`);
      // Every other break of that paragraph is still a phrase boundary or a soft fold
      const legal = new Set();
      let acc = 0;
      for (const w of segmentJapaneseWords(texts.mixed, { protect, softSplit: true, innerSplit: true, minTailChars: 0 })) {
        acc += w.replace(/\s/g, "").length;
        legal.add(acc);
      }
      acc = 0;
      for (const line of mixed.lines.slice(0, -1)) {
        acc += line.replace(/\s/g, "").length;
        assert.ok(legal.has(acc), `break inside a word after "${line}"\n${mixed.lines.join("\n")}`);
      }
      // The paragraph that stays within the allowance keeps every word whole, seams or not
      assert.ok(r.whole["web-prose"].max <= 0.3 + 1e-6);
      assert.deepEqual(r.fitted["web-prose"].on, []);
      assert.deepEqual(r.fitted["web-prose"].lines, r.whole["web-prose"].lines);
      // Left-aligned UI text never takes one
      assert.deepEqual(r.fitted["ui-mixed"].on, []);
      assert.deepEqual(r.fitted["ui-prose"].on, []);
      assert.equal(r.restored, true, "unwrapParagraphBalance puts inner folds back to dormant");
    } finally {
      await cdp.close();
    }
  }
);

test(
  "Chromium: auto level (docs) — switches only >0.18em paragraphs, respects allowReflow: false and vertical writing, and unwraps cleanly",
  { skip: !hasChrome },
  async () => {
    const repoRoot = fileURLToPath(new URL("..", import.meta.url));
    const css = readRel("../assets/editorial-web.css");
    const hakUrl = pathToFileURL(path.join(repoRoot, "web", "core", "hakogumi-fit.mjs")).href;
    const loose =
      "データベースのインデックスは、検索を速くする代わりに書き込みを少し遅くします。どの列に付けるかは、実際のクエリーを計測してから決めるのが確実です。PostgreSQLならEXPLAIN ANALYZEで実行計画と所要時間を確かめられます。";
    // Only non-final >0.18em line is `PostgreSQLならEXPLAIN ANALYZEで` (3 Japanese chars < 4), so `auto` leaves it at `word`
    const lowJpLoose =
      "データベースのインデックスは、検索を速くする代わりに書き込みを少し遅くします。PostgreSQLならEXPLAIN ANALYZEで実行計画と所要時間を確かめられます。";
    const codeMixed =
      "<code>&lt;EditorialHeading maxOpticalLength={180}&gt;</code>：誤って長文段落を見出しコンポーネントに渡した場合でも、180 文字超で自動的に軽量な Tier 2 リード処理へフォールバックします。";
    const latinOnly =
      "Use EditorialClientHydrator with observeProseHakogumi and hydrateOpticalElements when configuring client hydration in technical documentation.";
    const calm =
      "古い町並みの残る通りの奥でやっと見つけた小さな喫茶店の黒板に書かれたメニューをながめながら、温かいコーヒーを頼んで窓の外をゆっくりながめた静かな午後だった。";
    const cdp = await launchChromeCdp({ prefix: "jp-ed-auto-", extraArgs: ["--allow-file-access-from-files"] });
    const tmpHtml = path.join(cdp.tmpDir, "auto.html");
    try {
      const body = [
        `<section data-ed-preset="docs">`,
        `  <p class="ed-prose" id="loose" style="width:328px">${formatEditorialHtml(loose)}</p>`,
        `  <p class="ed-prose" id="low-jp" style="width:328px">${formatEditorialHtml(lowJpLoose)}</p>`,
        `  <p class="ed-prose" id="code-mixed" style="width:328px">${formatEditorialHtml(codeMixed)}</p>`,
        `  <p class="ed-prose" id="latin-only" style="width:328px">${formatEditorialHtml(latinOnly)}</p>`,
        `  <p class="ed-prose" id="calm" style="width:420px">${formatEditorialHtml(calm)}</p>`,
        `  <p class="ed-prose" id="kept-word" data-ed-break="word" style="width:328px">${formatEditorialHtml(loose)}</p>`,
        `  <p class="ed-prose ed-vertical" id="v-loose" style="height:328px">${formatEditorialHtml(loose, { direction: "vertical" })}</p>`,
        `</section>`,
      ].join("\n");
      fs.writeFileSync(
        tmpHtml,
        `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>${css}
          body { font-family: "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "IPAGothic", sans-serif; font-size: 16px; line-height: 1.76; margin: 16px; }
          p { margin: 0 0 16px; }</style></head><body>${body}</body></html>`,
        "utf8"
      );
      const { targetInfos } = await cdp.call("Target.getTargets");
      const { sessionId } = await cdp.call("Target.attachToTarget", {
        targetId: targetInfos.find((t) => t.type === "page").targetId,
        flatten: true,
      });
      await cdp.call("Page.enable", {}, sessionId);
      await cdp.call("Runtime.enable", {}, sessionId);
      await cdp.call("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1400, deviceScaleFactor: 1, mobile: false }, sessionId);
      await cdp.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, sessionId);
      await cdp.navigateAndWait(pathToFileURL(tmpHtml).href, sessionId);
      const evalRes = await cdp.call(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            const hak = await import(${JSON.stringify(hakUrl)});
            await document.fonts.ready;
            const looseEl = document.getElementById("loose");
            const lowJpEl = document.getElementById("low-jp");
            const codeMixedEl = document.getElementById("code-mixed");
            const latinOnlyEl = document.getElementById("latin-only");
            const calmEl = document.getElementById("calm");
            const wordEl = document.getElementById("kept-word");
            const vEl = document.getElementById("v-loose");

            const naturalHeight = looseEl.getBoundingClientRect().height;
            hak.fitProseParagraphs(document, { force: true, allowReflow: false });
            const stillHeight = looseEl.getBoundingClientRect().height;

            hak.unwrapParagraphBalance(document);
            const unwrappedAfterStill = !looseEl.hasAttribute("data-ed-break") && !looseEl.hasAttribute("data-ed-break-auto");

            hak.fitProseParagraphs(document, { force: true });
            const res = {
              stillHeightSame: Math.abs(stillHeight - naturalHeight) <= 0.5,
              unwrappedAfterStill,
              looseAuto: looseEl.hasAttribute("data-ed-break-auto") && looseEl.getAttribute("data-ed-break") === "char",
              lowJpAuto: lowJpEl.hasAttribute("data-ed-break-auto") || lowJpEl.hasAttribute("data-ed-break"),
              codeMixedAuto: codeMixedEl.hasAttribute("data-ed-break-auto") && codeMixedEl.getAttribute("data-ed-break") === "char",
              latinOnlyAuto: latinOnlyEl.hasAttribute("data-ed-break-auto") || latinOnlyEl.hasAttribute("data-ed-break"),
              calmAuto: calmEl.hasAttribute("data-ed-break-auto") || calmEl.hasAttribute("data-ed-break"),
              wordAuto: wordEl.hasAttribute("data-ed-break-auto") || wordEl.getAttribute("data-ed-break") !== "word",
              vAuto: vEl.hasAttribute("data-ed-break-auto") && vEl.getAttribute("data-ed-break") === "char",
            };
            hak.unwrapParagraphBalance(document);
            res.unwrapped = [looseEl, lowJpEl, codeMixedEl, latinOnlyEl, calmEl, vEl].every((el) => !el.hasAttribute("data-ed-break") && !el.hasAttribute("data-ed-break-auto")) && wordEl.getAttribute("data-ed-break") === "word";
            res.unwrapSecond = hak.unwrapParagraphBalance(document);
            return res;
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
      assert.equal(evalRes.exceptionDetails, undefined, JSON.stringify(evalRes.exceptionDetails));
      const r = evalRes.result.value;
      assert.equal(r.stillHeightSame, true, "allowReflow: false preserves block height");
      assert.equal(r.unwrappedAfterStill, true);
      assert.equal(r.looseAuto, true, "over-open docs paragraph switches to char");
      assert.equal(r.lowJpAuto, false, "<4 Japanese-char line does not trigger char switch");
      assert.equal(r.codeMixedAuto, true, "code line does not block switching over-open Japanese line");
      assert.equal(r.latinOnlyAuto, false, "Latin-only docs paragraph stays at word");
      assert.equal(r.calmAuto, false, "calm docs paragraph stays at word");
      assert.equal(r.wordAuto, false, 'author data-ed-break="word" is untouched');
      assert.equal(r.vAuto, true, "vertical docs paragraph also switches when over-open");
      assert.equal(r.unwrapped, true, "unwrapParagraphBalance removes auto break markers");
      assert.equal(r.unwrapSecond, 0, "second unwrapParagraphBalance is a no-op");
    } finally {
      await cdp.close();
    }
  }
);
