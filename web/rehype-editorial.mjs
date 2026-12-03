/**
 * rehype-editorial.mjs — Universal Rehype Plugin for Astro, Next.js (@next/mdx), Fumadocs & Unified (v2.0)
 *
 * Automatically transforms Japanese & Wao-konshoku HTML AST:
 *   1. Display Headings (`h1`–`h3` when `opticalHeadings: true`): 3-char optical white-area kerning
 *      with screen-reader-safe `role="text" aria-label` + `aria-hidden="true"`, `.ed-latin` / `.ed-caps-optical`
 *      run preservation, and semantic `<wbr>` phrase wrapping.
 *   2. Prose & Containers (`p`, `li`, `td`, `blockquote`, `h4`–`h6`): Minimal indivisible Japanese word units
 *      with `<wbr>`, UAX #14 `\u2060` Word Joiners, responsive sentence-tail anti-widow lock (`minTailChars`),
 *      and Ch 4 & Ch 6 `.ed-latin` / `.ed-caps` / `.ed-tcy` Wao-konshoku isolation.
 *   3. Skips `<pre>`, `<code>`, `<svg>`, `<script>`, `<style>`, and `.nowrap` / `.ed-nowrap` / `.not-prose`.
 */
import { WORD_JOINER, toEditorialSegments, segmentJapaneseWords } from "./editorial.mjs";
import { solveOpticalKerning, groupOpticalRuns } from "./optical-kerning.mjs";

