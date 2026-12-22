/**
 * web/core/kinsoku.mjs — JLREQ line-breaking rules (禁則処理・分離禁止・数字と単位の結合).
 *
 * The engine places explicit break opportunities (`<wbr>`) between minimal words. A `<wbr>` is a hard
 * opportunity: the browser honours it even where `line-break: strict` would have forbidden a break
 * (UAX #14 treats it like ZWSP). So every opportunity the engine emits must itself obey JLREQ.
 * This module is the single source of truth for that check, shared by the segmenter, the HTML/React/
 * rehype renderers and the web auditor.
 *
 * Character classes follow W3C JLREQ Appendix A (cl-01 … cl-20) and UAX #14 / Unicode General Category
 * where JLREQ leaves the set open (currency symbols, enclosed CJK unit squares, decimal digits).
 */

/** cl-01 opening brackets: never at a line end. */
export const OPENING_BRACKETS = "‘“（〔［｛〈《「『【⦅〘〖«〝([{｟";

/** cl-02 closing brackets: never at a line start. */
export const CLOSING_BRACKETS = "’”）〕］｝〉》」』】⦆〙〗»〟)]}｠";

/** cl-03 hyphens (incl. wave dash / fullwidth tilde used as range dash): never at a line start. */
export const HYPHENS = "‐〜゠–～";

/** cl-04 dividing punctuation. */
export const DIVIDING_PUNCT = "？！‼⁇⁈⁉?!";

/** cl-05 middle dots, cl-06 full stops, cl-07 commas. */
export const MIDDLE_DOTS = "・：；:;";
export const FULL_STOPS = "。．.";
export const COMMAS = "、，,";

/** cl-09 iteration marks, cl-10 prolonged sound mark. */
export const ITERATION_MARKS = "ヽヾゝゞ々〻";
export const PROLONGED_SOUND = "ー";

/** cl-11 small kana. */
export const SMALL_KANA = "ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ";

/** cl-20 postfixed abbreviations: bind to the preceding number, never at a line start. */
export const POSTFIX_UNITS = "％%‰‱°′″℃℉¢㏄㎜㎝㎞㎏㎎㎡㍉㌔㌢㍍㌘㌧㌃㌶㍑㍗㌍㌦㌣㌫㍊";

/** cl-08 inseparable characters: a run of the same one (`——`, `……`, `‥‥`) must never be split. */
export const INSEPARABLE = "—―…‥⸺⸻";

/** Every character JLREQ forbids at the start of a line. */
export const LINE_START_PROHIBITED = new Set(
  Array.from(
    CLOSING_BRACKETS + HYPHENS + DIVIDING_PUNCT + MIDDLE_DOTS + FULL_STOPS + COMMAS +
      ITERATION_MARKS + PROLONGED_SOUND + SMALL_KANA + POSTFIX_UNITS
  )
);

/** Every character JLREQ forbids at the end of a line. */
export const LINE_END_PROHIBITED = new Set(Array.from(OPENING_BRACKETS));

