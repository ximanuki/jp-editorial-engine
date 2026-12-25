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
      }
): string;
export declare function resolveOpticalStrength(value: unknown, fallback?: number): number;
export declare function resolveSpacingTone(value: unknown, fallback?: number): number;
export declare function resolveTrackingEm(value: unknown, fallback?: number): number;
export declare function formatEmValue(value: number): string;
