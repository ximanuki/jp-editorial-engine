/**
 * web/core/break-levels.mjs — line-break levels (改行の4段) by medium.
 *
 * How strictly a line may break depends on the medium, the way JLREQ itself is applied strictly to books and only
 * in part to the web and to UI. One markup serves every level; the stylesheet picks the level from
 * `data-ed-preset` (or `data-ed-break`), so nothing has to be re-rendered when the preset changes.
 *
 *   char   (字単位 / 書籍の基準: book, magazine)
 *          Justified text breaks between any two characters that kinsoku and the inseparable groups allow
 *          (`word-break: normal; line-break: strict`). Lines stay solid; even expansion between Japanese characters
 *          is at most 四分 (0.25em, JLREQ 3.8.4 c) unless an inseparable group leaves no other way.
 *   auto   (段落ごと / 資料: docs)
 *          Starts at `word` (and without JavaScript stays identical to `word`). After fitting a paragraph at `word`,
 *          only when its widest non-final line opens past `charOverEm` (0.18em, tracking and justification included)
 *          does `fitProseParagraphs` switch that paragraph alone to `char` (kept when it narrows the widest line by
 *          at least 0.02em without lengthening the paragraph).
 *   word   (語単位 / Web本文: editorial, lp, luxury, and text with no preset)
 *          Words are kept. Beyond the phrase (文節) boundaries a line may also break before a particle that follows
 *          a content word and between number groups (`10:30〜／18:00`, `2026年／12月`): the soft folds. A line may
 *          open by about 0.3em. Only in a paragraph where a line still opens past that (a long phrase that
 *          cannot fold, `「お問い合わせください」`), the fitter may also break inside a word at a meaning boundary: the
 *          inner folds (`問い／合わせ`), chosen for the whole paragraph with its line count unchanged.
 *   phrase (文節単位 / UI・図解: ui, slide, poster)
 *          Left-aligned; breaks only at phrase boundaries, soft folds stay dormant.
 *
 * In justified text (`char`, `auto` and `word`) a line may also break inside a long URL, address, path or file name, after `.`
 * `_` `=` `&` `?`: the link folds, `<wbr data-ed-link>` (`findLinkBreakOffsets`).
 *
 * Never broken at any level: kinsoku, and a figure with its separators, sign, unit or counter (`¥12,800`, `25℃`,
 * `10:30`, `30万円`) — see `findKeepRanges` in `kinsoku.mjs`.
 *
 * Pure string logic shared by the HTML, React and rehype renderers.
 */
import { isBreakAllowed, findNativeBreaksToSuppress, findKeepRanges, OPENING_BRACKETS } from "./kinsoku.mjs";
import { findNumberGroups, tokenizeWaoSegment } from "./wao-tokens.mjs";

