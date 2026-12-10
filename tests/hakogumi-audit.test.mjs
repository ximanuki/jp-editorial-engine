// Regression tests for the 5-point Hakogumi, prekern auto-embed, audit_web, cross-tag <wbr>,
// block-tail minTailChars, dark-mode CLI, and last-line average-pitch matching upgrades.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { formatEditorialHtml, segmentJapaneseWords } from "../web/editorial.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";
import {
  computeRepresentativeExpansion,
  computeLastLineTarget,
  isReactManagedElement,
} from "../web/core/hakogumi-fit.mjs";
import {
  parsePrekernArgs,
  buildHakogumiInlineScript,
  applyHakogumiEmbed,
} from "../scripts/prekern_html.mjs";
import { parseAuditArgs, evaluateBlockIssues } from "../scripts/audit_web.mjs";

const readRel = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

test("Point 1: prekern_html defaults to embedding Hakogumi IIFE, supports --no-embed-hakogumi, and is byte-identical idempotent", () => {
  const def = parsePrekernArgs(["node", "prekern_html.mjs", "dist/index.html"]);
  assert.equal(def.embedHakogumi, true);
  assert.equal(def.matchLastLinePrint, false);
  assert.equal(def.printWidth, 658);

  const optOut = parsePrekernArgs(["node", "prekern_html.mjs", "dist/index.html", "--no-embed-hakogumi"]);
  assert.equal(optOut.embedHakogumi, false);

  const printOpts = parsePrekernArgs([
    "node",
    "prekern_html.mjs",
    "dist/print.html",
    "--no-embed-hakogumi",
    "--match-last-line-print",
    "--print-width",
    "642",
  ]);
  assert.equal(printOpts.embedHakogumi, false);
  assert.equal(printOpts.matchLastLinePrint, true);
  assert.equal(printOpts.printWidth, 642);

  const iife = buildHakogumiInlineScript();
  assert.doesNotThrow(() => new Function(iife), "Hakogumi IIFE must parse cleanly as classic JS");
  assert.ok(!/^\s*export\s+/m.test(iife), "IIFE must not contain ESM export syntax");
  assert.ok(!iife.includes("getContext(") && !iife.includes("OffscreenCanvas"), "hakogumi-fit must use 0 canvas calls");

  const doc = "<!DOCTYPE html>\n<html lang=\"ja\">\n<body>\n<p>テスト</p>\n</body>\n</html>\n";
  const once = applyHakogumiEmbed(doc, { embed: true, scriptBody: iife });
  const twice = applyHakogumiEmbed(once, { embed: true, scriptBody: iife });
  assert.equal(once, twice, "applyHakogumiEmbed must be byte-identical across repeated runs");
  assert.equal((once.match(/data-ed-hakogumi="1"/g) || []).length, 1);
  assert.ok(once.indexOf('data-ed-hakogumi="1"') < once.lastIndexOf("</body>"));

  const stripped = applyHakogumiEmbed(twice, { embed: false });
  assert.ok(!stripped.includes("data-ed-hakogumi"));
  assert.equal(stripped, doc);
});

test("Point 1 invariant: hakogumi-fit.mjs has zero imports and zero canvas calls", () => {
  const src = readRel("../web/core/hakogumi-fit.mjs");
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/^\s*import\s+/m.test(noComments), "hakogumi-fit.mjs must have zero external imports");
  for (const api of ["getContext", "measureText", "getImageData", "OffscreenCanvas"]) {
    assert.ok(!noComments.includes(api), `hakogumi-fit.mjs must not use ${api}`);
  }
});

