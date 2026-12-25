/**
 * web/core/run-spacing.mjs — 約物の連続 (`.ed-pt`) and 和欧間のアキ (`.ed-as-s` / `.ed-as-e`) for every renderer.
 *
 * `formatEditorialHtml` works on HTML strings, `rehypeEditorial` on HAST and the React components on elements, but
 * the question is the same: which visible characters of one inline run get which mark? This module answers it on a
 * linear token list, so the three renderers cannot drift apart:
 *
 *   { t: "text", s, mark, atom }  visible text; `mark: false` = seen by its neighbours but never wrapped itself
 *                                 (entities, text that already carries a mark); `atom` = one character, do not split
 *   { t: "wbr" }                  a break opportunity
 *   { t: "open", k, nowrap } / { t: "close" }   an inline box; `k` is "latin" (`.ed-latin`, `.ed-caps` …), "skip" or
 *                                 "other"; `nowrap`: the engine's own box that holds its text on one line
 *
 * `markInlineTree` walks a HAST / React tree through a small adapter, cuts it into runs at blocks, skipped elements
 * and code exactly where `formatEditorialHtml` cuts them, and writes the marks back.
 */
import { findAdjacentPunctuationPairs } from "./kinsoku.mjs";
import { findLinkBreakOffsets } from "./break-levels.mjs";

/** Inline phrasing elements a run flows through. */
export const INLINE_PHRASING_TAGS = new Set([
  "mark", "strong", "b", "em", "i", "u", "s", "del", "ins", "a", "span",
  "small", "sub", "sup", "abbr", "cite", "dfn", "q", "time", "data", "bdi", "bdo", "ruby",
]);

/** Blocks whose first character starts a line at the block edge (`trim-start`). */
export const BLOCK_START_TAGS = new Set([
  "p", "li", "dd", "dt", "td", "th", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "div", "figcaption",
]);

/** No link folds in a heading, which is set by eye, nor in what stands for keys and output (`<code>` is left out whole). */
export const NO_LINK_TAG_RE = /^(?:h[1-6]|kbd|samp)$/;

/** The class attribute of a Wao box exactly as the engine writes it (nothing added by the author). */
const ENGINE_WAO_CLASS_RE = /^(?:ed-latin(?: ed-vnum)?|ed-caps|ed-caps-phrase|ed-tcy)(?: ed-as-[se])*$/;
const SKIP_CLASS_RE =
  /(?:^|\s)(?:nowrap|ed-nowrap|not-prose|prop-badge|ed-optical|ed-latin|ed-caps|ed-caps-phrase|ed-caps-optical|ed-tcy)(?=\s|$)/;

/**
 * How the walk treats a `<span>`-like box from its class string and its `data-ed-*` markers:
 * `"latin"` / `"skip"` / `"other"` for the engine's own boxes, `"marked"` for a mark set by an earlier pass,
 * `"break"` for an author's box the engine must not touch, `null` when it is an ordinary element.
 */
export function classifyEngineBox(cls, { glue = false, marked = false } = {}) {
  if (marked) return "marked";
  if (glue) return "other";
  if (ENGINE_WAO_CLASS_RE.test(cls)) return cls.startsWith("ed-tcy") ? "skip" : "latin";
  return SKIP_CLASS_RE.test(cls) ? "break" : null;
}

const CJK_LETTER_RE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆]$/u;
const ALNUM_RE = /^[A-Za-z0-9]$/;

function addWrap(wraps, at, wrap) {
  if (!wraps.has(at)) wraps.set(at, []);
  wraps.get(at).push(wrap);
}

/**
 * Punctuation-spacing fallback (約物の連続). Each punctuation mark that JLREQ sets half-width next to another one is
 * wrapped in `<span class="ed-pt" data-ed-pt>`. The stylesheet turns on the font's `halt` / `vhal` feature for it only
 * where `text-spacing-trim` is unsupported (Safari, Firefox), so Chromium keeps its native trim.
 */
