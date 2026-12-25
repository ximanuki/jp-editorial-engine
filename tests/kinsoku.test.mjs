import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  checkBreak,
  mergeKinsokuTokens,
  findKinsokuViolations,
  findNativeBreaksToSuppress,
} from "../web/core/kinsoku.mjs";
import { segmentJapaneseWords, formatEditorialHtml, formatEditorialLeadHtml } from "../web/editorial.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";

const FIX = JSON.parse(fs.readFileSync(new URL("./fixtures/kinsoku-cases.json", import.meta.url), "utf8"));

test("kinsoku: JLREQ break rules (shared fixture)", () => {
  for (const c of FIX.breaks) {
    const r = checkBreak(c.before, c.after);
    assert.equal(r.allowed, c.allowed, `${c.before} | ${c.after}`);
    if (c.rule) assert.equal(r.rule, c.rule, `${c.before} | ${c.after}`);
  }
});

test("kinsoku: broken lines — a range may break after its dash, never before it or inside a figure (shared fixture)", () => {
  for (const c of FIX.lines) {
    assert.deepEqual(findKinsokuViolations(c.lines).map((v) => v.rule), c.rules, c.lines.join(" / "));
  }
});

test("kinsoku: segmenter never leaves a forbidden boundary between tokens (shared fixture)", () => {
  for (const c of FIX.segments) {
    const toks = segmentJapaneseWords(c.text);
    assert.equal(toks.join(""), c.text, "segmentation must not change the text");
    for (const g of c.glued) {
      assert.ok(toks.some((t) => t.includes(g)), `${g} split in: ${toks.join(" | ")}`);
    }
    for (let i = 0; i + 1 < toks.length; i++) {
      assert.ok(checkBreak(toks[i], toks[i + 1]).allowed, `forbidden boundary ${toks[i]} | ${toks[i + 1]}`);
    }
  }
});

test("kinsoku: no <wbr> is emitted at a forbidden boundary (HTML)", () => {
  for (const c of FIX.segments) {
    const html = formatEditorialHtml(c.text);
    const parts = html.replace(/<(?!wbr)[^>]+>/g, "").split("<wbr>");
    for (let i = 0; i + 1 < parts.length; i++) {
      assert.ok(checkBreak(parts[i], parts[i + 1]).allowed, `<wbr> at ${parts[i]} | ${parts[i + 1]}`);
    }
  }
  // The audit regression from 2026-12: `——` used to get a <wbr> between the two dashes.
  assert.ok(!formatEditorialHtml("彼は言った——「待って」").includes("—<wbr>—"));
  assert.ok(!formatEditorialHtml("10:30〜発売").includes("<wbr>〜"));
  assert.ok(!formatEditorialHtml("価格は¥12,800です").includes("¥<wbr>"));
});

test("kinsoku: mergeKinsokuTokens is idempotent and keeps whitespace opportunities", () => {
  const once = mergeKinsokuTokens(["言った", "—", "—", "「待って", "…", "…」。", " ", "Next"]);
  assert.deepEqual(once, ["言った", "——", "「待って", "……」。", " ", "Next"]);
  assert.deepEqual(mergeKinsokuTokens(once), once);
});

test("kinsoku: audit finds violations in rendered lines independently of the segmenter", () => {
  assert.deepEqual(findKinsokuViolations(["彼は言った—", "—「待って」"]).map((v) => v.rule), ["inseparable"]);
  assert.deepEqual(findKinsokuViolations(["気温は25", "℃でした"]).map((v) => v.rule), ["line-start"]);
  assert.deepEqual(findKinsokuViolations(["価格は¥", "12,800"]).map((v) => v.rule), ["prefix-unit"]);
  assert.deepEqual(findKinsokuViolations(["英語の text ", "は"]), [], "a break at a space is always legal");
  assert.deepEqual(findKinsokuViolations(["彼は言った", "——「待って」"]), []);
});

