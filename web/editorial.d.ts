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
export declare function toEditorialSegments(text: string, options?: EditorialOptions): string[];
export declare function isolateWaoTokensHtml(
  htmlSafeSegment: string,
  options?: { direction?: WritingDirection; tcy?: boolean }
): string;
export declare function formatEditorialHtml(htmlStr: string, options?: EditorialOptions): string;
export declare function formatOpticalHeadingHtml(text: string, options?: EditorialOptions): string;
export declare function formatEditorialLeadHtml(text: string, options?: EditorialOptions): string;
