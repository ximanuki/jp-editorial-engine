export type WritingDirection = "horizontal" | "vertical";
export type SpacingTone = "tight" | "neutral" | "airy" | number;

export interface OpticalKerningOptions {
  direction?: WritingDirection;
  fontSizePx?: number;
  fontWeight?: number;
  darkMode?: boolean;
  tone?: SpacingTone;
  fontFamily?: string;
  paltActive?: boolean;
  textAutospace?: boolean;
}

export type OpticalRun =
  | { type: "wbr" }
  | { type: "tcy"; text: string }
  | { type: "latin"; text: string }
  | { type: "caps"; text: string; chars: Array<{ char: string; trackingEm: number }> }
  | { type: "char"; char: string; kind: string; trackingEm: number };

export interface GlyphKerningNode {
  char: string;
  kind: string;
  trackingEm: number;
}

export declare function isCursiveFontFamily(fontFamily?: string): boolean;
export declare function normalizeJapaneseKana(text: string): string;
export declare function splitGraphemes(text: string): string[];
export declare function classifyChar(ch: string): string;
export declare function getGlyphOpticalProfile(
  ch: string,
  direction?: WritingDirection
): { kind: string; lead: number; trail: number; mass: number };

export declare function computeContextualTrackingOffset(
  options?: Pick<OpticalKerningOptions, "fontSizePx" | "fontWeight" | "darkMode" | "tone">
): number;

export declare function solveOpticalKerning(
  text: string,
  options?: OpticalKerningOptions
): GlyphKerningNode[];

export declare function measureCanvasOpticalKerning(
  text: string,
  computedStyleObj?: OpticalKerningOptions
): GlyphKerningNode[];

export declare function groupOpticalRuns(
  kernedNodes: GlyphKerningNode[],
  wbrIndices?: Set<number>,
  options?: { direction?: WritingDirection }
): OpticalRun[];
