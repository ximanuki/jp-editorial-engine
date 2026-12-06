/**
 * metrics.mjs — Pairwise geometric telemetry collector built directly on top of
 * `/web/optical-kerning.mjs` (`OPTICAL_MODEL`, `buildSideEnvelope`, `measurePairGap`,
 * `measureReferenceRhythm`) so exported ground-truth JSON carries exact raw & solved
 * contour measurements for every adjacent boundary.
 */

import {
  OPTICAL_MODEL,
  buildSideEnvelope,
  classifyChar,
  measurePairGap,
  measureReferenceRhythm,
  splitGraphemes,
  tokenizeOpticalUnits,
} from "/web/optical-kerning.mjs";

const S = 120;
const CW = 320;
const CH = 220;
const OX = 52;
const BASE_Y = 152;
const REFERENCE_IDEOGRAPHS = ["国", "東", "永", "書"];

let _canvas = null;
let _ctx = null;
const _rawCache = new Map();

function getCanvasCtx() {
  if (!_canvas || !_canvas.isConnected) {
    _canvas = document.createElement("canvas");
    _canvas.width = CW;
    _canvas.height = CH;
    _canvas.setAttribute("aria-hidden", "true");
    _canvas.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;visibility:hidden;pointer-events:none;";
    (document.body || document.documentElement).appendChild(_canvas);
    _ctx = _canvas.getContext("2d", { willReadFrequently: true });
  }
  return { canvas: _canvas, ctx: _ctx };
}

export function clearMetricsCache() {
  _rawCache.clear();
}

function rasterizeGlyph(unit, fontCss, featureSettings, variationSettings = "normal") {
  const key = `${fontCss}|${featureSettings}|${variationSettings}|${unit}`;
  if (_rawCache.has(key)) return _rawCache.get(key);

  const { canvas, ctx } = getCanvasCtx();
  canvas.style.fontFeatureSettings = featureSettings;
  canvas.style.fontVariationSettings = variationSettings;
  ctx.clearRect(0, 0, CW, CH);
  ctx.font = fontCss;
  ctx.fontKerning = "normal";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";

  const drawStr = unit.replace(/\u2060/g, "");
  const adv = ctx.measureText(drawStr).width / S;
  ctx.fillText(drawStr, OX, BASE_Y);
  const img = ctx.getImageData(0, 0, CW, CH).data;

  const fullL = new Float32Array(CH).fill(1e6);
  const fullR = new Float32Array(CH).fill(-1e6);
  let yMin = CH;
  let yMax = -1;
  let lFull = 1e6;
  let rFull = -1e6;

  for (let y = 0; y < CH; y++) {
    const row = y * CW * 4;
    let lx = -1;
    let rx = -1;
    for (let x = 0; x < CW; x++) {
      if (img[row + x * 4 + 3] > 42) {
        if (lx < 0) lx = x;
        rx = x;
      }
    }
    if (lx >= 0) {
      const le = (lx - OX) / S;
      const re = (rx + 1 - OX) / S;
      fullL[y] = le;
      fullR[y] = re;
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
      if (le < lFull) lFull = le;
      if (re > rFull) rFull = re;
    }
  }

  const res =
    yMax < yMin
      ? {
          unit,
          adv: Math.max(0.25, adv),
          lFull: 0,
          rFull: Math.max(0.25, adv),
          lsb: 0.12,
          rsb: 0.12,
          bodySpan: 0,
          vSpan: 0,
          yMin: BASE_Y - 60,
          yMax: BASE_Y,
          fullL,
          fullR,
          empty: true,
        }
      : {
          unit,
          adv,
          lFull,
          rFull,
          lsb: lFull,
          rsb: adv - rFull,
          bodySpan: rFull - lFull,
          vSpan: (yMax - yMin + 1) / S,
          yMin,
          yMax,
          fullL,
          fullR,
          empty: false,
        };

  _rawCache.set(key, res);
  return res;
}

