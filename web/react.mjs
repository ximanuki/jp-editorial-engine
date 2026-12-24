/**
 * react.mjs — 3-Tier Japanese Editorial React & Next.js RSC Primitives (v3.0)
 *
 *   1. `<EditorialHeading>` (Tier 1 Display): 1-grapheme 2D optical kerning + unified WAI-ARIA 1.2
 *      `.ed-sr-only` accessibility/copy-paste protection across nested JSX & numbers (`<strong>`, `<em>`, `{n}`)
 *      + vertical writing (`tcy`) + contextual size/weight/dark/tone adaptation.
 *   2. `<EditorialLead>`    (Tier 2 Lead):    Selective kana/small-kana pair kerning + Wao isolation + `<wbr>`.
 *   3. `<EditorialText>`    (Tier 3 Body):    Zero-DOM-bloat Wao `.ed-latin`/`.ed-caps` isolation + `<wbr>`.
 */
import React, { Fragment, createElement } from "react";
import {
  toEditorialSegments,
  segmentJapaneseWords,
  segmentJapaneseBreaks,
  formatEditorialHtml,
  formatEditorialLeadHtml,
  formatOpticalHeadingHtml,
} from "./editorial.mjs";
import {
  solveOpticalKerning,
  groupOpticalRuns,
  normalizeJapaneseKana,
  splitGraphemes,
  tokenizeOpticalUnits,
} from "./optical-kerning.mjs";
import {
  tokenizeWaoSegment,
  waoTokenClass,
  computeOpticalWbrIndices,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
} from "./core/wao-tokens.mjs";
import { getMediumPreset } from "./core/presets.mjs";
import { findNativeBreaksToSuppress } from "./core/kinsoku.mjs";
import { planChunkBoxes, BREAK_LEVELS, HANGING_MARK_END_RE } from "./core/break-levels.mjs";
import { INLINE_PHRASING_TAGS, BLOCK_START_TAGS, classifyEngineBox, markInlineTree } from "./core/run-spacing.mjs";

const GLUE_MAX_GRAPHEMES = 24;

/** Keep a token whole with a nowrap box (instead of injecting U+2060) where the browser would still break it. */
function glueReactNode(plainWord, node, key, joiner) {
  if (joiner === "wj") return node;
  if (!findNativeBreaksToSuppress(plainWord).length) return node;
  if (splitGraphemes(plainWord).length > GLUE_MAX_GRAPHEMES) return node;
  return createElement("span", { key, className: "ed-nowrap", "data-ed-glue": "" }, node);
}

/**
 * Plain-text children (strings and numbers only) as one string, or `null` when the children hold elements.
 */
function plainChildrenText(children) {
  const flat = React.Children.toArray(children);
  if (!flat.length) return null;
  let acc = "";
  for (const item of flat) {
    if (typeof item === "string" || typeof item === "number") acc += String(item);
    else return null;
  }
  return acc;
}