function planPunctTrims(tokens, atBlockStart, wraps) {
  const chars = [];
  const where = [];
  const wbrBefore = [];
  let sawWbr = false;
  tokens.forEach((tok, p) => {
    if (tok.t === "wbr") sawWbr = true;
    if (tok.t !== "text") return;
    let off = 0;
    for (const ch of tok.atom ? [tok.s] : tok.s) {
      if (ch !== "\u2060") {
        chars.push(ch);
        where.push(tok.mark === false ? null : { p, off });
        wbrBefore.push(sawWbr);
        sawWbr = false;
      }
      off += ch.length;
    }
  });
  for (const pair of findAdjacentPunctuationPairs(chars, { atBlockStart })) {
    const w = where[pair.trim];
    if (!w) continue;
    // A `<wbr>` between the two marks stops Chromium's native `text-spacing-trim` too (measured: the pair keeps a
    // full em), so such a pair is set half-width in every browser (`.ed-pt-w`), not only as a fallback.
    const acrossWbr = pair.first >= 0 && wbrBefore[pair.second];
    addWrap(wraps, w.p, { off: w.off, len: chars[pair.trim].length, cls: acrossWbr ? "ed-pt ed-pt-w" : "ed-pt", mark: "pt" });
  }
}

/**
 * 和欧間のアキ (JLREQ §3.2.2; CSS `text-autospace`) set by the engine itself. Browsers that implement
 * `text-autospace` drop it at every `<wbr>` (measured in Chromium 158 and WebKit 2.52) and WebKit also at inline
 * element boundaries — exactly where the engine places its break opportunities next to Latin words and figures.
 * So the engine marks each side that touches kana or kanji, and the stylesheet sets an explicit 1/8 em there and
 * turns the browser's own autospace off for those paragraphs:
 * - Latin runs (`.ed-latin`, `.ed-caps`) get `ed-as-s` / `ed-as-e`; bare letters and figures get `<span class="ed-num">`.
 * - Where a `<wbr>` sits on the start side, the space goes after the preceding kana/kanji instead (`ed-as-e` on it),
 *   so a line that breaks there starts flush and the space hangs at the end of the line above.
 * Horizontal text only (vertical runs carry their own cushion).
 */
function planAutospace(tokens, wraps, boxes) {
  const chars = []; // visible chars in order
  const loc = []; // for each char: { p, off } when it sits in bare text, else null
  const wbrBefore = [];
  const spans = []; // Latin boxes: { p, start, end }
  const stack = [];
  let sawWbr = false;
  tokens.forEach((tok, p) => {
    if (tok.t === "wbr") {
      sawWbr = true;
    } else if (tok.t === "open") {
      if (tok.k === "latin") {
        // Only the innermost Latin box carries the space, so nested boxes never add it twice.
        for (const x of stack) if (x.span) x.span.outer = true;
        const span = { p, start: chars.length, end: -1, outer: false };
        spans.push(span);
        stack.push({ k: "latin", span });
      } else stack.push({ k: tok.k });
    } else if (tok.t === "close") {
      const top = stack.pop();
      if (top && top.span) top.span.end = chars.length - 1;
    } else if (tok.t === "text") {
      const plain = tok.mark !== false && !stack.some((x) => x.k === "latin" || x.k === "skip");
      let off = 0;
      for (const ch of tok.atom ? [tok.s] : tok.s) {
        chars.push(ch);
        loc.push(plain ? { p, off } : null);
        wbrBefore.push(sawWbr);
        sawWbr = false;
        off += ch.length;
      }
    }
  });
  const isCjk = (i) => i >= 0 && i < chars.length && CJK_LETTER_RE.test(chars[i]);
  // Space on the start side of chars[i]: on the token itself, or after the kana/kanji before it across a <wbr>.
  const startSide = (i, tokenCls) => {
    if (!isCjk(i - 1)) return;
    if (!wbrBefore[i]) {
      tokenCls.push("ed-as-s");
    } else if (loc[i - 1]) {
      addWrap(wraps, loc[i - 1].p, { off: loc[i - 1].off, len: chars[i - 1].length, cls: "ed-as-e", mark: "as" });
    }
  };
  // 1. Latin boxes
  for (const sp of spans) {
    if (sp.outer || sp.end < sp.start) continue;
    const cls = [];
    startSide(sp.start, cls);
    if (isCjk(sp.end + 1)) cls.push("ed-as-e");
    if (cls.length) boxes.set(sp.p, cls);
  }
  // 2. Bare letters and figures (`12,800`, `A`) in plain text
  for (let i = 0; i < chars.length; i++) {
    if (!loc[i] || !ALNUM_RE.test(chars[i])) continue;
    let e = i;
    while (
      e + 1 < chars.length &&
      loc[e + 1] &&
      loc[e + 1].p === loc[i].p &&
      (ALNUM_RE.test(chars[e + 1]) || (/[.,:]/.test(chars[e + 1]) && /[0-9]/.test(chars[e]) && /[0-9]/.test(chars[e + 2] || "")))
    ) e++;
    const cls = [];
    startSide(i, cls);
    if (isCjk(e + 1)) cls.push("ed-as-e");
    if (cls.length) addWrap(wraps, loc[i].p, { off: loc[i].off, len: loc[e].off + 1 - loc[i].off, cls: `ed-num ${cls.join(" ")}`, mark: "as" });
    i = e;
  }
}

