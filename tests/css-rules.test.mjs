import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const WEB = fs.readFileSync(new URL("../assets/editorial-web.css", import.meta.url), "utf8");
const PRINT = fs.readFileSync(new URL("../assets/editorial-hakogumi.css", import.meta.url), "utf8");

function ruleBody(css, selectorStart) {
  const i = css.indexOf(selectorStart);
  assert.ok(i >= 0, `missing rule ${selectorStart}`);
  return css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
}

test("emphasis: em is upright and gets sesame dots (圏点) where the preset sets them, headings none", () => {
  const body = ruleBody(WEB, ".ed-prose em,\n.ed-lead em,");
  assert.match(body, /font-style:\s*normal/);
  // Asked for, then what `settleEmphasisMarks` found, then the preset; without a preset the dots are set
  assert.match(body, /text-emphasis:\s*var\(--ed-em-mark, var\(--ed-em-fits, var\(--ed-em-auto, filled sesame\)\)\)/);
  assert.match(body, /-webkit-text-emphasis:/, "Safari still needs the prefixed property");
  assert.match(body, /text-emphasis-position:\s*over right/);
  assert.ok(WEB.includes('[data-ed-em="bold"] em'), "bold alternative available");
  // Safari draws them next to the line before with some fonts: none until the script has looked
  const safari = WEB.slice(WEB.indexOf("@supports (hanging-punctuation: first)", WEB.indexOf(".ed-prose em,")));
  assert.match(safari, /^[^}]*\.ed-prose em,[^}]*text-emphasis: var\(--ed-em-mark, var\(--ed-em-fits, none\)\)/);
  // Headings listen to a variable of their own, so `--ed-em-mark` on `:root` leaves them alone
  const heading = ":is(h1, h2, h3, h4, h5, h6, .ed-heading, .ed-optical) em {";
  for (const css of [WEB, PRINT]) assert.match(ruleBody(css, heading), /text-emphasis: var\(--ed-heading-em-mark, none\)/);
  const printEm = ruleBody(PRINT, "em {");
  assert.match(printEm, /text-emphasis:\s*var\(--ed-em-mark,\s*filled sesame\)/);
  assert.doesNotMatch(printEm, /color:/, "print em is no longer only a grey colour");
});

test("ruby: half-size, untracked, kept inside the leading", () => {
  const rt = ruleBody(WEB, ".ed-prose rt,");
  assert.match(rt, /font-size:\s*0\.5em/);
  assert.match(rt, /letter-spacing:\s*0/);
  assert.match(rt, /line-height:\s*0/);
  assert.match(rt, /text-box:\s*trim-both cap alphabetic/);
  assert.match(ruleBody(WEB, ".ed-prose ruby,"), /ruby-position:\s*over/);
});

test("body text: no viewport-dependent palt; dark backgrounds open it like leads, headings and .ed-caps", () => {
  assert.doesNotMatch(WEB, /max-width:\s*639px/, "no mobile-only palt switch");
  const prose = ruleBody(WEB, ".ed-prose,\n.ed-container p,");
  assert.match(prose, /letter-spacing:[^;]*\+ var\(--ed-irradiation-offset\)/, "same variable as .ed-caps, .ed-lead, .ed-heading");
  assert.doesNotMatch(WEB, /--ed-prose-irradiation-offset/, "no second switch that .ed-caps would not follow");
  assert.ok(WEB.includes(":where([data-ed-palt], .ed-palt)"), "palt body text is still available as an opt-in");
});

