/**
 * web/core/font-pairings.mjs — Named, eye-tuned Wao-konshoku (和欧混植) font pairings.
 *
 * `wao-calibrate.mjs` solves ANY (Japanese, Latin) pair by measurement and needs no list. A named pairing is the
 * other half: a pair a designer has already proofed side by side and fixed by eye (size, weight mapping, variable
 * axes, optical sizing), stored so agents and builds reproduce exactly that decision instead of re-deriving it.
 *
 * A pairing is opt-in. It changes no default of the engine and no medium preset (`presets.mjs`); it only emits the
 * `@font-face` + scoped CSS for its fonts. No font binaries are bundled: both faces are SIL OFL 1.1 and are loaded
 * from their own distribution (Google Fonts / npm), with the license metadata kept on the pairing.
 *
 * The size is applied once, through `@font-face { size-adjust }` on the Latin face, so the emitted CSS pins
 * `--ed-latin-scale: 1` / `--ed-latin-shift: 0em` (the `.ed-latin` spans must not scale it a second time).
 */

const freezePairing = (p) =>
  Object.freeze({
    ...p,
    recommendedMedia: Object.freeze([...p.recommendedMedia]),
    jp: Object.freeze({ ...p.jp, weights: Object.freeze([...p.jp.weights]) }),
    latin: Object.freeze({ ...p.latin, weightRange: Object.freeze([...p.latin.weightRange]) }),
    fontStack: Object.freeze([...p.fontStack]),
    variationSettings: Object.freeze({ ...p.variationSettings }),
    weights: Object.freeze(
      Object.fromEntries(Object.entries(p.weights).map(([k, v]) => [k, Object.freeze({ ...v })]))
    ),
    measured: Object.freeze({
      ...p.measured,
      jpCompanion: Object.freeze({ ...p.measured.jpCompanion }),
      latin: Object.freeze({ ...p.measured.latin }),
    }),
    notes: Object.freeze([...p.notes]),
  });

export const FONT_PAIRINGS = Object.freeze({
  "line-seed-allo": freezePairing({
    id: "line-seed-allo",
    label: "LINE Seed JP x Allo",
    labelJa: "LINE Seed JP ＋ Allo（欧文だけ Allo に差し替え）",
    summary:
      "Keeps LINE Seed JP for kana/kanji and swaps its companion Latin for Allo (Inter 4.1 based): clearer figures and symbols for UI, labels, prices and versions.",
    recommendedMedia: ["ui", "lp", "slide"],
    jp: {
      family: "LINE Seed JP",
      weights: [100, 400, 700, 800],
      license: "OFL-1.1",
      copyright: "(c) LY Corporation",
      source: "https://github.com/line/seed",
      cssUrl: "https://fonts.googleapis.com/css2?family=LINE+Seed+JP:wght@100;400;700;800&display=swap",
    },
    latin: {
      family: "Allo",
      // Engine-private face name: a page that already loads plain "Allo" (without size-adjust) cannot override it
      faceFamily: "EdAllo",
      version: "1.2.5",
      variable: true,
      weightRange: [100, 900],
      license: "OFL-1.1",
      copyright: "(c) 2026 Josh Puckett, (c) 2016 The Inter Project Authors",
      source: "https://github.com/joshpuckett/allo",
      npm: "allo-font",
      file: "fonts/webfonts/AlloVariable.woff2",
      // Latin only: dashes, quotes, ellipsis and CJK punctuation stay in LINE Seed JP's full-width forms
      unicodeRange: "U+0020-007E, U+00A0-00FF, U+0100-017F",
    },
    fontStack: ['"EdAllo"', '"LINE Seed JP"', "sans-serif"],
    // Between the x-height match (92.7%) and the cap-height match (102.7%) against LINE Seed JP's own Latin
    sizeAdjustPct: 98,
    baselineShiftEm: 0,
    // `auto` tightens Allo's display spacing in large headings and it floats inside wide-set LINE Seed JP
    opticalSizing: "none",
    variationSettings: { ROND: 50 },
    // LINE Seed JP ships only 100/400/700/800; set `font-weight` to `css` and CSS font matching picks `jp`
    weights: {
      thin: { css: 150, jp: 100 },
      regular: { css: 400, jp: 400 },
      bold: { css: 700, jp: 700 },
      extrabold: { css: 900, jp: 800 },
    },
    measured: {
      // em metrics read from the font files (LINE Seed JP Latin at 400, Allo at 400 before size-adjust)
      jpCompanion: { xHeightEm: 0.509, capHeightEm: 0.751, figureHeightEm: 0.786 },
      latin: { xHeightEm: 0.549, capHeightEm: 0.731, figureHeightEm: 0.737 },
      xHeightMatchPct: 92.7,
      capHeightMatchPct: 102.7,
    },
    notes: [
      "Weights were matched by stem width ('l') at 98%; Allo 900 stands a little lighter than LINE Seed JP 800.",
      "Proofed by eye on the LINE Seed JP x Allo specimen (UI, headings, body, figures) on 2026-12-22.",
      "Do not run autoCalibrateWao() on the same scope: the pairing already fixes size and baseline.",
    ],
  }),
});

