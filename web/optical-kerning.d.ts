import type { MediumPresetName } from "./presets.js";

export type WritingDirection = "horizontal" | "vertical";
export type SpacingTonePreset = "tight" | "neutral" | "airy" | "relaxed" | "spacious" | "monumental";
export type SpacingTone = SpacingTonePreset | number;

export type OpticalStrengthPreset = "none" | "subtle" | "book" | "editorial" | "display" | "poster";
export type OpticalStrength = number | OpticalStrengthPreset;

export interface OpticalKerningOptions {
  direction?: WritingDirection;
  fontSizePx?: number;
  fontWeight?: number;
  darkMode?: boolean;
  /** Agent-ready medium preset (`"ui" | "lp" | "editorial" | "book" | "magazine" | "luxury" | "poster" | "docs" | "slide"`). */
  preset?: MediumPresetName;
  /** Spacing mood axis (`"tight" | "neutral" | "airy" | "relaxed" | "spacious" | "monumental"` or numeric `em`). */
  tone?: SpacingTone;
  /** Explicit uniform tracking (`em` number or `"0.14em"` string) applied orthogonally via `--ed-tracking` (overrides preset tracking). */
  tracking?: number | string;
  fontFamily?: string;
  latinFontFamily?: string;
  latinScale?: number;
  capsScale?: number;
  /** `vertical-align` of the Latin run in em of the host font size (so its contour is sampled where CSS draws it). */
  latinShiftEm?: number;
  paltActive?: boolean;
  /** Measure the Latin run with proportional figures (`"pnum" 1`), as `.ed-optical .ed-latin` draws it. Default `true`. */
  proportionalNums?: boolean;
  vpalActive?: boolean;
  /** Wrap 1–2 digit numbers, 2-letter acronyms, `!?`, and `%` as `.ed-tcy` in vertical mode (default `true`). */
  tcy?: boolean;
  preferCanvas?: boolean;
  /** 0..1 or preset (`"book" | "editorial" | "display" | "poster"`) — share of solved correction to apply. */
  strength?: OpticalStrength;
  /** Optional pre-solved kerning map (`text -> trackingEm[]`) emitted by `prekern_html.mjs --emit-map`. */
  kerningMap?: Record<string, number[]>;
  /** Overrides for `OPTICAL_MODEL`. */
  model?: Partial<OpticalModel>;
  /** Host `font-variation-settings`; when omitted the measuring canvas uses `"opsz" <rendered px>`. */
  fontVariationSettings?: string;
}

export interface OpticalModel {
  depthEm: number;
  proximityWeight: number;
  minApproachRatio: number;
  minProjectionRatio: number;
  collisionApproachRatio: number;
  collisionProjectionRatio: number;
  fullBodyRatio: number;
  fullBodyStrength: number;
  narrowBodyEm: number;
  markMaxInkEm: number;
  narrowBodyWeight: number;
  markBodyWeight: number;
  /** Sidebearing difference (em) from which a glyph counts as set against one edge of its advance… */
  edgeSetMinEm: number;
  /** …and from which it fully does. */
  edgeSetFullEm: number;
  /** Fixed part of the pause an edge-set glyph keeps on its open side, beyond the tightening floor (em). */
  edgePauseEm: number;
  /** Share of a short mark's optical size (square root of its silhouette area) kept as pause. */
  markPauseRatio: number;
  /** Share of a tall stroke's ink width kept as pause. */
  strokePauseRatio: number;
  /** Ink boxes closer than this share of the font's own box gap, with contours on different rows, are repaired. */
  interlockReleaseRatio: number;
  scriptSwitchEm: number;
  digitSwitchRatio: number;
  deadbandEm: number;
  maxTightenEm: number;
  maxOpenEm: number;

