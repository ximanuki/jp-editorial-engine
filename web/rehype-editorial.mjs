/**
 * rehype-editorial.mjs — Universal Rehype Plugin for Astro, Next.js (@next/mdx), Fumadocs & Unified (v3.0)
 *
 * Automatically transforms Japanese & Wao-konshoku HTML AST:
 *   1. Display Headings (`h1`–`h3` when `opticalHeadings: true`): 2D pairwise optical contour kerning
 *      with WAI-ARIA 1.2 `.ed-sr-only` + `aria-hidden="true"` protection (supporting inline `<code>`, `<strong>`,
 *      `<em>`, `<a>` inside headings!), `.ed-latin` / `.ed-caps-optical` preservation, and `<wbr>`.
 *   2. Prose & Containers (`p`, `li`, `td`, `blockquote`, `h4`–`h6`): Minimal indivisible Japanese word units
 *      with `<wbr>`, UAX #14 `\u2060` Word Joiners, responsive sentence-tail anti-widow lock (`minTailChars`),
 *      and Ch 4 & Ch 6 `.ed-latin` / `.ed-caps` / `.ed-tcy` Wao-konshoku isolation.
 *   3. Skips `<pre>`, `<code>`, `<svg>`, `<script>`, `<style>`, and `.nowrap` / `.ed-nowrap` / `.not-prose`.
 */
import { WORD_JOINER, protectInternalBreaks, segmentJapaneseWords, segmentJapaneseBreaks } from "./editorial.mjs";
import { findNativeBreaksToSuppress } from "./core/kinsoku.mjs";
import { planChunk, cutHeld, BREAK_LEVELS, HANGING_MARK_END_RE } from "./core/break-levels.mjs";
import { INLINE_PHRASING_TAGS as RUN_TAGS, BLOCK_START_TAGS, classifyEngineBox, markInlineTree } from "./core/run-spacing.mjs";

function softWbrHast() {
  return { type: "element", tagName: "wbr", properties: { dataEdSoft: "" }, children: [] };
}

function linkWbrHast() {
  return { type: "element", tagName: "wbr", properties: { dataEdLink: "" }, children: [] };
}

/**
 * Same boxes as `formatEditorialHtml` (`renderChunkBoxes`): inseparable groups (`data-ed-keep`), the glue that
 * keeps a token whole instead of a U+2060 joiner (`data-ed-glue`, `data-ed-split`) and the soft folds of the 語
 * level (`<wbr data-ed-soft>`) between the parts of a chunk.
 */
function chunkToHastNodes(plainPiece, soft, renderText, { protect, direction } = {}, innerFolds = []) {
  const foldHast = (fold) => (fold === "inner" ? { type: "element", tagName: "wbr", properties: { dataEdInner: "" }, children: [] } : softWbrHast());
  const out = [];
  for (const plan of planChunk(plainPiece, soft, { protect, inner: innerFolds, direction })) {
    const nodes = [];
    for (const part of plan.parts) {
      if (part.fold) nodes.push(foldHast(part.fold));
      const inner = [];
      for (const run of part.runs) {
        if (run.keep) {
          inner.push({ type: "element", tagName: "span", properties: { className: ["ed-nowrap"], dataEdKeep: "" }, children: renderText(run.text, null, run.cut) });
        } else {
          inner.push(...renderText(run.text, run.held, run.cut));
        }
      }
      if (part.glue) nodes.push(glueHast(inner));
      else nodes.push(...inner);
    }
    if (plan.fold) out.push(foldHast(plan.fold));
    if (!plan.outerGlue) {
      out.push(...nodes);
      continue;
    }
    const box = glueHast(nodes);
    if (plan.split) box.properties.dataEdSplit = "";
    out.push(box);
  }
  return out;
}

function glueHast(children) {
  return { type: "element", tagName: "span", properties: { className: ["ed-nowrap"], dataEdGlue: "" }, children };
}

const classListOf = (node) => [].concat(node.properties?.className ?? node.properties?.class ?? []).join(" ").split(/\s+/);