test("text integrity: no U+2060 in body output; tokens the browser could still split get a nowrap box", () => {
  const html = formatEditorialHtml("詳細は「ここ」は68％でした。受付は10:30〜18:00です。", { autospace: false, punctTrim: false });
  assert.ok(!html.includes("\u2060"), html);
  // `「ここ」は`: the browser would break after 」 anyway, and the 語 level may fold there, so the box is a split box
  // (nowrap while the fold is dormant, open while it is live).
  assert.ok(html.includes('<span class="ed-nowrap" data-ed-glue data-ed-split>「ここ」<wbr data-ed-soft>は</span>'), html);
  assert.ok(html.includes('<span class="ed-nowrap" data-ed-glue>68％でした。</span>'), html);
  // Without soft folds the markup is the phrase-level one: one plain glue box per token.
  const phrase = formatEditorialHtml("詳細は「ここ」は68％でした。", { autospace: false, punctTrim: false, softBreaks: false });
  assert.ok(phrase.includes('<span class="ed-nowrap" data-ed-glue>「ここ」は</span>'), phrase);
  assert.ok(!phrase.includes("data-ed-soft"), phrase);
  assert.ok(!formatEditorialLeadHtml("詳細は「ここ」を見て、68％でした。").includes("\u2060"));
  assert.deepEqual(findNativeBreaksToSuppress("「ここ」は"), [4]);
  assert.deepEqual(findNativeBreaksToSuppress("気温は"), []);
  // Legacy behaviour stays available
  assert.ok(formatEditorialHtml("「ここ」は68％でした。", { joiner: "wj" }).includes("\u2060"));
  // Idempotent
  assert.equal(formatEditorialHtml(html, { autospace: false, punctTrim: false }), html);
  // Long tokens (URLs) are left breakable instead of overflowing a narrow column
  const url = formatEditorialHtml("詳しくはhttps://example.com/very-long-path-name/and-more-segments-here/を参照。");
  assert.ok(!/ed-nowrap">[^<]*https/.test(url), url);
});

test("text integrity: rehype output carries no U+2060 for in-token glue", () => {
  const tree = { type: "root", children: [{ type: "element", tagName: "p", properties: {}, children: [{ type: "text", value: "詳細は「ここ」は68％でした。" }] }] };
  rehypeEditorial({})(tree);
  const flat = JSON.stringify(tree);
  assert.ok(!flat.includes("\\u2060") && !flat.includes("\u2060"), flat);
  assert.ok(flat.includes("ed-nowrap"), flat);
});

test("text integrity: an optical heading carries its text exactly once by default", async () => {
  const { formatOpticalHeadingHtml } = await import("../web/editorial.mjs");
  const text = "和文組版の新しい基準とAI";
  const html = formatOpticalHeadingHtml(text, { fontSizePx: 32 });
  const visible = html.replace(/<[^>]+>/g, "");
  assert.equal(visible, text, "textContent equals the source exactly once");
  assert.ok(!html.includes("aria-hidden"), html);
  const legacy = formatOpticalHeadingHtml(text, { fontSizePx: 32, a11yLayer: "sr-only" });
  assert.equal(legacy.replace(/<[^>]+>/g, ""), text + text, "legacy two-layer markup is opt-in");
});

test('an optical heading of plain text is one unit for Safari: role="text" on the wrapper, and nowhere else', async () => {
  const { formatOpticalHeadingHtml } = await import("../web/editorial.mjs");
  const text = "読書の秋に、AIと12月の本を開く";
  const html = formatOpticalHeadingHtml(text, { preset: "editorial", tracking: 0.02 });
  assert.match(html, /^<span class="ed-optical" role="text"[ >]/);
  assert.equal(html.split("role=").length, 2, html);
  assert.ok(!formatOpticalHeadingHtml(text, { a11yLayer: "sr-only" }).includes("role="), "the two-layer form hides its spans already");
  assert.ok(!formatOpticalHeadingHtml(text, { includeSrOnly: false }).includes("role="), "no wrapper, no role");

  const roles = (children, options) => {
    const tree = { type: "root", children: [{ type: "element", tagName: "h2", properties: {}, children }] };
    rehypeEditorial(options)(tree);
    const h2 = tree.children[0];
    assert.equal(h2.properties.role, undefined, "the heading keeps its own role");
    assert.deepEqual(h2.children[0].properties.className, ["ed-optical"]);
    return JSON.stringify(tree).split('"role":"text"').length - 1;
  };
  const t = (value) => ({ type: "text", value });
  const el = (tagName, ...children) => ({ type: "element", tagName, properties: {}, children });
  assert.equal(roles([t(text)]), 1);
  assert.equal(roles([t(text)], { a11yLayer: "sr-only" }), 0);
  for (const tag of ["a", "code", "strong", "em"]) {
    assert.equal(roles([t("本を"), el(tag, t("開く")), t("秋")]), 0, `<${tag}> inside the heading must stay reachable`);
    assert.equal(roles([el(tag, t(text))]), 0, `a heading that is all <${tag}>`);
  }
});

test("PDF headings go without the role", async () => {
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const script = fileURLToPath(new URL("../scripts/segment_html.mjs", import.meta.url));
  const out = execFileSync(process.execPath, [script, "--mode", "headings"], { input: "<h1>読書の秋に、本を開く</h1>", encoding: "utf8" });
  assert.match(out, /^<h1><span class="ed-optical"><span data-ed-u/);
  assert.ok(!out.includes("role="), out);
});

test("punctuation-spacing fallback marks adjacent punctuation for browsers without text-spacing-trim", async () => {
  const { findAdjacentPunctuationTrims } = await import("../web/core/kinsoku.mjs");
  const idx = (s, o) => [...findAdjacentPunctuationTrims(Array.from(s), o)].sort((a, b) => a - b);
  assert.deepEqual(idx("言った。「待って」"), [3], "。「 -> the full stop is set half-width");
  assert.deepEqual(idx("「ここ」「そこ」"), [3], "」「 -> the closing bracket");
  assert.deepEqual(idx("（「注」）"), [1, 3], "（「 -> second opening; 」） -> first closing");
  assert.deepEqual(idx("「始まり」", { atBlockStart: true }), [0], "opening bracket at the start of a block");
  assert.deepEqual(idx("普通の文。"), []);
  const html = formatEditorialHtml("<p>「ここ」「そこ」と言った。（「注」）</p>");
  assert.equal((html.match(/data-ed-pt/g) || []).length, 5, html);
  assert.equal((html.match(/ed-pt-w/g) || []).length, 2, "pairs split by <wbr> are trimmed in every browser: " + html);
  assert.equal(html.replace(/<[^>]+>/g, ""), "「ここ」「そこ」と言った。（「注」）", "text unchanged");
  assert.equal(formatEditorialHtml(html), html, "idempotent");
  assert.ok(!formatEditorialHtml("<p>「ここ」「そこ」</p>", { punctTrim: false }).includes("ed-pt"));
});

test("和欧間のアキ: marks only the sides of Latin words and figures that touch kana or kanji", () => {
  const html = formatEditorialHtml("<p>価格は12,800円で、Claude Codeを使い、「AI」は2026年にAランク。</p>");
  // `は<wbr>12,800`: the space goes after は (line-end side), so a line that breaks there starts flush
  assert.ok(
    html.includes('<span class="ed-as-e" data-ed-as>は</span><wbr><span class="ed-nowrap" data-ed-keep><span class="ed-num ed-as-e" data-ed-as>12,800</span>円</span>'),
    html
  );
  assert.ok(html.includes('<span class="ed-latin ed-as-e">Claude Code</span>'), "no start space after 、: " + html);
  assert.ok(html.includes('「<span class="ed-caps">AI</span>」'), "no space next to brackets: " + html);
  assert.ok(html.includes('<span class="ed-as-e" data-ed-as>に</span><wbr><span class="ed-num ed-as-e" data-ed-as>A</span>ランク'), "single capitals are covered too: " + html);
  assert.ok(html.includes('<span class="ed-num ed-as-s ed-as-e" data-ed-as>7</span>') === false);
  const noWbr = formatEditorialHtml("<p>第7章</p>");
  // `7章` is an inseparable group (figure + counter): boxed so it also holds where lines break at character level.
  assert.ok(
    noWbr.includes('第<span class="ed-nowrap" data-ed-keep><span class="ed-num ed-as-s ed-as-e" data-ed-as>7</span>章</span>'),
    "start side on the token when no <wbr> separates it: " + noWbr
  );
  assert.equal(html.replace(/<[^>]+>/g, ""), "価格は12,800円で、Claude Codeを使い、「AI」は2026年にAランク。");
  assert.equal(formatEditorialHtml(html), html, "idempotent");
  assert.ok(!formatEditorialHtml("<p>縦の12月</p>", { direction: "vertical" }).includes("ed-as-"));
  assert.ok(!formatEditorialHtml("<p>価格は12円</p>", { autospace: false }).includes("ed-as-"));
});

test("audit_web: KINSOKU issues from rendered lines; a break at a space is never flagged", async () => {
  const { evaluateBlockIssues, parseAuditArgs } = await import("../scripts/audit_web.mjs");
  const blk = (texts) => ({
    tag: "p",
    textAlign: "left",
    lines: texts.map((t, i) => ({ text: t.trim(), endsWithSpace: /\s$/.test(t), top: i * 30, left: 0, right: 300, width: 300 })),
  });
  const k = (texts) => evaluateBlockIssues(blk(texts)).filter((x) => x.type === "KINSOKU");
  assert.equal(k(["気温は25", "℃でした。今日は晴れです。"]).length, 1);
  assert.equal(k(["彼は言った—", "—「待って」と言った。"])[0].rule, "inseparable");
  assert.equal(k(["価格は12 ", "800円です。今日は晴れです。"]).length, 0, "the line ended at a space");
  const o = parseAuditArgs(["node", "audit", "x.html", "--stretch-limit", "0.15", "--rag-limit", "0.5"]);
  assert.equal(o.stretchLimitEm, 0.15);
  assert.equal(o.ragLimitEm, 0.5);
});
