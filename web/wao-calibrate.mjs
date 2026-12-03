/**
 * wao-calibrate.mjs — Universal First-Principles Wao-Konshoku (和欧混植) Auto-Calibrator (Chapter 6)
 *
 * Solves the N x M font-pairing problem without hardcoded preset lists by measuring actual glyph
 * geometry (`jpFaceHeight`, `jpBottom`, `jpInkDensity` vs `capHeight`, `xHeight`, `spaceAdvance`,
 * `latinInkDensity`) and deriving:
 *   - `sizeAdjustPct` (`@font-face { size-adjust }` / `--ed-latin-scale`)
 *   - `baselineShiftEm` (`--ed-latin-shift`)
 *   - `wordSpaceAdjustEm` (`--ed-latin-word-space`, Ch 6-4)
 *   - `capsScale` & `capsTrackingEm` (`--ed-caps-scale`, `--ed-caps-tracking`, Ch 4-1)
 */

/**
 * Pure mathematical solver: derive optimal Wao-konshoku harmony parameters from measured normalized
 * `em` metrics of any `(jpMetrics, latinMetrics)` font pair.
 */
export function computeWaoHarmonyFromMetrics(jpMetrics, latinMetrics, styleHint = "sans") {
  const jpFaceH = jpMetrics.faceHeightEm || 0.90;
  const jpBottom = jpMetrics.bottomEm ?? -0.11; // alphabetic baseline = 0, below baseline < 0
  const capH = latinMetrics.capHeightEm || 0.71;
  const xH = latinMetrics.xHeightEm || 0.51;
  const spaceAdv = latinMetrics.spaceAdvanceEm || 0.26;

  // Optical volume height of mixed-case Latin (Ch 6-2 & 6-6: 45% CapHeight + 55% x-height)
  const latinOpticalH = 0.45 * capH + 0.55 * xH;
  // Target optical ratio relative to Japanese ideographic face height
  const targetRatio = styleHint === "serif" ? 0.642 : 0.662;
  const rawScale = (targetRatio * jpFaceH) / Math.max(0.30, latinOpticalH);
  const clampedScale = Math.max(0.86, Math.min(1.18, rawScale));

  // Optical baseline alignment (Ch 6-2):
  // Japanese glyphs sit from `jpBottom` (~ -0.11em) up to `jpBottom + jpFaceH` (~ +0.79em),
  // visual center at `jpCenter = jpBottom + 0.5 * jpFaceH` (~ +0.34em).
  // Scaled Latin mixed-case visual mass center sits around `clampedScale * (0.28 * capH + 0.30 * xH)`.
  const jpVisualCenter = jpBottom + 0.48 * jpFaceH;
  const latinVisualCenter = clampedScale * (0.28 * capH + 0.30 * xH);
  const rawShift = (jpVisualCenter - latinVisualCenter) * 0.55;
  const clampedShift = Math.max(-0.045, Math.min(0.035, rawShift));

  // Ch 6-4 Word-space calibration: target effective word-space ~0.245em inside Japanese prose
  // so English spaces neither punch white holes (>0.30em) nor glue words (<0.20em).
  const effectiveSpace = spaceAdv * clampedScale;
  const targetSpace = 0.245;
  const wordSpaceAdjustEm = Math.max(-0.08, Math.min(0.06, targetSpace - effectiveSpace));

  // Ch 4-1 ALL CAPS optical moderation: 3+ consecutive uppercase letters look ~4% taller/heavier than mixed case
  const capsScale = Number((clampedScale * 0.96).toFixed(4));
  const capsTrackingEm = 0.045;

  return {
    scale: Number(clampedScale.toFixed(4)),
    sizeAdjustPct: `${(clampedScale * 100).toFixed(1)}%`,
    baselineShiftEm: Number(clampedShift.toFixed(4)),
    wordSpaceAdjustEm: Number(wordSpaceAdjustEm.toFixed(4)),
    capsScale,
    capsTrackingEm,
    measured: {
      jpFaceHeightEm: Number(jpFaceH.toFixed(4)),
      jpBottomEm: Number(jpBottom.toFixed(4)),
      latinCapHeightEm: Number(capH.toFixed(4)),
      latinXHeightEm: Number(xH.toFixed(4)),
      latinSpaceAdvanceEm: Number(spaceAdv.toFixed(4)),
    },
  };
}

/**
 * Measure normalized `em` glyph metrics on an HTML5 `<canvas>` in `< 1ms` (Browser or Headless Chrome).
 */
/**
 * Resolve CSS custom property font stacks (e.g. Next.js `next/font` `var(--font-inter)`) into concrete
 * computed font-family names before passing to HTML5 `<canvas>` `ctx.font` (which rejects `var(...)`).
 */
export function resolveCssFontFamily(fontSpec, referenceEl) {
  if (!fontSpec || typeof document === "undefined" || !String(fontSpec).includes("var(")) {
    return fontSpec;
  }
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;left:-9999px;visibility:hidden;pointer-events:none;";
  probe.style.fontFamily = fontSpec;
  const host = referenceEl || document.body || document.documentElement;
  host.appendChild(probe);
  const resolved = getComputedStyle(probe).fontFamily || fontSpec;
  probe.remove();
  return resolved;
}

