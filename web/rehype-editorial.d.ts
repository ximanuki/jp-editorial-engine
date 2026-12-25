import type { EditorialOptions, BreakLevelName } from "./editorial.js";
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
  /**
   * Line-break level written on body blocks as `data-ed-break`, overriding the one the preset picks:
   * `"char"` 字単位 (書籍の基準), `"auto"` 段落ごと (資料), `"word"` 語単位 (Web本文), `"phrase"` 文節単位 (UI・図解).
   */
  breakLevel?: BreakLevelName;
}

export default function rehypeEditorial(
  options?: RehypeEditorialOptions
): (tree: unknown) => void;
