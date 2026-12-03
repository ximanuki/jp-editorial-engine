/**
 * react.mjs — 3-Tier Japanese Editorial React & Next.js RSC Primitives (v2.0)
 *
 *   1. `<EditorialHeading>` (Tier 1 Display): 1-char 3-char optical kerning + `aria-label` accessibility
 *      protection + vertical writing (`tcy`) + contextual size/weight/dark/tone adaptation.
 *   2. `<EditorialLead>`    (Tier 2 Lead):    Selective kana/small-kana pair kerning + Wao isolation + `<wbr>`.
 *   3. `<EditorialText>`    (Tier 3 Body):    Zero-DOM-bloat Wao `.ed-latin`/`.ed-caps` isolation + `<wbr>`.
 */
import React, { Fragment, createElement } from "react";
import { toEditorialSegments, segmentJapaneseWords } from "./editorial.mjs";
import { solveOpticalKerning, groupOpticalRuns } from "./optical-kerning.mjs";

const WAO_SPLIT_RE = /([A-Z]{2,}(?:[0-9.\-]*[A-Z0-9])?|[A-Za-z][A-Za-z0-9.+#\-_]*(?:\s+[A-Za-z][A-Za-z0-9.+#\-_]*)*|[0-9]{1,3}(?:\.[0-9]+)?%?)/g;

function renderWaoTokens(seg, keyPrefix, direction = "horizontal", waoIsolate = true) {
  if (!waoIsolate) return seg;
  const parts = seg.split(WAO_SPLIT_RE);
  if (parts.length === 1) return seg;
  return parts.map((p, idx) => {
    if (!p) return null;
    if (direction === "vertical" && /^[A-Z0-9]{2,3}$/.test(p)) {
      return createElement("span", { key: `${keyPrefix}-tcy-${idx}`, className: "ed-tcy" }, p);
    }
    if (/^[A-Z]{2,}/.test(p)) {
      return createElement("span", { key: `${keyPrefix}-caps-${idx}`, className: "ed-caps" }, p);
    }
    if (/[a-z]/.test(p)) {
      return createElement("span", { key: `${keyPrefix}-lat-${idx}`, className: "ed-latin" }, p);
    }
    return p;
  });
}

/**
 * Convert plain Japanese text into React nodes interleaved with `<wbr />` and Wao isolation spans.
 */
export function renderEditorialNodes(text, options = {}) {
  if (!text) return null;
  const { direction = "horizontal", waoIsolate = true } = options;
  const segs = toEditorialSegments(text, options);
  const nodes = [];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!/^\s+$/.test(seg) && i > 0 && !/^\s+$/.test(segs[i - 1])) {
      nodes.push(createElement("wbr", { key: `wbr-${i}` }));
    }
    nodes.push(renderWaoTokens(seg, `seg-${i}`, direction, waoIsolate));
  }
  return nodes;
}

/**
 * Convert plain Japanese text into 1-char optically kerned React nodes with `aria-label` protection.
 */
export function renderOpticalHeadingNodes(text, options = {}) {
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
  } = options;

  const wordSegs = segmentJapaneseWords(text, { protect, minTailChars });
  const kerned = solveOpticalKerning(text, {
    direction,
    fontSizePx,
    fontWeight,
    darkMode,
    tone,
    fontFamily,
  });

  const wbrIndices = new Set();
  let acc = 0;
  for (let w = 0; w < wordSegs.length - 1; w++) {
    acc += Array.from(wordSegs[w]).length;
    wbrIndices.add(acc);
  }

  const runs = groupOpticalRuns(kerned, wbrIndices, { direction });
  const inner = runs.map((r, idx) => {
    if (r.type === "wbr") return createElement("wbr", { key: `owbr-${idx}` });
    if (r.type === "tcy") return createElement("span", { key: `otcy-${idx}`, className: "ed-tcy" }, r.text);
    if (r.type === "latin") return createElement("span", { key: `olat-${idx}`, className: "ed-latin" }, r.text);
    if (r.type === "caps") {
      return createElement(
        "span",
        { key: `ocaps-${idx}`, className: "ed-caps-optical" },
        r.chars.map((c, cIdx) =>
          c.trackingEm !== 0
            ? createElement("span", { key: `oc-${idx}-${cIdx}`, style: { letterSpacing: `${c.trackingEm}em` } }, c.char)
            : c.char
        )
      );
    }
    return r.trackingEm !== 0
      ? createElement("span", { key: `och-${idx}`, style: { letterSpacing: `${r.trackingEm}em` } }, r.char)
      : r.char;
  });

  return createElement(
    "span",
    { className: "ed-optical", role: "text", "aria-label": text },
    createElement("span", { "aria-hidden": "true" }, inner)
  );
}