  // ---- 2D contour terms: read only between two formed glyphs whose sides carry raw profiles (`buildOpticalSide`)
  /** Concavity depth of the envelopes a pair is read through when one ink passes over the other (em). */
  deepDepthEm: number;
  /** Same-row approach minus box gap up to which a pair is NOT a vertical bypass (em). */
  overhangDeadzoneEm: number;
  /** Bypass beyond the deadzone at which the deep envelopes are used in full (em). */
  overhangBlendEm: number;
  /** Share of the bypass by which the box floor is relieved. */
  overhangGain: number;
  /** Bypass assumed when the two inks share no row at all (em). */
  overhangOpenEm: number;
  /** Added to `minProjectionRatio` for the box floor of two formed glyphs. */
  projectionBoost: number;
  /** The true 2D ink distance never drops under this share of the font's own ink clearance. */
  euclidRatio: number;
  /** Share of the open-form approach air that also widens the 2D stop. */
  euclidAirShare: number;
  /** A glyph fills the face only when its silhouette covers this share of the reference silhouette. */
  fullBodyAreaRatio: number;
  /** Body window (em) and share of it kept by a tall narrow stroke of a syllabary. */
  syllabaryBodyEm: number;
  syllabaryBodyWeight: number;
  /** Silhouette density (share of the reference silhouette) under which BOTH glyphs of a pair count as sparse. */
  sparseThreshold: number;
  /** Air added to the rhythm target / to the approach floor of a fully sparse pair (em). */
  sparsityTargetEm: number;
  sparsityApproachEm: number;
  /** Vertical coverage (ink height / face height) under which a glyph is a thin bar, and the fade of its cushion. */
  thinBarCoverage: number;
  thinBarFade: number;
  /** Bypass under which a thin bar meets its neighbour head-on (em). */
  headOnBypassEm: number;
  /** Cushion a head-on thin bar keeps (em), and the share of it added to the approach floor. */
  tJunctionEm: number;
  tJunctionApproachShare: number;
  /** Ink density of the reference faces above which the face counts as heavy; gain and approach share of the air given back. */
  heavyStrokeDensity: number;
  heavyStrokeGain: number;
  heavyApproachShare: number;
  /** Centroid-pitch floor: `pitchFloorBase + pitchMinWGain * min(inkW) + pitchMaxWGain * max(inkW)` (em). */
  pitchFloorBase: number;
  pitchMinWGain: number;
  pitchMaxWGain: number;
  pitchHeavyShare: number;
  /** Script switch by contour: span (mean - closest distance) under which a boundary is two walls, and its fade (em). */
  waoWallSpanEm: number;
  waoWallFadeEm: number;
  /** Span from which a wedge lets its near point closer, the share of the switch air it keeps, and the gain. */
  waoWedgeMinEm: number;
  waoWedgeSwitchRatio: number;
  waoWedgeGain: number;
  /** Share of the missing rhythm by which two parallel walls across scripts are opened. */
  waoOpenStrength: number;
  waoWedgeCollisionShare: number;
  /** Only a near point within this distance of the top or bottom of the face makes a wedge (em), and its fade. */
  waoEdgeReachEm: number;
  waoEdgeFadeEm: number;
  /** Lowest collision threshold a wedge can be relieved to (em). */
  collisionMinEm: number;
  /** Two formed inks are never left closer than this in 2D (em). */
  minInkClearanceEm: number;
  /** Local edge pinch relief: minimum `mean - min` span (em) on same-script formed pairs. */
  pinchMinSpanEm: number;
  /** Vertical band above the closest raw same-row gap counted as part of the pinch (em). */
  pinchBandEm: number;
  /** Maximum share of core rows allowed inside `pinchBandEm` for a pinch (vs a wall). */
  pinchMaxCover: number;
  /** Only a near point within this distance of the top or bottom face edge qualifies (em), and its fade. */
  pinchEdgeReachEm: number;
  pinchEdgeFadeEm: number;
  /** Relief gain per em of span beyond `pinchMinSpanEm`, capped at `pinchMaxReliefEm`. */
  pinchGain: number;
  pinchMaxReliefEm: number;
  /** Share of `pinchRelief` applied to the perceived rhythm gap target. */
  pinchTargetShare: number;
}

