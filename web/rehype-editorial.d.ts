import type { EditorialOptions } from "./editorial.js";

export interface RehypeEditorialOptions extends EditorialOptions {
  /** Automatically attach `ed-prose` / `ed-heading` classes to transformed elements (default: `true`). */
  addClasses?: boolean;
}

export default function rehypeEditorial(
  options?: RehypeEditorialOptions
): (tree: unknown) => void;
