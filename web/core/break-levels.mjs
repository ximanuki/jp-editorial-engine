/**
 * web/core/break-levels.mjs — line-break levels (改行の3段) by medium.
 *
 * How strictly a line may break depends on the medium, the way JLREQ itself is applied strictly to books and only
 * in part to the web and to UI. One markup serves all three levels; the stylesheet picks the level from
 * `data-ed-preset` (or `data-ed-break`), so nothing has to be re-rendered when the preset changes.
 *
 *   char   (字単位 / 書籍の基準: book, magazine, docs)
 *          Justified text breaks between any two characters that kinsoku and the inseparable groups allow
 *          (`word-break: normal; line-break: strict`). Lines stay solid; even expansion between Japanese characters
 *          is at most 四分 (0.25em, JLREQ 3.8.4 c) unless an inseparable group leaves no other way.
 *   word   (語単位 / Web本文: editorial, lp, luxury, and text with no preset)
 *          Words are kept. Beyond the phrase (文節) boundaries a line may also break before a particle that follows
 *          a content word and between number groups (`10:30〜／18:00`, `2026年／12月`): the soft folds. A line may
 *          open by about 0.3em. Only in a paragraph where a line still opens past that (a long phrase that
 *          cannot fold, `「お問い合わせください」`), the fitter may also break inside a word at a meaning boundary: the
 *          inner folds (`問い／合わせ`), chosen for the whole paragraph with its line count unchanged.
 *   phrase (文節単位 / UI・図解: ui, slide, poster)
 *          Left-aligned; breaks only at phrase boundaries, soft folds stay dormant.
 *
 * Never broken at any level: kinsoku, and a figure with its separators, sign, unit or counter (`¥12,800`, `25℃`,
 * `10:30`, `30万円`) — see `findKeepRanges` in `kinsoku.mjs`.
 *
 * Pure string logic shared by the HTML, React and rehype renderers.
 */
import { isBreakAllowed, findNativeBreaksToSuppress, findKeepRanges } from "./kinsoku.mjs";
import { findNumberGroups } from "./wao-tokens.mjs";

export const BREAK_LEVELS = Object.freeze({
  char: Object.freeze({ id: "char", labelJa: "字単位（書籍の基準）", justify: true, maxStretchEm: 0.25, softBreaks: false, wordBreak: "normal" }),
  word: Object.freeze({ id: "word", labelJa: "語単位（Web本文）", justify: true, maxStretchEm: 0.3, softBreaks: true, wordBreak: "keep-all" }),
  phrase: Object.freeze({ id: "phrase", labelJa: "文節単位（UI・図解）", justify: false, maxStretchEm: null, softBreaks: false, wordBreak: "keep-all" }),
});
export const BREAK_LEVEL_NAMES = Object.freeze(Object.keys(BREAK_LEVELS));
/** Level used when no preset (and no `data-ed-break`) says otherwise: body text on the web. */
export const DEFAULT_BREAK_LEVEL = "word";

/** Resolve a level name (case-insensitive). Unknown values give `fallback`. */
export function resolveBreakLevel(value, fallback = DEFAULT_BREAK_LEVEL) {
  if (typeof value !== "string") return fallback;
  const key = value.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(BREAK_LEVELS, key) ? key : fallback;
}

