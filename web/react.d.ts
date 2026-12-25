import type { ElementType, ComponentPropsWithoutRef, ReactElement, ReactNode } from "react";
import type { EditorialOptions, SpacingTone, MediumPresetName, BreakLevelName } from "./editorial.js";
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
  /** How a token is kept whole: a nowrap box (`"span"`, default) or U+2060 characters (`"wj"`); see `EditorialOptions`. */
  joiner?: EditorialOptions["joiner"];
  /**
   * Punctuation-spacing marks (`.ed-pt`, default: `true`), also in children that hold elements. Body text and
   * `optical={false}` headings only: leads (`palt`) and optical headings space their punctuation themselves.
   */
  punctTrim?: boolean;
  /** 和欧間のアキ marks (`.ed-as-s` / `.ed-as-e`, default: `true`); same scope as `punctTrim`, horizontal text only. */
  autospace?: boolean;
  vertical?: boolean;
  /** Agent-ready medium preset (`"ui" | "lp" | "editorial" | "book" | "magazine" | "luxury" | "poster" | "docs" | "slide"`). */
  preset?: MediumPresetName;
  /** Spacing mood axis (`"tight" | "neutral" | "airy" | "relaxed" | "spacious" | "monumental"` or numeric `em`). */
  tone?: SpacingTone;
  /** Explicit uniform tracking (`em` number or `"0.14em"` string) applied orthogonally via `--ed-tracking`. */
  tracking?: number | string;
  darkMode?: boolean;
  /**
   * Plain-text children are rendered once as engine HTML with `suppressHydrationWarning` (default `true`), so a
   * client component never disagrees with the server markup (segmentation differs between Node and browsers).
   */
  htmlMode?: boolean;
  className?: string;
  children?: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

export type EditorialHeadingProps<T extends ElementType = "h2"> = BaseEditorialProps<T> & {
  /** Enable 1-grapheme 2D optical kerning (default: `true`). */
  optical?: boolean;
  /** `"single"` (default): kerned spans carry the text once. `"sr-only"`: former hidden copy + `aria-hidden` layer. */
  a11yLayer?: "single" | "sr-only";
  /** Optical tsume strength (`0..1` or `"book" | "editorial" | "display" | "poster"`). */
  strength?: OpticalStrength;
  /** Optional pre-solved kerning map (`text -> trackingEm[]`) emitted by `prekern_html.mjs --emit-map`. */
  kerningMap?: Record<string, number[]>;
  fontSizePx?: number;
  fontWeight?: number;
};

export type EditorialLeadProps<T extends ElementType = "p"> = BaseEditorialProps<T> & {
  fontSizePx?: number;
  /** Emit the link folds (`<wbr data-ed-link>` after `.` `_` `=` `&` `?` inside a long URL or file name; default `true`). */
  linkBreaks?: boolean;
};

export type EditorialTextProps<T extends ElementType = "p"> = BaseEditorialProps<T> & {
  /**
   * Line-break level of this element (`data-ed-break`), overriding the one its preset picks:
   * `"char"` 字単位 (書籍の基準), `"auto"` 段落ごと (資料), `"word"` 語単位 (Web本文), `"phrase"` 文節単位 (UI・図解).
   */
  breakLevel?: BreakLevelName;
  /** Emit the soft folds of the `word` level (`<wbr data-ed-soft>`, default `true`). */
  softBreaks?: boolean;
  /** Emit the inner folds (`<wbr data-ed-inner>`, dormant until the fitter turns one on; default `true`). */
  innerBreaks?: boolean;
  /** Emit the link folds (`<wbr data-ed-link>` after `.` `_` `=` `&` `?` inside a long URL or file name; default `true`). */
  linkBreaks?: boolean;
};

export declare function EditorialText<T extends ElementType = "p">(
  props: EditorialTextProps<T>
): ReactElement;

export declare function EditorialLead<T extends ElementType = "p">(
  props: EditorialLeadProps<T>
): ReactElement;

export declare function EditorialHeading<T extends ElementType = "h2">(
  props: EditorialHeadingProps<T>
): ReactElement;