export const FONT_PAIRING_NAMES = Object.freeze(Object.keys(FONT_PAIRINGS));

/**
 * Look up a named font pairing (case-insensitive). Returns `null` when unknown.
 */
export function getFontPairing(name) {
  if (typeof name !== "string") return null;
  const key = name.trim().toLowerCase();
  if (!key) return null;
  return Object.prototype.hasOwnProperty.call(FONT_PAIRINGS, key) ? FONT_PAIRINGS[key] : null;
}

/**
 * Return all named font pairings for agent inspection / UI menus.
 */
export function listFontPairings() {
  return FONT_PAIRING_NAMES.map((k) => FONT_PAIRINGS[k]);
}

const cssString = (value) => `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, "")}"`;

/**
 * Emit copy-pasteable CSS for a named pairing: the Japanese webfont import, the size-adjusted Latin `@font-face`,
 * and a scoped block with the font stack, variable axes, optical sizing and weight tokens
 * (`--ed-font-weight-thin` ... `--ed-font-weight-extrabold`).
 *
 * Options: `selector` (default `[data-ed-font-pairing="<id>"]`), `latinSrc` (URL of the Latin woff2, default its
 * file name), `importJp` (default `true`; set `false` when the Japanese face is self-hosted or loaded elsewhere).
 * Returns `""` for an unknown pairing.
 */
export function formatFontPairingCss(name, options = {}) {
  const pairing = getFontPairing(name);
  if (!pairing) return "";
  const opts = typeof options === "string" ? { selector: options } : options || {};
  const selector = opts.selector || `[data-ed-font-pairing="${pairing.id}"]`;
  const latinSrc = opts.latinSrc || pairing.latin.file.split("/").pop();
  const importJp = opts.importJp !== false;
  const axes = Object.entries(pairing.variationSettings)
    .map(([axis, value]) => `"${axis}" ${value}`)
    .join(", ");
  const lines = [`/* ${pairing.label} (jp-editorial-engine font pairing "${pairing.id}") */`];
  if (importJp && pairing.jp.cssUrl) {
    lines.push(`@import url(${cssString(pairing.jp.cssUrl)});`, "");
  }
  lines.push(
    `/* ${pairing.latin.family} ${pairing.latin.version} (${pairing.latin.license}, npm ${pairing.latin.npm}: ${pairing.latin.file}) */`,
    "@font-face {",
    `  font-family: ${cssString(pairing.latin.faceFamily)};`,
    `  src: url(${cssString(latinSrc)}) format("woff2");`,
    `  font-weight: ${pairing.latin.weightRange[0]} ${pairing.latin.weightRange[1]};`,
    "  font-style: normal;",
    "  font-display: swap;",
    `  size-adjust: ${pairing.sizeAdjustPct}%;`,
    `  unicode-range: ${pairing.latin.unicodeRange};`,
    "}",
    "",
    `${selector} {`,
    `  font-family: ${pairing.fontStack.join(", ")};`,
    `  font-variation-settings: ${axes};`,
    "  --ed-latin-scale: 1;",
    `  --ed-latin-shift: ${pairing.baselineShiftEm}em;`
  );
  for (const [key, w] of Object.entries(pairing.weights)) {
    lines.push(`  --ed-font-weight-${key}: ${w.css}; /* ${pairing.jp.family} ${w.jp} */`);
  }
  lines.push("}", "");
  // The engine stylesheet sets `font-optical-sizing: auto` on `.ed-*` tiers, so the scope alone is not enough
  lines.push(`${selector},`, `${selector} * {`, `  font-optical-sizing: ${pairing.opticalSizing};`, "}");
  return lines.join("\n");
}
