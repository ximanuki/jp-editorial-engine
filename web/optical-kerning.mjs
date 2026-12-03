/**
 * optical-kerning.mjs — Optical Letter-Spacing Engine (Chapters 1–5)
 *
 * Implements two-tier hybrid optical spacing based on Japanese & Latin typographic theory:
 *   - Tier A (SSR / Zero-Font-Load Runtime): 4-axis glyph edge/mass topology + 3-character
 *     sliding-window white-area equilibration (`solveOpticalKerning`), supporting both
 *     horizontal (`horizontal-tb`) and vertical (`vertical-rl`) writing modes, upper/lower
 *     overhang interlock (Ch 3-4), identical-glyph floor (Ch 3-3), script/ligature lock (Ch 4-4/4-5),
 *     contextual size/weight/irradiation adaptation (Ch 3-6..3-8), and tone scaling (Ch 3-10).
 *   - Tier B (Browser / Headless Chrome Exact Contour Integrator): Rasterizes real active glyphs
 *     onto an offscreen `<canvas>` and integrates row-by-row inter-glyph white area A_gap(c_i, c_{i+1})
 *     with cavity depth attenuation (`measureCanvasOpticalKerning`), eliminating font-specific
 *     kana/kanji density unevenness without double-tightening fonts that already bake in `palt`.
 */

// ---------------------------------------------------------------------------
// 1. Character Classification & 4-Axis Edge Openness Profiles (Horizontal & Vertical)
// ---------------------------------------------------------------------------

const SMALL_KANA = new Set(
  "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ".split("")
);

// Sparse narrow/open hiragana & katakana with large horizontal side-bearings (Ch 5-1, 5-5, 5-7)
const H_OPEN_BOTH_KANA = new Set("いりこにへノハト丨｜".split(""));
const H_OPEN_LEFT_KANA = new Set("くしつてとらるろわをんスフマムヤユヨラリルレロワヲン".split(""));
const H_OPEN_RIGHT_KANA = new Set("くしつてとへらりるれろイクトヒフヘホリルレ".split(""));
const H_CURVE_KANA = new Set("あいうえおがきぎぐげござじずぜぞだぢづでどなにぬねのはひふへほまみむめもやゆよらりるれろわをん".split(""));

// Flat / short-height glyphs in vertical writing `vertical-rl` (Ch 5-2, 5-11)
const V_FLAT_GLYPHS = new Set("一二三こにへつっー〜…‥・、。".split(""));
const V_TALL_GLYPHS = new Set("しりいくと縦長丨｜".split(""));

// Upper/lower overhang shapes for diagonal/T-shape interlock vs bottom-toe collision guard (Ch 3-4)
const TOP_HEAVY = new Set("TVWY7F「『（【丁下天干庁フワラヲ".split(""));
const BOTTOM_HEAVY = new Set("aeoucmnr.,、。っゃゅょァィゥェォLレムマ".split(""));
const DIAG_RIGHT_DOWN = new Set("AL人入八スフマム".split(""));
const DIAG_LEFT_DOWN = new Set("VWYT7".split(""));
const BOTTOM_RIGHT_TOE = new Set("としにこたなもむれLレムマ人入八大太夫天火文父史".split(""));
const BOTTOM_LEFT_SWEEP = new Set("い人入八大太夫天火文父史スフノハんA".split(""));

const OPEN_BRACKETS = new Set("「『（【〔〈《［｛([“‘".split(""));
const CLOSE_BRACKETS = new Set("」』）】〕〉》］｝)]”’".split(""));
const END_PUNCT = new Set("。、．，".split(""));
const MID_PUNCT = new Set("・：；！？!?".split(""));

const SCRIPT_FONT_RE = /\b(?:script|cursive|brush|hand|calligraphy|zapfino|snell|dancing|pacifico|allura|great\s*vibes)\b/i;

const _GRAPHEME_SEG =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;

/**
 * Normalize ONLY decomposed NFD Kana + combining dakuten/handakuten (`か\u3099` -> `が`),
 * NEVER touching CJK Compatibility Ideographs (`神`, `塚`, `﨑` in proper Japanese surnames) or IVS!
 */
export function normalizeJapaneseKana(text) {
  if (!text) return "";
  return String(text).replace(/[\u3041-\u3096\u309D\u30A1-\u30FA\u30FD][\u3099\u309A]/g, (m) => m.normalize("NFC"));
}

/**
 * Split text into extended Unicode grapheme clusters so IVS kanji (`葛\u{E0100}`) and ZWJ emojis (`👨‍💻`)
 * are NEVER torn apart into separate `<span>` elements.
 */
