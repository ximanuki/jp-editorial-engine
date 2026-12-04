/**
 * optical-kerning.mjs — Research-Backed Asymmetric Optical Letter-Spacing Engine (v3.0)
 *
 * Grounded in primary typographic algorithms & browser text-shaping architecture:
 *   1. Native Latin Metrics & GPOS `kern` / `liga` Preservation (Butterick; Glyphs; W3C CSS Text 3):
 *      - Mixed/lowercase English words (`Official`, `Typography`, `Next.js`) are NEVER split into
 *        per-character `<span>` boxes with differing `letter-spacing` (which severs Blink/HarfBuzz
 *        shaping runs and destroys the type designer's GPOS `kern` table and asymmetric `n`/`o` sidebearings).
 *      - ALL CAPS runs (`WAVE`, `HIGH`, `LT`, `AI`) use a single `.ed-caps` container (`+0.055em` tracking +
 *        `font-kerning: normal`), preserving HarfBuzz GPOS diagonal kerning (`W+A`, `A+V`, `L+T`) while
 *        opening straight vertical stems (`H+I`). Pair-level overhang fallback runs ONLY when `<canvas>`
 *        proves the font lacks native GPOS kerning (`hasNativeLatinGposKern === false`).
 *   2. HT Letterspacer 3-Stage Polygon Model for Japanese & Wao Transitions (Torresi `htls/engine.py`):
 *      - Uses a DOM-attached hidden `<canvas>` so OpenType `"palt" 1` (`XPlacement` + `XAdvance`) matches
 *        live DOM glyph rendering to `< 0.001em`.
 *      - Clips scanlines to the font's ideographic reference zone (`zoneMargins` from `"国"/"東"`), clamps
 *        concavity penetration at `18%` of zone height (`setDepth`), and closes open counters at `45°`
 *        (`diagonize`) to compute perceived white area without 8%/92% bounding-spur artifacts.
 *   3. BubbleKern Zero-Zone & iKern Proximity + Triad Equilibrium (Omagari; Marini; Pelli/Bouma):
 *      - Keeps well-proportioned Kanji-Kanji pairs anchored at `0em` (BubbleKern zero-kern principle).
 *      - Protects open Kana personal space & narrow-kana-to-dense-kanji walls (`しい`, `とひ`, `と和` under
 *        over-tight `palt`) while tightening unkerned white holes (`ちょ`, `ょっ`, `って`, `ー`, `palt=0` kana)
 *        across coupled 3-character triplets.
 *   4. W3C JLReq Responsive Hakogumi Micro-Fitter (`fitProseParagraphs` / `observeProseHakogumi`):
 *      - Eliminates narrow-column mobile justification stretch while capping squeeze within crowding-safe bounds.
 */

const _GRAPHEME_SEG =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;

const CURSIVE_FONT_RE =
  /\b(?:zapfino|snell\s*roundhand|brush\s*script|dancing\s*script|pacifico|great\s*vibes|allura|sacramento|alex\s*brush|kaushan\s*script|pinyon\s*script|apple\s*chancery|segoe\s*script|lucida\s*handwriting|mistral|edwardian\s*script|kunstler\s*script|corsiva|cursive)\b/i;

export function isCursiveFontFamily(fontFamily = "") {
  return CURSIVE_FONT_RE.test(String(fontFamily));
}

/**
 * Selective NFC normalization for decomposed Kana Voiced/Semi-Voiced Marks (`U+3099`, `U+309A`),
 * NEVER touching CJK Compatibility Ideographs (`U+F900–U+FAFF`: `神`, `塚`, `﨑`).
 */
export function normalizeJapaneseKana(str) {
  const s = String(str ?? "");
  if (!/[\u3099\u309A]/.test(s)) return s;
  return s.replace(/[\u3040-\u30FF][\u3099\u309A]+/g, (m) => m.normalize("NFC"));
}

/**
 * Split into extended Unicode grapheme clusters (preserving IVS `葛\u{E0100}` & ZWJ emojis `👨‍💻`).
 */
export function splitGraphemes(str) {
  const norm = normalizeJapaneseKana(str);
  if (!norm) return [];
  if (_GRAPHEME_SEG) {
    return Array.from(_GRAPHEME_SEG.segment(norm), (s) => s.segment);
  }
  return Array.from(norm);
}

const SMALL_KANA_SET = new Set("ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ".split(""));
const OPEN_PUNCT_SET = new Set("「『（【〔〈《［｛([“‘".split(""));
const CLOSE_PUNCT_SET = new Set("」』）】〕〉》］｝)]”’、。．，".split(""));
const MID_PUNCT_SET = new Set("・：；！？!?".split(""));

export function classifyChar(unit) {
  if (!unit) return "other";
  if (unit.length > 1 && /^[A-Za-z0-9.+#\-_\u2060'\u00a0,&/: ]+$/.test(unit) && /[A-Za-z0-9]/.test(unit)) {
    const clean = unit.replace(/[\u2060\u00a0 ]/g, "");
    if (!/[a-z]/.test(clean) && (clean.match(/[A-Z]/g) || []).length >= 2) {
      return unit.includes(" ") ? "latin_caps_phrase" : "latin_caps_cjk";
    }
    return "latin_run";
  }
  if (SMALL_KANA_SET.has(unit)) return "small_kana";
  if (unit === "ー" || unit === "〜" || unit === "～") return "chouon";
  if (OPEN_PUNCT_SET.has(unit)) return "punct_open";
  if (CLOSE_PUNCT_SET.has(unit)) return "punct_close";
  if (MID_PUNCT_SET.has(unit)) return "punct_mid";
  const cp = unit.codePointAt(0) || 0;
  if (cp >= 0x3040 && cp <= 0x309f) return "hiragana";
  if (cp >= 0x30a0 && cp <= 0x30ff) return "katakana";
  if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0xf900 && cp <= 0xfaff) || unit === "々") {
    return "kanji";
  }
  if (cp >= 0x41 && cp <= 0x5a) return "latin_upper";
  if (cp >= 0x61 && cp <= 0x7a) return "latin_lower";
  if ((cp >= 0x30 && cp <= 0x39) || (cp >= 0xff10 && cp <= 0xff19)) return "digit";
  if (/^\s+$/.test(unit)) return "space";
  return "other";
}

/**
 * Tokenize text into optical units:
 *   - Contiguous multi-word Western phrases (`WAVE HIGH LT Official Typography`, `The Art of Typography`,
 *     `Next.js\u00a015`) stay TOGETHER as a single unbroken unit so:
 *       1) Inter-word spaces render in the Latin font (never CJK fallback space),
 *       2) Cap height stays 100% uniform across `WAVE HIGH LT` and `Official Typography`, and
 *       3) HarfBuzz GPOS `kern` and `liga` (`ffi`, `fl`) remain 100% intact across the entire phrase!
 *   - Standalone 2-5 letter ALL CAPS embedded between CJK characters (`AI時代のUI`) become `latin_caps_cjk`.
 *   - Japanese characters split into Unicode grapheme clusters (`葛\u{E0100}`, `が`, `っ`).
 */
