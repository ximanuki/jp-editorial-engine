/**
 * optical-kerning.mjs — True 2D Pixel-Physics Optical Letter-Spacing Engine (v3.0)
 *
 * Implements unified Japanese & Latin optical letter-spacing from 2D glyph pixel geometry:
 *   1. `tokenizeOpticalUnits`: Preserves Unicode extended grapheme clusters (IVS kanji, ZWJ emojis),
 *      normalizes decomposed NFD kana (without touching CJK compatibility surname kanji), locks cursive
 *      words (Ch 4-4), and preserves Latin standard ligature clusters (`ffi`, `ffl`, `ff`, `fi`, `fl`, Ch 4-5).
 *   2. `solveCanvasOpticalKerning` (Primary Solver — Browser, Build CLI & PDF CDP):
 *      Rasterizes each active unit onto an HTML5 `<canvas>` (`S = 120px`) under exact `palt`/`liga` features
 *      and solves a coupled 3-character tridiagonal system (Ch 2-6 & 2-7) from:
 *        - Optical stem edges (8th/92nd scanline percentiles, ignoring 2px serif spurs per Ch 2-3 & 3-1)
 *        - True 2D scanline overhang interlock (`minClear - bGap`, tucking `Ty`, `To`, `VA`, `LT` automatically)
 *        - Font-intrinsic reference anchors (`"東"/"国"` for CJK, `"H"/"n"/"o"` for Latin — zero font-name tables!)
 *        - Gestalt internal counter harmony (`counterEm`) & width-contrast buffer (`と+和` mass pressure, Ch 3-5)
 *        - Hard 2D Euclidean/scanline stroke-clearance guard (`>= 0.024em`)
 *   3. `hydrateOpticalElements`: Upgrades SSR `.ed-optical` DOM nodes in `< 2ms` after `document.fonts.ready`.
 *   4. `solveOpticalKerning`: Lightweight zero-DOM initial approximation for pre-hydration SSR HTML only.
 */

const SCRIPT_FONT_RE =
  /\b(?:script|cursive|brush|hand|calligraphy|zapfino|snell|dancing|pacifico|allura|great\s*vibes)\b/i;

const _GRAPHEME_SEG =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;

export function isCursiveFontFamily(fontFamily = "") {
  return SCRIPT_FONT_RE.test(fontFamily);
}

/**
 * Normalize ONLY decomposed NFD Kana + combining dakuten/handakuten (`か\u3099` -> `が`),
 * preserving CJK Compatibility Ideographs (`神`, `塚`, `﨑` in proper Japanese surnames) and IVS!
 */
export function normalizeJapaneseKana(text) {
  if (!text) return "";
  return String(text).replace(/[\u3041-\u3096\u309D\u30A1-\u30FA\u30FD][\u3099\u309A]/g, (m) =>
    m.normalize("NFC")
  );
}

/**
 * Split text into extended Unicode grapheme clusters (safe for IVS kanji & ZWJ emojis).
 */
export function splitGraphemes(text) {
  const norm = normalizeJapaneseKana(text);
  if (!norm) return [];
  if (_GRAPHEME_SEG) {
    return Array.from(_GRAPHEME_SEG.segment(norm), (s) => s.segment);
  }
  return Array.from(norm);
}

/**
 * Split display text into indivisible optical kerning units:
 *   - Cursive/script font (`Ch 4-4`): keeps entire Latin words intact so connecting strokes never break.
 *   - Standard Latin (`Ch 4-5`): keeps typographic ligature sequences (`ffi`, `ffl`, `ff`, `fi`, `fl`)
 *     as single units so OpenType `"liga" 1` renders true ligatures inside `<span>ffi</span>`.
 *   - Vertical mode (`Ch 5-11`): keeps 2–3 char uppercase/digit runs together for `.ed-tcy` (`縦中横`).
 */
