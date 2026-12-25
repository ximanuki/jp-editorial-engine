import type {
  OpticalStrength,
  OpticalStrengthPreset,
  SpacingTone,
  SpacingTonePreset,
  WritingDirection,
} from "./optical-kerning.js";

export type MediumPresetName =
  | "ui"
  | "lp"
  | "editorial"
  | "book"
  | "magazine"
  | "luxury"
  | "poster"
  | "docs"
  | "slide";

/** Line-break level (改行の4段): `char` 字単位 (書籍の基準), `auto` 段落ごと (資料), `word` 語単位 (Web本文), `phrase` 文節単位 (UI・図解). */
export type BreakLevelName = "char" | "auto" | "word" | "phrase";
export interface BreakLevel {
  readonly id: BreakLevelName;
  readonly labelJa: string;
  /** Body text is justified at this level. */
  readonly justify: boolean;
  /** Largest even opening between Japanese characters the level accepts, in `em` (`null`: not justified). */
  readonly maxStretchEm: number | null;
  /** Widest non-final line opening in `em` above which `fitProseParagraphs` switches the paragraph to `char` (`null`: fixed level). */
  readonly charOverEm: number | null;
  /** Soft folds (`<wbr data-ed-soft>`) are live at this level. */
  readonly softBreaks: boolean;
  /** Link folds (`<wbr data-ed-link>`) are live at this level. */
  readonly linkBreaks: boolean;
  /** CSS `word-break` of body text at this level. */
  readonly wordBreak: "normal" | "keep-all";
}
/** How a number of three or more digits stands in vertical text. */
export type VerticalFigures = "upright" | "sideways";

export interface MediumPreset {
  readonly id: MediumPresetName;
  readonly label: string;
  readonly labelJa: string;
  readonly summary: string;
  readonly media: readonly string[];
  readonly keywords: readonly string[];
  readonly tone: SpacingTonePreset;
  readonly writingMode: "horizontal" | "vertical" | "either";
  readonly heading: Readonly<{
    strength: number;
    trackingEm: number;
    lineHeight: number;
  }>;
  readonly lead: Readonly<{
    trackingEm: number;
    lineHeight: number;
  }>;
  readonly prose: Readonly<{
    trackingEm: number;
    lineHeight: number;
    /** Line-break level of body text: book, magazine `char`; docs `auto`; editorial, lp, luxury `word`; ui, slide, poster `phrase`. */
    breakLevel: BreakLevelName;
    /** 圏点 (sesame dots) on `<em>` in body text and leads: editorial, magazine, book, luxury. */
    emphasisDots: boolean;
    /** A number of three or more digits in vertical text: `upright` (全角で一字ずつ) for the book standard, else `sideways`. */
    verticalFigures: VerticalFigures;
    justify: boolean;
    /** @deprecated `ch` is half an ideograph wide; use `measureIc`. */
    measureCh: readonly [number, number];
    /** Comfortable line length in full-width characters (CSS `ic`), [min, max]. */
    measureIc: readonly [number, number];
  }>;
  readonly caps: Readonly<{
    trackingRatio: number;
  }>;
  readonly minTailChars: number;
  readonly tcy: boolean;
  /**
   * The preset asks for hanging punctuation (ぶら下げ, CSS `hanging-punctuation: allow-end`). Only Safari renders it
   * (as of 2026-12, no Chromium or Firefox support); other browsers push the punctuation in (追い込み) or carry a
   * character to the next line (追い出し) instead. The engine does not emulate hanging in script, because that
   * would fight its own line-break balancing.
   */
  readonly hanging: boolean;
  readonly fontPairingHint: string;
}

export interface ResolvedMediumPreset {
  preset: MediumPreset | null;
  presetId: MediumPresetName | null;
  strength: number | undefined;
  trackingEm: number;
  leadTrackingEm: number;
  proseTrackingEm: number;
  tone: SpacingTone;
  toneEm: number;
  minTailChars: number | undefined;
  tcy: boolean;
  hanging: boolean;
  justify: boolean;
  breakLevel: BreakLevelName;
  /** Allowance of the level in `em` per gap (`null` at the `phrase` level). */
  maxStretchEm: number | null;
  /** Threshold in `em` above which `fitProseParagraphs` switches a paragraph to `char` (`0.18` at `auto`, else `null`). */
  charOverEm: number | null;
  verticalFigures: VerticalFigures;
  direction: WritingDirection;
}

export interface MediumPresetRecommendation {
  preset: MediumPreset;
  score: number;
  matchedKeywords: string[];
  reason: string;
}

export declare const MEDIUM_PRESETS: Readonly<Record<MediumPresetName, MediumPreset>>;
export declare const MEDIUM_PRESET_NAMES: readonly MediumPresetName[];
export declare const OPTICAL_STRENGTH_PRESETS: Readonly<Record<OpticalStrengthPreset, number>>;
export declare const SPACING_TONE_PRESETS: Readonly<Record<SpacingTonePreset, number>>;

export declare function getMediumPreset(name?: string | null): MediumPreset | null;
export declare function listMediumPresets(): MediumPreset[];
export declare function resolveMediumPreset(
  name?: string | null,
  overrides?: {
    strength?: OpticalStrength;
    tracking?: number | string;
    tone?: SpacingTone;
    minTailChars?: number;
    tcy?: boolean;
    hanging?: boolean;
    justify?: boolean;
    breakLevel?: BreakLevelName;
    verticalFigures?: VerticalFigures;
    direction?: WritingDirection;
  }
): ResolvedMediumPreset;
export declare function recommendMediumPreset(query?: string): MediumPresetRecommendation;
export declare function formatPresetCss(
  name?: string | null,
  options?:
    | string
    | {
        selector?: string;
        tracking?: number | string;
        leadTracking?: number | string;
        proseTracking?: number | string;
        breakLevel?: BreakLevelName;
      }
): string;
export declare const BREAK_LEVELS: Readonly<Record<BreakLevelName, BreakLevel>>;
export declare const DEFAULT_BREAK_LEVEL: BreakLevelName;
/** Resolve a level name (case-insensitive); unknown values give `fallback` (default `"word"`). */
export declare function resolveBreakLevel(value?: unknown, fallback?: BreakLevelName): BreakLevelName;
/** The custom-property declarations a level sets (the ones `editorial-web.css` carries per preset), one per line. */
export declare function formatBreakLevelCss(level?: BreakLevelName | string | null): string[];
export declare function resolveOpticalStrength(value: unknown, fallback?: number): number;
export declare function resolveSpacingTone(value: unknown, fallback?: number): number;
export declare function resolveTrackingEm(value: unknown, fallback?: number): number;
export declare function formatEmValue(value: number): string;
