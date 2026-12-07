/**
 * web/core/optical-model.mjs -- Pure-Math Pairwise 2D Optical Gap Model.
 * Strictly ASCII-only, zero DOM access, zero character classes, zero lookup tables.
 */

// ---------------------------------------------------------------------------
// 2. Pairwise Optical Gap Model (pure math -- no DOM, no character tables)
// ---------------------------------------------------------------------------
//
// Every boundary between two adjacent units is solved by ONE rule, whatever the glyphs are
// (kanji, kana, Latin capitals or lowercase, digits, commas, brackets):
//
//   1. Each glyph side is a per-scanline "white" profile measured from real pixels: the distance from
//      the advance edge to the first ink on that scanline (`Infinity` where the scanline has no ink).
//   2. A glyph owns the white inside its own concavities only up to `depthEm` from its outermost ink,
//      and open scanlines are closed at 45 deg (a 2D proximity envelope -- HT Letterspacer's `setDepth` +
//      `diagonize`, but evaluated on the FACING contours of the actual pair instead of one glyph at a time).
//   3. The perceived gap of a pair is a blend of AREA (mean distance between the two facing envelopes)
//      and PROXIMITY (their closest approach): `G = (1 - w) * mean + w * min`.
//   4. The target is the font's own rhythm: the mean `G` of its full-face ideographs at natural metrics.
//      `delta = target - G`, so dense kanji pairs solve to ~0 by themselves while sparse kana, diagonals,
//      bars, lowercase x-height shapes and the dead half of full-width punctuation close up -- and pairs
//      that the font left too tight (a capital stem against a kanji wall) open.
//   5. The closest approach never drops below a fixed share of the font's own kanji ink gap.
//
// Ink narrower than half an em keeps part of the half-em body the type designer set it in: a small mark
// (a comma, a full stop, a middle dot) most of all, so it still reads as a pause after tightening, and a tall
// narrow stroke (a bracket, a one-stem kana) a smaller share, so runs of narrow glyphs do not bunch up tighter
// than the wide glyphs around them. The body is derived from the ink's position inside the glyph's own
// advance, not from a character list.
//
// A glyph set against one edge of its advance (one sidebearing far wider than the other: a comma, a full
// stop, either side of a bracket pair) carries a designed pause on its open side. Tsume removes the dead part
// of that white but keeps a pause there: the tightening floor plus a share of the glyph's own ink width, so a
// larger mark keeps a larger pause and the outside of a bracket stays wider than its inside. Which glyphs
// these are is read from their sidebearings, not from a character list.