export const BREAK_LEVELS = Object.freeze({
  char: Object.freeze({ id: "char", labelJa: "字単位（書籍の基準）", justify: true, maxStretchEm: 0.25, charOverEm: null, softBreaks: false, linkBreaks: true, wordBreak: "normal" }),
  auto: Object.freeze({ id: "auto", labelJa: "段落ごと（資料）", justify: true, maxStretchEm: 0.3, charOverEm: 0.18, softBreaks: true, linkBreaks: true, wordBreak: "keep-all" }),
  word: Object.freeze({ id: "word", labelJa: "語単位（Web本文）", justify: true, maxStretchEm: 0.3, charOverEm: null, softBreaks: true, linkBreaks: true, wordBreak: "keep-all" }),
  phrase: Object.freeze({ id: "phrase", labelJa: "文節単位（UI・図解）", justify: false, maxStretchEm: null, charOverEm: null, softBreaks: false, linkBreaks: false, wordBreak: "keep-all" }),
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

/** What is longer than this is left breakable (an over-long nowrap box would overflow narrow columns). */
export const GLUE_MAX_GRAPHEMES = 24;
const fitsBox = (s) => ([a, b]) => countGraphemes(s.slice(a, b)) <= GLUE_MAX_GRAPHEMES;

const LATIN_TOKEN_RE = /[A-Za-z][A-Za-z0-9.+#\-_']*(?:\u00a0+[A-Za-z0-9][A-Za-z0-9.+#\-_']*)*|[0-9]+(?:[.,:][0-9]+)*/g;

/**
 * Keep ranges of `text`, widened so they never cut through a Latin word or a figure (`iPhone15台` stays one run), but
 * not over a space, where a line may break: `Studio Display 2台` keeps `Display 2台`, whose space has become a U+00A0.
 * In vertical text a symbol-joined figure is one sideways run, so a range never cuts through it either
 * (`2026-12-23付`), and one with hyphens or full-width symbols, where a browser may break, is a range of its own.
 */
function keepRangesFor(text, protect, vertical) {
  const ranges = findKeepRanges(text, { protect });
  const groups = vertical ? findNumberGroups(text).filter(fitsBox(text)) : [];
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
  // A number longer than a narrow column stays breakable, as an over-long glue box does. A word the caller asked for not
  const terms = (Array.isArray(protect) ? protect : []).filter((t) => typeof t === "string" && countGraphemes(t) > GLUE_MAX_GRAPHEMES);
  const fits = fitsBox(text);
  return merged.filter((r) => fits(r) || terms.some((t) => text.slice(r[0], r[1]).includes(t)));
}

function countGraphemes(s) {
  return Array.from(s).length;
}

/** Letters and figures of one Latin word, accented letters too (`Saint-Exupéry`). */
const WORD_CHARS = "A-Za-z0-9\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u024f";
const WORD = `[${WORD_CHARS}]+(?:'[${WORD_CHARS}]+)*`;
/**
 * Letters and figures joined by hyphens (`KQ7-2031-MT-0088`, `--save-dev`), with the one mark after them. The box ends
 * after that mark and not before it: WebKit does not kern across the edge of an inline box, and `y.` `P.` `T_` are
 * kerned by up to 0.18em while nothing follows a mark that closely.
 */
const HYPHENED_RE = new RegExp(`(?:-+${WORD}|${WORD}(?=-))(?:-+${WORD})*[.+#_]?`, "g");
/** One word, or several joined by the marks of an address, a path or a file name. */
const LINKED_RE = new RegExp(`${WORD}(?:[-._+#@:/\\\\&=~]+${WORD})*`, "g");

/** Letters and marks written without a space between them: a URL, an address, a path, a file or an account name. */
const CHAIN_RE = new RegExp(`[${WORD_CHARS}._~:/?#@!$&'*+,;=%\\-]+`, "g");
/** A chain has to be this long before a line may break after a mark in it: `Next.js` and `example.com` never are. */
export const LINK_MIN_CHARS = 16;
/** After one of these, between two letters or figures on each side; never after the point of a number (`192.168.10.24`). */
const LINK_BREAK_RE = new RegExp(`(?<=[${WORD_CHARS}]{2})(?:[_=&?]|(?<![0-9])\\.|\\.(?![0-9]))(?=[${WORD_CHARS}]{2})`, "g");

/**
 * Where a line may break inside a long URL, address, path, file or account name, besides the places it has anyway
 * (around `/` `:` `@`): after `.` `_` `=` `&` `?`, so that no line begins with the mark (`report.／pdf`).
 *
 * @param {string} text the text of a whole run; the length that counts is that of the chain, from `https://` to its end
 * @returns {number[]} sorted code-unit offsets. The renderers leave out those inside a `nowrap` box
 */
export function findLinkBreakOffsets(text) {
  const out = [];
  for (const { 0: chain, index } of String(text || "").matchAll(CHAIN_RE)) {
    // (the full stop or the comma of the sentence is not part of it)
    if (chain.replace(/[.,:;!?']+$/, "").length < LINK_MIN_CHARS) continue;
    for (const m of chain.matchAll(LINK_BREAK_RE)) out.push(index + m.index + 1);
  }
  return out;
}

/** What a box around Japanese text may take in from Latin text: a plain word or a figure, but no address. */
const PLAIN_RE = new RegExp(`^(?:${WORD}|[0-9]+(?:[.,:/][0-9]+)*)$`);

/**
 * Which stretches of a chunk have to be held together so that the browser does not break where the engine forbids it
 * (`findNativeBreaksToSuppress`), and no more than that: a phrase with an address, a file name or a part number in it
 * is long, and a line must stay free to break at its spaces.
 *
 * - After a hyphen: the letters and figures it joins (`example-clinic` in `info@example-clinic.jp へ`).
 * - After `」` `％` `〜` …: the text on both sides, up to a space or to an address or a file name (`」から` in
 *   `「https://example.org/entry-2031.docx」から`). Nothing in between could break anyway under `keep-all`.
 *
 * @param {string} s
 * @param {number[]} native
 * @param {number[][]} keeps
 * @param {"horizontal" | "vertical"} [direction]
 * @returns {{ boxes: number[][], held: number[][] }} `[start, end)` offsets. `boxes` never cut a word of Latin letters:
 *          they go around its `.ed-latin` span. `held` ones are part of such a span (`example-hall.` in
 *          `www.example-hall.or.jp`) and go inside it, so the word stays one run for the browser to shape
 */
function findHeldRanges(s, native, keeps, direction) {
  const tokens = [];
  let at = 0;
  for (const tok of tokenizeWaoSegment(s, { direction })) {
    if (tok.type !== "text") tokens.push([at, at + tok.value.length]);
    at += tok.value.length;
  }
  const spanAround = (o) => tokens.find(([a, b]) => o > a && o < b);
  const wordEnd = (o) => o + s.slice(o).search(/\s|$/);
  const boxes = [];
  const held = [];
  const chains = Array.from(s.matchAll(HYPHENED_RE), (m) => [m.index, m.index + m[0].length]);
  const linked = Array.from(s.matchAll(LINKED_RE), (m) => [m.index, m.index + m[0].length]).filter(([a, b]) => !PLAIN_RE.test(s.slice(a, b)));
  const done = new Set();
  for (const o of native) {
    if (keeps.some(([a, b]) => o > a && o < b)) continue;
    const chain = s[o - 1] === "-" ? chains.find(([a, b]) => o > a && o < b) : null;
    if (chain) {
      if (done.has(chain)) continue;
      done.add(chain);
      let [a, b] = chain;
      const inside = tokens.find((t) => a >= t[0] && a < t[1] && o < t[1]);
      if (inside) {
        // All of it in one span. What the span leaves out (`é`) is held by the letters on both sides
        if (b > inside[1]) b = inside[1];
        if (spanAround(a) || spanAround(b)) {
          held.push([a, b]);
          continue;
        }
      } else {
        const span = spanAround(b);
        if (span) b = Math.min(span[1], wordEnd(b));
      }
      while (a > 0 && OPENING_BRACKETS.includes(s[a - 1])) a--;
      boxes.push([a, b]);
      continue;
    }
    let a = o - 1;
    while (a > 0 && !/\s/.test(s[a - 1]) && !linked.some(([, end]) => end === a)) a--;
    const from = spanAround(a);
    if (from) a = from[1] < o ? from[1] : from[0];
    // The word right after the break belongs to it, whatever it is; after that the stretch ends at the next address
    let b = o;
    const next = linked.find(([x]) => x === o);
    if (next) {
      const span = tokens.find(([x, y]) => o >= x && o < y);
      b = Math.min(next[1], span ? span[1] : next[1]);
    } else {
      while (b < s.length && !/\s/.test(s[b]) && !linked.some(([x]) => x === b)) b++;
    }
    const to = spanAround(b);
    if (to) b = to[0] > o ? to[0] : Math.min(to[1], wordEnd(b));
    boxes.push([a, b]);
  }
  for (const box of boxes) {
    for (const [a, b] of keeps) {
      if (box[0] > a && box[0] < b) box[0] = a;
      if (box[1] > a && box[1] < b) box[1] = b;
    }
  }
  boxes.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const merged = [];
  for (const box of boxes) {
    const last = merged[merged.length - 1];
    if (last && box[0] <= last[1]) last[1] = Math.max(last[1], box[1]);
    else merged.push(box);
  }
  // Each on its own: a long phrase, or several addresses in a row, is no reason to let go of the short words in it
  const kept = merged.filter(fitsBox(s));
  return { boxes: kept, held: held.filter(fitsBox(s)).filter(([a, b]) => !kept.some(([x, y]) => a >= x && b <= y)) };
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
 * - `outerGlue` wraps the whole text in `span.ed-nowrap[data-ed-glue]`, with `data-ed-split` when it holds soft
 *   folds: a fold that falls exactly where the browser would break anyway (`」／を`, `〜／18:00`) needs the box
 *   while the fold is dormant and must lose it while the fold is live (WebKit never breaks inside a nowrap box,
 *   not even at a `<wbr>`), so the stylesheet switches that box with the level.
 *
 * This is the plan of one stretch of text that is to be held as a whole. The renderers ask `planChunk`, which first
 * finds out which stretches of a chunk those are.
 *
 * @param {string} text plain text of the chunk part
 * @param {number[]} [soft] soft fold offsets inside `text`
 * @param {{ protect?: string[], keep?: boolean, inner?: number[], direction?: "horizontal" | "vertical" }} [opts]
 *        `inner`: inner fold offsets inside `text`
 * @returns {{ outerGlue: boolean, split: boolean, parts: Array<{ glue: boolean, fold: "soft" | "inner" | null, runs: Array<{ text: string, keep: boolean, cut?: object }> }> }}
 *          `cut`: the run begins or ends inside a Latin phrase (see `tokenizeWaoRun`)
 */
export function planChunkBoxes(text, soft = [], opts = {}) {
  const c = readChunk(text, soft, opts);
  return planStretch(c, 0, c.s.length, !c.tooLong);
}

/**
 * The boxes of one chunk, stretch by stretch: what has to be held (`findHeldRanges`) is planned like
 * `planChunkBoxes`, and the text between has no glue, so it breaks at its spaces.
 *
 * @param {string} text
 * @param {number[]} [soft]
 * @param {{ protect?: string[], keep?: boolean, inner?: number[], direction?: "horizontal" | "vertical" }} [opts]
 * @returns {Array<ReturnType<typeof planChunkBoxes> & { fold: "soft" | "inner" | null }>} `fold`: the one before the
 *          stretch. A run may carry `held`: ranges of its text that go in a glue box inside the `.ed-latin` span they
 *          are part of (`cutHeld`)
 */
export function planChunk(text, soft = [], opts = {}) {
  const c = readChunk(text, soft, opts);
  const { boxes, held } = !c.native.length ? { boxes: [], held: [] } : findHeldRanges(c.s, c.native, c.keeps, opts.direction);
  const out = [];
  const add = (a, b, glued) => {
    if (a >= b) return;
    const fold = a === 0 ? null : c.inner.includes(a) ? "inner" : c.folds.includes(a) ? "soft" : null;
    out.push({ fold, ...planStretch(c, a, b, glued, held) });
  };
  let at = 0;
  for (const [a, b] of boxes) {
    add(at, a, false);
    add(a, b, true);
    at = b;
  }
  add(at, c.s.length, false);
  return out;
}

/**
 * The same boxes for a lead, whose words are rendered as a list of runs (kerned characters and Latin spans).
 * @template {{ text: string, box?: boolean }} R
 * @param {R[]} runs the runs of one word in order; `box`: rendered as a span that no glue box may cut
 * @param {{ direction?: "horizontal" | "vertical" }} [opts]
 * @returns {Array<{ glue: boolean, runs: Array<R & { cut: Array<{ text: string, held: boolean }> }> }>}
 */
export function planLeadBoxes(runs, opts = {}) {
  const c = readChunk(runs.map((r) => r.text).join(""), [], { keep: false });
  const { boxes, held } = !c.native.length ? { boxes: [], held: [] } : findHeldRanges(c.s, c.native, [], opts.direction);
  const out = [];
  let at = 0;
  const add = (run, text, from, glue) => {
    if (!out.length || out[out.length - 1].glue !== glue) out.push({ glue, runs: [] });
    out[out.length - 1].runs.push({ ...run, text, cut: cutHeld(text, from, held) });
  };
  for (const run of runs) {
    const end = at + run.text.length;
    if (run.box) add(run, run.text, at, boxes.some(([a, b]) => a < end && b > at));
    else {
      let from = at;
      for (const [a, b] of [...boxes, [end, end]]) {
        const x = Math.max(from, Math.min(a, end));
        const y = Math.max(x, Math.min(b, end));
        if (x > from) add(run, c.s.slice(from, x), from, false);
        if (y > x) add(run, c.s.slice(x, y), x, true);
        from = y;
      }
    }
    at = end;
  }
  return out;
}

/** The pieces of `text` (which starts at `from`) inside and outside the ranges a run says must be held. */
export function cutHeld(text, from, held) {
  const out = [];
  let at = 0;
  for (const [x, y] of held || []) {
    const a = Math.max(at, x - from);
    const b = Math.min(text.length, y - from);
    if (a >= b) continue;
    if (a > at) out.push({ text: text.slice(at, a), held: false });
    out.push({ text: text.slice(a, b), held: true });
    at = b;
  }
  if (at < text.length) out.push({ text: text.slice(at), held: false });
  return out;
}

function readChunk(text, soft, opts) {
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
  // The Latin phrases with a space in them, as `[start, end, type]`
  let list = null;
  const phrases = () => {
    if (list) return list;
    list = [];
    let at = 0;
    for (const { type, value } of tokenizeWaoSegment(s, { direction: opts.direction })) {
      if ((type === "latin" || type === "caps") && /\S\s+\S/.test(value)) list.push([at, at + value.length, type]);
      at += value.length;
    }
    return list;
  };
  return { s, native, tooLong, keeps, folds, inner, phrases };
}

/** The plan of `[start, end)` of a chunk; `glued`: its native breaks are to be held. */
function planStretch({ s, native, keeps, folds: allFolds, inner: allInner, phrases }, start, end, glued, held = []) {
  const within = (o) => o > start && o < end;
  const folds = allFolds.filter(within);
  const inner = allInner.filter(within);
  const anyFold = folds.length + inner.length > 0;

  const cuts = [start, ...folds, ...inner, end].sort((a, b) => a - b);
  const parts = [];
  for (let p = 0; p + 1 < cuts.length; p++) {
    const a = cuts[p];
    const b = cuts[p + 1];
    const runs = [];
    const addRun = (x, y, keep) => {
      const run = { text: s.slice(x, y), keep };
      const mine = keep ? [] : held.filter(([ha, hb]) => ha >= x && hb <= y).map(([ha, hb]) => [ha - x, hb - x]);
      if (mine.length) run.held = mine;
      // A run that begins or ends at a space inside a Latin phrase: its pieces stay of one kind (`tokenizeWaoRun`)
      const phraseAt = (o) => (/\s/.test(s.slice(Math.max(0, o - 1), o + 1)) ? phrases().find(([pa, pb]) => o > pa && o < pb) : null);
      const first = phraseAt(x);
      const last = phraseAt(y);
      const cut = {};
      if (first) cut.start = { length: Math.min(first[1], y) - x, type: first[2] };
      if (last && !(first && y <= first[1])) cut.end = { length: y - Math.max(last[0], x), type: last[2] };
      if (cut.start || cut.end) run.cut = cut;
      runs.push(run);
    };
    let at = a;
    for (const [ka, kb] of keeps) {
      if (kb <= a || ka >= b) continue;
      const ks = Math.max(ka, a);
      const ke = Math.min(kb, b);
      if (ks > at) addRun(at, ks, false);
      addRun(ks, ke, true);
      at = ke;
    }
    if (at < b) addRun(at, b, false);
    const nativeInside = native.some((o) => o > a && o < b);
    parts.push({ glue: glued && anyFold && nativeInside, fold: p === 0 ? null : inner.includes(a) ? "inner" : "soft", runs });
  }
  const outerGlue = glued && (anyFold ? folds.some((o) => native.includes(o)) : native.some(within));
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
