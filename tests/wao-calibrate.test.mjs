// Unit tests for the Japanese x Latin (和欧) calibration math.
import test from "node:test";
import assert from "node:assert/strict";
import { computeWaoHarmonyFromMetrics } from "../web/wao-calibrate.mjs";

const JP = { faceHeightEm: 0.9, bottomEm: -0.08 };

test("a face paired with its own Latin is left exactly as designed", () => {
  const h = computeWaoHarmonyFromMetrics(
    { ...JP, companionCapHeightEm: 0.72, companionXHeightEm: 0.52, companionBaselineEm: 0, sideGapEm: 0.1 },
    { capHeightEm: 0.72, xHeightEm: 0.52, baselineEm: 0, spaceAdvanceEm: 0.25, capSideGapEm: 0.1 }
  );
  assert.equal(h.reference, "companion-latin");
  assert.equal(h.scale, 1);
  assert.equal(h.baselineShiftEm, 0);
});

test("a smaller Latin is scaled up to the companion Latin's optical height", () => {
  const h = computeWaoHarmonyFromMetrics(
    { ...JP, companionCapHeightEm: 0.72, companionXHeightEm: 0.52, companionBaselineEm: 0 },
    { capHeightEm: 0.66, xHeightEm: 0.46, baselineEm: 0, spaceAdvanceEm: 0.25 }
  );
  const expected = (0.45 * 0.72 + 0.55 * 0.52) / (0.45 * 0.66 + 0.55 * 0.46);
  assert.ok(Math.abs(h.scale - expected) < 0.001, `${h.scale} vs ${expected}`);
  assert.ok(h.scale > 1);
});

test("the baseline shift brings the Latin baseline onto the companion's", () => {
  const h = computeWaoHarmonyFromMetrics(
    { ...JP, companionCapHeightEm: 0.72, companionXHeightEm: 0.52, companionBaselineEm: 0.02 },
    { capHeightEm: 0.72, xHeightEm: 0.52, baselineEm: 0, spaceAdvanceEm: 0.25 }
  );
  assert.ok(Math.abs(h.baselineShiftEm - 0.02) < 0.001);
});

test("caps tracking only fills the difference of the measured side gaps", () => {
  const base = { ...JP, companionCapHeightEm: 0.72, companionXHeightEm: 0.52, companionBaselineEm: 0 };
  const lat = { capHeightEm: 0.72, xHeightEm: 0.52, baselineEm: 0, spaceAdvanceEm: 0.25 };
  const same = computeWaoHarmonyFromMetrics({ ...base, sideGapEm: 0.1 }, { ...lat, capSideGapEm: 0.11 });
  assert.equal(same.capsTrackingEm, 0);
  const tight = computeWaoHarmonyFromMetrics({ ...base, sideGapEm: 0.1 }, { ...lat, capSideGapEm: 0.08 });
  assert.ok(tight.capsTrackingEm > 0 && tight.capsTrackingEm < 0.055);
  const veryTight = computeWaoHarmonyFromMetrics({ ...base, sideGapEm: 0.2 }, { ...lat, capSideGapEm: 0.02 });
  assert.equal(veryTight.capsTrackingEm, 0.055);
});

test("without a companion Latin the face-ratio formula still answers", () => {
  const h = computeWaoHarmonyFromMetrics(JP, { capHeightEm: 0.7, xHeightEm: 0.5, spaceAdvanceEm: 0.25 }, "serif");
  assert.equal(h.reference, "face-ratio");
  assert.ok(h.scale > 0.8 && h.scale < 1.3);
  assert.equal(h.capsTrackingEm, 0.055);
});

test("word-space calibration trims a wide space and never inflates a compact one", () => {
  const jp = { ...JP, companionCapHeightEm: 0.72, companionXHeightEm: 0.52, companionBaselineEm: 0 };
  const lat = { capHeightEm: 0.72, xHeightEm: 0.52, baselineEm: 0 };
  // A crisp serif space (narrower than the 0.245em target) is left exactly as the designer set it
  const compact = computeWaoHarmonyFromMetrics(jp, { ...lat, spaceAdvanceEm: 0.218 });
  assert.equal(compact.scale, 1);
  assert.equal(compact.wordSpaceAdjustEm, 0);
  // A space a little wider than the target is trimmed back onto it
  const wide = computeWaoHarmonyFromMetrics(jp, { ...lat, spaceAdvanceEm: 0.28 });
  assert.ok(Math.abs(wide.wordSpaceAdjustEm - (0.245 - 0.28)) < 1e-9, `${wide.wordSpaceAdjustEm}`);
  // ...by at most 0.08em
  const veryWide = computeWaoHarmonyFromMetrics(jp, { ...lat, spaceAdvanceEm: 0.4 });
  assert.equal(veryWide.wordSpaceAdjustEm, -0.08);
  // Whatever the space and the scale, the adjustment is never positive
  for (const spaceAdvanceEm of [0.12, 0.18, 0.2, 0.24, 0.25, 0.3, 0.36]) {
    for (const capHeightEm of [0.62, 0.72, 0.8]) {
      const h = computeWaoHarmonyFromMetrics(jp, { ...lat, capHeightEm, spaceAdvanceEm });
      assert.ok(h.wordSpaceAdjustEm <= 0, `${spaceAdvanceEm} / ${capHeightEm} -> ${h.wordSpaceAdjustEm}`);
    }
  }
});

test("a fixed scale (one Latin size per pair) keeps the size and still aligns the baseline at this weight", () => {
  // LINE Seed JP ExtraBold vs Allo 900 (em metrics measured in Chromium at 30px): solving per weight gives ~112%.
  const jp = { faceHeightEm: 0.9146, bottomEm: -0.0792, companionCapHeightEm: 0.8167, companionXHeightEm: 0.5917, companionBaselineEm: -0.0417 };
  const lat = { capHeightEm: 0.7389, xHeightEm: 0.5222, baselineEm: 0, spaceAdvanceEm: 0.1667 };
  const perWeight = computeWaoHarmonyFromMetrics(jp, lat);
  assert.ok(perWeight.scale > 1.1, String(perWeight.scale));
  const family = computeWaoHarmonyFromMetrics(jp, lat, "sans", { scale: 1.0412 });
  assert.equal(family.scale, 1.0412);
  assert.equal(family.sizeAdjustPct, "104.1%");
  // the baseline still follows this weight's companion Latin, which sits lower in the heavy cut
  assert.ok(Math.abs(family.baselineShiftEm - (-0.0417)) < 0.001, String(family.baselineShiftEm));
  assert.equal(family.capsScale, Number((1.0412 * 0.96).toFixed(4)));
});