function lastTextOf(node) {
  if (!node) return "";
  if (node.type === "text") return node.value || "";
  const list = node.children || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const s = lastTextOf(list[i]);
    if (s) return s;
  }
  return "";
}

/** The empty box a hanging `、` `。` needs between the `<wbr>` and a `nowrap` box (`HANGING_MARK_END_RE`). */
function addHangGaps(list) {
  const out = [];
  list.forEach((node, i) => {
    const wbr = list[i - 1];
    const plainWbr = wbr?.tagName === "wbr" && !Object.keys(wbr.properties || {}).length;
    const inLatin = node.tagName === "span" && /^ed-(?:latin|caps)/.test(classListOf(node)[0]) && node.children?.[0]?.tagName === "span";
    if (plainWbr && node.tagName === "span" && classListOf(inLatin ? node.children[0] : node).some((c) => c === "ed-nowrap" || c === "nowrap") && HANGING_MARK_END_RE.test(lastTextOf(list[i - 2]))) {
      out.push({ type: "element", tagName: "span", properties: { dataEdGap: "" }, children: [] });
    }
    out.push(node);
  });
  return out;
}

/** A joiner across a tag boundary is only needed where the browser would break (after `」`, `％`, `〜` …). */
function needsCrossTagJoiner(prevText, nextText, joinerMode) {
  if (joinerMode === "wj") return true;
  if (typeof prevText !== "string") return false;
  const prevChars = Array.from(prevText.replace(/\u2060/g, ""));
  const nextChars = Array.from(String(nextText || ""));
  if (!prevChars.length || !nextChars.length) return false;
  return findNativeBreaksToSuppress(prevChars[prevChars.length - 1] + nextChars[0]).length > 0;
}
import {
  solveOpticalKerning,
  groupOpticalRuns,
  normalizeJapaneseKana,
  splitGraphemes,
  tokenizeOpticalUnits,
} from "./optical-kerning.mjs";
import {
  tokenizeWaoSegment,
  tokenizeWaoRun,
  waoTokenClass,
  computeOpticalWbrIndices,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
} from "./core/wao-tokens.mjs";
import { getMediumPreset } from "./core/presets.mjs";

function appendInlineStyle(node, decl) {
  node.properties = node.properties || {};
  const cur = typeof node.properties.style === "string" ? node.properties.style.trim() : "";
  if (!cur) {
    node.properties.style = decl;
  } else {
    node.properties.style = cur.endsWith(";") ? `${cur} ${decl}` : `${cur}; ${decl}`;
  }
}