export function splitGraphemes(text) {
  const norm = normalizeJapaneseKana(text);
  if (!norm) return [];
  if (_GRAPHEME_SEG) {
    return Array.from(_GRAPHEME_SEG.segment(norm), (s) => s.segment);
  }
  return Array.from(norm);
}

export function isCursiveFontFamily(fontFamily = "") {
  return SCRIPT_FONT_RE.test(fontFamily);
}

export function classifyChar(ch) {
  if (!ch) return "other";
  const cp = ch.codePointAt(0) || 0;
  if (/\s/.test(ch)) return "space";
  if (OPEN_BRACKETS.has(ch)) return "open_br";
  if (CLOSE_BRACKETS.has(ch)) return "close_br";
  if (END_PUNCT.has(ch)) return "end_punct";
  if (MID_PUNCT.has(ch)) return "mid_punct";
  if (ch === "ー" || ch === "〜" || ch === "—") return "chouon";
  if (SMALL_KANA.has(ch)) return "small_kana";
  if (cp >= 0x41 && cp <= 0x5a) return "latin_upper";
  if (cp >= 0x61 && cp <= 0x7a) return "latin_lower";
  if (cp >= 0x30 && cp <= 0x39) return "digit";
  if (cp < 0x80) return "latin_punct";
  if (cp >= 0x3041 && cp <= 0x3096) return "hiragana";
  if (cp >= 0x30a1 && cp <= 0x30fa) return "katakana";
  if ((cp >= 0x4e00 && cp <= 0x9fff) || ch === "々" || ch === "〆") return "kanji";
  return "other";
}

/**
 * Estimate optical open counter fraction on [leadEdge, trailEdge, inkMass] in `em` units.
 * `leadEdge` = left (horizontal) or top (vertical);
 * `trailEdge` = right (horizontal) or bottom (vertical).
 */
export function getGlyphOpticalProfile(ch, direction = "horizontal") {
  const kind = classifyChar(ch);

  if (direction === "vertical") {
    // Vertical writing (`vertical-rl`, Ch 5-2 & 5-11)
    if (ch === "ー") return { kind, lead: 0.10, trail: 0.10, mass: 0.35 };
    if (SMALL_KANA.has(ch)) return { kind, lead: 0.28, trail: 0.24, mass: 0.36 };
    if (V_FLAT_GLYPHS.has(ch)) return { kind, lead: 0.26, trail: 0.26, mass: 0.38 };
    if (V_TALL_GLYPHS.has(ch)) return { kind, lead: 0.08, trail: 0.08, mass: 0.62 };
    if (kind === "kanji") return { kind, lead: 0.06, trail: 0.06, mass: 0.88 };
    if (kind === "hiragana") return { kind, lead: 0.13, trail: 0.13, mass: 0.56 };
    if (kind === "katakana") return { kind, lead: 0.16, trail: 0.16, mass: 0.52 };
    if (kind === "open_br") return { kind, lead: 0.34, trail: 0.05, mass: 0.30 };
    if (kind === "close_br" || kind === "end_punct") return { kind, lead: 0.05, trail: 0.38, mass: 0.30 };
    if (kind === "mid_punct") return { kind, lead: 0.24, trail: 0.24, mass: 0.28 };
    return { kind, lead: 0.10, trail: 0.10, mass: 0.65 };
  }

  // Horizontal writing (`horizontal-tb`, Ch 2–5)
  switch (kind) {
    case "kanji": {
      // Low-stroke simple kanji ("一", "二", "十", "人", "入", "八", "大", "口") carry more whitespace than 12-stroke kanji
      if ("一二三七十厂刀力乃了".includes(ch)) return { kind, lead: 0.12, trail: 0.12, mass: 0.45 };
      if ("人入八大太夫天火文父".includes(ch)) return { kind, lead: 0.11, trail: 0.15, mass: 0.58 };
      if ("口日田目品回図国囲固".includes(ch)) return { kind, lead: 0.05, trail: 0.05, mass: 0.86 };
      return { kind, lead: 0.06, trail: 0.06, mass: 0.88 };
    }
    case "small_kana":
      return { kind, lead: 0.25, trail: 0.23, mass: 0.35 };
    case "chouon":
      return { kind, lead: 0.19, trail: 0.19, mass: 0.34 };
    case "hiragana": {
      let lead = 0.13;
      let trail = 0.13;
      if (H_OPEN_BOTH_KANA.has(ch)) {
        lead = 0.21;
        trail = 0.21;
      } else {
        if (H_OPEN_LEFT_KANA.has(ch)) lead = 0.19;
        if (H_OPEN_RIGHT_KANA.has(ch)) trail = 0.20;
      }
      if ("まもむめぬねあおうわ".includes(ch)) {
        lead = 0.11;
        trail = 0.12;
      }
      return { kind, lead, trail, mass: 0.54 };
    }
    case "katakana": {
      let lead = 0.15;
      let trail = 0.15;
      if (H_OPEN_BOTH_KANA.has(ch)) {
        lead = 0.22;
        trail = 0.22;
      } else {
        if (H_OPEN_LEFT_KANA.has(ch)) lead = 0.20;
        if (H_OPEN_RIGHT_KANA.has(ch)) trail = 0.21;
      }
      return { kind, lead, trail, mass: 0.50 };
    }
    case "latin_upper": {
      // Ch 4-1: Straight stems (H, I, M, N) vs Round (O, C, G, Q) vs Diagonal/Open (A, V, W, T, L, Y)
      if ("HIMN".includes(ch)) return { kind, lead: 0.05, trail: 0.05, mass: 0.76 };
      if ("BDEFKPR".includes(ch)) return { kind, lead: 0.05, trail: 0.12, mass: 0.74 };
      if ("OCGQ".includes(ch)) return { kind, lead: 0.12, trail: 0.12, mass: 0.68 };
      if ("L".includes(ch)) return { kind, lead: 0.05, trail: 0.24, mass: 0.52 };
      if ("TVWY".includes(ch)) return { kind, lead: 0.18, trail: 0.18, mass: 0.58 };
      if ("A".includes(ch)) return { kind, lead: 0.17, trail: 0.17, mass: 0.62 };
      return { kind, lead: 0.10, trail: 0.10, mass: 0.68 };
    }
    case "latin_lower":
      // Ch 4-2: Respect native font side-bearings on lowercase!
      return { kind, lead: 0.08, trail: 0.08, mass: 0.64 };
    case "digit": {
      if (ch === "1") return { kind, lead: 0.18, trail: 0.16, mass: 0.46 };
      return { kind, lead: 0.09, trail: 0.09, mass: 0.68 };
    }
    case "open_br":
      return { kind, lead: 0.32, trail: 0.06, mass: 0.28 };
    case "close_br":
    case "end_punct":
      return { kind, lead: 0.05, trail: 0.36, mass: 0.28 };
    case "mid_punct":
      return { kind, lead: 0.24, trail: 0.24, mass: 0.26 };
    default:
      return { kind, lead: 0.09, trail: 0.09, mass: 0.65 };
  }
}

