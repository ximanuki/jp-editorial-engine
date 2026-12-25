/**
 * optical-kerning.mjs — Pairwise Optical Letter-Spacing Engine (v3.0)
 *
 *   1. Native Latin Metrics & GPOS `kern` / `liga` Preservation (Butterick; Glyphs; W3C CSS Text 3):
 *      - Mixed/lowercase English words (`Official`, `Typography`, `Next.js`) are NEVER split into
 *        per-character `<span>` boxes (which would sever Blink/HarfBuzz shaping runs and destroy the type
 *        designer's GPOS `kern` table). ALL CAPS runs (`WAVE`, `AI`) stay one `.ed-caps` container.
 *        A pair-level fallback runs ONLY when `<canvas>` proves the font lacks native GPOS kerning.
 *   2. One pairwise rule for every other boundary (kanji, kana, Latin edge, digit, comma, bracket):
 *      - Each glyph side is a per-scanline white profile read from the real rendered pixels on a DOM-attached
 *        hidden `<canvas>` (same font, weight, `palt` and optical size as the page).
 *      - A glyph owns the white of its own concavities up to a fixed depth and open scanlines close at 45°
 *        (HT Letterspacer `setDepth` + `diagonize`, evaluated on the FACING contours of the actual pair).
 *      - Perceived gap = blend of mean area and closest approach. The target is the font's own rhythm,
 *        measured on its full-face ideographs — no category targets and no character or pair tables.
 *      - Tsume only removes excess white and stops at the font's own kanji ink gap (2D approach and
 *        horizontal projection); white is added only where the font left a real collision.
 *      - Small marks keep part of their designed half-em body, so a comma still reads as a pause.
 *   3. W3C JLReq Responsive Hakogumi Micro-Fitter (`fitProseParagraphs` / `observeProseHakogumi`):
 *      - Eliminates narrow-column mobile justification stretch while capping squeeze within crowding-safe bounds.
 *   Both horizontal and vertical (`solveVerticalCanvasOpticalKerning`) route through the single pure-math
 *   pairwise 2D model (`web/core/optical-model.mjs`), transposing `colTop`/`colBot` scanlines for `vertical-rl`.
 */

import {
  OPTICAL_MODEL,
  buildSideEnvelope,
  measurePairGap,
  measureEdgePause,
  solveOpticalGaps,
  measureReferenceRhythm,
  measureSameRowGap,
  measureInkClearance,
  measureEuclidStop,
  buildOpticalSide,
  solveOpticalLine,
} from "./core/optical-model.mjs";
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
  unwrapLineFill,
  planLineFill,
  unwrapSoftFolds,
  computeLineOpenings,
  measureLineOpenings,
  alignVerticalFigures,
  settleEmphasisMarks,
  fitProseParagraphs,
  observeProseHakogumi,
} from "./core/hakogumi-fit.mjs";
import {
  VERTICAL_TCY_RE,
  NUMBER_GROUP_SOURCE,
  NUMBER_GROUP_RE,
  VERTICAL_LONG_NUMBER_RE,
  OPTICAL_STRENGTH_PRESETS,
  SPACING_TONE_PRESETS,
  resolveOpticalStrength,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
} from "./core/wao-tokens.mjs";
import { getMediumPreset } from "./core/presets.mjs";

