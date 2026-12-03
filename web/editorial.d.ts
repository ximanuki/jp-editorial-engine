export interface EditorialOptions {
  /** Additional proper nouns or brand terms that must never split internally. */
  protect?: string[];
  /**
   * Minimum non-punctuation characters kept together at the end of a sentence (`。` / `！` / `？`)
   * to prevent 1-to-3 character orphan widows across responsive viewports.
   * Default: `4` (set `0` for fixed-width PDF micro-fitting).
   */
  minTailChars?: number;
}

export declare const WORD_JOINER: string;

export declare function protectInternalBreaks(token: string): string;

export declare function segmentJapaneseWords(
  text: string,
  options?: EditorialOptions
): string[];

export declare function toEditorialSegments(
  text: string,
  options?: EditorialOptions
): string[];

export declare function formatEditorialHtml(
  htmlStr: string,
  options?: EditorialOptions
): string;