export function tokenizeOpticalUnits(rawText, { fontFamily = "", direction = "horizontal" } = {}) {
  const norm = normalizeJapaneseKana(rawText).replace(
    /\b([A-Za-z][A-Za-z0-9.+#\-_]*)\s+(\d+(?:\.\d+)*)(?![0-9])/g,
    "$1\u00a0$2"
  );
  if (!norm) return [];
  if (isCursiveFontFamily(fontFamily)) return [norm];

  // Match contiguous Western words, multi-word Western phrases, and (in vertical mode) double !?/!! tcy pairs
  const phraseRe =
    direction === "vertical"
      ? /([!?！？]{2}|[A-Za-z][A-Za-z0-9.+#\-_\u2060'\u00a0,&/:]*(?: +[A-Za-z0-9&][A-Za-z0-9.+#\-_\u2060'\u00a0,&/:]*)*|[0-9]+(?:\.[0-9]+)*%?)/g
      : /([A-Za-z][A-Za-z0-9.+#\-_\u2060'\u00a0,&/:]*(?: +[A-Za-z0-9&][A-Za-z0-9.+#\-_\u2060'\u00a0,&/:]*)*|[0-9]+(?:\.[0-9]+)*%?)/g;
  const parts = norm.split(phraseRe);
  const units = [];

  for (const part of parts) {
    if (!part) continue;
    if (/^[A-Za-z0-9]/.test(part) || (direction === "vertical" && /^[!?！？]{2}$/.test(part))) {
      units.push(part);
    } else {
      for (const g of splitGraphemes(part)) {
        units.push(g);
      }
    }
  }
  return units;
}

export function computeContextualTrackingOffset({
  fontSizePx = 16,
  fontWeight = 400,
  darkMode = false,
  tone = "neutral",
} = {}) {
  let sizeOff = 0;
  if (fontSizePx > 36) {
    sizeOff = -Math.min(0.01, Math.log2(fontSizePx / 36) * 0.008);
  } else if (fontSizePx < 14) {
    sizeOff = Math.min(0.02, ((14 - fontSizePx) / 6) * 0.02);
  }
  let weightOff = 0;
  if (fontWeight >= 700) {
    weightOff = Math.min(0.014, ((fontWeight - 600) / 300) * 0.014);
  }
  const darkOff = darkMode ? 0.018 : 0;
  let toneOff = 0;
  if (tone === "tight") toneOff = -0.015;
  else if (tone === "airy") toneOff = 0.028;
  else if (typeof tone === "number") toneOff = tone;

  return Number((sizeOff + weightOff + darkOff + toneOff).toFixed(4));
}

// ---------------------------------------------------------------------------
// 1. DOM-Attached `<canvas>` Probe & HT Letterspacer 2D Polygon Engine
// ---------------------------------------------------------------------------

const _GLYPH_CACHE = new Map();
const _GPOS_CACHE = new Map();
let _SHARED_CANVAS = null;
let _SHARED_CTX = null;
const S = 120;
const CW = 320;
const CH = 220;
const OX = 52;
const BASE_Y = 152;

function getAttachedCanvasCtx() {
  if (typeof document === "undefined") return null;
  if (!_SHARED_CANVAS || !_SHARED_CANVAS.isConnected) {
    _SHARED_CANVAS = document.createElement("canvas");
    _SHARED_CANVAS.width = CW;
    _SHARED_CANVAS.height = CH;
    _SHARED_CANVAS.setAttribute("aria-hidden", "true");
    _SHARED_CANVAS.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;visibility:hidden;pointer-events:none;";
    const host = document.body || document.documentElement;
    if (host) host.appendChild(_SHARED_CANVAS);
    _SHARED_CTX = _SHARED_CANVAS.getContext("2d", { willReadFrequently: true });
  }
  return { canvas: _SHARED_CANVAS, ctx: _SHARED_CTX };
}

function resolveCanvasFont(fontSpec) {
  if (!fontSpec || typeof document === "undefined" || !String(fontSpec).includes("var(")) {
    return fontSpec || "sans-serif";
  }
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;left:-9999px;visibility:hidden;pointer-events:none;";
  probe.style.fontFamily = fontSpec;
  const host = document.body || document.documentElement;
  host.appendChild(probe);
  const resolved = getComputedStyle(probe).fontFamily || "sans-serif";
  probe.remove();
  return resolved;
}

/**
 * Detect whether a Latin font family ships an active OpenType GPOS `kern` table.
 * (Adobe Garamond Pro, Geist, Inter, Georgia, Helvetica all return `true`.)
 */
export function hasNativeLatinGposKern(fontFamily, fontWeight = 600) {
  const env = getAttachedCanvasCtx();
  if (!env) return true;
  const resolved = resolveCanvasFont(fontFamily);
  const key = `${fontWeight}|${resolved}`;
  if (_GPOS_CACHE.has(key)) return _GPOS_CACHE.get(key);

  const { canvas, ctx } = env;
  canvas.style.fontFeatureSettings = '"kern" 1, "liga" 1';
  ctx.font = `${fontWeight} 100px ${resolved}`;
  let maxDelta = 0;
  for (const [a, b] of [
    ["V", "A"],
    ["W", "A"],
    ["L", "T"],
    ["T", "o"],
    ["T", "y"],
  ]) {
    ctx.fontKerning = "none";
    const w0 = ctx.measureText(a).width + ctx.measureText(b).width;
    ctx.fontKerning = "normal";
    const w1 = ctx.measureText(a + b).width;
    const d = Math.abs(w1 - w0) / 100;
    if (d > maxDelta) maxDelta = d;
  }
  const hasKern = maxDelta >= 0.012;
  _GPOS_CACHE.set(key, hasKern);
  return hasKern;
}

function rasterizeGlyphScanlines(unit, fontCss, featureSettings) {
  const cacheKey = `raw|${fontCss}|${featureSettings}|${unit}`;
  if (_GLYPH_CACHE.has(cacheKey)) return _GLYPH_CACHE.get(cacheKey);

  const env = getAttachedCanvasCtx();
  if (!env) return null;
  const { canvas, ctx } = env;

  canvas.style.fontFeatureSettings = featureSettings;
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
  const colTop = new Float32Array(CW).fill(1e6);
  const colBot = new Float32Array(CW).fill(-1e6);
  let yMin = CH;
  let yMax = -1;
  let xMinPx = CW;
  let xMaxPx = -1;
  let lFull = 1e6;
  let rFull = -1e6;
  const counters = [];

  for (let y = 0; y < CH; y++) {
    const row = y * CW * 4;
    let lx = -1;
    let rx = -1;
    let prevInk = false;
    let segEnd = -1;
    let maxRunGap = 0;
    for (let x = 0; x < CW; x++) {
      const ink = img[row + x * 4 + 3] > 42;
      if (ink) {
        if (lx < 0) lx = x;
        rx = x;
        if (y < colTop[x]) colTop[x] = y;
        if (y > colBot[x]) colBot[x] = y;
        if (x < xMinPx) xMinPx = x;
        if (x > xMaxPx) xMaxPx = x;
        if (!prevInk && segEnd >= 0) {
          const g = (x - segEnd) / S;
          if (g > maxRunGap) maxRunGap = g;
        }
        prevInk = true;
      } else if (prevInk) {
        segEnd = x;
        prevInk = false;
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
      if (maxRunGap > 0.03) counters.push(maxRunGap);
    }
  }

  if (yMax < yMin) {
    const emptyRes = {
      unit,
      adv: Math.max(0.25, adv),
      lFull: 0,
      rFull: Math.max(0.25, adv),
      lsb: 0.12,
      rsb: 0.12,
      bodySpan: 0,
      vSpan: 0,
      internalCounter: 0.12,
      yMin: BASE_Y - 60,
      yMax: BASE_Y,
      xMinPx: OX,
      xMaxPx: OX + 30,
      fullL,
      fullR,
      colTop,
      colBot,
      empty: true,
    };
    _GLYPH_CACHE.set(cacheKey, emptyRes);
    return emptyRes;
  }

  counters.sort((a, b) => a - b);
  const internalCounter = counters.length ? counters[Math.floor(counters.length * 0.55)] : 0.12;
  const raw = {
    unit,
    adv,
    lFull,
    rFull,
    lsb: lFull,
    rsb: adv - rFull,
    bodySpan: rFull - lFull,
    vSpan: (yMax - yMin + 1) / S,
    internalCounter,
    yMin,
    yMax,
    xMinPx,
    xMaxPx,
    fullL,
    fullR,
    colTop,
    colBot,
    empty: false,
  };
  _GLYPH_CACHE.set(cacheKey, raw);
  return raw;
}

/**
 * Compute HT Letterspacer (`htls/engine.py`) zone-clipped, depth-clamped (`depthRatio`),
 * `45°` diagonized effective sidebearings (`effLead`, `effTrail`) on a rasterized glyph.
 */
function computeHTLSMargins(raw, zTop, zBot, depthRatio = 0.18, scale = 1.0) {
  if (!raw || raw.empty) {
    return {
      effLead: 0.14 * scale,
      effTrail: 0.14 * scale,
      lsb: 0.12 * scale,
      rsb: 0.12 * scale,
      bodySpan: 0,
      internalCounter: 0.12 * scale,
      adv: (raw ? raw.adv : 0.25) * scale,
      raw,
      scale,
    };
  }
  const z0 = Math.max(0, Math.min(CH - 1, zTop));
  const z1 = Math.max(z0, Math.min(CH - 1, zBot));

  let lExt = 1e6;
  let rExt = -1e6;
  for (let y = z0; y <= z1; y++) {
    if (raw.fullL[y] < lExt) lExt = raw.fullL[y];
    if (raw.fullR[y] > rExt) rExt = raw.fullR[y];
  }
  if (lExt > 1e5) {
    lExt = raw.lFull;
    rExt = raw.rFull;
  }

  const zoneH = Math.max(0.25, (z1 - z0) / S);
  const depth = zoneH * depthRatio;
  const maxDL = lExt + depth;
  const minDR = rExt - depth;
  const n = z1 - z0 + 1;
  const mL = new Float32Array(n);
  const mR = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const y = z0 + i;
    mL[i] = Math.min(raw.fullL[y], maxDL);
    mR[i] = Math.max(raw.fullR[y], minDR);
  }

  // HTLetterspacer `diagonize`: close open counters at 45 degrees (1px horizontal per 1px vertical)
  const stepEm = 1 / S;
  for (let i = 0; i < n - 1; i++) {
    if (mL[i + 1] - mL[i] > stepEm) mL[i + 1] = mL[i] + stepEm;
    if (mR[i + 1] - mR[i] < -stepEm) mR[i + 1] = mR[i] - stepEm;
  }
  for (let i = n - 2; i >= 0; i--) {
    if (mL[i] - mL[i + 1] > stepEm) mL[i] = mL[i + 1] + stepEm;
    if (mR[i] - mR[i + 1] < -stepEm) mR[i] = mR[i + 1] - stepEm;
  }

  let sumCavL = 0;
  let sumCavR = 0;
  for (let i = 0; i < n; i++) {
    sumCavL += Math.max(0, mL[i] - lExt);
    sumCavR += Math.max(0, rExt - mR[i]);
  }
  const cavL = sumCavL / n;
  const cavR = sumCavR / n;

  // HTLetterspacer `distanceL / distanceR`: subtract out-of-zone overhang protrusion
  const distL = Math.max(0, lExt - raw.lFull);
  const distR = Math.max(0, raw.rFull - rExt);

  const effLead = (lExt - distL + cavL) * scale;
  const effTrail = (raw.adv - rExt - distR + cavR) * scale;

  return {
    effLead,
    effTrail,
    lsb: raw.lsb * scale,
    rsb: raw.rsb * scale,
    bodySpan: raw.bodySpan * scale,
    internalCounter: raw.internalCounter * scale,
    adv: raw.adv * scale,
    raw,
    scale,
  };
}

function getJpReferenceMetrics(jpFontCss, jpFeatures) {
  const key = `jpref|${jpFontCss}|${jpFeatures}`;
  if (_GLYPH_CACHE.has(key)) return _GLYPH_CACHE.get(key);

  const r1 = rasterizeGlyphScanlines("国", jpFontCss, jpFeatures);
  const r2 = rasterizeGlyphScanlines("東", jpFontCss, jpFeatures);
  if (!r1 || !r2) {
    return { zTop: BASE_Y - 96, zBot: BASE_Y + 8, refCh: 0.19 };
  }
  const rawTop = Math.round((r1.yMin + r2.yMin) / 2);
  const rawBot = Math.round((r1.yMax + r2.yMax) / 2);
  const trim = Math.round((rawBot - rawTop) * 0.06);
  const zTop = rawTop + trim;
  const zBot = rawBot - trim;

  const m1 = computeHTLSMargins(r1, zTop, zBot, 0.18, 1.0);
  const m2 = computeHTLSMargins(r2, zTop, zBot, 0.18, 1.0);
  const refCh = 0.5 * (m1.effTrail + m2.effLead + (m2.effTrail + m1.effLead));
  const res = { zTop, zBot, refCh };
  _GLYPH_CACHE.set(key, res);
  return res;
}

function minScanlineClearanceEm(m1, m2) {
  const r1 = m1.raw;
  const r2 = m2.raw;
  if (!r1 || !r2 || r1.empty || r2.empty) return m1.rsb + m2.lsb;
  let minCl = 1e6;
  // Map y scanlines if scales differ slightly (e.g. Wao boundary)
  for (let y = 0; y < CH; y++) {
    if (r1.fullR[y] > -1e5) {
      const y2 = m2.scale === m1.scale ? y : Math.round(BASE_Y - (BASE_Y - y) / (m2.scale / m1.scale));
      if (y2 >= 0 && y2 < CH && r2.fullL[y2] < 1e5) {
        const cl = (r1.adv - r1.fullR[y]) * m1.scale + r2.fullL[y2] * m2.scale;
        if (cl < minCl) minCl = cl;
      }
    }
  }
  return minCl > 1e5 ? m1.rsb + m2.lsb : minCl;
}

/**
 * Emergency BubbleKern / HTLetterspacer overhang kerning ONLY for broken/free ALL CAPS fonts
 * that lack native OpenType GPOS kerning (`hasNativeLatinGposKern === false`).
 */
function solveFallbackCapsOverhang(capsWord, latFontCss, capsTracking = 0.055) {
  const chars = Array.from(capsWord);
  if (chars.length <= 1) return chars.map((c) => ({ char: c, trackingEm: 0 }));

  const feat = '"kern" 0';
  const refH = rasterizeGlyphScanlines("H", latFontCss, feat);
  const zTop = refH ? refH.yMin + 2 : BASE_Y - 84;
  const zBot = refH ? refH.yMax - 2 : BASE_Y;
  const ms = chars.map((ch) => computeHTLSMargins(rasterizeGlyphScanlines(ch, latFontCss, feat), zTop, zBot, 0.15, 1.0));
  const mH = computeHTLSMargins(refH, zTop, zBot, 0.15, 1.0);
  const targetCapW = mH.effTrail + mH.effLead + capsTracking;

  return chars.map((ch, idx) => {
    if (idx === chars.length - 1) return { char: ch, trackingEm: 0 };
    const a = ms[idx];
    const b = ms[idx + 1];
    const minCl = minScanlineClearanceEm(a, b);
    const bGap = a.rsb + b.lsb;
    const interlock = Math.max(0, minCl - bGap);
    const w0 = a.effTrail + b.effLead - interlock * 0.45;
    // Only tuck genuine diagonal/crossbar overhangs (`WA`, `AV`, `LT`), otherwise apply uniform capsTracking
    const rawDelta = interlock > 0.08 ? Math.max(-0.08, Math.min(capsTracking, targetCapW - w0)) : capsTracking;
    return { char: ch, trackingEm: Number(rawDelta.toFixed(4)) };
  });
}

/**
 * Solve optical letter-spacing across a string using:
 *   - Unbroken Native Metrics + GPOS `kern`/`liga` on Latin words (`Official`, `Typography`, `WAVE`)
 *   - HT Letterspacer 2D Polygon + BubbleKern Zero-Zone + iKern Triad Equilibrium on Japanese & Wao boundaries
 */
export function solveCanvasOpticalKerning(rawText, options = {}) {
  const {
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "sans-serif",
    latinFontFamily = "",
    latinScale = 1,
    paltActive = true,
  } = options;

  if (isCursiveFontFamily(fontFamily)) {
    return [{ char: normalizeJapaneseKana(rawText), kind: "cursive_locked", trackingEm: 0, measured: true }];
  }

  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction: "horizontal" });
  if (units.length === 0) return [];

  const env = getAttachedCanvasCtx();
  if (!env) {
    return solveOpticalKerning(rawText, { ...options, preferCanvas: false });
  }

  const resolvedJp = resolveCanvasFont(fontFamily);
  const resolvedLat = resolveCanvasFont(latinFontFamily || fontFamily);
  const jpFontCss = `${fontWeight} ${S}px ${resolvedJp}`;
  const latFontCss = `${fontWeight} ${S}px ${resolvedLat}`;
  const jpFeatures = paltActive ? '"palt" 1, "kern" 1' : '"palt" 0, "kern" 1';
  const latFeatures = '"kern" 1, "liga" 1, "calt" 1';
  const nativeLatKern = hasNativeLatinGposKern(resolvedLat, fontWeight);

  const jpRef = getJpReferenceMetrics(jpFontCss, jpFeatures);
  const ctxOff = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  const kinds = units.map((u) => classifyChar(u));
  const hasAnyCjk = kinds.some((k) =>
    ["kanji", "hiragana", "katakana", "small_kana", "chouon", "punct_open", "punct_close", "punct_mid"].includes(k)
  );
  const effectiveLatScale = hasAnyCjk ? latinScale : 1.0;
  const effectiveCapsScale = hasAnyCjk ? (options.capsScale || Math.min(1.0, latinScale * 0.95)) : 1.0;

  const margins = units.map((u, idx) => {
    const k = kinds[idx];
    const isLat = k.startsWith("latin") || k === "digit";
    if (isLat) {
      const unitScale = k === "latin_caps_cjk" ? effectiveCapsScale : effectiveLatScale;
      const gList = splitGraphemes(u.replace(/\u2060/g, ""));
      const firstCh = gList[0] || u[0];
      const lastCh = gList[gList.length - 1] || u[u.length - 1];
      const rawFirst = rasterizeGlyphScanlines(firstCh, latFontCss, latFeatures);
      const rawLast = firstCh === lastCh ? rawFirst : rasterizeGlyphScanlines(lastCh, latFontCss, latFeatures);
      const mFirst = computeHTLSMargins(rawFirst, jpRef.zTop, jpRef.zBot, 0.15, unitScale);
      const mLast = firstCh === lastCh ? mFirst : computeHTLSMargins(rawLast, jpRef.zTop, jpRef.zBot, 0.15, unitScale);
      return {
        ...mFirst,
        effTrail: mLast.effTrail,
        rsb: mLast.rsb,
        lastRaw: rawLast,
      };
    }
    const rawG = rasterizeGlyphScanlines(u, jpFontCss, jpFeatures);
    return computeHTLSMargins(rawG, jpRef.zTop, jpRef.zBot, 0.18, 1.0);
  });

  const nPairs = Math.max(0, units.length - 1);
  const w0Arr = new Float64Array(nPairs);
  const targetArr = new Float64Array(nPairs);
  const floorArr = new Float64Array(nPairs);
  const ceilArr = new Float64Array(nPairs);
  const lockArr = new Uint8Array(nPairs);

  const isCjkContent = (k) =>
    k === "kanji" || k === "hiragana" || k === "katakana" || k === "small_kana" || k === "chouon";

  for (let i = 0; i < nPairs; i++) {
    const u1 = units[i];
    const u2 = units[i + 1];
    const k1 = kinds[i];
    const k2 = kinds[i + 1];
    const m1 = margins[i];
    const m2 = margins[i + 1];

    // Symmetric JLReq half-width Nakaguro (`・`): restore balanced ~0.25em (`二分` 0.50em body) optical cushion on both sides
    // when `"palt" 1` over-trims `・` down to ~0.29em, or gently trim fullwidth `・` when `palt=0`.
    if ((u1 === "・" && k2 !== "space" && !k2.startsWith("punct_")) || (u2 === "・" && k1 !== "space" && !k1.startsWith("punct_"))) {
      const bGapDot = m1.rsb + m2.lsb;
      const tgtDot = 0.245 + ctxOff * 0.5;
      lockArr[i] = 1;
      w0Arr[i] = bGapDot;
      targetArr[i] = tgtDot;
      floorArr[i] = -0.10;
      ceilArr[i] = 0.16;
      continue;
    }

    // Spaces & other brackets/punctuation: lock at 0em (`text-spacing-trim: trim-start` & word-space handle these)
    if (
      k1 === "space" ||
      k2 === "space" ||
      k1.startsWith("punct_") ||
      k2.startsWith("punct_") ||
      k1 === "other" ||
      k2 === "other"
    ) {
      lockArr[i] = 1;
      w0Arr[i] = m1.effTrail + m2.effLead;
      targetArr[i] = w0Arr[i];
      floorArr[i] = 0;
      ceilArr[i] = 0;
      continue;
    }

    // Latin <-> Latin (contiguous words already grouped; adjacent distinct units stay locked)
    const lat1 = k1.startsWith("latin") || k1 === "digit";
    const lat2 = k2.startsWith("latin") || k2 === "digit";
    if (lat1 && lat2) {
      lockArr[i] = 1;
      w0Arr[i] = m1.effTrail + m2.effLead;
      targetArr[i] = w0Arr[i];
      floorArr[i] = 0;
      ceilArr[i] = 0;
      continue;
    }

    // Symmetric Wao boundary (`CJK <-> Latin/Digit`):
    // `.ed-optical` disables browser `text-autospace` (which otherwise breaks asymmetrically across `<wbr>`),
    // and solves exact left/right boundary ink-gap (`~0.180em` JLReq quarter-em feel for words/acronyms, `~0.125em` for digits).
    if (lat1 !== lat2) {
      const bGapWao = m1.rsb + m2.lsb;
      const isDigitBoundary = k1 === "digit" || k2 === "digit";
      const tgtWao = (isDigitBoundary ? 0.125 : 0.18) + ctxOff * 0.5;
      lockArr[i] = 1;
      w0Arr[i] = bGapWao;
      targetArr[i] = tgtWao;
      floorArr[i] = -0.02;
      ceilArr[i] = 0.18;
      continue;
    }

    // Pure CJK pair (`kanji`, `hiragana`, `katakana`, `small_kana`, `chouon`)
    const minCl = minScanlineClearanceEm(m1, m2);
    const bGap = m1.rsb + m2.lsb;
    const interlock = Math.max(0, minCl - bGap);
    const w0 = m1.effTrail + m2.effLead - interlock * 0.35;
    w0Arr[i] = w0;

    // BubbleKern Zero-Kern Zone (Omagari; W3C JLReq):
    // Standard full-body Kanji + Kanji pairs preserve the font designer's uniform em-grid rhythm (`0em` unless `tight` or dark/airy).
    if (k1 === "kanji" && k2 === "kanji" && minCl >= 0.045) {
      const kkOff = tone === "tight" ? ctxOff * 0.6 : Math.max(0, ctxOff * 0.6);
      lockArr[i] = 1;
      targetArr[i] = w0 + kkOff;
      floorArr[i] = Math.min(0, kkOff);
      ceilArr[i] = Math.max(0, ctxOff * 0.8);
      continue;
    }

    // Target HTLS white channel by structural category & Gestalt internal counter
    let tgt = jpRef.refCh + ctxOff;
    if (k1 === "small_kana" || k2 === "small_kana" || k1 === "chouon" || k2 === "chouon") {
      // Small kana (`っ,ゃ,ゅ,ょ`) & chouon (`ー`) group closer to host kana while keeping calm breathing room
      tgt = jpRef.refCh * 1.24 + ctxOff;
    } else if (k1 !== "kanji" || k2 !== "kanji") {
      // Open Kana + Kana or Kana + Kanji: preserve airy breathing room proportional to internal counter
      const meanCnt = 0.5 * (m1.internalCounter + m2.internalCounter);
      tgt = Math.max(jpRef.refCh * 1.46, Math.min(jpRef.refCh * 1.68, meanCnt * 0.94)) + ctxOff;
    }
    targetArr[i] = tgt;

    // iKern Proximity Subsystem: non-collision & anti-crowding floor scaled to font's own `refCh`
    let minAllowedDelta = Math.max(-0.135, 0.09 - minCl);
    // Prevent full-height narrow open kana (`と`, `し`, `ら`, `い`, NOT half-height `small_kana`) from slamming into walls
    const isSmallPair = k1 === "small_kana" || k2 === "small_kana" || k1 === "chouon" || k2 === "chouon";
    const narrow1 = !isSmallPair && m1.bodySpan > 0 && m1.bodySpan < 0.78;
    const narrow2 = !isSmallPair && m2.bodySpan > 0 && m2.bodySpan < 0.78;
    if ((narrow1 && m2.bodySpan >= 0.88) || (narrow2 && m1.bodySpan >= 0.88) || (narrow1 && narrow2)) {
      const reqBGap = jpRef.refCh * (u1 === u2 ? 0.88 : 0.80);
      minAllowedDelta = Math.max(minAllowedDelta, reqBGap - bGap);
    }
    floorArr[i] = Math.min(0.065, minAllowedDelta);
    ceilArr[i] = 0.075;
  }

  // Initial pair deltas (calm 0.66 gain avoids over-squeezing already proportional `palt` kana)
  const delta = new Float64Array(nPairs);
  for (let i = 0; i < nPairs; i++) {
    if (lockArr[i]) {
      delta[i] = Number(Math.max(floorArr[i], Math.min(ceilArr[i], targetArr[i] - w0Arr[i])).toFixed(4));
    } else {
      const raw = (targetArr[i] - w0Arr[i]) * 0.66;
      delta[i] = Math.max(floorArr[i], Math.min(ceilArr[i], raw));
    }
  }

  // Coupled 3-Character Equilibrium Pass (iKern Readability / Ch 2-6: 8 Jacobi iterations)
  for (let iter = 0; iter < 8; iter++) {
    const next = new Float64Array(delta);
    for (let i = 0; i < nPairs; i++) {
      if (lockArr[i]) continue;
      let pull = 0;
      let weight = 0;
      if (i > 0 && isCjkContent(kinds[i - 1]) && isCjkContent(kinds[i]) && isCjkContent(kinds[i + 1])) {
        const wLeft = w0Arr[i - 1] + delta[i - 1];
        const desired = (wLeft / Math.max(0.1, targetArr[i - 1])) * targetArr[i] - w0Arr[i];
        pull += desired;
        weight += 1;
      }
      if (i + 1 < nPairs && isCjkContent(kinds[i]) && isCjkContent(kinds[i + 1]) && isCjkContent(kinds[i + 2])) {
        const wRight = w0Arr[i + 1] + delta[i + 1];
        const desired = (wRight / Math.max(0.1, targetArr[i + 1])) * targetArr[i] - w0Arr[i];
        pull += desired;
        weight += 1;
      }
      if (weight > 0) {
        const eqDelta = pull / weight;
        const blended = 0.72 * (targetArr[i] - w0Arr[i]) * 0.68 + 0.28 * eqDelta;
        next[i] = Math.max(floorArr[i], Math.min(ceilArr[i], blended));
      }
    }
    delta.set(next);
  }

  return units.map((u, idx) => {
    const k = kinds[idx];
    const tr = idx < nPairs ? Number(delta[idx].toFixed(4)) : 0;
    const effectiveKind = k === "latin_caps_cjk" && !hasAnyCjk ? "latin_caps_phrase" : k;
    if ((effectiveKind === "latin_caps_cjk" || effectiveKind === "latin_caps_phrase") && !nativeLatKern && !u.includes(" ")) {
      return {
        char: u,
        kind: effectiveKind,
        trackingEm: tr,
        measured: true,
        fallbackCaps: solveFallbackCapsOverhang(u, latFontCss, 0.042),
      };
    }
    return {
      char: u,
      kind: effectiveKind,
      trackingEm: Math.abs(tr) >= 0.004 ? tr : 0,
      measured: true,
    };
  });
}

export const measureCanvasOpticalKerning = solveCanvasOpticalKerning;

const VERTICAL_TCY_UNIT_RE = /^(?:[0-9]{1,2}|[A-Z]{2}|[!?！？]{2}|[%％])$/;
let _V_PROBE_EL = null;
const _V_ADV_CACHE = new Map();

function measureVerticalDomAdvanceEm(unit, fontFamily, fontWeight, featureSettings, isTcy = false) {
  if (typeof document === "undefined") return 1.0;
  const key = `${fontWeight}|${fontFamily}|${featureSettings}|${isTcy ? "tcy" : "n"}|${unit}`;
  if (_V_ADV_CACHE.has(key)) return _V_ADV_CACHE.get(key);
  if (!_V_PROBE_EL || !_V_PROBE_EL.isConnected) {
    _V_PROBE_EL = document.createElement("div");
    _V_PROBE_EL.setAttribute("aria-hidden", "true");
    _V_PROBE_EL.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;writing-mode:vertical-rl;text-orientation:mixed;font-size:100px;line-height:1;white-space:nowrap;visibility:hidden;pointer-events:none;";
    (document.body || document.documentElement).appendChild(_V_PROBE_EL);
  }
  _V_PROBE_EL.style.fontFamily = fontFamily;
  _V_PROBE_EL.style.fontWeight = String(fontWeight);
  _V_PROBE_EL.style.fontFeatureSettings = featureSettings;
  if (isTcy) {
    _V_PROBE_EL.innerHTML = `<span style="text-combine-upright:all;-webkit-text-combine:horizontal;"></span>`;
    _V_PROBE_EL.firstChild.textContent = unit;
  } else {
    _V_PROBE_EL.textContent = unit;
  }
  const hEm = (_V_PROBE_EL.getBoundingClientRect().height || 100) / 100;
  _V_ADV_CACHE.set(key, hEm);
  return hEm;
}

function computeVerticalHTLSMargins(raw, x0, x1, vAdv, refEmTop, refEmBot, depthRatio = 0.18, isRotatedChouon = false) {
  if (!raw || raw.empty) {
    return { effTop: 0.14, effBot: 0.14, tsb: 0.12, bsb: 0.12, vSpan: 0.72, vAdv };
  }
  if (isRotatedChouon) {
    // OpenType `vert` rotates `ー`, `〜`, `～` 90° clockwise: horizontal bodySpan becomes vertical ink span!
    const vSpan = Math.min(vAdv, raw.bodySpan);
    const freeV = Math.max(0.02, vAdv - vSpan);
    const tsb = freeV * 0.5;
    const bsb = freeV * 0.5;
    return { effTop: tsb + 0.02, effBot: bsb + 0.02, tsb, bsb, vSpan, vAdv };
  }
  const c0 = Math.max(0, Math.min(CW - 1, x0));
  const c1 = Math.max(c0, Math.min(CW - 1, x1));
  let tExt = 1e6;
  let bExt = -1e6;
  for (let x = c0; x <= c1; x++) {
    if (raw.colTop[x] < tExt) tExt = raw.colTop[x];
    if (raw.colBot[x] > bExt) bExt = raw.colBot[x];
  }
  if (tExt > 1e5) {
    tExt = raw.yMin;
    bExt = raw.yMax;
  }
  const zoneW = Math.max(0.25, (c1 - c0) / S);
  const depthPx = zoneW * depthRatio * S;
  const n = c1 - c0 + 1;
  const mT = new Float32Array(n);
  const mB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = c0 + i;
    mT[i] = Math.min(raw.colTop[x], tExt + depthPx);
    mB[i] = Math.max(raw.colBot[x], bExt - depthPx);
  }
  // 45° diagonize along horizontal columns (1px vertical per 1px horizontal)
  for (let i = 0; i < n - 1; i++) {
    if (mT[i + 1] - mT[i] > 1) mT[i + 1] = mT[i] + 1;
    if (mB[i + 1] - mB[i] < -1) mB[i + 1] = mB[i] - 1;
  }
  for (let i = n - 2; i >= 0; i--) {
    if (mT[i] - mT[i + 1] > 1) mT[i] = mT[i + 1] + 1;
    if (mB[i] - mB[i + 1] < -1) mB[i] = mB[i + 1] - 1;
  }
  let sumCavT = 0;
  let sumCavB = 0;
  for (let i = 0; i < n; i++) {
    sumCavT += Math.max(0, mT[i] - tExt);
    sumCavB += Math.max(0, bExt - mB[i]);
  }
  const cavTop = sumCavT / n / S;
  const cavBot = sumCavB / n / S;

  const vSpan = Math.min(vAdv, raw.vSpan);
  const freeV = Math.max(0.015, vAdv - vSpan);
  const rawTopGap = Math.max(0.01, (raw.yMin - refEmTop) / S);
  const rawBotGap = Math.max(0.01, (refEmBot - raw.yMax) / S);
  const tsb = freeV * (rawTopGap / (rawTopGap + rawBotGap));
  const bsb = freeV - tsb;

  return {
    effTop: tsb + cavTop,
    effBot: bsb + cavBot,
    tsb,
    bsb,
    vSpan,
    vAdv,
  };
}

/**
 * Solve true 2D Vertical (`vertical-rl`) Optical Letter-Spacing using DOM `vert`/`vkna`/`vpal` advances
 * + `<canvas>` 2D vertical HT Letterspacer scanlines (zero character-name lookup tables!).
 */
export function solveVerticalCanvasOpticalKerning(rawText, options = {}) {
  const {
    fontSizePx = 30,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "serif",
    vpalActive = true,
  } = options;

  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction: "vertical" });
  if (units.length === 0) return [];
  const env = getAttachedCanvasCtx();
  if (!env) return solveOpticalKerning(rawText, { ...options, direction: "vertical", preferCanvas: false });

  const resolvedJp = resolveCanvasFont(fontFamily);
  const jpFontCss = `${fontWeight} ${S}px ${resolvedJp}`;
  const vFeatures = vpalActive ? '"vert" 1, "vkna" 1, "vpal" 1, "kern" 1' : '"vert" 1, "vkna" 1, "kern" 1';
  const cFeatures = '"vkna" 1';
  const ctxOff = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  const r1 = rasterizeGlyphScanlines("国", jpFontCss, cFeatures);
  const r2 = rasterizeGlyphScanlines("東", jpFontCss, cFeatures);
  const rawX0 = Math.round(((r1 ? r1.xMinPx : OX + 6) + (r2 ? r2.xMinPx : OX + 6)) * 0.5);
  const rawX1 = Math.round(((r1 ? r1.xMaxPx : OX + 114) + (r2 ? r2.xMaxPx : OX + 114)) * 0.5);
  const xTrim = Math.round((rawX1 - rawX0) * 0.06);
  const x0 = rawX0 + xTrim;
  const x1 = rawX1 - xTrim;
  const refEmTop = ((r1 ? r1.yMin : BASE_Y - 102) + (r2 ? r2.yMin : BASE_Y - 102)) * 0.5 - 6;
  const refEmBot = ((r1 ? r1.yMax : BASE_Y + 12) + (r2 ? r2.yMax : BASE_Y + 12)) * 0.5 + 6;

  const vm1 = computeVerticalHTLSMargins(r1, x0, x1, 1.0, refEmTop, refEmBot, 0.18, false);
  const vm2 = computeVerticalHTLSMargins(r2, x0, x1, 1.0, refEmTop, refEmBot, 0.18, false);
  const vRefCh = 0.5 * (vm1.effBot + vm2.effTop + (vm2.effBot + vm1.effTop));

  const kinds = units.map((u) => {
    const clean = u.replace(/[\u2060\u00a0 ]/g, "");
    if (VERTICAL_TCY_UNIT_RE.test(clean) && !u.includes(" ")) return "tcy";
    return classifyChar(u);
  });

  const vMargins = units.map((u, idx) => {
    const k = kinds[idx];
    if (k === "tcy") {
      const vAdv = measureVerticalDomAdvanceEm(u.replace(/\u2060/g, ""), resolvedJp, fontWeight, vFeatures, true);
      return { effTop: 0.14, effBot: 0.14, tsb: 0.13, bsb: 0.13, vSpan: Math.max(0.68, vAdv - 0.26), vAdv };
    }
    if (k.startsWith("latin") || k === "digit") {
      return { effTop: 0.08, effBot: 0.08, tsb: 0.06, bsb: 0.06, vSpan: 0.88, vAdv: 1.0 };
    }
    const cleanU = u.replace(/\u2060/g, "");
    const vAdv = measureVerticalDomAdvanceEm(cleanU, resolvedJp, fontWeight, vFeatures, false);
    const rawG = rasterizeGlyphScanlines(cleanU, jpFontCss, cFeatures);
    return computeVerticalHTLSMargins(rawG, x0, x1, vAdv, refEmTop, refEmBot, 0.18, k === "chouon");
  });

  const nPairs = Math.max(0, units.length - 1);
  const w0Arr = new Float64Array(nPairs);
  const targetArr = new Float64Array(nPairs);
  const floorArr = new Float64Array(nPairs);
  const ceilArr = new Float64Array(nPairs);
  const lockArr = new Uint8Array(nPairs);
  const isVCjk = (k) => k === "kanji" || k === "hiragana" || k === "katakana" || k === "small_kana" || k === "chouon";

  for (let i = 0; i < nPairs; i++) {
    const u1 = units[i];
    const u2 = units[i + 1];
    const k1 = kinds[i];
    const k2 = kinds[i + 1];
    const m1 = vMargins[i];
    const m2 = vMargins[i + 1];

    // Symmetric vertical Nakaguro (`・`): gentle balanced top & bottom cushion (~0.285em) without over-pulling neighbors
    if ((u1 === "・" && k2 !== "space" && !k2.startsWith("punct_")) || (u2 === "・" && k1 !== "space" && !k1.startsWith("punct_"))) {
      const bGapDot = m1.bsb + m2.tsb;
      lockArr[i] = 1;
      w0Arr[i] = bGapDot;
      targetArr[i] = 0.285 + ctxOff * 0.5;
      floorArr[i] = -0.15;
      ceilArr[i] = 0.15;
      continue;
    }

    if (k1 === "space" || k2 === "space" || k1.startsWith("punct_") || k2.startsWith("punct_") || k1 === "other" || k2 === "other") {
      lockArr[i] = 1;
      w0Arr[i] = m1.effBot + m2.effTop;
      targetArr[i] = w0Arr[i];
      floorArr[i] = 0;
      ceilArr[i] = 0;
      continue;
    }

    // Sideways Latin/multi-digit boundary in vertical column: symmetric top & bottom Wao cushion (~0.165em)
    const sideLat1 = k1.startsWith("latin") || k1 === "digit";
    const sideLat2 = k2.startsWith("latin") || k2 === "digit";
    if (sideLat1 && sideLat2) {
      lockArr[i] = 1;
      w0Arr[i] = 0.16;
      targetArr[i] = 0.16;
      floorArr[i] = 0;
      ceilArr[i] = 0;
      continue;
    }
    if (sideLat1 !== sideLat2) {
      const bGapV = m1.bsb + m2.tsb;
      lockArr[i] = 1;
      w0Arr[i] = bGapV;
      targetArr[i] = 0.165 + ctxOff * 0.5;
      floorArr[i] = -0.02;
      ceilArr[i] = 0.14;
      continue;
    }

    // Tatechuyoko (`tcy`) <-> CJK: preserve natural 1em cell breathing room (`floor >= -0.02em` so `12月4日・第38回AI会議` never looks squeezed)
    if (k1 === "tcy" || k2 === "tcy") {
      const bGapTcy = m1.bsb + m2.tsb;
      lockArr[i] = 1;
      w0Arr[i] = bGapTcy;
      targetArr[i] = Math.max(vRefCh * 1.18, 0.215) + Math.max(0, ctxOff * 0.5);
      floorArr[i] = -0.02;
      ceilArr[i] = 0.06;
      continue;
    }

    // Vertical CJK + CJK pair
    const w0 = m1.effBot + m2.effTop;
    const bGap = m1.bsb + m2.tsb;
    w0Arr[i] = w0;

    // BubbleKern Vertical Zero-Zone: full-height Kanji + full-height Kanji (`vSpan >= 0.70` excludes flat `一,二,三`!)
    if (k1 === "kanji" && k2 === "kanji" && m1.vSpan >= 0.70 && m2.vSpan >= 0.70) {
      const vkkOff = tone === "tight" ? ctxOff * 0.5 : Math.max(0, ctxOff * 0.5);
      lockArr[i] = 1;
      targetArr[i] = w0 + vkkOff;
      floorArr[i] = Math.min(0, vkkOff);
      ceilArr[i] = Math.max(0, ctxOff * 0.7);
      continue;
    }

    // Airy vertical Japanese editorial rhythm (`vert` + `vkna`): refine gently rather than compressing the vertical grid
    let tgt = vRefCh * 1.48 + ctxOff;
    if (k1 === "small_kana" || k2 === "small_kana") {
      tgt = vRefCh * 1.28 + ctxOff;
    } else if (k1 !== "kanji" || k2 !== "kanji") {
      tgt = vRefCh * 1.62 + ctxOff;
    }
    targetArr[i] = tgt;

    // Vertical proximity floor: cap regular kana tighten at `-0.065em` (`-0.11em` for `small_kana`) so vertical headings breathe naturally
    const maxTighten = k1 === "small_kana" || k2 === "small_kana" ? -0.11 : -0.065;
    floorArr[i] = Math.min(0.05, Math.max(maxTighten, 0.115 - bGap));
    ceilArr[i] = 0.065;
  }

  const delta = new Float64Array(nPairs);
  for (let i = 0; i < nPairs; i++) {
    if (lockArr[i]) {
      delta[i] = Number(Math.max(floorArr[i], Math.min(ceilArr[i], targetArr[i] - w0Arr[i])).toFixed(4));
    } else {
      delta[i] = Math.max(floorArr[i], Math.min(ceilArr[i], (targetArr[i] - w0Arr[i]) * 0.55));
    }
  }

  // 8-iteration coupled 3-character vertical triad pass
  for (let iter = 0; iter < 8; iter++) {
    const next = new Float64Array(delta);
    for (let i = 0; i < nPairs; i++) {
      if (lockArr[i]) continue;
      let pull = 0;
      let wt = 0;
      if (i > 0 && isVCjk(kinds[i - 1]) && isVCjk(kinds[i]) && isVCjk(kinds[i + 1])) {
        pull += ((w0Arr[i - 1] + delta[i - 1]) / Math.max(0.1, targetArr[i - 1])) * targetArr[i] - w0Arr[i];
        wt += 1;
      }
      if (i + 1 < nPairs && isVCjk(kinds[i]) && isVCjk(kinds[i + 1]) && isVCjk(kinds[i + 2])) {
        pull += ((w0Arr[i + 1] + delta[i + 1]) / Math.max(0.1, targetArr[i + 1])) * targetArr[i] - w0Arr[i];
        wt += 1;
      }
      if (wt > 0) {
        const blended = 0.70 * (targetArr[i] - w0Arr[i]) * 0.58 + 0.30 * (pull / wt);
        next[i] = Math.max(floorArr[i], Math.min(ceilArr[i], blended));
      }
    }
    delta.set(next);
  }

  // Exact visual-gap equalization for vertically shallow glyphs (`vSpan < 0.45`, e.g. horizontal stroke `一`, `二`)
  // Gently centers `"一"` between its upper and lower neighbors (`-0.06em` tuck instead of `-0.14em` so `"京一美"` stays poised and airy)
  for (let m = 1; m < units.length - 1; m++) {
    if (isVCjk(kinds[m - 1]) && isVCjk(kinds[m]) && isVCjk(kinds[m + 1]) && vMargins[m].vSpan < 0.45) {
      const topRawGap = vMargins[m - 1].bsb + vMargins[m].tsb;
      const botRawGap = vMargins[m].bsb + vMargins[m + 1].tsb;
      const desiredGap = Math.max(0.38, 0.5 * (topRawGap + botRawGap) - 0.06);
      if (!lockArr[m - 1]) delta[m - 1] = Math.max(-0.07, Math.min(0.06, desiredGap - topRawGap));
      if (!lockArr[m]) delta[m] = Math.max(-0.13, Math.min(0.06, desiredGap - botRawGap));
    }
  }

  return units.map((u, idx) => {
    const tr = idx < nPairs ? Number(delta[idx].toFixed(4)) : 0;
    return {
      char: u,
      kind: kinds[idx],
      trackingEm: Math.abs(tr) >= 0.004 ? tr : 0,
      measured: true,
    };
  });
}

/**
 * Hydrate all `.ed-optical` elements inside `root` after `document.fonts.ready` (both horizontal-tb AND vertical-rl!):
 *   - Upgrades CJK `[data-ed-u]` unit spans with exact DOM-attached `<canvas>` HTLS kerning.
 *   - Leaves `.ed-latin` mixed/lowercase words 100% unbroken (preserving native GPOS `kern` & `liga`).
 *   - Leaves `.ed-caps` and `.ed-tcy` intact, applying trailing boundary cushions via `--ed-wao-right` (`margin-inline-end`).
 */
export async function hydrateOpticalElements(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return 0;
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  const nodes = root.querySelectorAll ? Array.from(root.querySelectorAll(".ed-optical")) : [];
  let updated = 0;

  for (const optEl of nodes) {
    const host = optEl.closest("h1, h2, h3, h4, h5, h6, .ed-heading, .ed-lead") || optEl.parentElement || optEl;
    const cs = getComputedStyle(host);
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const visualRoot = optEl.querySelector('[aria-hidden="true"]');
    if (!visualRoot) continue;

    const latProbe = visualRoot.querySelector(".ed-latin") || visualRoot.querySelector(".ed-caps-phrase, .ed-caps");
    const capsProbe = visualRoot.querySelector(".ed-caps");
    const latCs = latProbe ? getComputedStyle(latProbe) : cs;
    const fsPx = parseFloat(cs.fontSize) || 32;
    const latFsPx = parseFloat(latCs.fontSize) || fsPx;
    const latScale = latFsPx / fsPx;
    const capsScale = capsProbe ? (parseFloat(getComputedStyle(capsProbe).fontSize) || fsPx) / fsPx : Math.min(1.0, latScale * 0.95);
    const fw = parseInt(cs.fontWeight, 10) || 600;
    const isDark =
      host.classList.contains("ed-on-dark") || Boolean(host.closest(".dark, [data-theme='dark']"));
    const tone = host.getAttribute("data-ed-tone") || "neutral";
    const paltActive = cs.fontFeatureSettings.includes("palt");
    const vpalActive = cs.fontFeatureSettings.includes("vpal");

    const unitEls = Array.from(visualRoot.querySelectorAll("[data-ed-u]"));
    if (unitEls.length >= 2) {
      const text = unitEls.map((el) => el.textContent || "").join("");
      const solved = isVertical
        ? solveVerticalCanvasOpticalKerning(text, {
            fontSizePx: fsPx,
            fontWeight: fw,
            darkMode: isDark,
            tone,
            fontFamily: cs.fontFamily,
            vpalActive,
          })
        : solveCanvasOpticalKerning(text, {
            fontSizePx: fsPx,
            fontWeight: fw,
            darkMode: isDark,
            tone,
            fontFamily: cs.fontFamily,
            latinFontFamily: latCs.fontFamily,
            latinScale: latScale,
            capsScale,
            paltActive,
          });
      if (solved.length === unitEls.length) {
        for (let i = 0; i < solved.length; i++) {
          const el = unitEls[i];
          const s = solved[i];
          // Apply inline-end cushion via `--ed-wao-right` (`margin-inline-end`) so `.ed-latin` / `.ed-caps` / `.ed-tcy` internal spacing stays untouched!
          if (
            el.classList.contains("ed-tcy") ||
            el.classList.contains("ed-caps") ||
            el.classList.contains("ed-caps-phrase") ||
            el.classList.contains("ed-caps-optical") ||
            el.classList.contains("ed-latin")
          ) {
            if (Math.abs(s.trackingEm) >= 0.004) {
              el.style.setProperty("--ed-wao-right", `${s.trackingEm}em`);
            } else {
              el.style.removeProperty("--ed-wao-right");
            }
          } else if (Math.abs(s.trackingEm) >= 0.004) {
            el.style.letterSpacing = `${s.trackingEm}em`;
          } else {
            el.style.removeProperty("letter-spacing");
          }
        }
        optEl.setAttribute("data-ed-hydrated", isVertical ? "htls-vertical-canvas" : "htls-canvas");
        updated++;
      }
    }
  }
  return updated;
}

// ---------------------------------------------------------------------------
// 2. Zero-DOM SSR Placeholder (Used ONLY during Node SSR before hydration)
// ---------------------------------------------------------------------------

export function getGlyphOpticalProfile(ch, direction = "horizontal") {
  const kind = classifyChar(ch);
  if (direction === "vertical") {
    if (kind === "small_kana") return { kind, lead: 0.22, trail: 0.22, mass: 0.38 };
    if (kind === "kanji") return { kind, lead: 0.08, trail: 0.08, mass: 0.88 };
    return { kind, lead: 0.12, trail: 0.12, mass: 0.56 };
  }
  return { kind, lead: 0.08, trail: 0.08, mass: kind === "kanji" ? 0.86 : 0.58 };
}

export function solveOpticalKerning(rawText, options = {}) {
  if (typeof document !== "undefined" && options.preferCanvas !== false) {
    return options.direction === "vertical"
      ? solveVerticalCanvasOpticalKerning(rawText, options)
      : solveCanvasOpticalKerning(rawText, options);
  }
  const {
    direction = "horizontal",
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "",
  } = options;

  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction });
  if (units.length === 0) return [];
  const ctxOff = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  // Neutral SSR output (both horizontal & vertical): zero character-name lists;
  // Latin/Kanji untouched (`0em`), small kana gently tucked (`-0.04em`) until `<canvas>` hydration runs!
  return units.map((u, idx) => {
    const clean = u.replace(/[\u2060\u00a0 ]/g, "");
    const k1 = direction === "vertical" && VERTICAL_TCY_UNIT_RE.test(clean) && !u.includes(" ") ? "tcy" : classifyChar(u);
    if (idx === units.length - 1) return { char: u, kind: k1, trackingEm: 0, measured: false };
    const k2 = classifyChar(units[idx + 1]);
    let tr = 0;
    if (k1 === "small_kana" || k2 === "small_kana") {
      if (k1 !== "kanji" || k2 === "small_kana") tr = -0.04;
    } else if ((k1 === "hiragana" || k1 === "katakana") && (k2 === "hiragana" || k2 === "katakana" || k2 === "kanji")) {
      tr = Number(ctxOff.toFixed(4));
    }
    return { char: u, kind: k1, trackingEm: tr, measured: false };
  });
}