const KANJI = "\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff々〆ヶ";
const INVISIBLE_RE = /[\u2060\u200b\u00ad\ufeff]/g;
const LEAD_STRIP_RE = /^[\s「『（【〔〈《［｛(["“‘]+/;

/**
 * Particles a line may start with at the `word` level, as the dictionary segments them. Case, binding and
 * adverbial particles only: sentence-final particles (ね, よ, か), the copula (だ, です, な) and inflection tails
 * (て, た, ない …) always stay with the word before them.
 */
const PARTICLE_TOKENS = new Set([
  "は", "が", "を", "に", "で", "と", "の", "へ", "や", "も",
  "から", "まで", "より", "など", "だけ", "ほど", "のみ", "ばかり", "さえ", "こそ",
  "には", "にも", "では", "でも", "とは", "とも", "への", "での", "との", "からの", "までの", "よりも",
  "について", "に関して", "に対して", "に対する", "において", "における", "によって", "により", "による",
  "にとって", "として", "とともに", "をめぐる", "をめぐって", "を通じて",
]);
/** Nouns and pronouns written in hiragana that a particle may follow (`こと／が`, `よう／に`, `これ／を`). */
const HIRAGANA_NOUNS = new Set([
  "こと", "もの", "ため", "よう", "ところ", "とき", "ほう", "うち", "まま", "はず", "わけ", "つもり",
  "これ", "それ", "あれ", "どれ", "ここ", "そこ", "どこ", "だれ", "なに", "いつ", "みんな", "あなた", "わたし",
  "たち", "さん", "さま", "ごと", "あと", "まえ", "うえ", "なか", "ほか", "それぞれ", "すべて",
]);
/** The end of a content word: kanji, katakana, a Latin letter, a figure, a unit sign or a closing bracket. */
const CONTENT_END_RE = new RegExp(`[${KANJI}\\u30a1-\\u30fa\\u30fcA-Za-z0-9０-９％%‰°℃℉\\u3300-\\u33ff」』）】〕〉》］｝)\\]"”’]$`, "u");
/** A kanji word that ends in its own okurigana: `見積もり`, `折り返し`, `読む`, `高い`. */
const OKURIGANA_WORD_RE = new RegExp(`[${KANJI}][\\u3041-\\u3096]{1,4}$`, "u");
const COPULA_AFTER_DE_RE = /^(?:す|した|して|しょ|ある|あり|あっ|あろ|あれ|ござ)/;
const SINGLE_KANJI_RE = new RegExp(`^[${KANJI}]$`, "u");
const HIRAGANA_END_RE = /[\u3041-\u3096]$/;
/** Between number groups: after the dash of a range, and between the parts of a date or a time. */
const NUMBER_GROUP_RE = /(?<=[0-9０-９][〜～–])(?=[0-9０-９¥￥$€£])|(?<=[0-9０-９](?:年|月|日|時|分|秒|週|か月|カ月|ヶ月))(?=[0-9０-９])/gu;

function coreLength(s) {
  return Array.from(String(s || "").replace(INVISIBLE_RE, "").replace(LEAD_STRIP_RE, "")).length;
}

/**
 * Where inside one phrase chunk may a line also break at the `word` level?
 *
 * @param {string} chunk one token of `segmentJapaneseWords` (a phrase: word + particles + punctuation)
 * @param {number[]} bounds code-unit offsets of the dictionary's own word boundaries inside `chunk`
 * @param {{ minTailChars?: number }} [opts] `minTailChars`: for the last chunk of a block, the characters that
 *        must stay after a fold so the last line never ends up as a stub
 * @returns {number[]} sorted code-unit offsets
 */
export function findSoftBreakOffsets(chunk, bounds = [], opts = {}) {
  const s = String(chunk || "");
  if (s.length < 3 || /^\s+$/.test(s)) return [];
  const sorted = Array.from(new Set(bounds.filter((o) => o > 0 && o < s.length))).sort((a, b) => a - b);
  const out = new Set();

  for (let i = 0; i < sorted.length; i++) {
    const off = sorted[i];
    const prev = i > 0 ? sorted[i - 1] : 0;
    const next = i + 1 < sorted.length ? sorted[i + 1] : s.length;
    const leftTok = s.slice(prev, off).replace(INVISIBLE_RE, "");
    const rightTok = s.slice(off, next).replace(INVISIBLE_RE, "");
    if (!PARTICLE_TOKENS.has(rightTok)) continue;
    // `で` that opens the copula (です, でした, である …) is an inflection, not a particle.
    if (rightTok === "で" && COPULA_AFTER_DE_RE.test(s.slice(next).replace(INVISIBLE_RE, ""))) continue;
    // The word before the particle must be a content word: it ends in kanji, katakana, Latin, a figure, a unit or a
    // closing bracket; or it is a kanji word with its okurigana (`見積もり／を`, `読む／と`), a noun in `-さ`
    // (`読みやすさ／は`) or a noun written in hiragana. This keeps particle chains (`に／は`), inflections
    // (`静か／に`, `読ん／で`, `急い／で`) and adverbs the dictionary cut apart together.
    const okurigana = OKURIGANA_WORD_RE.test(leftTok);
    if (!CONTENT_END_RE.test(leftTok) && !okurigana && leftTok !== "さ" && !HIRAGANA_NOUNS.has(leftTok)) continue;
    if (okurigana && /^[にで]/.test(rightTok) && /か$/.test(leftTok)) continue;
    if (okurigana && /^で/.test(rightTok) && /[んい]$/.test(leftTok)) continue;
    const left = s.slice(0, off);
    // A single character is not left alone before the fold (`目／につく`, `特／に`, `本／を`).
    if (coreLength(left) < 2) continue;
    if (SINGLE_KANJI_RE.test(leftTok) && HIRAGANA_END_RE.test(s.slice(0, prev))) continue;
    if (!isBreakAllowed(left, s.slice(off))) continue;
    out.add(off);
  }

  NUMBER_GROUP_RE.lastIndex = 0;
  let m;
  while ((m = NUMBER_GROUP_RE.exec(s))) {
    const off = m.index;
    if (off > 0 && off < s.length) out.add(off);
    if (m.index === NUMBER_GROUP_RE.lastIndex) NUMBER_GROUP_RE.lastIndex++;
  }

  let res = Array.from(out).sort((a, b) => a - b);
  const minTail = Number.isFinite(opts.minTailChars) ? opts.minTailChars : 0;
  if (minTail > 0) {
    const strip = /[\s。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;\u2060\u200b]+$/;
    res = res.filter((off) => Array.from(s.slice(off).replace(strip, "")).length >= minTail);
  }
  return res;
}

const HIRAGANA_ONE_RE = /^[\u3041-\u3096]$/;
const KANJI_ONE_RE = new RegExp(`^[${KANJI}]$`, "u");
/** A kanji stem with its okurigana, directly before an inner fold: `問い`, `置き`, `引っ`, `折り`. */
const INNER_LEFT_RE = new RegExp(`[${KANJI}][\\u3041-\\u3096]{1,3}$`, "u");
const KANJI_WORD_RE = new RegExp(`^[${KANJI}][${KANJI}\\u3041-\\u3096]+$`, "u");
const HIRAGANA_ONLY_RE = /^[\u3041-\u3096]+$/;
/** After a single kanji these mean the kanji was a suffix or a noun of its own (`組み方／です`, `買い物／だ`). */
const COPULA_TOKENS = new Set(["です", "でし", "でしょ", "だ", "だっ", "だろ", "な", "なら", "じゃ", "か", "ね", "よ"]);

/**
 * Where inside one phrase chunk may a line break as a last resort, inside a word at a meaning boundary?
 * The inner folds of the `word` level: dormant in the markup, turned on by the fitter only in a paragraph where a
 * line opens past the level's allowance.
 *
 * An inner fold sits where a kanji follows a kanji stem and its okurigana: the seam of a compound (`問い／合わせ`,
 * `置き／換えます`, `折り／返さず`, `引っ／越し`). Both sides keep at least two characters. Never inside okurigana
 * (`合／わせ`), never inside a run of katakana or of Latin letters, never before a kanji that only closes the word
 * before it (`組み方`, `買い物`), and never where a soft fold already is.
 *
 * @param {string} chunk one token of `segmentJapaneseWords`
 * @param {number[]} bounds code-unit offsets of the dictionary's own word boundaries inside `chunk`
 * @param {number[]} [soft] the chunk's soft fold offsets (`findSoftBreakOffsets`)
 * @param {{ minTailChars?: number }} [opts] as for `findSoftBreakOffsets`
 * @returns {number[]} sorted code-unit offsets
 */
export function findInnerBreakOffsets(chunk, bounds = [], soft = [], opts = {}) {
  const s = String(chunk || "");
  if (s.length < 4 || /^\s+$/.test(s)) return [];
  const edges = [0, ...Array.from(new Set(bounds.filter((o) => o > 0 && o < s.length))).sort((a, b) => a - b), s.length];
  const softSet = new Set(soft);
  const out = [];
  for (let off = 2; off <= s.length - 2; off++) {
    if (!HIRAGANA_ONE_RE.test(s[off - 1]) || !KANJI_ONE_RE.test(s[off])) continue;
    if (softSet.has(off)) continue;
    const left = s.slice(0, off);
    if (!INNER_LEFT_RE.test(left)) continue;
    // The word that starts at the fold: the rest of the dictionary word the fold is in, or the word after it.
    const e = edges.findIndex((x) => x > off);
    const head = s.slice(off, edges[e]).replace(INVISIBLE_RE, "");
    if (head.length >= 2) {
      // `合わせ`, `換え`, `扱い`: a kanji with its own okurigana, or a second kanji
      if (!KANJI_WORD_RE.test(head)) continue;
    } else {
      // The dictionary cut a verb into letters (`返|さ|ず`, `使|え|ます`): its inflection tail has to follow. A
      // particle or the copula there means the kanji only closes the word before it.
      const tail = e + 1 < edges.length ? s.slice(edges[e], edges[e + 1]).replace(INVISIBLE_RE, "") : "";
      if (!HIRAGANA_ONLY_RE.test(tail) || PARTICLE_TOKENS.has(tail) || COPULA_TOKENS.has(tail)) continue;
    }
    if (!isBreakAllowed(left, s.slice(off))) continue;
    out.push(off);
  }
  const minTail = Number.isFinite(opts.minTailChars) ? opts.minTailChars : 0;
  if (minTail > 0) {
    const strip = /[\s。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;\u2060\u200b]+$/;
    return out.filter((off) => Array.from(s.slice(off).replace(strip, "")).length >= minTail);
  }
  return out;
}

/** Tokens longer than this are left breakable (an over-long nowrap box would overflow narrow columns). */
export const GLUE_MAX_GRAPHEMES = 24;

const LATIN_TOKEN_RE = /[A-Za-z][A-Za-z0-9.+#\-_']*(?:[\s\u00a0]+[A-Za-z0-9][A-Za-z0-9.+#\-_']*)*|[0-9]+(?:[.,:][0-9]+)*/g;

/**
 * Keep ranges of `text`, widened so they never cut through a Latin word or a figure (`iPhone15台` stays one run).
 * In vertical text a symbol-joined figure is one sideways run, so a range never cuts through it either
 * (`2026-12-23付`), and one with hyphens or full-width symbols, where a browser may break, is a range of its own.
 */
function keepRangesFor(text, protect, vertical) {
  const ranges = findKeepRanges(text, { protect });
  const groups = vertical ? findNumberGroups(text) : [];
  for (const [a, b] of groups) if (/[-．，：／－]/.test(text.slice(a, b))) ranges.push([a, b]);
  if (!ranges.length) return ranges;
  ranges.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const spans = [...groups];
  LATIN_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = LATIN_TOKEN_RE.exec(text))) spans.push([m.index, m.index + m[0].length]);
  for (const r of ranges) {
    for (const [a, b] of spans) {
      if (r[0] > a && r[0] < b) r[0] = a;
      if (r[1] > a && r[1] < b) r[1] = b;
    }
  }
  const merged = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const last = merged[merged.length - 1];
    if (ranges[i][0] < last[1]) last[1] = Math.max(last[1], ranges[i][1]);
    else merged.push(ranges[i]);
  }
  return merged;
}

function countGraphemes(s) {
  return Array.from(s).length;
}

/**
 * How one chunk (or the part of a chunk inside one text node) is boxed.
 *
 * - `runs` of a part marked `keep` go in `span.ed-nowrap[data-ed-keep]`: never broken at any level.
 * - A part with `glue` goes in `span.ed-nowrap[data-ed-glue]`: it holds a break the browser would still find under
 *   `word-break: keep-all` (after `」`, `％`, `〜` …); released at the `char` level.
 * - Between parts sits a fold: a soft fold, `<wbr data-ed-soft>`, or (where `fold` of the part after it says
 *   `"inner"`) an inner fold, `<wbr data-ed-inner>`. No nowrap box spans an inner fold except the switched outer
 *   one, so a fold the fitter turns on can always break; under `keep-all` the browser finds no break there by
 *   itself, so nothing has to hold it while it is dormant.
 * - `outerGlue` wraps the whole chunk in `span.ed-nowrap[data-ed-glue]`, with `data-ed-split` when it holds soft
 *   folds: a fold that falls exactly where the browser would break anyway (`」／を`, `〜／18:00`) needs the box
 *   while the fold is dormant and must lose it while the fold is live (WebKit never breaks inside a nowrap box,
 *   not even at a `<wbr>`), so the stylesheet switches that box with the level.
 *
 * @param {string} text plain text of the chunk part
 * @param {number[]} [soft] soft fold offsets inside `text`
 * @param {{ protect?: string[], keep?: boolean, inner?: number[], direction?: "horizontal" | "vertical" }} [opts]
 *        `inner`: inner fold offsets inside `text`
 * @returns {{ outerGlue: boolean, split: boolean, parts: Array<{ glue: boolean, fold: "soft" | "inner" | null, runs: Array<{ text: string, keep: boolean }> }> }}
 */
export function planChunkBoxes(text, soft = [], opts = {}) {
  const s = String(text || "");
  const softOffs = Array.from(new Set(soft.filter((o) => o > 0 && o < s.length))).sort((a, b) => a - b);
  const native = findNativeBreaksToSuppress(s);
  const tooLong = countGraphemes(s) > GLUE_MAX_GRAPHEMES;
  const keeps = opts.keep === false ? [] : keepRangesFor(s, opts.protect, opts.direction === "vertical");
  // A soft fold never falls inside an inseparable group.
  const folds = softOffs.filter((o) => !keeps.some(([a, b]) => o > a && o < b));
  // Nor does an inner fold; and it is never where a soft fold is or where the browser would break anyway.
  const inner = Array.from(new Set(Array.isArray(opts.inner) ? opts.inner : []))
    .filter((o) => o > 0 && o < s.length && !folds.includes(o) && !native.includes(o) && !keeps.some(([a, b]) => o > a && o < b))
    .sort((a, b) => a - b);
  const anyFold = folds.length + inner.length > 0;

  const cuts = [0, ...folds, ...inner, s.length].sort((a, b) => a - b);
  const parts = [];
  for (let p = 0; p + 1 < cuts.length; p++) {
    const a = cuts[p];
    const b = cuts[p + 1];
    const runs = [];
    let at = a;
    for (const [ka, kb] of keeps) {
      if (kb <= a || ka >= b) continue;
      const ks = Math.max(ka, a);
      const ke = Math.min(kb, b);
      if (ks > at) runs.push({ text: s.slice(at, ks), keep: false });
      runs.push({ text: s.slice(ks, ke), keep: true });
      at = ke;
    }
    if (at < b) runs.push({ text: s.slice(at, b), keep: false });
    const nativeInside = native.some((o) => o > a && o < b);
    parts.push({ glue: !tooLong && anyFold && nativeInside, fold: p === 0 ? null : inner.includes(a) ? "inner" : "soft", runs });
  }
  const nativeAtFold = folds.some((o) => native.includes(o));
  const outerGlue = !tooLong && (anyFold ? nativeAtFold : native.length > 0);
  return { outerGlue, split: outerGlue && folds.length > 0, parts };
}

/**
 * Where a phrase ends with a mark that may hang (`、` `。`) and the next one opens with a `nowrap` box, the three
 * renderers put an empty inline box (`<span data-ed-gap>`) after the `<wbr>`.
 * WebKit (`hanging-punctuation: allow-end`, 2026-12) otherwise draws the phrase before the fold twice, at the end of one
 * line and again at the start of the next, when it fits only with its mark hanging. The box is empty and has no width:
 * the other browsers lay the text out exactly as without it.
 */
export const HANGING_MARK_END_RE = /[、。，．､｡]$/;
