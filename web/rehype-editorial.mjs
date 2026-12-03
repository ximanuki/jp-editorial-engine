/**
 * rehype-editorial.mjs — Universal Rehype Plugin for Astro, Next.js (@next/mdx), Fumadocs & Unified
 *
 * Automatically segments Japanese prose (`<p>`, `<li>`, `<td>`, `<blockquote>`, `<h1>`..`<h6>`) into
 * minimal indivisible word units separated by HAST `<wbr>` elements and UAX #14 `\u2060` Word Joiners,
 * while skipping `<pre>`, `<code>`, `<svg>`, `<script>`, `<style>`, and `.nowrap` / `.ed-nowrap`.
 *
 * Usage in `astro.config.mjs`:
 *   import rehypeEditorial from "jp-editorial-engine/rehype";
 *   export default defineConfig({ markdown: { rehypePlugins: [[rehypeEditorial, { protect: ["ブランド名"] }]] } });
 */
import { WORD_JOINER, toEditorialSegments } from "./editorial.mjs";

const SKIP_TAGS = new Set(["pre", "code", "svg", "script", "style", "textarea", "kbd", "samp", "math"]);
const TARGET_CONTAINERS = new Set(["p", "li", "td", "th", "blockquote", "dd", "dt", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6"]);

function hasSkipClass(node) {
  const cls = node?.properties?.className;
  if (!cls) return false;
  const list = Array.isArray(cls) ? cls : String(cls).split(/\s+/);
  return list.some((c) => c === "nowrap" || c === "ed-nowrap" || c === "not-prose");
}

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

export default function rehypeEditorial(options = {}) {
  const { protect = [], minTailChars = 4, addClasses = true } = options;

  function transformNode(node, insideTarget) {
    if (!node || typeof node !== "object") return;
    if (node.type === "element") {
      const tag = String(node.tagName || "").toLowerCase();
      if (SKIP_TAGS.has(tag) || hasSkipClass(node)) return;

      const isHeading = /^h[1-6]$/.test(tag);
      const isTarget = insideTarget || TARGET_CONTAINERS.has(tag);

      if (addClasses && TARGET_CONTAINERS.has(tag)) {
        addClass(node, isHeading ? "ed-heading" : "ed-prose");
      }

      if (Array.isArray(node.children)) {
        const nextChildren = [];
        for (let idx = 0; idx < node.children.length; idx++) {
          const child = node.children[idx];
          if (isTarget && child.type === "text" && child.value && /[\u3040-\u30ff\u4e00-\u9fff]/.test(child.value)) {
            const wsMatch = child.value.match(/^(\s*)([\s\S]*?)(\s*)$/);
            const lead = wsMatch ? wsMatch[1] : "";
            const body = wsMatch ? wsMatch[2] : child.value;
            const trail = wsMatch ? wsMatch[3] : "";

            if (!body) {
              nextChildren.push(child);
              continue;
            }

            const segs = toEditorialSegments(body, {
              protect,
              minTailChars: isHeading ? Math.max(5, minTailChars) : minTailChars,
            });

            if (lead) nextChildren.push({ type: "text", value: lead });

            for (let sIdx = 0; sIdx < segs.length; sIdx++) {
              let seg = segs[sIdx];
              if (sIdx === 0 && idx > 0 && node.children[idx - 1].type === "element" && /^[はがをにでとのへやも、。）」』】]/.test(seg)) {
                seg = WORD_JOINER + seg;
              }
              if (!/^\s+$/.test(seg) && sIdx > 0 && !/^\s+$/.test(segs[sIdx - 1])) {
                nextChildren.push({ type: "element", tagName: "wbr", properties: {}, children: [] });
              }
              nextChildren.push({ type: "text", value: seg });
            }

            if (trail) nextChildren.push({ type: "text", value: trail });
          } else {
            transformNode(child, isTarget);
            nextChildren.push(child);
          }
        }
        node.children = nextChildren;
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