export const OPTICAL_MODEL = Object.freeze({
  // Perception
  depthEm: 0.15, // how far a glyph owns the white inside its own concavities
  proximityWeight: 0.6, // share of closest approach (vs mean area) in the perceived gap
  // Tightening stops here (shares of the font's own kanji ink gap)
  minApproachRatio: 1.0,
  minProjectionRatio: 0.85,
  // Opening happens only below here: a pair the font left closer than this is a collision
  collisionApproachRatio: 0.6,
  collisionProjectionRatio: 0.45,
  // Glyphs that fill the ideographic face are already spaced by the em grid
  fullBodyRatio: 0.9,
  fullBodyStrength: 0.3,
  // Ink narrower than half an em keeps part of the half-em body it was designed in: a small mark
  // (no taller than `markMaxInkEm`: the pause after a comma) keeps `markBodyWeight` of it, a tall narrow
  // stroke (a bracket, a one-stem kana) keeps `narrowBodyWeight`
  narrowBodyEm: 0.5,
  markMaxInkEm: 0.36,
  markBodyWeight: 0.55,
  narrowBodyWeight: 0.4,
  // A glyph set against one edge of its advance (sidebearings differing by `edgeSetMinEm`, fully so from
  // `edgeSetFullEm`) keeps a pause on its open side: the tightening floor plus `edgePauseEm` plus a share
  // of its own ink -- `markPauseRatio` of the optical size of a short mark (the square root of its
  // silhouette area: a full stop's ring is a larger mark than a comma's teardrop, so it keeps the longer
  // pause), `strokePauseRatio` of the ink width of a tall stroke (the outside of a bracket)
  edgeSetMinEm: 0.25,
  edgeSetFullEm: 0.45,
  edgePauseEm: 0.08,
  markPauseRatio: 0.8,
  strokePauseRatio: 0.35,
  // Ink boxes the font left nearly overlapping (under `collisionProjectionRatio` of its own box gap) while
  // the contours pass each other on different rows (a voicing mark above a crossbar) are brought back to
  // that box gap; the repair fades out up to this share, and wider pairs are left as the font set them
  interlockReleaseRatio: 0.55,
  // Extra air where the script changes (Japanese | Latin word); digits belong to the Japanese phrase
  scriptSwitchEm: 0.035,
  digitSwitchRatio: 0.4,
  deadbandEm: 0.006,
  maxTightenEm: 0.8,
  maxOpenEm: 0.22,

  // ---- 2D contour terms. They are read only between two formed glyphs whose sides carry their raw
  // ---- scanline profiles and form metrics (see `buildOpticalSide`); without them the rules above stand alone.
  // Vertical bypass. When the closest approach of two inks on the rows they SHARE is wider than the gap of
  // their ink boxes by more than `overhangDeadzoneEm`, one glyph tucks under or over the other: the pair is
  // then read through envelopes `deepDepthEm` deep (fully so `overhangBlendEm` past the deadzone) and the box
  // floor is relieved by `overhangGain` of the bypass. Inks that share no row count as `overhangOpenEm`.
  deepDepthEm: 0.34,
  overhangDeadzoneEm: 0.215,
  overhangBlendEm: 0.16,
  overhangGain: 0.62,
  overhangOpenEm: 0.45,
  // The box floor of two formed glyphs sits this much above `minProjectionRatio`
  projectionBoost: 0.05,
  // True 2D distance between the two inks: never under this share of the font's own ink clearance
  euclidRatio: 1.1,
  euclidAirShare: 0.8,
  // A glyph fills the ideographic face only when its silhouette covers this share of the reference silhouette
  fullBodyAreaRatio: 0.72,
  // A tall narrow stroke of a syllabary (ink narrower than `syllabaryBodyEm`) keeps this share of that body
  syllabaryBodyEm: 0.53,
  syllabaryBodyWeight: 0.4,
  // Two silhouettes that are BOTH sparser than `sparseThreshold` of the reference silhouette keep more air
  sparseThreshold: 0.42,
  sparsityTargetEm: 0.044,
  sparsityApproachEm: 0.035,
  // A bar thinner than `thinBarCoverage` of the face height that meets its neighbour head-on (bypass under
  // `headOnBypassEm`) keeps a cushion of up to `tJunctionEm`
  thinBarCoverage: 0.28,
  thinBarFade: 0.15,
  headOnBypassEm: 0.1,
  tJunctionEm: 0.055,
  tJunctionApproachShare: 0.8,
  // In a face whose reference ideographs are inked more densely than `heavyStrokeDensity`, sparse glyphs get
  // back `heavyStrokeGain` of the excess (the heavy reference pair lost that air to its stroke weight)
  heavyStrokeDensity: 0.42,
  heavyStrokeGain: 0.4,
  heavyApproachShare: 0.85,
  // The ink centres of two formed glyphs of one script are never closer than this cadence
  pitchFloorBase: 0.38,
  pitchMinWGain: 0.32,
  pitchMaxWGain: 0.22,
  pitchHeavyShare: 0.8,
  // Script switch by contour. A boundary whose mean and closest envelope distances differ by less than
  // `waoWallSpanEm` is two parallel walls (fading out over `waoWallFadeEm`): it keeps the whole switch air and
  // is opened towards the rhythm by `waoOpenStrength`. A wedge keeps `waoWedgeSwitchRatio` of the air, and
  // every em of span beyond `waoWedgeMinEm` lets its near point `waoWedgeGain` closer. Only a boundary whose
  // near point lies within `waoEdgeReachEm` of the top or the bottom of the face is a wedge (fully so
  // `waoEdgeFadeEm` nearer): a bowl that comes closest inside the face keeps the air of a wall.
  waoWallSpanEm: 0.15,
  waoWallFadeEm: 0.07,
  waoWedgeMinEm: 0.13,
  waoWedgeSwitchRatio: 0.25,
  waoWedgeGain: 1.45,
  waoOpenStrength: 0.82,
  waoWedgeCollisionShare: 0.8,
  waoEdgeReachEm: 0.24,
  waoEdgeFadeEm: 0.12,
  collisionMinEm: 0.03,
  // Two formed inks are never left closer than this in 2D (0.08em once the output's 0.004em dead zone is taken off)
  minInkClearanceEm: 0.084,
  // Local edge pinch (same script, two formed glyphs). When facing contours come close only in a
  // narrow vertical band near the top or bottom edge of the face (e.g. a small diacritic corner or tip)
  // while the rest of the boundary stays wide open (`mean - min` above `pinchMinSpanEm`), relieve the
  // single-row approach/2D floors and perceived target without relaxing `minInkClearanceEm`.
  pinchMinSpanEm: 0.115,
  pinchBandEm: 0.055,
  pinchMaxCover: 0.13,
  pinchEdgeReachEm: 0.12,
  pinchEdgeFadeEm: 0.06,
  pinchGain: 1.9,
  pinchMaxReliefEm: 0.06,
  pinchTargetShare: 0.9,
});

/**
 * Close a per-scanline white profile into the glyph's own territory envelope.
 * @param {ArrayLike<number>} white  distance from the advance edge to the first ink per scanline (`Infinity` = no ink)
 * @param {object} opts  `depthEm`, `stepEm` (horizontal em per scanline at 45 deg), `fallbackMin` (used when the band holds no ink),
 *                       `bodyWhite` + `bodyWeight` (small-mark body territory)
 */
export function buildSideEnvelope(white, opts = {}) {
  const { depthEm = OPTICAL_MODEL.depthEm, stepEm = 1 / 120, fallbackMin = 0, bodyWhite = null, bodyWeight = 0 } = opts;
  const n = white.length;
  let min = Infinity;
  for (let i = 0; i < n; i++) if (white[i] < min) min = white[i];
  if (!Number.isFinite(min)) min = fallbackMin;
  const cap = min + depthEm;
  const env = new Float64Array(n);
  for (let i = 0; i < n; i++) env[i] = white[i] < cap ? white[i] : cap;
  for (let i = 1; i < n; i++) if (env[i] > env[i - 1] + stepEm) env[i] = env[i - 1] + stepEm;
  for (let i = n - 2; i >= 0; i--) if (env[i] > env[i + 1] + stepEm) env[i] = env[i + 1] + stepEm;
  if (bodyWhite !== null && bodyWeight > 0) {
    for (let i = 0; i < n; i++) env[i] = (1 - bodyWeight) * env[i] + bodyWeight * Math.min(bodyWhite, env[i]);
  }
  return env;
}

