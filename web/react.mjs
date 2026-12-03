/**
 * react.mjs — Zero-Bundle-JS React Server Component (RSC) & Client Component Primitives
 *
 * Works in Next.js App Router (Server & Client Components), Remix, Vite, and Astro React islands
 * without `dangerouslySetInnerHTML` and with zero hydration mismatches.
 */
import React, { Fragment, createElement } from "react";
import { toEditorialSegments } from "./editorial.mjs";

/**
 * Convert a plain Japanese string into an array of React nodes interleaved with `<wbr />`.
 */
export function renderEditorialNodes(text, options = {}) {
  if (!text) return null;
  const segs = toEditorialSegments(text, options);
  const nodes = [];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!/^\s+$/.test(seg) && i > 0 && !/^\s+$/.test(segs[i - 1])) {
      nodes.push(createElement("wbr", { key: `wbr-${i}` }));
    }
    nodes.push(seg);
  }
  return nodes;
}

function transformChildren(children, options) {
  return React.Children.map(children, (child) => {
    if (typeof child === "string") {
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
          transformChildren(child.props.children, options)
        );
      }
    }
    return child;
  });
}

/**
 * Editorial prose wrapper (`<p>`, `<li>`, `<td>`, `<div>`, `<span>`, `<blockquote>`).
 * Pair with `jp-editorial-engine/css` (`ed-prose` class added automatically).
 */
export function EditorialText({
  as = "p",
  protect,
  minTailChars = 4,
  className = "",
  children,
  ...rest
}) {
  const mergedClass = ["ed-prose", className].filter(Boolean).join(" ");
  const opts = { protect, minTailChars };
  return createElement(
    as,
    { className: mergedClass, ...rest },
    transformChildren(children, opts)
  );
}

/**
 * Editorial display heading (`<h1>`..`<h6>`) with proportional kerning & phrase-friendly wrapping.
 */
export function EditorialHeading({
  as = "h2",
  protect,
  minTailChars = 5,
  className = "",
  children,
  ...rest
}) {
  const mergedClass = ["ed-heading", className].filter(Boolean).join(" ");
  const opts = { protect, minTailChars };
  return createElement(
    as,
    { className: mergedClass, ...rest },
    transformChildren(children, opts)
  );
}