export declare const OPTICAL_MODEL: Readonly<OpticalModel>;
export declare const VERTICAL_OPTICAL_MODEL: Readonly<{
  maxTightenEm: number;
  maxOpenEm: number;
  minInkClearanceEm: number;
  fullBodyStrength: number;
  scriptSwitchEm: number;
  verticalStrengthScale: number;
  pinchMaxReliefEm: number;
}>;
export declare const OPTICAL_STRENGTH_PRESETS: Readonly<Record<OpticalStrengthPreset, number>>;
export declare const SPACING_TONE_PRESETS: Readonly<Record<SpacingTonePreset, number>>;
export declare function resolveOpticalStrength(value: unknown, fallback?: number): number;
export declare function resolveSpacingTone(value: unknown, fallback?: number): number;
export declare function resolveTrackingEm(value: unknown, fallback?: number): number;
export declare function formatEmValue(value: number): string;

export interface PairGap {
  /** Mean distance between the two facing envelopes on the core rows (em). */
  mean: number;
  /** Closest 2D approach of the two envelopes on every sampled row (em). */
  min: number;
  /** Gap between the horizontal projections of the two inks (em). */
  proj: number;
  /** Gap between the two ink boxes (em): from the sides' own sidebearings when given, else `proj`. Set by `solveOpticalGaps`. */
  box?: number;
  /** Perceived gap: `(1 - w) * mean + w * closest approach on the core rows`. */
  gap: number;
  /** Row of the closest approach inside the face, counted from its first row (the middle of a run of ties). */
  nearRow?: number;
  /** Number of rows of the face. */
  coreRows?: number;
  /** Same-row approach minus box gap (em): how far one ink passes over the other. Set by `solveOpticalGaps`. */
  bypass?: number;
  /** Which rule set the pair. Set by `solveOpticalGaps`. */
  rule?: "rhythm" | "approach" | "euclid" | "box" | "pitch" | "pause" | "open" | "clearance";
  /** The terms of the solve (only with `options.trace`). */
  trace?: Record<string, number>;
}

export interface OpticalSide {
  trail: Float64Array | null;
  lead: Float64Array | null;
  script?: "cjk" | "latin" | "digit" | "space";
  lock?: boolean;
  fullBody?: boolean;
  kernNext?: number;
  /** The glyph's own sidebearings: advance edge to ink box (em). */
  leadInk?: number;
  trailInk?: number;
  /** Pause kept on an open side beyond the tightening floor (em) — see `measureEdgePause`. */
  leadPause?: number;
  trailPause?: number;
  /** Raw scanline profiles (advance edge to first ink per row, `Infinity` = no ink). */
  rawLead?: Float64Array;
  rawTrail?: Float64Array;
  /** Envelopes read between two formed glyphs (a narrow stroke with its syllabary body), and those at `deepDepthEm`. */
  formLead?: Float64Array;
  formTrail?: Float64Array;
  deepLead?: Float64Array;
  deepTrail?: Float64Array;
  /** Form metrics of the glyph on each side (em, em²): ink box, silhouette and ink area, ink-centre margin. */
  inkWLead?: number;
  inkWTrail?: number;
  inkHLead?: number;
  inkHTrail?: number;
  silAreaLead?: number;
  silAreaTrail?: number;
  inkAreaLead?: number;
  inkAreaTrail?: number;
  cLead?: number;
  cTrail?: number;
  /** Silhouette area as a share of the reference silhouette (0..1) and ink height as a share of the face height. */
  densityLead?: number;
  densityTrail?: number;
  vCovLead?: number;
  vCovTrail?: number;
}

