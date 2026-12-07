#!/usr/bin/env node
/**
 * prekern_html.mjs — Build-Time & PDF Pipeline HT Letterspacer Optical Pre-Kerner CLI
 *
 * Processes one or more static HTML files inside a SINGLE Headless Chrome instance:
 *   - Waits for `Page.loadEventFired` + `document.fonts.ready` (no flaky fixed sleeps)
 *   - Runs Wao-konshoku auto-calibration (`autoCalibrateWao`) + DOM-attached `<canvas>`
 *     2D optical kerning (`hydrateOpticalElements`)
 *   - Removes temporary probe elements before writing clean static HTML
 *   - Optionally emits a JSON kerning map (`--emit-map`) for Hydration-safe SSR (`<EditorialHeading kerningMap={...} />`)
 *
 * Usage:
 *   node scripts/prekern_html.mjs dist/index.html
 *   node scripts/prekern_html.mjs dist/index.html -o dist/index.kerned.html
 *   node scripts/prekern_html.mjs dist/*.html dist/**\/*.html
 *   node scripts/prekern_html.mjs dist/**\/*.html --emit-map kerning-map.json [--no-write]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchChromeCdp } from "./lib/cdp.mjs";
import { getMediumPreset, MEDIUM_PRESET_NAMES, resolveTrackingEm, formatEmValue } from "../web/core/presets.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(__dirname);

export function parsePrekernArgs(argv) {
  const opts = {
    inputs: [],
    output: "",
    emitMap: "",
    writeHtml: true,
    jpFont: "",
    latinFont: "",
    fontWeight: 0,
    fontSizePx: 0,
    preset: "",
    strength: "",
    tracking: "",
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if ((a === "-o" || a === "--output") && argv[i + 1]) opts.output = argv[++i];
    else if (a === "--emit-map" && argv[i + 1]) opts.emitMap = argv[++i];
    else if (a === "--no-write") opts.writeHtml = false;
    else if (a === "--jp" && argv[i + 1]) opts.jpFont = argv[++i];
    else if (a === "--en" && argv[i + 1]) opts.latinFont = argv[++i];
    else if (a === "--weight" && argv[i + 1]) opts.fontWeight = parseInt(argv[++i], 10) || 0;
    else if (a === "--size" && argv[i + 1]) opts.fontSizePx = parseFloat(argv[++i]) || 0;
    else if (a === "--preset" && argv[i + 1]) {
      const name = argv[++i];
      const def = getMediumPreset(name);
      if (!def) {
        throw new Error(`Unknown --preset "${name}". Available: ${MEDIUM_PRESET_NAMES.join(", ")}`);
      }
      opts.preset = def.id;
    } else if (a === "--strength" && argv[i + 1]) opts.strength = argv[++i];
    else if (a === "--tracking" && argv[i + 1]) opts.tracking = formatEmValue(resolveTrackingEm(argv[++i], 0));
    else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else {
      opts.inputs.push(a);
    }
  }
  if (opts.output && opts.inputs.length > 1) {
    throw new Error("`-o/--output` can only be used with a single input HTML file. Omit `-o` to update multiple files in-place.");
  }
  return opts;
}

function printUsage() {
  console.log(
    `Usage: node scripts/prekern_html.mjs <file1.html> [file2.html ...] [-o output.html] [--emit-map map.json] [--no-write] [--preset ${MEDIUM_PRESET_NAMES.join("|")}] [--strength 0..1|book|editorial|display|poster] [--tracking 0.14em] [--jp "<JP>"] [--en "<Latin>"] [--weight 400] [--size 16]`
  );
}

async function main() {
  const opts = parsePrekernArgs(process.argv);
  if (opts.help || opts.inputs.length === 0) {
    printUsage();
    process.exit(opts.help ? 0 : 1);
  }

  const absInputs = opts.inputs.map((p) => path.resolve(p));
  for (const abs of absInputs) {
    if (!fs.existsSync(abs)) {
      throw new Error(`Input HTML file not found: ${abs}`);
    }
  }

  const modUrl = pathToFileURL(path.join(REPO_ROOT, "web", "optical-kerning.mjs")).href;
  const waoUrl = pathToFileURL(path.join(REPO_ROOT, "web", "wao-calibrate.mjs")).href;
  const waoOpts = {};
  if (opts.jpFont) waoOpts.jpFont = opts.jpFont;
  if (opts.latinFont) waoOpts.latinFont = opts.latinFont;
  if (opts.fontWeight > 0) waoOpts.fontWeight = opts.fontWeight;
  if (opts.fontSizePx > 0) waoOpts.fontSizePx = opts.fontSizePx;

  const cdp = await launchChromeCdp({
    prefix: "jp-ed-prekern-",
    extraArgs: ["--allow-file-access-from-files"],
  });

  const mergedMap = {};

  try {
    const { targetInfos } = await cdp.call("Target.getTargets");
    const pageTarget = targetInfos.find((t) => t.type === "page");
    const { sessionId } = await cdp.call("Target.attachToTarget", {
      targetId: pageTarget.targetId,
      flatten: true,
    });
    await cdp.call("Page.enable", {}, sessionId);
    await cdp.call("Runtime.enable", {}, sessionId);

    for (const absIn of absInputs) {
      const absOut = opts.output ? path.resolve(opts.output) : absIn;
      await cdp.navigateAndWait(pathToFileURL(absIn).href, sessionId);

      const evalRes = await cdp.call(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            const optMod = await import(${JSON.stringify(modUrl)});
            const waoMod = await import(${JSON.stringify(waoUrl)});
            const cliPreset = ${JSON.stringify(opts.preset)};
            const cliStrength = ${JSON.stringify(opts.strength)};
            const cliTracking = ${JSON.stringify(opts.tracking)};
            if (cliPreset && document.body && !document.body.hasAttribute("data-ed-preset")) {
              document.body.setAttribute("data-ed-preset", cliPreset);
            }
            if (cliStrength) {
              for (const el of document.querySelectorAll(".ed-optical")) {
                if (!el.hasAttribute("data-ed-strength")) el.setAttribute("data-ed-strength", cliStrength);
              }
            }
            if (cliTracking) {
              for (const el of document.querySelectorAll(".ed-optical")) {
                if (!el.style.getPropertyValue("--ed-tracking")) el.style.setProperty("--ed-tracking", cliTracking);
              }
            }
            await waoMod.autoCalibrateWao(${JSON.stringify(waoOpts)});
            const updated = await optMod.hydrateOpticalElements(document);
            const map = {};
            if (${JSON.stringify(Boolean(opts.emitMap))}) {
              for (const optEl of document.querySelectorAll(".ed-optical")) {
                const vis = optEl.querySelector('[aria-hidden="true"]');
                if (!vis) continue;
                const units = Array.from(vis.querySelectorAll("[data-ed-u]"));
                if (units.length < 2) continue;
                const key = units.map((u) => u.textContent || "").join("");
                map[key] = units.map((u) => {
                  const wr = parseFloat(u.style.getPropertyValue("--ed-wao-right") || "0") || 0;
                  const ls = parseFloat(u.style.letterSpacing || "0") || 0;
                  const v = Math.abs(wr) >= 0.004 ? wr : ls;
                  return Number(v.toFixed(4));
                });
              }
            }
            document.querySelectorAll("canvas[aria-hidden='true'], [data-ed-probe='1']").forEach((el) => el.remove());
            return {
              updated,
              map,
              html: ${JSON.stringify(opts.writeHtml)} ? ("<!DOCTYPE html>\\n" + document.documentElement.outerHTML) : "",
            };
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );

      if (evalRes.exceptionDetails) {
        throw new Error(
          `${absIn}: ${evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text}`
        );
      }

      const { html, map } = evalRes.result.value;
      if (opts.emitMap && map) Object.assign(mergedMap, map);
      if (opts.writeHtml) {
        fs.mkdirSync(path.dirname(absOut), { recursive: true });
        fs.writeFileSync(absOut, html, "utf8");
      }
    }

    if (opts.emitMap) {
      const absMap = path.resolve(opts.emitMap);
      fs.mkdirSync(path.dirname(absMap), { recursive: true });
      fs.writeFileSync(absMap, JSON.stringify(mergedMap, null, 2) + "\n", "utf8");
    }
  } finally {
    await cdp.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    if (err?.code === "ERR_CDP_SIGNAL_ABORT") return;
    console.error("prekern_html error:", err.message || err);
    if (!process.exitCode) process.exitCode = 1;
  });
}