/**
 * Compute contextual tracking baseline offset (Ch 3-6 Weight, 3-7 Font Size, 3-8 Dark Background Irradiation, 3-10 Tone).
 */
export function computeContextualTrackingOffset({
  fontSizePx = 16,
  fontWeight = 400,
  darkMode = false,
  tone = "neutral",
} = {}) {
  // 3-7 Size curve: only gently tighten huge hero type (>44px down to -0.012em at 72px); open small captions (<14px)
  let sizeAdj = 0;
  if (fontSizePx > 44) {
    sizeAdj = -Math.min(0.012, ((fontSizePx - 44) / 28) * 0.012);
  } else if (fontSizePx < 14) {
    sizeAdj = Math.min(0.022, ((14 - fontSizePx) / 4) * 0.018);
  }

  // 3-6 Weight compensation: heavy strokes shrink internal counters -> prevent clumping
  let weightAdj = 0;
  if (fontWeight >= 700) weightAdj = 0.008;
  else if (fontWeight <= 300) weightAdj = -0.004;

  // 3-8 Irradiation compensation: white text on dark background blooms optically -> open slightly
  const darkAdj = darkMode ? 0.018 : 0;

  // 3-10 Tone axis
  let toneAdj = 0;
  if (tone === "tight") toneAdj = -0.018;
  else if (tone === "airy") toneAdj = 0.032;
  else if (typeof tone === "number") toneAdj = tone;

  return Number((sizeAdj + weightAdj + darkAdj + toneAdj).toFixed(4));
}

function pairInterlockBonus(c1, c2, direction) {
  if (direction === "vertical") return 0;
  // Ch 3-4: Bottom-right toe + bottom-left diagonal sweep oppose on the same bottom scanline -> guard against collision!
  if (BOTTOM_RIGHT_TOE.has(c1) && BOTTOM_LEFT_SWEEP.has(c2)) return -0.10;
  // Ch 3-4: Upper overhang + lower small/low shape interlocks optically
  if (TOP_HEAVY.has(c1) && BOTTOM_HEAVY.has(c2)) return 0.035;
  if (BOTTOM_HEAVY.has(c1) && TOP_HEAVY.has(c2)) return 0.025;
  if (DIAG_LEFT_DOWN.has(c1) && DIAG_RIGHT_DOWN.has(c2)) return 0.045; // VA, TA, WA, YA
  if (DIAG_RIGHT_DOWN.has(c1) && DIAG_LEFT_DOWN.has(c2)) return 0.040; // AV, AT, AW, AY
  return 0;
}