/**
 * The link folds of a run (`findLinkBreakOffsets`), so a URL is read as one piece however many boxes and tags it is cut
 * into. A fold stands right after its mark, behind the boxes and tags that end there; never inside a `nowrap` box.
 */
function planLinkBreaks(tokens) {
  let text = "";
  const at = []; // for each code unit: the token it is in and its offset there
  const held = []; // for each token: is it (or, for a `close`, what follows it) inside a `nowrap` box?
  const wbrBefore = [];
  let sawWbr = false;
  const stack = [];
  tokens.forEach((tok, p) => {
    if (tok.t === "wbr") sawWbr = true;
    else if (tok.t === "open") stack.push(Boolean(tok.nowrap));
    else if (tok.t === "close") stack.pop();
    else if (tok.t === "text") {
      for (let off = 0; off < tok.s.length; off++) {
        at.push({ p, off });
        wbrBefore.push(sawWbr);
        sawWbr = false;
      }
      text += tok.s;
    }
    held.push(stack.includes(true));
  });
  const breaks = new Map();
  for (const o of findLinkBreakOffsets(text)) {
    if (wbrBefore[o]) continue;
    let { p, off } = at[o - 1];
    off++;
    if (off === tokens[p].s.length) for (let q = p + 1; tokens[q] && (tokens[q].t === "close" || tokens[q].s === ""); q++) if (tokens[q].t === "close") p = q;
    if (held[p]) continue;
    if (!breaks.has(p)) breaks.set(p, []);
    breaks.get(p).push(off);
  }
  return breaks;
}

/**
 * All marks of one run. `wraps`: text-token index → spans to wrap (`{ off, len, cls, mark }`, ascending, never
 * overlapping: one kind wraps punctuation, the other letters and figures). `boxes`: open-token index → classes to add.
 * `breaks`: where link folds go, text-token index → offsets, or close-token index → right after that box.
 */
export function planRunSpacing(tokens, { atBlockStart = false, punctTrim = true, autospace = true, linkBreaks = false } = {}) {
  const wraps = new Map();
  const boxes = new Map();
  if (punctTrim) planPunctTrims(tokens, atBlockStart, wraps);
  if (autospace) planAutospace(tokens, wraps, boxes);
  for (const list of wraps.values()) list.sort((a, b) => a.off - b.off);
  return { wraps, boxes, breaks: linkBreaks ? planLinkBreaks(tokens) : new Map() };
}