/**
 * Group optical units into renderable runs for HTML, React, and Rehype HAST:
 *   - Latin mixed/lowercase words -> `{ type: "latin", text }` (SINGLE unbroken `.ed-latin` span!)
 *   - ALL CAPS words -> `{ type: "caps", text }` (SINGLE unbroken `.ed-caps` span preserving GPOS `kern`!)
 *   - Vertical 1–2 digits, 2-letter acronyms & `!?`/`!!` -> `{ type: "tcy", text }`
 *   - CJK graphemes -> `{ type: "char", char, kind, trackingEm }` (`data-ed-u` addressable for hydration)
 */
export function groupOpticalRuns(kernedNodes, wbrIndices = new Set(), { direction = "horizontal" } = {}) {
  const hasAnyCjk = kernedNodes.some((n) =>
    ["kanji", "hiragana", "katakana", "small_kana", "chouon", "punct_open", "punct_close", "punct_mid", "tcy"].includes(n.kind)
  );
  const runs = [];
  for (let i = 0; i < kernedNodes.length; i++) {
    if (wbrIndices.has(i)) {
      runs.push({ type: "wbr" });
    }
    const n = kernedNodes[i];
    const clean = n.char.replace(/[\u2060\u00a0 ]/g, "");
    if (direction === "vertical" && (n.kind === "tcy" || (VERTICAL_TCY_UNIT_RE.test(clean) && !n.char.includes(" ")))) {
      runs.push({ type: "tcy", text: n.char, trackingEm: n.trackingEm || 0 });
      continue;
    }
    if (n.kind === "latin_caps_phrase" || (n.kind === "latin_caps_cjk" && !hasAnyCjk)) {
      runs.push({
        type: "caps_phrase",
        text: n.char,
        pureLatin: !hasAnyCjk,
        trackingEm: n.trackingEm || 0,
      });
      continue;
    }
    if (n.kind === "latin_caps_cjk") {
      runs.push({
        type: "caps",
        text: n.char,
        fallbackCaps: n.fallbackCaps || null,
        trackingEm: n.trackingEm || 0,
      });
      continue;
    }
    if (n.kind === "latin_run" || n.kind === "latin_upper" || n.kind === "latin_lower" || n.kind === "digit") {
      runs.push({
        type: "latin",
        text: n.char,
        pureLatin: !hasAnyCjk,
        trackingEm: n.trackingEm || 0,
      });
      continue;
    }
    runs.push({
      type: "char",
      char: n.char,
      kind: n.kind,
      trackingEm: n.trackingEm,
    });
  }
  return runs;
}