export {
  OPTICAL_MODEL,
  OPTICAL_STRENGTH_PRESETS,
  SPACING_TONE_PRESETS,
  resolveOpticalStrength,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
  buildSideEnvelope,
  measurePairGap,
  measureEdgePause,
  solveOpticalGaps,
  measureReferenceRhythm,
  measureSameRowGap,
  measureInkClearance,
  measureEuclidStop,
  buildOpticalSide,
  solveOpticalLine,
  computePitchDispersion,
  scoreHakogumiCandidate,
  solveKnuthPlassLineBreaks,
  shouldAcceptParagraphBalance,
  computeRepresentativeExpansion,
  computeLastLineTarget,
  isReactManagedElement,
  unwrapLastLineSpans,
  unwrapParagraphBalance,
  unwrapLineFill,
  planLineFill,
  unwrapSoftFolds,
  computeLineOpenings,
  measureLineOpenings,
  alignVerticalFigures,
  settleEmphasisMarks,
  fitProseParagraphs,
  observeProseHakogumi,
};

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
  // A currency-prefixed figure (`¥12,800`, `$9.99`): one sideways run in vertical text, like any other figure group.
  if (unit.length > 1 && /^[¥$€£][0-9]/.test(unit) && NUMBER_GROUP_RE.test(unit)) return "latin_run";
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
const HORIZONTAL_PHRASE_RE =
  /([A-Za-z][A-Za-z0-9.+#\-_\u2060'\u00a0,&/:]*(?: +[A-Za-z0-9&][A-Za-z0-9.+#\-_\u2060'\u00a0,&/:]*)*|[0-9]+(?:\.[0-9]+)*%?)/g;
const VERTICAL_PHRASE_RE = new RegExp(
  `([!?！？]{2}|${NUMBER_GROUP_SOURCE}|[A-Za-z][A-Za-z0-9.+#\\-_\u2060'\u00a0,&/:]*(?: +[A-Za-z0-9&][A-Za-z0-9.+#\\-_\u2060'\u00a0,&/:]*)*|[0-9]+(?:\\.[0-9]+)*%?)`,
  "g"
);

export function tokenizeOpticalUnits(rawText, { fontFamily = "", direction = "horizontal" } = {}) {
  const norm = normalizeJapaneseKana(rawText).replace(
    /\b([A-Za-z][A-Za-z0-9.+#\-_]*)\s+(\d+(?:\.\d+)*)(?![0-9])/g,
    "$1\u00a0$2"
  );
  if (!norm) return [];
  if (isCursiveFontFamily(fontFamily)) return [norm];

  // Match contiguous Western words, multi-word Western phrases, and (in vertical mode) double !?/!! tcy pairs and
  // figures joined by symbols (`10:30`, `¥12,800`), which lie sideways as one unit
  const phraseRe = direction === "vertical" ? VERTICAL_PHRASE_RE : HORIZONTAL_PHRASE_RE;
  const parts = norm.split(phraseRe);
  const units = [];

  for (const part of parts) {
    if (!part) continue;
    if (
      /^[A-Za-z0-9]/.test(part) ||
      (direction === "vertical" && (/^[!?！？]{2}$/.test(part) || NUMBER_GROUP_RE.test(part)))
    ) {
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
  const toneOff = resolveSpacingTone(tone, 0);

  return Number((sizeOff + weightOff + darkOff + toneOff).toFixed(4));
}

// ---------------------------------------------------------------------------
// 1. DOM-Attached `<canvas>` Probe & HT Letterspacer 2D Polygon Engine
// ---------------------------------------------------------------------------

const _GLYPH_CACHE = new Map();
const _GPOS_CACHE = new Map();
const _LOADED_FONT_KEYS = new Set();
let _SHARED_CANVAS = null;
let _SHARED_CTX = null;
let _LAST_CANVAS_FEAT = null;
let _LAST_CANVAS_VAR = null;
let _LAST_FONT_SET_SIZE = -1;
const S = 120;
const CW = 320;
const CH = 220;
const OX = 52;
const BASE_Y = 152;
const RASTER_PAD_PX = 8;

/**
 * Parse a computed `font-feature-settings` string for a 4-char OpenType tag (`"palt"`, `"vpal"`, etc.),
 * properly returning `false` when explicitly disabled (`"palt" 0` / `"palt" off`).
 */
export function isFontFeatureEnabled(fontFeatureSettings, tag) {
  if (!fontFeatureSettings || !tag) return false;
  const s = String(fontFeatureSettings);
  if (s === "normal") return false;
  const escaped = String(tag).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`["']${escaped}["'](?:\\s+(off|on|\\d+))?`, "gi");
  let match;
  let enabled = false;
  while ((match = re.exec(s)) !== null) {
    const val = match[1];
    if (val === undefined) enabled = true;
    else if (val.toLowerCase() === "off") enabled = false;
    else if (val.toLowerCase() === "on") enabled = true;
    else enabled = parseInt(val, 10) !== 0;
  }
  return enabled;
}

// A `<canvas>` reads the font features of its own style when `ctx.font` is assigned. Safari takes the style as it was last
// resolved, so a change made just before does not count yet, and skips an assignment of the font it already has. After a
// change the style is resolved and another font set in between: otherwise a glyph is measured with the features of the one
// before it, and a `、` without its `palt` width takes the next letter on top of it.
function syncCanvasTypography({ canvas, ctx }, featureSettings, variationSettings) {
  let changed = false;
  if (_LAST_CANVAS_FEAT !== featureSettings) {
    canvas.style.fontFeatureSettings = featureSettings;
    _LAST_CANVAS_FEAT = featureSettings;
    changed = true;
  }
  if (variationSettings !== undefined && _LAST_CANVAS_VAR !== variationSettings) {
    canvas.style.fontVariationSettings = variationSettings;
    _LAST_CANVAS_VAR = variationSettings;
    changed = true;
  }
  if (!changed) return;
  void getComputedStyle(canvas).fontFeatureSettings;
  ctx.font = "10px sans-serif";
}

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
    _LAST_CANVAS_FEAT = null;
    _LAST_CANVAS_VAR = null;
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

  const { ctx } = env;
  syncCanvasTypography(env, '"kern" 1, "liga" 1');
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

/**
 * Load every webfont slice needed to draw `text` in `fontCss` (unicode-range subsets load lazily, and a
 * `<canvas>` silently draws the fallback face until they arrive). Clears stale glyph measurements when a
 * new face arrives.
 */
export async function ensureFontsForText(fontCss, text) {
  if (typeof document === "undefined" || !document.fonts || typeof document.fonts.load !== "function") return;
  const setSize = typeof document.fonts.size === "number" ? document.fonts.size : -1;
  if (setSize !== _LAST_FONT_SET_SIZE) {
    _LOADED_FONT_KEYS.clear();
    _LAST_FONT_SET_SIZE = setSize;
  }
  const uniq = Array.from(new Set(String(text || ""))).join("");
  const loadKey = `${fontCss}|${uniq}`;
  if (_LOADED_FONT_KEYS.has(loadKey)) return;
  try {
    const before = document.fonts.status === "loaded" ? countLoadedFaces() : -1;
    await document.fonts.load(fontCss, uniq);
    _LOADED_FONT_KEYS.add(loadKey);
    if (before !== countLoadedFaces()) {
      _GLYPH_CACHE.clear();
      _GPOS_CACHE.clear();
      _V_ADV_CACHE.clear();
    }
  } catch {
    // An unparsable font shorthand only means there is nothing to wait for
  }
}

function countLoadedFaces() {
  let n = 0;
  for (const face of document.fonts) if (face.status === "loaded") n++;
  return n;
}

function rasterizeGlyphScanlines(unit, fontCss, featureSettings, variationSettings = "normal") {
  const cacheKey = `raw|${fontCss}|${featureSettings}|${variationSettings}|${unit}`;
  if (_GLYPH_CACHE.has(cacheKey)) return _GLYPH_CACHE.get(cacheKey);

  const env = getAttachedCanvasCtx();
  if (!env) return null;
  const { ctx } = env;

  // Only write DOM styles when feature/variation strings change, avoiding redundant Blink style recalcs per glyph.
  // A `<canvas>` draws variable fonts at the optical size of its own raster size (`S` px); the caller passes
  // the `opsz` of the size the DOM really renders so sidebearings and heights match the page.
  syncCanvasTypography(env, featureSettings, variationSettings);
  ctx.clearRect(0, 0, CW, CH);
  ctx.font = fontCss;
  ctx.fontKerning = "normal";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";

  const drawStr = unit.replace(/\u2060/g, "");
  const tm = ctx.measureText(drawStr);
  const adv = tm.width / S;
  ctx.fillText(drawStr, OX, BASE_Y);

  // Read back only the padded ink bounding box reported by `measureText` (~4x fewer pixels than full 320x220)
  // while keeping identical full-canvas coordinate indices; fall back to full canvas when metrics are absent.
  let bx0 = 0;
  let by0 = 0;
  let bx1 = CW;
  let by1 = CH;
  if (
    Number.isFinite(tm.actualBoundingBoxLeft) &&
    Number.isFinite(tm.actualBoundingBoxRight) &&
    Number.isFinite(tm.actualBoundingBoxAscent) &&
    Number.isFinite(tm.actualBoundingBoxDescent) &&
    (tm.actualBoundingBoxLeft + tm.actualBoundingBoxRight > 0 || tm.actualBoundingBoxAscent + tm.actualBoundingBoxDescent > 0)
  ) {
    bx0 = Math.max(0, Math.floor(OX - tm.actualBoundingBoxLeft) - RASTER_PAD_PX);
    bx1 = Math.min(CW, Math.ceil(OX + tm.actualBoundingBoxRight) + RASTER_PAD_PX);
    by0 = Math.max(0, Math.floor(BASE_Y - tm.actualBoundingBoxAscent) - RASTER_PAD_PX);
    by1 = Math.min(CH, Math.ceil(BASE_Y + tm.actualBoundingBoxDescent) + RASTER_PAD_PX);
    if (bx1 <= bx0 || by1 <= by0) {
      bx0 = 0;
      by0 = 0;
      bx1 = CW;
      by1 = CH;
    }
  }
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  const img = ctx.getImageData(bx0, by0, bw, bh).data;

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
  let inkPx = 0;
  let silPx = 0;
  let massMid = 0;
  let massMidY = 0;

  for (let ry = 0; ry < bh; ry++) {
    const y = by0 + ry;
    const row = ry * bw * 4;
    let lx = -1;
    let rx = -1;
    let prevInk = false;
    let segEnd = -1;
    let maxRunGap = 0;
    let rowInk = 0;
    for (let rxOff = 0; rxOff < bw; rxOff++) {
      const ink = img[row + rxOff * 4 + 3] > 42;
      if (ink) {
        const x = bx0 + rxOff;
        rowInk++;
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
        segEnd = bx0 + rxOff;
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
      // Ink mass of the row (for the true ink area) and its span (for the silhouette, counters filled);
      // each row's midpoint weighted by its ink mass gives the horizontal centre of the glyph's ink
      inkPx += rowInk;
      silPx += rx + 1 - lx;
      massMid += rowInk * (lx + rx + 1) * 0.5;
      massMidY += rowInk * (y + 0.5);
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
      inkArea: 0,
      silArea: 0,
      inkCx: Math.max(0.25, adv) * 0.5,
      inkCyPx: BASE_Y - 30,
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
    inkArea: inkPx / (S * S),
    silArea: silPx / (S * S),
    inkCx: (massMid / Math.max(1, inkPx) - OX) / S,
    inkCyPx: massMidY / Math.max(1, inkPx),
    empty: false,
  };
  _GLYPH_CACHE.set(cacheKey, raw);
  return raw;
}

// ---------------------------------------------------------------------------
// 3. Canvas Glue: real pixel profiles -> side envelopes -> solved line
// ---------------------------------------------------------------------------

const REFERENCE_IDEOGRAPHS = ["国", "東", "永", "書"];

function getJpReferenceBand(jpFontCss, jpFeatures, jpVariation = "normal") {
  const key = `jpband|${jpFontCss}|${jpFeatures}|${jpVariation}`;
  if (_GLYPH_CACHE.has(key)) return _GLYPH_CACHE.get(key);
  const r1 = rasterizeGlyphScanlines("国", jpFontCss, jpFeatures, jpVariation);
  const r2 = rasterizeGlyphScanlines("東", jpFontCss, jpFeatures, jpVariation);
  let res;
  if (!r1 || !r2 || r1.empty || r2.empty) {
    res = { zTop: BASE_Y - 96, zBot: BASE_Y + 8 };
  } else {
    const rawTop = Math.round((r1.yMin + r2.yMin) / 2);
    const rawBot = Math.round((r1.yMax + r2.yMax) / 2);
    const trim = Math.round((rawBot - rawTop) * 0.06);
    res = { zTop: rawTop + trim, zBot: rawBot - trim };
  }
  Object.assign(res, extendBand(res.zTop, res.zBot));
  _GLYPH_CACHE.set(key, res);
  return res;
}

// The sampled rows: the core band `zTop..zBot` (the ideographic face, where the rhythm is read) widened to
// `xTop..xBot` so ink above and below the face (bracket arms, ascenders, descenders) is seen by the collision terms.
function extendBand(zTop, zBot, marginEm = 0.2) {
  const m = Math.round(marginEm * S);
  const xTop = Math.max(0, zTop - m);
  const xBot = Math.min(CH - 1, zBot + m);
  return { xTop, xBot, core: { start: zTop - xTop, end: zBot - xTop + 1 } };
}

/**
 * One side of a rasterized glyph on the host line's scanline band: the raw white profile (advance edge to
 * the first ink per row, `Infinity` where the row holds no ink) and the glyph's own metrics on that side.
 * `scale` and `shiftEm` place a Latin glyph exactly as CSS does (`font-size` ratio and `vertical-align`).
 */
function measureSideProfile(raw, band, side, scale = 1, shiftEm = 0) {
  const top = band.xTop ?? band.zTop;
  const n = (band.xBot ?? band.zBot) - top + 1;
  const white = new Float64Array(n).fill(Infinity);
  if (!raw || raw.empty) {
    const adv = raw ? raw.adv * scale : 0.25;
    return { white, empty: true, adv, bearing: adv * 0.5, fallback: adv * 0.5, inkW: 0, inkH: 0, silArea: 0, inkArea: 0, inkCenter: adv * 0.5, centroid: adv * 0.5 };
  }
  for (let i = 0; i < n; i++) {
    const y = top + i;
    const ys = scale === 1 && shiftEm === 0 ? y : Math.round(BASE_Y - (BASE_Y - y - shiftEm * S) / scale);
    if (ys < 0 || ys >= CH) continue;
    if (raw.fullL[ys] > 1e5) continue;
    white[i] = (side === "trail" ? raw.adv - raw.fullR[ys] : raw.fullL[ys]) * scale;
  }
  return {
    white,
    empty: false,
    adv: raw.adv * scale,
    bearing: (side === "trail" ? raw.adv - raw.rFull : raw.lFull) * scale,
    fallback: (side === "trail" ? raw.rsb : raw.lsb) * scale,
    inkW: raw.bodySpan * scale,
    inkH: raw.vSpan * scale,
    silArea: raw.silArea * scale * scale,
    inkArea: raw.inkArea * scale * scale,
    inkCenter: (raw.lFull + raw.rFull) * 0.5 * scale,
    centroid: (side === "trail" ? raw.adv - raw.inkCx : raw.inkCx) * scale,
  };
}

// The measured profiles of the reference ideographs of a face (the font's own rhythm is read from them)
function getReferenceProfiles(jpFontCss, jpFeatures, jpVariation, band) {
  const key = `jpref|${jpFontCss}|${jpFeatures}|${jpVariation}`;
  if (_GLYPH_CACHE.has(key)) return _GLYPH_CACHE.get(key);
  const profiles = [];
  for (const ch of REFERENCE_IDEOGRAPHS) {
    const raw = rasterizeGlyphScanlines(ch, jpFontCss, jpFeatures, jpVariation);
    if (!raw || raw.empty) continue;
    profiles.push({ script: "cjk", body: true, lead: measureSideProfile(raw, band, "lead"), trail: measureSideProfile(raw, band, "trail") });
  }
  _GLYPH_CACHE.set(key, profiles);
  return profiles;
}

function scriptOfKind(kind) {
  if (kind === "space") return "space";
  if (kind === "digit") return "digit";
  if (kind.startsWith("latin")) return "latin";
  return "cjk";
}

/**
 * Emergency pair kerning ONLY for ALL CAPS fonts that lack native OpenType GPOS kerning
 * (`hasNativeLatinGposKern === false`): the same pairwise gap model, referenced to the font's own `H|H`.
 */
function solveFallbackCapsOverhang(capsWord, latFontCss, capsTracking = 0.055) {
  const chars = Array.from(capsWord);
  if (chars.length <= 1) return chars.map((c) => ({ char: c, trackingEm: 0 }));
  const feat = '"kern" 0';
  const refH = rasterizeGlyphScanlines("H", latFontCss, feat);
  const band = refH && !refH.empty ? { zTop: refH.yMin + 2, zBot: refH.yMax - 2 } : { zTop: BASE_Y - 84, zBot: BASE_Y };
  Object.assign(band, extendBand(band.zTop, band.zBot, 0));
  const envelopeOf = (raw, side) => {
    const p = measureSideProfile(raw, band, side);
    return buildSideEnvelope(p.white, { depthEm: OPTICAL_MODEL.depthEm, stepEm: 1 / S, fallbackMin: p.fallback });
  };
  const sideOf = (ch) => {
    const raw = ch === "H" ? refH : rasterizeGlyphScanlines(ch, latFontCss, feat);
    return { trail: envelopeOf(raw, "trail"), lead: envelopeOf(raw, "lead"), script: "cjk" };
  };
  const hSide = sideOf("H");
  const ref = measureReferenceRhythm([hSide], OPTICAL_MODEL.proximityWeight, band.core);
  const { delta } = solveOpticalGaps(chars.map(sideOf), ref, { model: { maxOpenEm: 0, maxTightenEm: 0.12, minApproachRatio: 0.4 } });
  return chars.map((ch, idx) => ({
    char: ch,
    trackingEm: idx === chars.length - 1 ? 0 : Number((capsTracking + delta[idx]).toFixed(4)),
  }));
}

/**
 * Measure a line on the canvas: tokenize it and read, for every unit, the raw scanline profile and the form
 * metrics of its two sides from the real rendered pixels (same font, weight, `palt` and optical size as the
 * page; a Latin unit is read from its first and last glyph, scaled and shifted as CSS places it). The result
 * holds plain numbers and typed arrays only, so `solveOpticalLine` can solve it anywhere (and a calibration
 * tool can store it). Returns `null` without a DOM.
 */
export function measureOpticalLineGeometry(rawText, options = {}) {
  const {
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "sans-serif",
    latinFontFamily = "",
    latinScale = 1,
    latinShiftEm = 0,
    paltActive = true,
    proportionalNums = true,
  } = options;

  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction: "horizontal" });
  const env = getAttachedCanvasCtx();
  if (!env) return null;

  const resolvedJp = resolveCanvasFont(fontFamily);
  const resolvedLat = resolveCanvasFont(latinFontFamily || fontFamily);
  const jpFontCss = `${fontWeight} ${S}px ${resolvedJp}`;
  const latFontCss = `${fontWeight} ${S}px ${resolvedLat}`;
  const jpFeatures = paltActive ? '"palt" 1, "kern" 0' : '"palt" 0, "kern" 0';
  // The Latin run is drawn with the features the page sets on it: `.ed-optical .ed-latin` asks for
  // proportional figures (a face whose default figures are tabular has other sidebearings on every digit)
  const latFeatures = proportionalNums ? '"kern" 1, "liga" 1, "calt" 1, "pnum" 1' : '"kern" 1, "liga" 1, "calt" 1';

  // `font-optical-sizing: auto` maps `opsz` to the rendered px size; an explicit host setting wins
  const hostVariation = options.fontVariationSettings && options.fontVariationSettings !== "normal" ? options.fontVariationSettings : "";
  const opszOf = (px) => hostVariation || `"opsz" ${Math.max(1, Math.round(px))}`;
  const jpVariation = opszOf(fontSizePx);

  const band = getJpReferenceBand(jpFontCss, jpFeatures, jpVariation);
  const referenceProfiles = getReferenceProfiles(jpFontCss, jpFeatures, jpVariation, band);
  const contextEm = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  const kinds = units.map((u) => classifyChar(u));
  const needsCapsKernCheck = kinds.some((k) => k === "latin_caps_cjk" || k === "latin_caps_phrase");
  const nativeLatKern = needsCapsKernCheck ? hasNativeLatinGposKern(resolvedLat, fontWeight) : true;
  const hasAnyCjk = kinds.some((k) =>
    ["kanji", "hiragana", "katakana", "small_kana", "chouon", "punct_open", "punct_close", "punct_mid"].includes(k)
  );
  const effectiveLatScale = hasAnyCjk ? latinScale : 1.0;
  const effectiveCapsScale = hasAnyCjk ? (options.capsScale || Math.min(1.0, latinScale * 0.95)) : 1.0;
  const effectiveShift = hasAnyCjk ? latinShiftEm : 0;

  let firstRaw = null;
  const profiles = units.map((u, idx) => {
    const k = kinds[idx];
    const script = scriptOfKind(k);
    if (script === "space") return { lock: true, script, lead: null, trail: null };
    if (script === "latin" || script === "digit") {
      const unitScale = k === "latin_caps_cjk" ? effectiveCapsScale : effectiveLatScale;
      const gList = splitGraphemes(u.replace(/\u2060/g, ""));
      const firstCh = gList[0] || u[0];
      const lastCh = gList[gList.length - 1] || u[u.length - 1];
      const latVariation = opszOf(fontSizePx * unitScale);
      const rawFirst = rasterizeGlyphScanlines(firstCh, latFontCss, latFeatures, latVariation);
      const rawLast = firstCh === lastCh ? rawFirst : rasterizeGlyphScanlines(lastCh, latFontCss, latFeatures, latVariation);
      if (idx === 0) firstRaw = null;
      // Latin and digits are proportional: their sidebearings already are the body the designer gave them
      return {
        script,
        body: false,
        lead: measureSideProfile(rawFirst, band, "lead", unitScale, effectiveShift),
        trail: measureSideProfile(rawLast, band, "trail", unitScale, effectiveShift),
      };
    }
    const rawG = rasterizeGlyphScanlines(u, jpFontCss, jpFeatures, jpVariation);
    if (idx === 0) firstRaw = rawG;
    return { script, body: true, lead: measureSideProfile(rawG, band, "lead"), trail: measureSideProfile(rawG, band, "trail") };
  });

  // Line-start trim: a first glyph whose ink sits entirely in the far half of a full-width body
  // (an opening bracket in a font without `palt`) drops that blank half so the line starts on ink.
  const leadTrimBaseEm =
    firstRaw && !firstRaw.empty && firstRaw.adv >= 0.75 && firstRaw.lFull >= firstRaw.adv * 0.5 - 0.03 ? firstRaw.adv * 0.5 : 0;

  return {
    units,
    kinds,
    profiles,
    referenceProfiles,
    core: band.core,
    stepEm: 1 / S,
    contextEm,
    leadTrimBaseEm,
    hasAnyCjk,
    nativeLatKern,
    latFontCss,
  };
}

/**
 * Solve optical letter-spacing across a string:
 *   - Latin words and ALL CAPS runs stay single unbroken units (native metrics + GPOS `kern` / `liga`).
 *   - Every other boundary (CJK | CJK, CJK | Latin, CJK | punctuation) is solved by the pairwise optical gap model
 *     from the real rendered contours of the two facing glyphs.
 */
export function solveCanvasOpticalKerning(rawText, options = {}) {
  const { fontFamily = "sans-serif" } = options;
  const strength = resolveOpticalStrength(options.strength, 1);

  if (isCursiveFontFamily(fontFamily)) {
    return [{ char: normalizeJapaneseKana(rawText), kind: "cursive_locked", trackingEm: 0, measured: true }];
  }

  if (tokenizeOpticalUnits(rawText, { fontFamily, direction: "horizontal" }).length === 0) return [];

  const geometry = measureOpticalLineGeometry(rawText, options);
  if (!geometry) {
    return solveOpticalKerning(rawText, { ...options, preferCanvas: false });
  }

  const { units, kinds, hasAnyCjk, nativeLatKern, latFontCss } = geometry;
  const { delta, gaps } = solveOpticalLine(geometry, { model: options.model, strength });
  const nPairs = Math.max(0, units.length - 1);
  const leadTrimEm = geometry.leadTrimBaseEm ? -Number((geometry.leadTrimBaseEm * strength).toFixed(4)) : 0;

  return units.map((u, idx) => {
    const k = kinds[idx];
    const tr = idx < nPairs ? Number(delta[idx].toFixed(4)) : 0;
    const effectiveKind = k === "latin_caps_cjk" && !hasAnyCjk ? "latin_caps_phrase" : k;
    const node = {
      char: u,
      kind: effectiveKind,
      trackingEm: Math.abs(tr) >= 0.004 ? tr : 0,
      measured: true,
    };
    if (idx < nPairs && gaps[idx]) {
      node.gapEm = Number((gaps[idx].gap + tr).toFixed(4));
      node.inkGapEm = Number((gaps[idx].min + tr).toFixed(4));
    }
    if (idx === 0 && leadTrimEm) node.leadTrimEm = leadTrimEm;
    if ((effectiveKind === "latin_caps_cjk" || effectiveKind === "latin_caps_phrase") && !nativeLatKern && !u.includes(" ")) {
      node.trackingEm = tr;
      node.fallbackCaps = solveFallbackCapsOverhang(u, latFontCss, 0.042);
    }
    return node;
  });
}

export const measureCanvasOpticalKerning = solveCanvasOpticalKerning;


let _V_PROBE_EL = null;
const _V_ADV_CACHE = new Map();

function measureVerticalDomAdvanceEm(unit, fontFamily, fontWeight, featureSettings, isTcy = false) {
  if (typeof document === "undefined") return 1.0;
  const key = `${fontWeight}|${fontFamily}|${featureSettings}|${isTcy ? "tcy" : "n"}|${unit}`;
  if (_V_ADV_CACHE.has(key)) return _V_ADV_CACHE.get(key);
  if (!_V_PROBE_EL || !_V_PROBE_EL.isConnected) {
    _V_PROBE_EL = document.createElement("div");
    _V_PROBE_EL.setAttribute("aria-hidden", "true");
    _V_PROBE_EL.setAttribute("data-ed-probe", "1");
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

export const VERTICAL_OPTICAL_MODEL = Object.freeze({
  maxTightenEm: 0.14,
  maxOpenEm: 0.08,
  minInkClearanceEm: 0.095,
  fullBodyStrength: 0.15,
  scriptSwitchEm: 0.045,
  verticalStrengthScale: 0.45,
  pinchMaxReliefEm: 0,
});

function getJpVerticalReferenceBand(jpFontCss, cFeatures, jpVariation = "normal") {
  const key = `jpvband|${jpFontCss}|${cFeatures}|${jpVariation}`;
  if (_GLYPH_CACHE.has(key)) return _GLYPH_CACHE.get(key);
  const r1 = rasterizeGlyphScanlines("国", jpFontCss, cFeatures, jpVariation);
  const r2 = rasterizeGlyphScanlines("東", jpFontCss, cFeatures, jpVariation);
  const rawX0 = Math.round(((r1 && !r1.empty ? r1.xMinPx : OX + 6) + (r2 && !r2.empty ? r2.xMinPx : OX + 6)) * 0.5);
  const rawX1 = Math.round(((r1 && !r1.empty ? r1.xMaxPx : OX + 114) + (r2 && !r2.empty ? r2.xMaxPx : OX + 114)) * 0.5);
  const xTrim = Math.round((rawX1 - rawX0) * 0.06);
  const zLeft = rawX0 + xTrim;
  const zRight = rawX1 - xTrim;
  const m = Math.round(0.2 * S);
  const xLeft = Math.max(0, zLeft - m);
  const xRight = Math.min(CW - 1, zRight + m);
  const refEmTop = ((r1 && !r1.empty ? r1.yMin : BASE_Y - 102) + (r2 && !r2.empty ? r2.yMin : BASE_Y - 102)) * 0.5 - 6;
  const refEmBot = ((r1 && !r1.empty ? r1.yMax : BASE_Y + 12) + (r2 && !r2.empty ? r2.yMax : BASE_Y + 12)) * 0.5 + 6;
  const res = {
    zLeft,
    zRight,
    xLeft,
    xRight,
    core: { start: zLeft - xLeft, end: zRight - xLeft + 1 },
    refEmTop,
    refEmBot,
  };
  _GLYPH_CACHE.set(key, res);
  return res;
}

/**
 * Transpose a rasterized glyph`s column profiles (`colTop` / `colBot`) into a top (`lead`) or bottom
 * (`trail`) profile compatible with the shared pure-math pairwise 2D model (`solveOpticalLine`).
 */
function measureVerticalSideProfile(raw, colBand, vAdv, side, isRotatedChouon = false) {
  const n = colBand.xRight - colBand.xLeft + 1;
  const white = new Float64Array(n).fill(Infinity);
  if (!raw || raw.empty) {
    const adv = Math.max(0.25, vAdv);
    return {
      white,
      empty: true,
      adv,
      bearing: adv * 0.5,
      fallback: adv * 0.5,
      inkW: 0,
      inkH: 0,
      silArea: 0,
      inkArea: 0,
      inkCenter: adv * 0.5,
      centroid: adv * 0.5,
    };
  }
  if (isRotatedChouon) {
    // OpenType `vert` rotates `ー` / `〜` / `～` 90 deg clockwise: horizontal bodySpan becomes vertical span.
    const vSpan = Math.min(vAdv, raw.bodySpan);
    const barThickEm = Math.max(0.08, raw.vSpan);
    const halfCols = Math.max(1, Math.round(barThickEm * S * 0.5));
    const midIdx = Math.floor((colBand.core.start + colBand.core.end) * 0.5);
    const pad = Math.max(0.01, (vAdv - vSpan) * 0.5);
    for (let i = Math.max(0, midIdx - halfCols); i <= Math.min(n - 1, midIdx + halfCols); i++) {
      white[i] = pad;
    }
    return {
      white,
      empty: false,
      adv: vAdv,
      bearing: pad,
      fallback: pad,
      inkW: vSpan,
      inkH: barThickEm,
      silArea: raw.silArea,
      inkArea: raw.inkArea,
      inkCenter: vAdv * 0.5,
      centroid: vAdv * 0.5,
    };
  }

  const vSpan = Math.min(vAdv, raw.vSpan);
  const freeV = Math.max(0.015, vAdv - vSpan);
  const rawTopGap = Math.max(0.01, (raw.yMin - colBand.refEmTop) / S);
  const rawBotGap = Math.max(0.01, (colBand.refEmBot - raw.yMax) / S);
  const tsb = freeV * (rawTopGap / (rawTopGap + rawBotGap));
  const bsb = freeV - tsb;
  const cellTopPx = raw.yMin - tsb * S;
  const cellBotPx = raw.yMax + 1 + bsb * S;

  for (let i = 0; i < n; i++) {
    const x = colBand.xLeft + i;
    if (raw.colTop[x] > 1e5) continue;
    white[i] = side === "lead" ? (raw.colTop[x] - cellTopPx) / S : (cellBotPx - (raw.colBot[x] + 1)) / S;
  }

  const cyEm = ((raw.inkCyPx ?? (raw.yMin + raw.yMax) * 0.5) - cellTopPx) / S;
  const bearing = side === "lead" ? tsb : bsb;
  return {
    white,
    empty: false,
    adv: vAdv,
    bearing,
    fallback: bearing,
    inkW: vSpan,
    inkH: raw.bodySpan,
    silArea: raw.silArea,
    inkArea: raw.inkArea,
    inkCenter: tsb + vSpan * 0.5,
    centroid: Math.max(0, side === "trail" ? vAdv - cyEm : cyEm),
  };
}

function makeFlatVerticalProfile(colBand, vAdv, bearingEm, inkHEm = 0.78) {
  const n = colBand.xRight - colBand.xLeft + 1;
  const white = new Float64Array(n).fill(Infinity);
  const halfCols = Math.max(1, Math.round(inkHEm * S * 0.5));
  const midIdx = Math.floor((colBand.core.start + colBand.core.end) * 0.5);
  for (let i = Math.max(0, midIdx - halfCols); i <= Math.min(n - 1, midIdx + halfCols); i++) {
    white[i] = bearingEm;
  }
  const inkW = Math.max(0.2, vAdv - bearingEm * 2);
  return {
    white,
    empty: false,
    adv: vAdv,
    bearing: bearingEm,
    fallback: bearingEm,
    inkW,
    inkH: inkHEm,
    silArea: inkW * inkHEm,
    inkArea: inkW * inkHEm * 0.42,
    inkCenter: vAdv * 0.5,
    centroid: vAdv * 0.5,
  };
}

function getVerticalReferenceProfiles(jpFontCss, cFeatures, jpVariation, colBand) {
  const key = `jpvref|${jpFontCss}|${cFeatures}|${jpVariation}`;
  if (_GLYPH_CACHE.has(key)) return _GLYPH_CACHE.get(key);
  const profiles = [];
  for (const ch of REFERENCE_IDEOGRAPHS) {
    const raw = rasterizeGlyphScanlines(ch, jpFontCss, cFeatures, jpVariation);
    if (!raw || raw.empty) continue;
    profiles.push({
      script: "cjk",
      body: true,
      lead: measureVerticalSideProfile(raw, colBand, 1.0, "lead", false),
      trail: measureVerticalSideProfile(raw, colBand, 1.0, "trail", false),
    });
  }
  _GLYPH_CACHE.set(key, profiles);
  return profiles;
}

/**
 * Measure a vertical (`vertical-rl`) line on the canvas as transposed 2D column profiles solvable by
 * the exact same pure-math `solveOpticalLine` engine as horizontal text. Returns `null` without a DOM.
 */
export function measureVerticalOpticalLineGeometry(rawText, options = {}) {
  const {
    fontSizePx = 30,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "serif",
    vpalActive = true,
    tcy = true,
  } = options;

  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction: "vertical" });
  const env = getAttachedCanvasCtx();
  if (!env) return null;

  const resolvedJp = resolveCanvasFont(fontFamily);
  const jpFontCss = `${fontWeight} ${S}px ${resolvedJp}`;
  const vFeatures = vpalActive ? '"vert" 1, "vkna" 1, "vpal" 1, "kern" 1' : '"vert" 1, "vkna" 1, "kern" 1';
  const cFeatures = '"vkna" 1';
  const hostVariation = options.fontVariationSettings && options.fontVariationSettings !== "normal" ? options.fontVariationSettings : "";
  const jpVariation = hostVariation || `"opsz" ${Math.max(1, Math.round(fontSizePx))}`;

  const colBand = getJpVerticalReferenceBand(jpFontCss, cFeatures, jpVariation);
  const referenceProfiles = getVerticalReferenceProfiles(jpFontCss, cFeatures, jpVariation, colBand);
  const contextEm = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone }) * 0.6;

  const kinds = units.map((u) => {
    const clean = u.replace(/[\u2060\u00a0 ]/g, "");
    if (tcy && VERTICAL_TCY_RE.test(clean) && !u.includes(" ")) return "tcy";
    return classifyChar(u);
  });

  const profiles = units.map((u, idx) => {
    const k = kinds[idx];
    const cleanU = u.replace(/\u2060/g, "");
    // Horizontal Canvas2D cannot apply OpenType `vert` corner relocation on Japanese vertical brackets/commas,
    // so open/close punctuation boundaries stay locked at native vertical `vert`/`vkna` metrics.
    if (k === "space" || k === "other" || k === "punct_open" || k === "punct_close") {
      return { lock: true, script: k === "space" ? "space" : "cjk", lead: null, trail: null };
    }
    if (k === "tcy") {
      const vAdv = measureVerticalDomAdvanceEm(cleanU, resolvedJp, fontWeight, vFeatures, true);
      // Upright TCY (`text-combine-upright: all`) fills nearly the full 1em vertical cell (cap to descender)
      const flat = makeFlatVerticalProfile(colBand, vAdv, 0.065, 0.86);
      return { script: "cjk", body: true, lead: flat, trail: flat };
    }
    if (k.startsWith("latin") || k === "digit") {
      const flat = makeFlatVerticalProfile(colBand, 1.0, 0.06, 0.72);
      return { script: k === "digit" ? "digit" : "latin", body: false, lead: flat, trail: flat };
    }
    const vAdv = measureVerticalDomAdvanceEm(cleanU, resolvedJp, fontWeight, vFeatures, false);
    const rawG = rasterizeGlyphScanlines(cleanU, jpFontCss, cFeatures, jpVariation);
    const rot = k === "chouon";
    return {
      script: "cjk",
      body: true,
      lead: measureVerticalSideProfile(rawG, colBand, vAdv, "lead", rot),
      trail: measureVerticalSideProfile(rawG, colBand, vAdv, "trail", rot),
    };
  });

  return {
    units,
    kinds,
    profiles,
    referenceProfiles,
    core: colBand.core,
    stepEm: 1 / S,
    contextEm,
    leadTrimBaseEm: 0,
    hasAnyCjk: true,
    nativeLatKern: true,
    latFontCss: jpFontCss,
  };
}

/**
 * Solve true 2D Vertical (`vertical-rl`) Optical Letter-Spacing through the unified pairwise 2D model
 * (`solveOpticalLine` / `solveOpticalGaps`) using transposed column scanlines — zero character tables
 * and zero category-specific target multipliers.
 */
export function solveVerticalCanvasOpticalKerning(rawText, options = {}) {
  const { fontFamily = "serif" } = options;
  if (isCursiveFontFamily(fontFamily)) {
    return [{ char: normalizeJapaneseKana(rawText), kind: "cursive_locked", trackingEm: 0, measured: true }];
  }
  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction: "vertical" });
  if (units.length === 0) return [];
  const geometry = measureVerticalOpticalLineGeometry(rawText, options);
  if (!geometry) {
    return solveOpticalKerning(rawText, { ...options, direction: "vertical", preferCanvas: false });
  }

  const userStrength = resolveOpticalStrength(options.strength, 1);
  const vModel = {
    maxTightenEm: VERTICAL_OPTICAL_MODEL.maxTightenEm,
    maxOpenEm: VERTICAL_OPTICAL_MODEL.maxOpenEm,
    minInkClearanceEm: VERTICAL_OPTICAL_MODEL.minInkClearanceEm,
    fullBodyStrength: VERTICAL_OPTICAL_MODEL.fullBodyStrength,
    scriptSwitchEm: VERTICAL_OPTICAL_MODEL.scriptSwitchEm,
    pinchMaxReliefEm: VERTICAL_OPTICAL_MODEL.pinchMaxReliefEm,
    ...(options.model || {}),
  };
  const { delta, gaps } = solveOpticalLine(geometry, {
    model: vModel,
    strength: userStrength * VERTICAL_OPTICAL_MODEL.verticalStrengthScale,
  });

  const nPairs = Math.max(0, geometry.units.length - 1);
  return geometry.units.map((u, idx) => {
    const tr = idx < nPairs ? Number(delta[idx].toFixed(4)) : 0;
    const node = {
      char: u,
      kind: geometry.kinds[idx],
      trackingEm: Math.abs(tr) >= 0.004 ? tr : 0,
      measured: true,
    };
    if (idx < nPairs && gaps[idx]) {
      node.gapEm = Number((gaps[idx].gap + tr).toFixed(4));
      node.inkGapEm = Number((gaps[idx].min + tr).toFixed(4));
    }
    return node;
  });
}

/**
 * Hydrate all `.ed-optical` elements inside `root` after `document.fonts.ready` (both horizontal-tb AND vertical-rl!):
 *   - Upgrades CJK `[data-ed-u]` unit spans with exact DOM-attached `<canvas>` HTLS kerning.
 *   - Leaves `.ed-latin` mixed/lowercase words 100% unbroken (preserving native GPOS `kern` & `liga`).
 *   - Leaves `.ed-caps` and `.ed-tcy` intact, applying trailing boundary cushions via `--ed-wao-right` (`margin-inline-end`).
 *   - `opts.allowReflow: false` leaves a heading as served where the kerning would change its line count (default: every
 *     heading is kerned, and one may take a line more or fewer than the server rendered).
 */
export async function hydrateOpticalElements(root = typeof document !== "undefined" ? document : null, opts = {}) {
  if (!root || typeof document === "undefined") return 0;
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  const nodes = root.querySelectorAll ? Array.from(root.querySelectorAll(".ed-optical")) : [];
  let updated = 0;
  // Solve everything first (async: fonts, canvas), then write all results in one synchronous pass, so the page
  // re-lays out once instead of once per heading.
  const pending = [];

  for (const optEl of nodes) {
    // Respect SSR pre-kerned headings populated from `prekern_html.mjs --emit-map` (0-canvas, hydration-safe).
    if (optEl.getAttribute("data-ed-hydrated") === "prekern-map") continue;
    const host = optEl.closest("h1, h2, h3, h4, h5, h6, .ed-heading, .ed-lead") || optEl.parentElement || optEl;
    const cs = getComputedStyle(host);
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    // Two-layer markup keeps the kerned spans under `[aria-hidden]`; single-layer markup puts them directly in `.ed-optical`.
    const visualRoot = optEl.querySelector(':scope > [aria-hidden="true"]') || optEl;

    const latProbe = visualRoot.querySelector(".ed-latin") || visualRoot.querySelector(".ed-caps-phrase, .ed-caps");
    const capsProbe = visualRoot.querySelector(".ed-caps");
    const latCs = latProbe ? getComputedStyle(latProbe) : cs;
    const fsPx = parseFloat(cs.fontSize) || 32;
    const latFsPx = parseFloat(latCs.fontSize) || fsPx;
    const latScale = latFsPx / fsPx;
    const capsScale = capsProbe ? (parseFloat(getComputedStyle(capsProbe).fontSize) || fsPx) / fsPx : Math.min(1.0, latScale * 0.95);
    // `vertical-align` of the Latin run resolves to px: the solver places Latin contours on the same scanlines as the DOM
    const latShiftPx = latProbe ? parseFloat(latCs.verticalAlign) : 0;
    const latShiftEm = Number.isFinite(latShiftPx) ? latShiftPx / fsPx : 0;
    const fw = parseInt(cs.fontWeight, 10) || 600;
    const isDark =
      host.classList.contains("ed-on-dark") || Boolean(host.closest(".dark, [data-theme='dark']"));
    const toneAttr =
      optEl.getAttribute("data-ed-tone") ??
      host.getAttribute("data-ed-tone") ??
      host.closest?.("[data-ed-tone]")?.getAttribute("data-ed-tone") ??
      "neutral";
    const tone = toneAttr;
    const presetAttr =
      optEl.getAttribute("data-ed-preset") ??
      host.getAttribute("data-ed-preset") ??
      host.closest?.("[data-ed-preset]")?.getAttribute("data-ed-preset") ??
      null;
    const presetDef = getMediumPreset(presetAttr);
    const strengthAttr = optEl.getAttribute("data-ed-strength") ?? host.getAttribute("data-ed-strength");
    const strength = resolveOpticalStrength(strengthAttr, presetDef ? presetDef.heading.strength : 1);
    const paltActive = isFontFeatureEnabled(cs.fontFeatureSettings, "palt");
    const vpalActive = isFontFeatureEnabled(cs.fontFeatureSettings, "vpal");
    const tcyEnabled = optEl.getAttribute("data-ed-tcy") !== "false" && host.getAttribute("data-ed-tcy") !== "false";
    // Figures are measured as the page sets them (proportional on `.ed-optical .ed-latin`)
    const proportionalNums = latProbe ? String(latCs.fontVariantNumeric || "").includes("proportional-nums") : true;

    const unitEls = Array.from(visualRoot.querySelectorAll("[data-ed-u]"));
    if (unitEls.length >= 2) {
      const text = unitEls.map((el) => el.textContent || "").join("");
      // Unicode-range webfont slices load lazily: ensure both line glyphs and reference ideographs (`国東永書`)
      // are real before measuring pixels (so pure-kana headings never fall back to a system font rhythm).
      await ensureFontsForText(`${fw} ${fsPx}px ${cs.fontFamily}`, `${text}${REFERENCE_IDEOGRAPHS.join("")}`);
      if (latProbe) await ensureFontsForText(`${fw} ${latFsPx}px ${latCs.fontFamily}`, text);
      const solved = isVertical
        ? solveVerticalCanvasOpticalKerning(text, {
            fontSizePx: fsPx,
            fontWeight: fw,
            darkMode: isDark,
            tone,
            strength,
            fontFamily: cs.fontFamily,
            vpalActive,
            tcy: tcyEnabled,
          })
        : solveCanvasOpticalKerning(text, {
            fontSizePx: fsPx,
            fontWeight: fw,
            darkMode: isDark,
            tone,
            strength,
            fontFamily: cs.fontFamily,
            latinFontFamily: latCs.fontFamily,
            latinScale: latScale,
            latinShiftEm: latShiftEm,
            capsScale,
            paltActive,
            proportionalNums,
            fontVariationSettings: cs.fontVariationSettings,
          });
      if (solved.length === unitEls.length) {
        pending.push({ optEl, host, unitEls, solved, isVertical });
      }
    }
  }

  const blockSize = (el) => {
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height };
  };
  // `allowReflow: false`: a heading whose line count the measured kerning would change keeps its server-rendered spacing
  // (`data-ed-hydrated="kept-ssr"`), so nothing below it moves. By default every heading is kerned.
  const keepLines = opts.allowReflow === false;
  const before = keepLines ? pending.map((p) => blockSize(p.host)) : [];
  const saved = [];
  for (const { optEl, unitEls, solved, isVertical } of pending) {
    saved.push(
      unitEls.map((el) => ({
        ls: el.style.letterSpacing,
        wr: el.style.getPropertyValue("--ed-wao-right"),
        ms: el.style.marginInlineStart,
        end: el.getAttribute("data-ed-end"),
      }))
    );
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
      if (i === 0) {
        if (s.leadTrimEm) el.style.marginInlineStart = `${s.leadTrimEm}em`;
        else el.style.removeProperty("margin-inline-start");
      }
      if (i === solved.length - 1) el.setAttribute("data-ed-end", "1");
      else el.removeAttribute("data-ed-end");
    }
    optEl.setAttribute("data-ed-hydrated", isVertical ? "htls-vertical-canvas" : "htls-canvas");
    updated++;
  }

  if (keepLines) {
    for (let k = 0; k < pending.length; k++) {
      const { optEl, host, unitEls, isVertical } = pending[k];
      const now = blockSize(host);
      const moved = isVertical ? Math.abs(now.w - before[k].w) > 0.5 : Math.abs(now.h - before[k].h) > 0.5;
      if (!moved) continue;
      unitEls.forEach((el, i) => {
        const o = saved[k][i];
        if (o.ls) el.style.letterSpacing = o.ls;
        else el.style.removeProperty("letter-spacing");
        if (o.wr) el.style.setProperty("--ed-wao-right", o.wr);
        else el.style.removeProperty("--ed-wao-right");
        if (o.ms) el.style.marginInlineStart = o.ms;
        else el.style.removeProperty("margin-inline-start");
        if (o.end === null) el.removeAttribute("data-ed-end");
        else el.setAttribute("data-ed-end", o.end);
      });
      optEl.setAttribute("data-ed-hydrated", "kept-ssr");
      updated--;
    }
  }
  alignVerticalFigures(root, { force: true });
  settleEmphasisMarks(root);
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
    tcy = true,
  } = options;

  const units = tokenizeOpticalUnits(rawText, { fontFamily, direction });
  if (units.length === 0) return [];
  const ctxOff = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  // Neutral SSR output (both horizontal & vertical): without pixels there is no geometry to solve, so no pair is
  // moved by what character it is. Only the context offset (size / weight / tone / dark mode — the same for every
  // glyph) is applied between Japanese glyphs until `<canvas>` hydration solves the real contours.
  const isJp = (k) => k === "kanji" || k === "hiragana" || k === "katakana" || k === "small_kana" || k === "chouon";
  return units.map((u, idx) => {
    const clean = u.replace(/[\u2060\u00a0 ]/g, "");
    const k1 = direction === "vertical" && tcy && VERTICAL_TCY_RE.test(clean) && !u.includes(" ") ? "tcy" : classifyChar(u);
    if (idx === units.length - 1) return { char: u, kind: k1, trackingEm: 0, measured: false };
    const k2 = classifyChar(units[idx + 1]);
    const tr = isJp(k1) && isJp(k2) ? Number(ctxOff.toFixed(4)) : 0;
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
export function groupOpticalRuns(kernedNodes, wbrIndices = new Set(), { direction = "horizontal", tcy = true } = {}) {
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
    if (direction === "vertical" && tcy && (n.kind === "tcy" || (VERTICAL_TCY_RE.test(clean) && !n.char.includes(" ")))) {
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
      const run = {
        type: "latin",
        text: n.char,
        pureLatin: !hasAnyCjk,
        trackingEm: n.trackingEm || 0,
      };
      // A plain number of three or more digits in vertical text (`2026年`): class `ed-vnum`, see `wao-tokens.mjs`
      if (direction === "vertical" && VERTICAL_LONG_NUMBER_RE.test(clean)) run.figure = "long";
      runs.push(run);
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
