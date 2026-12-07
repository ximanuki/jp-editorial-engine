import type { ElementType, ComponentPropsWithoutRef, ReactElement, ReactNode } from "react";
import type { EditorialOptions, SpacingTone } from "./editorial.js";
import type { OpticalStrength } from "./optical-kerning.js";

export declare function renderEditorialNodes(text: string, options?: EditorialOptions): ReactNode;
export declare function renderOpticalHeadingNodes(text: string, options?: EditorialOptions): ReactNode;

export type BaseEditorialProps<T extends ElementType> = {
  as?: T;
  protect?: string[];
  minTailChars?: number;
  waoIsolate?: boolean;
  /** Wrap 1–2 digit numbers, 2-letter acronyms, `!?`, and `%` as `.ed-tcy` in vertical mode (default: `true`). */
  tcy?: boolean;
  vertical?: boolean;
  tone?: SpacingTone;
  darkMode?: boolean;
  className?: string;
  children?: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

export type EditorialHeadingProps<T extends ElementType = "h2"> = BaseEditorialProps<T> & {
  /** Enable 1-grapheme 2D optical kerning with `.ed-sr-only` WAI-ARIA 1.2 screen-reader protection (default: `true`). */
  optical?: boolean;
  /** Optical tsume strength (`0..1` or `"book" | "editorial" | "display" | "poster"`). */
  strength?: OpticalStrength;
  /** Optional pre-solved kerning map (`text -> trackingEm[]`) emitted by `prekern_html.mjs --emit-map`. */
  kerningMap?: Record<string, number[]>;
  fontSizePx?: number;
  fontWeight?: number;
};

export type EditorialLeadProps<T extends ElementType = "p"> = BaseEditorialProps<T> & {
  fontSizePx?: number;
};

export declare function EditorialText<T extends ElementType = "p">(
  props: BaseEditorialProps<T>
): ReactElement;

export declare function EditorialLead<T extends ElementType = "p">(
  props: EditorialLeadProps<T>
): ReactElement;

export declare function EditorialHeading<T extends ElementType = "h2">(
  props: EditorialHeadingProps<T>
): ReactElement;
