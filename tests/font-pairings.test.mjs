// Named font pairings: stored values, lookup, weight snapping, consistency with the Wao solver, and emitted CSS.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FONT_PAIRINGS,
  FONT_PAIRING_NAMES,
  getFontPairing,
  listFontPairings,
  formatFontPairingCss,
} from "../web/core/font-pairings.mjs";
import * as editorial from "../web/editorial.mjs";
import { computeWaoHarmonyFromMetrics } from "../web/wao-calibrate.mjs";
import { MEDIUM_PRESET_NAMES } from "../web/core/presets.mjs";

const PAIR = FONT_PAIRINGS["line-seed-allo"];

// CSS Fonts 4 §5.2 font-weight matching for a set of static weights
function matchWeight(desired, available) {
  const sorted = [...available].sort((a, b) => a - b);
  if (sorted.includes(desired)) return desired;
  const below = sorted.filter((w) => w < desired).reverse();
  const above = sorted.filter((w) => w > desired);
  if (desired >= 400 && desired <= 500) {
    const upTo500 = above.filter((w) => w <= 500);
    return upTo500[0] ?? below[0] ?? above.find((w) => w > 500);
  }
  return desired < 400 ? (below[0] ?? above[0]) : (above[0] ?? below[0]);
}

test("line-seed-allo stores the values fixed on the specimen", () => {
  assert.equal(PAIR.sizeAdjustPct, 98);
  assert.equal(PAIR.baselineShiftEm, 0);
  assert.equal(PAIR.opticalSizing, "none");
  assert.deepEqual({ ...PAIR.variationSettings }, { ROND: 50 });
  assert.deepEqual(
    Object.fromEntries(Object.entries(PAIR.weights).map(([k, w]) => [k, w.css])),
    { thin: 150, regular: 400, bold: 700, extrabold: 900 }
  );
  assert.equal(PAIR.fontStack[0], `"${PAIR.latin.faceFamily}"`);
  assert.equal(PAIR.fontStack[1], `"${PAIR.jp.family}"`);
  assert.equal(PAIR.jp.license, "OFL-1.1");
  assert.equal(PAIR.latin.license, "OFL-1.1");
  assert.ok(Object.isFrozen(PAIR) && Object.isFrozen(PAIR.weights.thin));
});

test("the chosen size-adjust sits between the x-height and cap-height matches", () => {
  const { jpCompanion, latin, xHeightMatchPct, capHeightMatchPct } = PAIR.measured;
  assert.ok(Math.abs((100 * jpCompanion.xHeightEm) / latin.xHeightEm - xHeightMatchPct) < 0.1);
  assert.ok(Math.abs((100 * jpCompanion.capHeightEm) / latin.capHeightEm - capHeightMatchPct) < 0.1);
  assert.ok(PAIR.sizeAdjustPct > xHeightMatchPct && PAIR.sizeAdjustPct < capHeightMatchPct);
});

test("the eye-tuned size agrees with the companion-Latin Wao solver within 1%", () => {
  const { jpCompanion, latin } = PAIR.measured;
  const h = computeWaoHarmonyFromMetrics(
    { faceHeightEm: 0.9, companionCapHeightEm: jpCompanion.capHeightEm, companionXHeightEm: jpCompanion.xHeightEm },
    { capHeightEm: latin.capHeightEm, xHeightEm: latin.xHeightEm, spaceAdvanceEm: 0.25 }
  );
  assert.equal(h.reference, "companion-latin");
  assert.ok(Math.abs(h.scale * 100 - PAIR.sizeAdjustPct) < 1, `solver ${h.scale} vs ${PAIR.sizeAdjustPct}%`);
});

test("every css weight resolves to the intended Japanese static weight by CSS font matching", () => {
  for (const [key, w] of Object.entries(PAIR.weights)) {
    assert.equal(matchWeight(w.css, PAIR.jp.weights), w.jp, key);
    assert.ok(w.css >= PAIR.latin.weightRange[0] && w.css <= PAIR.latin.weightRange[1], key);
  }
});

test("recommended media are existing medium presets", () => {
  for (const id of PAIR.recommendedMedia) assert.ok(MEDIUM_PRESET_NAMES.includes(id), id);
});

test("lookup is case-insensitive, unknown names return null, and the barrel re-exports the API", () => {
  assert.equal(getFontPairing(" LINE-Seed-Allo "), PAIR);
  assert.equal(getFontPairing("nope"), null);
  assert.equal(getFontPairing(""), null);
  assert.equal(getFontPairing(undefined), null);
  assert.deepEqual(listFontPairings().map((p) => p.id), [...FONT_PAIRING_NAMES]);
  assert.equal(editorial.getFontPairing, getFontPairing);
  assert.equal(editorial.formatFontPairingCss, formatFontPairingCss);
});

test("formatFontPairingCss emits the face, the scoped stack, axes, weights and optical sizing", () => {
  const css = formatFontPairingCss("line-seed-allo");
  assert.match(css, /@import url\("https:\/\/fonts\.googleapis\.com\/css2\?family=LINE\+Seed\+JP/);
  assert.match(css, /font-family: "EdAllo";/);
  assert.match(css, /src: url\("AlloVariable\.woff2"\) format\("woff2"\);/);
  assert.match(css, /size-adjust: 98%;/);
  assert.match(css, /unicode-range: U\+0020-007E, U\+00A0-00FF, U\+0100-017F;/);
  assert.match(css, /\[data-ed-font-pairing="line-seed-allo"\] \{\n  font-family: "EdAllo", "LINE Seed JP", sans-serif;/);
  assert.match(css, /font-variation-settings: "ROND" 50;/);
  assert.match(css, /--ed-latin-scale: 1;/);
  assert.match(css, /--ed-latin-shift: 0em;/);
  assert.match(css, /--ed-font-weight-thin: 150;/);
  assert.match(css, /--ed-font-weight-extrabold: 900;/);
  assert.match(css, /\[data-ed-font-pairing="line-seed-allo"\] \* \{\n  font-optical-sizing: none;/);
  // Dashes, quotes and the ellipsis must stay in the Japanese face
  assert.ok(!/U\+2014|U\+2026|U\+201C/.test(css));
});

test("formatFontPairingCss honours selector, latinSrc and importJp, and escapes the src", () => {
  const css = formatFontPairingCss("line-seed-allo", {
    selector: ":root",
    latinSrc: '/fonts/Allo"Variable.woff2',
    importJp: false,
  });
  assert.ok(!css.includes("@import"));
  assert.match(css, /^:root \{$/m);
  assert.match(css, /^:root \* \{$/m);
  assert.match(css, /src: url\("\/fonts\/Allo\\"Variable\.woff2"\)/);
  assert.equal(formatFontPairingCss("unknown"), "");
  assert.match(formatFontPairingCss("line-seed-allo", "body"), /^body \{$/m);
});
