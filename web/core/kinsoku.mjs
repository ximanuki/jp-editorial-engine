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
/** The dashes of a range (`10:30〜18:00`, `12–15`). A line may break after one, never before it. */
export const RANGE_DASHES = "〜～–";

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
  // A wave dash between two figures is a range (`10:30〜18:00`): segmentation keeps it in one token. A line that does
  // break after the dash is still well set (`isRangeBreak`), so the checks on finished lines let it pass.
  if (HYPHENS.includes(a) && isDigitChar(b) && isDigitChar(p2)) return { allowed: false, rule: "number-range" };

  return { allowed: true };
}

export function isBreakAllowed(before, after) {
  return checkBreak(before, after).allowed;
}

/** Does a line that ends in `before` break a range right after its dash (`10:30〜／18:00`)? JLREQ allows that. */
export function isRangeBreak(before, after) {
  return RANGE_DASHES.includes(lastVisibleChars(before, 1)[0] || " ") && checkBreak(before, after).rule === "number-range";
}

/**
 * Rules that hold at every line-break level (分離禁止): a figure with its separators, sign, unit or counter, and
 * kanji numerals. `number-range` (`10:30〜18:00`) is not one of them: JLREQ lets a line break after the dash, so
 * the range is kept together only where words are kept together (see `break-levels.mjs`).
 */
const MUST_KEEP_RULES = new Set(["number", "prefix-unit", "postfix-unit", "number-counter", "kanji-number"]);
/** Line-start-prohibited characters that browsers still break before under `word-break: normal; line-break: strict`
 *  (measured in Chromium 158 and WebKitGTK 2.52: fullwidth tilde and the enclosed CJK unit squares). */
const NON_NATIVE_LINE_START_RE = /^[\uff5e\u3300-\u33ff]$/u;
const ASCII_NUMERIC_RE = /^[\x21-\x7e]$/;

/**
 * Is the forbidden boundary between `a` and `b` already enforced by the browser when it breaks at character level
 * (`word-break: normal; line-break: strict`)? UAX #14 keeps ASCII figures, their separators and currency signs
 * together; it does not know counters (`30万円`, `3匹`), kanji numerals, fullwidth digits or unit squares.
 */
function isNativelyKept(rule, a, b) {
  if (rule === "line-start") return !NON_NATIVE_LINE_START_RE.test(b);
  if (rule === "line-end" || rule === "inseparable") return true;
  if (rule === "number") return ASCII_NUMERIC_RE.test(a) && ASCII_NUMERIC_RE.test(b);
  if (rule === "prefix-unit") return (ASCII_NUMERIC_RE.test(a) || /^\p{Sc}$/u.test(a)) && ASCII_NUMERIC_RE.test(b);
  if (rule === "postfix-unit") return ASCII_NUMERIC_RE.test(a) && /^\p{Sc}$/u.test(b);
  return false;
}

/**
 * Inseparable groups the engine has to hold itself when the browser breaks at character level (書籍の基準):
 * maximal runs of characters joined by a boundary that is forbidden at every level, where at least one of those
 * boundaries is not enforced natively. Returns `[start, end)` code-unit ranges, in order, never overlapping.
 * `protect` adds terms the caller wants kept whole (product names). A space inside a term stays a legitimate break
 * opportunity, as everywhere else in this module (`Google／Sheets`), and a part in Latin letters needs no box: the
 * browser never breaks inside it. So only the parts a character-level break could split are returned.
 *
 * @param {string} text
 * @param {{ protect?: string[] }} [opts]
 * @returns {Array<[number, number]>}
 */
export function findKeepRanges(text, opts = {}) {
  const s = String(text || "");
  const ranges = [];
  const chars = Array.from(s);
  const offs = [];
  let off = 0;
  for (const ch of chars) {
    offs.push(off);
    off += ch.length;
  }
  offs.push(off);
  let runStart = -1;
  let needsBox = false;
  const close = (endIdx) => {
    if (runStart >= 0 && needsBox) ranges.push([offs[runStart], offs[endIdx]]);
    runStart = -1;
    needsBox = false;
  };
  for (let i = 0; i + 1 < chars.length; i++) {
    const a = chars[i];
    const b = chars[i + 1];
    let joined = false;
    if (!/\s/.test(a) && !/\s/.test(b)) {
      const r = checkBreak(s.slice(0, offs[i + 1]).slice(-4), s.slice(offs[i + 1], offs[i + 1] + 4));
      if (!r.allowed && (MUST_KEEP_RULES.has(r.rule) || r.rule === "line-start" || r.rule === "line-end" || r.rule === "inseparable")) {
        joined = true;
        if (runStart < 0) runStart = i;
        if (!isNativelyKept(r.rule, a, b)) needsBox = true;
      }
    }
    if (!joined) close(i + 1);
  }
  close(chars.length);

  const terms = Array.isArray(opts.protect) ? opts.protect.filter((t) => typeof t === "string" && t.length > 1) : [];
  for (const term of terms) {
    let at = s.indexOf(term);
    while (at >= 0) {
      for (const part of term.matchAll(/\S+/g)) {
        if (part[0].length > 1 && /[^\u0000-\u024f]/.test(part[0])) ranges.push([at + part.index, at + part.index + part[0].length]);
      }
      at = s.indexOf(term, at + term.length);
    }
  }
  if (ranges.length < 2) return ranges;
  ranges.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const merged = [ranges[0].slice()];
  for (let i = 1; i < ranges.length; i++) {
    const last = merged[merged.length - 1];
    if (ranges[i][0] < last[1]) last[1] = Math.max(last[1], ranges[i][1]);
    else merged.push(ranges[i].slice());
  }
  return merged;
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
 * `lines` are the visible strings of consecutive rendered lines of one block. A range broken after its dash
 * (`10:30〜／18:00`) is no violation; one broken before it, or inside a figure (`10:／30`), is.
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
    if (!r.allowed && !isRangeBreak(before, after)) {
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