function getBand(jpFontCss, jpFeatures, jpVariation) {
  const r1 = rasterizeGlyph("国", jpFontCss, jpFeatures, jpVariation);
  const r2 = rasterizeGlyph("東", jpFontCss, jpFeatures, jpVariation);
  let zTop = BASE_Y - 96;
  let zBot = BASE_Y + 8;
  if (r1 && r2 && !r1.empty && !r2.empty) {
    const rawTop = Math.round((r1.yMin + r2.yMin) / 2);
    const rawBot = Math.round((r1.yMax + r2.yMax) / 2);
    const trim = Math.round((rawBot - rawTop) * 0.06);
    zTop = rawTop + trim;
    zBot = rawBot - trim;
  }
  const m = Math.round(0.2 * S);
  const xTop = Math.max(0, zTop - m);
  const xBot = Math.min(CH - 1, zBot + m);
  return { zTop, zBot, xTop, xBot, core: { start: zTop - xTop, end: zBot - xTop + 1 } };
}

function sampleSide(raw, band, side, { scale = 1, shiftEm = 0, body = true } = {}) {
  const top = band.xTop;
  const n = band.xBot - top + 1;
  const white = new Float64Array(n).fill(Infinity);
  if (!raw || raw.empty) {
    const adv = raw ? raw.adv * scale : 0.25;
    return buildSideEnvelope(white, { depthEm: OPTICAL_MODEL.depthEm, stepEm: 1 / S, fallbackMin: adv * 0.5 });
  }
  for (let i = 0; i < n; i++) {
    const y = top + i;
    const ys = scale === 1 && shiftEm === 0 ? y : Math.round(BASE_Y - (BASE_Y - y - shiftEm * S) / scale);
    if (ys < 0 || ys >= CH) continue;
    if (raw.fullL[ys] > 1e5) continue;
    white[i] = (side === "trail" ? raw.adv - raw.fullR[ys] : raw.fullL[ys]) * scale;
  }
  const adv = raw.adv * scale;
  const inkW = raw.bodySpan * scale;
  const inkH = raw.vSpan * scale;
  let bodyWhite = null;
  let bodyWeight = 0;
  if (body && inkW < OPTICAL_MODEL.narrowBodyEm) {
    const half = Math.min(adv, OPTICAL_MODEL.narrowBodyEm);
    const center = (raw.lFull + raw.rFull) * 0.5 * scale;
    const winLeft = Math.max(0, Math.min(adv - half, center - half * 0.5));
    bodyWhite = side === "trail" ? adv - (winLeft + half) : winLeft;
    const tall = Math.max(
      0,
      Math.min(1, (inkH - OPTICAL_MODEL.markMaxInkEm) / Math.max(1e-6, OPTICAL_MODEL.narrowBodyEm - OPTICAL_MODEL.markMaxInkEm))
    );
    bodyWeight = OPTICAL_MODEL.markBodyWeight + (OPTICAL_MODEL.narrowBodyWeight - OPTICAL_MODEL.markBodyWeight) * tall;
  }
  return buildSideEnvelope(white, {
    depthEm: OPTICAL_MODEL.depthEm,
    stepEm: 1 / S,
    fallbackMin: side === "trail" ? raw.rsb * scale : raw.lsb * scale,
    bodyWhite,
    bodyWeight,
  });
}

function scriptOfKind(kind) {
  if (kind === "space") return "space";
  if (kind === "digit") return "digit";
  if (kind.startsWith("latin")) return "latin";
  return "cjk";
}

function round4(v) {
  return Number.isFinite(v) ? Number(v.toFixed(4)) : null;
}

/**
 * Measure pre-kerning geometric metrics for every adjacent pair in `text` using the exact
 * scanline band, side envelopes, and reference rhythm of `optical-kerning.mjs`.
 */
