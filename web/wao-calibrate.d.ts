export interface WaoMeasuredMetrics {
  jpFaceHeightEm: number;
  jpBottomEm: number;
  latinCapHeightEm: number;
  latinXHeightEm: number;
  latinSpaceAdvanceEm: number;
  /** Cap height / x-height of the Japanese face's own Latin (`null` when using the `face-ratio` fallback). */
  companionCapHeightEm: number | null;
  companionXHeightEm: number | null;
}

export interface WaoHarmonyResult {
  scale: number;
  sizeAdjustPct: string;
  baselineShiftEm: number;
  /** Added to the Latin word space (em). Never positive: a wide space is trimmed (by at most 0.08em), a compact one is left as designed. */
  wordSpaceAdjustEm: number;
  capsScale: number;
  capsTrackingEm: number;
  /** `"companion-latin"`: matched to the Japanese face's own Latin; `"face-ratio"`: legacy ideographic-face formula. */
  reference: "companion-latin" | "face-ratio";
  measured: WaoMeasuredMetrics;
}

export declare function computeWaoHarmonyFromMetrics(
  jpMetrics: {
    faceHeightEm: number;
    bottomEm?: number;
    companionCapHeightEm?: number;
    companionXHeightEm?: number;
    companionBaselineEm?: number;
    sideGapEm?: number;
  },
  latinMetrics: {
    capHeightEm: number;
    xHeightEm: number;
    spaceAdvanceEm?: number;
    baselineEm?: number;
    capSideGapEm?: number;
  },
  styleHint?: "sans" | "serif"
): WaoHarmonyResult;

export declare function resolveCssFontFamily(fontSpec: string, referenceEl?: HTMLElement): string;

export declare function probeFontPairOnCanvas(
  jpFontFamily: string,
  latinFontFamily: string,
  fontWeight?: number,
  options?: { fontSizePx?: number }
): WaoHarmonyResult;

export declare function autoCalibrateWao(options?: {
  target?: HTMLElement;
  jpFont?: string;
  latinFont?: string;
  fontWeight?: number;
  /** Size the pair is rendered at (default: the target's computed font-size) — sets the optical size that is measured. */
  fontSizePx?: number;
}): Promise<WaoHarmonyResult | null>;

export declare function formatCalibratedCss(
  latinFontName: string,
  jpFontName: string,
  harmony: WaoHarmonyResult
): string;
