import type {
  WritingDirection,
  SpacingTone,
  SpacingTonePreset,
  OpticalStrength,
  OpticalStrengthPreset,
  OpticalKerningOptions,
  GlyphKerningNode,
  PitchDispersionStats,
  HakogumiCandidateMetrics,
  KnuthPlassSegment,
  KnuthPlassOptions,
  KnuthPlassSolution,
  KnuthPlassBreakResult,
  HakogumiFitOptions,
} from "./optical-kerning.js";
import type { WaoHarmonyResult, WaoMeasuredMetrics } from "./wao-calibrate.js";
import type {
  MediumPresetName,
  MediumPreset,
  ResolvedMediumPreset,
  MediumPresetRecommendation,
  BreakLevelName,
  BreakLevel,
} from "./presets.js";
import type { FontPairing, FontPairingName, FontPairingWeightKey } from "./font-pairings.js";

export type {
  WritingDirection,
  SpacingTone,
  SpacingTonePreset,
  OpticalStrength,
  OpticalStrengthPreset,
  OpticalKerningOptions,
  GlyphKerningNode,
  PitchDispersionStats,
  HakogumiCandidateMetrics,
  KnuthPlassSegment,
  KnuthPlassOptions,
  KnuthPlassSolution,
  KnuthPlassBreakResult,
  HakogumiFitOptions,
  WaoHarmonyResult,
  WaoMeasuredMetrics,
  MediumPresetName,
  MediumPreset,
  ResolvedMediumPreset,
  MediumPresetRecommendation,
  BreakLevelName,
  BreakLevel,
  FontPairing,
  FontPairingName,
  FontPairingWeightKey,
};

export {
  classifyChar,
  getGlyphOpticalProfile,
  computeContextualTrackingOffset,
  hasNativeLatinGposKern,
  solveOpticalKerning,
  solveCanvasOpticalKerning,
  solveVerticalCanvasOpticalKerning,
  measureCanvasOpticalKerning,
  hydrateOpticalElements,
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
  isCursiveFontFamily,
  groupOpticalRuns,
  normalizeJapaneseKana,
  splitGraphemes,
  tokenizeOpticalUnits,
  OPTICAL_MODEL,
  VERTICAL_OPTICAL_MODEL,
  OPTICAL_STRENGTH_PRESETS,
  SPACING_TONE_PRESETS,
  resolveOpticalStrength,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
  isFontFeatureEnabled,
  buildSideEnvelope,
  measurePairGap,
  measureSameRowGap,
  measureInkClearance,
  measureEuclidStop,
  buildOpticalSide,
  solveOpticalLine,
  measureOpticalLineGeometry,
  measureVerticalOpticalLineGeometry,
  solveOpticalGaps,
  measureReferenceRhythm,
  measureEdgePause,
  ensureFontsForText,
} from "./optical-kerning.js";

export {
  computeWaoHarmonyFromMetrics,
  probeFontPairOnCanvas,
  autoCalibrateWao,
  formatCalibratedCss,
  resolveCssFontFamily,
} from "./wao-calibrate.js";

export {
  MEDIUM_PRESETS,
  MEDIUM_PRESET_NAMES,
  getMediumPreset,
  listMediumPresets,
  resolveMediumPreset,
  recommendMediumPreset,
  formatPresetCss,
  formatBreakLevelCss,
  BREAK_LEVELS,
  DEFAULT_BREAK_LEVEL,
  resolveBreakLevel,
} from "./presets.js";

export {
  FONT_PAIRINGS,
  FONT_PAIRING_NAMES,
  getFontPairing,
  listFontPairings,
  formatFontPairingCss,
} from "./font-pairings.js";