export function measureSpecimenPairMetrics(text, options = {}) {
  const {
    fontFamily = "serif",
    latinFontFamily = fontFamily,
    fontWeight = 600,
    fontSizePx = 56,
    latinScale = 1,
    capsScale = 0.96,
    latinShiftEm = 0,
    paltActive = true,
  } = options;

  const units = tokenizeOpticalUnits(text, { fontFamily, direction: "horizontal" });
  const kinds = units.map((u) => classifyChar(u));
  const hasAnyCjk = kinds.some((k) =>
    ["kanji", "hiragana", "katakana", "small_kana", "chouon", "punct_open", "punct_close", "punct_mid"].includes(k)
  );
  const effLatScale = hasAnyCjk ? latinScale : 1;
  const effCapsScale = hasAnyCjk ? capsScale : 1;
  const effShift = hasAnyCjk ? latinShiftEm : 0;

  const jpFontCss = `${fontWeight} ${S}px ${fontFamily}`;
  const latFontCss = `${fontWeight} ${S}px ${latinFontFamily}`;
  const jpFeatures = paltActive ? '"palt" 1, "kern" 0' : '"palt" 0, "kern" 0';
  // Same Latin features as the engine and `.ed-optical .ed-latin` (proportional figures)
  const latFeatures = '"kern" 1, "liga" 1, "calt" 1, "pnum" 1';
  const opszOf = (px) => `"opsz" ${Math.max(1, Math.round(px))}`;
  const jpVariation = opszOf(fontSizePx);

  const band = getBand(jpFontCss, jpFeatures, jpVariation);
  const refSides = [];
  for (const ch of REFERENCE_IDEOGRAPHS) {
    const raw = rasterizeGlyph(ch, jpFontCss, jpFeatures, jpVariation);
    if (!raw || raw.empty) continue;
    refSides.push({
      trail: sampleSide(raw, band, "trail"),
      lead: sampleSide(raw, band, "lead"),
    });
  }
  const reference = measureReferenceRhythm(refSides, OPTICAL_MODEL.proximityWeight, band.core);

  const sides = units.map((u, idx) => {
    const k = kinds[idx];
    const script = scriptOfKind(k);
    if (script === "space") return { lock: true, script, trail: null, lead: null };
    if (script === "latin" || script === "digit") {
      const unitScale = k === "latin_caps_cjk" ? effCapsScale : effLatScale;
      const gList = splitGraphemes(u.replace(/\u2060/g, ""));
      const firstCh = gList[0] || u[0];
      const lastCh = gList[gList.length - 1] || u[u.length - 1];
      const latVariation = opszOf(fontSizePx * unitScale);
      const rawFirst = rasterizeGlyph(firstCh, latFontCss, latFeatures, latVariation);
      const rawLast = firstCh === lastCh ? rawFirst : rasterizeGlyph(lastCh, latFontCss, latFeatures, latVariation);
      const place = { scale: unitScale, shiftEm: effShift, body: false };
      return {
        script,
        lead: sampleSide(rawFirst, band, "lead", place),
        trail: sampleSide(rawLast, band, "trail", place),
        leadInk: rawFirst && !rawFirst.empty ? rawFirst.lFull * unitScale : null,
        trailInk: rawLast && !rawLast.empty ? (rawLast.adv - rawLast.rFull) * unitScale : null,
      };
    }
    const rawG = rasterizeGlyph(u, jpFontCss, jpFeatures, jpVariation);
    const hasInk = Boolean(rawG) && !rawG.empty;
    return {
      script,
      lead: sampleSide(rawG, band, "lead"),
      trail: sampleSide(rawG, band, "trail"),
      leadInk: hasInk ? rawG.lFull : null,
      trailInk: hasInk ? rawG.adv - rawG.rFull : null,
    };
  });

  const pairMetrics = [];
  for (let i = 0; i < Math.max(0, units.length - 1); i++) {
    const a = sides[i];
    const b = sides[i + 1];
    if (!a || !b || a.lock || b.lock || !a.trail || !b.lead) {
      pairMetrics.push({
        rawGapEm: null,
        rawMeanEm: null,
        approachEm: null,
        projectionEm: null,
        boxGapEm: null,
        refRhythmEm: round4(reference.targetGap),
        refMinInkEm: round4(reference.minInk),
        refMinProjEm: round4(reference.minProj),
      });
      continue;
    }
    const g = measurePairGap(a.trail, b.lead, OPTICAL_MODEL.proximityWeight, reference.core);
    const boxGap =
      Number.isFinite(a.trailInk) && Number.isFinite(b.leadInk) ? a.trailInk + b.leadInk : g.proj;
    pairMetrics.push({
      rawGapEm: round4(g.gap),
      rawMeanEm: round4(g.mean),
      approachEm: round4(g.min),
      projectionEm: round4(g.proj),
      boxGapEm: round4(boxGap),
      refRhythmEm: round4(reference.targetGap),
      refMinInkEm: round4(reference.minInk),
      refMinProjEm: round4(reference.minProj),
    });
  }

  return {
    units,
    kinds,
    reference: {
      targetGap: round4(reference.targetGap),
      minInk: round4(reference.minInk),
      minProj: round4(reference.minProj),
    },
    pairMetrics,
  };
}
