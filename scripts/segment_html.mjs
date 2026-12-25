#!/usr/bin/env node
/**
 * segment_html.mjs — run the web engine's body formatter (`formatEditorialHtml`) on an HTML fragment.
 *
 * The PDF pipeline (scripts/word_segmenter.py → build_pdf.py) calls this so print and web share one segmenter,
 * one set of JLREQ kinsoku rules and one markup (no U+2060; glue, punctuation-trim and 和欧アキ markers).
 *
 *   node scripts/segment_html.mjs < in.html > out.html
 *   node scripts/segment_html.mjs in.html -o out.html --protect 固有名詞 --no-wao
 *   node scripts/segment_html.mjs --mode headings < in.html   # h1–h3 plain-text headings -> optical heading markup
 *   node scripts/segment_html.mjs --soft-breaks < in.html     # also emit the `word`-level soft folds (<wbr data-ed-soft>)
 */
import fs from "node:fs";
import { formatEditorialHtml, formatOpticalHeadingHtml } from "../web/editorial.mjs";

const argv = process.argv.slice(2);
let input = "-";
let output = "-";
let mode = "body";
const protect = [];
// Print stays at the phrase level (改行の3段): the PDF build fits lines itself, so the soft folds of the `word` level
// are left out unless asked for with --soft-breaks.
// So are the folds inside a long URL: a printed page has no script to weigh them against its other breaks.
const opts = { softBreaks: false, linkBreaks: false };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "-o" || a === "--output") output = argv[++i];
  else if (a === "--protect") {
    while (argv[i + 1] && !argv[i + 1].startsWith("-")) protect.push(argv[++i]);
  } else if (a === "--no-wao") opts.waoIsolate = false;
  else if (a === "--vertical") opts.direction = "vertical";
  else if (a === "--min-tail") opts.minTailChars = parseInt(argv[++i], 10);
  else if (a === "--mode") mode = argv[++i];
  else if (a === "--sr-only") opts.a11yLayer = "sr-only";
  else if (a === "--soft-breaks") opts.softBreaks = true;
  else input = a;
}
const src = input === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(input, "utf8");
const unescape = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const out =
  mode === "headings"
    ? // Same scope as the former Python helper: h1–h3 whose content is plain text; prekern_html.mjs solves them later.
      src.replace(/<(h[1-3])(\s[^>]*)?>([^<]*?)<\/\1>/gi, (m, tag, attrs = "", inner) => {
        const text = unescape(inner).trim();
        if (!text) return m;
        const sizes = { h1: 18, h2: 15, h3: 13 };
        const html = formatOpticalHeadingHtml(text, { ...opts, protect, fontSizePx: sizes[tag.toLowerCase()] || 15 });
        // `role="text"` is for Safari's reading of a web page; the PDF headings go without it
        return `<${tag}${attrs}>${html.replace('<span class="ed-optical" role="text"', '<span class="ed-optical"')}</${tag}>`;
      })
    : formatEditorialHtml(src, { ...opts, protect });
if (output === "-") process.stdout.write(out);
else fs.writeFileSync(output, out);