/** One side of a measured glyph: the raw profile and the glyph's own metrics on that side (em, em²). */
export interface OpticalSideProfile {
  white: Float64Array;
  empty: boolean;
  adv: number;
  /** Advance edge to ink box on this side. */
  bearing: number;
  fallback: number;
  inkW: number;
  inkH: number;
  /** Silhouette area (counters filled) and true ink area. */
  silArea: number;
  inkArea: number;
  /** Centre of the ink box from the left advance edge, and distance from this side's advance edge to the centre of the ink mass. */
  inkCenter: number;
  centroid: number;
}

export interface OpticalUnitProfile {
  script: "cjk" | "latin" | "digit" | "space";
  lock?: boolean;
  /** `true` for a glyph set on the Japanese body (it may keep a body window and a pause), `false` for Latin and digits. */
  body?: boolean;
  lead: OpticalSideProfile | null;
  trail: OpticalSideProfile | null;
}

/** A measured line: plain numbers and typed arrays, solvable anywhere by `solveOpticalLine`. */
export interface OpticalLineGeometry {
  units: string[];
  kinds: string[];
  profiles: OpticalUnitProfile[];
  referenceProfiles: OpticalUnitProfile[];
  core: { start: number; end: number } | null;
  stepEm: number;
  contextEm: number;
  leadTrimBaseEm: number;
  hasAnyCjk: boolean;
  nativeLatKern: boolean;
  latFontCss: string;
}

export interface GlyphEdgeMetrics {
  /** Advance edge to ink box, left and right (em). */
  lsb: number;
  rsb: number;
  /** Ink box width and height (em). */
  inkW: number;
  inkH: number;
  /** Silhouette area in em² (the ink box when omitted). */
  inkArea?: number;
}

export interface OpticalRhythm {
  targetGap: number;
  minInk: number;
  minProj: number;
  core?: { start: number; end: number } | null;
  stepEm?: number;
  /** Mean true 2D ink distance of the reference pairs (present when the sides carry raw profiles). */
  minEuclid?: number;
  /** The ideographic face: mean ink box, silhouette and ink area of the reference glyphs. */
  faceW?: number;
  faceH?: number;
  silArea?: number;
  inkArea?: number;
  /** Ink area of the reference faces over their ink box: how heavy the strokes are. */
  fontInkDensity?: number;
}

export declare function buildSideEnvelope(
  white: ArrayLike<number>,
  options?: { depthEm?: number; stepEm?: number; fallbackMin?: number; bodyWhite?: number | null; bodyWeight?: number }
): Float64Array;
export declare function measurePairGap(
  trailEnv: ArrayLike<number>,
  leadEnv: ArrayLike<number>,
  proximityWeight?: number,
  core?: { start: number; end: number } | null
): PairGap;
export declare function measureEdgePause(
  metrics: GlyphEdgeMetrics,
  model?: Readonly<OpticalModel>
): { lead: number; trail: number };
export declare function solveOpticalGaps(
  sides: OpticalSide[],
  reference: OpticalRhythm,
  options?: { contextEm?: number; strength?: number; stepEm?: number; trace?: boolean; model?: Partial<OpticalModel> }
): { delta: Float64Array; gaps: Array<PairGap | null> };
export declare function measureReferenceRhythm(
  referenceSides: Array<Pick<OpticalSide, "trail" | "lead"> & Partial<OpticalSide>>,
  proximityWeight?: number,
  core?: { start: number; end: number } | null,
  stepEm?: number
): OpticalRhythm;
/** Closest approach of two facing raw profiles on the rows where both hold ink (em); `Infinity` when they share none. */
export declare function measureSameRowGap(rawTrail: ArrayLike<number>, rawLead: ArrayLike<number>): number;
/** True 2D distance between two facing inks (em), from their raw profiles. */
export declare function measureInkClearance(rawTrail: ArrayLike<number>, rawLead: ArrayLike<number>, stepEm?: number): number;
/** The kerning at which the 2D distance between two facing inks equals `radius` (em). */
export declare function measureEuclidStop(
  rawTrail: ArrayLike<number>,
  rawLead: ArrayLike<number>,
  radius: number,
  stepEm?: number
): number;
/** Build one solver side (envelopes, raw profiles, pause, form metrics) from the measured profile of a unit. */
export declare function buildOpticalSide(
  profile: OpticalUnitProfile,
  reference?: OpticalRhythm | null,
  options?: { model?: Partial<OpticalModel>; stepEm?: number }
): OpticalSide;
/** Solve a measured line: pure math, no DOM. */
export declare function solveOpticalLine(
  geometry: Pick<OpticalLineGeometry, "profiles" | "referenceProfiles"> & Partial<OpticalLineGeometry>,
  options?: { model?: Partial<OpticalModel>; strength?: number; trace?: boolean }
): { delta: Float64Array; gaps: Array<PairGap | null>; sides: OpticalSide[]; reference: OpticalRhythm };
export declare function ensureFontsForText(fontCss: string, text: string): Promise<void>;
export declare function isFontFeatureEnabled(fontFeatureSettings: string, tag: string): boolean;

