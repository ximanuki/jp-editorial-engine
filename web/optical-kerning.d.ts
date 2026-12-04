export type WritingDirection = "horizontal" | "vertical";
export type SpacingTone = "tight" | "neutral" | "airy" | number;

export interface OpticalKerningOptions {
  direction?: WritingDirection;
  fontSizePx?: number;
  fontWeight?: number;
  darkMode?: boolean;
  tone?: SpacingTone;
  fontFamily?: string;
  latinFontFamily?: string;
  latinScale?: number;
  capsScale?: number;
  paltActive?: boolean;
  vpalActive?: boolean;
  preferCanvas?: boolean;
}

export interface GlyphKerningNode {
  char: string;
  kind: string;
  trackingEm: number;
  measured?: boolean;
  fallbackCaps?: Array<{ char: string; trackingEm: number }> | null;
}

export type OpticalRun =
  | { type: "wbr" }
  | { type: "tcy"; text: string; trackingEm?: number }
  | { type: "latin"; text: string; pureLatin?: boolean; trackingEm?: number }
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

export declare function hydrateOpticalElements(root?: ParentNode | null): Promise<number>;
export declare function fitProseParagraphs(root?: ParentNode | null): number;
export declare function observeProseHakogumi(root?: ParentNode | null): () => void;

export declare function solveOpticalKerning(
  text: string,
  options?: OpticalKerningOptions
): GlyphKerningNode[];

export declare function groupOpticalRuns(
  kernedNodes: GlyphKerningNode[],
  wbrIndices?: Set<number>,
  options?: { direction?: WritingDirection }
): OpticalRun[];