function escapeHtmlText(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Hydration-stable rendering. The markup depends on `Intl.Segmenter`, whose dictionary differs between Node,
 * Chromium, Safari and Firefox, so a client component re-rendering the same text can disagree with the server
 * HTML and React then throws the server markup away and re-renders (a layout shift). For plain-text children the
 * components therefore emit the engine's HTML once through `dangerouslySetInnerHTML` with
 * `suppressHydrationWarning`: React keeps whatever the server sent. It is also the same HTML `formatEditorialHtml`
 * produces, punctuation trimming and 和欧アキ included. `htmlMode={false}` restores element rendering.
 */
function htmlHost(as, props, html) {
  return createElement(as, { ...props, suppressHydrationWarning: true, dangerouslySetInnerHTML: { __html: html } });
}

function editorialWords(text, options) {
  return options.joiner === "wj" ? toEditorialSegments(text, options) : segmentJapaneseWords(text, options);
}

function buildHostSpacingProps({ preset, tone, tracking, style, breakLevel }) {
  const dataAttrs = {};
  const presetDef = getMediumPreset(preset);
  if (presetDef) dataAttrs["data-ed-preset"] = presetDef.id;
  // 改行の段: a preset already picks its level in the stylesheet; `breakLevel` overrides it for this element.
  if (typeof breakLevel === "string" && Object.prototype.hasOwnProperty.call(BREAK_LEVELS, breakLevel.trim().toLowerCase())) {
    dataAttrs["data-ed-break"] = breakLevel.trim().toLowerCase();
  }
  const extraStyle = {};
  if (typeof tone === "string" && tone.trim()) {
    dataAttrs["data-ed-tone"] = tone.trim();
  } else if (typeof tone === "number" && Number.isFinite(tone)) {
    dataAttrs["data-ed-tone"] = String(tone);
    extraStyle["--ed-tone-offset"] = formatEmValue(resolveSpacingTone(tone, 0));
  }
  if (tracking !== undefined && tracking !== null && tracking !== "") {
    extraStyle["--ed-tracking"] = formatEmValue(resolveTrackingEm(tracking, 0));
  }
  const mergedStyle = Object.keys(extraStyle).length > 0 ? { ...extraStyle, ...(style || {}) } : style;
  return { presetDef, dataAttrs, mergedStyle };
}

function renderWaoTokens(seg, keyPrefix, direction = "horizontal", waoIsolate = true, tcy = true) {
  if (!waoIsolate) return seg;
  const tokens = tokenizeWaoSegment(seg, { direction, tcy });
  if (tokens.length === 1 && tokens[0].type === "text") return seg;
  return tokens.map((tok, idx) => {
    if (tok.type === "tcy") return createElement("span", { key: `${keyPrefix}-tcy-${idx}`, className: "ed-tcy" }, tok.value);
    if (tok.type === "latin") return createElement("span", { key: `${keyPrefix}-lat-${idx}`, className: waoTokenClass(tok) }, tok.value);
    if (tok.type === "caps") return createElement("span", { key: `${keyPrefix}-caps-${idx}`, className: "ed-caps" }, tok.value);
    return tok.value;
  });
}

function extractPlainTextFromChildren(children) {
  let acc = "";
  React.Children.forEach(children, (child) => {
    if (typeof child === "string" || typeof child === "number") {
      acc += String(child);
    } else if (React.isValidElement(child)) {
      const tag = typeof child.type === "string" ? child.type.toLowerCase() : "";
      if (tag === "br") acc += " ";
      else if (tag !== "svg" && tag !== "rt" && tag !== "rp" && child.props && child.props.children != null) {
        acc += extractPlainTextFromChildren(child.props.children);
      }
    }
  });
  return normalizeJapaneseKana(acc);
}

const UNTOUCHED_TAGS = new Set(["code", "pre", "svg", "style", "script", "textarea", "rt", "rp"]);

/** React side of `markInlineTree` (`core/run-spacing.mjs`): the same runs `formatEditorialHtml` sees in HTML. */
const REACT_SPACING_ADAPTER = {
  view(node) {
    if (typeof node === "string" || typeof node === "number") return { t: "text", s: String(node) };
    if (Array.isArray(node)) return { t: "group", children: node };
    if (!React.isValidElement(node)) return null;
    const { props, type } = node;
    const children = props.children == null ? [] : Array.isArray(props.children) ? props.children : [props.children];
    if (type === Fragment) return { t: "group", children };
    const tag = typeof type === "string" ? type.toLowerCase() : "";
    if (tag === "wbr") return { t: "wbr" };
    if (UNTOUCHED_TAGS.has(tag) || !children.length) return { t: "break" };
    const box = classifyEngineBox(typeof props.className === "string" ? props.className : "", {
      glue: props["data-ed-glue"] !== undefined || props["data-ed-keep"] !== undefined,
      marked: props["data-ed-pt"] !== undefined || props["data-ed-as"] !== undefined,
    });
    if (box === "break") return { t: "break" };
    // A component (`<Link>`) is taken as inline: its children are part of the sentence around it.
    if (box || !tag || INLINE_PHRASING_TAGS.has(tag)) return { t: "inline", k: box || "other", children };
    return { t: "block", children, start: BLOCK_START_TAGS.has(tag) };
  },
  text(node, pieces) {
    return createElement(
      Fragment,
      null,
      ...pieces.map((x) => (typeof x === "string" ? x : createElement("span", { className: x.cls, [`data-ed-${x.mark}`]: "" }, x.s)))
    );
  },
  box(node, children, classes) {
    if (Array.isArray(node)) return children.map((c, i) => (React.isValidElement(c) && c.key == null ? React.cloneElement(c, { key: `sp-${i}` }) : c));
    const cls = classes.length ? { className: [...new Set([...node.props.className.split(/\s+/), ...classes])].join(" ") } : undefined;
    return React.cloneElement(node, cls, ...children);
  },
};

/** 約物の連続 and 和欧間のアキ over rendered body nodes, across `<strong>`, `<a>` and components. */
function markReactSpacing(nodes, options, atBlockStart) {
  return markInlineTree([nodes], REACT_SPACING_ADAPTER, {
    atBlockStart,
    punctTrim: options.punctTrim !== false,
    autospace: options.autospace !== false && (options.direction || "horizontal") === "horizontal",
  })[0];
}

/** Body children that hold elements: segmentation, Wao isolation, then the spacing marks over the whole block. */
function renderBodyChildren(as, children, options) {
  const inlineHost = typeof as === "string" && INLINE_PHRASING_TAGS.has(as.toLowerCase());
  return markReactSpacing(transformChildren(children, "body", options), options, !inlineHost);
}

/**
 * One chunk with its boxes, the element twin of `renderChunkBoxes` in `editorial.mjs`: inseparable groups
 * (`data-ed-keep`), the glue that holds a native break (`data-ed-glue`, `data-ed-split`) and the soft folds
 * (`<wbr data-ed-soft>`) between its parts.
 */
function renderChunkNodes(chunk, soft, keyPrefix, renderText, { protect, direction } = {}, innerFolds = []) {
  const plan = planChunkBoxes(chunk, soft, { protect, inner: innerFolds, direction });
  const parts = [];
  plan.parts.forEach((part, p) => {
    if (p > 0) parts.push(createElement("wbr", { key: `${keyPrefix}-sf-${p}`, [part.fold === "inner" ? "data-ed-inner" : "data-ed-soft"]: "" }));
    const inner = part.runs.map((run, r) => {
      const node = renderText(run.text, `${keyPrefix}-${p}-${r}`);
      return run.keep
        ? createElement("span", { key: `${keyPrefix}-kp-${p}-${r}`, className: "ed-nowrap", "data-ed-keep": "" }, node)
        : createElement(Fragment, { key: `${keyPrefix}-tx-${p}-${r}` }, node);
    });
    parts.push(
      part.glue
        ? createElement("span", { key: `${keyPrefix}-gl-${p}`, className: "ed-nowrap", "data-ed-glue": "" }, inner)
        : createElement(Fragment, { key: `${keyPrefix}-pt-${p}` }, inner)
    );
  });
  if (!plan.outerGlue) return createElement(Fragment, { key: keyPrefix }, parts);
  const props = { key: keyPrefix, className: "ed-nowrap", "data-ed-glue": "" };
  if (plan.split) props["data-ed-split"] = "";
  return createElement("span", props, parts);
}

/** Does the rendered chunk open with a `nowrap` box? */
function opensWithBox(node) {
  const first = Array.isArray(node) ? node[0] : node;
  if (!first || typeof first !== "object") return false;
  return first.type === Fragment ? opensWithBox(first.props.children) : first.props?.className === "ed-nowrap";
}

/** `<wbr>`, and the empty box a hanging `、` `。` needs before a `nowrap` box (`HANGING_MARK_END_RE`). */
function pushBreak(nodes, key, prevText, next) {
  nodes.push(createElement("wbr", { key }));
  if (HANGING_MARK_END_RE.test(prevText) && opensWithBox(next)) nodes.push(createElement("span", { key: `${key}-gap`, "data-ed-gap": "" }));
}

/**
 * Convert plain Japanese text into React nodes interleaved with `<wbr />` and Wao isolation spans, with the same
 * punctuation-trim and 和欧アキ marks as `formatEditorialHtml` (`punctTrim`, `autospace`). An opening bracket at the very
 * start is left alone: only the caller knows whether the nodes start a block.
 * The soft folds of the 語 level (`<wbr data-ed-soft />`) are part of the markup; the stylesheet decides whether
 * they are live (`softBreaks: false` leaves them out).
 */
export function renderEditorialNodes(rawText, options = {}) {
  const nodes = renderBodyNodes(rawText, options);
  return nodes && markReactSpacing(nodes, options, false);
}

function renderBodyNodes(rawText, options = {}) {
  const text = normalizeJapaneseKana(rawText);
  if (!text) return null;
  const { direction = "horizontal", waoIsolate = true, tcy = true } = options;
  if (options.joiner === "wj") {
    const segs = editorialWords(text, options);
    const wjNodes = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (!/^\s+$/.test(seg) && i > 0 && !/^\s+$/.test(segs[i - 1])) {
        wjNodes.push(createElement("wbr", { key: `wbr-${i}` }));
      }
      wjNodes.push(renderWaoTokens(seg, `seg-${i}`, direction, waoIsolate, tcy));
    }
    return wjNodes;
  }
  const chunks = segmentJapaneseBreaks(text, options);
  const useSoft = options.softBreaks !== false;
  const nodes = [];
  for (let i = 0; i < chunks.length; i++) {
    const seg = chunks[i].text;
    if (/^\s+$/.test(seg)) {
      nodes.push(seg);
      continue;
    }
    const renderText = (t, key) => renderWaoTokens(t, key, direction, waoIsolate, tcy);
    const useInner = useSoft && options.innerBreaks !== false;
    const node = renderChunkNodes(seg, useSoft ? chunks[i].soft : [], `nw-${i}`, renderText, options, useInner ? chunks[i].inner : []);
    if (i > 0 && !/^\s+$/.test(chunks[i - 1].text)) pushBreak(nodes, `wbr-${i}`, chunks[i - 1].text, node);
    nodes.push(node);
  }
  return nodes;
}