test("Point 2: audit_web detects short 2-9 char pre-code STRETCH while ignoring code-only, <br>-terminated, and final lines", () => {
  // 430px mobile column (contentWidth = 360px, fontSize = 15px): 6-char JP line stretched before wrapped <code>
  const preCodeBlock = {
    tag: "p",
    isVertical: false,
    textAlign: "justify",
    fontSize: 15,
    letterSpacingPx: 0.09,
    contentWidth: 360,
    rawText: "日本語の基準 japanese-readability.md を参照します。",
    lines: [
      {
        text: "日本語の基準",
        hasCode: false,
        allCode: false,
        nonCodeText: "日本語の基準",
        codeSpanPx: 0,
        fillRatio: 1.0,
        width: 360,
        left: 0,
        right: 360,
        top: 10,
      },
      {
        text: "japanese-readability.md",
        hasCode: true,
        allCode: true,
        nonCodeText: "",
        codeSpanPx: 215,
        fillRatio: 0.597,
        width: 215,
        left: 0,
        right: 215,
        top: 36,
      },
      {
        text: "を参照します。",
        hasCode: false,
        allCode: false,
        nonCodeText: "を参照します。",
        codeSpanPx: 0,
        fillRatio: 0.29,
        width: 105,
        left: 0,
        right: 105,
        top: 62,
      },
    ],
  };

  const issues = evaluateBlockIssues(preCodeBlock, { minLast: 3 });
  const stretches = issues.filter((x) => x.type === "STRETCH");
  assert.equal(stretches.length, 1, `expected exactly 1 STRETCH, got: ${JSON.stringify(stretches)}`);
  assert.equal(stretches[0].pre_code, true);
  assert.ok(stretches[0].context.includes("(pre-code)"), stretches[0].context);
  assert.ok(stretches[0].extra_em > 3.0);

  // Code-only line stretched/wide must never trigger STRETCH; <br>-terminated short line (fillRatio < 0.85) must not trigger STRETCH
  const safeBlock = {
    tag: "p",
    isVertical: false,
    textAlign: "justify",
    fontSize: 15,
    letterSpacingPx: 0.09,
    contentWidth: 360,
    rawText: "短い見出し [reasoning_extraction] 最後の行です。",
    lines: [
      {
        text: "短い見出し",
        hasCode: false,
        allCode: false,
        nonCodeText: "短い見出し",
        codeSpanPx: 0,
        fillRatio: 0.21, // <br>-terminated: NOT justified
        width: 75,
        left: 0,
        right: 75,
        top: 10,
      },
      {
        text: "[reasoning_extraction]",
        hasCode: true,
        allCode: true,
        nonCodeText: "",
        codeSpanPx: 350,
        fillRatio: 0.97,
        width: 350,
        left: 0,
        right: 350,
        top: 36,
      },
      {
        text: "最後の行です。",
        hasCode: false,
        allCode: false,
        nonCodeText: "最後の行です。",
        codeSpanPx: 0,
        fillRatio: 0.98, // final line is never audited for STRETCH
        width: 355,
        left: 0,
        right: 355,
        top: 62,
      },
    ],
  };

  const safeStretches = evaluateBlockIssues(safeBlock, { minLast: 3 }).filter((x) => x.type === "STRETCH");
  assert.deepEqual(safeStretches, []);
});

test("Point 3a: cross-tag <wbr> inserts at morphological boundaries outside inline tags while preserving <code> and unbroken Latin", () => {
  const input = '説明する<mark class="m-good">考え方</mark>です。';
  const out = formatEditorialHtml(input);
  assert.equal(out, '説明する<wbr><mark class="m-good">考え方</mark>\u2060です。');
  assert.equal(formatEditorialHtml(out), out, "formatEditorialHtml must be idempotent");

  // Mid-word inline highlight must NOT insert <wbr> inside 日本語
  const midWord = formatEditorialHtml("日本<mark>語</mark>の組版");
  assert.ok(!midWord.includes("日本<wbr><mark>語"), `unexpected mid-word <wbr>: ${midWord}`);
  assert.ok(midWord.includes("の<wbr>組版"), midWord);

  // <code> and <pre> remain untouched; Latin stays a single unbroken .ed-latin span
  const withCode = formatEditorialHtml("参照する<code>japanese-readability.md</code>と<a href=\"#\">Next.js 15</a>で構築する。");
  assert.ok(withCode.includes("<code>japanese-readability.md</code>"), withCode);
  assert.ok(withCode.includes('<span class="ed-latin">Next.js\u00a015</span>'), withCode);

  // rehypeEditorial parity: <wbr> before <mark>, none inside <mark>, \u2060 before です。
  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "説明する" },
          { type: "element", tagName: "mark", properties: { className: ["m-good"] }, children: [{ type: "text", value: "考え方" }] },
          { type: "text", value: "です。" },
        ],
      },
    ],
  };
  rehypeEditorial({})(tree);
  const ch = tree.children[0].children;
  assert.equal(ch.length, 4);
  assert.equal(ch[0].value, "説明する");
  assert.equal(ch[1].tagName, "wbr");
  assert.equal(ch[2].tagName, "mark");
  assert.equal(ch[2].children.length, 1);
  assert.equal(ch[2].children[0].value, "考え方");
  assert.equal(ch[3].value, "\u2060です。");
});