/**
 * Perceived gap between a trailing envelope and the following leading envelope.
 * Returns `{ mean, min, proj, gap, nearRow, coreRows }` -- `mean` is the area term, `min` the closest 2D approach
 * of the two envelopes, `proj` the gap between their horizontal projections (the two ink boxes), all in em and
 * linear in any kerning added to the pair; `nearRow` is the row of the closest approach inside the face (counted
 * from its first row, the middle of a run of ties) and `coreRows` the number of rows of the face.
 * `core` (`{ start, end }` row indices) limits the area term to the ideographic face when the envelopes also
 * cover the rows above and below it.
 */
export function measurePairGap(trailEnv, leadEnv, proximityWeight = OPTICAL_MODEL.proximityWeight, core = null) {
  const n = Math.min(trailEnv.length, leadEnv.length);
  if (n === 0) return { mean: 0, min: 0, proj: 0, gap: 0 };
  // The AREA term is read on the core rows (the ideographic face); collisions are read on every row, so the
  // arm of a corner bracket or a descender outside the face still counts as ink that must not be run into.
  const c0 = core ? Math.max(0, Math.min(n - 1, core.start)) : 0;
  const c1 = core ? Math.max(c0 + 1, Math.min(n, core.end)) : n;
  let sum = 0;
  let coreMin = Infinity;
  let first = c0;
  let last = c0;
  let min = Infinity;
  let minTrail = Infinity;
  let minLead = Infinity;
  for (let i = 0; i < n; i++) {
    const d = trailEnv[i] + leadEnv[i];
    if (i >= c0 && i < c1) {
      sum += d;
      if (d < coreMin - 1e-9) {
        coreMin = d;
        first = i;
        last = i;
      } else if (d <= coreMin + 1e-9) {
        last = i;
      }
    }
    if (d < min) min = d;
    if (trailEnv[i] < minTrail) minTrail = trailEnv[i];
    if (leadEnv[i] < minLead) minLead = leadEnv[i];
  }
  const mean = sum / (c1 - c0);
  return {
    mean,
    min,
    proj: minTrail + minLead,
    gap: (1 - proximityWeight) * mean + proximityWeight * coreMin,
    nearRow: (first + last) * 0.5 - c0,
    coreRows: c1 - c0,
  };
}

/**
 * The pause an edge-set glyph keeps on its open side, from its own metrics alone (em): `lsb` / `rsb`
 * (advance edge to ink box), `inkW`, `inkH` and `inkArea` (silhouette area in em^2, the ink box when omitted).
 * Returns `{ lead, trail }` -- the extra white kept beyond the tightening floor on that side; both are 0 for a
 * glyph that sits in the middle of its advance.
 */
export function measureEdgePause(metrics, model = OPTICAL_MODEL) {
  const { lsb = 0, rsb = 0, inkW = 0, inkH = 0, inkArea = inkW * inkH } = metrics || {};
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const edge = clamp01((Math.abs(rsb - lsb) - model.edgeSetMinEm) / Math.max(1e-6, model.edgeSetFullEm - model.edgeSetMinEm));
  if (!(edge > 0) || !(inkW > 0)) return { lead: 0, trail: 0 };
  const tall = clamp01((inkH - model.markMaxInkEm) / Math.max(1e-6, model.narrowBodyEm - model.markMaxInkEm));
  const asMark = model.markPauseRatio * Math.sqrt(Math.max(0, inkArea));
  const asStroke = model.strokePauseRatio * inkW;
  const pause = edge * (model.edgePauseEm + asMark + (asStroke - asMark) * tall);
  return rsb > lsb ? { lead: 0, trail: pause } : { lead: pause, trail: 0 };
}

/**
 * Solve the kerning of every boundary in a line from side envelopes alone.
 *
 * @param {Array<{trail: Float64Array|null, lead: Float64Array|null, script?: string, lock?: boolean, fullBody?: boolean, kernNext?: number,
 *        leadInk?: number, trailInk?: number, leadPause?: number, trailPause?: number}>} sides
 *        `script` is `"cjk" | "latin" | "digit" | "space"`; `lock` freezes both boundaries of the unit at 0;
 *        `fullBody` marks a glyph whose ink fills the ideographic face; `leadInk` / `trailInk` are the glyph's
 *        own sidebearings (advance edge to ink box) and `leadPause` / `trailPause` the pause it keeps on an
 *        open side (see `measureEdgePause`). Sides built by `buildOpticalSide` also carry the raw scanline
 *        profiles (`rawLead` / `rawTrail`), the envelopes read between two formed glyphs (`formLead` /
 *        `formTrail`, and `deepLead` / `deepTrail` for a vertical bypass) and the form metrics
 *        (`densityLead|Trail`, `vCovLead|Trail`, `inkWLead|Trail`, `inkHLead|Trail`, `cLead|cTrail`) that the 2D
 *        contour terms read; sides without them are solved by the envelope rules alone.
 * @param {{targetGap: number, minInk: number, minProj: number, minEuclid?: number, fontInkDensity?: number, stepEm?: number,
 *        core?: {start:number,end:number}|null}} reference  the font's own rhythm (see `measureReferenceRhythm`)
 * @param {object} [options]  `contextEm` (tone / irradiation / size offset), `strength` (0..1), `stepEm` (em per scanline) and model overrides
 * @returns {{delta: Float64Array, gaps: Array<{mean:number,min:number,proj:number,box:number,gap:number,bypass:number}|null>}}
 */
