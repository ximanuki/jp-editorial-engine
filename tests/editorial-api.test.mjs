// Regression tests for HTML/Lead/Rehype API parity, `tcy` control, entity safety, feature parsing, and barrel exports.
import test from "node:test";
import assert from "node:assert/strict";
import * as editorial from "../web/editorial.mjs";
import * as optical from "../web/optical-kerning.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";

const {
  formatEditorialHtml,
  formatOpticalHeadingHtml,
  formatEditorialLeadHtml,
  solveOpticalKerning,
  groupOpticalRuns,
  isFontFeatureEnabled,
} = editorial;

function collectText(node) {
  if (!node) return "";
  if (node.type === "text") return node.value || "";
  if (Array.isArray(node.children)) return node.children.map(collectText).join("");
  return "";
}

function findElements(node, predicate, out = []) {
  if (!node) return out;
  if (node.type === "element" && predicate(node)) out.push(node);
  if (Array.isArray(node.children)) {
    for (const ch of node.children) findElements(ch, predicate, out);
  }
  return out;
}

test("isFontFeatureEnabled distinguishes enabled vs explicitly disabled OpenType tags", () => {
  assert.equal(isFontFeatureEnabled('"palt" 1, "kern" 0', "palt"), true);
  assert.equal(isFontFeatureEnabled('"palt" 1, "kern" 0', "kern"), false);
  assert.equal(isFontFeatureEnabled('"palt" 0', "palt"), false);
  assert.equal(isFontFeatureEnabled('"palt" off', "palt"), false);
  assert.equal(isFontFeatureEnabled("'palt' on", "palt"), true);
  assert.equal(isFontFeatureEnabled('"palt"', "palt"), true);
  assert.equal(isFontFeatureEnabled('"palt" 1, "palt" 0', "palt"), false);
  assert.equal(isFontFeatureEnabled("normal", "palt"), false);
  assert.equal(isFontFeatureEnabled("", "palt"), false);
});

test("formatEditorialHtml ignores out-of-range numeric HTML entities instead of throwing RangeError", () => {
  const html = formatEditorialHtml("安全な&#99999999;および&#x110000;と正当な&#65;&#x42;");
  const stripped = html.replace(/<[^>]+>/g, "");
  assert.ok(stripped.includes("AB"), stripped);
  assert.ok(stripped.includes("&amp;#99999999;"), stripped);
  assert.ok(stripped.includes("&amp;#x110000;"), stripped);
});

test("formatEditorialLeadHtml handles multi-word ALL CAPS phrases without rendering undefined", () => {
  // With darkMode=true the contextual tracking offset is +0.018em (>= 0.014em threshold),
  // exercising the grouped-runs branch even under Node SSR without a canvas.
  const html = formatEditorialLeadHtml("あいうWAVE HIGHの設計", {
    darkMode: true,
    fontSizePx: 20,
    protect: ["あいうWAVE HIGH"],
  });
  assert.ok(!html.includes("undefined"), `unexpected undefined in: ${html}`);
  assert.ok(html.includes('<span class="ed-caps-phrase">WAVE HIGH</span>'), `missing caps_phrase span in: ${html}`);
});

test("tcy: false disables .ed-tcy across HTML, heading, lead, SSR solver, and groupOpticalRuns", () => {
  const sample = "12月4日・AI会議!?100%中50%";

  const proseOn = formatEditorialHtml(sample, { direction: "vertical", tcy: true });
  const proseOff = formatEditorialHtml(sample, { direction: "vertical", tcy: false });
  assert.ok(proseOn.includes('class="ed-tcy"'));
  assert.ok(!proseOff.includes('class="ed-tcy"'));

  const headOn = formatOpticalHeadingHtml(sample, { direction: "vertical", tcy: true });
  const headOff = formatOpticalHeadingHtml(sample, { direction: "vertical", tcy: false });
  assert.ok(headOn.includes('class="ed-tcy"'));
  assert.ok(!headOn.includes('data-ed-tcy="false"'));
  assert.ok(!headOff.includes('class="ed-tcy"'));
  assert.ok(headOff.includes('data-ed-tcy="false"'));

  const leadOff = formatEditorialLeadHtml("12月のかな組版", { direction: "vertical", tcy: false, darkMode: true });
  assert.ok(!leadOff.includes('class="ed-tcy"'));

  const nodesOff = solveOpticalKerning("12月AI", { direction: "vertical", tcy: false, preferCanvas: false });
  assert.ok(nodesOff.every((n) => n.kind !== "tcy"));

  const runsOff = groupOpticalRuns(nodesOff, new Set(), { direction: "vertical", tcy: false });
  assert.ok(runsOff.every((r) => r.type !== "tcy"));
});

