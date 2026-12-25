import type { MediumPresetName } from "./presets.js";

export type FontPairingName = "line-seed-allo";

export type FontPairingWeightKey = "thin" | "regular" | "bold" | "extrabold";

export interface FontPairing {
  readonly id: FontPairingName;
  readonly label: string;
  readonly labelJa: string;
  readonly summary: string;
  readonly recommendedMedia: readonly MediumPresetName[];
  readonly jp: Readonly<{
    family: string;
    /** Static weights the Japanese face ships. */
    weights: readonly number[];
    license: string;
    copyright: string;
    source: string;
    cssUrl: string;
  }>;
  readonly latin: Readonly<{
    family: string;
    /** `@font-face` family name the emitted CSS declares (engine-private, so it cannot clash with another load of the font). */
    faceFamily: string;
    version: string;
    variable: boolean;
    weightRange: readonly [number, number];
    license: string;
    copyright: string;
    source: string;
    npm: string;
    file: string;
    unicodeRange: string;
  }>;
  readonly fontStack: readonly string[];
  /** `@font-face { size-adjust }` of the Latin face, in percent. */
  readonly sizeAdjustPct: number;
  readonly baselineShiftEm: number;
  readonly opticalSizing: "auto" | "none";
  readonly variationSettings: Readonly<Record<string, number>>;
  /** `css`: the `font-weight` to set; `jp`: the Japanese static weight CSS font matching resolves it to. */
  readonly weights: Readonly<Record<FontPairingWeightKey, Readonly<{ css: number; jp: number }>>>;
  readonly measured: Readonly<{
    jpCompanion: Readonly<{ xHeightEm: number; capHeightEm: number; figureHeightEm: number }>;
    latin: Readonly<{ xHeightEm: number; capHeightEm: number; figureHeightEm: number }>;
    xHeightMatchPct: number;
    capHeightMatchPct: number;
  }>;
  readonly notes: readonly string[];
}

export declare const FONT_PAIRINGS: Readonly<Record<FontPairingName, FontPairing>>;
export declare const FONT_PAIRING_NAMES: readonly FontPairingName[];

export declare function getFontPairing(name?: string | null): FontPairing | null;
export declare function listFontPairings(): FontPairing[];
export declare function formatFontPairingCss(
  name?: string | null,
  options?:
    | string
    | {
        /** A single CSS selector (default `[data-ed-font-pairing="<id>"]`). */
        selector?: string;
        /** URL of the Latin woff2 (default: its file name). */
        latinSrc?: string;
        /** Emit the Japanese webfont `@import` (default `true`). */
        importJp?: boolean;
      }
): string;
