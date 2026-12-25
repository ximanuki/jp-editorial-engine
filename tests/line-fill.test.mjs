import test from "node:test";
import assert from "node:assert/strict";
import { computeLineOpenings, planLineFill, unwrapLineFill } from "../web/core/hakogumi-fit.mjs";
import * as editorial from "../web/editorial.mjs";

test("planLineFill: spreads each non-final line's shortfall over its gaps", () => {
  const lines = [
    { endPx: 950, units: 21, endsWithUnit: true }, // 50px short, 20 gaps
    { endPx: 999.9, units: 20, endsWithUnit: true }, // already at the edge
    { endPx: 990, units: 0, endsWithUnit: false }, // Latin only: nothing to widen
    { endPx: 600, units: 12, endsWithUnit: true }, // last line: free
  ];
  const plan = planLineFill(lines, 1000, { safetyPx: 0.3 });
  assert.equal(plan.length, 4);
  assert.ok(Math.abs(plan[0] - (50 - 0.3) / 20) < 1e-9, String(plan[0]));
  assert.equal(plan[1], 0);
  assert.equal(plan[2], 0);
  assert.equal(plan[3], 0);
});

test("a line that ends at a <br> or a block is not set to the edge, nor counted as open", () => {
  const lines = [
    { endPx: 950, units: 21, endsWithUnit: true },
    { endPx: 300, units: 6, endsWithUnit: true, hard: true },
    { endPx: 950, units: 21, endsWithUnit: true },
    { endPx: 600, units: 12, endsWithUnit: true },
  ];
  const plan = planLineFill(lines, 1000, { safetyPx: 0 });
  assert.deepEqual(plan, [2.5, 0, 2.5, 0]);
  assert.deepEqual([...computeLineOpenings(lines, 1000, 10)], [0.25, 0, 0.25, 0]);
});

test("a line that ends at a <br> or a block is not set to the edge, nor counted as open", () => {
  const lines = [
    { endPx: 950, units: 21, endsWithUnit: true },
    { endPx: 300, units: 6, endsWithUnit: true, hard: true },
    { endPx: 950, units: 21, endsWithUnit: true },
    { endPx: 600, units: 12, endsWithUnit: true },
  ];
  const plan = planLineFill(lines, 1000, { safetyPx: 0 });
  assert.deepEqual(plan, [2.5, 0, 2.5, 0]);
  assert.deepEqual([...computeLineOpenings(lines, 1000, 10)], [0.25, 0, 0.25, 0]);
});

test("planLineFill: a line ending in Latin uses all its Japanese gaps; the cap holds", () => {
  const [a] = planLineFill([{ endPx: 900, units: 10, endsWithUnit: false }, { endPx: 0, units: 1, endsWithUnit: true }], 1000, { safetyPx: 0 });
  assert.equal(a, 10);
  const [b] = planLineFill([{ endPx: 500, units: 3, endsWithUnit: true }, { endPx: 0, units: 1, endsWithUnit: true }], 1000, { maxPerGapEm: 1, fontSizePx: 17 });
  assert.equal(b, 17);
});

test("line fill API is exported and inert without a DOM", () => {
  assert.equal(typeof editorial.planLineFill, "function");
  assert.equal(typeof editorial.unwrapLineFill, "function");
  assert.equal(unwrapLineFill(null), 0);
});