test("rehypeEditorial matches editorial.mjs for 4-digit years, vertical TCY, %, !?, and tcy: false", () => {
  const makeTree = () => ({
    type: "root",
    children: [
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "2026年" },
          { type: "element", tagName: "strong", properties: {}, children: [{ type: "text", value: "12" }] },
          { type: "text", value: "月・AI導入率85%の衝撃!?" },
        ],
      },
      {
        type: "element",
        tagName: "h2",
        properties: {},
        children: [{ type: "text", value: "12月のAI設計" }],
      },
    ],
  });

  const treeOn = makeTree();
  rehypeEditorial({ direction: "vertical", tcy: true })(treeOn);
  const pOn = treeOn.children[0];
  const tcyTexts = findElements(pOn, (el) => el.properties?.className?.includes("ed-tcy")).map(collectText);
  const latTexts = findElements(pOn, (el) => el.properties?.className?.includes("ed-latin")).map(collectText);
  assert.deepEqual(tcyTexts, ["12", "AI", "85", "%", "!?"]);
  // 2026 must remain one 4-digit sideways Latin run (never split into "202" + "6")
  assert.deepEqual(latTexts, ["2026"]);

  const treeOff = makeTree();
  rehypeEditorial({ direction: "vertical", tcy: false })(treeOff);
  assert.equal(findElements(treeOff, (el) => el.properties?.className?.includes("ed-tcy")).length, 0);
  const optSpan = findElements(treeOff.children[1], (el) => el.properties?.className?.includes("ed-optical"))[0];
  assert.equal(optSpan?.properties?.["data-ed-tcy"], "false");
});

test("editorial.mjs re-exports the pure-math optical contour API surface", () => {
  for (const name of [
    "isFontFeatureEnabled",
    "measureSameRowGap",
    "measureInkClearance",
    "measureEuclidStop",
    "buildOpticalSide",
    "solveOpticalLine",
    "measureOpticalLineGeometry",
  ]) {
    assert.equal(typeof editorial[name], "function", `editorial.mjs missing ${name}`);
    assert.equal(editorial[name], optical[name], `editorial.mjs.${name} mismatch`);
  }
});

test("solveOpticalLine keeps distinct memoized references for default vs overridden models", () => {
  const flatWhite = new Float64Array(40).fill(0.08);
  const makeSide = () => ({
    white: flatWhite,
    empty: false,
    adv: 1,
    bearing: 0.08,
    fallback: 0.08,
    inkW: 0.84,
    inkH: 0.84,
    silArea: 0.7,
    inkArea: 0.3,
    inkCenter: 0.5,
    centroid: 0.5,
  });
  const refProf = [{ script: "cjk", body: true, lead: makeSide(), trail: makeSide() }];
  const geom = { profiles: [refProf[0], refProf[0]], referenceProfiles: refProf, stepEm: 1 / 40 };

  const a = optical.solveOpticalLine(geom);
  const b = optical.solveOpticalLine(geom, {});
  assert.equal(a.reference, b.reference);

  const c = optical.solveOpticalLine(geom, { model: { depthEm: 0.25 } });
  assert.notEqual(c.reference, a.reference);
});

test("resolveOpticalStrength handles presets, numeric clamping, and fallbacks", () => {
  assert.equal(editorial.resolveOpticalStrength("book"), 0.55);
  assert.equal(editorial.resolveOpticalStrength("editorial"), 0.8);
  assert.equal(editorial.resolveOpticalStrength("display"), 1.0);
  assert.equal(editorial.resolveOpticalStrength("poster"), 1.0);
  assert.equal(editorial.resolveOpticalStrength("0.65"), 0.65);
  assert.equal(editorial.resolveOpticalStrength(1.5), 1);
  assert.equal(editorial.resolveOpticalStrength(-0.2), 0);
  assert.equal(editorial.resolveOpticalStrength("invalid", 0.75), 0.75);
  assert.equal(editorial.resolveOpticalStrength(undefined, 1), 1);
});

