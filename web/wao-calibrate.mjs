/**
 * wao-calibrate.mjs — Universal First-Principles Wao-Konshoku (和欧混植) Auto-Calibrator (Chapter 6)
 *
 * Solves the N x M font-pairing problem without hardcoded preset lists by measuring actual glyph
 * geometry (`jpFaceHeight`, `jpBottom` vs `capHeight`, `xHeight`, `spaceAdvance`) at the optical size
 * the text is really rendered at, and deriving:
 *
 * The primary reference is the Japanese face's OWN companion Latin (従属欧文): the type designer already
 * decided how large Latin should stand against that kanji face, so a foreign Latin font is scaled until
 * its optical height matches it (and a font paired with itself solves to exactly 100% / 0em).
 * Only a Japanese face that ships no Latin glyphs falls back to the ideographic face-height ratio.
 *
 * Outputs:
 *   - `sizeAdjustPct` (`@font-face { size-adjust }` / `--ed-latin-scale`)
 *   - `baselineShiftEm` (`--ed-latin-shift`)
 *   - `wordSpaceAdjustEm` (`--ed-latin-word-space`, Ch 6-4)
 *   - `capsScale` & `capsTrackingEm` (`--ed-caps-scale`, `--ed-caps-tracking`, Ch 4-1)
 */

/**
 * Pure mathematical solver: derive optimal Wao-konshoku harmony parameters from measured normalized
 * `em` metrics of any `(jpMetrics, latinMetrics)` font pair.
 */