const SKIP_TAGS = new Set(["pre", "code", "svg", "script", "style", "textarea", "kbd", "samp", "math"]);
const TARGET_CONTAINERS = new Set(["p", "li", "td", "th", "blockquote", "dd", "dt", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6"]);
const OPTICAL_HEADING_SIZES = { h1: 36, h2: 28, h3: 22 };
const WAO_SPLIT_RE = /([A-Z]{2,}(?:[0-9.\-]*[A-Z0-9])?|[A-Za-z][A-Za-z0-9.+#\-_]*(?:\s+[A-Za-z][A-Za-z0-9.+#\-_]*)*|[0-9]{1,3}(?:\.[0-9]+)?%?)/g;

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

function segmentToHastNodes(seg, { direction = "horizontal", waoIsolate = true } = {}) {
  if (!waoIsolate) return [{ type: "text", value: seg }];
  const parts = seg.split(WAO_SPLIT_RE);
  if (parts.length === 1) return [{ type: "text", value: seg }];
  const nodes = [];
  for (const p of parts) {
    if (!p) continue;
    if (direction === "vertical" && /^[A-Z0-9]{2,3}$/.test(p)) {
      nodes.push({ type: "element", tagName: "span", properties: { className: ["ed-tcy"] }, children: [{ type: "text", value: p }] });
    } else if (/^[A-Z]{2,}/.test(p)) {
      nodes.push({ type: "element", tagName: "span", properties: { className: ["ed-caps"] }, children: [{ type: "text", value: p }] });
    } else if (/[a-z]/.test(p)) {
      nodes.push({ type: "element", tagName: "span", properties: { className: ["ed-latin"] }, children: [{ type: "text", value: p }] });
    } else {
      nodes.push({ type: "text", value: p });
    }
  }
  return nodes;
}

function buildOpticalHeadingHast(text, tag, options) {
  const {
    direction = "horizontal",
    darkMode = false,
    tone = "neutral",
    protect = [],
    minTailChars = 5,
  } = options;
  const fontSizePx = OPTICAL_HEADING_SIZES[tag] || 28;
  const wordSegs = segmentJapaneseWords(text, { protect, minTailChars });
  const kerned = solveOpticalKerning(text, {
    direction,
    fontSizePx,
    fontWeight: 600,
    darkMode,
    tone,
  });

  const wbrIndices = new Set();
  let acc = 0;
  for (let w = 0; w < wordSegs.length - 1; w++) {
    acc += Array.from(wordSegs[w]).length;
    wbrIndices.add(acc);
  }

  const runs = groupOpticalRuns(kerned, wbrIndices, { direction });
  const innerChildren = runs.map((r) => {
    if (r.type === "wbr") {
      return { type: "element", tagName: "wbr", properties: {}, children: [] };
    }
    if (r.type === "tcy") {
      return { type: "element", tagName: "span", properties: { className: ["ed-tcy"] }, children: [{ type: "text", value: r.text }] };
    }
    if (r.type === "latin") {
      return { type: "element", tagName: "span", properties: { className: ["ed-latin"] }, children: [{ type: "text", value: r.text }] };
    }
    if (r.type === "caps") {
      return {
        type: "element",
        tagName: "span",
        properties: { className: ["ed-caps-optical"] },
        children: r.chars.map((c) =>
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
    return r.trackingEm !== 0
      ? {
          type: "element",
          tagName: "span",
          properties: { style: `letter-spacing:${r.trackingEm}em` },
          children: [{ type: "text", value: r.char }],
        }
      : { type: "text", value: r.char };
  });

  return {
    type: "element",
    tagName: "span",
    properties: { className: ["ed-optical"], role: "text", "aria-label": text },
    children: [
      {
        type: "element",
        tagName: "span",
        properties: { "aria-hidden": "true" },
        children: innerChildren,
      },
    ],
  };
}

export default function rehypeEditorial(options = {}) {
  const {
    protect = [],
    minTailChars = 4,
    addClasses = true,
    waoIsolate = true,
    opticalHeadings = true,
    direction = "horizontal",
    tone,
    darkMode = false,
  } = options;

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
        if (typeof tone === "string") {
          node.properties["data-ed-tone"] = tone;
        }
      }

      // Single-text-node h1–h3 -> full 1-char optical kerning with aria-label protection
      if (
        isOpticalTarget &&
        Array.isArray(node.children) &&
        node.children.length === 1 &&
        node.children[0].type === "text" &&
        node.children[0].value &&
        /[\u3040-\u30ff\u4e00-\u9fff]/.test(node.children[0].value)
      ) {
        const raw = node.children[0].value.trim();
        if (raw) {
          node.children = [
            buildOpticalHeadingHast(raw, tag, {
              direction,
              darkMode,
              tone,
              protect,
              minTailChars: Math.max(5, minTailChars),
            }),
          ];
          return;
        }
      }

      if (Array.isArray(node.children)) {
        const nextChildren = [];
        for (let idx = 0; idx < node.children.length; idx++) {
          const child = node.children[idx];
          if (isTarget && child.type === "text" && child.value && (/[\u3040-\u30ff\u4e00-\u9fff]/.test(child.value) || (waoIsolate && /[A-Za-z]/.test(child.value)))) {
            const wsMatch = child.value.match(/^(\s*)([\s\S]*?)(\s*)$/);
            const lead = wsMatch ? wsMatch[1] : "";
            const body = wsMatch ? wsMatch[2] : child.value;
            const trail = wsMatch ? wsMatch[3] : "";

            if (!body) {
              nextChildren.push(child);
              continue;
            }

            const hasJp = /[\u3040-\u30ff\u4e00-\u9fff]/.test(body);
            const segs = hasJp
              ? toEditorialSegments(body, {
                  protect,
                  minTailChars: isHeading ? Math.max(5, minTailChars) : minTailChars,
                })
              : [body];

            if (lead) nextChildren.push({ type: "text", value: lead });

            for (let sIdx = 0; sIdx < segs.length; sIdx++) {
              let seg = segs[sIdx];
              if (sIdx === 0 && idx > 0 && node.children[idx - 1].type === "element" && /^[はがをにでとのへやも、。）」』】]/.test(seg)) {
                seg = WORD_JOINER + seg;
              }
              if (!/^\s+$/.test(seg) && sIdx > 0 && !/^\s+$/.test(segs[sIdx - 1])) {
                nextChildren.push({ type: "element", tagName: "wbr", properties: {}, children: [] });
              }
              nextChildren.push(...segmentToHastNodes(seg, { direction, waoIsolate }));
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