export function solveOpticalGaps(sides, reference, options = {}) {
  const model = { ...OPTICAL_MODEL, ...(options.model || {}) };
  const contextEm = options.contextEm || 0;
  const strength = options.strength ?? 1;
  const stepEm = options.stepEm || reference.stepEm || 1 / 120;
  const core = reference.core || null;
  const pw = model.proximityWeight;
  const nPairs = Math.max(0, sides.length - 1);
  const delta = new Float64Array(nPairs);
  const gaps = new Array(nPairs).fill(null);
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  for (let i = 0; i < nPairs; i++) {
    const a = sides[i];
    const b = sides[i + 1];
    if (!a || !b || a.lock || b.lock || !a.trail || !b.lead) continue;
    const aWest = a.script === "latin" || a.script === "digit";
    const bWest = b.script === "latin" || b.script === "digit";
    if (aWest && bWest) continue;

    // The pause of an edge-set glyph. Two glyphs hugging the same edge (a full stop before a closing
    // bracket, a bracket inside a bracket) are one cluster and set solid; an open side that faces another
    // open side (a closing bracket before an opening one) keeps ONE pause, the larger.
    const pauseA = b.trailPause > 0 ? 0 : a.trailPause || 0;
    const pauseB = a.leadPause > 0 ? 0 : b.leadPause || 0;
    const pause = Math.max(pauseA, pauseB);

    // The 2D contour terms below need the raw scanline profiles of both facing sides. They are read only
    // between two formed glyphs: a glyph that carries a pause on either side, or whose ink is no larger than
    // a mark both ways, keeps the rule it already had (its body and its pause set the gap), and so does the
    // glyph beside it.
    const hasRaw = Boolean(a.rawTrail && b.rawLead);
    const edgeFree = !(a.leadPause > 0 || a.trailPause > 0 || b.leadPause > 0 || b.trailPause > 0);
    const smallA = a.inkWTrail <= model.markMaxInkEm && a.inkHTrail <= model.markMaxInkEm;
    const smallB = b.inkWLead <= model.markMaxInkEm && b.inkHLead <= model.markMaxInkEm;
    const formed = hasRaw && edgeFree && !smallA && !smallB;

    // Between two formed glyphs a narrow stroke is read with the body it keeps among letterforms
    // (`formTrail` / `formLead`, see `buildOpticalSide`); beside a mark it keeps the envelope it always had.
    const trailEnv = formed && a.formTrail ? a.formTrail : a.trail;
    const leadEnv = formed && b.formLead ? b.formLead : b.lead;
    const kern = a.kernNext || 0;
    const gStd = measurePairGap(trailEnv, leadEnv, pw, core);
    gStd.mean += kern;
    gStd.min += kern;
    gStd.proj += kern;
    gStd.gap += kern;
    // The gap between the two ink boxes: from the glyphs' own sidebearings when the sides carry them (a
    // body-blended envelope reads narrow ink nearer to its body edge than it is), else the envelope projection
    const hasInk = Number.isFinite(a.trailInk) && Number.isFinite(b.leadInk);
    const box = hasInk ? a.trailInk + b.leadInk + kern : gStd.proj;

    // 1. Vertical bypass. When the facing inks sit on different rows (the closest approach on shared rows
    //    is far wider than the gap between the ink boxes) one glyph can tuck into the empty quadrant of the
    //    other: the pair is read through deeper envelopes and the box floor is relieved by the bypass.
    let rawBypass = 0;
    if (formed) {
      const sameRow = measureSameRowGap(a.rawTrail, b.rawLead);
      rawBypass = Number.isFinite(sameRow) ? sameRow + kern - box : model.overhangOpenEm;
    }
    const bypass = Math.max(0, rawBypass - model.overhangDeadzoneEm);
    const beta = clamp01(bypass / Math.max(1e-6, model.overhangBlendEm));
    const g = { mean: gStd.mean, min: gStd.min, proj: gStd.proj, gap: gStd.gap, box, bypass: rawBypass };
    if (beta > 0 && a.deepTrail && b.deepLead) {
      const gDeep = measurePairGap(a.deepTrail, b.deepLead, pw, core);
      g.mean += beta * (gDeep.mean + kern - gStd.mean);
      g.min += beta * (gDeep.min + kern - gStd.min);
      g.gap += beta * (gDeep.gap + kern - gStd.gap);
    }
    gaps[i] = g;

    // 2. Script switch. The air kept where the script changes follows the shape of the boundary: two
    //    parallel walls (a stem beside a full-face glyph) keep all of it and may be opened up to the rhythm,
    //    an open wedge (a diagonal whose foot is the only near point) keeps a share and lets the foot closer.
    let extra = 0;
    let wedgeRelief = 0;
    let wallOpen = 0;
    if (aWest !== bWest) {
      const digitSide = (aWest ? a.script : b.script) === "digit";
      extra = model.scriptSwitchEm * (digitSide ? model.digitSwitchRatio : 1);
      if (formed) {
        const wedgeSpan = gStd.mean - gStd.min;
        const wallness = clamp01((model.waoWallSpanEm - wedgeSpan) / Math.max(1e-6, model.waoWallFadeEm));
        // A wedge has its near point at the edge of the face (a foot, the tip of an arm) with open air
        // beyond it. A bowl whose near point sits inside the face is flanked by ink above and below: it is
        // no wedge, however much its mean and closest distances differ.
        const edgeEm = Math.min(gStd.nearRow, gStd.coreRows - 1 - gStd.nearRow) * stepEm;
        const edge = clamp01((model.waoEdgeReachEm - edgeEm) / Math.max(1e-6, model.waoEdgeFadeEm));
        extra *= 1 - edge * (1 - model.waoWedgeSwitchRatio) * (1 - wallness);
        wedgeRelief = edge * model.waoWedgeGain * Math.max(0, wedgeSpan - model.waoWedgeMinEm);
        wallOpen = wallness * Math.max(0, (reference.targetGap + extra - gStd.gap - model.deadbandEm) * model.waoOpenStrength);
      }
    }

    // 3. Open forms (same script, formed glyphs). Two sparse silhouettes carry their own counter air and are
    //    not set as close as two full faces; a thin bar that points head-on into its neighbour keeps a
    //    cushion; and in a heavy face (ink density of the reference faces above heavyStrokeDensity) sparse
    //    glyphs get back the air that the heavy reference pair lost to its stroke weight.
    let openAir = 0;
    let approachAir = 0;
    let heavyAir = 0;
    let pinchRelief = 0;
    const shaped = formed && aWest === bWest && Number.isFinite(a.densityTrail) && Number.isFinite(b.densityLead);
    if (shaped) {
      const maxDensity = Math.max(a.densityTrail, b.densityLead);
      const minDensity = Math.min(a.densityTrail, b.densityLead);
      const mutualSparse = clamp01((model.sparseThreshold - maxDensity) / Math.max(0.05, model.sparseThreshold));
      const minCover = Math.min(a.vCovTrail, b.vCovLead);
      const headOn = minCover < model.thinBarCoverage && rawBypass < model.headOnBypassEm;
      const barAir = headOn ? model.tJunctionEm * clamp01((model.thinBarCoverage - minCover) / Math.max(1e-6, model.thinBarFade)) : 0;
      const heavyExcess = Math.max(0, (reference.fontInkDensity || 0) - model.heavyStrokeDensity);
      heavyAir = clamp01(1 - 0.5 * (maxDensity + minDensity)) * heavyExcess * model.heavyStrokeGain;
      openAir = mutualSparse * model.sparsityTargetEm + barAir + heavyAir;
      approachAir = mutualSparse * model.sparsityApproachEm + model.tJunctionApproachShare * barAir + model.heavyApproachShare * heavyAir;

      if (barAir === 0 && model.pinchMaxReliefEm > 0) {
        const pinchSpan = gStd.mean - gStd.min;
        if (pinchSpan > model.pinchMinSpanEm) {
          const edgeEm = Math.min(gStd.nearRow, gStd.coreRows - 1 - gStd.nearRow) * stepEm;
          const edge = clamp01((model.pinchEdgeReachEm - edgeEm) / Math.max(1e-6, model.pinchEdgeFadeEm));
          if (edge > 0) {
            const pStart = core ? core.start : 0;
            const pEnd = core ? core.end : Math.min(a.rawTrail.length, b.rawLead.length);
            const pLen = Math.max(1, pEnd - pStart);
            let minRaw = Infinity;
            for (let r = pStart; r < pEnd; r++) {
              const rd = a.rawTrail[r] + b.rawLead[r];
              if (rd < minRaw) minRaw = rd;
            }
            if (Number.isFinite(minRaw)) {
              const bandLim = minRaw + model.pinchBandEm;
              let closeRows = 0;
              for (let r = pStart; r < pEnd; r++) {
                if (a.rawTrail[r] + b.rawLead[r] <= bandLim) closeRows++;
              }
              const cover = closeRows / pLen;
              const narrow = clamp01((model.pinchMaxCover - cover) / Math.max(1e-6, model.pinchMaxCover * 0.5));
              const bodyScale = a.fullBody && b.fullBody ? model.fullBodyStrength : 1;
              pinchRelief = Math.min(
                model.pinchMaxReliefEm,
                edge * narrow * bodyScale * model.pinchGain * (pinchSpan - model.pinchMinSpanEm)
              );
            }
          }
        }
      }
    }

    // 4. Tsume removes excess white: the perceived gap is pulled DOWN to the font's own rhythm, never up.
    const perceivedGap = g.gap + model.pinchTargetShare * pinchRelief;
    let tighten = Math.min(0, reference.targetGap + extra + openAir - perceivedGap + model.deadbandEm);
    if (a.fullBody && b.fullBody) tighten *= model.fullBodyStrength;
    tighten *= strength;
    const wanted = tighten;

    // ...and stops at the first of these floors:
    // (a) the closest approach of the two envelopes reaches the font's own ink gap
    const stopApproach = model.minApproachRatio * reference.minInk + extra + approachAir - wedgeRelief - pinchRelief - g.min;
    // (b) the true 2D distance between the two inks reaches the font's own ink clearance (two parallel
    //     diagonals are closer than any single scanline shows)
    let stopEuclid = -Infinity;
    if (formed && reference.minEuclid > 0) {
      const radius = model.euclidRatio * reference.minEuclid + extra + model.euclidAirShare * approachAir - wedgeRelief - pinchRelief;
      if (radius > 0) stopEuclid = measureEuclidStop(a.rawTrail, b.rawLead, radius, stepEm) - kern;
    }
    // (c) the two ink boxes reach the font's own box gap, relieved by the vertical bypass
    const projRatio = model.minProjectionRatio + (formed ? model.projectionBoost : 0);
    const stopProj = projRatio * reference.minProj - model.overhangGain * bypass + extra - gStd.proj;
    // (d) the ink centres of two formed glyphs of one script keep a cadence that grows with their widths
    let stopPitch = -Infinity;
    if (shaped && Number.isFinite(a.cTrail) && Number.isFinite(b.cLead)) {
      const wMin = Math.min(a.inkWTrail, b.inkWLead);
      const wMax = Math.max(a.inkWTrail, b.inkWLead);
      const minPitch = model.pitchFloorBase + model.pitchMinWGain * wMin + model.pitchMaxWGain * wMax + model.pitchHeavyShare * heavyAir;
      stopPitch = minPitch - (a.cTrail + b.cLead + kern);
    }
    // (e) the pause of an edge-set glyph
    const stopPause = pause > 0 ? model.minProjectionRatio * reference.minProj + extra + pause - box : -Infinity;
    const stop = Math.max(stopApproach, stopEuclid, stopProj, stopPitch, stopPause);
    if (tighten < stop) tighten = Math.min(0, stop);

    // White is only ADDED where the font left a real collision: two contours facing each other too closely
    // (a capital stem against an ideograph wall), or two ink boxes nearly overlapping...
    const collideInk = Math.max(
      model.collisionMinEm,
      model.collisionApproachRatio * reference.minInk - model.waoWedgeCollisionShare * wedgeRelief
    );
    const collideBox = model.collisionProjectionRatio * reference.minProj;
    // ...including the near miss the closest approach cannot see: the contours pass each other on different
    // rows (so the approach reads the pair as clear) while the boxes are far closer than the font sets its
    // own ideographs. Such a pair is brought back to that box gap; the repair fades out towards
    // `interlockReleaseRatio`, so pairs the font merely set snug are left alone.
    const apart = clamp01((gStd.min - extra - collideInk) / Math.max(1e-6, model.minApproachRatio * reference.minInk - collideInk));
    const releaseBox = model.interlockReleaseRatio * reference.minProj;
    const near = clamp01((releaseBox - box) / Math.max(1e-6, releaseBox - collideBox));
    const interlock = apart * near * Math.max(0, reference.minProj - box);
    // ...and where a script switch sets two parallel walls closer than the rhythm of the line (`wallOpen`)
    const open = Math.max(0, collideInk + extra - gStd.min, collideBox + extra - gStd.proj, interlock, wallOpen) * strength;
    // Clamp pairwise optical delta to [-maxTightenEm, +maxOpenEm] BEFORE adding intentional positive
    // `contextEm` tracking (e.g. spacious/monumental/vertical aki-gumi), so wide uniform air is never
    // clipped unevenly against `maxOpenEm` while `minInkClearanceEm` still guards against collisions.
    const pairDelta = Math.max(-model.maxTightenEm, Math.min(model.maxOpenEm, open > 0 ? open : tighten));
    let d = pairDelta + contextEm;
    // ...and two formed inks are never left closer than `minInkClearanceEm` in 2D, whether the font set them
    // so or the context offset would
    let clearance = -Infinity;
    if (formed && model.minInkClearanceEm > 0) {
      clearance = measureEuclidStop(a.rawTrail, b.rawLead, model.minInkClearanceEm, stepEm) - kern;
      if (clearance > 0) clearance *= strength;
    }
    const cleared = d < clearance;
    if (cleared) d = clearance;
    const upperClamp = model.maxOpenEm + Math.max(0, contextEm);
    delta[i] = Math.max(-model.maxTightenEm, Math.min(upperClamp, d));
    // Which rule set the pair (for calibration tools): the rhythm target, one of the floors, or an opening
    if (cleared) g.rule = "clearance";
    else if (open > 0) g.rule = "open";
    else if (!(wanted < stop)) g.rule = "rhythm";
    else if (stop === stopPause) g.rule = "pause";
    else if (stop === stopPitch) g.rule = "pitch";
    else if (stop === stopEuclid) g.rule = "euclid";
    else if (stop === stopProj) g.rule = "box";
    else g.rule = "approach";
    if (options.trace) {
      g.trace = { wanted, stopApproach, stopEuclid, stopProj, stopPitch, stopPause, extra, openAir, approachAir, heavyAir, wedgeRelief, pinchRelief, wallOpen, open, beta };
    }
  }
  return { delta, gaps };
}