/** Cut `s` at the wraps and link folds of one text token: `[ "は", { s: "12", cls, mark }, "円" ]`, `[ "report.", { fold: true }, "pdf" ]`. */
export function cutWraps(s, wraps, breaks = []) {
  const out = [];
  let at = 0;
  const cuts = [...wraps.map((w) => ({ ...w, end: w.off + w.len })), ...breaks.map((off) => ({ off, end: off, fold: true }))];
  for (const c of cuts.sort((a, b) => a.off - b.off || a.end - b.end)) {
    if (c.off > at) out.push(s.slice(at, c.off));
    out.push(c.fold ? { fold: true } : { s: s.slice(c.off, c.end), cls: c.cls, mark: c.mark });
    at = c.end;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}

/**
 * Mark a tree of inline content (HAST or React). The adapter describes one node at a time and rebuilds it:
 *
 * - `view(node)` → `{ t: "text", s }`, `{ t: "wbr" }`, `{ t: "group", children }` (array, fragment),
 *   `{ t: "inline", k, nowrap, children }` (`k`: latin / skip / other / marked), `{ t: "block", children, start, noLinks }`,
 *   `{ t: "break" }` (left untouched, ends the run) or `null` (renders nothing)
 * - `text(node, pieces)` → the node that replaces a text node (`pieces` from `cutWraps`)
 * - `after(node)` → `node` with a link fold behind it
 * - `box(node, children, classes)` → the same element with new children and/or added classes
 *
 * Untouched nodes keep their identity.
 */
export function markInlineTree(nodes, adapter, options = {}) {
  let run = [];
  let atStart = Boolean(options.atBlockStart);
  let runAtStart = false;
  let linksOff = false;
  const flush = () => {
    if (run.length) {
      const { wraps, boxes, breaks } = planRunSpacing(run, { ...options, linkBreaks: options.linkBreaks && !linksOff, atBlockStart: runAtStart });
      for (const [i, offs] of breaks) {
        if (run[i].t === "close") run[i].ref.after = true;
        else run[i].ref.breaks = offs;
      }
      for (const [i, w] of wraps) run[i].ref.wraps = w;
      for (const [i, cls] of boxes) run[i].ref.cls = cls;
    }
    run = [];
    atStart = false;
  };
  const push = (tok) => {
    if (!run.length) runAtStart = atStart;
    run.push(tok);
  };
  const read = (node, marked) => {
    const v = adapter.view(node);
    const ref = { node, view: v, kids: null, wraps: null, breaks: null, cls: null, after: false };
    if (!v) return ref;
    if (v.t === "text") push({ t: "text", s: v.s, mark: !marked, ref });
    else if (v.t === "wbr") push({ t: "wbr" });
    else if (v.t === "group") ref.kids = v.children.map((c) => read(c, marked));
    else if (v.t === "inline") {
      push({ t: "open", k: v.k === "marked" ? "other" : v.k, nowrap: v.nowrap, ref });
      ref.kids = v.children.map((c) => read(c, marked || v.k === "marked"));
      push({ t: "close", ref });
    } else {
      flush();
      if (v.t === "block") {
        atStart = Boolean(v.start);
        const outer = linksOff;
        linksOff = outer || Boolean(v.noLinks);
        ref.kids = v.children.map((c) => read(c, false));
        flush();
        linksOff = outer;
      }
    }
    return ref;
  };
  const refs = nodes.map((n) => read(n, false));
  flush();
  const write = (ref) => (ref.after ? adapter.after(rebuild(ref)) : rebuild(ref));
  const rebuild = (ref) => {
    if (ref.wraps || ref.breaks) return adapter.text(ref.node, cutWraps(ref.view.s, ref.wraps || [], ref.breaks || []));
    if (!ref.kids) return ref.node;
    const kids = ref.kids.map(write);
    const changed = kids.some((k, i) => k !== ref.kids[i].node);
    return changed || ref.cls ? adapter.box(ref.node, kids, ref.cls || []) : ref.node;
  };
  return refs.map(write);
}
