// Regression tests for HTML/Lead/Rehype API parity, `tcy` control, entity safety, feature parsing, and barrel exports.
import test from "node:test";
import assert from "node:assert/strict";
import * as editorial from "../web/editorial.mjs";
import * as optical from "../web/optical-kerning.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";

const {
  formatEditorialHtml,
  formatOpticalHeadingHtml,
  formatEditorialLeadHtml,
  solveOpticalKerning,
  groupOpticalRuns,
  isFontFeatureEnabled,
} = editorial;

function collectText(node) {
  if (!node) return "";
  if (node.type === "text") return node.value || "";
  if (Array.isArray(node.children)) return node.children.map(collectText).join("");
  return "";
}

function findElements(node, predicate, out = []) {
  if (!node) return out;
  if (node.type === "element" && predicate(node)) out.push(node);
  if (Array.isArray(node.children)) {
    for (const ch of node.children) findElements(ch, predicate, out);
  }
  return out;
}

test("isFontFeatureEnabled distinguishes enabled vs explicitly disabled OpenType tags", () => {
  assert.equal(isFontFeatureEnabled('"palt" 1, "kern" 0', "palt"), true);
  assert.equal(isFontFeatureEnabled('"palt" 1, "kern" 0', "kern"), false);
  assert.equal(isFontFeatureEnabled('"palt" 0', "palt"), false);
  assert.equal(isFontFeatureEnabled('"palt" off', "palt"), false);
  assert.equal(isFontFeatureEnabled("'palt' on", "palt"), true);
  assert.equal(isFontFeatureEnabled('"palt"', "palt"), true);
  assert.equal(isFontFeatureEnabled('"palt" 1, "palt" 0', "palt"), false);
  assert.equal(isFontFeatureEnabled("normal", "palt"), false);
  assert.equal(isFontFeatureEnabled("", "palt"), false);
});

test("formatEditorialHtml ignores out-of-range numeric HTML entities instead of throwing RangeError", () => {
  const html = formatEditorialHtml("安全な&#99999999;および&#x110000;と正当な&#65;&#x42;");
  const stripped = html.replace(/<[^>]+>/g, "");
  assert.ok(stripped.includes("AB"), stripped);
  assert.ok(stripped.includes("&amp;#99999999;"), stripped);
  assert.ok(stripped.includes("&amp;#x110000;"), stripped);
});

test("formatEditorialLeadHtml handles multi-word ALL CAPS phrases without rendering undefined", () => {
  // With darkMode=true the contextual tracking offset is +0.018em (>= 0.014em threshold),
  // exercising the grouped-runs branch even under Node SSR without a canvas.
  const html = formatEditorialLeadHtml("あいうWAVE HIGHの設計", {
    darkMode: true,
    fontSizePx: 20,
    protect: ["あいうWAVE HIGH"],
  });
  assert.ok(!html.includes("undefined"), `unexpected undefined in: ${html}`);
  assert.ok(html.includes('<span class="ed-caps-phrase">WAVE HIGH</span>'), `missing caps_phrase span in: ${html}`);
});

test("tcy: false disables .ed-tcy across HTML, heading, lead, SSR solver, and groupOpticalRuns", () => {
  const sample = "12月4日・AI会議!?100%中50%";

  const proseOn = formatEditorialHtml(sample, { direction: "vertical", tcy: true });
  const proseOff = formatEditorialHtml(sample, { direction: "vertical", tcy: false });
  assert.ok(proseOn.includes('class="ed-tcy"'));
  assert.ok(!proseOff.includes('class="ed-tcy"'));

  const headOn = formatOpticalHeadingHtml(sample, { direction: "vertical", tcy: true });
  const headOff = formatOpticalHeadingHtml(sample, { direction: "vertical", tcy: false });
  assert.ok(headOn.includes('class="ed-tcy"'));
  assert.ok(!headOn.includes('data-ed-tcy="false"'));
  assert.ok(!headOff.includes('class="ed-tcy"'));
  assert.ok(headOff.includes('data-ed-tcy="false"'));

  const leadOff = formatEditorialLeadHtml("12月のかな組版", { direction: "vertical", tcy: false, darkMode: true });
  assert.ok(!leadOff.includes('class="ed-tcy"'));

  const nodesOff = solveOpticalKerning("12月AI", { direction: "vertical", tcy: false, preferCanvas: false });
  assert.ok(nodesOff.every((n) => n.kind !== "tcy"));

  const runsOff = groupOpticalRuns(nodesOff, new Set(), { direction: "vertical", tcy: false });
  assert.ok(runsOff.every((r) => r.type !== "tcy"));
});