/**
 * The font's own rhythm: mean perceived gap and mean closest ink approach over every ordered pair of
 * reference side envelopes (full-face ideographs at natural metrics). Sides that also carry their raw
 * scanline profiles and form metrics (see `buildOpticalSide`) add the font's own 2D ink clearance
 * (`minEuclid`), its ideographic face (`faceW`, `faceH`, `silArea`, `inkArea`) and the ink density of that
 * face (`fontInkDensity`: how heavy the strokes are).
 */
export function measureReferenceRhythm(referenceSides, proximityWeight = OPTICAL_MODEL.proximityWeight, core = null, stepEm = 1 / 120) {
  let sumGap = 0;
  let sumMin = 0;
  let sumProj = 0;
  let count = 0;
  let sumEuclid = 0;
  let countEuclid = 0;
  for (const a of referenceSides) {
    for (const b of referenceSides) {
      if (!a.trail || !b.lead) continue;
      const g = measurePairGap(a.trail, b.lead, proximityWeight, core);
      sumGap += g.gap;
      sumMin += g.min;
      sumProj += g.proj;
      count++;
      if (a.rawTrail && b.rawLead) {
        const c = measureInkClearance(a.rawTrail, b.rawLead, stepEm);
        if (Number.isFinite(c)) {
          sumEuclid += c;
          countEuclid++;
        }
      }
    }
  }
  if (!count) return { targetGap: 0.2, minInk: 0.1, minProj: 0.09, core, stepEm };
  const res = { targetGap: sumGap / count, minInk: sumMin / count, minProj: sumProj / count, core, stepEm };
  if (countEuclid) res.minEuclid = sumEuclid / countEuclid;
  let faces = 0;
  let faceW = 0;
  let faceH = 0;
  let silArea = 0;
  let inkArea = 0;
  for (const s of referenceSides) {
    if (!(s.inkWLead > 0) || !(s.inkHLead > 0) || !(s.silAreaLead > 0)) continue;
    faces++;
    faceW += s.inkWLead;
    faceH += s.inkHLead;
    silArea += s.silAreaLead;
    inkArea += s.inkAreaLead || 0;
  }
  if (faces) {
    res.faceW = faceW / faces;
    res.faceH = faceH / faces;
    res.silArea = silArea / faces;
    res.inkArea = inkArea / faces;
    res.fontInkDensity = res.inkArea / Math.max(0.25, res.faceW * res.faceH);
  }
  return res;
}