export interface GlyphKerningNode {
  char: string;
  kind: string;
  trackingEm: number;
  measured?: boolean;
  /** Perceived gap to the next unit after the correction (em) — canvas solver only. */
  gapEm?: number;
  /** Closest ink approach to the next unit after the correction (em) — canvas solver only. */
  inkGapEm?: number;
  /** First unit only: negative inline-start trim for a one-sided opening bracket at the line start (em). */
  leadTrimEm?: number;
  fallbackCaps?: Array<{ char: string; trackingEm: number }> | null;
}

export type OpticalRun =
  | { type: "wbr" }
  | { type: "tcy"; text: string; trackingEm?: number }
  | { type: "latin"; text: string; pureLatin?: boolean; trackingEm?: number; /** a plain number of 3+ digits in vertical text (`ed-vnum`) */ figure?: "long" }
  | { type: "caps_phrase"; text: string; pureLatin?: boolean; trackingEm?: number }
  | { type: "caps"; text: string; fallbackCaps?: Array<{ char: string; trackingEm: number }> | null; trackingEm?: number }
  | { type: "char"; char: string; kind: string; trackingEm: number };

export declare function isCursiveFontFamily(fontFamily?: string): boolean;
export declare function normalizeJapaneseKana(text: string): string;
export declare function splitGraphemes(text: string): string[];
export declare function tokenizeOpticalUnits(
  rawText: string,
  options?: { fontFamily?: string; direction?: WritingDirection }
): string[];
export declare function classifyChar(unit: string): string;
export declare function getGlyphOpticalProfile(
  ch: string,
  direction?: WritingDirection
): { kind: string; lead: number; trail: number; mass: number };

export declare function computeContextualTrackingOffset(
  options?: Pick<OpticalKerningOptions, "fontSizePx" | "fontWeight" | "darkMode" | "tone">
): number;

export declare function hasNativeLatinGposKern(fontFamily?: string, fontWeight?: number): boolean;

/** Measure a line on the canvas (raw scanline profiles and form metrics of every unit). `null` without a DOM. */
export declare function measureOpticalLineGeometry(
  text: string,
  options?: OpticalKerningOptions
): OpticalLineGeometry | null;

/** Measure a vertical (`vertical-rl`) line as transposed 2D column profiles solvable by `solveOpticalLine`. `null` without a DOM. */
export declare function measureVerticalOpticalLineGeometry(
  text: string,
  options?: OpticalKerningOptions
): OpticalLineGeometry | null;

export declare function solveCanvasOpticalKerning(
  text: string,
  options?: OpticalKerningOptions
): GlyphKerningNode[];

export declare function solveVerticalCanvasOpticalKerning(
  text: string,
  options?: OpticalKerningOptions
): GlyphKerningNode[];

export declare function measureCanvasOpticalKerning(
  text: string,
  options?: OpticalKerningOptions
): GlyphKerningNode[];

