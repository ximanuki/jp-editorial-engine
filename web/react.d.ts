import type { ElementType, ComponentPropsWithoutRef, ReactNode } from "react";
import type { EditorialOptions, SpacingTone } from "./editorial.js";

export declare function renderEditorialNodes(text: string, options?: EditorialOptions): ReactNode;
export declare function renderOpticalHeadingNodes(text: string, options?: EditorialOptions): ReactNode;

export type BaseEditorialProps<T extends ElementType> = {
  as?: T;
  protect?: string[];
  minTailChars?: number;
  waoIsolate?: boolean;
  vertical?: boolean;
  tone?: SpacingTone;
  darkMode?: boolean;
  className?: string;
  children?: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

export type EditorialHeadingProps<T extends ElementType = "h2"> = BaseEditorialProps<T> & {
  /** Enable 1-character 3-char optical kerning with `aria-label` screen-reader protection (default: `true`). */
  optical?: boolean;
  fontSizePx?: number;
  fontWeight?: number;
};

export type EditorialLeadProps<T extends ElementType = "p"> = BaseEditorialProps<T> & {
  fontSizePx?: number;
};

export declare function EditorialText<T extends ElementType = "p">(
  props: BaseEditorialProps<T>
): JSX.Element;

export declare function EditorialLead<T extends ElementType = "p">(
  props: EditorialLeadProps<T>
): JSX.Element;

export declare function EditorialHeading<T extends ElementType = "h2">(
  props: EditorialHeadingProps<T>
): JSX.Element;