export interface EditorialOptions extends OpticalKerningOptions {
  /** Additional proper nouns or brand terms that must never split internally. */
  protect?: string[];
  /**
   * Minimum non-punctuation characters kept together at the end of a paragraph/block
   * (ending with `。` / `！` / `？`) to prevent 1-to-3 character orphan widows across responsive
   * viewports without merging mid-paragraph clauses. Default: `4` (headings/leads: `5`).
   */
  minTailChars?: number;
  /** Automatically isolate `.ed-latin` / `.ed-caps` / `.ed-tcy` tokens (default: `true`). */
  waoIsolate?: boolean;
  /** Wrap 1–2 digit numbers / 2-letter acronyms in `.ed-tcy` under `direction: "vertical"` (default: `true`). */
  tcy?: boolean;
  /**
   * How a token is kept whole where the browser would still break it (after `」`, `％`, `〜`, `-`, `・`):
   * `"span"` (default) wraps it in `<span class="ed-nowrap" data-ed-glue>`, leaving the text untouched;
   * `"wj"` injects U+2060 WORD JOINER characters (former behaviour; they end up in copied/searched text).
   */
  joiner?: "span" | "wj";
  /**
   * Heading markup: `"single"` (default) — the kerned spans carry the text once, under `role="text"` when the
   * heading is plain text (Safari then reads it as one unit; Chromium ignores the role); `"sr-only"` — former
   * visually-hidden copy + `aria-hidden` visual layer (duplicates the text for search, translation and copy).
   */
  a11yLayer?: "single" | "sr-only";
  /** Punctuation-spacing fallback for browsers without `text-spacing-trim` (default: `true`). */
  punctTrim?: boolean;
  /**
   * 和欧間のアキ: mark the sides of Latin words and figures that touch kana or kanji, so the stylesheet sets the
   * 1/8 em that browsers drop at the engine's own `<wbr>` (horizontal text only, default: `true`).
   */
  autospace?: boolean;
  /**
   * Emit the soft folds of the `word` line-break level (`<wbr data-ed-soft>`: before a particle that follows a
   * content word, and between number groups). They are dormant unless the stylesheet makes them live (justified body
   * text at the `word` level), so the same markup serves every level. Default `true`; `false` gives phrase-level
   * markup only.
   */
  softBreaks?: boolean;
  /**
   * Emit the inner folds (`<wbr data-ed-inner>`): the seam inside a compound word (`問い／合わせ`, `置き／換えます`),
   * with at least two characters on each side, never inside okurigana, katakana or Latin. They give no break by CSS
   * at any level. Only `fitProseParagraphs` turns one on (`data-ed-inner="on"`), in a `word`-level paragraph whose
   * best setting with whole words still opens a line past `--ed-stretch-max`. Default `true` (needs `softBreaks`);
   * `false` leaves them out of the markup.
   */
  innerBreaks?: boolean;
  /**
   * Emit the link folds (`<wbr data-ed-link>`): inside a long URL, mail address, path, file or account name (16
   * characters or more without a space), after `.` `_` `=` `&` `?` with two letters or figures on each side; never after
   * the point of a number, inside letters joined by a hyphen, in headings or in code. Live in justified body text and in
   * leads, dormant at the `phrase` level; `fitProseParagraphs` takes one only where the lines come out better for it.
   * Default `true`.
   */
  linkBreaks?: boolean;
  /** `segmentJapaneseWords` only: also split the returned chunks at the soft folds (default `false`). */
  softSplit?: boolean;
  /** `segmentJapaneseWords` only, with `softSplit`: also split at the inner folds (default `false`). */
  innerSplit?: boolean;
}

export type KinsokuRule =
  | "inseparable"
  | "line-start"
  | "line-end"
  | "number"
  | "prefix-unit"
  | "postfix-unit"
  | "number-counter"
  | "kanji-number"
  | "number-range";