export interface PitchDispersionStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  spread: number;
  stdDev: number;
}

export interface HakogumiCandidateMetrics {
  maxStretch?: number;
  minExtra?: number;
  lastCoreLen?: number;
  lineCount?: number;
  pitchSpread?: number;
  pitchStdDev?: number;
  lineExpansions?: number[];
}

export interface KnuthPlassSegment {
  startPx: number;
  endPx: number;
  visLen: number;
  coreLen: number;
  justSlots: number;
  allCode?: boolean;
  spaceAfter?: boolean;
  insideProtectedAfter?: boolean;
  /** The boundary after this segment is a soft fold of the `word` level, not a phrase boundary. */
  softAfter?: boolean;
  /** The boundary after this segment is an inner fold: a break there splits a word at its seam. */
  innerAfter?: boolean;
}

export interface KnuthPlassOptions {
  /** Cost added to a break at a soft fold (`softAfter`), so phrase boundaries win when both fit (default `0.012`). */
  softBreakCost?: number;
  /** Cost added to a break at an inner fold (`innerAfter`): taken to close a wide-open line, not for a small gain (default `0.4`). */
  innerBreakCost?: number;
  targetLines: number;
  contentDimPx: number;
  fontSizePx?: number;
  textIndentPx?: number;
  minLastCore?: number;
  safetyMarginPx?: number;
  maxCompressionEm?: number;
  baselineMeanExp?: number;
  baselineMinExp?: number;
  baselineMaxExp?: number;
}

export interface KnuthPlassSolution {
  breaks: number[];
  lineRanges: Array<[number, number]>;
  lineExpansions: number[];
  dispersion: PitchDispersionStats;
  maxStretch: number;
  minExtra: number;
  lastCoreLen: number;
  lastFill: number;
  trueObj: number;
}

export type KnuthPlassBreakResult = KnuthPlassSolution;