test("formatOpticalHeadingHtml supports strength attribute and hydration-safe kerningMap", () => {
  const withStrength = formatOpticalHeadingHtml("思考を止めない", { strength: "editorial" });
  assert.ok(withStrength.includes('data-ed-strength="editorial"'));
  assert.ok(!withStrength.includes('data-ed-hydrated="prekern-map"'));

  const text = "生成AI時代";
  // Units: ["生", "成", "AI", "時", "代"] (length 5)
  const map = { [text]: [0.012, -0.025, 0.031, 0, 0] };
  const prekerned = formatOpticalHeadingHtml(text, { kerningMap: map });
  assert.ok(prekerned.includes('data-ed-hydrated="prekern-map"'));
  assert.ok(prekerned.includes("letter-spacing:0.012em"));
  assert.ok(prekerned.includes("letter-spacing:-0.025em"));
  assert.ok(prekerned.includes("--ed-wao-right:0.031em"));

  // Mismatched map length must NOT stamp data-ed-hydrated="prekern-map"
  const stale = formatOpticalHeadingHtml(text, { kerningMap: { [text]: [0.01] } });
  assert.ok(!stale.includes('data-ed-hydrated="prekern-map"'));
});

test("ruby readings (<rt>/<rp>) are untouched by HTML and Rehype formatters", () => {
  const html = formatEditorialHtml("<p><ruby>組版<rp>(</rp><rt>くみはんNext</rt><rp>)</rp></ruby>の基礎</p>");
  assert.ok(html.includes("<rt>くみはんNext</rt>"), html);
  assert.ok(html.includes("<rp>(</rp>"), html);

  const tree = {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "h2",
        properties: {},
        children: [
          {
            type: "element",
            tagName: "ruby",
            properties: {},
            children: [
              { type: "text", value: "組版" },
              { type: "element", tagName: "rt", properties: {}, children: [{ type: "text", value: "くみはん" }] },
            ],
          },
          { type: "text", value: "の設計" },
        ],
      },
    ],
  };
  const legacyTree = structuredClone(tree);
  rehypeEditorial({})(tree);
  // Single-layer heading: the text exists once (no hidden duplicate), ruby readings stay outside the base text
  assert.equal(findElements(tree, (el) => el.properties?.className?.includes("ed-sr-only")).length, 0);
  const withoutRt = (n) =>
    n.type === "text" ? n.value || "" : n.tagName === "rt" || n.tagName === "rp" ? "" : (n.children || []).map(withoutRt).join("");
  const optical = findElements(tree, (el) => el.properties?.className?.includes("ed-optical"))[0];
  assert.equal(withoutRt(optical), "組版の設計");
  // Legacy two-layer markup still available
  rehypeEditorial({ a11yLayer: "sr-only" })(legacyTree);
  const sr = findElements(legacyTree, (el) => el.properties?.className?.includes("ed-sr-only"))[0];
  assert.equal(collectText(sr), "組版の設計");
  const rt = findElements(tree, (el) => el.tagName === "rt")[0];
  assert.equal(rt.children.length, 1);
  assert.equal(rt.children[0].value, "くみはん");
});

test("unified vertical 2D solver API is re-exported cleanly", () => {
  assert.equal(typeof editorial.measureVerticalOpticalLineGeometry, "function");
  assert.equal(editorial.measureVerticalOpticalLineGeometry("紙の呼吸"), null);
  assert.equal(editorial.VERTICAL_OPTICAL_MODEL, optical.VERTICAL_OPTICAL_MODEL);
  assert.ok(editorial.VERTICAL_OPTICAL_MODEL.verticalStrengthScale > 0);
});

test("calibrate_fonts loads the reference weight too, so it measures what autoCalibrateWao() measures", async () => {
  const { parseCalibrateArgs, calibrationWeights, googleFontsLinks, probeExpression } = await import("../scripts/calibrate_fonts.mjs");
  const parse = (...a) => parseCalibrateArgs(["node", "calibrate_fonts.mjs", "--jp", "Shippori Mincho", "--en", "Newsreader", "--google-fonts", ...a]);
  const bold = parse("--weight", "700");
  assert.equal(bold.weightMode, "family");
  assert.equal(bold.scaleWeight, 400);
  assert.deepEqual(calibrationWeights(bold), [400, 700]);
  const expr = probeExpression(bold, "file:///wao-calibrate.mjs");
  for (const family of ["Shippori Mincho", "Newsreader"]) {
    assert.ok(googleFontsLinks(bold).includes(`href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700&`), family);
    for (const w of [400, 700]) {
      assert.ok(expr.includes(JSON.stringify(`${w} 16px "${family}"`)), `${family} ${w} awaited`);
    }
  }
  assert.ok(expr.includes('"weightMode":"family","scaleWeight":400'));
  assert.deepEqual(calibrationWeights(parse("--weight", "400")), [400]);
  assert.deepEqual(calibrationWeights(parse("--weight", "700", "--weight-mode", "per-weight")), [700]);
  assert.deepEqual(calibrationWeights(parse("--weight", "700", "--scale-weight", "500")), [500, 700]);
  assert.throws(() => parse("--weight-mode", "bold"), /Invalid --weight-mode/);
});