/** JLREQ line-breaking check between the text that would end a line and the text that would start the next. */
export declare function checkBreak(before: string, after: string): { allowed: boolean; rule?: KinsokuRule };
export declare function isBreakAllowed(before: string, after: string): boolean;
/** Merge adjacent tokens whose boundary JLREQ forbids as a line break (idempotent). */
export declare function mergeKinsokuTokens(tokens: string[]): string[];
/** JLREQ violations in already-broken lines (visible text of consecutive lines). */
export declare function findKinsokuViolations(lines: string[]): Array<{ line: number; rule: KinsokuRule; context: string }>;
/** Offsets inside a token after which the browser would still break although the engine keeps the token whole. */
export declare function findNativeBreaksToSuppress(token: string): number[];
export declare const LINE_START_PROHIBITED: ReadonlySet<string>;
export declare const LINE_END_PROHIBITED: ReadonlySet<string>;

export declare const WORD_JOINER: string;

export declare function protectInternalBreaks(token: string): string;
export declare function segmentJapaneseWords(text: string, options?: EditorialOptions): string[];
/** Same chunks as `segmentJapaneseWords`, each with the offsets of its soft folds (`word` level) and inner folds. */
export declare function segmentJapaneseBreaks(
  text: string,
  options?: EditorialOptions
): Array<{ text: string; soft: number[]; inner: number[] }>;
/** Level names in order of strictness: `char` (書籍), `auto` (資料・段落ごと), `word` (Web本文), `phrase` (UI・図解). */
export declare const BREAK_LEVEL_NAMES: readonly BreakLevelName[];
/**
 * Where inside one phrase chunk a line may also break at the `word` level: before a particle that follows a
 * content word, and between number groups. `bounds` are the dictionary's word boundaries inside the chunk.
 */
export declare function findSoftBreakOffsets(
  chunk: string,
  bounds?: number[],
  options?: { minTailChars?: number }
): number[];
/**
 * Where inside one phrase chunk a word may be split as a last resort: a kanji that follows a kanji stem and its
 * okurigana opens a new part of a compound (`問い／合わせ`, `引っ／越し`). Never inside okurigana, an inflection, a
 * hiragana word, katakana or Latin; never before a kanji that only closes the word (`組み方`, `買い物`); two
 * characters at least on each side. `soft` are the chunk's soft folds, which are never repeated.
 */
export declare function findInnerBreakOffsets(
  chunk: string,
  bounds?: number[],
  soft?: number[],
  options?: { minTailChars?: number }
): number[];
/**
 * How a stretch of text that is held as a whole is boxed: inseparable groups (`keep`), native-break glue (`glue`) and the folds between parts.
 * Each part after the first says which fold precedes it (`"soft"` or `"inner"`).
 */
export declare function planChunkBoxes(
  text: string,
  soft?: number[],
  /** `direction: "vertical"`: a figure joined by symbols (`2026-12-23`) is never cut and never spans two columns. */
  options?: { protect?: string[]; keep?: boolean; inner?: number[]; direction?: "horizontal" | "vertical" }
): {
  outerGlue: boolean;
  split: boolean;
  parts: Array<{ glue: boolean; fold: null | "soft" | "inner"; runs: Array<{ text: string; keep: boolean }> }>;
};
/**
 * `[start, end)` ranges that must never break at any level and that the browser would break at character level
 * (`30万円`, `二〇二六`, `5㎜`, the Japanese parts of a protected term). `¥12,800`, `25℃` or a word in Latin letters
 * need no box: browsers keep them natively. A space inside a protected term stays a break opportunity.
 */
export declare function findKeepRanges(text: string, options?: { protect?: string[] }): Array<[number, number]>;
export declare function toEditorialSegments(text: string, options?: EditorialOptions): string[];
export declare function isolateWaoTokensHtml(
  htmlSafeSegment: string,
  options?: { direction?: WritingDirection; tcy?: boolean }
): string;
export declare function formatEditorialHtml(htmlStr: string, options?: EditorialOptions): string;
export declare function formatOpticalHeadingHtml(text: string, options?: EditorialOptions): string;
export declare function formatEditorialLeadHtml(text: string, options?: EditorialOptions): string;