export function computeWaoHarmonyFromMetrics(jpMetrics, latinMetrics, styleHint = "sans", options = {}) {
  const fixedScale = Number.isFinite(options.scale) && options.scale > 0 ? options.scale : null;
  const jpFaceH = jpMetrics.faceHeightEm || 0.90;
  const jpBottom = jpMetrics.bottomEm ?? -0.11; // alphabetic baseline = 0, below baseline < 0
  const capH = latinMetrics.capHeightEm || 0.71;
  const xH = latinMetrics.xHeightEm || 0.51;
  const spaceAdv = latinMetrics.spaceAdvanceEm || 0.26;

  // Optical volume height of mixed-case Latin (Ch 6-2 & 6-6: 45% CapHeight + 55% x-height)
  const latinOpticalH = 0.45 * capH + 0.55 * xH;
  const companionCapH = jpMetrics.companionCapHeightEm;
  const companionXH = jpMetrics.companionXHeightEm;
  const hasCompanion = companionCapH > 0 && companionXH > 0;

  let rawScale;
  let rawShift;
  if (hasCompanion) {
    // The Japanese face's own Latin is the designer's statement of harmony: match its optical height,
    // and stand the foreign Latin on the same baseline the companion Latin stands on.
    const companionOpticalH = 0.45 * companionCapH + 0.55 * companionXH;
    rawScale = fixedScale ?? companionOpticalH / Math.max(0.30, latinOpticalH);
    const scale = Math.max(0.86, Math.min(1.18, rawScale));
    rawShift = (jpMetrics.companionBaselineEm || 0) - (latinMetrics.baselineEm || 0) * scale;
  } else {
    // No companion Latin: target optical ratio relative to the Japanese ideographic face height
    const targetRatio = styleHint === "serif" ? 0.642 : 0.662;
    rawScale = fixedScale ?? (targetRatio * jpFaceH) / Math.max(0.30, latinOpticalH);
    const scale = Math.max(0.86, Math.min(1.18, rawScale));
    // Optical baseline alignment (Ch 6-2): Japanese visual center vs scaled Latin mixed-case mass center
    const jpVisualCenter = jpBottom + 0.48 * jpFaceH;
    const latinVisualCenter = scale * (0.28 * capH + 0.30 * xH);
    rawShift = (jpVisualCenter - latinVisualCenter) * 0.55;
  }
  const clampedScale = Math.max(0.86, Math.min(1.18, rawScale));
  const clampedShift = Math.max(-0.045, Math.min(0.035, rawShift));

  // Ch 6-4 Word-space calibration: a word space wider than ~0.245em punches a white hole into a tightened
  // Japanese line, so it is trimmed towards that target (by at most 0.08em). A space the Latin designer set
  // more compact than the target is left exactly as designed: calibration never inflates a word space.
  const effectiveSpace = spaceAdv * clampedScale;
  const targetSpace = 0.245;
  const wordSpaceAdjustEm = Math.max(-0.08, Math.min(0, targetSpace - effectiveSpace));

  // Ch 4-1 ALL CAPS optical moderation: slight 96% cap-height balance, and tracking that only fills the
  // difference between the Latin capital's own side gap and the side gap of the Japanese ideographs it sits
  // between (so `AI` inside `生成AI時代` keeps the rhythm of the line instead of being letterspaced apart).
  // Without measured side gaps the Butterick 5.5% default applies.
  const capsScale = Number((clampedScale * 0.96).toFixed(4));
  const hasSideGaps = jpMetrics.sideGapEm > 0 && latinMetrics.capSideGapEm > 0;
  const capsTrackingEm = hasSideGaps
    ? Number(Math.max(0, Math.min(0.055, jpMetrics.sideGapEm - latinMetrics.capSideGapEm * capsScale)).toFixed(4))
    : 0.055;

  return {
    scale: Number(clampedScale.toFixed(4)),
    sizeAdjustPct: `${(clampedScale * 100).toFixed(1)}%`,
    baselineShiftEm: Number(clampedShift.toFixed(4)),
    wordSpaceAdjustEm: Number(wordSpaceAdjustEm.toFixed(4)),
    capsScale,
    capsTrackingEm,
    reference: hasCompanion ? "companion-latin" : "face-ratio",
    measured: {
      companionCapHeightEm: hasCompanion ? Number(companionCapH.toFixed(4)) : null,
      companionXHeightEm: hasCompanion ? Number(companionXH.toFixed(4)) : null,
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

function splitFontStack(stack) {
  return String(stack || "")
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean);
}

const GENERIC_FAMILY_RE = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong)$/i;

/**
 * Measure a font pair on a DOM-attached `<canvas>` at the optical size it is rendered at.
 * `options.fontSizePx` drives the `opsz` axis exactly like `font-optical-sizing: auto` does in CSS
 * (a `<canvas>` otherwise draws variable fonts at the optical size of its own raster size).
 */
export function probeFontPairOnCanvas(jpFontFamily, latinFontFamily, fontWeight = 400, options = {}) {
  if (typeof document === "undefined") {
    throw new Error("probeFontPairOnCanvas requires a browser or Headless Chrome DOM environment.");
  }
  const { fontSizePx = 16, weightMode = "family", scaleWeight = 400 } = options;
  // One Latin size per font pair (`weightMode: "family"`, default): the size is measured at `scaleWeight` and kept at
  // every weight, so a bold heading does not get a bigger Latin than the body. Japanese faces often grow their own
  // Latin with weight (LINE Seed JP: x-height +10% from 400 to 800, glyphs reaching further below the baseline), and
  // following that per weight measured Allo at 101.6% in the body but 111.8% in an ExtraBold heading. The baseline
  // shift, word space and caps tracking are still measured at the real weight. `weightMode: "per-weight"` keeps the
  // former behaviour (size measured at each weight).
  if (weightMode !== "per-weight" && Number(fontWeight) !== Number(scaleWeight)) {
    const ref = probeFontPairOnCanvas(jpFontFamily, latinFontFamily, scaleWeight, { ...options, weightMode: "per-weight" });
    const own = probeFontPairOnCanvas(jpFontFamily, latinFontFamily, fontWeight, { ...options, weightMode: "per-weight", _fixedScale: ref.scale });
    return { ...own, scaleWeight: Number(scaleWeight), scaleAtWeight: own._measuredScale };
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
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;visibility:hidden;pointer-events:none;";
  canvas.style.fontVariationSettings = `"opsz" ${Math.max(1, Math.round(fontSizePx))}`;
  const host = document.body || document.documentElement;
  host.appendChild(canvas);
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
      let yMax = -1;
      for (let y = 0; y < H; y++) {
        const row = y * W * 4;
        for (let x = 0; x < W; x++) {
          if (data[row + x * 4 + 3] > 127) {
            if (y < yMin) yMin = y;
            if (y > yMax) yMax = y;
          }
        }
      }
      if (yMax > yMin) {
        // Convert to em relative to alphabetic baseline (upwards positive, downwards negative);
        // a row is inked when more than half covered, so the box edges are the outline edges
        topSum += (baseY - yMin) / S;
        botSum += (baseY - (yMax + 1)) / S;
        count++;
      }
    }
    if (count === 0) return { topEm: 0.78, bottomEm: -0.10, heightEm: 0.88 };
    const topEm = topSum / count;
    const bottomEm = botSum / count;
    return { topEm, bottomEm, heightEm: topEm - bottomEm };
  }

  // A family covers a glyph when drawing it does not depend on which generic fallback follows it
  function familyCovers(family, ch) {
    if (GENERIC_FAMILY_RE.test(family)) return true;
    const box = (fallback) => {
      ctx.font = `${fontWeight} ${S}px ${family}, ${fallback}`;
      const m = ctx.measureText(ch);
      return [m.width, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent, m.actualBoundingBoxLeft, m.actualBoundingBoxRight]
        .map((v) => v.toFixed(2))
        .join("|");
    };
    return box("serif") === box("monospace");
  }
  const firstCovering = (stack, ch) => splitFontStack(stack).find((f) => familyCovers(f, ch)) || stack;

  try {
    // The faces that really draw the kanji and the Latin of this pairing
    const jpFace = firstCovering(resolvedJpFamily, "国");
    const latinFace = firstCovering(resolvedLatinFamily, "H");
    const jpHasLatin = !GENERIC_FAMILY_RE.test(jpFace) && familyCovers(jpFace, "H") && familyCovers(jpFace, "x");

    const jpBox = measureBox(["国", "東", "永", "あ"], resolvedJpFamily);
    const capBox = measureBox(["H", "I", "E"], latinFace);
    const xBox = measureBox(["x", "z", "v"], latinFace);
    const companionCap = jpHasLatin ? measureBox(["H", "I", "E"], jpFace) : null;
    const companionX = jpHasLatin ? measureBox(["x", "z", "v"], jpFace) : null;

    ctx.font = `${fontWeight} ${S}px ${latinFace}`;
    const spaceAdvEm = ctx.measureText(" ").width / S;

    // Side gap = advance minus ink width (left + right sidebearing) of a straight-sided reference glyph
    const sideGap = (family, ch) => {
      ctx.font = `${fontWeight} ${S}px ${family}`;
      const m = ctx.measureText(ch);
      return (m.width - (m.actualBoundingBoxLeft + m.actualBoundingBoxRight)) / S;
    };
    const jpSideGapEm = (sideGap(resolvedJpFamily, "国") + sideGap(resolvedJpFamily, "東")) / 2;
    const capSideGapEm = sideGap(latinFace, "H");

    const isSerif = /serif|mincho|明朝|garamond|times|georgia|cormorant|playfair/i.test(
      `${resolvedJpFamily} ${resolvedLatinFamily}`
    );

    const jpM = {
        faceHeightEm: jpBox.heightEm,
        bottomEm: jpBox.bottomEm,
        companionCapHeightEm: companionCap ? companionCap.heightEm : 0,
        companionXHeightEm: companionX ? companionX.heightEm : 0,
        companionBaselineEm: companionCap ? companionCap.bottomEm : 0,
        sideGapEm: jpSideGapEm,
      };
    const latM = {
        capHeightEm: capBox.heightEm,
        xHeightEm: xBox.heightEm,
        baselineEm: capBox.bottomEm,
        spaceAdvanceEm: spaceAdvEm,
        capSideGapEm,
      };
    const style = isSerif ? "serif" : "sans";
    const harmony = computeWaoHarmonyFromMetrics(jpM, latM, style, { scale: options._fixedScale });
    if (options._fixedScale) {
      Object.defineProperty(harmony, "_measuredScale", { value: computeWaoHarmonyFromMetrics(jpM, latM, style).scale, enumerable: false });
    }
    return harmony;
  } finally {
    canvas.remove();
  }
}

