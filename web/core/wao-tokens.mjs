/**
 * web/core/wao-tokens.mjs — Shared Japanese/Latin (Wao-konshoku) & Vertical TCY tokenization helpers.
 * Single source of truth consumed by `editorial.mjs`, `react.mjs`, and `rehype-editorial.mjs`.
 */

export const WAO_TOKEN_RE =
  /([!?！？]{2}|[%％]|[A-Za-z][A-Za-z0-9.+#\-_\u2060']*(?:[\s\u00a0]+[A-Za-z0-9][A-Za-z0-9.+#\-_\u2060']*)*|[0-9]+(?:\.[0-9]+)?)/g;

export const VERTICAL_TCY_RE = /^(?:[0-9]{1,2}|[A-Z]{2}|[!?！？]{2}|[%％])$/;

/** The symbols that join the parts of a figure; full-width ones too (`2026／12／23`). */
const NUMBER_JOINT = "[.,:/\\-．，：／－]";
/**
 * A figure joined by symbols: `10:30`, `12,800`, `3.5`, `2026/12/23`, `03-1234-5678`, with a currency sign in
 * front (`¥12,800`, `$9`) and a percent sign behind (`12.5%`). In vertical text the whole group lies sideways as
 * one run (横倒し); setting its parts one by one would stand `10` and `30` upright around a colon lying on its side.
 * A wave dash makes a range of two groups, not one group.
 */
export const NUMBER_GROUP_SOURCE = `[¥$€£][0-9]+(?:${NUMBER_JOINT}[0-9]+)*[%％]?|[0-9]+(?:${NUMBER_JOINT}[0-9]+)+[%％]?`;
export const NUMBER_GROUP_RE = new RegExp(`^(?:${NUMBER_GROUP_SOURCE})$`);
/** The same groups inside running text; the digits of a product code or a URL (`AB-1234/56`) are not a group. */
const NUMBER_GROUP_IN_TEXT_RE = new RegExp(`(?<![A-Za-z0-9])(?<![A-Za-z0-9][.,:/\\-_])(?:${NUMBER_GROUP_SOURCE})`, "g");

/**
 * Where the symbol-joined figures of `text` are, as `[start, end)` code-unit ranges.
 * @param {string} text
 * @returns {Array<[number, number]>}
 */
export function findNumberGroups(text) {
  return Array.from(String(text || "").matchAll(NUMBER_GROUP_IN_TEXT_RE), (m) => [m.index, m.index + m[0].length]);
}
/** A plain number of three or more digits (`2026`, `120`): sideways, or upright one digit per character (書籍の基準). */
export const VERTICAL_LONG_NUMBER_RE = /^[0-9]{3,}$/;

/** `WAO_TOKEN_RE` for vertical text: a symbol-joined figure is matched whole, before its digits. */
export const WAO_TOKEN_VERTICAL_RE = new RegExp(
  `([!?！？]{2}|${NUMBER_GROUP_SOURCE}|[%％]|[A-Za-z][A-Za-z0-9.+#\\-_\u2060']*(?:[\\s\u00a0]+[A-Za-z0-9][A-Za-z0-9.+#\\-_\u2060']*)*|[0-9]+(?:\\.[0-9]+)?)`,
  "g"
);

export const OPTICAL_STRENGTH_PRESETS = Object.freeze({
  none: 0,
  subtle: 0.35,
  book: 0.55,
  editorial: 0.8,
  display: 1.0,
  poster: 1.0,
});

export const SPACING_TONE_PRESETS = Object.freeze({
  tight: -0.015,
  neutral: 0,
  airy: 0.028,
  relaxed: 0.065,
  spacious: 0.12,
  monumental: 0.2,
});

const TRACKING_MIN_EM = -0.08;
const TRACKING_MAX_EM = 0.6;

/**
 * Resolve an optical kerning strength value (`0..1` or preset name).
 */
export function resolveOpticalStrength(value, fallback = 1) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.min(1, value));
  }
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) return fallback;
    if (Object.prototype.hasOwnProperty.call(OPTICAL_STRENGTH_PRESETS, trimmed)) {
      return OPTICAL_STRENGTH_PRESETS[trimmed];
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(1, parsed));
    }
  }
  return fallback;
}

/**
 * Resolve a spacing tone value (preset name, numeric `em`, or `"0.12"` / `"0.12em"` string).
 */
export function resolveSpacingTone(value, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(TRACKING_MIN_EM, Math.min(TRACKING_MAX_EM, value));
  }
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) return fallback;
    if (Object.prototype.hasOwnProperty.call(SPACING_TONE_PRESETS, trimmed)) {
      return SPACING_TONE_PRESETS[trimmed];
    }
    const stripped = trimmed.endsWith("em") ? trimmed.slice(0, -2).trim() : trimmed;
    if (stripped) {
      const parsed = Number(stripped);
      if (Number.isFinite(parsed)) {
        return Math.max(TRACKING_MIN_EM, Math.min(TRACKING_MAX_EM, parsed));
      }
    }
  }
  return fallback;
}

/**
 * Resolve an explicit uniform tracking value (`em` number or `"0.14em"` string, or tone preset name).
 */
export function resolveTrackingEm(value, fallback = 0) {
  return resolveSpacingTone(value, fallback);
}

/**
 * Format a numeric `em` value cleanly for CSS custom properties (e.g. `0em`, `0.14em`, `-0.01em`).
 */
