// Unit tests for the pairwise optical gap model (pure math — runs in Node without a DOM).
import test from "node:test";
import assert from "node:assert/strict";
import {
  OPTICAL_MODEL,
  buildSideEnvelope,
  measurePairGap,
  solveOpticalGaps,
  measureReferenceRhythm,
  measureEdgePause,
  measureSameRowGap,
  measureInkClearance,
  measureEuclidStop,
  solveOpticalLine,
} from "../web/optical-kerning.mjs";

const N = 100;
const STEP = 1 / 120;
const flat = (v, n = N) => new Float64Array(n).fill(v);
const env = (white, opts = {}) => buildSideEnvelope(white, { stepEm: STEP, ...opts });
const side = (trailWhite, leadWhite, extra = {}) => ({
  trail: env(trailWhite),
  lead: env(leadWhite),
  script: "cjk",
  ...extra,
});
// A "font" whose full-face ideographs keep 0.05em of white on each side: its own rhythm is a 0.10em gap
const WALL = side(flat(0.05), flat(0.05), { fullBody: true });
const REF = measureReferenceRhythm([WALL]);
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~ ${b}`);

test("buildSideEnvelope caps a concavity at depthEm from the outermost ink", () => {
  const white = flat(0.05);
  for (let i = 40; i < 60; i++) white[i] = 0.6;
  const e = env(white, { depthEm: 0.15 });
  assert.ok(Math.max(...e) <= 0.05 + 0.15 + 1e-9);
  close(e[0], 0.05);
});

test("buildSideEnvelope closes scanlines without ink at 45 degrees", () => {
  const white = new Float64Array(N).fill(Infinity);
  white[50] = 0.1;
  const e = env(white, { depthEm: 1 });
  close(e[50], 0.1);
  close(e[51], 0.1 + STEP);
  close(e[45], 0.1 + 5 * STEP);
});

test("buildSideEnvelope falls back to the given sidebearing when the band holds no ink", () => {
  const e = env(new Float64Array(N).fill(Infinity), { fallbackMin: 0.2, depthEm: 0.15 });
  close(e[0], 0.35);
});

test("buildSideEnvelope keeps part of the body of a small mark", () => {
  const white = flat(0.4);
  const plain = env(white);
  const withBody = env(white, { bodyWhite: 0.1, bodyWeight: 0.5 });
  close(plain[10], 0.4);
  close(withBody[10], 0.25);
});

test("measurePairGap blends mean area and closest approach", () => {
  const g = measurePairGap(flat(0.05), flat(0.07), 0.6);
  close(g.mean, 0.12);
  close(g.min, 0.12);
  close(g.proj, 0.12);
  close(g.gap, 0.12);
});

test("measurePairGap reads the area on the core rows but collisions on every row", () => {
  const trail = flat(0.3);
  const lead = flat(0.3);
  // An arm outside the core rows (a corner bracket's bar) reaches towards the neighbour
  for (let i = 0; i < 10; i++) lead[i] = 0.02;
  const core = { start: 20, end: 100 };
  const g = measurePairGap(trail, lead, 0.6, core);
  close(g.mean, 0.6);
  close(g.gap, 0.6);
  close(g.min, 0.32);
  close(g.proj, 0.32);
});

test("measureReferenceRhythm returns the font's own gap", () => {
  close(REF.targetGap, 0.1);
  close(REF.minInk, 0.1);
  close(REF.minProj, 0.1);
});

test("a pair that already sits on the font's rhythm is left alone", () => {
  const { delta } = solveOpticalGaps([WALL, WALL], REF);
  close(delta[0], 0);
});

test("sparse glyphs are tightened to the rhythm and never past the kanji ink gap", () => {
  const kana = side(flat(0.25), flat(0.25));
  const { delta, gaps } = solveOpticalGaps([kana, kana], REF);
  assert.ok(delta[0] < -0.3, `expected a strong tighten, got ${delta[0]}`);
  const inkAfter = gaps[0].min + delta[0];
  assert.ok(inkAfter >= OPTICAL_MODEL.minApproachRatio * REF.minInk - 1e-9, `ink gap ${inkAfter}`);
});

test("tightening stops when two contours interlock", () => {
  // Diagonal strokes: the scanline white is large but the two ink boxes nearly overlap
  const trail = new Float64Array(N);
  const lead = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    trail[i] = 0.15 + (i / N) * 0.4;
    lead[i] = 0.15 + ((N - 1 - i) / N) * 0.4;
  }
  const a = { trail: buildSideEnvelope(trail, { stepEm: STEP, depthEm: 1 }), lead: env(flat(0.05)), script: "cjk" };
  const b = { trail: env(flat(0.05)), lead: buildSideEnvelope(lead, { stepEm: STEP, depthEm: 1 }), script: "cjk" };
  const { delta, gaps } = solveOpticalGaps([a, b], REF);
  assert.ok(delta[0] < 0, "the pair is loose and must be tightened");
  const projAfter = gaps[0].proj + delta[0];
  assert.ok(projAfter >= OPTICAL_MODEL.minProjectionRatio * REF.minProj - 1e-9, `projection gap ${projAfter}`);
  // The scanline white alone would have allowed much more: the projection floor is what stopped it
  assert.ok(gaps[0].min + delta[0] > OPTICAL_MODEL.minApproachRatio * REF.minInk + 0.05);
});

test("tsume never opens a pair that is merely tighter than the rhythm", () => {
  const snug = side(flat(0.04), flat(0.04));
  const { delta } = solveOpticalGaps([snug, snug], REF);
  close(delta[0], 0);
});

test("a real collision is opened, but only up to the collision threshold", () => {
  const stem = side(flat(0.005), flat(0.005));
  const { delta, gaps } = solveOpticalGaps([stem, stem], REF);
  assert.ok(delta[0] > 0);
  close(gaps[0].min + delta[0], OPTICAL_MODEL.collisionApproachRatio * REF.minInk);
});

test("an arm outside the ideographic face limits how far its neighbour may come", () => {
  const core = { start: 20, end: N };
  const ref = { ...REF, core };
  const plainLead = flat(0.5);
  const armLead = flat(0.5);
  for (let i = 0; i < 8; i++) armLead[i] = 0.15;
  const kanji = side(flat(0.05), flat(0.05));
  const open = { trail: env(flat(0.05)), lead: buildSideEnvelope(plainLead, { stepEm: STEP }), script: "cjk" };
  const armed = { trail: env(flat(0.05)), lead: buildSideEnvelope(armLead, { stepEm: STEP }), script: "cjk" };
  const dOpen = solveOpticalGaps([kanji, open], ref).delta[0];
  const res = solveOpticalGaps([kanji, armed], ref);
  assert.ok(res.delta[0] > dOpen, "the arm must hold the neighbour further away");
  assert.ok(res.gaps[0].min + res.delta[0] >= OPTICAL_MODEL.minApproachRatio * REF.minInk - 1e-9);
});

test("full-body pairs are damped: the em grid already spaces them", () => {
  const loose = (fullBody) => side(flat(0.09), flat(0.09), { fullBody });
  const free = solveOpticalGaps([loose(false), loose(false)], REF).delta[0];
  const damped = solveOpticalGaps([loose(true), loose(true)], REF).delta[0];
  assert.ok(free < 0);
  close(damped, free * OPTICAL_MODEL.fullBodyStrength);
});

test("Latin | Latin, spaces and locked units are never touched", () => {
  const lat = side(flat(0.3), flat(0.3), { script: "latin" });
  const digit = side(flat(0.3), flat(0.3), { script: "digit" });
  const space = { lock: true, script: "space", trail: null, lead: null };
  const kana = side(flat(0.3), flat(0.3));
  const { delta } = solveOpticalGaps([lat, lat, digit, space, kana, { ...kana, lock: true }], REF);
  assert.deepEqual(Array.from(delta), [0, 0, 0, 0, 0]);
});

test("a script switch keeps extra air, less for digits", () => {
  const kana = side(flat(0.3), flat(0.3));
  const lat = side(flat(0.3), flat(0.3), { script: "latin" });
  const digit = side(flat(0.3), flat(0.3), { script: "digit" });
  const dJp = solveOpticalGaps([kana, kana], REF).delta[0];
  const dLat = solveOpticalGaps([kana, lat], REF).delta[0];
  const dDigit = solveOpticalGaps([kana, digit], REF).delta[0];
  close(dLat - dJp, OPTICAL_MODEL.scriptSwitchEm);
  close(dDigit - dJp, OPTICAL_MODEL.scriptSwitchEm * OPTICAL_MODEL.digitSwitchRatio);
});

test("strength scales the correction and contextEm is added on top", () => {
  const kana = side(flat(0.12), flat(0.12));
  const full = solveOpticalGaps([kana, kana], REF).delta[0];
  const half = solveOpticalGaps([kana, kana], REF, { strength: 0.5 }).delta[0];
  const ctx = solveOpticalGaps([kana, kana], REF, { contextEm: 0.02 }).delta[0];
  close(half, full * 0.5);
  close(ctx, full + 0.02);
  close(solveOpticalGaps([kana, kana], REF, { strength: 0 }).delta[0], 0);
});

test("corrections stay inside the model's clamps", () => {
  const far = side(flat(2), flat(2));
  const { delta } = solveOpticalGaps([far, far], REF, { model: { depthEm: 5 } });
  assert.ok(delta[0] >= -OPTICAL_MODEL.maxTightenEm - 1e-9);
});

test("the solver is symmetric under mirroring the line", () => {
  const a = side(flat(0.2), flat(0.06));
  const b = side(flat(0.03), flat(0.3));
  const fwd = solveOpticalGaps([a, b], REF).delta[0];
  const mirrored = solveOpticalGaps(
    [{ trail: b.lead, lead: b.trail, script: "cjk" }, { trail: a.lead, lead: a.trail, script: "cjk" }],
    REF
  ).delta[0];
  close(fwd, mirrored);
});

// ---------------------------------------------------------------------------
// Edge-set glyphs: the pause on the open side.
// The shapes below are metrics only (a full-width advance with the ink set against one edge) — the model
// never learns which character they came from.
// ---------------------------------------------------------------------------
const FLOOR = OPTICAL_MODEL.minProjectionRatio * REF.minProj;
const WALL_INK = { ...WALL, trailInk: 0.05, leadInk: 0.05 };
const TEARDROP = { hug: 0.075, open: 0.617, inkH: 0.3, inkArea: 0.042 }; // a small corner mark
const RING = { hug: 0.058, open: 0.6, inkH: 0.342, inkArea: 0.091 }; // a larger corner mark in the same body
const STROKE = { hug: 0.03, open: 0.62, inkH: 0.94, inkArea: 0.134 }; // a tall narrow stroke
const edgeGlyph = ({ hug, open, inkH, inkArea }, openSide) => {
  const m = openSide === "trail" ? { lsb: hug, rsb: open } : { lsb: open, rsb: hug };
  const pause = measureEdgePause({ ...m, inkW: 1 - hug - open, inkH, inkArea });
  return side(flat(m.rsb), flat(m.lsb), { trailInk: m.rsb, leadInk: m.lsb, trailPause: pause.trail, leadPause: pause.lead });
};
const noPause = (s) => ({ ...s, trailPause: 0, leadPause: 0 });
const boxAfter = (r, i) => r.gaps[i].box + r.delta[i];

test("measureEdgePause reads the open side from the sidebearings alone", () => {
  // Ink in the middle of its advance, and ink only mildly off-centre (a narrow kana), keep no pause
  assert.deepEqual(measureEdgePause({ lsb: 0.4, rsb: 0.4, inkW: 0.2, inkH: 0.2 }), { lead: 0, trail: 0 });
  assert.deepEqual(measureEdgePause({ lsb: 0.19, rsb: 0.35, inkW: 0.46, inkH: 0.66 }), { lead: 0, trail: 0 });
  // Ink set against the left edge keeps its pause on the right, and the mirrored glyph on the left
  const right = measureEdgePause({ lsb: 0.075, rsb: 0.617, inkW: 0.308, inkH: 0.3, inkArea: 0.042 });
  const left = measureEdgePause({ lsb: 0.617, rsb: 0.075, inkW: 0.308, inkH: 0.3, inkArea: 0.042 });
  assert.ok(right.trail > 0);
  assert.equal(right.lead, 0);
  assert.equal(left.trail, 0);
  close(left.lead, right.trail);
  // The pause fades in with the asymmetry instead of switching on
  const half = measureEdgePause({ lsb: 0.2, rsb: 0.55, inkW: 0.25, inkH: 0.3, inkArea: 0.042 });
  const full = measureEdgePause({ lsb: 0.2, rsb: 0.75, inkW: 0.25, inkH: 0.3, inkArea: 0.042 });
  assert.ok(half.trail > 0 && half.trail < full.trail);
});

test("the outer side of a tall narrow edge-set stroke keeps its air and stays wider than the inner side", () => {
  for (const openSide of ["lead", "trail"]) {
    const stroke = edgeGlyph(STROKE, openSide);
    const r = solveOpticalGaps([WALL_INK, stroke, WALL_INK], REF);
    const outer = openSide === "lead" ? 0 : 1;
    const inner = 1 - outer;
    const pause = Math.max(stroke.leadPause, stroke.trailPause);
    assert.ok(r.delta[outer] < -0.2, "the dead half of the body is removed");
    assert.ok(boxAfter(r, outer) >= FLOOR + pause - 1e-9, `outer air ${boxAfter(r, outer)}`);
    assert.ok(boxAfter(r, outer) >= 0.24, `outer air floor ${boxAfter(r, outer)}`);
    assert.ok(boxAfter(r, outer) > boxAfter(r, inner) + 0.1, "the outside of the stroke is wider than its inside");
    assert.ok(r.delta[inner] <= 0, "the inside is never opened");
  }
});

test("a small corner mark keeps a clause pause, and a larger mark never a shorter one", () => {
  const small = edgeGlyph(TEARDROP, "trail");
  const large = edgeGlyph(RING, "trail");
  const rs = solveOpticalGaps([WALL_INK, small, WALL_INK], REF);
  const rl = solveOpticalGaps([WALL_INK, large, WALL_INK], REF);
  assert.ok(rs.delta[1] < -0.2 && rl.delta[1] < -0.2, "the dead half of the body is removed");
  assert.ok(boxAfter(rs, 1) >= FLOOR + small.trailPause - 1e-9);
  assert.ok(boxAfter(rs, 1) >= 2.5 * REF.minProj, "the pause is clearly wider than a gap between ideographs");
  assert.ok(boxAfter(rl, 1) >= boxAfter(rs, 1), `large ${boxAfter(rl, 1)} < small ${boxAfter(rs, 1)}`);
  // The mark stays attached to the glyph before it
  assert.ok(boxAfter(rs, 0) < boxAfter(rs, 1) / 2);
  assert.ok(boxAfter(rl, 0) < boxAfter(rl, 1) / 2);
});

test("in one body, the pause after a mark never shrinks as the mark grows", () => {
  let prevPause = 0;
  let prevGap = 0;
  for (let k = 1; k <= 12; k++) {
    const d = 0.03 * k; // the mark's diameter: its ink grows from the hugged edge into the open side
    const mark = edgeGlyph({ hug: 0.06, open: 1 - 0.06 - d, inkH: d, inkArea: 0.6 * d * d }, "trail");
    const r = solveOpticalGaps([WALL_INK, mark, WALL_INK], REF);
    assert.ok(mark.trailPause >= prevPause - 1e-12, `pause shrank at diameter ${d}`);
    assert.ok(boxAfter(r, 1) >= prevGap - 1e-9, `gap shrank at diameter ${d}`);
    prevPause = mark.trailPause;
    prevGap = boxAfter(r, 1);
  }
});

test("the pause is a floor for tsume: it never opens a pair", () => {
  // The font already set this open side tighter than the pause it would keep
  const snug = side(flat(0.1), flat(0.05), { trailInk: 0.1, leadInk: 0.05, trailPause: 0.3, leadPause: 0 });
  const { delta } = solveOpticalGaps([snug, WALL_INK], REF);
  close(delta[0], 0);
});

test("glyphs hugging the same edge set solid; open sides facing each other keep one pause", () => {
  const model = { maxTightenEm: 2 };
  const mark = edgeGlyph(RING, "trail");
  const closing = edgeGlyph(STROKE, "trail");
  const opening = edgeGlyph(STROKE, "lead");
  const solve = (sides) => solveOpticalGaps(sides, REF, { model });
  // A mark before a closing stroke, and a stroke inside a stroke: one cluster, solved like any other pair
  close(solve([mark, closing]).delta[0], solve([noPause(mark), noPause(closing)]).delta[0]);
  close(solve([opening, opening]).delta[0], solve([noPause(opening), noPause(opening)]).delta[0]);
  // A closing shape before an opening one: the larger pause once, not the sum of both
  const r = solve([mark, opening]);
  close(boxAfter(r, 0), FLOOR + Math.max(mark.trailPause, opening.leadPause));
});

test("the pause is symmetric under mirroring the line", () => {
  const fwd = solveOpticalGaps([WALL_INK, edgeGlyph(TEARDROP, "trail"), WALL_INK], REF).delta;
  const back = solveOpticalGaps([WALL_INK, edgeGlyph(TEARDROP, "lead"), WALL_INK], REF).delta;
  close(fwd[0], back[1]);
  close(fwd[1], back[0]);
});

// ---------------------------------------------------------------------------
// Interlock: ink boxes that nearly overlap while the contours pass on different rows
// ---------------------------------------------------------------------------
const interlockPair = (barWhite) => {
  // A mark at the top of one glyph beside a bar lower down on the next
  const trail = flat(0.5);
  const lead = flat(0.5);
  for (let i = 0; i <= 10; i++) trail[i] = 0.005;
  for (let i = 40; i <= 50; i++) lead[i] = barWhite;
  return [
    { trail: buildSideEnvelope(trail, { stepEm: STEP, depthEm: 1 }), lead: env(flat(0.05)), script: "cjk" },
    { trail: env(flat(0.05)), lead: buildSideEnvelope(lead, { stepEm: STEP, depthEm: 1 }), script: "cjk" },
  ];
};

test("ink boxes that nearly overlap on different rows are brought back to the font's own box gap", () => {
  const { delta, gaps } = solveOpticalGaps(interlockPair(0.035), REF);
  close(gaps[0].proj, 0.04);
  assert.ok(gaps[0].min >= OPTICAL_MODEL.minApproachRatio * REF.minInk, "the closest approach reads the pair as clear");
  close(gaps[0].proj + delta[0], REF.minProj);
});

test("the interlock repair fades out: a pair the font merely set snug is left alone", () => {
  const release = OPTICAL_MODEL.interlockReleaseRatio * REF.minProj;
  const snug = solveOpticalGaps(interlockPair(release - 0.005), REF); // the mark itself sits 0.005em inside
  close(snug.gaps[0].proj, release);
  close(snug.delta[0], 0);
  const between = solveOpticalGaps(interlockPair(0.045), REF);
  assert.ok(between.delta[0] > 0 && between.delta[0] < REF.minProj - between.gaps[0].proj);
});

// ---------------------------------------------------------------------------
// 2D contour terms: solved from measured profiles (`solveOpticalLine`), still pure math
// ---------------------------------------------------------------------------

// A synthetic glyph on a 1em face of 120 scanlines. `leadAt(t)` / `trailAt(t)` give the white on each side at
// height `t` (0 = top of the face, 1 = bottom), or `null` where the row holds no ink. `inkShare` is how much
// of the silhouette is really inked (the stroke weight of the face).
const ROWS = 120;
function glyph(leadAt, trailAt, { script = "cjk", body = true, adv = 1, inkShare = 0.35 } = {}) {
  const lead = new Float64Array(ROWS).fill(Infinity);
  const trail = new Float64Array(ROWS).fill(Infinity);
  let rows = 0;
  let sil = 0;
  let moment = 0;
  let minLead = Infinity;
  let minTrail = Infinity;
  for (let i = 0; i < ROWS; i++) {
    const t = (i + 0.5) / ROWS;
    const l = leadAt(t);
    const r = trailAt(t);
    if (l === null || r === null) continue;
    lead[i] = l;
    trail[i] = r;
    const w = adv - l - r;
    rows++;
    sil += w * STEP;
    moment += (l + w * 0.5) * w * STEP;
    if (l < minLead) minLead = l;
    if (r < minTrail) minTrail = r;
  }
  const inkW = adv - minLead - minTrail;
  const centre = moment / sil;
  const half = (white, bearing, centroid) => ({
    white,
    empty: false,
    adv,
    bearing,
    fallback: bearing,
    inkW,
    inkH: rows * STEP,
    silArea: sil,
    inkArea: sil * inkShare,
    inkCenter: minLead + inkW * 0.5,
    centroid,
  });
  return { script, body, lead: half(lead, minLead, centre), trail: half(trail, minTrail, adv - centre) };
}
const BLOCK = glyph(() => 0.05, () => 0.05);
// A diamond: its tips sit `bearing` from the advance edges at mid-height, its ink spans `2 * halfHeight` of the face
function diamond(bearing, halfHeight = 0.5) {
  const at = (t) => (Math.abs(t - 0.5) < halfHeight ? bearing + ((0.5 - bearing) * Math.abs(t - 0.5)) / halfHeight : null);
  return glyph(at, at);
}
const line = (profiles, referenceProfiles = [BLOCK]) => ({ profiles, referenceProfiles, stepEm: STEP, contextEm: 0, core: null });
// Each test switches off the rules it does not look at
const NO_PITCH = { pitchFloorBase: 0, pitchMinWGain: 0, pitchMaxWGain: 0 };
const NO_AIR = { sparsityTargetEm: 0, sparsityApproachEm: 0, tJunctionEm: 0, heavyStrokeGain: 0 };
// The 2D distance of two facing inks after `d` of kerning
function clearanceAfter(rawTrail, rawLead, d) {
  const shifted = Float64Array.from(rawLead, (v) => v + d);
  return measureInkClearance(rawTrail, shifted, STEP);
}

test("the reference rhythm also reads the 2D ink clearance, the face and its ink density", () => {
  const { reference } = solveOpticalLine(line([BLOCK, BLOCK]));
  close(reference.targetGap, 0.1);
  close(reference.minInk, 0.1);
  close(reference.minEuclid, 0.1);
  close(reference.faceW, 0.9);
  close(reference.faceH, 1);
  close(reference.silArea, 0.9);
  close(reference.fontInkDensity, 0.35);
  // ...and plain `{ trail, lead }` sides still answer the three numbers they always did
  const legacy = measureReferenceRhythm([WALL]);
  close(legacy.targetGap, 0.1);
  assert.equal(legacy.minEuclid, undefined);
  assert.equal(legacy.fontInkDensity, undefined);
});

test("measureEuclidStop is the kerning at which the 2D ink distance equals the radius", () => {
  const a = glyph(() => 0.05, (t) => 0.05 + 0.6 * t);
  const b = glyph((t) => 0.05 + 0.6 * (1 - t), () => 0.05);
  const natural = measureInkClearance(a.trail.white, b.lead.white, STEP);
  // Two parallel diagonals 0.70em apart on every row are closer than that in 2D
  assert.ok(natural < 0.7 - 0.05, `natural 2D clearance ${natural}`);
  for (const radius of [0.08, 0.11, 0.2]) {
    const stop = measureEuclidStop(a.trail.white, b.lead.white, radius, STEP);
    close(clearanceAfter(a.trail.white, b.lead.white, stop), radius, 1e-9);
  }
  // Inks that share no row have no same-row gap, yet a finite 2D clearance
  const top = glyph((t) => (t < 0.4 ? 0.05 : null), (t) => (t < 0.4 ? 0.05 : null));
  const bottom = glyph((t) => (t > 0.6 ? 0.05 : null), (t) => (t > 0.6 ? 0.05 : null));
  assert.equal(measureSameRowGap(top.trail.white, bottom.lead.white), Infinity);
  assert.ok(Number.isFinite(measureInkClearance(top.trail.white, bottom.lead.white, STEP)));
});

test("vertical bypass: ink that passes over its neighbour may cross the box floor, ink that faces it may not", () => {
  // A: a full-height stem. B: ink only in the lower half of its face, set 0.30em in from its advance edge.
  // C: the same sidebearing, but the ink only in the UPPER half. A2 is a stem that stops above B's ink.
  const lower = glyph((t) => (t > 0.55 ? 0.3 : null), (t) => (t > 0.55 ? 0.05 : null));
  const upperStem = glyph((t) => (t < 0.45 ? 0.05 : null), (t) => (t < 0.45 ? 0.05 : null));
  const model = { ...NO_PITCH, ...NO_AIR };
  const facing = solveOpticalLine(line([BLOCK, lower]), { model });
  const passing = solveOpticalLine(line([upperStem, lower]), { model });
  const floor = (OPTICAL_MODEL.minProjectionRatio + OPTICAL_MODEL.projectionBoost) * facing.reference.minProj;
  // Facing inks stop at the box floor...
  const boxFacing = facing.gaps[0].box + facing.delta[0];
  assert.ok(boxFacing >= floor - 1e-6, `facing box ${boxFacing} under the floor ${floor}`);
  assert.ok(facing.gaps[0].bypass < OPTICAL_MODEL.overhangDeadzoneEm);
  // ...passing inks are read as a bypass and tuck further in: their boxes end up closer than that floor
  assert.ok(passing.gaps[0].bypass > OPTICAL_MODEL.overhangDeadzoneEm);
  const boxPassing = passing.gaps[0].box + passing.delta[0];
  assert.ok(boxPassing < floor - 0.02, `passing box ${boxPassing} did not cross the floor ${floor}`);
  assert.ok(passing.delta[0] < facing.delta[0] - 0.02);
  // ...but never into each other: the 2D ink distance keeps the font's own clearance
  const clear = clearanceAfter(passing.sides[0].rawTrail, passing.sides[1].rawLead, passing.delta[0]);
  assert.ok(clear >= OPTICAL_MODEL.euclidRatio * passing.reference.minEuclid - 1e-6, `2D clearance ${clear}`);
  // The relief is proportional to the bypass: without the gain the box floor holds again
  const noGain = solveOpticalLine(line([upperStem, lower]), { model: { ...model, overhangGain: 0 } });
  assert.ok(noGain.gaps[0].box + noGain.delta[0] >= floor - 1e-6);
});

test("2D Euclidean stop: parallel diagonals keep the font's ink clearance, not just a scanline gap", () => {
  const a = glyph(() => 0.05, (t) => 0.05 + 0.6 * t);
  const b = glyph((t) => 0.05 + 0.6 * (1 - t), () => 0.05);
  // (the box floor is taken out of the way: this test compares the scanline rule with the 2D rule)
  const model = { ...NO_PITCH, ...NO_AIR, depthEm: 2, deepDepthEm: 2, minProjectionRatio: -9, collisionProjectionRatio: -9, projectionBoost: 0 };
  const with2d = solveOpticalLine(line([a, b]), { model });
  const only1d = solveOpticalLine(line([a, b]), { model: { ...model, euclidRatio: 0, minInkClearanceEm: 0 } });
  const want = OPTICAL_MODEL.euclidRatio * with2d.reference.minEuclid;
  // The scanline rule alone lets the two strokes come closer in 2D than the font sets its own ideographs
  const clear1d = clearanceAfter(a.trail.white, b.lead.white, only1d.delta[0]);
  assert.ok(clear1d < with2d.reference.minEuclid - 0.005, `1D-only clearance ${clear1d}`);
  // The 2D stop holds the perpendicular distance at the font's own clearance
  const clear2d = clearanceAfter(a.trail.white, b.lead.white, with2d.delta[0]);
  close(clear2d, want, 1e-6);
  assert.equal(with2d.gaps[0].rule, "euclid");
  assert.ok(with2d.delta[0] > only1d.delta[0]);
  // Between two upright walls the scanline gap IS the 2D distance: the two rules agree
  const wide = glyph(() => 0.3, () => 0.05);
  const walls = solveOpticalLine(line([BLOCK, wide]), { model });
  close(walls.gaps[0].min + walls.delta[0], clearanceAfter(BLOCK.trail.white, wide.lead.white, walls.delta[0]), 1e-9);
});

test("centroid pitch: narrow stems keep a cadence that grows with their widths", () => {
  const stem = (w) => glyph(() => (1 - w) / 2, () => (1 - w) / 2);
  const model = { ...NO_AIR };
  const narrow = solveOpticalLine(line([stem(0.2), stem(0.2)]), { model });
  const pitchOf = (res) => res.sides[0].cTrail + res.sides[1].cLead + res.delta[0];
  const floorOf = (wMin, wMax) => OPTICAL_MODEL.pitchFloorBase + OPTICAL_MODEL.pitchMinWGain * wMin + OPTICAL_MODEL.pitchMaxWGain * wMax;
  close(pitchOf(narrow), floorOf(0.2, 0.2), 1e-6);
  assert.equal(narrow.gaps[0].rule, "pitch");
  // Without the floor the two stems collapse towards the kanji ink gap
  const free = solveOpticalLine(line([stem(0.2), stem(0.2)]), { model: { ...model, ...NO_PITCH } });
  assert.ok(pitchOf(free) < pitchOf(narrow) - 0.05);
  // A wider neighbour asks for a longer pitch
  const mixed = solveOpticalLine(line([stem(0.2), stem(0.6)]), { model });
  assert.ok(pitchOf(mixed) >= floorOf(0.2, 0.6) - 1e-6);
  assert.ok(pitchOf(mixed) > pitchOf(narrow));
  // Full faces sit far above the floor: it never moves them
  const full = solveOpticalLine(line([BLOCK, BLOCK]), { model });
  close(full.delta[0], 0);
});

test("fullBodyAreaRatio: a glyph fills the face by its silhouette, not by its bounding box", () => {
  // A diamond touches all four sides of the face yet covers half of it
  const round = diamond(0.05);
  const { sides, reference } = solveOpticalLine(line([BLOCK, round, round]));
  assert.equal(sides[0].fullBody, true);
  assert.equal(sides[1].fullBody, false);
  assert.ok(round.lead.inkW >= reference.faceW * OPTICAL_MODEL.fullBodyRatio);
  assert.ok(round.lead.inkH >= reference.faceH * OPTICAL_MODEL.fullBodyRatio);
  assert.ok(round.lead.silArea < reference.silArea * OPTICAL_MODEL.fullBodyAreaRatio);
  // Two triangles that each span the whole face: by the bounding box alone they would count as full faces and
  // the wide white between their slopes would be left almost as it is (the damping of the em grid)
  const lowerLeft = glyph(() => 0.05, (t) => 0.05 + 0.9 * (1 - t));
  const upperRight = glyph((t) => 0.05 + 0.9 * t, () => 0.05);
  const model = { ...NO_PITCH, ...NO_AIR };
  const byArea = solveOpticalLine(line([lowerLeft, upperRight]), { model });
  const byBox = solveOpticalLine(line([lowerLeft, upperRight]), { model: { ...model, fullBodyAreaRatio: 0 } });
  assert.equal(byArea.sides[0].fullBody, false);
  assert.equal(byBox.sides[0].fullBody, true);
  assert.equal(byBox.sides[1].fullBody, true);
  assert.ok(byArea.delta[0] < 0);
  assert.ok(byArea.delta[0] < byBox.delta[0] - 0.02, `${byArea.delta[0]} vs ${byBox.delta[0]}`);
});

test("stroke weight: in a heavy face sparse glyphs get back the air the heavy reference lost", () => {
  const sparse = diamond(0.2);
  const model = { ...NO_PITCH, sparsityTargetEm: 0, sparsityApproachEm: 0, tJunctionEm: 0, euclidRatio: 0 };
  const light = [glyph(() => 0.05, () => 0.05, { inkShare: 0.36 })];
  const heavy = [glyph(() => 0.05, () => 0.05, { inkShare: 0.65 })];
  const inLight = solveOpticalLine(line([sparse, sparse], light), { model });
  const inHeavy = solveOpticalLine(line([sparse, sparse], heavy), { model });
  close(inLight.reference.fontInkDensity, 0.36);
  close(inHeavy.reference.fontInkDensity, 0.65);
  // Same contours, same rhythm target: only the ink density of the reference differs
  close(inLight.reference.targetGap, inHeavy.reference.targetGap);
  const density = inHeavy.sides[0].densityTrail;
  const expected = (1 - density) * (0.65 - OPTICAL_MODEL.heavyStrokeDensity) * OPTICAL_MODEL.heavyStrokeGain;
  assert.ok(expected > 0.01);
  // The two tips stop at the closest-approach floor, which keeps `heavyApproachShare` of that air
  assert.equal(inLight.gaps[0].rule, "approach");
  assert.equal(inHeavy.gaps[0].rule, "approach");
  close(inHeavy.delta[0] - inLight.delta[0], OPTICAL_MODEL.heavyApproachShare * expected, 1e-6);
  // Two full faces carry no counter air of their own: the heavy face leaves them alone
  const fullLight = solveOpticalLine(line([light[0], light[0]], light), { model });
  const fullHeavy = solveOpticalLine(line([heavy[0], heavy[0]], heavy), { model });
  close(fullLight.delta[0], fullHeavy.delta[0]);
});

test("mutual sparsity and the head-on bar: open forms keep more air, a dense neighbour cancels it", () => {
  const sparse = diamond(0.2);
  const base = { ...NO_PITCH, tJunctionEm: 0, heavyStrokeGain: 0 };
  const both = solveOpticalLine(line([sparse, sparse]), { model: base });
  const none = solveOpticalLine(line([sparse, sparse]), { model: { ...base, sparsityTargetEm: 0, sparsityApproachEm: 0 } });
  assert.ok(both.sides[0].densityTrail < OPTICAL_MODEL.sparseThreshold);
  assert.ok(both.delta[0] > none.delta[0] + 0.005);
  // Sparse beside a full face: the air is NOT added (the mean density of the pair is not what counts)
  const mixed = solveOpticalLine(line([sparse, BLOCK]), { model: base });
  const mixedNone = solveOpticalLine(line([sparse, BLOCK]), { model: { ...base, sparsityTargetEm: 0, sparsityApproachEm: 0 } });
  close(mixed.delta[0], mixedNone.delta[0]);
  // A thin bar that points head-on into a wall keeps a cushion
  const bar = glyph((t) => (Math.abs(t - 0.5) < 0.05 ? 0.05 : null), (t) => (Math.abs(t - 0.5) < 0.05 ? 0.05 : null));
  const wall = glyph(() => 0.3, () => 0.05);
  const airOff = { ...NO_PITCH, sparsityTargetEm: 0, sparsityApproachEm: 0, heavyStrokeGain: 0 };
  const cushioned = solveOpticalLine(line([bar, wall]), { model: airOff });
  const bare = solveOpticalLine(line([bar, wall]), { model: { ...airOff, tJunctionEm: 0 } });
  assert.ok(cushioned.sides[0].vCovTrail < OPTICAL_MODEL.thinBarCoverage);
  assert.ok(cushioned.delta[0] > bare.delta[0] + 0.01);
  assert.ok(cushioned.delta[0] - bare.delta[0] <= OPTICAL_MODEL.tJunctionEm + 1e-6);
});

test("script switch by contour: a wall is opened to the rhythm, a foot wedge is let closer, a bowl keeps its air", () => {
  const latin = (leadAt) => glyph(leadAt, () => 0.03, { script: "latin", body: false, adv: 0.6 });
  // A stem: a flat wall 0.08em from a full face (the font's rhythm is 0.10em, plus the script-switch air)
  const stem = solveOpticalLine(line([BLOCK, latin(() => 0.03)]));
  const want = (stem.reference.targetGap + OPTICAL_MODEL.scriptSwitchEm - 0.08 - OPTICAL_MODEL.deadbandEm) * OPTICAL_MODEL.waoOpenStrength;
  close(stem.delta[0], want, 1e-6);
  assert.equal(stem.gaps[0].rule, "open");
  // Both wedges below come exactly as close (0.08em) and open up just as widely; only WHERE they come closest differs
  const hollow = (at) => glyph(() => 0.05, (t) => 0.05 + 0.3 * Math.abs(t - at));
  // ...a foot: closest at the bottom edge of the face, open air above it
  const foot = solveOpticalLine(line([hollow(1), latin((t) => 0.03 + Math.abs(t - 1))]));
  // ...a bowl: closest in the middle of the face, flanked above and below
  const bowl = solveOpticalLine(line([hollow(0.5), latin((t) => 0.03 + Math.abs(t - 0.5))]));
  close(foot.gaps[0].min, bowl.gaps[0].min, 1e-9);
  assert.ok(Math.abs(foot.gaps[0].min - 0.08) < 0.01);
  assert.ok(foot.gaps[0].mean - foot.gaps[0].min > OPTICAL_MODEL.waoWedgeMinEm);
  assert.ok(bowl.gaps[0].mean - bowl.gaps[0].min > OPTICAL_MODEL.waoWedgeMinEm);
  // The bowl keeps the whole switch air: it is opened as any too-close pair across scripts
  close(bowl.delta[0], OPTICAL_MODEL.collisionApproachRatio * bowl.reference.minInk + OPTICAL_MODEL.scriptSwitchEm - bowl.gaps[0].min, 1e-6);
  // The foot is let closer than that, and never as far apart as the wall
  assert.ok(foot.delta[0] < bowl.delta[0] - 0.005, `${foot.delta[0]} vs ${bowl.delta[0]}`);
  assert.ok(bowl.delta[0] < stem.delta[0]);
  // The wedge rules never touch a pair inside one script
  const sameScript = solveOpticalLine(line([hollow(1), glyph((t) => 0.03 + Math.abs(t - 1), () => 0.03)]), { trace: true });
  assert.equal(sameScript.gaps[0].trace.wedgeRelief, 0);
  assert.equal(sameScript.gaps[0].trace.wallOpen, 0);
});

test("two formed inks are never left closer than the minimum 2D clearance", () => {
  const near = glyph(() => 0.035, () => 0.035);
  const res = solveOpticalLine(line([near, near], [BLOCK]));
  close(res.gaps[0].min + res.delta[0], OPTICAL_MODEL.minInkClearanceEm, 1e-6);
  assert.equal(res.gaps[0].rule, "clearance");
  // strength scales the opening like every other correction
  const halfStrength = solveOpticalLine(line([near, near], [BLOCK]), { strength: 0.5 });
  close(halfStrength.delta[0], res.delta[0] * 0.5, 1e-6);
});

test("an edge-set glyph and a small mark keep the rules they had: no 2D term reads them", () => {
  // A comma-like mark: small ink at the leading edge of a full-width body
  const mark = glyph((t) => (t > 0.75 ? 0.05 : null), (t) => (t > 0.75 ? 0.75 : null));
  const withTerms = solveOpticalLine(line([mark, BLOCK, mark]), { trace: true });
  const without = solveOpticalLine(line([mark, BLOCK, mark]), {
    model: { ...NO_PITCH, ...NO_AIR, overhangGain: 0, projectionBoost: 0, euclidRatio: 0, minInkClearanceEm: 0 },
  });
  assert.ok(withTerms.sides[0].trailPause > 0);
  close(withTerms.delta[0], without.delta[0]);
  close(withTerms.delta[1], without.delta[1]);
  assert.equal(withTerms.gaps[0].rule, "pause");
  assert.equal(withTerms.gaps[0].trace.stopEuclid, -Infinity);
  assert.equal(withTerms.gaps[0].trace.stopPitch, -Infinity);
});

test("sides without raw profiles are solved by the envelope rules alone", () => {
  const diag = glyph(() => 0.05, (t) => 0.05 + 0.5 * t);
  const full = solveOpticalLine(line([diag, BLOCK, diag]));
  const strip = (s) => ({ script: s.script, lead: s.lead, trail: s.trail, fullBody: s.fullBody, leadInk: s.leadInk, trailInk: s.trailInk, leadPause: s.leadPause, trailPause: s.trailPause });
  const plain = solveOpticalGaps(full.sides.map(strip), full.reference, { stepEm: STEP });
  const off = solveOpticalLine(line([diag, BLOCK, diag]), {
    model: { ...NO_PITCH, ...NO_AIR, overhangGain: 0, overhangDeadzoneEm: 9, projectionBoost: 0, euclidRatio: 0, minInkClearanceEm: 0, pinchMaxReliefEm: 0 },
  });
  for (let i = 0; i < plain.delta.length; i++) close(plain.delta[i], off.delta[i]);
});

test("local edge pinch relieves a narrow corner protrusion without relaxing walls or 2D clearance", () => {
  // Narrow corner protrusion (top ~6% of core rows sits at 0.08em, the rest wide open at 0.34em)
  const cornerPinch = glyph(
    () => 0.2,
    (t) => (t <= 0.06 ? 0.08 : 0.34),
  );
  // Wide vertical wall facing at the same 0.08em across half the core height
  const flatWall = glyph(
    () => 0.2,
    (t) => (t <= 0.5 ? 0.08 : 0.34),
  );
  // Narrow protrusion in the middle of the face (not near top/bottom edge)
  const midPinch = glyph(
    () => 0.2,
    (t) => (t >= 0.47 && t <= 0.53 ? 0.08 : 0.34),
  );
  const receiver = glyph(() => 0.08, () => 0.2);

  const offCorner = solveOpticalLine(line([cornerPinch, receiver]), { model: { pinchMaxReliefEm: 0 }, trace: true });
  const onCorner = solveOpticalLine(line([cornerPinch, receiver]), { trace: true });
  const onWall = solveOpticalLine(line([flatWall, receiver]), { trace: true });
  const onMid = solveOpticalLine(line([midPinch, receiver]), { trace: true });

  assert.ok(onCorner.gaps[0].trace.pinchRelief > 0.01, "expected positive pinchRelief on narrow corner protrusion");
  assert.ok(onCorner.delta[0] < offCorner.delta[0] - 0.01, "corner protrusion should tighten beyond baseline");
  assert.equal(onWall.gaps[0].trace.pinchRelief, 0, "wide wall must receive zero pinchRelief");
  assert.equal(onMid.gaps[0].trace.pinchRelief, 0, "mid-face protrusion must receive zero pinchRelief");

  // Mirror symmetry holds with pinchRelief active
  const mirroredL = glyph(() => 0.2, () => 0.08);
  const mirroredR = glyph((t) => (t <= 0.06 ? 0.08 : 0.34), () => 0.2);
  const mir = solveOpticalLine(line([mirroredL, mirroredR]), { trace: true });
  close(onCorner.delta[0], mir.delta[0]);
  close(onCorner.gaps[0].trace.pinchRelief, mir.gaps[0].trace.pinchRelief);

  // Absolute 2D clearance floor is never violated even when pinch relief is large
  const veryClose = glyph(() => 0.2, (t) => (t <= 0.06 ? 0.04 : 0.38));
  const closeRecv = glyph(() => 0.04, () => 0.2);
  const safe = solveOpticalLine(line([veryClose, closeRecv]), { trace: true });
  assert.ok(safe.delta[0] >= 0, "minInkClearanceEm must prevent tightening an already tight pinch");
});

test("positive contextEm tracking is not clipped against maxOpenEm during wide aki-gumi", () => {
  const neutral = side(flat(0.1), flat(0.1));
  const base = solveOpticalGaps([neutral, neutral], REF, { model: { maxOpenEm: 0.08 } });
  const wide = solveOpticalGaps([neutral, neutral], REF, {
    contextEm: 0.25,
    model: { maxOpenEm: 0.08 },
  });
  close(wide.delta[0], base.delta[0] + 0.25);
  assert.ok(wide.delta[0] > 0.08, `expected wide aki-gumi delta past maxOpenEm (0.08), got ${wide.delta[0]}`);
  // Pairwise open still clamps at maxOpenEm before contextEm is added
  const tightCollision = side(flat(0.01), flat(0.01));
  const col = solveOpticalGaps([tightCollision, tightCollision], REF, {
    contextEm: 0.2,
    model: { maxOpenEm: 0.08 },
  });
  assert.ok(col.delta[0] <= 0.28 + 1e-9, `expected pairwise open capped at maxOpenEm + contextEm, got ${col.delta[0]}`);
});