/**
 * Browser Runtime Helper (< 1ms): Automatically probe the active Japanese & Latin fonts on `targetEl`
 * (defaults to `document.documentElement`) after `document.fonts.ready` and apply CSS custom properties
 * (`--ed-latin-scale`, `--ed-latin-shift`, `--ed-latin-word-space`, `--ed-caps-scale`, `--ed-caps-tracking`).
 * `fontSizePx` (default: the target's computed font size) is the optical size the pair is measured at.
 */
export async function autoCalibrateWao(options = {}) {
  if (typeof document === "undefined") return null;
  const {
    target = document.documentElement,
    jpFont,
    latinFont,
    fontWeight = 400,
    fontSizePx,
    weightMode = "family",
    scaleWeight = 400,
  } = options;

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const computedFamily = getComputedStyle(target).fontFamily || "sans-serif";
  const resolvedJp = jpFont || computedFamily;
  const resolvedLatin = latinFont || computedFamily;

  // Webfonts (and their unicode-range slices) load lazily: a `<canvas>` silently measures the fallback face
  // until the real one arrives, so request exactly the probe glyphs before measuring.
  if (document.fonts && typeof document.fonts.load === "function") {
    try {
      await Promise.all([
        document.fonts.load(`${fontWeight} 16px ${resolveCssFontFamily(resolvedJp)}`, "国東永あHIExzv"),
        document.fonts.load(`${fontWeight} 16px ${resolveCssFontFamily(resolvedLatin)}`, "HIExzv "),
        document.fonts.load(`${scaleWeight} 16px ${resolveCssFontFamily(resolvedJp)}`, "国東永あHIExzv"),
        document.fonts.load(`${scaleWeight} 16px ${resolveCssFontFamily(resolvedLatin)}`, "HIExzv "),
      ]);
    } catch {
      // Nothing to wait for
    }
  }

  const opticalSizePx = fontSizePx || parseFloat(getComputedStyle(target).fontSize) || 16;
  const harmony = probeFontPairOnCanvas(resolvedJp, resolvedLatin, fontWeight, { fontSizePx: opticalSizePx, weightMode, scaleWeight });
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
