#!/usr/bin/env node
/**
 * calibrate_fonts.mjs — Build-Time Zero-CLS Wao-Konshoku Font-Pair Calibrator CLI (Chapter 6)
 *
 * Uses the exact same `probeFontPairOnCanvas()` implementation as runtime `autoCalibrateWao()`
 * (companion-Latin 従属欧文 matching, `opsz` optical size via `--size`, side-gap CAPS tracking,
 * and `<= 0` word-space clamping) so build-time CSS and runtime hydration agree with zero CLS.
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
  const opts = { jp: "Hiragino Sans", en: "Inter", weight: 400, size: 16, googleFonts: false, json: false, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--jp" && argv[i + 1]) opts.jp = argv[++i];
    else if (a === "--en" && argv[i + 1]) opts.en = argv[++i];
    else if (a === "--weight" && argv[i + 1]) opts.weight = parseInt(argv[++i], 10) || 400;
    else if (a === "--size" && argv[i + 1]) opts.size = parseFloat(argv[++i]) || 16;
    else if (a === "--google-fonts") opts.googleFonts = true;
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") opts.help = true;
  }
  return opts;
}

async function main() {
  const opts = parseCalibrateArgs(process.argv);
  if (opts.help) {
    console.log(
      'Usage: node scripts/calibrate_fonts.mjs --jp "<JP Font>" --en "<Latin Font>" [--google-fonts] [--weight 400] [--size 16] [--json]'
    );
    process.exit(0);
  }

  const cdp = await launchChromeCdp({
    prefix: "jp-ed-cal-",
    extraArgs: ["--allow-file-access-from-files"],
  });

  try {
    const gfLinks = opts.googleFonts
      ? `<link rel="preconnect" href="https://fonts.googleapis.com">
         <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
         <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(opts.jp)}:wght@${opts.weight}&family=${encodeURIComponent(opts.en)}:wght@${opts.weight}&display=block">`
      : "";

    const probeHtml = `<!doctype html><html><head><meta charset="utf-8">${gfLinks}</head><body></body></html>`;
    const htmlPath = path.join(cdp.tmpDir, "probe.html");
    fs.writeFileSync(htmlPath, probeHtml, "utf8");

    const waoUrl = pathToFileURL(path.join(REPO_ROOT, "web", "wao-calibrate.mjs")).href;
    const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
    await cdp.call("Page.enable", {}, sessionId);
    await cdp.call("Runtime.enable", {}, sessionId);
    await cdp.navigateAndWait(pathToFileURL(htmlPath).href, sessionId);

    const jpSpec = JSON.stringify(opts.jp);
    const enSpec = JSON.stringify(opts.en);
    const expr = `(async () => {
      const { probeFontPairOnCanvas } = await import(${JSON.stringify(waoUrl)});
      if (document.fonts && typeof document.fonts.load === "function") {
        try {
          await Promise.all([
            document.fonts.load(${JSON.stringify(`${opts.weight} ${opts.size}px "${opts.jp}"`)}, "国東永あHIExzv"),
            document.fonts.load(${JSON.stringify(`${opts.weight} ${opts.size}px "${opts.en}"`)}, "HIExzv "),
          ]);
        } catch {}
      }
      return probeFontPairOnCanvas(${jpSpec}, ${enSpec}, ${opts.weight}, { fontSizePx: ${opts.size} });
    })()`;

    const evalRes = await cdp.call(
      "Runtime.evaluate",
      { expression: expr, awaitPromise: true, returnByValue: true },
      sessionId
    );
    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text);
    }
    const harmony = evalRes.result.value;

    if (opts.json) {
      console.log(JSON.stringify({ jpFont: opts.jp, latinFont: opts.en, weight: opts.weight, fontSizePx: opts.size, ...harmony }, null, 2));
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