export interface HakogumiFitOptions {
  /** Override target CSS selector (default includes `.ed-prose`, `.ed-prose-justify`, `.ed-container p/li/td/dd/blockquote`). */
  selector?: string;
  /** Enable Stage 1 pitch-dispersion-aware `--ed-fit-offset` micro-fitting (default: `true`). */
  fitOffset?: boolean;
  /**
   * Largest per-paragraph `--ed-fit-offset` in `em`, either direction (default: `0.016`; the former range was `0.042`). By
   * default `editorial`, `magazine` and `book` may be tightened as far as solid setting (`-0.018em`, `-0.02em`, `-0.028em`),
   * so that a line of N em holds N characters; not where a dark background or a tone brings the tracking past `0.02em`.
   */
  fitOffsetMaxEm?: number;
  /**
   * `false`: a paragraph keeps the line count (block size) it was served with, so that the content below does not move.
   * By default it may come out a line shorter where that closes its lines, up to about one paragraph in eight at 18 to 24
   * characters per line; it never comes out longer. For body text: `hydrateOpticalElements` has an option of the same name
   * for headings.
   */
  allowReflow?: boolean;
  /** Enable Stage 2 Knuth-Plass paragraph balancing (`"auto"` / `true` auto-skips React-owned elements, `"force"` forces balancing, `false` disables; default: `true`). */
  balanceParagraph?: boolean | "auto" | "force";
  /** Minimum baseline pitch spread (`em`) required to trigger Stage 2 balancing (default: `0.04`). */
  minBalanceSpread?: number;
  /** Minimum non-punctuation characters preserved on the final line by Stage 2 (default: `4`; A4 print: `6`). */
  minLastCore?: number;
  /** Match justified final-line pitch to preceding lines (`true` auto-skips React-owned elements, `"force"` forces wrapping, `false` disables). */
  matchLastLine?: boolean | "force";
  /** Width/height fill budget ratio for last-line expansion (default: `0.95`). */
  lastLineBudgetRatio?: number;
  /** Bypass cached `fitKey` check and re-measure unconditionally. */
  force?: boolean;
  /**
   * Stage 4 line fill for browsers that do not widen the gaps between Japanese characters under `text-align: justify`
   * (WebKit / Safari with `word-break: keep-all`): a non-final line that ends short of the edge gets its shortfall as
   * `letter-spacing` on its Japanese text runs. Line breaks never change. `true` (default) skips React-owned elements,
   * `"force"` fills them too, `false` disables. A no-op where the browser already justifies (Chromium, Firefox).
   */
  lineFill?: boolean | "force";
  /** Largest extra spacing per gap the line fill may add, in `em` (default: `1`, about what native justify allows). */
  lineFillMaxEm?: number;
  /**
   * Stage 0 (改行の段 `word`, opt-in): where a paragraph's soft folds (`<wbr data-ed-soft>`) are live, take a fold back
   * when the phrase fits on one line with every line still within the allowance and the line count unchanged. Only
   * attributes change (`data-ed-soft="off"`), so it is safe on React-owned elements and the paragraph keeps its
   * height, but words move from one line to the next, which browsers report as layout shift. Default `false`: the
   * folds stay live by CSS alone. Turn it on where paragraphs are fitted before they are shown.
   */
  preferPhraseBreaks?: boolean;
  /**
   * Allowance in `em` per gap, for Stage 0 and for the inner folds. Default: the paragraph's `--ed-stretch-max`
   * (`0.3em` at the `word` level).
   */
  maxStretchEm?: number;
  /**
   * Inner folds (改行の段 `word`, part of Stage 2): where the best setting with whole words still opens a line past the
   * allowance, let the paragraph composer split a word at its seam (`<wbr data-ed-inner>`, e.g. `お問い／合わせ`). The
   * composer chooses for the whole paragraph with the line count unchanged, the plan must narrow the widest opening,
   * and paragraphs within the allowance keep every word whole. Runs wherever Stage 2 may run (not on React-owned
   * elements unless `data-ed-static-dom`). Default `true`; `false` keeps every word whole.
   */
  innerFolds?: boolean;
  /** Cost of one inner fold for the composer (default `0.4`). */
  innerBreakCost?: number;
}

export interface LineFillLine {
  /** Inline-end coordinate (px) of the line's last glyph. */
  endPx: number;
  /** Japanese characters on the line that can take extra spacing. */
  units: number;
  /** Whether the line ends with such a character (its trailing spacing is not counted). */
  endsWithUnit: boolean;
  /** The line ends by itself (a `<br>`, a kept line feed, a block): like the last line, it is not set to the edge. */
  hard?: boolean;
  /** Where this line ends (px), if not at the edge the others do: in columns, the edge of its own column. */
  edgePx?: number;
}
/** Pure planner for the Stage 4 line fill: extra px per gap for each line (`0` for the last line and for `hard` ones). */
export declare function planLineFill(
  lines: LineFillLine[],
  edgePx: number,
  options?: { minPx?: number; safetyPx?: number; maxPerGapEm?: number; fontSizePx?: number }
): number[];
/** Remove the Stage 4 line-fill spans (`span[data-ed-line-fill]`) and restore plain text nodes. */
export declare function unwrapLineFill(el: ParentNode | null): number;
/** Put every soft fold Stage 0 took back (`<wbr data-ed-soft="off">`) into its natural state. Returns the count. */
export declare function unwrapSoftFolds(el: ParentNode | null): number;
/**
 * Pure helper: how far each non-final line has to open to reach the edge, in `em` per gap (a gap is the space after
 * a Japanese character, or a word space). The last line and `hard` ones are `0`.
 */
export declare function computeLineOpenings(
  lines: Array<LineFillLine & { spaces?: unknown[] }>,
  edgePx: number,
  fontSizePx: number
): number[];
/**
 * How far each line of a justified paragraph opens, as the reader sees it, measured on a hidden copy with
 * justification and the engine's line fill removed (so it reads the same in every browser). For audits and tests.
 */
