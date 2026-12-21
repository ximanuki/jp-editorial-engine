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

test("emphasis is visible: em gets sesame dots (圏点), never a bare font-style: normal", () => {
  const body = ruleBody(WEB, ".ed-prose em,\n.ed-lead em,");
  assert.match(body, /font-style:\s*normal/);
  assert.match(body, /text-emphasis:\s*var\(--ed-em-mark,\s*filled sesame\)/);
  assert.match(body, /-webkit-text-emphasis:/, "Safari still needs the prefixed property");
  assert.match(body, /text-emphasis-position:\s*over right/);
  assert.ok(WEB.includes('[data-ed-em="bold"] em'), "bold alternative available");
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

test("body text keeps one texture: no viewport-dependent palt, no dark-mode tracking change by default", () => {
  assert.doesNotMatch(WEB, /max-width:\s*639px/, "no mobile-only palt switch");
  const prose = ruleBody(WEB, ".ed-prose,\n.ed-container p,");
  assert.doesNotMatch(prose, /var\(--ed-irradiation-offset\)/);
  assert.match(prose, /--ed-prose-irradiation-offset, 0em/);
  assert.ok(WEB.includes(":where([data-ed-palt], .ed-palt)"), "palt body text is still available as an opt-in");
});