test("CLI arg parsers handle batch prekern inputs, reject multi-file -o, and accept calibrate --size", async () => {
  const { parsePrekernArgs } = await import("../scripts/prekern_html.mjs");
  const { parseCalibrateArgs } = await import("../scripts/calibrate_fonts.mjs");

  const multi = parsePrekernArgs(["node", "prekern_html.mjs", "a.html", "b.html", "--emit-map", "map.json", "--no-write"]);
  assert.deepEqual(multi.inputs, ["a.html", "b.html"]);
  assert.equal(multi.emitMap, "map.json");
  assert.equal(multi.writeHtml, false);

  assert.throws(
    () => parsePrekernArgs(["node", "prekern_html.mjs", "a.html", "b.html", "-o", "out.html"]),
    /single input/
  );

  const cal = parseCalibrateArgs(["node", "calibrate_fonts.mjs", "--jp", "Shippori Mincho", "--en", "Newsreader", "--weight", "600", "--size", "48", "--json"]);
  assert.equal(cal.size, 48);
  assert.equal(cal.weight, 600);
  assert.equal(cal.json, true);

  const prePreset = parsePrekernArgs(["node", "prekern_html.mjs", "a.html", "--preset", "luxury", "--strength", "book", "--tracking", "0.14em"]);
  assert.equal(prePreset.preset, "luxury");
  assert.equal(prePreset.strength, "book");
  assert.equal(prePreset.tracking, "0.14em");
  assert.throws(
    () => parsePrekernArgs(["node", "prekern_html.mjs", "a.html", "--preset", "nonexistent"]),
    /Unknown --preset/
  );
});

test("resolveSpacingTone and medium presets support wide aki-gumi and agent routing", async () => {
  const presetsMod = await import("../web/core/presets.mjs");
  assert.equal(editorial.resolveSpacingTone("tight"), -0.015);
  assert.equal(editorial.resolveSpacingTone("airy"), 0.028);
  assert.equal(editorial.resolveSpacingTone("relaxed"), 0.065);
  assert.equal(editorial.resolveSpacingTone("spacious"), 0.12);
  assert.equal(editorial.resolveSpacingTone("monumental"), 0.2);
  assert.equal(editorial.resolveSpacingTone(0.16), 0.16);
  assert.equal(editorial.resolveSpacingTone("0.14em"), 0.14);
  assert.equal(editorial.resolveSpacingTone(9), 0.6);
  assert.equal(editorial.resolveSpacingTone(-5), -0.08);
  assert.equal(editorial.resolveOpticalStrength("none"), 0);
  assert.equal(editorial.resolveOpticalStrength("subtle"), 0.35);

  const list = presetsMod.listMediumPresets();
  assert.equal(list.length, 9);
  assert.equal(presetsMod.recommendMediumPreset("京都の老舗旅館のLP").preset.id, "luxury");
  assert.equal(presetsMod.recommendMediumPreset("京都の老舗旅館のティザーLP").preset.id, "luxury");
  assert.equal(presetsMod.recommendMediumPreset("美術館の企画展LP").preset.id, "luxury");
  assert.equal(presetsMod.recommendMediumPreset("B2B SaaSのランディングページ").preset.id, "lp");
  assert.equal(presetsMod.recommendMediumPreset("B2B SaaS landing page").preset.id, "lp");
  assert.equal(presetsMod.recommendMediumPreset("ファッション誌のインタビュー記事").preset.id, "magazine");
  assert.equal(presetsMod.recommendMediumPreset("SaaS admin dashboard").preset.id, "ui");
  assert.equal(presetsMod.recommendMediumPreset("A4 whitepaper PDF").preset.id, "docs");
  assert.equal(presetsMod.recommendMediumPreset("文庫本・縦書きエッセイ").preset.id, "book");
  assert.equal(presetsMod.recommendMediumPreset("映画のタイトルポスター").preset.id, "poster");
  assert.equal(presetsMod.recommendMediumPreset("X visual card pitch deck").preset.id, "slide");
  // Short ASCII tokens (<=2 chars like "lp", "ui") must respect word boundaries
  assert.equal(presetsMod.recommendMediumPreset("help center").preset.id, "editorial");
  assert.equal(presetsMod.recommendMediumPreset("developer guide").preset.id, "editorial");
  assert.equal(presetsMod.recommendMediumPreset("architecture").preset.id, "luxury");
  // Longer matched keyword must not double-count its shorter substring within the same preset
  const lpLanding = presetsMod.recommendMediumPreset("B2B SaaS landing page");
  assert.deepEqual(lpLanding.matchedKeywords, ["landing page"]);

  const resolved = presetsMod.resolveMediumPreset("luxury", { tracking: 0.22 });
  assert.equal(resolved.presetId, "luxury");
  assert.equal(resolved.strength, 0.9);
  assert.equal(resolved.trackingEm, 0.22);

  const css = presetsMod.formatPresetCss("luxury", ":root");
  assert.ok(css.includes("--ed-heading-tracking: 0.14em;"));
  assert.ok(css.includes("--ed-prose-tracking: 0.045em;"));
  // Line measure is counted in full-width characters (ic), never in Latin `ch` (half an ideograph)
  assert.ok(css.includes("--ed-measure-max: 36ic;"));
  assert.ok(!/measure-(?:min|max): \d+ch/.test(css));
  for (const name of presetsMod.MEDIUM_PRESET_NAMES) {
    const p = presetsMod.getMediumPreset(name);
    assert.ok(p.prose.measureIc[1] <= 40, `${name}: JLREQ caps horizontal body text at 40 characters`);
    assert.ok(p.prose.measureIc[0] <= p.prose.measureIc[1], name);
  }
});

