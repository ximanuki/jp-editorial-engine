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
}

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