function renderOpticalFragmentNodes(rawText, options = {}) {
  const text = normalizeJapaneseKana(rawText);
  if (!text) return null;
  const {
    direction = "horizontal",
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "",
    protect = [],
    minTailChars = 5,
    maxOpticalLength = 180,
    tcy = true,
    strength,
    kerningMap,
  } = options;

  const graphemes = splitGraphemes(text);
  if (graphemes.length > maxOpticalLength) {
    return renderLeadNodes(text, options);
  }

  const wordSegs = segmentJapaneseWords(text, { protect, minTailChars, direction });
  const kerned = solveOpticalKerning(text, {
    direction,
    fontSizePx,
    fontWeight,
    darkMode,
    tone,
    strength,
    fontFamily,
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
  return runs.map((r, idx) => {
    if (r.type === "wbr") return createElement("wbr", { key: `owbr-${idx}` });
    if (r.type === "tcy") {
      const st = r.trackingEm ? { "--ed-wao-right": `${r.trackingEm}em` } : undefined;
      return createElement("span", { key: `otcy-${idx}`, className: "ed-tcy", "data-ed-u": "", style: st }, r.text);
    }
    if (r.type === "latin") {
      const cls = r.pureLatin ? "ed-latin ed-latin-pure" : r.figure === "long" ? "ed-latin ed-vnum" : "ed-latin";
      const st = r.trackingEm ? { "--ed-wao-right": `${r.trackingEm}em` } : undefined;
      return createElement("span", { key: `olat-${idx}`, className: cls, "data-ed-u": "", style: st }, r.text);
    }
    if (r.type === "caps_phrase") {
      const st = r.trackingEm ? { "--ed-wao-right": `${r.trackingEm}em` } : undefined;
      return createElement("span", { key: `ocp-${idx}`, className: "ed-caps-phrase", "data-ed-u": "", style: st }, r.text);
    }
    if (r.type === "caps") {
      const st = r.trackingEm ? { "--ed-wao-right": `${r.trackingEm}em` } : undefined;
      if (r.fallbackCaps) {
        return createElement(
          "span",
          { key: `ocaps-${idx}`, className: "ed-caps-optical", "data-ed-u": "", style: st },
          r.fallbackCaps.map((c, cIdx) =>
            c.trackingEm !== 0
              ? createElement("span", { key: `oc-${idx}-${cIdx}`, style: { letterSpacing: `${c.trackingEm}em` } }, c.char)
              : c.char
          )
        );
      }
      return createElement("span", { key: `ocaps-${idx}`, className: "ed-caps", "data-ed-u": "", style: st }, r.text);
    }
    return r.trackingEm !== 0
      ? createElement("span", { key: `och-${idx}`, "data-ed-u": "", style: { letterSpacing: `${r.trackingEm}em` } }, r.char)
      : createElement("span", { key: `och-${idx}`, "data-ed-u": "" }, r.char);
  });
}

/**
 * Convert plain Japanese text into 1-grapheme optically kerned React nodes with WAI-ARIA 1.2 `.ed-sr-only` protection.
 */
export function renderOpticalHeadingNodes(rawText, options = {}) {
  const text = normalizeJapaneseKana(rawText);
  if (!text) return null;
  const inner = renderOpticalFragmentNodes(text, options);
  const mapEntry = options.kerningMap && options.kerningMap[text];
  const mapMatches = Array.isArray(mapEntry) && mapEntry.length === tokenizeOpticalUnits(text, { fontFamily: options.fontFamily || "", direction: options.direction || "horizontal" }).length;
  const optProps = { className: "ed-optical" };
  if (options.tcy === false) optProps["data-ed-tcy"] = "false";
  if (options.strength !== undefined && options.strength !== null) optProps["data-ed-strength"] = String(options.strength);
  if (mapMatches) optProps["data-ed-hydrated"] = "prekern-map";
  if (options.a11yLayer !== "sr-only") {
    return createElement("span", { ...optProps, role: "text" }, inner);
  }
  return createElement(
    "span",
    optProps,
    createElement("span", { className: "ed-sr-only" }, text),
    createElement("span", { "aria-hidden": "true" }, inner)
  );
}

function renderLeadNodes(rawText, options = {}) {
  const text = normalizeJapaneseKana(rawText);
  if (!text) return null;
  const { direction = "horizontal", protect = [], minTailChars = 5, tcy = true } = options;
  const words = editorialWords(text, { protect, minTailChars, joiner: options.joiner, direction });
  const out = [];
  for (let wIdx = 0; wIdx < words.length; wIdx++) {
    const word = words[wIdx];
    const push = (node) => {
      if (wIdx > 0 && !/^\s+$/.test(words[wIdx - 1])) pushBreak(out, `lwbr-${wIdx}`, words[wIdx - 1], node);
      out.push(node);
    };
    if (/^\s+$/.test(word)) {
      out.push(word);
      continue;
    }
    const cleanWord = word.replace(/\u2060/g, "");
    const kerned = solveOpticalKerning(cleanWord, { ...options, tcy, fontSizePx: options.fontSizePx || 19 });
    const hasSigKana = kerned.some(
      (k) => ["hiragana", "katakana", "small_kana", "chouon"].includes(k.kind) && Math.abs(k.trackingEm) >= 0.014
    );
    if (!hasSigKana) {
      push(
        glueReactNode(
          cleanWord,
          renderWaoTokens(word, `lw-${wIdx}`, direction, options.waoIsolate !== false, tcy),
          `lnw-${wIdx}`,
          options.joiner
        )
      );
    } else {
      const runs = groupOpticalRuns(kerned, new Set(), { direction, tcy });
      push(
        glueReactNode(cleanWord, createElement(
          Fragment,
          { key: `lkf-${wIdx}` },
          runs.map((r, rIdx) => {
            if (r.type === "tcy") return createElement("span", { key: `ltcy-${wIdx}-${rIdx}`, className: "ed-tcy" }, r.text);
            if (r.type === "latin") return createElement("span", { key: `llat-${wIdx}-${rIdx}`, className: "ed-latin" }, r.text);
            if (r.type === "caps_phrase") return createElement("span", { key: `lcp-${wIdx}-${rIdx}`, className: "ed-caps-phrase" }, r.text);
            if (r.type === "caps") return createElement("span", { key: `lcaps-${wIdx}-${rIdx}`, className: "ed-caps" }, r.text);
            return Math.abs(r.trackingEm) >= 0.014
              ? createElement("span", { key: `lk-${wIdx}-${rIdx}`, style: { letterSpacing: `${r.trackingEm}em` } }, r.char)
              : r.char;
          })
        ), `lnw-${wIdx}`, options.joiner)
      );
    }
  }
  return out;
}

// Merge adjacent string/number JSX siblings (`"第"`, 26, `"回"`) before transforming so tokens like `"第26回"` stay intact!
function normalizeChildArray(children) {
  const flat = React.Children.toArray(children);
  const merged = [];
  for (const item of flat) {
    if (typeof item === "string" || typeof item === "number") {
      const s = String(item);
      if (merged.length > 0 && typeof merged[merged.length - 1] === "string") {
        merged[merged.length - 1] += s;
      } else {
        merged.push(s);
      }
    } else {
      merged.push(item);
    }
  }
  return merged;
}

function transformChildren(children, mode, options) {
  const normalized = normalizeChildArray(children);
  return normalized.map((child, idx) => {
    if (typeof child === "string") {
      if (mode === "optical-inner") return createElement(Fragment, { key: `optf-${idx}` }, renderOpticalFragmentNodes(child, options));
      if (mode === "optical") return renderOpticalHeadingNodes(child, options);
      if (mode === "lead") return createElement(Fragment, { key: `leadf-${idx}` }, renderLeadNodes(child, options));
      return createElement(Fragment, { key: `bodyf-${idx}` }, renderBodyNodes(child, options));
    }
    if (React.isValidElement(child)) {
      const tag = typeof child.type === "string" ? child.type.toLowerCase() : "";
      const cls = (child.props && child.props.className) || "";
      if (
        tag === "code" ||
        tag === "pre" ||
        tag === "svg" ||
        tag === "wbr" ||
        tag === "rt" ||
        tag === "rp" ||
        /\b(?:nowrap|ed-nowrap)\b/.test(cls)
      ) {
        return child;
      }
      if (child.props && child.props.children != null) {
        return React.cloneElement(
          child,
          { key: child.key ?? `el-${idx}` },
          transformChildren(child.props.children, mode, options)
        );
      }
    }
    return child;
  });
}

/**
 * Tier 3 Body Prose (`<p>`, `<li>`, `<td>`, `<div>`, `<blockquote>`).
 * `breakLevel` ("char" | "word" | "phrase") overrides the line-break level the preset picks (改行の3段); it only
 * sets `data-ed-break`, the markup is the same at every level.
 */
export function EditorialText({
  as = "p",
  protect,
  minTailChars,
  waoIsolate = true,
  tcy = true,
  joiner,
  punctTrim = true,
  autospace = true,
  vertical = false,
  preset,
  breakLevel,
  softBreaks = true,
  innerBreaks = true,
  tone,
  tracking,
  darkMode = false,
  htmlMode = true,
  className = "",
  style,
  children,
  ...rest
}) {
  const direction = vertical ? "vertical" : "horizontal";
  const { presetDef, dataAttrs, mergedStyle } = buildHostSpacingProps({ preset, tone, tracking, style, breakLevel });
  const effMinTail = minTailChars !== undefined ? minTailChars : presetDef ? presetDef.minTailChars : 4;
  const classes = [
    "ed-prose",
    vertical ? "ed-vertical" : "",
    darkMode ? "ed-on-dark" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const props = mergedStyle !== undefined ? { className: classes, ...dataAttrs, style: mergedStyle, ...rest } : { className: classes, ...dataAttrs, ...rest };
  const plain = htmlMode ? plainChildrenText(children) : null;
  if (plain !== null) {
    return htmlHost(
      as,
      props,
      formatEditorialHtml(escapeHtmlText(normalizeJapaneseKana(plain)), {
        protect,
        minTailChars: effMinTail,
        waoIsolate,
        tcy,
        direction,
        softBreaks,
        innerBreaks,
        joiner,
        punctTrim,
        autospace,
      })
    );
  }
  return createElement(
    as,
    props,
    renderBodyChildren(as, children, { protect, minTailChars: effMinTail, waoIsolate, tcy, direction, tone, darkMode, softBreaks, innerBreaks, joiner, punctTrim, autospace })
  );
}

/**
 * Tier 2 Lead Paragraph (`<p>` / `<div>` — selective kana pair kerning + Wao isolation).
 */
export function EditorialLead({
  as = "p",
  protect,
  minTailChars,
  waoIsolate = true,
  tcy = true,
  joiner,
  punctTrim = true,
  autospace = true,
  vertical = false,
  preset,
  tone = "neutral",
  tracking,
  darkMode = false,
  fontSizePx = 19,
  htmlMode = true,
  className = "",
  style,
  children,
  ...rest
}) {
  const direction = vertical ? "vertical" : "horizontal";
  const { presetDef, dataAttrs, mergedStyle } = buildHostSpacingProps({ preset, tone, tracking, style });
  const effMinTail = minTailChars !== undefined ? minTailChars : presetDef ? Math.max(5, presetDef.minTailChars) : 5;
  const classes = [
    "ed-lead",
    vertical ? "ed-vertical" : "",
    darkMode ? "ed-on-dark" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const props = mergedStyle !== undefined ? { className: classes, ...dataAttrs, style: mergedStyle, ...rest } : { className: classes, ...dataAttrs, ...rest };
  const plainLead = htmlMode ? plainChildrenText(children) : null;
  if (plainLead !== null) {
    return htmlHost(
      as,
      props,
      formatEditorialLeadHtml(normalizeJapaneseKana(plainLead), {
        protect,
        minTailChars: effMinTail,
        waoIsolate,
        tcy,
        direction,
        tone,
        darkMode,
        fontSizePx,
        joiner,
      })
    );
  }
  return createElement(
    as,
    props,
    transformChildren(children, "lead", {
      protect,
      minTailChars: effMinTail,
      waoIsolate,
      tcy,
      direction,
      tone,
      darkMode,
      fontSizePx,
      joiner,
    })
  );
}

/**
 * Tier 1 Display Heading (`<h1>`..`<h6>` — defaults to `optical={true}` 2D optical kerning across nested JSX).
 * The kerned spans carry the text once (`a11yLayer="single"`, default); `a11yLayer="sr-only"` restores the former
 * visually-hidden copy + `aria-hidden` visual layer, which duplicates the text for search, translation and copy.
 */
export function EditorialHeading({
  as = "h2",
  optical = true,
  protect,
  minTailChars,
  waoIsolate = true,
  tcy = true,
  joiner,
  punctTrim = true,
  autospace = true,
  vertical = false,
  preset,
  tone = "neutral",
  tracking,
  strength,
  kerningMap,
  darkMode = false,
  fontSizePx = 32,
  fontWeight = 600,
  a11yLayer = "single",
  htmlMode = true,
  className = "",
  style,
  children,
  ...rest
}) {
  const direction = vertical ? "vertical" : "horizontal";
  const { presetDef, dataAttrs, mergedStyle } = buildHostSpacingProps({ preset, tone, tracking, style });
  const effStrength = strength !== undefined && strength !== null ? strength : presetDef ? presetDef.heading.strength : undefined;
  const effMinTail = minTailChars !== undefined ? minTailChars : presetDef ? Math.max(5, presetDef.minTailChars) : 5;
  const classes = [
    "ed-heading",
    vertical ? "ed-vertical" : "",
    darkMode ? "ed-on-dark" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  if (effStrength !== undefined && effStrength !== null) dataAttrs["data-ed-strength"] = String(effStrength);
  const hostProps = mergedStyle !== undefined ? { className: classes, ...dataAttrs, style: mergedStyle, ...rest } : { className: classes, ...dataAttrs, ...rest };
  const opts = {
    protect,
    minTailChars: effMinTail,
    waoIsolate,
    tcy,
    direction,
    tone,
    strength: effStrength,
    kerningMap,
    darkMode,
    fontSizePx,
    fontWeight,
    joiner,
    punctTrim,
    autospace,
  };

  const plainHeading = htmlMode ? plainChildrenText(children) : null;
  if (plainHeading !== null) {
    const text = normalizeJapaneseKana(plainHeading);
    if (!optical) {
      return htmlHost(as, hostProps, formatEditorialHtml(escapeHtmlText(text), { protect, minTailChars: effMinTail, waoIsolate, tcy, direction, joiner, punctTrim, autospace }));
    }
    return htmlHost(
      as,
      hostProps,
      formatOpticalHeadingHtml(text, {
        protect,
        minTailChars: effMinTail,
        tcy,
        direction,
        tone,
        strength: effStrength,
        preset: presetDef ? presetDef.id : undefined,
        kerningMap,
        darkMode,
        fontSizePx,
        fontWeight,
        a11yLayer,
        joiner,
      })
    );
  }

  if (!optical) {
    return createElement(as, hostProps, renderBodyChildren(as, children, opts));
  }

  const plainText = extractPlainTextFromChildren(children);
  const visualNodes = transformChildren(children, "optical-inner", opts);
  const mapEntry = kerningMap && plainText ? kerningMap[plainText] : null;
  const mapMatches = Array.isArray(mapEntry) && mapEntry.length === tokenizeOpticalUnits(plainText, { direction }).length;
  const optProps = { className: "ed-optical" };
  if (presetDef) optProps["data-ed-preset"] = presetDef.id;
  if (tcy === false) optProps["data-ed-tcy"] = "false";
  if (effStrength !== undefined && effStrength !== null) optProps["data-ed-strength"] = String(effStrength);
  if (tone !== undefined && tone !== null && tone !== "neutral" && tone !== "") optProps["data-ed-tone"] = String(tone);
  if (mapMatches) optProps["data-ed-hydrated"] = "prekern-map";
  return createElement(
    as,
    hostProps,
    plainText
      ? a11yLayer === "sr-only"
        ? createElement(
            "span",
            optProps,
            createElement("span", { className: "ed-sr-only" }, plainText),
            createElement("span", { "aria-hidden": "true" }, visualNodes)
          )
        : // `role="text"` flattens what it wraps, so only a heading of plain text gets it (never one with a link)
          createElement("span", plainChildrenText(children) !== null ? { ...optProps, role: "text" } : optProps, visualNodes)
      : visualNodes
  );
}