test("editorial-web.css sets the measure in ic and keeps every preset in sync with presets.mjs", async () => {
  const fs = await import("node:fs");
  const presetsMod = await import("../web/core/presets.mjs");
  const css = fs.readFileSync(new URL("../assets/editorial-web.css", import.meta.url), "utf8");
  assert.ok(!/--ed-measure-(?:min|max): \d+ch/.test(css), "no ch-based measure left in the stylesheet");
  for (const name of presetsMod.MEDIUM_PRESET_NAMES) {
    const p = presetsMod.getMediumPreset(name);
    const block = css.match(new RegExp(`\\[data-ed-preset="${name}"\\] \\{[^}]*\\}`));
    assert.ok(block, name);
    assert.ok(block[0].includes(`--ed-measure-max: ${p.prose.measureIc[1]}ic;`), `${name} measure max`);
    assert.ok(block[0].includes(`--ed-measure-min: ${p.prose.measureIc[0]}ic;`), `${name} measure min`);
    const dots = `--ed-em-auto: ${p.prose.emphasisDots ? "filled sesame" : "none"};`;
    assert.ok(block[0].includes(dots) && presetsMod.formatPresetCss(name).includes(dots), `${name} emphasis`);
  }
  assert.ok(css.includes("max-inline-size: var(--ed-measure-max, 40ic)"));
  const dotted = presetsMod.MEDIUM_PRESET_NAMES.filter((name) => presetsMod.getMediumPreset(name).prose.emphasisDots);
  assert.deepEqual([...dotted].sort(), ["book", "editorial", "luxury", "magazine"], "圏点 only where text is set for reading");
});