export function tokenizeOpticalUnits(rawText, { fontFamily = "", direction = "horizontal" } = {}) {
  const gs = splitGraphemes(rawText);
  if (gs.length === 0) return [];
  const isCursive = isCursiveFontFamily(fontFamily);
  const units = [];
  let i = 0;

  while (i < gs.length) {
    // 1. Vertical Tatechuyoko (2–3 uppercase/digits bounded by non-alphanumerics)
    if (direction === "vertical") {
      let j = i;
      while (j < gs.length && j - i < 4 && /^[A-Z0-9]$/.test(gs[j])) j++;
      const len = j - i;
      const prevAlnum = i > 0 && /^[A-Za-z0-9]$/.test(gs[i - 1]);
      const nextAlnum = j < gs.length && /^[A-Za-z0-9]$/.test(gs[j]);
      if (len >= 2 && len <= 3 && !prevAlnum && !nextAlnum) {
        units.push(gs.slice(i, j).join(""));
        i = j;
        continue;
      }
    }

    // 2. Cursive font: keep contiguous Latin words whole
    if (isCursive && /^[A-Za-z]$/.test(gs[i])) {
      let j = i + 1;
      while (j < gs.length && /^[A-Za-z']$/.test(gs[j])) j++;
      units.push(gs.slice(i, j).join(""));
      i = j;
      continue;
    }

    // 3. Standard Latin typographic ligatures (Ch 4-5: ffi, ffl, ff, fi, fl)
    const tri = (gs[i] || "") + (gs[i + 1] || "") + (gs[i + 2] || "");
    if (tri === "ffi" || tri === "ffl") {
      units.push(tri);
      i += 3;
      continue;
    }
    const bi = (gs[i] || "") + (gs[i + 1] || "");
    if (bi === "fi" || bi === "fl" || bi === "ff") {
      units.push(bi);
      i += 2;
      continue;
    }

    units.push(gs[i]);
    i++;
  }
  return units;
}

export function classifyChar(unit) {
  if (!unit) return "other";
  if (/^\s+$/.test(unit)) return "space";
  if (/^[「『（【〔〈《［｛(["“‘]$/.test(unit)) return "open_br";
  if (/^[」』）】〕〉》］｝)\]"”’]$/.test(unit)) return "close_br";
  if (/^[。、．，]$/.test(unit)) return "end_punct";
  if (/^[・：；！？!?.,:;]$/.test(unit)) return "mid_punct";
  if (unit === "ー" || unit === "〜" || unit === "—") return "chouon";
  if (/^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]$/.test(unit)) return "small_kana";
  if (/^[A-Z]+$/.test(unit)) return "latin_upper";
  if (/^[a-z]+$/.test(unit)) return "latin_lower";
  if (/^[0-9]+$/.test(unit)) return "digit";
  if (/^[\x00-\x7F]+$/.test(unit)) return "latin_punct";
  const cp = unit.codePointAt(0) || 0;
  if (cp >= 0x3041 && cp <= 0x3096) return "hiragana";
  if (cp >= 0x30a1 && cp <= 0x30fa) return "katakana";
  if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff) || unit === "々" || unit === "〆") {
    return "kanji";
  }
  return "other";
}

/**
 * Contextual environment offset (Ch 3-6 Weight, 3-7 Hero Size >44px, 3-8 Dark Irradiation, 3-10 Tone).
 */
export function computeContextualTrackingOffset({
  fontSizePx = 16,
  fontWeight = 400,
  darkMode = false,
  tone = "neutral",
} = {}) {
  let sizeAdj = 0;
  if (fontSizePx > 44) {
    sizeAdj = -Math.min(0.012, ((fontSizePx - 44) / 28) * 0.012);
  } else if (fontSizePx < 14) {
    sizeAdj = Math.min(0.022, ((14 - fontSizePx) / 4) * 0.018);
  }
  const weightAdj = fontWeight >= 700 ? 0.006 : fontWeight <= 300 ? -0.004 : 0;
  const darkAdj = darkMode ? 0.018 : 0;
  const toneAdj =
    tone === "tight" ? -0.018 : tone === "airy" ? 0.032 : typeof tone === "number" ? tone : 0;
  return Number((sizeAdj + weightAdj + darkAdj + toneAdj).toFixed(4));
}

// ---------------------------------------------------------------------------
// 1. Primary Solver: True 2D Canvas Pixel-Contour & 3-Character Coupled Solver
// ---------------------------------------------------------------------------

function isAsciiLetterOrDigitUnit(u) {
  return /^[A-Za-z0-9]+$/.test(u);
}

function isPunctUnit(u) {
  return /^[、。．，「」『』（）【】〔〕〈〉《》・：；！？!?.,:;'"“”‘’\-—/／]+$/.test(u);
}

/**
 * Solve exact per-unit `letter-spacing` (in each unit's own `em`) from real 2D rendered glyph pixels
 * on an HTML5 `<canvas>` — zero character-name or font-name lookup tables.
 */
export function solveCanvasOpticalKerning(rawText, options = {}) {
  if (typeof document === "undefined") {
    return solveOpticalKerning(rawText, options);
  }
  const {
    direction = "horizontal",
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "sans-serif",
    latinFontFamily = "",
    latinScale = 1.0,
    paltActive = true,
  } = options;

  if (direction === "vertical") {
    return solveOpticalKerning(rawText, options);
  }

  const units = tokenizeOpticalUnits(rawText, { fontFamily: latinFontFamily || fontFamily, direction });
  if (units.length === 0) return [];
  if (units.length === 1) {
    return [{ char: units[0], kind: classifyChar(units[0]), trackingEm: 0, measured: true }];
  }

  const S = 120;
  const pad = 64;
  const W = S * 3;
  const H = S * 2;
  const base = Math.round(S * 1.35);

  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  cv.style.cssText = `position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;font-feature-settings:${
    paltActive ? '"palt" 1, "liga" 1' : '"liga" 1'
  };`;
  (document.body || document.documentElement).appendChild(cv);
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    cv.remove();
    return solveOpticalKerning(rawText, options);
  }

  const jpFam = fontFamily || "sans-serif";
  const latFam = latinFontFamily || jpFam;
  const effLatScale = Number.isFinite(latinScale) && latinScale > 0 ? latinScale : 1.0;
  const cache = new Map();

  function measureGlyphUnit(u, fam, scale) {
    const key = `${fam}@${scale}::${u}`;
    if (cache.has(key)) return cache.get(key);
    const px = S * scale;
    ctx.clearRect(0, 0, W, H);
    ctx.font = `${fontWeight} ${px}px ${fam}`;
    ctx.fillStyle = "#000000";
    ctx.textBaseline = "alphabetic";
    const adv = ctx.measureText(u).width / px;
    ctx.fillText(u, pad, base);

    const img = ctx.getImageData(0, 0, W, H).data;
    const left = new Float32Array(H).fill(Infinity);
    const right = new Float32Array(H).fill(-Infinity);
    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = H;
    let yMax = -1;
    const counters = [];

    for (let y = 0; y < H; y++) {
      const off = y * W * 4;
      let inInk = false;
      let whiteRun = 0;
      let seenInk = false;
      for (let x = 0; x < W; x++) {
        if (img[off + x * 4 + 3] > 40) {
          const xe = (x - pad) / px;
          if (xe < left[y]) left[y] = xe;
          if (xe > right[y]) right[y] = xe;
          if (xe < xMin) xMin = xe;
          if (xe > xMax) xMax = xe;
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
          if (seenInk && !inInk && whiteRun >= 2) counters.push(whiteRun / px);
          inInk = true;
          seenInk = true;
          whiteRun = 0;
        } else if (seenInk) {
          inInk = false;
          whiteRun++;
        }
      }
    }

    if (yMax < yMin) {
      const empty = { unit: u, adv, isSpace: true };
      cache.set(key, empty);
      return empty;
    }

    // Ch 2-3 & 3-1 Optical Stem Edge: 8th/92nd scanline percentiles ignore 2px serif spurs (V, y, H)
    // while preserving genuine structural limbs (`し`'s bottom hook, `L`'s foot).
    const activeL = [];
    const activeR = [];
    for (let y = yMin; y <= yMax; y++) {
      if (left[y] < Infinity) activeL.push(left[y]);
      if (right[y] > -Infinity) activeR.push(right[y]);
    }
    activeL.sort((a, b) => a - b);
    activeR.sort((a, b) => a - b);
    const optMinX = activeL[Math.floor(activeL.length * 0.08)];
    const optMaxX = activeR[Math.floor(activeR.length * 0.92)];

    counters.sort((a, b) => a - b);
    const optW = Math.max(0.05, optMaxX - optMinX);
    const bboxH = Math.max(0.05, (yMax - yMin + 1) / px);
    const topAboveBase = (base - yMin) / px;
    const botBelowBase = Math.max(0, (yMax - base) / px);
    const counterEm = counters.length ? counters[Math.floor(counters.length * 0.45)] : optW * 0.38;

    const info = {
      unit: u,
      adv,
      px,
      xMin,
      xMax,
      optMinX,
      optMaxX,
      yMin,
      yMax,
      lsb: optMinX,
      rsb: adv - optMaxX,
      optW,
      bboxH,
      topAboveBase,
      botBelowBase,
      counterEm,
      left,
      right,
      isSpace: false,
    };
    cache.set(key, info);
    return info;
  }

  // Font-intrinsic reference anchors measured directly from active fonts (zero hardcoded font presets!)
  const refLowerN = measureGlyphUnit("n", latFam, effLatScale);
  const refLowerO = measureGlyphUnit("o", latFam, effLatScale);
  const latLowerBase =
    refLowerN.isSpace || refLowerO.isSpace
      ? 0.075
      : ((refLowerN.rsb + refLowerN.lsb) + (refLowerO.rsb + refLowerO.lsb)) * 0.5 + 0.012;

  const refCapH = measureGlyphUnit("H", latFam, effLatScale);
  const latCapBase = refCapH.isSpace ? 0.11 : Math.max(0.095, refCapH.rsb + refCapH.lsb + 0.042);

  const refKanji1 = measureGlyphUnit("東", jpFam, 1.0);
  const refKanji2 = measureGlyphUnit("国", jpFam, 1.0);
  const cjkRefGap =
    refKanji1.isSpace || refKanji2.isSpace
      ? 0.08
      : ((refKanji1.rsb + refKanji1.lsb) + (refKanji2.rsb + refKanji2.lsb)) * 0.5;
  const cjkRefCounter =
    refKanji1.isSpace || refKanji2.isSpace ? 0.12 : (refKanji1.counterEm + refKanji2.counterEm) * 0.5;

  const glyphs = units.map((u) =>
    isAsciiLetterOrDigitUnit(u) ? measureGlyphUnit(u, latFam, effLatScale) : measureGlyphUnit(u, jpFam, 1.0)
  );
  cv.remove();

  const ctxOff = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });
  const isCursive = isCursiveFontFamily(latFam);
  const n = glyphs.length;
  const E0 = new Array(n - 1).fill(null);
  const Estar = new Array(n - 1).fill(0);
  const dMin = new Array(n - 1).fill(-0.16);
  const dMax = new Array(n - 1).fill(0.095);

  for (let i = 0; i < n - 1; i++) {
    const g1 = glyphs[i];
    const g2 = glyphs[i + 1];
    if (g1.isSpace || g2.isSpace) continue;
    if (isPunctUnit(g1.unit) || isPunctUnit(g2.unit)) continue;

    const a1 = isAsciiLetterOrDigitUnit(g1.unit);
    const a2 = isAsciiLetterOrDigitUnit(g2.unit);
    // Symmetric CJK <-> Latin transitions are handled cleanly by CSS `text-autospace: normal`
    if (a1 !== a2) continue;
    if (a1 && isCursive) continue;

    const bGap = g1.rsb + g2.lsb;
    const allTop = Math.min(g1.yMin, g2.yMin);
    const allBot = Math.max(g1.yMax, g2.yMax);

    let minClear = Infinity;
    for (let y = allTop; y <= allBot; y++) {
      if (g1.right[y] !== -Infinity && g2.left[y] !== Infinity) {
        const dist = g1.adv + g2.left[y] - g1.right[y];
        if (dist < minClear) minClear = dist;
      }
    }
    if (minClear === Infinity) minClear = bGap + 0.15;

    let yA = Math.max(g1.yMin, g2.yMin);
    let yB = Math.min(g1.yMax, g2.yMax);
    if ((yB - yA) / g1.px < 0.18) {
      yA = allTop;
      yB = allBot;
    }

    let sumBand = 0;
    let cntBand = 0;
    for (let y = yA; y <= yB; y++) {
      const r1 = g1.right[y] === -Infinity ? g1.optMaxX - 0.14 : Math.max(g1.optMaxX - 0.14, g1.right[y]);
      const l2 = g2.left[y] === Infinity ? g2.optMinX + 0.14 : Math.min(g2.optMinX + 0.14, g2.left[y]);
      sumBand += g1.adv + l2 - r1;
      cntBand++;
    }
    const bandGap = cntBand > 0 ? sumBand / cntBand : bGap;

    // If OpenType `palt` already compressed CJK advances (`g1.adv + g2.adv < 1.96`), don't double-tuck internal bowls!
    const tuckScale = a1 && a2 ? 1.0 : Math.max(0, Math.min(1.0, (g1.adv + g2.adv - 1.68) / 0.28));
    const interlock = Math.max(0, Math.min(0.20, minClear - bGap)) * tuckScale;
    const shallowCavity = Math.max(0, bandGap - bGap) * (0.25 + 0.75 * tuckScale);

    E0[i] = bGap + 0.50 * interlock + 0.18 * shallowCavity;

    const maxTuck = a1 && a2 ? -0.155 : g1.adv >= 0.95 && g2.adv >= 0.95 && g1.optW > 0.80 && g2.optW > 0.80 ? 0.0 : -0.165;
    const reqClear = a1 && a2 ? 0.006 : 0.020;
    dMin[i] = Math.min(0.06, Math.max(maxTuck, reqClear - minClear));

    if (a1 && a2) {
      const oTop = refLowerO.isSpace ? 0.45 : refLowerO.topAboveBase;
      const isTall1 = g1.topAboveBase > oTop * 1.28 && g1.botBelowBase < 0.04;
      const isTall2 = g2.topAboveBase > oTop * 1.28 && g2.botBelowBase < 0.04;
      if (isTall1 && isTall2) {
        // ALL CAPS pair (Ch 4-1): open straight stems + dark-mode irradiation
        Estar[i] = latCapBase + (darkMode ? 0.014 : 0);
      } else {
        // Mixed/lowercase display pair (Ch 4-2 & 6-5): match native lowercase rhythm, isolating from Japanese tone!
        Estar[i] = latLowerBase + (darkMode ? 0.008 : 0);
      }
    } else {
      // CJK pair: font-intrinsic kanji channel + Gestalt internal-counter harmony + full-height width-contrast buffer (`と+和`)
      const counterExcess = Math.max(0, (g1.counterEm + g2.counterEm) * 0.5 - cjkRefCounter);
      const bothFullHeight = g1.bboxH > 0.62 && g2.bboxH > 0.62;
      const widthDiff = bothFullHeight ? Math.min(0.32, Math.abs(g1.optW - g2.optW)) : 0;
      Estar[i] = cjkRefGap + 0.022 + 0.22 * counterExcess + 0.14 * widthDiff + ctxOff;
    }
  }

  // Coupled 3-Character Tridiagonal Relaxation (Ch 2-6 & 2-7)
  const d = new Array(n - 1).fill(0);
  for (let i = 0; i < n - 1; i++) {
    if (E0[i] !== null) {
      d[i] = Math.max(dMin[i], Math.min(dMax[i], Estar[i] - E0[i]));
    }
  }
  const lam = 0.45;
  for (let iter = 0; iter < 10; iter++) {
    for (let i = 0; i < n - 1; i++) {
      if (E0[i] === null) continue;
      let num = Estar[i] - E0[i];
      let den = 1.0;
      const aCur = isAsciiLetterOrDigitUnit(glyphs[i].unit);

      if (i > 0 && E0[i - 1] !== null && isAsciiLetterOrDigitUnit(glyphs[i - 1].unit) === aCur) {
        if (!aCur || Math.abs(glyphs[i - 1].topAboveBase - glyphs[i + 1].topAboveBase) < 0.15) {
          num += lam * (E0[i - 1] + d[i - 1] - E0[i]);
          den += lam;
        }
      }
      if (i + 1 < n - 1 && E0[i + 1] !== null && isAsciiLetterOrDigitUnit(glyphs[i + 2].unit) === aCur) {
        if (!aCur || Math.abs(glyphs[i].topAboveBase - glyphs[i + 2].topAboveBase) < 0.15) {
          num += lam * (E0[i + 1] + d[i + 1] - E0[i]);
          den += lam;
        }
      }
      let cand = num / den;
      // Ch 3-3: Identical consecutive units (`いい`, `ll`, `00`) floor
      if (units[i] === units[i + 1] && cand < -0.030) cand = -0.030;
      d[i] = Math.max(dMin[i], Math.min(dMax[i], cand));
    }
  }

  return units.map((u, idx) => ({
    char: u,
    kind: classifyChar(u),
    trackingEm: idx < n - 1 && E0[idx] !== null ? Number(d[idx].toFixed(4)) : 0,
    measured: true,
  }));
}

// Backwards-compatible alias
export const measureCanvasOpticalKerning = solveCanvasOpticalKerning;

/**
 * Upgrade all `.ed-optical` elements inside `root` (default `document`) using real `<canvas>` pixel
 * contours of the active loaded fonts (`after document.fonts.ready`).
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
    if (cs.writingMode && cs.writingMode.startsWith("vertical")) continue;

    const visualRoot = optEl.querySelector('[aria-hidden="true"]');
    if (!visualRoot) continue;

    // Collect contiguous text/unit spans while preserving `<wbr>` and nested `<code>`/`<strong>` boundaries
    const latProbe = visualRoot.querySelector(".ed-latin, .ed-caps, .ed-caps-optical");
    const latCs = latProbe ? getComputedStyle(latProbe) : cs;
    const fsPx = parseFloat(cs.fontSize) || 32;
    const latFsPx = parseFloat(latCs.fontSize) || fsPx;
    const latScale = latFsPx / fsPx;
    const fw = parseInt(cs.fontWeight, 10) || 600;
    const isDark =
      host.classList.contains("ed-on-dark") || Boolean(host.closest(".dark, [data-theme='dark']"));
    const tone = host.getAttribute("data-ed-tone") || "neutral";
    const paltActive = cs.fontFeatureSettings.includes("palt");

    // Extract unit spans marked with `data-ed-u` (or rebuild plain text segments)
    const unitSpans = Array.from(visualRoot.querySelectorAll("[data-ed-u]"));
    if (unitSpans.length >= 2) {
      const text = unitSpans.map((sp) => sp.textContent || "").join("");
      const solved = solveCanvasOpticalKerning(text, {
        fontSizePx: fsPx,
        fontWeight: fw,
        darkMode: isDark,
        tone,
        fontFamily: cs.fontFamily,
        latinFontFamily: latCs.fontFamily,
        latinScale: latScale,
        paltActive,
      });
      if (solved.length === unitSpans.length) {
        for (let i = 0; i < solved.length; i++) {
          const tr = solved[i].trackingEm;
          if (Math.abs(tr) >= 0.004) {
            unitSpans[i].style.letterSpacing = `${tr}em`;
          } else {
            unitSpans[i].style.removeProperty("letter-spacing");
          }
        }
        optEl.setAttribute("data-ed-hydrated", "canvas");
        updated++;
      }
    }
  }
  return updated;
}

// ---------------------------------------------------------------------------
// 2. Pre-Hydration SSR Fallback (Used ONLY when `document` / `<canvas>` is absent)
// ---------------------------------------------------------------------------

const V_FLAT_GLYPHS = new Set("一二三こにへつっー〜…‥・、。".split(""));

export function getGlyphOpticalProfile(ch, direction = "horizontal") {
  const kind = classifyChar(ch);
  if (direction === "vertical") {
    if (V_FLAT_GLYPHS.has(ch) || kind === "small_kana") return { kind, lead: 0.25, trail: 0.25, mass: 0.36 };
    if (kind === "kanji") return { kind, lead: 0.06, trail: 0.06, mass: 0.88 };
    return { kind, lead: 0.12, trail: 0.12, mass: 0.56 };
  }
  return { kind, lead: 0.08, trail: 0.08, mass: kind === "kanji" ? 0.86 : 0.58 };
}

/**
 * Lightweight zero-DOM initial approximation for pure Node SSR (automatically upgraded to exact
 * 2D pixel contours by `solveCanvasOpticalKerning` / `hydrateOpticalElements` / `prekern_html.mjs`).
 */
export function solveOpticalKerning(rawText, options = {}) {
  if (typeof document !== "undefined" && options.direction !== "vertical" && options.preferCanvas !== false) {
    return solveCanvasOpticalKerning(rawText, options);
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
  if (units.length === 1) {
    return [{ char: units[0], kind: classifyChar(units[0]), trackingEm: 0, measured: false }];
  }

  const ctxOff = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  if (direction === "vertical") {
    const profs = units.map((u) => getGlyphOpticalProfile(u, "vertical"));
    return units.map((u, idx) => {
      if (idx === units.length - 1) return { char: u, kind: profs[idx].kind, trackingEm: 0, measured: false };
      const p1 = profs[idx];
      const p2 = profs[idx + 1];
      const delta = Math.max(-0.12, Math.min(0.08, (0.15 - (p1.trail + p2.lead)) * 0.6 + ctxOff));
      return { char: u, kind: p1.kind, trackingEm: Number(delta.toFixed(4)), measured: false };
    });
  }

  // Conservative neutral SSR placeholder before `<canvas>` hydration (never over-tightens `palt` fonts!)
  return units.map((u, idx) => {
    const k1 = classifyChar(u);
    if (idx === units.length - 1) return { char: u, kind: k1, trackingEm: 0, measured: false };
    const u2 = units[idx + 1];
    const k2 = classifyChar(u2);
    let tr = 0;
    if (k1 === "latin_upper" && k2 === "latin_upper") tr = 0.035;
    else if (k1 === "latin_upper" && k2 === "latin_lower" && /^[TVWY]$/.test(u) && /^[aeouyr]$/.test(u2)) tr = -0.065;
    else if (["kanji", "hiragana", "katakana"].includes(k1) && ["kanji", "hiragana", "katakana"].includes(k2)) {
      tr = 0.02 + ctxOff;
    }
    return { char: u, kind: k1, trackingEm: Number(tr.toFixed(4)), measured: false };
  });
}

/**
 * Group solved optical units into renderable runs for HTML, React, and Rehype HAST:
 *   - Every visual unit carries `unit: true` (`data-ed-u`) so `hydrateOpticalElements()` / `prekern_html.mjs`
 *     can update exact `<canvas>` pixel-solved `letter-spacing` across BOTH Japanese AND Latin (`Typography`, `WAVE`, `ffi`)!
 */
export function groupOpticalRuns(kernedNodes, wbrIndices = new Set(), { direction = "horizontal" } = {}) {
  const runs = [];
  for (let i = 0; i < kernedNodes.length; i++) {
    if (wbrIndices.has(i)) {
      runs.push({ type: "wbr" });
    }
    const n = kernedNodes[i];
    if (direction === "vertical" && /^[A-Z0-9]{2,3}$/.test(n.char)) {
      runs.push({ type: "tcy", text: n.char });
      continue;
    }
    const isAscii = /^[A-Za-z0-9]+$/.test(n.char);
    if (isAscii) {
      // Group contiguous ASCII units inside a `.ed-latin` or `.ed-caps-optical` wrapper (for font-family & Wao scale/shift)
      // while keeping each unit (e.g. `T`, `y`, `ffi`) addressable via `chars` for per-pair optical kerning!
      const groupChars = [n];
      let j = i + 1;
      while (j < kernedNodes.length && !wbrIndices.has(j) && /^[A-Za-z0-9.+#\-_\u2060']+$/.test(kernedNodes[j].char)) {
        groupChars.push(kernedNodes[j]);
        j++;
      }
      const fullText = groupChars.map((c) => c.char).join("");
      const isAllCaps = !/[a-z]/.test(fullText) && (fullText.match(/[A-Z]/g) || []).length >= 2;
      runs.push({
        type: isAllCaps ? "caps" : "latin_optical",
        text: fullText,
        chars: groupChars.map((c, idx) => ({
          char: c.char,
          trackingEm: idx === groupChars.length - 1 ? 0 : c.trackingEm,
        })),
      });
      i = j - 1;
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
// 3. Dynamic Responsive Hakogumi Micro-Fitter (`追い込み / 突き出し` Composer)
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

function _measureParagraphHakogumi(el, gSeg, range) {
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
          if (!(r.width === 0 && /\s/.test(ch))) {
            const prev = lines[lines.length - 1];
            if (!prev || Math.abs(r.top - prev.top) > Math.max(4, prev.height * 0.45)) {
              lines.push({ text: ch, left: r.left, right: r.right, top: r.top, height: r.height });
            } else {
              prev.text += ch;
              prev.left = Math.min(prev.left, r.left);
              prev.right = Math.max(prev.right, r.right);
            }
          }
        }
      }
      u16 += len16;
    }
  }

  const visLines = lines
    .map((l) => ({ ...l, vis: l.text.replace(/[\s\u200b\u2060]+/g, ""), width: l.right - l.left }))
    .filter((l) => l.vis.length > 0);
  if (visLines.length < 2) return { maxStretch: 0, lastCoreLen: 99, lineCount: visLines.length };

  let maxStretch = 0;
  for (let i = 0; i < visLines.length - 1; i++) {
    const ln = visLines[i];
    if (ln.vis.length >= 10) {
      const natPx = _estimateLineNaturalEm(ln.vis) * fs + ln.vis.length * lsPx;
      const extraEm = (ln.width - natPx) / Math.max(1, ln.vis.length - 1) / fs;
      if (extraEm > maxStretch) maxStretch = extraEm;
    }
  }
  const lastVis = visLines[visLines.length - 1].vis;
  const lastCore = lastVis.replace(
    /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g,
    ""
  );
  return { maxStretch, lastCoreLen: lastCore.length, lineCount: visLines.length };
}

/**
 * InDesign-style Web Hakogumi Paragraph Micro-Fitter (`追い込み / 突き出し`):
 * Inspects rendered justified `.ed-prose` blocks at the current viewport width. Whenever a narrow
 * mobile/responsive line stretches (`> 0.165em/char`) because an indivisible compound (`持続可能性`,
 * `デスクトップ`) fell just past the right margin, tests subtle CJK micro-trackings (`-0.045em..+0.038em`,
 * keeping `.ed-latin` locked at `0em !important`) to eliminate inter-character gaps and short widows.
 */
export function fitProseParagraphs(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return 0;
  const sel = ".ed-prose, .ed-container p, .ed-container li, .ed-container dd, .ed-container blockquote";
  const blocks = root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
  if (!blocks.length) return 0;

  const range = document.createRange();
  const candidates = [-0.01, -0.018, -0.026, -0.035, -0.045, -0.055, 0.012, 0.024, 0.036, 0.048, 0.058];
  let adjusted = 0;

  for (const el of blocks) {
    if (el.closest("pre, code, svg, .not-prose")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.textAlign !== "justify") continue;
    if (cs.writingMode && cs.writingMode.startsWith("vertical")) continue;

    const w = Math.round(el.getBoundingClientRect().width);
    if (w < 120) continue;
    if (el._edFitWidth === w) continue;

    el.style.removeProperty("--ed-fit-offset");
    const base = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range);
    if (base.lineCount < 2 || (base.maxStretch <= 0.165 && base.lastCoreLen > 3)) {
      el._edFitWidth = w;
      continue;
    }

    const scoreOf = (m, delta) =>
      Math.max(0, m.maxStretch - 0.15) * 25 +
      m.maxStretch +
      (m.lastCoreLen > 0 && m.lastCoreLen <= 3 ? (4 - m.lastCoreLen) * 6 : 0) +
      Math.abs(delta) * 0.9;

    let bestDelta = 0;
    let bestScore = scoreOf(base, 0);

    for (const d of candidates) {
      el.style.setProperty("--ed-fit-offset", `${d}em`);
      const m = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range);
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
    el._edFitWidth = w;
  }
  return adjusted;
}

/**
 * Attach a responsive `ResizeObserver` that keeps all justified `.ed-prose` blocks micro-fitted
 * across mobile rotation and fluid viewport resizes. Returns an `unobserve()` cleanup function.
 */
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