test("Point 3b: minTailChars scopes strictly to block/paragraph tails and never merges mid-paragraph clauses or across periods", () => {
  const mid1 = segmentJapaneseWords("説明です。このグループの名称です。さらに続きます。", { minTailChars: 6 });
  assert.ok(mid1.includes("このグループの") && mid1.includes("名称です。"), JSON.stringify(mid1));
  assert.ok(!mid1.includes("このグループの名称です。"), JSON.stringify(mid1));
  assert.equal(mid1[mid1.length - 1], "さらに続きます。");

  const mid2 = segmentJapaneseWords("対象はフォールバック点検です。次の行へ。", { minTailChars: 6 });
  assert.ok(mid2.includes("フォールバック") && mid2.includes("点検です。"), JSON.stringify(mid2));
  assert.equal(mid2[mid2.length - 1], "次の行へ。");

  // Never merge two sentences across 。 even at block tail
  const crossSentence = segmentJapaneseWords("短い文。次も短い文。最後です。", { minTailChars: 6 });
  assert.ok(!crossSentence.some((s) => /。[^」』）】)]+。/.test(s)), JSON.stringify(crossSentence));

  // Explicit newline paragraph break still protects the pre-newline paragraph tail
  const multiPara = segmentJapaneseWords("これは説明です。\n次の行へ。", { minTailChars: 6 });
  assert.equal(multiPara[0], "これは説明です。");
  assert.equal(multiPara[multiPara.length - 1], "次の行へ。");
});

test("Point 3c: whitespace-preserving rawText eliminates MID_WORD false positives while keeping real CJK split detection", () => {
  const arrowBlock = {
    tag: "p",
    isVertical: false,
    textAlign: "left",
    fontSize: 16,
    letterSpacingPx: 0,
    contentWidth: 360,
    rawText: "平均文字数は68.3 → 104.5 字 へ変化した。",
    lines: [
      { text: "平均文字数は68.3 → 104.5 字", hasCode: false, width: 220, left: 0, right: 220, top: 10 },
      { text: "へ変化した。", hasCode: false, width: 96, left: 0, right: 96, top: 36 },
    ],
  };
  assert.deepEqual(
    evaluateBlockIssues(arrowBlock).filter((i) => i.type === "MID_WORD"),
    []
  );

  const latinSpaceBlock = {
    tag: "p",
    isVertical: false,
    textAlign: "left",
    fontSize: 16,
    letterSpacingPx: 0,
    contentWidth: 360,
    rawText: "モデルの思考過程はThought Summaryとして表示されます。",
    lines: [
      { text: "モデルの思考過程はThought", hasCode: false, width: 230, left: 0, right: 230, top: 10 },
      { text: "Summaryとして表示されます。", hasCode: false, width: 240, left: 0, right: 240, top: 36 },
    ],
  };
  assert.deepEqual(
    evaluateBlockIssues(latinSpaceBlock).filter((i) => i.type === "MID_WORD"),
    []
  );

  const realSplitBlock = {
    tag: "p",
    isVertical: false,
    textAlign: "left",
    fontSize: 16,
    letterSpacingPx: 0,
    contentWidth: 360,
    rawText: "現代の日本語の組版を考える。",
    lines: [
      { text: "現代の日本", hasCode: false, width: 80, left: 0, right: 80, top: 10 },
      { text: "語の組版を考える。", hasCode: false, width: 144, left: 0, right: 144, top: 36 },
    ],
  };
  const realMid = evaluateBlockIssues(realSplitBlock).filter((i) => i.type === "MID_WORD");
  assert.equal(realMid.length, 1);
  assert.ok(realMid[0].context.includes("日本 / 語"), realMid[0].context);
});

test("Point 4: audit_web CLI arg parser supports --color-scheme, --dark, --media-only and keeps --ed-irradiation-offset untouched", () => {
  assert.equal(parseAuditArgs(["node", "audit_web.mjs", "a.html"]).colorScheme, "light");
  assert.equal(parseAuditArgs(["node", "audit_web.mjs", "a.html", "--dark"]).colorScheme, "dark");
  const both = parseAuditArgs(["node", "audit_web.mjs", "a.html", "--color-scheme", "both", "--media-only"]);
  assert.equal(both.colorScheme, "both");
  assert.equal(both.mediaOnly, true);
  assert.throws(
    () => parseAuditArgs(["node", "audit_web.mjs", "a.html", "--color-scheme", "sepia"]),
    /Invalid --color-scheme/
  );

  // Guardrail: --ed-irradiation-offset optical constants remain untouched
  const css = readRel("../assets/editorial-web.css");
  assert.ok(css.includes("--ed-irradiation-offset: 0.016em;"));
  assert.ok(css.includes("--ed-irradiation-offset: 0.018em;"));
  const opt = readRel("../web/optical-kerning.mjs");
  assert.ok(opt.includes("const darkOff = darkMode ? 0.018 : 0;"));
});