/**
 * Closest approach of two facing raw scanline profiles on the rows where BOTH hold ink (em); `Infinity` when
 * the two inks share no row.
 */
export function measureSameRowGap(rawTrail, rawLead) {
  const n = Math.min(rawTrail.length, rawLead.length);
  let min = Infinity;
  for (let i = 0; i < n; i++) {
    const d = rawTrail[i] + rawLead[i];
    if (d < min) min = d;
  }
  return min;
}

/**
 * True 2D distance between two facing inks (em), from their raw scanline profiles: the smallest distance
 * between the trailing ink edge on one row and the leading ink edge on another. Rows are `stepEm` apart.
 * Negative when the inks overlap on a shared row; `Infinity` when either side holds no ink.
 */
export function measureInkClearance(rawTrail, rawLead, stepEm = 1 / 120) {
  const n = Math.min(rawTrail.length, rawLead.length);
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const wt = rawTrail[i];
    if (!(wt < Infinity)) continue;
    for (let j = 0; j < n; j++) {
      const wl = rawLead[j];
      if (!(wl < Infinity)) continue;
      const dy = (i - j) * stepEm;
      if (dy >= best || -dy >= best) continue;
      const dx = wt + wl;
      const d = i === j ? dx : Math.hypot(dx > 0 ? dx : 0, dy);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * The kerning at which the 2D distance between two facing inks equals `radius` (em): any smaller value
 * brings a point of one ink inside a disc of that radius around a point of the other. `-Infinity` when the
 * two inks can never come that close.
 */
export function measureEuclidStop(rawTrail, rawLead, radius, stepEm = 1 / 120) {
  const n = Math.min(rawTrail.length, rawLead.length);
  const span = Math.ceil(radius / stepEm);
  const r2 = radius * radius;
  let best = -Infinity;
  for (let i = 0; i < n; i++) {
    const wt = rawTrail[i];
    if (!(wt < Infinity)) continue;
    const j1 = Math.min(n - 1, i + span);
    for (let j = Math.max(0, i - span); j <= j1; j++) {
      const wl = rawLead[j];
      if (!(wl < Infinity)) continue;
      const dy = (i - j) * stepEm;
      const h2 = r2 - dy * dy;
      if (h2 <= 0) continue;
      const v = Math.sqrt(h2) - (wt + wl);
      if (v > best) best = v;
    }
  }
  return best;
}

/**
 * Build one solver side from the measured profile of a unit (see `measureOpticalLineGeometry`): the two
 * territory envelopes at the standard and the deep concavity depth, the raw scanline profiles, the ink
 * sidebearings, the pause of an edge-set glyph, and the form metrics the 2D terms of `solveOpticalGaps`
 * read (silhouette density, vertical coverage, ink width and height, ink-centre margins).
 * `reference` (from `measureReferenceRhythm`) may be `null` while the reference sides themselves are built.
 */
export function buildOpticalSide(profile, reference = null, options = {}) {
  const model = { ...OPTICAL_MODEL, ...(options.model || {}) };
  const stepEm = options.stepEm || 1 / 120;
  const script = (profile && profile.script) || "cjk";
  if (!profile || profile.lock || !profile.lead || !profile.trail) return { lock: true, script, trail: null, lead: null };
  const L = profile.lead;
  const T = profile.trail;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const inked = !L.empty && !T.empty;
  const body = Boolean(profile.body);
  // The pause an edge-set glyph (a comma, a full stop, a bracket) keeps on its open side
  const pause =
    body && inked
      ? measureEdgePause({ lsb: L.bearing, rsb: T.bearing, inkW: L.inkW, inkH: L.inkH, inkArea: L.silArea }, model)
      : { lead: 0, trail: 0 };
  const edgeSet = pause.lead > 0 || pause.trail > 0;

  // Narrow ink keeps part of the body window of its own advance that holds it. Beside a mark every narrow
  // glyph keeps the half-em window (`narrowBodyEm`), a small mark most of it and a tall stroke less.
  // Between two formed glyphs (`asForm`) a tall narrow stroke of a syllabary keeps `syllabaryBodyWeight` of a
  // slightly wider window (`syllabaryBodyEm`), so runs of narrow glyphs do not bunch up.
  const asMark = (s) => edgeSet || s.inkH <= model.markMaxInkEm;
  const envelope = (s, which, depthEm, asForm) => {
    let bodyWhite = null;
    let bodyWeight = 0;
    if (body && !s.empty) {
      const formRule = asForm && !asMark(s);
      const bodyEm = formRule ? model.syllabaryBodyEm : model.narrowBodyEm;
      if (s.inkW < bodyEm) {
        const win = Math.min(s.adv, bodyEm);
        const winLeft = Math.max(0, Math.min(s.adv - win, s.inkCenter - win * 0.5));
        bodyWhite = which === "trail" ? s.adv - (winLeft + win) : winLeft;
        if (formRule) {
          bodyWeight = model.syllabaryBodyWeight;
        } else {
          const tall = clamp01((s.inkH - model.markMaxInkEm) / Math.max(1e-6, model.narrowBodyEm - model.markMaxInkEm));
          bodyWeight = model.markBodyWeight + (model.narrowBodyWeight - model.markBodyWeight) * tall;
        }
      }
    }
    return buildSideEnvelope(s.white, { depthEm, stepEm, fallbackMin: s.fallback, bodyWhite, bodyWeight });
  };

  const side = {
    script,
    lead: envelope(L, "lead", model.depthEm, false),
    trail: envelope(T, "trail", model.depthEm, false),
    leadInk: L.empty ? undefined : L.bearing,
    trailInk: T.empty ? undefined : T.bearing,
  };
  if (body && !L.empty && !asMark(L)) side.formLead = envelope(L, "lead", model.depthEm, true);
  if (body && !T.empty && !asMark(T)) side.formTrail = envelope(T, "trail", model.depthEm, true);
  if (body) {
    side.leadPause = pause.lead;
    side.trailPause = pause.trail;
  }
  if (!L.empty) {
    side.deepLead = envelope(L, "lead", model.deepDepthEm, true);
    side.rawLead = L.white;
    side.inkWLead = L.inkW;
    side.inkHLead = L.inkH;
    side.silAreaLead = L.silArea;
    side.inkAreaLead = L.inkArea;
    side.cLead = L.centroid;
  }
  if (!T.empty) {
    side.deepTrail = envelope(T, "trail", model.deepDepthEm, true);
    side.rawTrail = T.white;
    side.inkWTrail = T.inkW;
    side.inkHTrail = T.inkH;
    side.silAreaTrail = T.silArea;
    side.inkAreaTrail = T.inkArea;
    side.cTrail = T.centroid;
  }
  if (reference && reference.silArea > 0 && reference.faceH > 0) {
    if (!L.empty) {
      side.densityLead = clamp01(L.silArea / reference.silArea);
      side.vCovLead = L.inkH / reference.faceH;
    }
    if (!T.empty) {
      side.densityTrail = clamp01(T.silArea / reference.silArea);
      side.vCovTrail = T.inkH / reference.faceH;
    }
  }
  if (body) {
    // A glyph fills the ideographic face only when its SILHOUETTE does: a rounded kana can span the face
    // both ways while its curved corners leave a third of it empty
    const faceW = reference && reference.faceW > 0 ? reference.faceW : 0.9;
    const faceH = reference && reference.faceH > 0 ? reference.faceH : 0.9;
    const faceArea = reference && reference.silArea > 0 ? reference.silArea * model.fullBodyAreaRatio : 0;
    side.fullBody = inked && L.inkW >= faceW * model.fullBodyRatio && L.inkH >= faceH * model.fullBodyRatio && L.silArea >= faceArea;
  }
  return side;
}

const _REFERENCE_MEMO = new WeakMap();

/**
 * Solve a measured line (see `measureOpticalLineGeometry`). Pure math, no DOM: the font's own rhythm from
 * the reference profiles, one side per unit, then `solveOpticalGaps`.
 * @returns {{delta: Float64Array, gaps: Array<object|null>, sides: object[], reference: object}}
 */
export function solveOpticalLine(geometry, options = {}) {
  const hasOverride = Boolean(options.model && Object.keys(options.model).length > 0);
  const model = hasOverride ? { ...OPTICAL_MODEL, ...options.model } : OPTICAL_MODEL;
  const stepEm = geometry.stepEm || 1 / 120;
  const refProfiles = geometry.referenceProfiles || [];
  const modelKey = hasOverride ? JSON.stringify(model) : "default";
  let memo = _REFERENCE_MEMO.get(refProfiles);
  if (!memo || memo.key !== modelKey) {
    const refSides = refProfiles.map((p) => buildOpticalSide(p, null, { model, stepEm }));
    memo = { key: modelKey, reference: measureReferenceRhythm(refSides, model.proximityWeight, geometry.core || null, stepEm) };
    _REFERENCE_MEMO.set(refProfiles, memo);
  }
  const reference = memo.reference;
  const sides = geometry.profiles.map((p) => buildOpticalSide(p, reference, { model, stepEm }));
  const { delta, gaps } = solveOpticalGaps(sides, reference, {
    contextEm: geometry.contextEm || 0,
    strength: options.strength ?? 1,
    model,
    stepEm,
    trace: options.trace,
  });
  return { delta, gaps, sides, reference };
}