export declare function measureLineOpenings(
  el: Element
): { lines: Array<{ text: string; openingEm: number }>; maxOpeningEm: number; fontSizePx: number } | null;

export declare function computePitchDispersion(lineExpansions: number[]): PitchDispersionStats;
export declare function scoreHakogumiCandidate(
  metrics: HakogumiCandidateMetrics,
  deltaEm?: number,
  baseMetrics?: HakogumiCandidateMetrics | null
): number;
export declare function solveKnuthPlassLineBreaks(
  segments: KnuthPlassSegment[],
  options?: KnuthPlassOptions
): KnuthPlassSolution | null;
export declare function shouldAcceptParagraphBalance(
  baseMetrics: HakogumiCandidateMetrics & {
    maxLineSpanPx?: number;
    minNonFinalFillRatio?: number;
    contentDimPx?: number;
    fs?: number;
  },
  afterMetrics: HakogumiCandidateMetrics & {
    maxLineSpanPx?: number;
    minNonFinalFillRatio?: number;
  },
  options?: { contentDimPx?: number; fontSizePx?: number; minLastCore?: number }
): boolean;
export declare function computeRepresentativeExpansion(lineExpansions: number[]): number;
export declare function computeLastLineTarget(options?: {
  lsTotalEm?: number;
  lsBaseEm?: number;
  repExpansionEm?: number;
  lastSpanPx?: number;
  contentDimPx?: number;
  lastSlots?: number;
  fontSizePx?: number;
  budgetRatio?: number;
  maxBoostAboveBase?: number;
  deadbandEm?: number;
}): { apply: boolean; deltaEm: number; targetLsEm: number };
export declare function isReactManagedElement(el: unknown): boolean;
export declare function unwrapLastLineSpans(el: ParentNode | null): number;
export declare function unwrapParagraphBalance(
  el: ParentNode | null,
  options?: { keepCodeMitigation?: boolean; keepSoftFolds?: boolean }
): number;

/**
 * Solve every `.ed-optical` heading on canvas, then apply all results in one pass. Every heading is kerned by default,
 * even where that changes its line count. With `allowReflow: false` such a heading keeps its server-rendered spacing
 * (`data-ed-hydrated="kept-ssr"`), so that the content below does not move.
 */
export declare function hydrateOpticalElements(
  root?: ParentNode | Document | null,
  opts?: { allowReflow?: boolean }
): Promise<number>;
/**
 * Vertical text: put figures on the centre line of the ideographs around them, by setting `--ed-vfig-shift` on upright
 * ones (`.ed-tcy`, `.ed-vnum`) and `--ed-vside-shift` on sideways runs (`10:30`, and Latin words, which keep the same
 * baseline); layout and line breaks do not change. `fitProseParagraphs` and `hydrateOpticalElements`
 * call it. Returns the number of figures whose offset changed.
 */
export declare function alignVerticalFigures(root?: ParentNode | null, opts?: { force?: boolean }): number;
/**
 * 圏点 on `<em>`: sets `--ed-em-fits` where the dots have room between the lines and, in Safari, where the first font of
 * the list puts them next to their own word. The line pitch does not change. `fitProseParagraphs` and
 * `hydrateOpticalElements` call it. Returns the number of `<em>` elements whose setting changed.
 */
export declare function settleEmphasisMarks(root?: ParentNode | null): number;
export declare function fitProseParagraphs(root?: ParentNode | null, options?: HakogumiFitOptions): number;
export declare function observeProseHakogumi(root?: ParentNode | null, options?: HakogumiFitOptions): () => void;

export declare function solveOpticalKerning(
  text: string,
  options?: OpticalKerningOptions
): GlyphKerningNode[];

export declare function groupOpticalRuns(
  kernedNodes: GlyphKerningNode[],
  wbrIndices?: Set<number>,
  options?: { direction?: WritingDirection; tcy?: boolean }
): OpticalRun[];
