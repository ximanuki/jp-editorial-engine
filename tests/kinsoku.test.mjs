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
  const html = formatEditorialHtml("詳細は「ここ」は68％でした。受付は10:30〜18:00です。");
  assert.ok(!html.includes("\u2060"), html);
  assert.ok(html.includes('<span class="ed-nowrap" data-ed-glue>「ここ」は</span>'), html);
  assert.ok(html.includes('<span class="ed-nowrap" data-ed-glue>68％でした。</span>'), html);
  assert.ok(!formatEditorialLeadHtml("詳細は「ここ」を見て、68％でした。").includes("\u2060"));
  assert.deepEqual(findNativeBreaksToSuppress("「ここ」は"), [4]);
  assert.deepEqual(findNativeBreaksToSuppress("気温は"), []);
  // Legacy behaviour stays available
  assert.ok(formatEditorialHtml("「ここ」は68％でした。", { joiner: "wj" }).includes("\u2060"));
  // Idempotent
  assert.equal(formatEditorialHtml(html), html);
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