test("Point 5: representative expansion, width-budget target clamp, and React-Fiber safety guard", () => {
  assert.equal(computeRepresentativeExpansion([]), 0);
  assert.equal(computeRepresentativeExpansion([0.25]), 0.12); // pre-clamped at 0.12em
  // 2-line with one river outlier (0.345 -> 0.12) and one normal line (0.049): 0.6*0.049 + 0.4*0.12 = 0.0774
  assert.ok(Math.abs(computeRepresentativeExpansion([0.345, 0.049]) - 0.0774) < 1e-6);
  // 3-line median drops river outlier completely
  assert.equal(computeRepresentativeExpansion([0.34, 0.04, 0.05]), 0.05);
  // 5-line trimmed mean drops min (0.01) and max (0.35 -> 0.12)
  assert.ok(Math.abs(computeRepresentativeExpansion([0.01, 0.04, 0.05, 0.06, 0.35]) - 0.05) < 1e-6);

  // Case p2 (fitOffset = -0.038, lsBase = 0.012, lsTotal = -0.026, repExpansion = 0.0281, spare width):
  const p2 = computeLastLineTarget({
    lsTotalEm: -0.026,
    lsBaseEm: 0.012,
    repExpansionEm: 0.0281,
    lastSpanPx: 250,
    contentDimPx: 320,
    lastSlots: 15,
    fontSizePx: 16,
  });
  assert.equal(p2.apply, true);
  assert.equal(p2.targetLsEm, 0.0021);
  assert.equal(p2.deltaEm, 0.0281);

  // Aesthetic upper clamp: never exceed lsBase + 0.055em
  const capped = computeLastLineTarget({
    lsTotalEm: 0.012,
    lsBaseEm: 0.012,
    repExpansionEm: 0.11,
    lastSpanPx: 140,
    contentDimPx: 360,
    lastSlots: 8,
    fontSizePx: 16,
  });
  assert.equal(capped.apply, true);
  assert.equal(capped.targetLsEm, 0.067);
  assert.equal(capped.deltaEm, 0.055);

  // Width budget prevents accidental wrap when last line is already >= 95% full
  const full = computeLastLineTarget({
    lsTotalEm: 0.012,
    lsBaseEm: 0.012,
    repExpansionEm: 0.05,
    lastSpanPx: 306,
    contentDimPx: 320,
    lastSlots: 18,
    fontSizePx: 16,
    budgetRatio: 0.95,
  });
  assert.equal(full.apply, false);

  // Deadband (< 0.006em) skips wrapping
  const tiny = computeLastLineTarget({
    lsTotalEm: 0.012,
    lsBaseEm: 0.012,
    repExpansionEm: 0.004,
    lastSpanPx: 140,
    contentDimPx: 360,
    lastSlots: 8,
    fontSizePx: 16,
  });
  assert.equal(tiny.apply, false);

  // React Fiber ownership detection
  assert.equal(isReactManagedElement({ __reactFiber$xyz: {} }), true);
  assert.equal(isReactManagedElement({ __reactProps$123: {} }), true);
  assert.equal(isReactManagedElement({ tagName: "P" }), false);

  // Pre-set negative --ed-fit-offset / print .fit-tight-* must NOT depress lsBaseEm below true base tracking
  const darkSqueezed = computeLastLineTarget({
    lsTotalEm: -0.014, // 0.006 base + 0.018 dark - 0.038 fitOffset
    lsBaseEm: 0.024, // recovered via lsTotalEm - activeFitEm
    repExpansionEm: 0.096, // preceding avg 1.082em vs 0.986em
    lastSpanPx: 120,
    contentDimPx: 358,
    lastSlots: 7,
    fontSizePx: 15,
  });
  assert.equal(darkSqueezed.apply, true);
  assert.equal(darkSqueezed.targetLsEm, 0.079); // 0.024 + 0.055 cap (NOT choked to 0.041!)
  assert.equal(darkSqueezed.deltaEm, 0.093);

  // Desktop Light with --ed-fit-offset: -0.032em recovers true lsBaseEm = 0.012em -> targetLsEm = 0.067em (NOT 0.035em!)
  const desktopLight = computeLastLineTarget({
    lsTotalEm: -0.02,
    lsBaseEm: 0.012,
    repExpansionEm: 0.124,
    lastSpanPx: 105,
    contentDimPx: 504,
    lastSlots: 6,
    fontSizePx: 15,
  });
  assert.equal(desktopLight.apply, true);
  assert.equal(desktopLight.targetLsEm, 0.067);
});