test("preset, orthogonal tracking, and numeric tone emit consistent attributes in HTML and Rehype", () => {
  const html = editorial.formatOpticalHeadingHtml("静けさの輪郭を、空間に刻む。", {
    preset: "luxury",
    tracking: 0.16,
    tone: 0.08,
  });
  assert.ok(html.includes('data-ed-preset="luxury"'));
  assert.ok(html.includes('data-ed-strength="0.9"'));
  assert.ok(html.includes('data-ed-tone="0.08"'));
  assert.ok(html.includes('style="--ed-tracking:0.16em"'));

  // Explicit strength overrides preset default
  const overridden = editorial.formatOpticalHeadingHtml("余白を設計する", { preset: "luxury", strength: "book" });
  assert.ok(overridden.includes('data-ed-strength="book"'));

  // Rehype preserves numeric tone (--ed-tone-offset), preset, and orthogonal --ed-tracking
  const tree = {
    type: "root",
    children: [
      { type: "element", tagName: "h1", properties: {}, children: [{ type: "text", value: "静けさの輪郭" }] },
      { type: "element", tagName: "p", properties: { style: "color: inherit" }, children: [{ type: "text", value: "余白のある文章。" }] },
    ],
  };
  rehypeEditorial({ preset: "luxury", tracking: "0.14em", tone: 0.05 })(tree);
  const h1 = tree.children[0];
  const p = tree.children[1];
  assert.equal(h1.properties["data-ed-preset"], "luxury");
  assert.equal(h1.properties["data-ed-tone"], "0.05");
  assert.ok(String(h1.properties.style).includes("--ed-tracking:0.14em"));
  assert.ok(String(h1.properties.style).includes("--ed-tone-offset:0.05em"));
  assert.ok(String(p.properties.style).startsWith("color: inherit;"));
  assert.ok(String(p.properties.style).includes("--ed-tracking:0.14em"));
});

test("editorial-web.css and editorial-hakogumi.css keep all 9 medium presets, tones, and trailing resets in sync", async () => {
  const fs = await import("node:fs");
  for (const rel of ["../assets/editorial-web.css", "../assets/editorial-hakogumi.css"]) {
    const css = fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    for (const p of editorial.listMediumPresets()) {
      assert.ok(css.includes(`[data-ed-preset="${p.id}"]`), `${rel}: missing CSS selector for preset ${p.id}`);
      assert.ok(css.includes(`--ed-heading-tracking: ${editorial.formatEmValue(p.heading.trackingEm)};`), `${rel}: heading tracking drift for ${p.id}`);
      assert.ok(css.includes(`--ed-prose-tracking: ${editorial.formatEmValue(p.prose.trackingEm)};`), `${rel}: prose tracking drift for ${p.id}`);
      assert.ok(css.includes(`--ed-caps-tracking-ratio: ${p.caps.trackingRatio};`), `${rel}: caps tracking ratio drift for ${p.id}`);
    }
    for (const tone of ["tight", "neutral", "airy", "relaxed", "spacious", "monumental"]) {
      assert.ok(css.includes(`[data-ed-tone="${tone}"]`), `${rel}: missing [data-ed-tone="${tone}"]`);
    }
    assert.ok(css.includes("--ed-caps-extra"), `${rel}: missing --ed-caps-extra ALL-CAPS tracking parity`);
    assert.ok(css.includes('[data-ed-end="1"]'), `${rel}: missing deep-nest [data-ed-end="1"] trailing margin reset`);
  }
});

test("hakogumi-fit exports stay in exact parity across editorial.mjs, optical-kerning.mjs, and core/hakogumi-fit.mjs", async () => {
  const hakogumi = await import("../web/core/hakogumi-fit.mjs");
  const required = [
    "fitProseParagraphs",
    "observeProseHakogumi",
    "computePitchDispersion",
    "solveKnuthPlassLineBreaks",
    "unwrapParagraphBalance",
    "scoreHakogumiCandidate",
    "shouldAcceptParagraphBalance",
    "computeRepresentativeExpansion",
    "computeLastLineTarget",
    "isReactManagedElement",
    "unwrapLastLineSpans",
  ];
  for (const name of required) {
    assert.equal(typeof hakogumi[name], "function", `core/hakogumi-fit.mjs missing ${name}`);
    assert.equal(optical[name], hakogumi[name], `optical-kerning.mjs.${name} parity mismatch`);
    assert.equal(editorial[name], hakogumi[name], `editorial.mjs.${name} parity mismatch`);
  }
});