export function formatEmValue(value) {
  const n = Number.isFinite(value) ? Number(value.toFixed(4)) : 0;
  return `${Object.is(n, -0) ? 0 : n}em`;
}

/**
 * Split one segmented chunk into typed Wao / TCY / plain text tokens without touching HTML entities.
 *
 * Figures in vertical text:
 *   - one or two digits alone (`12月`, `4日`): 縦中横 (`tcy`);
 *   - a figure joined by symbols (`10:30`, `¥12,800`): one sideways `latin` run, `figure: "group"`;
 *   - a plain number of three or more digits (`2026年`): a `latin` run with `figure: "long"` (class `ed-vnum`),
 *     which the stylesheet lays sideways or stands upright, one full-width digit per character, by preset.
 * The text itself is never changed, so copying and screen readers get the source figures.
 *
 * @param {string} segment
 * @param {{ direction?: "horizontal" | "vertical", tcy?: boolean }} [options]
 * @returns {Array<{ type: "text" | "tcy" | "latin" | "caps", value: string, figure?: "group" | "long" }>}
 */
export function tokenizeWaoSegment(segment, { direction = "horizontal", tcy = true } = {}) {
  if (!segment) return [];
  const parts = segment.split(direction === "vertical" ? WAO_TOKEN_VERTICAL_RE : WAO_TOKEN_RE);
  if (parts.length === 1) return [{ type: "text", value: segment }];
  const tokens = [];
  for (const p of parts) {
    if (!p) continue;
    const clean = p.replace(/\u2060/g, "");
    if (direction === "vertical" && NUMBER_GROUP_RE.test(clean)) {
      tokens.push({ type: "latin", value: p, figure: "group" });
    } else if (direction === "vertical" && tcy && VERTICAL_TCY_RE.test(clean)) {
      tokens.push({ type: "tcy", value: p });
    } else if (/^(?:[!?！？]{2}|[%％])$/.test(clean)) {
      tokens.push({ type: "text", value: p });
    } else if (/[a-z]/.test(clean)) {
      tokens.push({ type: "latin", value: p });
    } else if ((clean.match(/[A-Z]/g) || []).length >= 2) {
      tokens.push({ type: "caps", value: p });
    } else if (direction === "vertical" && VERTICAL_LONG_NUMBER_RE.test(clean)) {
      tokens.push({ type: "latin", value: p, figure: "long" });
    } else if (direction === "vertical" && /^[0-9]{3,}/.test(clean)) {
      tokens.push({ type: "latin", value: p });
    } else {
      tokens.push({ type: "text", value: p });
    }
  }
  // Neighbouring plain pieces (`12` `,` `800`) are one text, whichever renderer turns them into nodes.
  return tokens.reduce((out, tok) => {
    const prev = out[out.length - 1];
    if (prev && prev.type === "text" && tok.type === "text") prev.value += tok.value;
    else out.push(tok);
    return out;
  }, []);
}

/**
 * `tokenizeWaoSegment` for a run that begins or ends inside a Latin phrase (`Studio ` `Display 2台`: a line may break at
 * the space, so only the last word is boxed with the figure and its counter). The pieces keep the type of the phrase they come from, and
 * with it their size and baseline.
 * @param {string} segment
 * @param {{ direction?: "horizontal" | "vertical", tcy?: boolean }} options
 * @param {{ start?: { length: number, type: string }, end?: { length: number, type: string } }} [cut] what `planChunk` says of the run
 */
export function tokenizeWaoRun(segment, options, cut) {
  if (!cut) return tokenizeWaoSegment(segment, options);
  const a = cut.start ? cut.start.length : 0;
  const b = segment.length - (cut.end ? cut.end.length : 0);
  return [
    ...(a ? [{ type: cut.start.type, value: segment.slice(0, a) }] : []),
    ...tokenizeWaoSegment(segment.slice(a, b), options),
    ...(b < segment.length ? [{ type: cut.end.type, value: segment.slice(b) }] : []),
  ];
}

/** Class of a Wao token's span: `ed-latin`, `ed-latin ed-vnum` (a long vertical number), `ed-caps` or `ed-tcy`. */
export function waoTokenClass(tok) {
  if (!tok) return "";
  if (tok.type === "tcy") return "ed-tcy";
  if (tok.type === "caps") return "ed-caps";
  if (tok.type === "latin") return tok.figure === "long" ? "ed-latin ed-vnum" : "ed-latin";
  return "";
}

/**
 * Align morphological word boundaries (`wordSegs`) to optical unit indices (`nodes`) so `<wbr>`
 * lands only on valid semantic boundaries without ever splitting an unbroken Latin run.
 * @param {string[]} wordSegs
 * @param {Array<{ char: string }>} nodes
 * @param {(s: string) => string[]} splitGraphemesFn
 * @returns {Set<number>}
 */
export function computeOpticalWbrIndices(wordSegs, nodes, splitGraphemesFn) {
  const offsets = new Set();
  let charAcc = 0;
  for (let w = 0; w < wordSegs.length - 1; w++) {
    charAcc += splitGraphemesFn(wordSegs[w]).length;
    offsets.add(charAcc);
  }
  const indices = new Set();
  let unitAcc = 0;
  for (let u = 0; u < nodes.length; u++) {
    if (u > 0 && offsets.has(unitAcc)) {
      indices.add(u);
    }
    unitAcc += splitGraphemesFn(nodes[u].char).length;
  }
  return indices;
}
