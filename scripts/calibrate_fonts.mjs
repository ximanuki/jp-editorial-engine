#!/usr/bin/env node
/**
 * calibrate_fonts.mjs — Build-Time Zero-CLS Wao-Konshoku Font-Pair Calibrator CLI (Chapter 6)
 *
 * Uses the exact same `probeFontPairOnCanvas()` implementation as runtime `autoCalibrateWao()`
 * (companion-Latin 従属欧文 matching, `opsz` optical size via `--size`, side-gap CAPS tracking,
 * and `<= 0` word-space clamping) so build-time CSS and runtime hydration agree with zero CLS.
 * Like the runtime, it measures the Latin size at `--scale-weight` (400) and keeps it at every weight
 * (`--weight-mode family`, default), so both weights are loaded; `per-weight` measures the size at `--weight` too.
 *
 * Usage:
 *   node scripts/calibrate_fonts.mjs --jp "Hiragino Sans" --en "Georgia"
 *   node scripts/calibrate_fonts.mjs --jp "Shippori Mincho" --en "Newsreader" --google-fonts --weight 600 --size 48
 *   node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro" --json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { formatCalibratedCss } from "../web/wao-calibrate.mjs";
import { launchChromeCdp } from "./lib/cdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(__dirname);

export function parseCalibrateArgs(argv) {
  const opts = { jp: "Hiragino Sans", en: "Inter", weight: 400, size: 16, weightMode: "family", scaleWeight: 400, googleFonts: false, json: false, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--jp" && argv[i + 1]) opts.jp = argv[++i];
    else if (a === "--en" && argv[i + 1]) opts.en = argv[++i];
    else if (a === "--weight" && argv[i + 1]) opts.weight = parseInt(argv[++i], 10) || 400;
    else if (a === "--size" && argv[i + 1]) opts.size = parseFloat(argv[++i]) || 16;
    else if (a === "--scale-weight" && argv[i + 1]) opts.scaleWeight = parseInt(argv[++i], 10) || 400;
    else if (a === "--weight-mode" && argv[i + 1]) {
      opts.weightMode = argv[++i];
      if (opts.weightMode !== "family" && opts.weightMode !== "per-weight") {
        throw new Error(`Invalid --weight-mode "${opts.weightMode}" (family | per-weight)`);
      }
    } else if (a === "--google-fonts") opts.googleFonts = true;
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") opts.help = true;
  }
  return opts;
}

/** The weights the probe measures at: the target weight, and in `family` mode the one that sets the Latin size. */
export function calibrationWeights({ weight, weightMode, scaleWeight }) {
  return [...new Set(weightMode === "per-weight" ? [weight] : [scaleWeight, weight])].sort((a, b) => a - b);
}

/**
 * One stylesheet per family with every measured weight, as a site requests it (`wght@400;700`; asking for the weights
 * one by one returns other font files). Google Fonts refuses the request when the family lacks one of them: then the
 * target weight alone is requested, and the browser measures 400 on it as it would on the site.
 */
export function googleFontsLinks(opts) {
  const href = (family, weights) =>
    `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weights.join(";")}&display=block`;
  const sheets = [opts.jp, opts.en].map(
    (family) =>
      `<link rel="stylesheet" href="${href(family, calibrationWeights(opts))}" data-alt="${href(family, [opts.weight])}" onerror="this.onerror=null;this.href=this.dataset.alt">`
  );
  return [
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    ...sheets,
  ].join("\n");
}

/** Runs in the page: wait for every weight that is measured, exactly as `autoCalibrateWao()` does, then probe. */
export function probeExpression(opts, waoUrl) {
  const loads = calibrationWeights(opts).flatMap((w) => [
    [`${w} ${opts.size}px "${opts.jp}"`, "国東永あHIExzv"],
    [`${w} ${opts.size}px "${opts.en}"`, "HIExzv "],
  ]);
  const options = { fontSizePx: opts.size, weightMode: opts.weightMode, scaleWeight: opts.scaleWeight };
  return `(async () => {
      const { probeFontPairOnCanvas } = await import(${JSON.stringify(waoUrl)});
      if (document.fonts && typeof document.fonts.load === "function") {
        await Promise.allSettled(${JSON.stringify(loads)}.map(([font, text]) => document.fonts.load(font, text)));
      }
      return probeFontPairOnCanvas(${JSON.stringify(opts.jp)}, ${JSON.stringify(opts.en)}, ${opts.weight}, ${JSON.stringify(options)});
    })()`;
}

async function main() {
  const opts = parseCalibrateArgs(process.argv);
  if (opts.help) {
    console.log(
      'Usage: node scripts/calibrate_fonts.mjs --jp "<JP Font>" --en "<Latin Font>" [--google-fonts] [--weight 400] [--weight-mode family|per-weight] [--scale-weight 400] [--size 16] [--json]'
    );
    process.exit(0);
  }

  const cdp = await launchChromeCdp({
    prefix: "jp-ed-cal-",
    extraArgs: ["--allow-file-access-from-files"],
  });

  try {
    const gfLinks = opts.googleFonts ? googleFontsLinks(opts) : "";

    const probeHtml = `<!doctype html><html><head><meta charset="utf-8">${gfLinks}</head><body></body></html>`;
    const htmlPath = path.join(cdp.tmpDir, "probe.html");
    fs.writeFileSync(htmlPath, probeHtml, "utf8");

    const waoUrl = pathToFileURL(path.join(REPO_ROOT, "web", "wao-calibrate.mjs")).href;
    const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
    await cdp.call("Page.enable", {}, sessionId);
    await cdp.call("Runtime.enable", {}, sessionId);
    await cdp.navigateAndWait(pathToFileURL(htmlPath).href, sessionId);

    const evalRes = await cdp.call(
      "Runtime.evaluate",
      { expression: probeExpression(opts, waoUrl), awaitPromise: true, returnByValue: true },
      sessionId
    );
    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text);
    }
    const harmony = evalRes.result.value;

    if (opts.json) {
      console.log(JSON.stringify({ jpFont: opts.jp, latinFont: opts.en, weight: opts.weight, weightMode: opts.weightMode, fontSizePx: opts.size, ...harmony }, null, 2));
    } else {
      console.log(formatCalibratedCss(opts.en, opts.jp, harmony));
      const m = harmony.measured;
      const comp = m.companionCapHeightEm != null
        ? ` | Companion Cap=${m.companionCapHeightEm}em, x=${m.companionXHeightEm}em`
        : "";
      console.log(
        `\n/* Reference: ${harmony.reference} (${opts.weight} @ ${opts.size}px) | JP face=${m.jpFaceHeightEm}em (bottom=${m.jpBottomEm}em)${comp} | Latin Cap=${m.latinCapHeightEm}em, x=${m.latinXHeightEm}em, space=${m.latinSpaceAdvanceEm}em */`
      );
    }
  } finally {
    await cdp.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    if (err?.code === "ERR_CDP_SIGNAL_ABORT") return;
    console.error("calibrate_fonts error:", err.message || err);
    if (!process.exitCode) process.exitCode = 1;
  });
}