test("client.mjs exports hydrators and forwards allowReflow to headings and body text, hakogumiOptions to the body text", async () => {
  const fs = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const clientPath = new URL("../web/client.mjs", import.meta.url);
  const clientDtsPath = new URL("../web/client.d.ts", import.meta.url);
  const clientSrc = fs.readFileSync(clientPath, "utf8");
  const clientDts = fs.readFileSync(clientDtsPath, "utf8");

  assert.match(clientSrc, /fitProseParagraphs\s*\(\s*targetRoot\s*,\s*hakogumiOpts\s*\)/);
  assert.match(clientSrc, /observeProseHakogumi\s*\(\s*targetRoot\s*,\s*hakogumiOpts\s*\)/);
  assert.match(clientDts, /hakogumiOptions\?:\s*HakogumiFitOptions/);

  // Verify runtime exports and option forwarding in an isolated Node process with mocked "react" + optical hook
  // so this test runs identically on zero-dependency CI runners without node_modules/react.
  const reactStub =
    'export function useEffect(fn){ const cleanup = fn(); if (typeof cleanup === "function") globalThis.__edCleanup = cleanup; }';
  const opticalStub =
    'export async function hydrateOpticalElements(r, o){ (globalThis.__edHydCalls ||= []).push(o); return 0; } export function fitProseParagraphs(r, o){ globalThis.__edFitCalls = (globalThis.__edFitCalls || []); globalThis.__edFitCalls.push(o); return 0; } export function observeProseHakogumi(r, o){ globalThis.__edObsCalls = (globalThis.__edObsCalls || []); globalThis.__edObsCalls.push(o); return () => {}; }';
  const hookCode = `export async function resolve(s, c, n) {
    if (s === "react") return { shortCircuit: true, url: "data:text/javascript;base64,${Buffer.from(reactStub).toString("base64")}" };
    if (s === "./optical-kerning.mjs" && c.parentURL && c.parentURL.endsWith("/client.mjs")) return { shortCircuit: true, url: "data:text/javascript;base64,${Buffer.from(opticalStub).toString("base64")}" };
    return n(s, c);
  }`;
  const hookUrl = `data:text/javascript;base64,${Buffer.from(hookCode).toString("base64")}`;
  const probeScript = `
    import { register } from "node:module";
    register(${JSON.stringify(hookUrl)});
    const mod = await import(${JSON.stringify(clientPath.href)});
    if (typeof mod.useEditorialClient !== "function") throw new Error("missing useEditorialClient");
    if (typeof mod.EditorialClientHydrator !== "function") throw new Error("missing EditorialClientHydrator");
    if (mod.EditorialClientHydrator !== mod.EditorialOpticalHydrator) throw new Error("hydrator alias mismatch");
    const opts = { balanceParagraph: "force", minLastCore: 6 };
    const res = mod.EditorialClientHydrator({
      root: { nodeType: 1 },
      fitProse: true,
      observeMutations: false,
      allowReflow: false,
      hakogumiOptions: opts,
    });
    if (res !== null) throw new Error("EditorialClientHydrator must return null");
    await new Promise((r) => setTimeout(r, 20));
    const obs = globalThis.__edObsCalls || [];
    if (obs.length !== 1 || obs[0]?.balanceParagraph !== "force" || obs[0]?.minLastCore !== 6) {
      throw new Error("observeProseHakogumi did not receive hakogumiOptions: " + JSON.stringify(obs));
    }
    if (obs[0].allowReflow !== false) throw new Error("observeProseHakogumi did not receive allowReflow: " + JSON.stringify(obs));
    if (typeof globalThis.__edCleanup === "function") globalThis.__edCleanup();
    // The body text goes by its own option where that is given, and by the default where neither is
    const base = { root: { nodeType: 1 }, observeMutations: false };
    mod.EditorialClientHydrator({ ...base, allowReflow: false, hakogumiOptions: { allowReflow: true } });
    mod.EditorialClientHydrator({ ...base, hakogumiOptions: opts });
    mod.EditorialClientHydrator(base);
    await new Promise((r) => setTimeout(r, 20));
    const own = obs.slice(1).map((o) => o?.allowReflow);
    if (own.length !== 3 || own[0] !== true || own[1] !== undefined || own[2] !== undefined) {
      throw new Error("the body text got the wrong allowReflow: " + JSON.stringify(own));
    }
    globalThis.__edHydCalls.splice(1);
    mod.EditorialClientHydrator({ root: { nodeType: 1 }, fitProse: false, observeMutations: false });
    await new Promise((r) => setTimeout(r, 20));
    const hyd = (globalThis.__edHydCalls || []).map((o) => o?.allowReflow);
    if (hyd.length !== 2 || hyd[0] !== false || hyd[1] !== undefined) {
      throw new Error("hydrateOpticalElements did not receive allowReflow: " + JSON.stringify(hyd));
    }
    console.log("CLIENT_OK");
  `;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", probeScript], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.ok(out.includes("CLIENT_OK"), out);
});