const INVISIBLE_RE = /[\u2060\u200b\u00ad\ufeff]/g;
const INVISIBLE_CHAR_RE = /^[\u2060\u200b\u00ad\ufeff]$/;
const DIGIT_RE = /^[0-9０-９]$/u;
const KANJI_DIGIT_RE = /^[〇一二三四五六七八九十百千万億兆]$/u;
/** Magnitude kanji written after figures (`30万`, `1.5億`, `三千万`): the number goes on with its counter. */
const KANJI_MAGNITUDE_RE = /^[十百千万億兆]$/u;
/** UAX #14 PR (prefix numeric) — currency signs, `#`, `№`, `±` … — glue to a following number. */
const PREFIX_NUMERIC_RE = /^[\p{Sc}#＃№±＋\-－+]$/u;
/** Currency signs written after a number (`100€`, `12,800円` is handled as an ideograph). */
const POSTFIX_NUMERIC_RE = /^[\p{Sc}]$/u;
/** Enclosed CJK unit squares (U+3380–U+33FF) behave as postfix units. */
const CJK_UNIT_SQUARE_RE = /^[\u3380-\u33ff]$/u;
const IDEOGRAPH_RE = /^[\p{Script=Han}々〆ヵヶ]$/u;
const NUMERIC_SEPARATOR_RE = /^[,.:，．：]$/u;

function lastVisibleChars(s, n = 2) {
  const arr = Array.from(String(s || "").replace(INVISIBLE_RE, ""));
  return arr.slice(-n);
}

function firstVisibleChars(s, n = 2) {
  const arr = Array.from(String(s || "").replace(INVISIBLE_RE, ""));
  return arr.slice(0, n);
}

export function isDigitChar(ch) {
  return DIGIT_RE.test(ch || "");
}

/**
 * Can a line break between the text `before` and the text `after`?
 * Only the characters touching the boundary matter (plus one more for numeric separators).
 *
 * @param {string} before text that would end the line
 * @param {string} after  text that would start the next line
 * @returns {{ allowed: boolean, rule?: string }}
 */
export function checkBreak(before, after) {
  const tail = lastVisibleChars(before, 2);
  const head = firstVisibleChars(after, 2);
  const a = tail[tail.length - 1] || "";
  const p2 = tail.length === 2 ? tail[0] : "";
  const b = head[0] || "";
  const n2 = head[1] || "";
  if (!a || !b) return { allowed: true };
  if (/\s/.test(a) || /\s/.test(b)) return { allowed: true };

  if (a === b && INSEPARABLE.includes(a)) return { allowed: false, rule: "inseparable" };
  if (LINE_START_PROHIBITED.has(b)) return { allowed: false, rule: "line-start" };
  if (LINE_END_PROHIBITED.has(a)) return { allowed: false, rule: "line-end" };

  // Numbers: never split a figure, its separators, its sign/currency or its unit.
  if (isDigitChar(a) && isDigitChar(b)) return { allowed: false, rule: "number" };
  if (isDigitChar(a) && NUMERIC_SEPARATOR_RE.test(b) && isDigitChar(n2)) return { allowed: false, rule: "number" };
  if (NUMERIC_SEPARATOR_RE.test(a) && isDigitChar(p2) && isDigitChar(b)) return { allowed: false, rule: "number" };
  if (PREFIX_NUMERIC_RE.test(a) && isDigitChar(b)) return { allowed: false, rule: "prefix-unit" };
  if (isDigitChar(a) && (POSTFIX_NUMERIC_RE.test(b) || CJK_UNIT_SQUARE_RE.test(b))) {
    return { allowed: false, rule: "postfix-unit" };
  }
  // A figure binds to the counter / unit ideograph that follows it (`25日`, `3匹`, `12,800円`).
  if (isDigitChar(a) && IDEOGRAPH_RE.test(b)) return { allowed: false, rule: "number-counter" };
  // A magnitude after a figure is still the number, so its counter / unit binds to it too (`30万円`, `1.5億人`, `三千万円`).
  if (KANJI_MAGNITUDE_RE.test(a) && (isDigitChar(p2) || KANJI_DIGIT_RE.test(p2)) && IDEOGRAPH_RE.test(b) && !KANJI_DIGIT_RE.test(b)) {
    return { allowed: false, rule: "number-counter" };
  }
  // Kanji numerals (`二〇二六`, `三十五`) are one number.
  if (KANJI_DIGIT_RE.test(a) && KANJI_DIGIT_RE.test(b)) return { allowed: false, rule: "kanji-number" };
  // A wave dash between two figures is a range (`10:30〜18:00`): keep the range on one line.
  if (HYPHENS.includes(a) && isDigitChar(b) && isDigitChar(p2)) return { allowed: false, rule: "number-range" };

  return { allowed: true };
}

export function isBreakAllowed(before, after) {
  return checkBreak(before, after).allowed;
}

/**
 * Merge adjacent tokens whose boundary JLREQ forbids as a line break. Whitespace tokens are kept
 * as-is (a space is always a legitimate opportunity). Idempotent.
 *
 * @param {string[]} tokens
 * @returns {string[]}
 */
export function mergeKinsokuTokens(tokens) {
  const out = [];
  for (const tok of tokens) {
    if (!tok) continue;
    const prev = out.length ? out[out.length - 1] : null;
    if (prev !== null && !/^\s+$/.test(prev) && !/^\s+$/.test(tok) && !isBreakAllowed(prev, tok)) {
      out[out.length - 1] = prev + tok;
      continue;
    }
    out.push(tok);
  }
  return out;
}

/**
 * Where inside one token would a browser still find a UAX #14 break opportunity that the engine
 * wants suppressed? (`word-break: keep-all` already removes the ones between letters, so only
 * boundaries after closing punctuation, postfix signs, hyphens and middle dots remain.)
 * Returns the code-unit offsets *after* which a break must not happen.
 *
 * @param {string} token
 * @returns {number[]}
 */
export function findNativeBreaksToSuppress(token) {
  const s = String(token || "");
  const out = [];
  const chars = Array.from(s);
  let off = 0;
  for (let i = 0; i < chars.length - 1; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    off += ch.length;
    if (/\s/.test(ch) || /\s/.test(next) || INVISIBLE_CHAR_RE.test(ch) || INVISIBLE_CHAR_RE.test(next)) continue;
    if (LINE_START_PROHIBITED.has(next)) continue; // browser already forbids it under line-break: strict
    const opensAfter =
      CLOSING_BRACKETS.includes(ch) ||
      "％%‰".includes(ch) ||
      HYPHENS.includes(ch) ||
      "-・".includes(ch) ||
      DIVIDING_PUNCT.includes(ch);
    if (opensAfter) out.push(off);
  }
  return out;
}

/**
 * Find JLREQ violations in already-broken lines (used by `audit_web.mjs`).
 * `lines` are the visible strings of consecutive rendered lines of one block.
 *
 * @param {string[]} lines
 * @returns {Array<{ line: number, rule: string, context: string }>}
 */
export function findKinsokuViolations(lines) {
  const issues = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const before = String(lines[i] || "").replace(/\s+$/, "");
    const after = String(lines[i + 1] || "").replace(/^\s+/, "");
    if (!before || !after) continue;
    // A line that originally ended in whitespace is a legitimate (space) break.
    if (/\s$/.test(lines[i] || "")) continue;
    const r = checkBreak(before, after);
    if (!r.allowed) {
      issues.push({
        line: i + 1,
        rule: r.rule,
        context: `…${Array.from(before).slice(-6).join("")} / ${Array.from(after).slice(0, 6).join("")}…`,
      });
    }
  }
  return issues;
}