function renderLeadNodes(text, options = {}) {
  if (!text) return null;
  const { direction = "horizontal", protect = [], minTailChars = 5 } = options;
  const words = toEditorialSegments(text, { protect, minTailChars });
  const out = [];
  for (let wIdx = 0; wIdx < words.length; wIdx++) {
    const word = words[wIdx];
    if (wIdx > 0 && !/^\s+$/.test(word) && !/^\s+$/.test(words[wIdx - 1])) {
      out.push(createElement("wbr", { key: `lwbr-${wIdx}` }));
    }
    if (/^\s+$/.test(word)) {
      out.push(word);
      continue;
    }
    const cleanWord = word.replace(/\u2060/g, "");
    const kerned = solveOpticalKerning(cleanWord, { ...options, fontSizePx: options.fontSizePx || 19 });
    const hasSigKana = kerned.some(
      (k) => ["hiragana", "katakana", "small_kana", "chouon"].includes(k.kind) && Math.abs(k.trackingEm) >= 0.014
    );
    if (!hasSigKana) {
      out.push(renderWaoTokens(word, `lw-${wIdx}`, direction, options.waoIsolate !== false));
    } else {
      const runs = groupOpticalRuns(kerned, new Set(), { direction });
      out.push(
        createElement(
          Fragment,
          { key: `lkf-${wIdx}` },
          runs.map((r, rIdx) => {
            if (r.type === "tcy") return createElement("span", { key: `ltcy-${wIdx}-${rIdx}`, className: "ed-tcy" }, r.text);
            if (r.type === "latin") return createElement("span", { key: `llat-${wIdx}-${rIdx}`, className: "ed-latin" }, r.text);
            if (r.type === "caps") return createElement("span", { key: `lcaps-${wIdx}-${rIdx}`, className: "ed-caps" }, r.text);
            return Math.abs(r.trackingEm) >= 0.014
              ? createElement("span", { key: `lk-${wIdx}-${rIdx}`, style: { letterSpacing: `${r.trackingEm}em` } }, r.char)
              : r.char;
          })
        )
      );
    }
  }
  return out;
}

function transformChildren(children, mode, options) {
  return React.Children.map(children, (child) => {
    if (typeof child === "string") {
      if (mode === "optical") return renderOpticalHeadingNodes(child, options);
      if (mode === "lead") return createElement(Fragment, null, renderLeadNodes(child, options));
      return createElement(Fragment, null, renderEditorialNodes(child, options));
    }
    if (React.isValidElement(child)) {
      const tag = typeof child.type === "string" ? child.type.toLowerCase() : "";
      const cls = (child.props && child.props.className) || "";
      if (
        tag === "code" ||
        tag === "pre" ||
        tag === "svg" ||
        tag === "wbr" ||
        /\b(?:nowrap|ed-nowrap)\b/.test(cls)
      ) {
        return child;
      }
      if (child.props && child.props.children) {
        return React.cloneElement(
          child,
          undefined,
          transformChildren(child.props.children, mode, options)
        );
      }
    }
    return child;
  });
}

/**
 * Tier 3 Body Prose (`<p>`, `<li>`, `<td>`, `<div>`, `<blockquote>`).
 */
export function EditorialText({
  as = "p",
  protect,
  minTailChars = 4,
  waoIsolate = true,
  vertical = false,
  tone,
  darkMode = false,
  className = "",
  children,
  ...rest
}) {
  const direction = vertical ? "vertical" : "horizontal";
  const classes = [
    "ed-prose",
    vertical ? "ed-vertical" : "",
    darkMode ? "ed-on-dark" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const dataAttrs = typeof tone === "string" ? { "data-ed-tone": tone } : {};
  return createElement(
    as,
    { className: classes, ...dataAttrs, ...rest },
    transformChildren(children, "body", { protect, minTailChars, waoIsolate, direction, tone, darkMode })
  );
}

/**
 * Tier 2 Lead Paragraph (`<p>` / `<div>` — selective kana pair kerning + Wao isolation).
 */
export function EditorialLead({
  as = "p",
  protect,
  minTailChars = 5,
  waoIsolate = true,
  vertical = false,
  tone = "neutral",
  darkMode = false,
  fontSizePx = 19,
  className = "",
  children,
  ...rest
}) {
  const direction = vertical ? "vertical" : "horizontal";
  const classes = [
    "ed-lead",
    vertical ? "ed-vertical" : "",
    darkMode ? "ed-on-dark" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const dataAttrs = typeof tone === "string" ? { "data-ed-tone": tone } : {};
  return createElement(
    as,
    { className: classes, ...dataAttrs, ...rest },
    transformChildren(children, "lead", {
      protect,
      minTailChars,
      waoIsolate,
      direction,
      tone,
      darkMode,
      fontSizePx,
    })
  );
}

/**
 * Tier 1 Display Heading (`<h1>`..`<h6>` — defaults to `optical={true}` 3-char white-area kerning
 * with full `aria-label` accessibility protection).
 */
export function EditorialHeading({
  as = "h2",
  optical = true,
  protect,
  minTailChars = 5,
  vertical = false,
  tone = "neutral",
  darkMode = false,
  fontSizePx = 32,
  fontWeight = 600,
  className = "",
  children,
  ...rest
}) {
  const direction = vertical ? "vertical" : "horizontal";
  const classes = [
    "ed-heading",
    vertical ? "ed-vertical" : "",
    darkMode ? "ed-on-dark" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const dataAttrs = typeof tone === "string" ? { "data-ed-tone": tone } : {};
  const mode = optical ? "optical" : "body";
  return createElement(
    as,
    { className: classes, ...dataAttrs, ...rest },
    transformChildren(children, mode, {
      protect,
      minTailChars,
      direction,
      tone,
      darkMode,
      fontSizePx,
      fontWeight,
    })
  );
}