/**
 * Tier A: Solve per-character `letter-spacing` (in `em`) for a headline/display string using:
 *   1. Pairwise white-area estimation (openTrail + openLead - overhangInterlock)
 *   2. 3-character sliding-window equilibration (Ch 2-6 & 2-7) so every middle glyph sits
 *      visually centered between its left and right neighbors
 *   3. Ch 4-1/4-2/6-5 Wao-konshoku guard: Latin lowercase side-bearings stay protected from
 *      Japanese tracking, ALL CAPS receives counter-balanced positive tracking, and cursive fonts stay locked at 0.
 *
 * @param {string} text
 * @param {object} [options]
 * @returns {Array<{ char: string, kind: string, trackingEm: number }>}
 */
// Narrow kana that OpenType `palt` trims aggressively (-18% to -32% advance reduction in A1 Mincho / Hiragino / AXIS),
// stripping too much personal space especially in Mincho and before heavy kanji (`と和`, `しい`, `とひ`, `らが`).
const PALT_OVERTRIMMED_KANA = new Set("としらりくてへちこにょゅゃっ".split(""));
const SERIF_FONT_HINT_RE = /mincho|明朝|serif|garamond|caslon|baskerville|shippori|yu\s*mincho/i;

export function solveOpticalKerning(text, options = {}) {
  const {
    direction = "horizontal",
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "",
    paltActive = true,
    paltSupported = undefined,
    textAutospace = true,
  } = options;

  const chars = splitGraphemes(text || "");
  if (chars.length === 0) return [];
  if (chars.length === 1) {
    return [{ char: chars[0], kind: classifyChar(chars[0]), trackingEm: 0 }];
  }

  const isCursive = isCursiveFontFamily(fontFamily);
  const isSerif = SERIF_FONT_HINT_RE.test(fontFamily);
  const profiles = chars.map((ch) => getGlyphOpticalProfile(ch, direction));
  const contextOffset = computeContextualTrackingOffset({ fontSizePx, fontWeight, darkMode, tone });

  // Ch 5-8: Distinguish fonts where OpenType `palt` is active (`A P-OTF A1 Mincho`, `Hiragino`, `AXIS`, `YuGothic`)
  // from `paltActive: false` full-width beta-gumi (`1.00em` virtual body).
  const knownFullWidthOnly = /\b(?:ms\s+[pg]?(?:gothic|mincho))\b/i.test(fontFamily);
  const effectivePalt =
    direction === "horizontal" &&
    paltActive &&
    (typeof paltSupported === "boolean" ? paltSupported : !knownFullWidthOnly);

  const targetGap = 0.155;
  const nPairs = chars.length - 1;
  const rawK = new Array(nPairs).fill(0);

  for (let i = 0; i < nPairs; i++) {
    const c1 = chars[i];
    const c2 = chars[i + 1];
    const p1 = profiles[i];
    const p2 = profiles[i + 1];

    if (p1.kind === "space" || p2.kind === "space") {
      // Ch 6-4: Calibrate word-space subtly when tracking shifts
      rawK[i] = p1.kind === "space" ? Number((contextOffset * 0.6).toFixed(4)) : 0;
      continue;
    }

    // Ch 4-4: Never break cursive/script strokes
    if (isCursive && (p1.kind === "latin_lower" || p1.kind === "latin_upper")) {
      rawK[i] = 0;
      continue;
    }

    // Ch 4-2 & 6-5: Protect Latin lowercase internal pairs from Japanese tracking/clumping!
    if (p1.kind === "latin_lower" && p2.kind === "latin_lower") {
      rawK[i] = Number(Math.max(-0.008, Math.min(0.008, contextOffset * 0.15)).toFixed(4));
      continue;
    }

    // Ch 4-1: Consecutive Latin ALL CAPS need slight positive breathing room (+0.04em base)
    if (p1.kind === "latin_upper" && p2.kind === "latin_upper") {
      const perceived = p1.trail + p2.lead + pairInterlockBonus(c1, c2, direction);
      const capDelta = 0.042 + (0.14 - perceived) * 0.45 + (darkMode ? 0.012 : 0);
      rawK[i] = Number(Math.max(-0.035, Math.min(0.085, capDelta)).toFixed(4));
      continue;
    }

    // CJK <-> Latin boundary cushion (Ch 6-1: ~0.08em..0.11em gentle cushion when spanned)
    const isCjk1 = p1.kind === "kanji" || p1.kind === "hiragana" || p1.kind === "katakana" || p1.kind === "small_kana" || p1.kind === "chouon";
    const isLat1 = p1.kind === "latin_upper" || p1.kind === "latin_lower" || p1.kind === "digit";
    const isCjk2 = p2.kind === "kanji" || p2.kind === "hiragana" || p2.kind === "katakana" || p2.kind === "small_kana" || p2.kind === "chouon";
    const isLat2 = p2.kind === "latin_upper" || p2.kind === "latin_lower" || p2.kind === "digit";

    if ((isCjk1 && isLat2) || (isLat1 && isCjk2)) {
      rawK[i] = textAutospace ? 0 : Number((0.075 + Math.max(0, contextOffset * 0.5)).toFixed(4));
      continue;
    }

    // Consecutive brackets / punctuation (yakumono nibun/betagumi)
    if (
      (p1.kind === "end_punct" || p1.kind === "close_br") &&
      (p2.kind === "open_br" || p2.kind === "close_br")
    ) {
      rawK[i] = paltActive ? -0.04 : -0.38;
      continue;
    }
    if (p1.kind === "open_br" || p2.kind === "close_br" || p2.kind === "end_punct") {
      rawK[i] = paltActive ? -0.025 : -0.18;
      continue;
    }

    // Core Japanese pair optical white-area delta (Ch 1-2, 2-4, 3-5, 5-5..5-9)
    let delta = 0;
    if (effectivePalt) {
      // CRITICAL (Ch 5-8): When `font-feature-settings: "palt" 1, "kern" 1` is active, the font's GPOS table
      // HAS ALREADY shaved -15%..-32% off narrow kana (`と`:0.68em, `し`:0.73em, `ら`:0.74em, `ょ`:0.62em in A1 Mincho)!
      // Never subtract full-width side-bearings a second time! Instead:
      //   1. Restore gentle personal space (+0.022..+0.038em) on over-trimmed `palt` kana (`し`, `と`, `ら`),
      //      especially in Mincho (`isSerif`) where brush terminals need breathing room (Ch 4-3 & 5-6).
      //   2. Add mass-pressure cushion (Ch 2-4 & 3-5) at `kana <-> kanji` boundaries (`と和`, `行と`, `美し`, `の統`)
      //      so a trimmed `0.68em` kana never crashes into a heavy `1.00em` kanji wall!
      //   3. Only gently tighten remaining wide cavities: Katakana + chouon (`ター`, `フェ`) and Sans small-kana (`ちょ`, `っと`).
      const isKanji1 = p1.kind === "kanji";
      const isKanji2 = p2.kind === "kanji";
      const isHira1 = p1.kind === "hiragana";
      const isHira2 = p2.kind === "hiragana";
      const isKata1 = p1.kind === "katakana";
      const isKata2 = p2.kind === "katakana";
      const isSmall1 = p1.kind === "small_kana";
      const isSmall2 = p2.kind === "small_kana";

      if (isKanji1 && isKanji2) {
        // Calm editorial breathing room between dense kanji walls
        delta = (isSerif ? 0.022 : 0.012) + contextOffset;
      } else if ((isKanji1 && (isHira2 || isKata2)) || ((isHira1 || isKata1) && isKanji2)) {
        // Ch 2-4 & 3-5: Kana <-> Kanji boundary (`と和`, `行と`, `美し`, `の統`) needs personal space against kanji mass!
        const extraTo = c1 === "と" ? (isSerif ? 0.024 : 0.014) : PALT_OVERTRIMMED_KANA.has(c1) ? (isSerif ? 0.018 : 0.010) : 0;
        const toeGuard = BOTTOM_RIGHT_TOE.has(c1) && BOTTOM_LEFT_SWEEP.has(c2) ? 0.010 : 0;
        delta = (isSerif ? 0.026 : 0.014) + extraTo + toeGuard + contextOffset;
      } else if (p1.kind === "chouon" || p2.kind === "chouon") {
        // Katakana chouon (`ター`, `フェー`, `ース`): tighten horizontal dash gap gently
        delta = (isSerif ? -0.008 : -0.024) + contextOffset;
      } else if (isSmall1 || isSmall2) {
        // Small kana (`ちょ`, `っ`, `ゃ`): Mincho `palt` already shaves `ょ` to 0.62em; Sans needs gentle -0.018em
        delta = (isSerif ? 0.010 : -0.018) + contextOffset;
      } else if (isKata1 && isKata2) {
        // Angular katakana pairs (`イン`, `ンタ`, `サイ`) still carry slightly wider side-bearings in Sans
        delta = (isSerif ? 0.012 : -0.012) + contextOffset;
      } else if (isHira1 && isHira2) {
        // Hiragana-Hiragana (`しい`, `とひ`, `らが`, `なの`): restore `palt` over-trim (`と`:0.68em, `し`:0.73em, `ら`:0.74em)
        const trimRestore =
          c1 === "と"
            ? isSerif ? 0.044 : 0.014
            : PALT_OVERTRIMMED_KANA.has(c1)
            ? isSerif ? 0.036 : 0.008
            : isSerif ? 0.022 : 0.002;
        delta = trimRestore + contextOffset;
      } else {
        delta = (isSerif ? 0.016 : 0.006) + contextOffset;
      }

      if (c1 === c2 && delta < 0.012) {
        delta = 0.012;
      }
      rawK[i] = Number(Math.max(-0.045, Math.min(0.085, delta)).toFixed(4));
    } else {
      // Full-width `1.00em` virtual body (`paltActive === false` or `vertical-rl`)
      const perceivedGap = p1.trail + p2.lead + pairInterlockBonus(c1, c2, direction);
      const avgMass = (p1.mass + p2.mass) * 0.5;
      const personalSpace = (avgMass - 0.68) * 0.038;
      delta = (targetGap - perceivedGap) * 0.68 + personalSpace + contextOffset;
      if (c1 === c2 && delta < -0.038) {
        delta = -0.038;
      }
      rawK[i] = Number(Math.max(-0.135, Math.min(0.10, delta)).toFixed(4));
    }
  }

  // Pass 2: 3-Character Sliding-Window Equilibration (Ch 2-6 & 2-7)
  // Smooth abrupt transitions across CJK triads (c_{i-1}, c_i, c_{i+1}).
  // When `effectivePalt` is false, use full `p.lead / p.trail`; when `effectivePalt` is true, smooth `rawK` directly
  // so `palt`-trimmed narrow kana never get re-penalized by pre-`palt` 1.00em trail estimates!
  const balancedK = [...rawK];
  for (let pass = 0; pass < 2; pass++) {
    const nextK = [...balancedK];
    for (let i = 1; i < nPairs; i++) {
      const pPrev = profiles[i - 1];
      const pMid = profiles[i];
      const pNext = profiles[i + 1];
      const allCjk =
        ["kanji", "hiragana", "katakana", "small_kana", "chouon"].includes(pPrev.kind) &&
        ["kanji", "hiragana", "katakana", "small_kana", "chouon"].includes(pMid.kind) &&
        ["kanji", "hiragana", "katakana", "small_kana", "chouon"].includes(pNext.kind);
      if (!allCjk) continue;

      if (effectivePalt) {
        const diff = balancedK[i] - balancedK[i - 1];
        nextK[i - 1] = Number(Math.max(-0.045, Math.min(0.085, nextK[i - 1] + diff * 0.18)).toFixed(4));
        nextK[i] = Number(Math.max(-0.045, Math.min(0.085, nextK[i] - diff * 0.18)).toFixed(4));
      } else {
        const effLeftGap = pPrev.trail + pMid.lead + balancedK[i - 1];
        const effRightGap = pMid.trail + pNext.lead + balancedK[i];
        const diff = effRightGap - effLeftGap;
        nextK[i - 1] = Number(Math.max(-0.14, Math.min(0.10, nextK[i - 1] + diff * 0.22)).toFixed(4));
        nextK[i] = Number(Math.max(-0.14, Math.min(0.10, nextK[i] - diff * 0.22)).toFixed(4));
      }
    }
    for (let j = 0; j < nPairs; j++) balancedK[j] = nextK[j];
  }

  return chars.map((ch, idx) => ({
    char: ch,
    kind: profiles[idx].kind,
    trackingEm: idx < nPairs ? balancedK[idx] : 0,
  }));
}