test("rehypeEditorial matches editorial.mjs for 4-digit years, vertical TCY, %, !?, and tcy: false", () => {
  const makeTree = () => ({
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "2026年" },
          { type: "element", tagName: "strong", properties: {}, children: [{ type: "text", value: "12" }] },
          { type: "text", value: "月・AI導入率85%の衝撃!?" },
        ],
      },
      {
        type: "element",
        tagName: "h2",
        properties: {},
        children: [{ type: "text", value: "12月のAI設計" }],
      },
    ],
  });

  const treeOn = makeTree();
  rehypeEditorial({ direction: "vertical", tcy: true })(treeOn);
  const pOn = treeOn.children[0];
  const tcyTexts = findElements(pOn, (el) => el.properties?.className?.includes("ed-tcy")).map(collectText);
  const latTexts = findElements(pOn, (el) => el.properties?.className?.includes("ed-latin")).map(collectText);
  assert.deepEqual(tcyTexts, ["12", "AI", "85", "%", "!?"]);
  // 2026 must remain one 4-digit sideways Latin run (never split into "202" + "6")
  assert.deepEqual(latTexts, ["2026"]);

  const treeOff = makeTree();
  rehypeEditorial({ direction: "vertical", tcy: false })(treeOff);
  assert.equal(findElements(treeOff, (el) => el.properties?.className?.includes("ed-tcy")).length, 0);
  const optSpan = findElements(treeOff.children[1], (el) => el.properties?.className?.includes("ed-optical"))[0];
  assert.equal(optSpan?.properties?.["data-ed-tcy"], "false");
});

test("editorial.mjs re-exports the pure-math optical contour API surface", () => {
  for (const name of [
    "isFontFeatureEnabled",
    "measureSameRowGap",
    "measureInkClearance",
    "measureEuclidStop",
    "buildOpticalSide",
    "solveOpticalLine",
    "measureOpticalLineGeometry",
  ]) {
    assert.equal(typeof editorial[name], "function", `editorial.mjs missing ${name}`);
    assert.equal(editorial[name], optical[name], `editorial.mjs.${name} mismatch`);
  }
});

test("solveOpticalLine keeps distinct memoized references for default vs overridden models", () => {
  const flatWhite = new Float64Array(40).fill(0.08);
  const makeSide = () => ({
    white: flatWhite,
    empty: false,
    adv: 1,
    bearing: 0.08,
    fallback: 0.08,
    inkW: 0.84,
    inkH: 0.84,
    silArea: 0.7,
    inkArea: 0.3,
    inkCenter: 0.5,
    centroid: 0.5,
  });
  const refProf = [{ script: "cjk", body: true, lead: makeSide(), trail: makeSide() }];
  const geom = { profiles: [refProf[0], refProf[0]], referenceProfiles: refProf, stepEm: 1 / 40 };

  const a = optical.solveOpticalLine(geom);
  const b = optical.solveOpticalLine(geom, {});
  assert.equal(a.reference, b.reference);

  const c = optical.solveOpticalLine(geom, { model: { depthEm: 0.25 } });
  assert.notEqual(c.reference, a.reference);
});
