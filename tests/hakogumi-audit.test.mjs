// Regression tests for the 5-point Hakogumi, prekern auto-embed, audit_web, cross-tag <wbr>,
// block-tail minTailChars, dark-mode CLI, and last-line average-pitch matching upgrades.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { formatEditorialHtml, segmentJapaneseWords } from "../web/editorial.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";
import {
  computePitchDispersion,
  scoreHakogumiCandidate,
  solveKnuthPlassLineBreaks,
  shouldAcceptParagraphBalance,
  computeRepresentativeExpansion,
  computeLastLineTarget,
  isReactManagedElement,
  unwrapLastLineSpans,
  unwrapParagraphBalance,
} from "../web/core/hakogumi-fit.mjs";
import {
  parsePrekernArgs,
  buildHakogumiInlineScript,
  applyHakogumiEmbed,
} from "../scripts/prekern_html.mjs";
import { parseAuditArgs, evaluateBlockIssues } from "../scripts/audit_web.mjs";
import { findChrome, launchChromeCdp } from "../scripts/lib/cdp.mjs";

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
  // `方|で` is a letter–letter boundary that `word-break: keep-all` already keeps together: no joiner needed.
  assert.equal(out, '説明する<wbr><mark class="m-good">考え方</mark>です。');
  assert.equal(formatEditorialHtml(out), out, "formatEditorialHtml must be idempotent");

  // Mid-word inline highlight must NOT insert <wbr> inside 日本語
  const midWord = formatEditorialHtml("日本<mark>語</mark>の組版");
  assert.ok(!midWord.includes("日本<wbr><mark>語"), `unexpected mid-word <wbr>: ${midWord}`);
  assert.ok(midWord.includes("の<wbr>組版"), midWord);

  // <code> and <pre> remain untouched; Latin stays a single unbroken .ed-latin span
  const withCode = formatEditorialHtml("参照する<code>japanese-readability.md</code>と<a href=\"#\">Next.js 15</a>で構築する。");
  assert.ok(withCode.includes("<code>japanese-readability.md</code>"), withCode);
  assert.ok(/<span class="ed-latin[^"]*">Next\.js\u00a015<\/span>/.test(withCode), withCode);

  // rehypeEditorial parity: <wbr> before <mark>, none inside <mark>, no joiner before です。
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
  assert.equal(ch[3].value, "です。");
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

test("audit_web: a line may end after the dash of a range at every level; before it and inside a figure stay violations", () => {
  const issues = (lines, extra) =>
    evaluateBlockIssues({ tag: "p", textAlign: "left", lines: lines.map((text, i) => ({ text, top: i * 30, right: 300 })), ...extra })
      .filter((i) => i.type === "KINSOKU" || i.type === "MID_WORD")
      .map((i) => i.type);
  for (const extra of [{ wordBreak: "normal" }, { wordBreak: "keep-all", softBreaks: true }, { wordBreak: "keep-all" }]) {
    assert.deepEqual(issues(["受付は毎日10:30〜", "18:00で開きます。"], extra), [], JSON.stringify(extra));
    assert.ok(issues(["受付は毎日10:30", "〜18:00で開きます。"], extra).includes("KINSOKU"));
    assert.ok(issues(["受付は毎日10:", "30〜18:00で開きます。"], extra).includes("KINSOKU"));
  }
});

