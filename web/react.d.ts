import type { ElementType, ComponentPropsWithoutRef, ReactNode } from "react";
import type { EditorialOptions } from "./editorial.js";

export declare function renderEditorialNodes(
  text: string,
  options?: EditorialOptions
): ReactNode;

export type EditorialElementProps<T extends ElementType = "p"> = {
  as?: T;
  protect?: string[];
  minTailChars?: number;
  className?: string;
  children?: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

export declare function EditorialText<T extends ElementType = "p">(
  props: EditorialElementProps<T>
): JSX.Element;

export declare function EditorialHeading<T extends ElementType = "h2">(
  props: EditorialElementProps<T>
): JSX.Element;
