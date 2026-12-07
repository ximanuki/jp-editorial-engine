/**
 * rehype-editorial.mjs — Universal Rehype Plugin for Astro, Next.js (@next/mdx), Fumadocs & Unified (v3.1)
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
import { WORD_JOINER, toEditorialSegments, segmentJapaneseWords } from "./editorial.mjs";
import {
  solveOpticalKerning,
  groupOpticalRuns,
  normalizeJapaneseKana,
  splitGraphemes,
  tokenizeOpticalUnits,
} from "./optical-kerning.mjs";
import {
  tokenizeWaoSegment,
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
const TARGET_CONTAINERS = new Set(["p", "li", "td", "th", "blockquote", "dd", "dt", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6"]);
const OPTICAL_HEADING_SIZES = { h1: 36, h2: 28, h3: 22 };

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

function segmentToHastNodes(seg, { direction = "horizontal", waoIsolate = true, tcy = true } = {}) {
  if (!waoIsolate) return [{ type: "text", value: seg }];
  const tokens = tokenizeWaoSegment(seg, { direction, tcy });
  if (tokens.length === 1 && tokens[0].type === "text") return [{ type: "text", value: seg }];
  return tokens.map((tok) => {
    if (tok.type === "tcy") {
      return { type: "element", tagName: "span", properties: { className: ["ed-tcy"] }, children: [{ type: "text", value: tok.value }] };
    }
    if (tok.type === "latin") {
      return { type: "element", tagName: "span", properties: { className: ["ed-latin"] }, children: [{ type: "text", value: tok.value }] };
    }
    if (tok.type === "caps") {
      return { type: "element", tagName: "span", properties: { className: ["ed-caps"] }, children: [{ type: "text", value: tok.value }] };
    }
    return { type: "text", value: tok.value };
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
  const wordSegs = segmentJapaneseWords(text, { protect, minTailChars });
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
      const cls = r.pureLatin ? ["ed-latin", "ed-latin-pure"] : ["ed-latin"];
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
    tone,
    tracking,
    strength,
    kerningMap,
    darkMode = false,
  } = options;
  const presetDef = getMediumPreset(preset);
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
          node.children = [
            {
              type: "element",
              tagName: "span",
              properties: optProps,
              children: [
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
              ],
            },
          ];
          return;
        }
      }

      if (Array.isArray(node.children)) {
        const nextChildren = [];
        for (let idx = 0; idx < node.children.length; idx++) {
          const child = node.children[idx];
          const needsTransform =
            isTarget &&
            child.type === "text" &&
            child.value &&
            (/[\u3040-\u30ff\u4e00-\u9fff]/.test(child.value) ||
              (waoIsolate && (/[A-Za-z]/.test(child.value) || (direction === "vertical" && /[0-9%％!?！？]/.test(child.value)))));
          if (needsTransform) {
            const normVal = normalizeJapaneseKana(child.value);
            const wsMatch = normVal.match(/^(\s*)([\s\S]*?)(\s*)$/);
            const lead = wsMatch ? wsMatch[1] : "";
            const body = wsMatch ? wsMatch[2] : normVal;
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
              nextChildren.push(...segmentToHastNodes(seg, { direction, waoIsolate, tcy }));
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