// ---------------------------------------------------------------------------
// 2. Tier B: Real Font Canvas Contour White-Area Integrator (Browser & Headless Chrome)
// ---------------------------------------------------------------------------

/**
 * Measure exact integrated white pixel area between rendered adjacent glyphs on an HTML5 `<canvas>`
 * and return refined `letter-spacing` deltas in `em` (Ch 1-2, 2-3, 2-6).
 *
 * Safe to call in browser (`after document.fonts.ready`) or inside Headless Chrome CDP evaluation.
 */
export function measureCanvasOpticalKerning(text, computedStyleObj = {}) {
  if (typeof document === "undefined") {
    return solveOpticalKerning(text, computedStyleObj);
  }
  const chars = splitGraphemes(text || "");
  if (chars.length <= 1) return solveOpticalKerning(text, computedStyleObj);

  const fontFamily = computedStyleObj.fontFamily || "sans-serif";
  const fontWeight = computedStyleObj.fontWeight || 600;
  const direction = computedStyleObj.direction || "horizontal";
  if (direction === "vertical" || isCursiveFontFamily(fontFamily)) {
    return solveOpticalKerning(text, computedStyleObj);
  }

  const S = 96; // High-precision measurement em-size in px
  const pad = 48;
  const paltActive = computedStyleObj.paltActive !== false;
  const canvas = document.createElement("canvas");
  canvas.width = S * 2 + pad * 2;
  canvas.height = S + pad * 2;
  canvas.style.fontFeatureSettings = paltActive ? '"palt" 1, "kern" 1' : "normal";
  canvas.style.position = "fixed";
  canvas.style.left = "-9999px";
  canvas.style.visibility = "hidden";
  if (document.body) document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    return solveOpticalKerning(text, computedStyleObj);
  }

  // Measure single glyph horizontal left/right ink contour per scanline y
  const glyphCache = new Map();
  function measureGlyph(ch) {
    if (glyphCache.has(ch)) return glyphCache.get(ch);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000000";
    ctx.textBaseline = "alphabetic";
    ctx.font = `${fontWeight} ${S}px ${fontFamily}`;
    const adv = ctx.measureText(ch).width;
    ctx.fillText(ch, pad, pad + S * 0.82);

    const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const leftEdge = new Float32Array(canvas.height).fill(Infinity);
    const rightEdge = new Float32Array(canvas.height).fill(-Infinity);
    let yMin = canvas.height;
    let yMax = 0;
    let inkPixels = 0;

    for (let y = 0; y < canvas.height; y++) {
      const rowOff = y * canvas.width * 4;
      for (let x = 0; x < canvas.width; x++) {
        if (img[rowOff + x * 4 + 3] > 32) {
          inkPixels++;
          if (x < leftEdge[y]) leftEdge[y] = x - pad;
          if (x > rightEdge[y]) rightEdge[y] = x - pad;
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
        }
      }
    }
    const info = { adv, leftEdge, rightEdge, yMin, yMax, inkPixels };
    glyphCache.set(ch, info);
    return info;
  }

  // Integrate capped inter-contour white gap across active scanlines (Ch 1-2 & 2-3 optical cavity cap)
  const cavityCap = S * 0.42;
  const pairGapEm = [];
  const kinds = chars.map((c) => classifyChar(c));

  for (let i = 0; i < chars.length - 1; i++) {
    const k1 = kinds[i];
    const k2 = kinds[i + 1];
    if (k1 === "space" || k2 === "space") {
      pairGapEm.push(null);
      continue;
    }
    const g1 = measureGlyph(chars[i]);
    const g2 = measureGlyph(chars[i + 1]);
    if (g1.inkPixels === 0 || g2.inkPixels === 0) {
      pairGapEm.push(null);
      continue;
    }
    const top = Math.max(0, Math.min(g1.yMin, g2.yMin));
    const bot = Math.min(canvas.height - 1, Math.max(g1.yMax, g2.yMax));
    const spanH = Math.max(1, bot - top + 1);

    let sumGap = 0;
    let validRows = 0;
    for (let y = top; y <= bot; y++) {
      const r1 = g1.rightEdge[y] === -Infinity ? g1.adv * 0.5 - cavityCap * 0.5 : g1.rightEdge[y];
      const l2 = g2.leftEdge[y] === Infinity ? g1.adv + g2.adv * 0.5 + cavityCap * 0.5 : g1.adv + g2.leftEdge[y];
      const dist = Math.min(cavityCap, Math.max(-S * 0.15, l2 - r1));
      sumGap += dist;
      validRows++;
    }
    const meanGapEm = validRows > 0 ? sumGap / validRows / S : 0.15;
    pairGapEm.push(meanGapEm);
  }

  // Reference target gap: median of CJK pairs (or fallback 0.155em)
  const cjkGaps = pairGapEm.filter((v, i) => {
    if (v === null) return false;
    const a = kinds[i];
    const b = kinds[i + 1];
    return ["kanji", "hiragana", "katakana"].includes(a) && ["kanji", "hiragana", "katakana"].includes(b);
  });
  const baseHeuristic = solveOpticalKerning(text, computedStyleObj);
  if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  if (cjkGaps.length < 2) return baseHeuristic;

  const sorted = [...cjkGaps].sort((a, b) => a - b);
  // Target 40th-percentile optical gap so sparse kana close up smoothly toward kanji density without over-crushing
  const targetEm = sorted[Math.floor(sorted.length * 0.40)];
  const ctxOff = computeContextualTrackingOffset(computedStyleObj);

  return baseHeuristic.map((item, idx) => {
    if (idx >= chars.length - 1 || pairGapEm[idx] === null) return item;
    const k1 = kinds[idx];
    const k2 = kinds[idx + 1];
    if (k1 === "latin_lower" && k2 === "latin_lower") return item;
    if (k1 === "latin_upper" && k2 === "latin_upper") return item;
    if ((k1 === "latin_lower" || k1 === "latin_upper") !== (k2 === "latin_lower" || k2 === "latin_upper")) {
      return item;
    }

    const measured = pairGapEm[idx];
    const canvasDelta = (targetEm - measured) * 0.62 + ctxOff;
    // Blend 60% real-font scanline integral + 40% 3-char topological solver for stability
    const blended = Math.max(-0.13, Math.min(0.10, canvasDelta * 0.6 + item.trackingEm * 0.4));
    return { ...item, trackingEm: Number(blended.toFixed(4)) };
  });
}

