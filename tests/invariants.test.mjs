// Regression tests for the engine invariants that must never be broken.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { formatEditorialHtml, formatOpticalHeadingHtml } from "../web/editorial.mjs";
import { solveOpticalKerning, classifyChar } from "../web/optical-kerning.mjs";

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("the kerning solvers compare no glyph against a literal character", () => {
  const modelSrc = stripComments(read("../web/core/optical-model.mjs"));
  const glueSrc = read("../web/optical-kerning.mjs");
  const glueSolvers = stripComments(glueSrc.slice(glueSrc.indexOf("// 3. Canvas Glue")));
  for (const [label, src] of [["optical-model.mjs", modelSrc], ["optical-kerning.mjs", glueSolvers]]) {
    const literalCompare = src.match(/[=!]==?\s*"[^\x00-\x7F]{1,3}"|"[^\x00-\x7F]{1,3}"\s*[=!]==?/g) || [];
    assert.deepEqual(literalCompare, [], `${label} compares literal non-ASCII`);
    const pairTable = src.match(/new (Map|Set)\(\s*\[?\s*\[?\s*"[^\x00-\x7F]/g) || [];
    assert.deepEqual(pairTable, [], `${label} builds non-ASCII pair table`);
  }
});

test("the horizontal solver takes no decision from a character class", () => {
  const src = read("../web/core/optical-model.mjs");
  const start = src.indexOf("export function solveOpticalGaps");
  const end = src.indexOf("export function measureReferenceRhythm");
  const body = stripComments(src.slice(start, end));
  for (const word of ["small_kana", "punct_", "chouon", "hiragana", "katakana", "kanji"]) {
    assert.ok(!body.includes(word), `solveOpticalGaps mentions ${word}`);
  }
});

test("the pause of an edge-set glyph is read from its metrics, never from its text or class", () => {
  const src = read("../web/core/optical-model.mjs");
  const start = src.indexOf("export function measureEdgePause");
  const end = src.indexOf("export function solveOpticalGaps");
  assert.ok(start > 0 && end > start);
  const body = stripComments(src.slice(start, end));
  assert.ok(!/[^\x00-\x7F]/.test(body), "measureEdgePause holds a non-ASCII literal");
  for (const word of ["classifyChar", "kind", "charCode", "codePoint", "punct", "RegExp", ".test(", ".match("]) {
    assert.ok(!body.includes(word), `measureEdgePause mentions ${word}`);
  }
  // ...and the solver reads that pause only as numbers carried by the sides
  const solver = stripComments(src.slice(end, src.indexOf("export function measureReferenceRhythm")));
  assert.ok(!/[^\x00-\x7F]/.test(solver), "solveOpticalGaps holds a non-ASCII literal");
  for (const word of ["classifyChar", ".kind", ".char", "charCode", "codePoint"]) {
    assert.ok(!solver.includes(word), `solveOpticalGaps mentions ${word}`);
  }
});

test("the entire optical-model.mjs module is pure math: ASCII only (comments included), no character class, no DOM", () => {
  const full = read("../web/core/optical-model.mjs");
  // Comments are NOT stripped: the entire pure-math module holds zero non-ASCII bytes
  const nonAscii = full.match(/[^\x00-\x7F]/g) || [];
  assert.deepEqual(nonAscii, []);
  const start = full.indexOf("export function solveOpticalGaps");
  const region = full.slice(start);
  for (const name of ["measureSameRowGap", "measureInkClearance", "measureEuclidStop", "buildOpticalSide", "solveOpticalLine"]) {
    assert.ok(region.includes(`export function ${name}(`), `${name} is not part of the pure model`);
  }
  for (const word of ["small_kana", "punct_", "chouon", "hiragana", "katakana", "kanji", "classifyChar", ".kind", ".char", "charCode", "codePoint", "RegExp", ".test(", ".match("]) {
    assert.ok(!region.includes(word), `the pure model mentions ${word}`);
  }
  for (const api of ["document", "window.", "getContext", "measureText", "getImageData", "getComputedStyle"]) {
    assert.ok(!full.includes(api), `optical-model.mjs uses ${api}`);
  }
});

test("prose formatting never measures on a canvas", () => {
  const src = stripComments(read("../web/editorial.mjs"));
  for (const api of ["getContext", "measureText", "getImageData", "createElement(\"canvas\")", "OffscreenCanvas"]) {
    assert.ok(!src.includes(api), `editorial.mjs uses ${api}`);
  }
  // ...and it runs where no DOM exists at all
  assert.equal(typeof document, "undefined");
  const html = formatEditorialHtml("Next.js 15やTypeScriptで構築された現代のWebアプリケーション。");
  assert.ok(html.includes("Next.js"));
});

test("a Latin run stays one unbroken span (GPOS kern and ligatures survive)", () => {
  for (const [text, run] of [
    ["生成AI時代のEditorial Designと品質基準", "Editorial Design"],
    ["空間オーディオとAcoustic Craftの現在地", "Acoustic Craft"],
    ["新しいofficeとWAVEの話", "office"],
    ["TypographyをNext.js 15で", "Typography"],
  ]) {
    const html = formatOpticalHeadingHtml(text, { fontSizePx: 48, fontWeight: 600 });
    const visual = html;
    assert.ok(!html.includes("ed-sr-only"), "default heading markup carries the text once");
    const spans = [...visual.matchAll(/<span class="ed-latin[^"]*" data-ed-u[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.ok(spans.some((t) => t.replace(/ /g, " ") === run), `${run} not found as one span in ${JSON.stringify(spans)}`);
  }
});

test("heading markup escapes user input", () => {
  const html = formatOpticalHeadingHtml('<img src=x onerror=alert(1)>と"引用"', { fontSizePx: 48 });
  assert.ok(!html.includes("<img"));
  assert.ok(!/onerror=alert\(1\)>/.test(html.replace(/&gt;/g, "")) || !html.includes("<img"));
});

test("without pixels the solver moves no pair by its character", () => {
  const a = solveOpticalKerning("ちょっと待って、Next.js 15", { preferCanvas: false });
  assert.ok(a.every((n) => n.trackingEm === 0 && n.measured === false));
  // The only offset is the context offset, identical for every Japanese pair of the line
  const dark = solveOpticalKerning("ちょっとカッコいい", { preferCanvas: false, darkMode: true, fontSizePx: 48 });
  const values = new Set(dark.slice(0, -1).map((n) => n.trackingEm));
  assert.equal(values.size, 1);
});

test("classifyChar still labels the units for tokenizing", () => {
  assert.equal(classifyChar("国"), "kanji");
  assert.equal(classifyChar("あ"), "hiragana");
  assert.equal(classifyChar("、"), "punct_close");
});
