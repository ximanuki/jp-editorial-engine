#!/usr/bin/env node
/**
 * calibrate_fonts.mjs — Build-Time Zero-CLS Wao-Konshoku Font-Pair Calibrator CLI (Chapter 6)
 *
 * Measures ANY `(Japanese Font, Latin Font)` combination (system fonts, local fonts, or Google Fonts!)
 * via Headless Chrome Canvas pixel scanning and outputs exact zero-CLS `@font-face { size-adjust }`
 * and `:root` CSS custom properties (`--ed-latin-scale`, `--ed-latin-shift`, `--ed-latin-word-space`).
 *
 * Usage:
 *   node scripts/calibrate_fonts.mjs --jp "Hiragino Sans" --en "Georgia"
 *   node scripts/calibrate_fonts.mjs --jp "Noto Sans JP" --en "Inter" --google-fonts
 *   node scripts/calibrate_fonts.mjs --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro" --json
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { computeWaoHarmonyFromMetrics, formatCalibratedCss } from "../web/wao-calibrate.mjs";

function findChrome() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  for (const c of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"]) {
    try {
      const p = execFileSync(process.platform === "win32" ? "where" : "which", [c], { stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim()
        .split(/\r?\n/)[0];
      if (p && fs.existsSync(p)) return p;
    } catch {}
  }
  for (const p of [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ]) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome/Chromium not found. Set CHROME_BIN.");
}

function parseArgs(argv) {
  const opts = { jp: "Hiragino Sans", en: "Inter", weight: 400, googleFonts: false, json: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--jp" && argv[i + 1]) opts.jp = argv[++i];
    else if (a === "--en" && argv[i + 1]) opts.en = argv[++i];
    else if (a === "--weight" && argv[i + 1]) opts.weight = parseInt(argv[++i], 10) || 400;
    else if (a === "--google-fonts") opts.googleFonts = true;
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") {
      console.log('Usage: node scripts/calibrate_fonts.mjs --jp "<JP Font>" --en "<Latin Font>" [--google-fonts] [--weight 400] [--json]');
      process.exit(0);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  const chromeBin = findChrome();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-cal-"));

  const gfLinks = opts.googleFonts
    ? `<link rel="preconnect" href="https://fonts.googleapis.com">
       <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(opts.jp)}:wght@${opts.weight}&family=${encodeURIComponent(opts.en)}:wght@${opts.weight}&display=block">`
    : "";

  const probeHtml = `<!doctype html><html><head><meta charset="utf-8">${gfLinks}</head><body></body></html>`;
  const htmlPath = path.join(tmpDir, "probe.html");
  fs.writeFileSync(htmlPath, probeHtml);

  const args = ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${tmpDir}`, "about:blank"];
  if (typeof process.geteuid === "function" && process.geteuid() === 0) args.unshift("--no-sandbox");
  const proc = spawn(chromeBin, args, { stdio: ["ignore", "ignore", "pipe"] });

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = "";
      const t = setTimeout(() => reject(new Error("Chrome launch timeout")), 10000);
      proc.stderr.on("data", (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(t);
          resolve(m[1]);
        }
      });
    });

    const ws = new WebSocket(wsUrl);
    await new Promise((r, rej) => {
      ws.addEventListener("open", r);
      ws.addEventListener("error", rej);
    });
    let seq = 0;
    const call = (method, params = {}, sessionId = undefined) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        const onMsg = (ev) => {
          const msg = JSON.parse(String(ev.data));
          if (msg.id === id) {
            ws.removeEventListener("message", onMsg);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
          }
        };
        ws.addEventListener("message", onMsg);
        ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
      });

    const { targetId } = await call("Target.createTarget", { url: pathToFileURL(htmlPath).href });
    const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
    await call("Page.enable", {}, sessionId);
    await call("Runtime.enable", {}, sessionId);

    for (let i = 0; i < 60; i++) {
      const r = await call("Runtime.evaluate", { expression: "document.readyState", returnByValue: true }, sessionId);
      if (r?.result?.value === "complete") break;
      await new Promise((r2) => setTimeout(r2, 100));
    }

    const expr = `(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const S = 160, baseY = 180, W = 280, H = 260;
      const c = document.createElement("canvas"); c.width = W; c.height = H;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      function mBox(chars, fam) {
        let tSum = 0, bSum = 0, n = 0;
        for (const ch of chars) {
          ctx.clearRect(0, 0, W, H);
          ctx.fillStyle = "#000";
          ctx.textBaseline = "alphabetic";
          ctx.font = "${opts.weight} " + S + "px " + JSON.stringify(fam);
          ctx.fillText(ch, 50, baseY);
          const d = ctx.getImageData(0, 0, W, H).data;
          let yMin = H, yMax = 0;
          for (let y = 0; y < H; y++) {
            const r = y * W * 4;
            for (let x = 0; x < W; x++) {
              if (d[r + x * 4 + 3] > 40) {
                if (y < yMin) yMin = y;
                if (y > yMax) yMax = y;
              }
            }
          }
          if (yMax > yMin) { tSum += (baseY - yMin) / S; bSum += (baseY - yMax) / S; n++; }
        }
        return n ? { topEm: tSum / n, bottomEm: bSum / n, heightEm: (tSum - bSum) / n } : { topEm: 0.78, bottomEm: -0.10, heightEm: 0.88 };
      }
      const jp = mBox(["国", "東", "永", "あ"], ${JSON.stringify(opts.jp)});
      const cap = mBox(["H", "I", "E"], ${JSON.stringify(opts.en)});
      const xh = mBox(["x", "z", "v"], ${JSON.stringify(opts.en)});
      ctx.font = "${opts.weight} " + S + "px " + JSON.stringify(${JSON.stringify(opts.en)});
      const sp = ctx.measureText(" ").width / S;
      return { jp, cap, xh, sp };
    })()`;

    const evalRes = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
    const raw = evalRes?.result?.value;
    ws.close();

    const isSerif = /serif|mincho|明朝|garamond|times|georgia|cormorant|playfair/i.test(`${opts.jp} ${opts.en}`);
    const harmony = computeWaoHarmonyFromMetrics(
      { faceHeightEm: raw.jp.heightEm, bottomEm: raw.jp.bottomEm },
      { capHeightEm: raw.cap.heightEm, xHeightEm: raw.xh.heightEm, spaceAdvanceEm: raw.sp },
      isSerif ? "serif" : "sans"
    );

    if (opts.json) {
      console.log(JSON.stringify({ jpFont: opts.jp, latinFont: opts.en, ...harmony }, null, 2));
    } else {
      console.log(formatCalibratedCss(opts.en, opts.jp, harmony));
      console.log(`\n/* Measured Geometry: JP face=${harmony.measured.jpFaceHeightEm}em (bottom=${harmony.measured.jpBottomEm}em) | Latin Cap=${harmony.measured.latinCapHeightEm}em, x=${harmony.measured.latinXHeightEm}em, space=${harmony.measured.latinSpaceAdvanceEm}em */`);
    }
  } finally {
    try { proc.kill("SIGKILL"); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