// ---------------------------------------------------------------------------
// 3. Shared Run Grouper for HTML, React & Rehype HAST Renderers
// ---------------------------------------------------------------------------

function isAsciiWordContinuation(ch) {
  return /^[A-Za-z0-9.+#\-_\u2060']$/.test(ch);
}

/**
 * Group solved per-character optical kerning nodes into renderable semantic runs:
 *   - Preserves `<wbr>` at semantic word boundaries (`wbrIndices`)
 *   - Groups 2–3 char uppercase/digit runs into `{ type: "tcy" }` in vertical mode (Ch 5-11)
 *   - Groups mixed/lowercase Latin words (`Typography`, `Next.js`, `Office`) into a single
 *     `{ type: "latin", text }` run so OpenType `kern`/`liga` (`Ty`, `fi`, `fl`) and Wao
 *     `--ed-latin-scale` / `--ed-latin-shift` work without `<span>` fragmentation (Ch 4-2, 4-5, 6-2, 6-5)
 *   - Groups 2+ ALL CAPS runs (`AI`, `PDF`, `TYPOGRAPHY`) into `{ type: "caps", chars }` with
 *     zero trailing tracking on the final letter so embedded caps sit optically centered (Ch 4-1)
 */
export function groupOpticalRuns(kernedNodes, wbrIndices = new Set(), { direction = "horizontal" } = {}) {
  const runs = [];
  let i = 0;
  const len = kernedNodes.length;

  while (i < len) {
    if (wbrIndices.has(i)) {
      runs.push({ type: "wbr" });
    }

    // 1. Vertical Tatechuyoko (`縦中横`: 2–3 uppercase letters or digits bounded by non-alphanumerics)
    if (direction === "vertical") {
      let j = i;
      while (j < len && j - i < 4 && /[A-Z0-9]/.test(kernedNodes[j].char) && (j === i || !wbrIndices.has(j))) {
        j++;
      }
      const spanLen = j - i;
      const prevIsAlnum = i > 0 && /[A-Za-z0-9]/.test(kernedNodes[i - 1].char);
      const nextIsAlnum = j < len && /[A-Za-z0-9]/.test(kernedNodes[j].char);
      if (spanLen >= 2 && spanLen <= 3 && !prevIsAlnum && !nextIsAlnum) {
        runs.push({
          type: "tcy",
          text: kernedNodes
            .slice(i, j)
            .map((n) => n.char)
            .join(""),
        });
        i = j;
        continue;
      }
    }

    // 2. Contiguous Latin run (mixed/lowercase `.ed-latin` or ALL CAPS `.ed-caps-optical`)
    if (/[A-Za-z]/.test(kernedNodes[i].char)) {
      let j = i + 1;
      while (j < len && !wbrIndices.has(j) && isAsciiWordContinuation(kernedNodes[j].char)) {
        j++;
      }
      const slice = kernedNodes.slice(i, j);
      const text = slice.map((n) => n.char).join("");
      const hasLower = /[a-z]/.test(text);
      const upperCount = (text.match(/[A-Z]/g) || []).length;

      if (hasLower) {
        runs.push({ type: "latin", text });
        i = j;
        continue;
      }
      if (upperCount >= 2) {
        const capsChars = slice.map((n, idx) => ({
          char: n.char,
          trackingEm: idx === slice.length - 1 ? 0 : n.trackingEm,
        }));
        runs.push({ type: "caps", chars: capsChars, text });
        i = j;
        continue;
      }
    }

    // 3. Individual CJK / punctuation / single-character node
    const n = kernedNodes[i];
    runs.push({
      type: "char",
      char: n.char,
      kind: n.kind,
      trackingEm: n.trackingEm,
    });
    i++;
  }

  return runs;
}