test("audit_web: a line may end at a link fold of a long URL; a cut anywhere else in it stays a violation", () => {
  const mid = (lines) =>
    evaluateBlockIssues({ tag: "p", textAlign: "left", wordBreak: "keep-all", lines: lines.map((text, i) => ({ text, top: i * 30, right: 300 })) })
      .filter((i) => i.type === "MID_WORD").length;
  assert.equal(mid(["資料は https://example.", "com/docs/annual_", "report.pdf です。"]), 0);
  assert.equal(mid(["資料は https://example.", "com/docs/annual_rep", "ort.pdf です。"]), 1);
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

test("Stage 1: computePitchDispersion & scoreHakogumiCandidate favor lower dispersion, line-count preservation, and smaller |delta| ties", () => {
  assert.deepEqual(computePitchDispersion([]), {
    count: 0,
    min: 0,
    max: 0,
    mean: 0,
    spread: 0,
    stdDev: 0,
  });

  const d1 = computePitchDispersion([0.02, 0.02, 0.14, 0.02, NaN, Infinity]);
  assert.equal(d1.count, 4);
  assert.ok(Math.abs(d1.min - 0.02) < 1e-9);
  assert.ok(Math.abs(d1.max - 0.14) < 1e-9);
  assert.ok(Math.abs(d1.mean - 0.05) < 1e-9);
  assert.ok(Math.abs(d1.spread - 0.12) < 1e-9);
  assert.ok(Math.abs(d1.stdDev - Math.sqrt(0.0027)) < 1e-6);

  // Even when maxStretch <= 0.14, Stage 1 scoring prefers much tighter pitch dispersion
  const baseUneven = {
    maxStretch: 0.14,
    minExtra: 0.01,
    lastCoreLen: 8,
    lineCount: 5,
    lineExpansions: [0.01, 0.02, 0.14, 0.02],
  };
  const candEven = {
    maxStretch: 0.06,
    minExtra: 0.04,
    lastCoreLen: 8,
    lineCount: 5,
    lineExpansions: [0.04, 0.05, 0.06, 0.05],
  };
  assert.ok(
    scoreHakogumiCandidate(candEven, -0.016, baseUneven) <
      scoreHakogumiCandidate(baseUneven, 0, baseUneven) - 0.5,
    "Even pitch dispersion must decisively beat uneven dispersion at the same line count"
  );

  // Tie-breaking: when dispersion is identical, smaller |delta| wins
  assert.ok(
    scoreHakogumiCandidate(candEven, -0.008, baseUneven) <
      scoreHakogumiCandidate(candEven, -0.032, baseUneven),
    "Smaller |delta| must break ties when dispersion is equal"
  );

  // Line-count preservation: growing +1 line is penalized when baseline has no severe river or widow
  const candGrew = { ...candEven, lineCount: 6 };
  assert.ok(
    scoreHakogumiCandidate(candEven, -0.016, baseUneven) <
      scoreHakogumiCandidate(candGrew, -0.008, baseUneven),
    "Same-line-count candidate must beat +1 line candidate when baseline has no severe river/widow"
  );

  // Severe widow elimination overrides +1 line penalty
  const baseWidow = { maxStretch: 0.08, minExtra: 0.02, lastCoreLen: 1, lineCount: 4, lineExpansions: [0.02, 0.05, 0.08] };
  const candFixedWidow = { maxStretch: 0.07, minExtra: 0.03, lastCoreLen: 6, lineCount: 5, lineExpansions: [0.03, 0.05, 0.06, 0.07] };
  assert.ok(
    scoreHakogumiCandidate(candFixedWidow, 0.022, baseWidow) <
      scoreHakogumiCandidate(baseWidow, 0, baseWidow),
    "Eliminating a 1-char widow must outweigh +1 line penalty"
  );

  // MF-2: Stage 1 must decisively reject 4->5 line expansion that degrades clean lines into a newly stretched non-final line
  const baseCode4L = {
    maxStretch: 3.5566,
    minExtra: 0.0457,
    lastCoreLen: 21,
    lineCount: 4,
    contentDimPx: 358,
    fs: 16,
    lineExpansions: [3.5566, 0.0457],
  };
  const candCode5LDegraded = {
    maxStretch: 3.5305,
    minExtra: 0.2216,
    lastCoreLen: 10,
    lineCount: 5,
    contentDimPx: 358,
    fs: 16,
    lineExpansions: [3.5305, 0.2216, 0.6237],
  };
  assert.ok(
    scoreHakogumiCandidate(candCode5LDegraded, 0.022, baseCode4L) >
      scoreHakogumiCandidate(baseCode4L, 0, baseCode4L) + 10,
    "Stage 1 must reject 4->5 expansion that fails to eliminate the worst river and creates a newly stretched Line 4"
  );
});

test("Stage 2: solveKnuthPlassLineBreaks optimizes pitch dispersion, preserves exact line count N, and guards against widows & oversize tokens", () => {
  // Build a 16-segment 4-line paragraph (contentDim = 320px, fs = 16px, 20ch per line):
  // Greedy packs L0 (312px, e~0.03), L1 (312px, e~0.03), hits a 128px code token so L2 is left with only 216px (river e~0.50!),
  // and L3 gets [128px code + 48px tail] = 176px (lots of spare capacity on final line).
  const widths = [
    48, 48, 48, 48, 64, 56, // 312px
    48, 48, 48, 48, 64, 56, // 312px
    64, 72, 80,             // 216px (loose river before 128px code!)
    128, 80,                // 208px (final line with 112px spare!)
  ];
  let cursor = 0;
  const segs = widths.map((w, idx) => {
    const startPx = cursor;
    cursor += w;
    const isCode = idx === 15;
    const chars = Math.round(w / 16);
    return {
      startPx,
      endPx: cursor,
      visLen: isCode ? 14 : chars,
      coreLen: isCode ? 14 : chars,
      justSlots: isCode ? 0 : chars,
      allCode: isCode,
      spaceAfter: false,
      insideProtectedAfter: false,
    };
  });

  // Compute greedy baseline breaks for comparison
  const contentDimPx = 320;
  const sol = solveKnuthPlassLineBreaks(segs, {
    targetLines: 4,
    contentDimPx,
    fontSizePx: 16,
    minLastCore: 4,
    baselineMeanExp: 0.19,
    baselineMinExp: 0.03,
    baselineMaxExp: 0.50,
  });

  assert.ok(sol, "DP solver must find a feasible 4-line layout");
  assert.equal(sol.lineRanges.length, 4, "Exact same line count N = 4 must be preserved");
  assert.equal(sol.breaks.length, 3);
  assert.ok(sol.lastCoreLen >= 4, `Must not create a widow on line N-1 (got ${sol.lastCoreLen})`);
  // Greedy had spread ~0.47em (0.50 - 0.03); Knuth-Plass must drastically cut both spread and maxStretch
  assert.ok(
    sol.dispersion.spread < 0.25,
    `Expected DP spread < 0.25em vs greedy ~0.47em, got ${sol.dispersion.spread.toFixed(4)}`
  );
  assert.ok(
    sol.maxStretch < 0.28,
    `Expected DP maxStretch < 0.28em vs greedy ~0.50em, got ${sol.maxStretch.toFixed(4)}`
  );
  // Every planned line must fit strictly inside contentDimPx
  for (const [a, b] of sol.lineRanges) {
    assert.ok(segs[b].endPx - segs[a].startPx <= contentDimPx, `Line [${a}..${b}] exceeded contentDimPx`);
  }

  // Infeasible / edge cases return null cleanly
  assert.equal(solveKnuthPlassLineBreaks([], { targetLines: 3, contentDimPx: 320 }), null);
  assert.equal(solveKnuthPlassLineBreaks(segs.slice(0, 2), { targetLines: 3, contentDimPx: 320 }), null);
  assert.equal(solveKnuthPlassLineBreaks(segs, { targetLines: 1, contentDimPx: 320 }), null);

  // Oversized unbreakable single token (> contentDimPx) must not crash DP
  const oversizeSegs = [
    { startPx: 0, endPx: 96, visLen: 6, coreLen: 6, justSlots: 6, allCode: false },
    { startPx: 96, endPx: 496, visLen: 40, coreLen: 40, justSlots: 0, allCode: true }, // 400px > 320px
    { startPx: 496, endPx: 640, visLen: 9, coreLen: 9, justSlots: 9, allCode: false },
  ];
  const oversizeSol = solveKnuthPlassLineBreaks(oversizeSegs, {
    targetLines: 3,
    contentDimPx: 320,
    fontSizePx: 16,
    minLastCore: 4,
  });
  assert.ok(oversizeSol, "Oversized single token on its own line must remain feasible without crashing");
  assert.equal(oversizeSol.lineRanges.length, 3);
  assert.deepEqual(oversizeSol.lineRanges[1], [1, 1]);

  // Verification / revert guard tests
  const baseM = {
    lineCount: 5,
    maxLineSpanPx: 520,
    contentDimPx: 520,
    fs: 16,
    lastCoreLen: 8,
    minExtra: 0.01,
    maxStretch: 0.2,
    pitchSpread: 0.18,
    pitchStdDev: 0.07,
    lineExpansions: [0.02, 0.04, 0.2, 0.03],
  };
  const goodAfter = {
    ...baseM,
    maxStretch: 0.11,
    pitchSpread: 0.07,
    pitchStdDev: 0.028,
    lineExpansions: [0.04, 0.08, 0.11, 0.07],
  };
  assert.equal(shouldAcceptParagraphBalance(baseM, goodAfter), true, "Genuine dispersion reduction at same N must accept");
  assert.equal(
    shouldAcceptParagraphBalance(baseM, { ...goodAfter, lineCount: 6 }),
    false,
    "Revert guard must reject when line count grows"
  );
  assert.equal(
    shouldAcceptParagraphBalance(baseM, { ...goodAfter, maxLineSpanPx: 525 }),
    false,
    "Revert guard must reject on box overflow"
  );
  assert.equal(
    shouldAcceptParagraphBalance(baseM, { ...goodAfter, lastCoreLen: 2 }),
    false,
    "Revert guard must reject when a new widow is created"
  );
  assert.equal(
    shouldAcceptParagraphBalance(baseM, { ...goodAfter, lineExpansions: [0.22, 0.22, 0.22, 0.22], maxStretch: 0.22, pitchSpread: 0.0 }),
    false,
    "Revert guard must reject when stretching creates new river lines above stretchLimit"
  );
  // Must-Fix #1: reject river multiplication (Plate 02 exact vector: 1 river -> 3 rivers, regressing C2 0.006 -> 0.345)
  assert.equal(
    shouldAcceptParagraphBalance(
      { ...baseM, contentDimPx: 258, maxLineSpanPx: 258, maxStretch: 0.485, pitchSpread: 0.478, pitchStdDev: 0.159, lineExpansions: [0.306, 0.006, 0.185, 0.485, 0.173] },
      { ...baseM, contentDimPx: 258, maxLineSpanPx: 258, maxStretch: 0.348, pitchSpread: 0.321, pitchStdDev: 0.146, lineExpansions: [0.348, 0.345, 0.345, 0.072, 0.027] }
    ),
    false,
    "Revert guard must reject multi-column river multiplication (C1-C3 at +0.345..+0.348em)"
  );
  // Must-Fix #1: reject regressing a clean line (<= 0.12em) into a > 0.25em river even when total >0.25 count stays 1
  assert.equal(
    shouldAcceptParagraphBalance(
      { ...baseM, contentDimPx: 320, maxLineSpanPx: 320, maxStretch: 0.42, pitchSpread: 0.37, pitchStdDev: 0.17, lineExpansions: [0.05, 0.42, 0.06] },
      { ...baseM, contentDimPx: 320, maxLineSpanPx: 320, maxStretch: 0.29, pitchSpread: 0.22, pitchStdDev: 0.10, lineExpansions: [0.29, 0.08, 0.07] }
    ),
    false,
    "Revert guard must reject regressing a clean line (<= 0.12em) into a > 0.25em river"
  );
  // Must-Fix #1: morphological boundary for 重んじてきました。 must never split き / ました。 (both tail and mid-paragraph)
  assert.deepEqual(
    segmentJapaneseWords("字送りを重んじてきました。"),
    ["字送りを", "重んじて", "きました。"]
  );
  assert.deepEqual(
    segmentJapaneseWords("字送りを重んじてきました。2026年の組版です。"),
    ["字送りを", "重んじて", "きました。", "2026年の", "組版です。"]
  );
  // ADV-4: passive/causative suru-verb endings must never split mid-inflection (`さ / れます。` or `さ / せて`)
  assert.deepEqual(
    segmentJapaneseWords("読めるかによって左右されます。とくに重要です。"),
    ["読めるか", "によって", "左右", "されます。", "とくに", "重要です。"]
  );
  const markPassiveHtml = formatEditorialHtml("思考過程は<mark>構造化出力</mark>されます。次の文です。");
  assert.ok(
    markPassiveHtml.includes("</mark><wbr>されます。"),
    `Expected clean </mark><wbr>されます。 break without さ/れます split: ${markPassiveHtml}`
  );
  // Must-Fix #2: reject stranded short non-final line (ragged right void, fillRatio < 0.88)
  assert.equal(
    shouldAcceptParagraphBalance(
      { ...baseM, minNonFinalFillRatio: 0.98 },
      { ...goodAfter, minNonFinalFillRatio: 0.55 }
    ),
    false,
    "Revert guard must reject stranding a non-final line below 88% fill (ragged right void)"
  );
  // Must-Fix #2: DP solver must disallow stranding a short allCode segment alone on a non-final line
  const strandedCodeSegs = [
    { startPx: 0, endPx: 140, visLen: 8, coreLen: 8, justSlots: 8, allCode: false },
    { startPx: 140, endPx: 310, visLen: 14, coreLen: 14, justSlots: 0, allCode: true }, // 170px = 53% of 320px
    { startPx: 310, endPx: 540, visLen: 14, coreLen: 14, justSlots: 14, allCode: false },
    { startPx: 540, endPx: 680, visLen: 8, coreLen: 8, justSlots: 8, allCode: false },
  ];
  const strandedSol = solveKnuthPlassLineBreaks(strandedCodeSegs, {
    targetLines: 3,
    contentDimPx: 320,
    fontSizePx: 16,
    minLastCore: 4,
  });
  if (strandedSol) {
    for (let li = 0; li < strandedSol.lineRanges.length - 1; li++) {
      const [a, b] = strandedSol.lineRanges[li];
      const allCode = strandedCodeSegs.slice(a, b + 1).every((s) => s.allCode);
      if (allCode) {
        assert.ok(
          strandedCodeSegs[b].endPx - strandedCodeSegs[a].startPx >= 320 * 0.88,
          "DP must never strand an allCode line below 88% width on a non-final line"
        );
      }
    }
  }
  assert.equal(
    shouldAcceptParagraphBalance(baseM, { ...baseM, pitchSpread: 0.178, pitchStdDev: 0.069 }),
    false,
    "Revert guard must reject negligible non-improvement"
  );
});

test("Stage 2: unwrapParagraphBalance & unwrapLastLineSpans are idempotent and prekern_html parses --no-balance-print", () => {
  // Minimal mock DOM verifying exact unwrap & wbr style restoration + idempotency
  let normalized = 0;
  const makeStyle = (init = {}) => {
    const map = { ...init };
    return {
      removeProperty(k) {
        delete map[k];
      },
      get display() {
        return map.display || "";
      },
    };
  };
  const makeParent = () => {
    const children = [];
    return {
      children,
      insertBefore(node, ref) {
        const idx = children.indexOf(ref);
        if (idx >= 0) children.splice(idx, 0, node);
        else children.push(node);
        node.parentNode = this;
      },
      removeChild(node) {
        const idx = children.indexOf(node);
        if (idx >= 0) children.splice(idx, 1);
        node.parentNode = null;
      },
      normalize() {
        normalized++;
      },
    };
  };

  const parent = makeParent();
  const childA = { id: "a", parentNode: null };
  const childB = { id: "b", parentNode: null };
  const joinSpan = {
    parentNode: parent,
    _kids: [childA, childB],
    get firstChild() {
      return this._kids[0] || null;
    },
  };
  const origInsert = parent.insertBefore.bind(parent);
  parent.insertBefore = (node, ref) => {
    const kIdx = joinSpan._kids.indexOf(node);
    if (kIdx >= 0) joinSpan._kids.splice(kIdx, 1);
    return origInsert(node, ref);
  };
  parent.children.push(joinSpan);

  const wbrAttrs = { "data-ed-kp-wbr": "1", style: "display: none;" };
  const wbrNode = {
    style: makeStyle({ display: "none" }),
    removeAttribute(k) {
      delete wbrAttrs[k];
    },
    getAttribute(k) {
      return wbrAttrs[k] ?? null;
    },
  };

  let joinActive = true;
  let wbrActive = true;
  const mockRoot = {
    querySelectorAll(sel) {
      if (sel.includes("data-ed-kp-join")) {
        if (!joinActive) return [];
        joinActive = false;
        return [joinSpan];
      }
      if (sel.includes("data-ed-kp-wbr")) {
        if (!wbrActive) return [];
        wbrActive = false;
        return [wbrNode];
      }
      return [];
    },
  };

  const firstCount = unwrapParagraphBalance(mockRoot);
  assert.equal(firstCount, 2);
  assert.equal(parent.children.length, 2);
  assert.equal(parent.children[0].id, "a");
  assert.equal(parent.children[1].id, "b");
  assert.equal(normalized, 1);
  assert.equal(wbrAttrs["data-ed-kp-wbr"], undefined);
  assert.equal(wbrNode.style.display, "");
  assert.equal(unwrapParagraphBalance(mockRoot), 0, "Second unwrap call must be a clean no-op (idempotent)");
  assert.equal(unwrapLastLineSpans(null), 0);

  // CLI arg parser check for --no-balance-print
  const printDef = parsePrekernArgs(["node", "prekern_html.mjs", "a.html", "--match-last-line-print"]);
  assert.equal(printDef.balancePrint, true);
  const printNoBal = parsePrekernArgs([
    "node",
    "prekern_html.mjs",
    "a.html",
    "--match-last-line-print",
    "--no-balance-print",
  ]);
  assert.equal(printNoBal.balancePrint, false);
});

let _hasChrome = false;
try {
  findChrome();
  _hasChrome = true;
} catch {
  _hasChrome = false;
}

test(
  "Stage 2 Chromium integration: low-dispersion no-op skip, React-Fiber skip guard, revert guard, clean copy-paste/unwrap, and double-run prekern_html byte-identical idempotency",
  { skip: !_hasChrome },
  async () => {
    const repoRoot = fileURLToPath(new URL("..", import.meta.url));
    const css = readRel("../assets/editorial-web.css");
    const hakUrl = pathToFileURL(path.join(repoRoot, "web", "core", "hakogumi-fit.mjs")).href;
    const prekernScript = path.join(repoRoot, "scripts", "prekern_html.mjs");

    // 1. Live Chromium test for low-dispersion skip, React-Fiber guard, unwrap restore, and revert guard
    const cdp = await launchChromeCdp({
      prefix: "jp-ed-cdp-",
      extraArgs: ["--allow-file-access-from-files"],
    });
    const tmpHtml = path.join(cdp.tmpDir, "stage2-integration.html");
    const prekernHtml = path.join(cdp.tmpDir, "prekern-idemp.html");
    try {
      const pBalance = formatEditorialHtml(
        "Next.js 15 や Astro の静的ビルドでは、<mark>OpenType GPOS</mark> のカーニング情報を壊さずに、ビルド時に <code>prekern_html.mjs</code> を自動実行して見出しの字詰めを焼き込みます。本文には <code>hakogumi-fit.mjs</code> で箱組みの均等割り付けを適用し、行ごとの字間ばらつきを抑えながら美しい版面を保ちます。"
      );
      const pShort2Lines = formatEditorialHtml("短い二行だけの段落です。二行しかないので段落均等化はスキップされます。");
      const pUniform = formatEditorialHtml(
        "日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版日本語組版。"
      );
      const pLongCodeEdge = formatEditorialHtml(
        "長大な識別子 <code>very_long_unbreakable_identifier_filename_2026_v3.config.mjs</code> を含む段落では、過剰な圧縮や強制改行を避けつつ自然にフォールバックします。"
      );
      const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
        ${css}
        body { font-family: "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", "IPAGothic", sans-serif; font-size: 16px; line-height: 1.85; padding: 20px; }
        .col { width: 520px; }
        .col-short { width: 520px; }
        .col-uniform { width: 320px; }
        .col-mobile { width: 358px; font-size: 15px; }
        .col-mobile p { font-size: 15px; line-height: 1.8; font-feature-settings: "palt" 1, "kern" 1; --ed-prose-tracking: 0.006em; }
        code { font-family: Menlo, monospace; font-size: 0.88em; padding: 1px 4px; }
      </style></head><body>
        <div id="col-balance" class="col ed-container">
          <p id="p-normal" class="ed-prose">${pBalance}</p>
          <p id="p-react" class="ed-prose">${pBalance}</p>
          <p id="p-react-optin" class="ed-prose" data-ed-static-dom="1">${pBalance}</p>
        </div>
        <div class="col-short ed-container">
          <p id="p-short" class="ed-prose">${pShort2Lines}</p>
        </div>
        <div class="col-uniform ed-container">
          <p id="p-uniform" class="ed-prose">${pUniform}</p>
        </div>
        <div class="col-mobile ed-container">
          <p id="p-long-code" class="ed-prose">${pLongCodeEdge}</p>
        </div>
      </body></html>`;
      fs.writeFileSync(tmpHtml, html, "utf8");

      const { targetInfos } = await cdp.call("Target.getTargets");
      const { sessionId } = await cdp.call("Target.attachToTarget", {
        targetId: targetInfos.find((t) => t.type === "page").targetId,
        flatten: true,
      });
      await cdp.call("Page.enable", {}, sessionId);
      await cdp.call("Runtime.enable", {}, sessionId);
      await cdp.call(
        "Emulation.setDeviceMetricsOverride",
        { width: 1000, height: 900, deviceScaleFactor: 2, mobile: false },
        sessionId
      );
      await cdp.navigateAndWait(pathToFileURL(tmpHtml).href, sessionId);

      const evalRes = await cdp.call(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            const hak = await import(${JSON.stringify(hakUrl)});
            const colBalance = document.getElementById("col-balance");
            const pNormal = document.getElementById("p-normal");
            const pReact = document.getElementById("p-react");
            const pReactOptIn = document.getElementById("p-react-optin");
            const pShort = document.getElementById("p-short");
            const pUniform = document.getElementById("p-uniform");
            const pLongCode = document.getElementById("p-long-code");

            // Select a real editorial column width where the active OS font metrics exhibit
            // uneven breaks that exercise both Stage 1 (--ed-fit-offset) and Stage 2 (Knuth-Plass).
            // Tries 520px first (immediate hit on macOS Hiragino Sans) before probing fallback widths
            // for headless Linux system fonts (DejaVu / Noto Sans CJK / Liberation).
            const pProbe = pNormal.cloneNode(true);
            pProbe.id = "p-probe";
            colBalance.appendChild(pProbe);
            const candidateWidths = [520, 500, 480, 460, 440, 420, 400, 380, 360, 540, 560];
            for (let w = 320; w <= 580; w += 5) {
              if (!candidateWidths.includes(w)) candidateWidths.push(w);
            }
            let selectedWidth = 520;
            for (const w of candidateWidths) {
              colBalance.style.width = w + "px";
              pProbe.style.removeProperty("--ed-fit-offset");
              hak.unwrapLastLineSpans(pProbe);
              hak.unwrapParagraphBalance(pProbe);
              hak.fitProseParagraphs(colBalance, { selector: "#p-probe", balanceParagraph: false, matchLastLine: false, force: true });
              const s1Off = pProbe.style.getPropertyValue("--ed-fit-offset");
              if (!s1Off) continue;
              hak.fitProseParagraphs(colBalance, { selector: "#p-probe", force: true });
              const probeJoins = pProbe.querySelectorAll("[data-ed-kp-join]").length;
              const probeWbrs = pProbe.querySelectorAll("[data-ed-kp-wbr]").length;
              if (probeJoins > 0 && probeWbrs > 0) {
                selectedWidth = w;
                break;
              }
            }
            pProbe.remove();
            colBalance.style.width = selectedWidth + "px";

            // Mark React-owned elements
            pReact.__reactFiber$test = {};
            pReactOptIn.__reactFiber$test = {};

            const origNormalHtml = pNormal.innerHTML;
            const origNormalText = pNormal.innerText;
            const origReactHtml = pReact.innerHTML;
            const origLongCodeHtml = pLongCode.innerHTML;
            const origLongCodeText = pLongCode.innerText;

            hak.fitProseParagraphs(document, { force: true });

            const normalJoins = pNormal.querySelectorAll("[data-ed-kp-join]").length;
            const normalWbrs = pNormal.querySelectorAll("[data-ed-kp-wbr]").length;
            const normalTextAfter = pNormal.innerText;
            const normalLatinCount = pNormal.querySelectorAll(".ed-latin").length;
            const normalMarkCount = pNormal.querySelectorAll("mark").length;

            const reactJoins = pReact.querySelectorAll("[data-ed-kp-join]").length;
            const reactWbrs = pReact.querySelectorAll("[data-ed-kp-wbr]").length;
            const reactLast = pReact.querySelectorAll("[data-ed-last-line]").length;
            const reactFitOffset = pReact.style.getPropertyValue("--ed-fit-offset");
            const reactHtmlUnchanged = pReact.innerHTML === origReactHtml;

            const reactOptInJoins = pReactOptIn.querySelectorAll("[data-ed-kp-join]").length;
            const shortJoins = pShort.querySelectorAll("[data-ed-kp-join]").length;
            const shortWbrs = pShort.querySelectorAll("[data-ed-kp-wbr]").length;
            const uniformJoins = pUniform.querySelectorAll("[data-ed-kp-join]").length;
            const uniformWbrs = pUniform.querySelectorAll("[data-ed-kp-wbr]").length;

            // MF-1 & MF-2 Chromium regression check: oversized <code> inserts reversible delimiter <wbr data-ed-kp-codewbr="1">,
            // eliminates the Line 1 '長大な識別子' pre-code void (pulls 'very_long_' onto L1), keeps compact <= 4 lines,
            // preserves byte-identical copy-paste innerText, keeps every non-final line >= 0.88 fillRatio, and unwraps cleanly.
            const longCodeJoins = pLongCode.querySelectorAll("[data-ed-kp-join]").length;
            const longCodeWbrs = pLongCode.querySelectorAll("[data-ed-kp-wbr]").length;
            const longCodeCodeWbrs = pLongCode.querySelectorAll("[data-ed-kp-codewbr]").length;
            const longCodeCopyExact = pLongCode.innerText === origLongCodeText;
            const lcRange = document.createRange();
            const lcW = document.createTreeWalker(pLongCode, NodeFilter.SHOW_TEXT);
            const lcLines = [];
            let lcNode;
            const lcBoxW = pLongCode.getBoundingClientRect().width;
            while ((lcNode = lcW.nextNode())) {
              const s = lcNode.nodeValue || "";
              for (let i = 0; i < s.length; i++) {
                if (s[i] === "\\u2060" || s[i] === "\\u200b") continue;
                lcRange.setStart(lcNode, i);
                lcRange.setEnd(lcNode, i + 1);
                const rs = lcRange.getClientRects();
                if (!rs.length) continue;
                const b = rs[rs.length - 1];
                if (b.width === 0 && /\\s/.test(s[i])) continue;
                const midY = (b.top + b.bottom) * 0.5;
                const prev = lcLines[lcLines.length - 1];
                if (!prev || Math.abs(midY - prev.midY) > 7) {
                  lcLines.push({ midY, left: b.left, right: b.right, text: s[i] });
                } else {
                  prev.left = Math.min(prev.left, b.left);
                  prev.right = Math.max(prev.right, b.right);
                  prev.text += s[i];
                }
              }
            }
            const longCodeLineCount = lcLines.length;
            const longCodeLine1Text = lcLines[0]?.text || "";
            const longCodeMinNonFinalFill = lcLines.length >= 2
              ? Math.min(...lcLines.slice(0, -1).map((l) => (l.right - l.left) / lcBoxW))
              : 1;

            // Verify clean unwrap/restore idempotency (including codewbr & codewrap)
            hak.unwrapLastLineSpans(pNormal);
            hak.unwrapParagraphBalance(pNormal);
            const restoredExact = pNormal.innerHTML === origNormalHtml;
            const secondUnwrap = hak.unwrapParagraphBalance(pNormal);
            hak.unwrapLastLineSpans(pLongCode);
            hak.unwrapParagraphBalance(pLongCode);
            const longCodeRestoredExact = pLongCode.innerHTML === origLongCodeHtml;

            // Verify revert guard: force a DOM resize mismatch during Stage 2 or force-test balanceParagraph: "force" on React
            hak.fitProseParagraphs(pReact.parentElement, { selector: "#p-react", balanceParagraph: "force", force: true });
            const reactForcedJoins = pReact.querySelectorAll("[data-ed-kp-join]").length;
            hak.unwrapParagraphBalance(pReact);
            const reactRestoredExact = pReact.innerHTML === origReactHtml;

            return {
              selectedWidth,
              normalJoins,
              normalWbrs,
              copyPasteExact: normalTextAfter === origNormalText,
              normalLatinCount,
              normalMarkCount,
              reactJoins,
              reactWbrs,
              reactLast,
              reactFitOffset,
              reactHtmlUnchanged,
              reactOptInJoins,
              shortJoins,
              shortWbrs,
              uniformJoins,
              uniformWbrs,
              longCodeJoins,
              longCodeWbrs,
              longCodeCodeWbrs,
              longCodeCopyExact,
              longCodeLineCount,
              longCodeLine1Text,
              longCodeMinNonFinalFill,
              longCodeRestoredExact,
              restoredExact,
              secondUnwrap,
              reactForcedJoins,
              reactRestoredExact,
            };
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );

      assert.equal(evalRes.exceptionDetails, undefined);
      const r = evalRes.result.value;
      assert.ok(r.normalJoins > 0 && r.normalWbrs > 0, `Expected Stage 2 to balance p-normal: ${JSON.stringify(r)}`);
      assert.equal(r.copyPasteExact, true, "Copy-paste innerText must be identical after Stage 2");
      assert.equal(r.normalLatinCount, 3, "Unbroken .ed-latin spans must be preserved (Next.js 15, Astro, OpenType GPOS)");
      assert.equal(r.normalMarkCount, 1, "<mark> must never be split by Stage 2");
      assert.equal(r.reactJoins, 0, "React-owned element must skip Stage 2 DOM gluing");
      assert.equal(r.reactWbrs, 0, "React-owned element must skip Stage 2 <wbr> hiding");
      assert.equal(r.reactLast, 0, "React-owned element must skip last-line DOM wrapping");
      assert.equal(r.reactHtmlUnchanged, true, "React-owned element innerHTML must remain untouched");
      assert.ok(r.reactFitOffset.length > 0, "React-owned element must still receive Stage 1 --ed-fit-offset");
      assert.ok(r.reactOptInJoins > 0, "data-ed-static-dom opt-in must allow Stage 2 on React element");
      assert.ok(r.reactForcedJoins > 0, "balanceParagraph: 'force' must allow Stage 2 on React element");
      assert.equal(r.shortJoins, 0, "2-line paragraph must skip Stage 2 (0 DOM mutations)");
      assert.equal(r.shortWbrs, 0);
      assert.equal(r.uniformJoins, 0, "Low-dispersion uniform paragraph must skip Stage 2 (0 DOM mutations)");
      assert.equal(r.uniformWbrs, 0);
      assert.equal(r.longCodeJoins, 0, "Unbreakable long <code> paragraph must skip Stage 2 gracefully (0 kpJoins)");
      assert.equal(r.longCodeWbrs, 0, "Unbreakable long <code> paragraph must skip Stage 2 gracefully (0 kpWbrs)");
      assert.ok(r.longCodeCodeWbrs > 0, "Oversized <code> must receive reversible delimiter <wbr data-ed-kp-codewbr='1'>");
      assert.equal(r.longCodeCopyExact, true, "Oversized <code> mitigation must keep copy-paste innerText byte-identical");
      assert.ok(r.longCodeLineCount <= 4, `Oversized <code> must stay compact <= 4 lines (got ${r.longCodeLineCount})`);
      assert.ok(
        r.longCodeLine1Text.includes("very_long_"),
        `Oversized <code> must flow onto Line 1 to eliminate the 長大な識別子 void (L1: ${r.longCodeLine1Text})`
      );
      assert.ok(
        r.longCodeMinNonFinalFill >= 0.88,
        `Every non-final line in long <code> fallback must stay >= 88% fill (got ${r.longCodeMinNonFinalFill.toFixed(3)})`
      );
      assert.equal(r.longCodeRestoredExact, true, "unwrapParagraphBalance must restore exact original <code> innerHTML");
      assert.equal(r.restoredExact, true, "unwrapLastLineSpans + unwrapParagraphBalance must restore exact original innerHTML");
      assert.equal(r.secondUnwrap, 0, "Second unwrapParagraphBalance call must return 0");
      assert.equal(r.reactRestoredExact, true);

      // 2. Double-run prekern_html.mjs byte-identical idempotency (Web mode strips all runtime KP spans/wbrs/codewbrs)
      fs.writeFileSync(prekernHtml, html, "utf8");
      execFileSync(process.execPath, [prekernScript, prekernHtml], { stdio: "pipe" });
      const run1 = fs.readFileSync(prekernHtml, "utf8");
      const run1NoScript = run1.replace(/<script\b[^>]*data-ed-hakogumi=[\s\S]*?<\/script>/gi, "");
      assert.ok(run1.includes('data-ed-hakogumi="1"'));
      assert.ok(!run1NoScript.includes("data-ed-kp-join"), "Static Web HTML body must not leak runtime data-ed-kp-join");
      assert.ok(!run1NoScript.includes("data-ed-kp-wbr"), "Static Web HTML body must not leak runtime data-ed-kp-wbr");
      assert.ok(!run1NoScript.includes("data-ed-kp-codewbr"), "Static Web HTML body must not leak runtime data-ed-kp-codewbr");
      assert.ok(!run1NoScript.includes("data-ed-kp-codewrap"), "Static Web HTML body must not leak runtime data-ed-kp-codewrap");
      assert.ok(!run1NoScript.includes("data-ed-last-line"), "Static Web HTML body must not leak runtime data-ed-last-line");
      execFileSync(process.execPath, [prekernScript, prekernHtml], { stdio: "pipe" });
      const run2 = fs.readFileSync(prekernHtml, "utf8");
      assert.equal(run1, run2, "Double-run prekern_html.mjs must be 100% byte-identical");
    } finally {
      await cdp.close();
    }
  }
);