// ---------------------------------------------------------------------------
// 3. W3C JLReq Responsive Hakogumi Micro-Fitter (`追い込み / 突き出し`)
// ---------------------------------------------------------------------------

function _estimateLineNaturalEm(visStr) {
  let em = 0;
  for (const ch of visStr) {
    const cp = ch.codePointAt(0) || 0;
    if (cp < 128) em += 0.52;
    else if ("「」（）【】『』〔〕〈〉《》・：；".includes(ch)) em += 0.68;
    else if ("、。．，".includes(ch)) em += 0.92;
    else em += 1.0;
  }
  return em;
}

function _measureParagraphHakogumi(el, gSeg, range, isVertical = false) {
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (p && p.closest("pre, svg, .ed-sr-only, .sr-only")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const lines = [];
  let tNode;
  while ((tNode = walker.nextNode())) {
    const str = tNode.nodeValue || "";
    const gs = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
    let u16 = 0;
    for (const ch of gs) {
      const len16 = ch.length;
      if (ch !== "\u2060" && ch !== "\u200b" && ch !== "\r" && ch !== "\n") {
        range.setStart(tNode, u16);
        range.setEnd(tNode, u16 + len16);
        const rects = range.getClientRects();
        if (rects.length) {
          const r = rects[rects.length - 1];
          if (!((isVertical ? r.height : r.width) === 0 && /\s/.test(ch))) {
            const prev = lines[lines.length - 1];
            if (isVertical) {
              const cx = (r.left + r.right) * 0.5;
              if (!prev || Math.abs(cx - prev.cx) > fs * 0.85) {
                lines.push({ text: ch, start: r.top, end: r.bottom, cx });
              } else {
                prev.text += ch;
                prev.start = Math.min(prev.start, r.top);
                prev.end = Math.max(prev.end, r.bottom);
              }
            } else if (!prev || Math.abs(r.top - prev.top) > Math.max(4, prev.height * 0.45)) {
              lines.push({ text: ch, start: r.left, end: r.right, top: r.top, height: r.height || fs });
            } else {
              prev.text += ch;
              prev.start = Math.min(prev.start, r.left);
              prev.end = Math.max(prev.end, r.right);
            }
          }
        }
      }
      u16 += len16;
    }
  }

  const visLines = lines
    .map((l) => ({ ...l, vis: l.text.replace(/[\s\u200b\u2060]+/g, ""), spanPx: l.end - l.start }))
    .filter((l) => l.vis.length > 0);
  if (visLines.length < 2) return { maxStretch: 0, lastCoreLen: 99, lineCount: visLines.length };

  let maxStretch = 0;
  let minExtra = 0;
  for (let i = 0; i < visLines.length - 1; i++) {
    const ln = visLines[i];
    if (ln.vis.length >= 8) {
      const natPx = _estimateLineNaturalEm(ln.vis) * fs + ln.vis.length * lsPx;
      const extraEm = (ln.spanPx - natPx) / Math.max(1, ln.vis.length - 1) / fs;
      if (extraEm > maxStretch) maxStretch = extraEm;
      if (extraEm < minExtra) minExtra = extraEm;
    }
  }
  const lastVis = visLines[visLines.length - 1].vis;
  const lastCore = lastVis.replace(
    /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g,
    ""
  );
  return { maxStretch, minExtra, lastCoreLen: lastCore.length, lineCount: visLines.length };
}

/**
 * W3C JLReq-compliant responsive Hakogumi micro-fitter (both horizontal-tb AND vertical-rl!):
 * Capped at crowding-safe `-0.038em .. +0.042em` on CJK inter-character spacing while `.ed-latin`
 * and `.ed-tcy` remain strictly locked at `0em` (JLReq §3.2.6: never expand inside Western words).
 */
export function fitProseParagraphs(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return 0;
  const sel = ".ed-prose, .ed-container p, .ed-container li, .ed-container dd, .ed-container blockquote";
  const blocks = root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
  if (!blocks.length) return 0;

  const range = document.createRange();
  const candidates = [-0.008, -0.016, -0.024, -0.032, -0.038, 0.012, 0.022, 0.032, 0.042];
  let adjusted = 0;

  for (const el of blocks) {
    if (el.closest("pre, code, svg, .not-prose")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.textAlign !== "justify") continue;
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const rect = el.getBoundingClientRect();
    const dim = Math.round(isVertical ? rect.height : rect.width);
    if (dim < 120) continue;
    if (el._edFitDim === dim) continue;

    el.style.removeProperty("--ed-fit-offset");
    const base = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
    if (base.lineCount < 2 || (base.maxStretch <= 0.165 && base.minExtra >= -0.025 && base.lastCoreLen > 3)) {
      el._edFitDim = dim;
      continue;
    }

    const scoreOf = (m, delta) =>
      Math.max(0, m.maxStretch - 0.15) * 25 +
      Math.max(0, -0.02 - m.minExtra) * 45 +
      m.maxStretch +
      (m.lastCoreLen > 0 && m.lastCoreLen <= 3 ? (4 - m.lastCoreLen) * 6 : 0) +
      Math.abs(delta) * 0.9;

    let bestDelta = 0;
    let bestScore = scoreOf(base, 0);

    for (const d of candidates) {
      el.style.setProperty("--ed-fit-offset", `${d}em`);
      const m = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
      const sc = scoreOf(m, d);
      if (sc < bestScore - 0.005) {
        bestScore = sc;
        bestDelta = d;
      }
    }

    if (bestDelta !== 0) {
      el.style.setProperty("--ed-fit-offset", `${bestDelta}em`);
      adjusted++;
    } else {
      el.style.removeProperty("--ed-fit-offset");
    }
    el._edFitDim = dim;
  }
  return adjusted;
}

export function observeProseHakogumi(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return () => {};
  fitProseParagraphs(root);
  if (typeof ResizeObserver === "undefined") return () => {};
  const target = root === document ? document.documentElement : root;
  let lastW = Math.round(target.getBoundingClientRect().width);
  const ro = new ResizeObserver(() => {
    const curW = Math.round(target.getBoundingClientRect().width);
    if (curW !== lastW) {
      lastW = curW;
      fitProseParagraphs(root);
    }
  });
  ro.observe(target);
  return () => ro.disconnect();
}
