export interface WaoMeasuredMetrics {
  jpFaceHeightEm: number;
  jpBottomEm: number;
  latinCapHeightEm: number;
  latinXHeightEm: number;
  latinSpaceAdvanceEm: number;
}

export interface WaoHarmonyResult {
  scale: number;
  sizeAdjustPct: string;
  baselineShiftEm: number;
  wordSpaceAdjustEm: number;
  capsScale: number;
  capsTrackingEm: number;
  measured: WaoMeasuredMetrics;
}

export declare function computeWaoHarmonyFromMetrics(
  jpMetrics: { faceHeightEm: number; bottomEm?: number },
  latinMetrics: { capHeightEm: number; xHeightEm: number; spaceAdvanceEm?: number },
  styleHint?: "sans" | "serif"
): WaoHarmonyResult;

export declare function resolveCssFontFamily(fontSpec: string, referenceEl?: HTMLElement): string;

export declare function probeFontPairOnCanvas(
  jpFontFamily: string,
  latinFontFamily: string,
  fontWeight?: number
): WaoHarmonyResult;

export declare function autoCalibrateWao(options?: {
  target?: HTMLElement;
  jpFont?: string;
  latinFont?: string;
  fontWeight?: number;
}): Promise<WaoHarmonyResult | null>;

export declare function formatCalibratedCss(
  latinFontName: string,
  jpFontName: string,
  harmony: WaoHarmonyResult
): string;
