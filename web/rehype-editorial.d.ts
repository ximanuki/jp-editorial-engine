import type { EditorialOptions } from "./editorial.js";
import type { SpacingTone } from "./optical-kerning.js";

export interface RehypeEditorialOptions extends EditorialOptions {
  /** Automatically attach `ed-prose` / `ed-heading` classes to transformed elements (default: `true`). */
  addClasses?: boolean;
  /** Apply 2D optical kerning to `h1`–`h3` headings (default: `true`); see `a11yLayer` for the markup. */
  opticalHeadings?: boolean;
  /** Spacing mood axis (`"tight" | "neutral" | "airy"`). */
  tone?: SpacingTone;
  /** Enable dark-background irradiation compensation (`.ed-on-dark`, default: `false`). */
  darkMode?: boolean;
}

export default function rehypeEditorial(
  options?: RehypeEditorialOptions
): (tree: unknown) => void;
