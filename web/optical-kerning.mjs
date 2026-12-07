/**
 * optical-kerning.mjs — Pairwise Optical Letter-Spacing Engine (v3.1)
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
 *   The vertical solver (`solveVerticalCanvasOpticalKerning`) still uses the earlier per-glyph margin model.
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

function syncCanvasTypography(canvas, featureSettings, variationSettings) {
  if (_LAST_CANVAS_FEAT !== featureSettings) {
    canvas.style.fontFeatureSettings = featureSettings;
    _LAST_CANVAS_FEAT = featureSettings;
  }
  if (variationSettings !== undefined && _LAST_CANVAS_VAR !== variationSettings) {
    canvas.style.fontVariationSettings = variationSettings;
    _LAST_CANVAS_VAR = variationSettings;
  }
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

  const { canvas, ctx } = env;
  syncCanvasTypography(canvas, '"kern" 1, "liga" 1');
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
  const { canvas, ctx } = env;

  // Only write DOM styles when feature/variation strings change, avoiding redundant Blink style recalcs per glyph.
  // A `<canvas>` draws variable fonts at the optical size of its own raster size (`S` px); the caller passes
  // the `opsz` of the size the DOM really renders so sidebearings and heights match the page.
  syncCanvasTypography(canvas, featureSettings, variationSettings);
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
    empty: false,
  };
  _GLYPH_CACHE.set(cacheKey, raw);
  return raw;
}

// ---------------------------------------------------------------------------
// 2. Pairwise Optical Gap Model (pure math — no DOM, no character tables)
// ---------------------------------------------------------------------------
//
// Every boundary between two adjacent units is solved by ONE rule, whatever the glyphs are
// (kanji, kana, Latin capitals or lowercase, digits, commas, brackets):
//
//   1. Each glyph side is a per-scanline "white" profile measured from real pixels: the distance from
//      the advance edge to the first ink on that scanline (`Infinity` where the scanline has no ink).
//   2. A glyph owns the white inside its own concavities only up to `depthEm` from its outermost ink,
//      and open scanlines are closed at 45° (a 2D proximity envelope — HT Letterspacer's `setDepth` +
//      `diagonize`, but evaluated on the FACING contours of the actual pair instead of one glyph at a time).
//   3. The perceived gap of a pair is a blend of AREA (mean distance between the two facing envelopes)
//      and PROXIMITY (their closest approach): `G = (1 - w) * mean + w * min`.
//   4. The target is the font's own rhythm: the mean `G` of its full-face ideographs at natural metrics.
//      `delta = target - G`, so dense kanji pairs solve to ~0 by themselves while sparse kana, diagonals,
//      bars, lowercase x-height shapes and the dead half of full-width punctuation close up — and pairs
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
  // of its own ink — `markPauseRatio` of the optical size of a short mark (the square root of its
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
});

/**
 * Close a per-scanline white profile into the glyph's own territory envelope.
 * @param {ArrayLike<number>} white  distance from the advance edge to the first ink per scanline (`Infinity` = no ink)
 * @param {object} opts  `depthEm`, `stepEm` (horizontal em per scanline at 45°), `fallbackMin` (used when the band holds no ink),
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
 * Returns `{ mean, min, proj, gap, nearRow, coreRows }` — `mean` is the area term, `min` the closest 2D approach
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
 * (advance edge to ink box), `inkW`, `inkH` and `inkArea` (silhouette area in em², the ink box when omitted).
 * Returns `{ lead, trail }` — the extra white kept beyond the tightening floor on that side; both are 0 for a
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
    }

    // 4. Tsume removes excess white: the perceived gap is pulled DOWN to the font's own rhythm, never up.
    let tighten = Math.min(0, reference.targetGap + extra + openAir - g.gap + model.deadbandEm);
    if (a.fullBody && b.fullBody) tighten *= model.fullBodyStrength;
    tighten *= strength;
    const wanted = tighten;

    // ...and stops at the first of these floors:
    // (a) the closest approach of the two envelopes reaches the font's own ink gap
    const stopApproach = model.minApproachRatio * reference.minInk + extra + approachAir - wedgeRelief - g.min;
    // (b) the true 2D distance between the two inks reaches the font's own ink clearance (two parallel
    //     diagonals are closer than any single scanline shows)
    let stopEuclid = -Infinity;
    if (formed && reference.minEuclid > 0) {
      const radius = model.euclidRatio * reference.minEuclid + extra + model.euclidAirShare * approachAir - wedgeRelief;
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
    let d = (open > 0 ? open : tighten) + contextEm;
    // ...and two formed inks are never left closer than `minInkClearanceEm` in 2D, whether the font set them
    // so or the context offset would
    let clearance = -Infinity;
    if (formed && model.minInkClearanceEm > 0) {
      clearance = measureEuclidStop(a.rawTrail, b.rawLead, model.minInkClearanceEm, stepEm) - kern;
      if (clearance > 0) clearance *= strength;
    }
    const cleared = d < clearance;
    if (cleared) d = clearance;
    delta[i] = Math.max(-model.maxTightenEm, Math.min(model.maxOpenEm, d));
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
      g.trace = { wanted, stopApproach, stopEuclid, stopProj, stopPitch, stopPause, extra, openAir, approachAir, heavyAir, wedgeRelief, wallOpen, open, beta };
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
  const { fontFamily = "sans-serif", strength = 1 } = options;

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
    hSpan: raw.bodySpan,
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
    tcy = true,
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
    if (tcy && VERTICAL_TCY_UNIT_RE.test(clean) && !u.includes(" ")) return "tcy";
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

    // A small mark that floats in the middle of its own body (ink no larger than `markMaxInkEm` both ways, equal
    // white above and below — the geometry of a middle dot): gentle balanced cushion (~0.285em) on both sides
    const isCenteredMark = (m) =>
      m.hSpan !== undefined &&
      m.vSpan <= OPTICAL_MODEL.markMaxInkEm &&
      m.hSpan <= OPTICAL_MODEL.markMaxInkEm &&
      Math.abs(m.tsb - m.bsb) <= 0.12 * m.vAdv;
    if ((isCenteredMark(m1) && k2 !== "space" && !k2.startsWith("punct_")) || (isCenteredMark(m2) && k1 !== "space" && !k1.startsWith("punct_"))) {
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
    // `vertical-align` of the Latin run resolves to px: the solver places Latin contours on the same scanlines as the DOM
    const latShiftPx = latProbe ? parseFloat(latCs.verticalAlign) : 0;
    const latShiftEm = Number.isFinite(latShiftPx) ? latShiftPx / fsPx : 0;
    const fw = parseInt(cs.fontWeight, 10) || 600;
    const isDark =
      host.classList.contains("ed-on-dark") || Boolean(host.closest(".dark, [data-theme='dark']"));
    const tone = host.getAttribute("data-ed-tone") || "neutral";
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
            fontFamily: cs.fontFamily,
            vpalActive,
            tcy: tcyEnabled,
          })
        : solveCanvasOpticalKerning(text, {
            fontSizePx: fsPx,
            fontWeight: fw,
            darkMode: isDark,
            tone,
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
    const k1 = direction === "vertical" && tcy && VERTICAL_TCY_UNIT_RE.test(clean) && !u.includes(" ") ? "tcy" : classifyChar(u);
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
    if (direction === "vertical" && tcy && (n.kind === "tcy" || (VERTICAL_TCY_UNIT_RE.test(clean) && !n.char.includes(" ")))) {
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
    const fitKey = `${dim}|${cs.fontSize}|${(el.textContent || "").length}`;
    if (el._edFitDim === dim && el._edFitKey === fitKey) continue;

    el.style.removeProperty("--ed-fit-offset");
    const base = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
    if (base.lineCount < 2 || (base.maxStretch <= 0.165 && base.minExtra >= -0.025 && base.lastCoreLen > 3)) {
      el._edFitDim = dim;
      el._edFitKey = fitKey;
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
    el._edFitKey = fitKey;
  }
  return adjusted;
}

export function observeProseHakogumi(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return () => {};
  fitProseParagraphs(root);
  if (typeof ResizeObserver === "undefined") return () => {};
  const target = root === document ? document.documentElement : root;
  const initRect = target.getBoundingClientRect();
  let lastW = Math.round(initRect.width);
  let lastH = Math.round(initRect.height);
  const ro = new ResizeObserver(() => {
    const r = target.getBoundingClientRect();
    const curW = Math.round(r.width);
    const curH = Math.round(r.height);
    if (curW !== lastW || curH !== lastH) {
      lastW = curW;
      lastH = curH;
      fitProseParagraphs(root);
    }
  });
  ro.observe(target);
  return () => ro.disconnect();
}