test("fallbacks are gated on the missing feature, so browsers with native support are unaffected", () => {
  assert.match(WEB, /@supports not \(text-spacing-trim: trim-start\)\s*\{\s*\.ed-pt\s*\{\s*font-feature-settings:\s*"halt" 1/);
  assert.match(WEB, /\.ed-vertical \.ed-pt\s*\{\s*font-feature-settings:\s*"vert" 1, "vhal" 1/);
  // Autospace is set explicitly at the marked sides and the browser's own is turned off only where marks exist
  assert.match(ruleBody(WEB, ".ed-as-s {"), /margin-inline-start:\s*0\.125em/);
  assert.match(WEB, /:has\(\.ed-as-s, \.ed-as-e\)\s*\{\s*text-autospace:\s*no-autospace/);
  // Headings carry the marks too (`h4`–`h6` in rehype, `optical={false}` in React): without this the space doubles
  const off = WEB.match(/\n:is\(([^{]*)\):has\(\.ed-as-s, \.ed-as-e\)/)[1];
  assert.match(off, /\.ed-heading/);
  assert.match(off, /\.ed-container :is\(h1, h2, h3, h4, h5, h6\)/);
  assert.doesNotMatch(ruleBody(WEB, ".ed-pt {"), /margin/);
});

test("hanging punctuation is documented as Safari-only wherever a preset promises it", () => {
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const skill = fs.readFileSync(new URL("../SKILL.md", import.meta.url), "utf8");
  assert.ok(!/（ぶら下げ） \|/.test(readme), "README must not promise hanging without saying it is Safari-only");
  assert.ok(readme.includes("ぶら下げは Safari のみ"));
  assert.ok(!/\| `allow-end` \|/.test(skill) && skill.includes("`allow-end` (Safari only)"));
  assert.ok(!/\d+–\d+ch`/.test(readme + skill), "measures are given in full-width characters, not ch");
});

test("print: every block takes whole 15.6pt lines, so the grid survives page breaks", () => {
  const LINE = 15.6;
  const A4 = 841.89;
  const toPt = (v) => (v.endsWith("mm") ? (parseFloat(v) * 72) / 25.4 : parseFloat(v));
  for (const [sel, lines] of [["@page {", 48], ["@page :first {", 47]]) {
    const m = ruleBody(PRINT, sel).match(/margin:\s*([^;]+);/);
    const [top, , bottom] = m[1].trim().split(/\s+/).map(toPt);
    const text = A4 - top - bottom;
    assert.ok(Math.abs(text - lines * LINE) < 0.05, `${sel} text area ${text.toFixed(2)}pt is not ${lines} lines`);
  }
  // Headings: padding above + one line + margin below is a whole number of lines.
  for (const h of ["h1 {", "h2 {", "h3 {"]) {
    const b = ruleBody(PRINT, h + "\n    font-size");
    const pad = parseFloat(b.match(/padding-block-start:\s*([\d.]+)pt/)[1]);
    const mar = parseFloat(b.match(/margin-block-end:\s*([\d.]+)pt/)[1]);
    assert.match(b, /line-height:\s*15\.6pt/);
    const total = pad + LINE + mar;
    assert.ok(Math.abs(total / LINE - Math.round(total / LINE)) < 1e-6, `${h} takes ${total}pt`);
  }
  // Lists add one blank line above and below; tables, code and figures are padded by hakogumi-grid.js.
  assert.match(ruleBody(PRINT, "ul, ol {"), /padding-block:\s*15\.6pt/);
  const js = fs.readFileSync(new URL("../assets/hakogumi-grid.js", import.meta.url), "utf8");
  assert.match(js, /table, pre, figure, img/);
  assert.match(PRINT, /h1, h2, h3, h4 \{\s*break-after:\s*avoid/);
});

test("tatechuyoko: the browser may use the font's half-width figures", () => {
  // `"hwid" 0` made Chromium squeeze two figures to 0.6em in fonts that have half-width forms (Hiragino Mincho ProN)
  for (const file of ["editorial-web.css", "editorial-hakogumi.css"]) {
    const css = fs.readFileSync(new URL(`../assets/${file}`, import.meta.url), "utf8");
    assert.match(css, /\.ed-tcy \{[^}]*font-feature-settings: "tnum" 1;/, file);
    assert.ok(!css.includes('"hwid" 0'), file);
  }
});