export function probeFontPairOnCanvas(jpFontFamily, latinFontFamily, fontWeight = 400) {
  if (typeof document === "undefined") {
    throw new Error("probeFontPairOnCanvas requires a browser or Headless Chrome DOM environment.");
  }
  const resolvedJpFamily = resolveCssFontFamily(jpFontFamily);
  const resolvedLatinFamily = resolveCssFontFamily(latinFontFamily);
  const S = 120;
  const baseY = 140;
  const W = 220;
  const H = 200;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  function measureBox(sampleChars, family) {
    let topSum = 0;
    let botSum = 0;
    let count = 0;
    for (const ch of sampleChars) {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#000";
      ctx.textBaseline = "alphabetic";
      ctx.font = `${fontWeight} ${S}px ${family}`;
      ctx.fillText(ch, 40, baseY);
      const data = ctx.getImageData(0, 0, W, H).data;
      let yMin = H;
      let yMax = 0;
      for (let y = 0; y < H; y++) {
        const row = y * W * 4;
        for (let x = 0; x < W; x++) {
          if (data[row + x * 4 + 3] > 40) {
            if (y < yMin) yMin = y;
            if (y > yMax) yMax = y;
          }
        }
      }
      if (yMax > yMin) {
        // Convert to em relative to alphabetic baseline (upwards positive, downwards negative)
        topSum += (baseY - yMin) / S;
        botSum += (baseY - yMax) / S;
        count++;
      }
    }
    if (count === 0) return { topEm: 0.78, bottomEm: -0.10, heightEm: 0.88 };
    const topEm = topSum / count;
    const bottomEm = botSum / count;
    return { topEm, bottomEm, heightEm: topEm - bottomEm };
  }

  const jpBox = measureBox(["国", "東", "永", "あ"], resolvedJpFamily);
  const capBox = measureBox(["H", "I", "E"], resolvedLatinFamily);
  const xBox = measureBox(["x", "z", "v"], resolvedLatinFamily);

  ctx.font = `${fontWeight} ${S}px ${resolvedLatinFamily}`;
  const spaceAdvEm = ctx.measureText(" ").width / S;

  const isSerif = /serif|mincho|明朝|garamond|times|georgia|cormorant|playfair/i.test(
    `${resolvedJpFamily} ${resolvedLatinFamily}`
  );

  return computeWaoHarmonyFromMetrics(
    { faceHeightEm: jpBox.heightEm, bottomEm: jpBox.bottomEm },
    { capHeightEm: capBox.heightEm, xHeightEm: xBox.heightEm, spaceAdvanceEm: spaceAdvEm },
    isSerif ? "serif" : "sans"
  );
}

/**
 * Browser Runtime Helper (< 1ms): Automatically probe the active Japanese & Latin fonts on `targetEl`
 * (defaults to `document.documentElement`) after `document.fonts.ready` and apply CSS custom properties
 * (`--ed-latin-scale`, `--ed-latin-shift`, `--ed-latin-word-space`, `--ed-caps-scale`, `--ed-caps-tracking`).
 */
export async function autoCalibrateWao(options = {}) {
  if (typeof document === "undefined") return null;
  const {
    target = document.documentElement,
    jpFont,
    latinFont,
    fontWeight = 400,
  } = options;

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const computedFamily = getComputedStyle(target).fontFamily || "sans-serif";
  const resolvedJp = jpFont || computedFamily;
  const resolvedLatin = latinFont || computedFamily;

  const harmony = probeFontPairOnCanvas(resolvedJp, resolvedLatin, fontWeight);
  target.style.setProperty("--ed-latin-scale", String(harmony.scale));
  target.style.setProperty("--ed-latin-shift", `${harmony.baselineShiftEm}em`);
  target.style.setProperty("--ed-latin-word-space", `${harmony.wordSpaceAdjustEm}em`);
  target.style.setProperty("--ed-caps-scale", String(harmony.capsScale));
  target.style.setProperty("--ed-caps-tracking", `${harmony.capsTrackingEm}em`);
  return harmony;
}

/**
 * Generate zero-CLS CSS snippet (`@font-face` + `:root` custom properties) from calibrated harmony result.
 */
export function formatCalibratedCss(latinFontName, jpFontName, harmony) {
  return `/* Auto-calibrated Wao-konshoku (和欧混植) Harmony: "${latinFontName}" x "${jpFontName}" */
@font-face {
  font-family: "EdCompositeWao";
  src: local("${latinFontName}");
  size-adjust: ${harmony.sizeAdjustPct};
  unicode-range: U+0020-007E, U+00A0-00FF, U+2010-2027;
}

:root {
  --ed-latin-scale: ${harmony.scale};
  --ed-latin-shift: ${harmony.baselineShiftEm}em;
  --ed-latin-word-space: ${harmony.wordSpaceAdjustEm}em;
  --ed-caps-scale: ${harmony.capsScale};
  --ed-caps-tracking: ${harmony.capsTrackingEm}em;
}`;
}