/** Punctuation that carries a half-em of built-in space after its ink (closing brackets, 、。，．). */
const TRAILING_AKI = new Set(Array.from("’”）〕］｝〉》」』】⦆〙〗»〟、。，．"));
/** Punctuation that carries a half-em of built-in space before its ink (opening brackets). */
const LEADING_AKI = new Set(Array.from("‘“（〔［｛〈《「『【⦅〘〖«〝"));

/**
 * JLREQ adjacent-punctuation spacing (約物の連続): which characters of `chars` should be set half-width so two
 * neighbouring punctuation marks leave a half-em, not a full em, between them. This is what CSS
 * `text-spacing-trim` does natively (Chromium only); the engine uses it as a fallback elsewhere.
 * Also halves an opening bracket that starts a block (`trim-start`).
 *
 * @param {string[]} chars visible characters of one block-level run, in order
 * @param {{ atBlockStart?: boolean }} [opts]
 * @returns {Set<number>} indices to set half-width
 */
export function findAdjacentPunctuationTrims(chars, opts = {}) {
  return new Set(findAdjacentPunctuationPairs(chars, opts).map((p) => p.trim));
}

/**
 * Same as `findAdjacentPunctuationTrims`, with the pair each trim belongs to:
 * `{ trim, first, second }` (`first`/`second` are the indices of the two neighbours; -1 for a block start).
 */
export function findAdjacentPunctuationPairs(chars, { atBlockStart = false } = {}) {
  const out = [];
  if (atBlockStart && chars.length && LEADING_AKI.has(chars[0])) out.push({ trim: 0, first: -1, second: 0 });
  for (let i = 0; i + 1 < chars.length; i++) {
    const a = chars[i];
    const b = chars[i + 1];
    if (TRAILING_AKI.has(a) && (TRAILING_AKI.has(b) || LEADING_AKI.has(b))) out.push({ trim: i, first: i, second: i + 1 });
    else if (LEADING_AKI.has(a) && LEADING_AKI.has(b)) out.push({ trim: i + 1, first: i, second: i + 1 });
  }
  return out;
}