const SKIP_TAGS = new Set(["pre", "code", "svg", "script", "style", "textarea", "kbd", "samp", "math", "rt", "rp"]);
const INLINE_PHRASING_TAGS = new Set([
  "mark", "strong", "b", "em", "i", "u", "s", "del", "ins", "a", "span",
  "small", "sub", "sup", "abbr", "cite", "dfn", "q", "time", "data", "bdi", "bdo",
]);
const TARGET_CONTAINERS = new Set(["p", "li", "td", "th", "blockquote", "dd", "dt", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6"]);
const OPTICAL_HEADING_SIZES = { h1: 36, h2: 28, h3: 22 };

function hasSkipClass(node) {
  const cls = node?.properties?.className;
  if (!cls) return false;
  const list = Array.isArray(cls) ? cls : String(cls).split(/\s+/);
  return list.some(
    (c) =>
      c === "nowrap" ||
      c === "ed-nowrap" ||
      c === "not-prose" ||
      c === "ed-optical" ||
      c === "ed-latin" ||
      c === "ed-caps" ||
      c === "ed-caps-phrase" ||
      c === "ed-caps-optical" ||
      c === "ed-tcy"
  );
}

function normalizeForFlatSegment(text) {
  return normalizeJapaneseKana(text).replace(
    /\b([A-Za-z][A-Za-z0-9.+#\-_]*)\s+(\d+(?:\.\d+)*)(?![0-9])/g,
    "$1\u00a0$2"
  );
}

function isPureInlinePhrasingNode(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "text") return true;
  if (node.type !== "element") return false;
  const tag = String(node.tagName || "").toLowerCase();
  if (tag === "wbr") return true;
  if (!INLINE_PHRASING_TAGS.has(tag) || hasSkipClass(node)) return false;
  return (node.children || []).every(isPureInlinePhrasingNode);
}

function collectRunTextEntries(nodes, acc) {
  for (const ch of nodes) {
    if (ch.type === "text" && ch.value) {
      const norm = normalizeForFlatSegment(ch.value);
      const start = acc.flat.length;
      acc.flat += norm;
      acc.map.set(ch, { norm, start, end: acc.flat.length });
    } else if (ch.type === "element" && String(ch.tagName || "").toLowerCase() !== "wbr") {
      collectRunTextEntries(ch.children || [], acc);
    }
  }
}

function getEdgeTextMeta(node, map, edge) {
  if (!node) return null;
  if (node.type === "text") return map.get(node) || null;
  if (node.type === "element" && Array.isArray(node.children)) {
    const kids = node.children;
    if (edge === "first") {
      for (let i = 0; i < kids.length; i++) {
        const m = getEdgeTextMeta(kids[i], map, "first");
        if (m) return m;
      }
    } else {
      for (let i = kids.length - 1; i >= 0; i--) {
        const m = getEdgeTextMeta(kids[i], map, "last");
        if (m) return m;
      }
    }
  }
  return null;
}

function transformPhrasingRunHast(runNodes, { protect, minTailChars, direction, waoIsolate, tcy, precededByElement, joiner, softBreaks: softOpt, innerBreaks: innerOpt }) {
  const joinerMode = joiner === "wj" ? "wj" : "span";
  const useSoft = softOpt !== false && joinerMode !== "wj";
  const acc = { flat: "", map: new WeakMap() };
  collectRunTextEntries(runNodes, acc);
  const flat = acc.flat;
  const needsTransform =
    flat &&
    (/[\u3040-\u30ff\u4e00-\u9fff]/.test(flat) ||
      (waoIsolate && (/[A-Za-z]/.test(flat) || (direction === "vertical" && /[0-9%％!?！？]/.test(flat)))));
  if (!needsTransform) return runNodes;

  const leadWsMatch = flat.match(/^(\s*)/);
  const trailWsMatch = flat.match(/(\s*)$/);
  const leadLen = leadWsMatch ? leadWsMatch[1].length : 0;
  const trailLen = trailWsMatch ? trailWsMatch[1].length : 0;
  const trimBody = flat.slice(leadLen, flat.length - trailLen);
  const hasJp = /[\u3040-\u30ff\u4e00-\u9fff]/.test(trimBody);
  const chunks = trimBody
    ? hasJp
      ? segmentJapaneseBreaks(trimBody, { protect, minTailChars, direction })
      : [{ text: trimBody, soft: [], inner: [] }]
    : [];
  const segs = chunks.map((c) => c.text);

  const validBreaks = new Set();
  const softBreaks = new Set();
  const innerBreaks = new Set();
  let off = leadLen;
  for (let s = 0; s < segs.length; s++) {
    if (useSoft) for (const o of chunks[s].soft) softBreaks.add(off + o);
    if (useSoft && innerOpt !== false) for (const o of chunks[s].inner) innerBreaks.add(off + o);
    off += segs[s].length;
    if (s + 1 < segs.length && !/^\s+$/.test(segs[s]) && !/^\s+$/.test(segs[s + 1])) {
      validBreaks.add(off);
    }
  }

  let emittedFirstText = false;
  let prevEdgeMeta = null;
  let lastBoundaryHandledOffset = -1;

  const renderTextNode = (textNode, prependJoiner) => {
    const meta = acc.map.get(textNode);
    if (!meta) return [textNode];
    const { norm, start } = meta;
    const pieces = [];
    let sliceStart = 0;
    for (let i = 1; i < norm.length; i++) {
      if (validBreaks.has(start + i)) {
        pieces.push(norm.slice(sliceStart, i));
        sliceStart = i;
      }
    }
    pieces.push(norm.slice(sliceStart));

    const out = [];
    let pieceStart = start;
    for (let pIdx = 0; pIdx < pieces.length; pIdx++) {
      const piece = pieces[pIdx];
      if (!piece) continue;
      const pieceOffset = pieceStart;
      pieceStart += piece.length;
      const lead = pIdx === 0 && prependJoiner ? WORD_JOINER : "";
      if (/^\s+$/.test(piece)) {
        out.push({ type: "text", value: lead + piece });
      } else {
        if (out.length > 0 && !(out[out.length - 1].type === "text" && /^\s+$/.test(out[out.length - 1].value))) {
          out.push({ type: "element", tagName: "wbr", properties: {}, children: [] });
        }
        if (joinerMode === "wj") {
          const prot = hasJp ? protectInternalBreaks(lead + piece) : lead + piece;
          out.push(...segmentToHastNodes(prot, { direction, waoIsolate, tcy }));
        } else if (!hasJp) {
          out.push(...segmentToHastNodes(lead + piece, { direction, waoIsolate, tcy }));
        } else {
          if (lead) out.push({ type: "text", value: lead });
          const soft = [];
          const innerFolds = [];
          for (let k = 1; k < piece.length; k++) {
            if (softBreaks.has(pieceOffset + k)) soft.push(k);
            else if (innerBreaks.has(pieceOffset + k)) innerFolds.push(k);
          }
          const renderText = (t, held, cut) => segmentToHastNodes(t, { direction, waoIsolate, tcy, held, cut });
          out.push(...chunkToHastNodes(piece, soft, renderText, { protect, direction }, innerFolds));
        }
      }
    }
    return out;
  };

  const rewriteList = (list) => {
    const out = [];
    for (let idx = 0; idx < list.length; idx++) {
      const ch = list[idx];
      if (ch.type === "element" && String(ch.tagName || "").toLowerCase() === "wbr") {
        continue;
      }
      const firstMeta = getEdgeTextMeta(ch, acc.map, "first");
      const lastMeta = getEdgeTextMeta(ch, acc.map, "last");
      let prependJoiner = false;

      if (firstMeta) {
        if (
          !emittedFirstText &&
          precededByElement &&
          ch.type === "text" &&
          /^[はがをにでとのへやも]/.test(firstMeta.norm) &&
          needsCrossTagJoiner(precededByElement, firstMeta.norm, joinerMode)
        ) {
          prependJoiner = true;
        }
        if (prevEdgeMeta && firstMeta.start !== lastBoundaryHandledOffset) {
          const boundaryOffset = firstMeta.start;
          const prevEndsWs = /\s$/.test(prevEdgeMeta.norm);
          const curStartsWs = /^\s/.test(firstMeta.norm);
          if (!prevEndsWs && !curStartsWs) {
            if (validBreaks.has(boundaryOffset)) {
              out.push({ type: "element", tagName: "wbr", properties: {}, children: [] });
              lastBoundaryHandledOffset = boundaryOffset;
            } else {
              // A soft fold on a tag boundary sits between the two inline boxes, like a `<wbr>`.
              if (softBreaks.has(boundaryOffset)) out.push(softWbrHast());
              if (
                ch.type === "text" &&
                /^[はがをにでとのへやも、。）」』】]/.test(firstMeta.norm) &&
                needsCrossTagJoiner(prevEdgeMeta.norm, firstMeta.norm, joinerMode)
              ) {
                prependJoiner = true;
              }
              if (prependJoiner || softBreaks.has(boundaryOffset)) lastBoundaryHandledOffset = boundaryOffset;
            }
          }
        }
        if (ch.type === "text") emittedFirstText = true;
      }

      if (ch.type === "text") {
        out.push(...renderTextNode(ch, prependJoiner));
      } else if (ch.type === "element") {
        out.push({ ...ch, children: rewriteList(ch.children || []) });
      } else {
        out.push(ch);
      }

      if (lastMeta) {
        prevEdgeMeta = lastMeta;
      }
    }
    return addHangGaps(out);
  };

  return rewriteList(runNodes);
}

function hasProp(node, camel, dashed) {
  const props = node.properties || {};
  return props[camel] !== undefined || props[dashed] !== undefined;
}

/** HAST side of `markInlineTree` (`core/run-spacing.mjs`): the same runs `formatEditorialHtml` sees in HTML. */
const HAST_SPACING_ADAPTER = {
  view(node) {
    if (Array.isArray(node)) return { t: "group", children: node };
    if (node.type === "text") return { t: "text", s: node.value || "" };
    if (node.type !== "element") return { t: "break" };
    const tag = String(node.tagName || "").toLowerCase();
    if (tag === "wbr") return { t: "wbr" };
    if (SKIP_TAGS.has(tag)) return { t: "break" };
    const cls = node.properties?.className;
    const glue = hasProp(node, "dataEdGlue", "data-ed-glue") || hasProp(node, "dataEdKeep", "data-ed-keep");
    const box = classifyEngineBox(Array.isArray(cls) ? cls.join(" ") : String(cls || ""), {
      glue,
      marked: hasProp(node, "dataEdPt", "data-ed-pt") || hasProp(node, "dataEdAs", "data-ed-as"),
    });
    // Blocks inside a target are targets themselves and were marked on their own.
    if (box === "break" || (!box && !RUN_TAGS.has(tag))) return { t: "break" };
    return { t: "inline", k: box || "other", nowrap: glue, children: node.children || [] };
  },
  text(node, pieces) {
    return pieces.map((x) =>
      typeof x === "string"
        ? { type: "text", value: x }
        : x.fold
        ? linkWbrHast()
        : {
            type: "element",
            tagName: "span",
            properties: { className: x.cls.split(" "), [x.mark === "pt" ? "dataEdPt" : "dataEdAs"]: "" },
            children: [{ type: "text", value: x.s }],
          }
    );
  },
  after(node) {
    return [node, linkWbrHast()];
  },
  box(node, children, classes) {
    if (Array.isArray(node)) return children.flat();
    const out = { ...node, children: children.flat() };
    if (classes.length) {
      const cls = node.properties.className;
      out.properties = { ...node.properties, className: [...new Set([...(Array.isArray(cls) ? cls : String(cls).split(/\s+/)), ...classes])] };
    }
    return out;
  },
};

function addClass(node, clsName) {
  node.properties = node.properties || {};
  const existing = node.properties.className;
  const list = Array.isArray(existing)
    ? existing
    : existing
    ? String(existing).split(/\s+/).filter(Boolean)
    : [];
  if (!list.includes(clsName)) {
    list.push(clsName);
  }
  node.properties.className = list;
}

function extractHastPlainText(node) {
  if (!node) return "";
  if (node.type === "text") return node.value || "";
  if (node.type === "element") {
    const tag = String(node.tagName || "").toLowerCase();
    if (tag === "svg" || tag === "script" || tag === "style" || tag === "rt" || tag === "rp") return "";
    if (tag === "br") return " ";
    return (node.children || []).map(extractHastPlainText).join("");
  }
  return "";
}

function segmentToHastNodes(seg, { direction = "horizontal", waoIsolate = true, tcy = true, held = null, cut = null } = {}) {
  // `held` ranges (`planChunk`) go in a glue box inside the span they are part of
  const inside = (text, from) =>
    (held ? cutHeld(text, from, held) : [{ text, held: false }]).map((x) => (x.held ? glueHast([{ type: "text", value: x.text }]) : { type: "text", value: x.text }));
  if (!waoIsolate) return inside(seg, 0);
  const tokens = tokenizeWaoRun(seg, { direction, tcy }, cut);
  if (!held && tokens.length === 1 && tokens[0].type === "text") return [{ type: "text", value: seg }];
  let at = 0;
  return tokens.flatMap((tok) => {
    const children = inside(tok.value, at);
    at += tok.value.length;
    const cls = waoTokenClass(tok);
    return cls ? { type: "element", tagName: "span", properties: { className: cls.split(" ") }, children } : children;
  });
}

function buildOpticalFragmentHast(rawText, tag, options) {
  const text = normalizeJapaneseKana(rawText);
  if (!text) return [];
  const {
    direction = "horizontal",
    darkMode = false,
    tone = "neutral",
    protect = [],
    minTailChars = 5,
    tcy = true,
    strength,
    kerningMap,
  } = options;
  const fontSizePx = OPTICAL_HEADING_SIZES[tag] || 28;
  const wordSegs = segmentJapaneseWords(text, { protect, minTailChars, direction });
  const kerned = solveOpticalKerning(text, {
    direction,
    fontSizePx,
    fontWeight: 600,
    darkMode,
    tone,
    strength,
    tcy,
  });
  const preSolved = kerningMap && Array.isArray(kerningMap[text]) && kerningMap[text].length === kerned.length
    ? kerningMap[text]
    : null;
  if (preSolved) {
    for (let i = 0; i < kerned.length; i++) {
      const v = Number(preSolved[i]) || 0;
      kerned[i] = { ...kerned[i], trackingEm: Math.abs(v) >= 0.004 ? Number(v.toFixed(4)) : 0, measured: true };
    }
  }

  const wbrIndices = computeOpticalWbrIndices(wordSegs, kerned, splitGraphemes);

  const runs = groupOpticalRuns(kerned, wbrIndices, { direction, tcy });
  return runs.map((r) => {
    if (r.type === "wbr") {
      return { type: "element", tagName: "wbr", properties: {}, children: [] };
    }
    if (r.type === "tcy") {
      const props = { className: ["ed-tcy"], "data-ed-u": "" };
      if (r.trackingEm) props.style = `--ed-wao-right:${r.trackingEm}em`;
      return { type: "element", tagName: "span", properties: props, children: [{ type: "text", value: r.text }] };
    }
    if (r.type === "latin") {
      const cls = r.pureLatin ? ["ed-latin", "ed-latin-pure"] : r.figure === "long" ? ["ed-latin", "ed-vnum"] : ["ed-latin"];
      const props = { className: cls, "data-ed-u": "" };
      if (r.trackingEm) props.style = `--ed-wao-right:${r.trackingEm}em`;
      return { type: "element", tagName: "span", properties: props, children: [{ type: "text", value: r.text }] };
    }
    if (r.type === "caps_phrase") {
      const props = { className: ["ed-caps-phrase"], "data-ed-u": "" };
      if (r.trackingEm) props.style = `--ed-wao-right:${r.trackingEm}em`;
      return { type: "element", tagName: "span", properties: props, children: [{ type: "text", value: r.text }] };
    }
    if (r.type === "caps") {
      const propsOpt = { className: ["ed-caps-optical"], "data-ed-u": "" };
      if (r.trackingEm) propsOpt.style = `--ed-wao-right:${r.trackingEm}em`;
      if (r.fallbackCaps) {
        return {
          type: "element",
          tagName: "span",
          properties: propsOpt,
          children: r.fallbackCaps.map((c) =>
            c.trackingEm !== 0
              ? {
                  type: "element",
                  tagName: "span",
                  properties: { style: `letter-spacing:${c.trackingEm}em` },
                  children: [{ type: "text", value: c.char }],
                }
              : { type: "text", value: c.char }
          ),
        };
      }
      const propsCaps = { className: ["ed-caps"], "data-ed-u": "" };
      if (r.trackingEm) propsCaps.style = `--ed-wao-right:${r.trackingEm}em`;
      return { type: "element", tagName: "span", properties: propsCaps, children: [{ type: "text", value: r.text }] };
    }
    return r.trackingEm !== 0
      ? {
          type: "element",
          tagName: "span",
          properties: { "data-ed-u": "", style: `letter-spacing:${r.trackingEm}em` },
          children: [{ type: "text", value: r.char }],
        }
      : {
          type: "element",
          tagName: "span",
          properties: { "data-ed-u": "" },
          children: [{ type: "text", value: r.char }],
        };
  });
}

function transformOpticalHeadingChildren(children, tag, opts) {
  const out = [];
  for (const ch of children || []) {
    if (ch.type === "text" && ch.value) {
      const ws = ch.value.match(/^(\s*)([\s\S]*?)(\s*)$/);
      const lead = ws ? ws[1] : "";
      const body = ws ? ws[2] : ch.value;
      const trail = ws ? ws[3] : "";
      if (lead) out.push({ type: "text", value: lead });
      if (body) out.push(...buildOpticalFragmentHast(body, tag, opts));
      if (trail) out.push({ type: "text", value: trail });
    } else if (ch.type === "element") {
      const cTag = String(ch.tagName || "").toLowerCase();
      if (SKIP_TAGS.has(cTag) || hasSkipClass(ch)) {
        out.push(ch);
      } else {
        out.push({
          ...ch,
          children: transformOpticalHeadingChildren(ch.children, tag, opts),
        });
      }
    } else {
      out.push(ch);
    }
  }
  return out;
}

export default function rehypeEditorial(options = {}) {
  const {
    protect = [],
    addClasses = true,
    waoIsolate = true,
    tcy = true,
    opticalHeadings = true,
    direction = "horizontal",
    preset,
    breakLevel,
    softBreaks = true,
    innerBreaks = true,
    linkBreaks = true,
    tone,
    tracking,
    strength,
    kerningMap,
    darkMode = false,
  } = options;
  const presetDef = getMediumPreset(preset);
  // 改行の段: the preset picks its level in the stylesheet; `breakLevel` overrides it (`data-ed-break`).
  const breakAttr =
    typeof breakLevel === "string" && Object.prototype.hasOwnProperty.call(BREAK_LEVELS, breakLevel.trim().toLowerCase())
      ? breakLevel.trim().toLowerCase()
      : null;
  const minTailChars = options.minTailChars !== undefined ? options.minTailChars : presetDef ? presetDef.minTailChars : 4;
  const effStrength = strength !== undefined && strength !== null ? strength : presetDef ? presetDef.heading.strength : undefined;

  function transformNode(node, insideTarget) {
    if (!node || typeof node !== "object") return;
    if (node.type === "element") {
      const tag = String(node.tagName || "").toLowerCase();
      if (SKIP_TAGS.has(tag) || hasSkipClass(node)) return;

      const isHeading = /^h[1-6]$/.test(tag);
      const isOpticalTarget = opticalHeadings && (tag === "h1" || tag === "h2" || tag === "h3");
      const isTarget = insideTarget || TARGET_CONTAINERS.has(tag);

      if (addClasses && TARGET_CONTAINERS.has(tag)) {
        addClass(node, isHeading ? "ed-heading" : "ed-prose");
        if (direction === "vertical") addClass(node, "ed-vertical");
        if (darkMode) addClass(node, "ed-on-dark");
        if (presetDef) node.properties["data-ed-preset"] = presetDef.id;
        if (breakAttr && !isHeading) node.properties["data-ed-break"] = breakAttr;
        if (typeof tone === "string" && tone.trim()) {
          node.properties["data-ed-tone"] = tone.trim();
        } else if (typeof tone === "number" && Number.isFinite(tone)) {
          node.properties["data-ed-tone"] = String(tone);
          appendInlineStyle(node, `--ed-tone-offset:${formatEmValue(resolveSpacingTone(tone, 0))}`);
        }
        if (tracking !== undefined && tracking !== null && tracking !== "") {
          appendInlineStyle(node, `--ed-tracking:${formatEmValue(resolveTrackingEm(tracking, 0))}`);
        }
      }

      // h1–h3 (plain OR containing inline `<code>`/`<strong>`/`<a>`) -> unified `.ed-sr-only` + optical visual layer!
      if (isOpticalTarget && Array.isArray(node.children) && node.children.length > 0) {
        const plain = normalizeJapaneseKana(extractHastPlainText(node).trim());
        if (plain && /[\u3040-\u30ff\u4e00-\u9fffA-Za-z]/.test(plain) && splitGraphemes(plain).length <= 180) {
          const visualChildren = transformOpticalHeadingChildren(node.children, tag, {
            direction,
            darkMode,
            tone,
            strength: effStrength,
            kerningMap,
            protect,
            tcy,
            minTailChars: Math.max(5, minTailChars),
          });
          const mapEntry = kerningMap ? kerningMap[plain] : null;
          const mapMatches =
            Array.isArray(mapEntry) &&
            node.children.length === 1 &&
            node.children[0].type === "text" &&
            mapEntry.length === tokenizeOpticalUnits(plain, { direction }).length;
          const optProps = { className: ["ed-optical"] };
          if (presetDef) optProps["data-ed-preset"] = presetDef.id;
          if (tcy === false) optProps["data-ed-tcy"] = "false";
          if (effStrength !== undefined && effStrength !== null) optProps["data-ed-strength"] = String(effStrength);
          if (tone !== undefined && tone !== null && tone !== "neutral" && tone !== "") optProps["data-ed-tone"] = String(tone);
          if (mapMatches) optProps["data-ed-hydrated"] = "prekern-map";
          // `role="text"` flattens what it wraps, so only a heading of plain text gets it (never one with a link)
          if (options.a11yLayer !== "sr-only" && node.children.every((c) => c.type === "text")) optProps.role = "text";
          node.children = [
            {
              type: "element",
              tagName: "span",
              properties: optProps,
              children:
                options.a11yLayer === "sr-only"
                  ? [
                      {
                        type: "element",
                        tagName: "span",
                        properties: { className: ["ed-sr-only"] },
                        children: [{ type: "text", value: plain }],
                      },
                      {
                        type: "element",
                        tagName: "span",
                        properties: { "aria-hidden": "true" },
                        children: visualChildren,
                      },
                    ]
                  : visualChildren,
            },
          ];
          return;
        }
      }

      if (Array.isArray(node.children)) {
        if (!isTarget) {
          for (const child of node.children) {
            transformNode(child, false);
          }
          return;
        }
        const nextChildren = [];
        const effMinTail = isHeading ? Math.max(5, minTailChars) : minTailChars;
        let runBuf = [];
        let runPrecededByEl = false;

        const flushRun = () => {
          if (!runBuf.length) return;
          nextChildren.push(
            ...transformPhrasingRunHast(runBuf, {
              protect,
              minTailChars: effMinTail,
              direction,
              waoIsolate,
              tcy,
              precededByElement: runPrecededByEl,
              joiner: options.joiner,
              softBreaks: isHeading ? false : softBreaks,
              innerBreaks,
            })
          );
          runBuf = [];
          runPrecededByEl = false;
        };

        for (let idx = 0; idx < node.children.length; idx++) {
          const child = node.children[idx];
          if (isPureInlinePhrasingNode(child)) {
            if (runBuf.length === 0 && idx > 0 && node.children[idx - 1].type === "element") {
              runPrecededByEl = extractHastPlainText(node.children[idx - 1]) || true;
            }
            runBuf.push(child);
          } else {
            flushRun();
            transformNode(child, isTarget);
            nextChildren.push(child);
          }
        }
        flushRun();
        // 約物の連続 and 和欧間のアキ over the whole block, once its inline children are segmented.
        node.children = RUN_TAGS.has(tag)
          ? nextChildren
          : markInlineTree([nextChildren], HAST_SPACING_ADAPTER, {
              atBlockStart: BLOCK_START_TAGS.has(tag),
              punctTrim: options.punctTrim !== false,
              autospace: options.autospace !== false && direction === "horizontal",
              linkBreaks: linkBreaks && !isHeading && options.joiner !== "wj",
            })[0];
      }
      return;
    }

    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        transformNode(child, insideTarget);
      }
    }
  }

  return function transformer(tree) {
    transformNode(tree, false);
  };
}
