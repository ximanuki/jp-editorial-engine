#!/usr/bin/env node
/**
 * render_readme_assets.mjs
 *
 * Reproducible Darkroom & Silver Gelatin monograph asset generator for jp-editorial-engine.
 * Renders all README visuals and the 1280x640 OGP / GitHub Social Preview live in Headless Chrome
 * using the repo's real `web/editorial.mjs`, `web/optical-kerning.mjs`, `web/wao-calibrate.mjs`,
 * and `assets/editorial-web.css` over a temporary local HTTP server (zero external npm dependencies).
 *
 * Usage:
 *   node tools/render_readme_assets.mjs [--review-dir path/to/review-pack]
 *   node tools/render_readme_assets.mjs --only og-card [--all-light-preview-dir path/to/out]
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(REPO_ROOT, "assets");

function parseArg(argv, flag, envKey) {
  const idx = argv.indexOf(flag);
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  if (envKey && process.env[envKey]) return process.env[envKey];
  return null;
}

function parseReviewDir(argv) {
  const val = parseArg(argv, "--review-dir", "README_REVIEW_DIR");
  return val ? path.resolve(val) : null;
}

function parseAllLightPreviewDir(argv) {
  const val = parseArg(argv, "--all-light-preview-dir", "README_ALL_LIGHT_PREVIEW_DIR");
  return val ? path.resolve(val) : null;
}

function parseOnlyIds(argv) {
  const val = parseArg(argv, "--only", null);
  if (!val) return null;
  return new Set(
    val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

const ASSETS = [
  { id: "hero-dark", file: "hero-banner-dark.png", reviewFile: "03_hero_banner_dark.png", width: 1600, height: 380, dpr: 2 },
  { id: "hero-light", file: "hero-banner-light.png", reviewFile: "04_hero_banner_light.png", width: 1600, height: 380, dpr: 2 },
  { id: "demo-dark", file: "live-demo-banner-dark.png", reviewFile: "05_live_demo_banner_dark.png", width: 1600, height: 615, dpr: 2 },
  { id: "demo-light", file: "live-demo-banner-light.png", reviewFile: "06_live_demo_banner_light.png", width: 1600, height: 615, dpr: 2 },
  { id: "fig01-dark", file: "specimen-comparison-dark.png", reviewFile: "07_fig01_specimen_dark.png", width: 1600, height: 800, dpr: 2 },
  { id: "fig01-light", file: "specimen-comparison-light.png", reviewFile: "08_fig01_specimen_light.png", width: 1600, height: 800, dpr: 2 },
  { id: "fig02-dark", file: "spacing-proof-dark.png", reviewFile: "09_fig02_spacing_dark.png", width: 1600, height: 650, dpr: 2 },
  { id: "fig02-light", file: "spacing-proof-light.png", reviewFile: "10_fig02_spacing_light.png", width: 1600, height: 650, dpr: 2 },
  { id: "fig03-dark", file: "architecture-flow-dark.png", reviewFile: "11_fig03_architecture_dark.png", width: 1600, height: 600, dpr: 2 },
  { id: "fig03-light", file: "architecture-flow-light.png", reviewFile: "12_fig03_architecture_light.png", width: 1600, height: 600, dpr: 2 },
  { id: "og-card", file: "og-image.png", reviewFile: "13_og_social_preview_1280x640.png", width: 1280, height: 640, dpr: 1 },
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function findChromeBinary() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const cmds = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"];
  for (const cmd of cmds) {
    try {
      const out = execFileSync("which", [cmd], { stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim()
        .split(/\r?\n/)[0];
      if (out && fs.existsSync(out)) return out;
    } catch {
      // ignore
    }
  }
  const paths = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ];
  for (const p of paths) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome/Chromium binary not found.");
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (e) => reject(e));
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) fn(msg.params);
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
  }

  async send(method, params = {}, sessionId = undefined) {
    await this.ready;
    const id = ++this.seq;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function launchHeadlessCDP(chromeBin) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-assets-cdp-"));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    "--font-render-hinting=none",
    "--disable-lcd-text",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ];
  const proc = spawn(chromeBin, args, { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => reject(new Error(`Timed out launching Chrome: ${stderrBuf}`)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderrBuf}`));
    });
  });

  const cleanup = () => {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };
  return { wsUrl, cleanup };
}

function buildAssetsHtml() {
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>jp-editorial-engine README Monograph Asset Renderer</title>
  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/400.css" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/700.css" />
  <link
    href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Shippori+Mincho:wght@400;500;600;700&display=swap"
    rel="stylesheet"
  />
  <link rel="stylesheet" href="/assets/editorial-web.css" />
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #000;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }

    :root {
      --font-serif: "Newsreader", "Shippori Mincho", serif;
      --font-cjk-serif: "Shippori Mincho", "Newsreader", serif;
      --font-sans: "LINE Seed JP", -apple-system, BlinkMacSystemFont, sans-serif;
      --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
    }

    .plate-canvas {
      position: relative;
      overflow: hidden;
      flex-shrink: 0;
      font-family: var(--font-sans);
      background: var(--bg);
      color: var(--ink);
    }

    /* Darkroom Palette */
    .theme-dark {
      --bg: #0a0a0a;
      --bg-gh: #0d1117;
      --surface: #121211;
      --surface-alt: #161615;
      --surface-cta: #151514;
      --ink: #f4f4f0;
      --ink-secondary: #babab2;
      --ink-muted: #9a9a92;
      --ink-before: #b6b6ae;
      --hairline: #2a2a27;
      --hairline-mid: #3d3d38;
      --hairline-strong: #5c5c55;
      --guide-subtle: rgba(255, 255, 255, 0.13);
      --guide-before: rgba(255, 255, 255, 0.34);
      --jade: #36a58d;
      --jade-soft: rgba(54, 165, 141, 0.14);
      --fault: #c96f5b;
    }

    /* Silver Paper Palette */
    .theme-light {
      --bg: #f7f7f4;
      --bg-gh: #ffffff;
      --surface: #efefe9;
      --surface-alt: #fafaf7;
      --surface-cta: #efefe9;
      --ink: #121211;
      --ink-secondary: #3e3e39;
      --ink-muted: #585851;
      --ink-before: #484842;
      --hairline: #d4d4cc;
      --hairline-mid: #b2b2a8;
      --hairline-strong: #2a2a26;
      --guide-subtle: rgba(18, 18, 17, 0.12);
      --guide-before: rgba(18, 18, 17, 0.34);
      --jade: #1b6b5a;
      --jade-soft: rgba(27, 107, 90, 0.10);
      --fault: #9e3e29;
    }

    /* Strictly unmodified raw browser text for BEFORE comparisons */
    .specimen-raw-before {
      letter-spacing: normal !important;
      font-feature-settings: normal !important;
      font-kerning: auto !important;
      font-variant-numeric: normal !important;
      text-autospace: no-autospace !important;
      --ed-irradiation-offset: 0em !important;
      --ed-tone-offset: 0em !important;
      --ed-fit-offset: 0em !important;
    }

    .jade-sq {
      display: inline-block;
      width: 6px;
      height: 6px;
      background: var(--jade);
      flex-shrink: 0;
    }

    /* 35mm corner registration marks */
    .reg-mark { position: absolute; pointer-events: none; }
    .reg-tl-h { top: 16px; left: 4px; width: 9px; height: 1px; background: var(--hairline-strong); }
    .reg-tl-v { top: 4px; left: 16px; width: 1px; height: 9px; background: var(--hairline-strong); }
    .reg-tr-h { top: 16px; right: 4px; width: 9px; height: 1px; background: var(--hairline-strong); }
    .reg-tr-v { top: 4px; right: 16px; width: 1px; height: 9px; background: var(--hairline-strong); }
    .reg-bl-h { bottom: 16px; left: 4px; width: 9px; height: 1px; background: var(--hairline-strong); }
    .reg-bl-v { bottom: 4px; left: 16px; width: 1px; height: 9px; background: var(--hairline-strong); }
    .reg-br-h { bottom: 16px; right: 4px; width: 9px; height: 1px; background: var(--hairline-strong); }
    .reg-br-v { bottom: 4px; right: 16px; width: 1px; height: 9px; background: var(--hairline-strong); }

    /* Shared Monograph Plate Header */
    .plate-header {
      height: 58px;
      border-bottom: 1px solid var(--hairline);
      background: var(--surface);
      padding: 0 36px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 18px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .plate-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      color: var(--ink);
    }
    .plate-fig-num {
      color: var(--jade);
      font-weight: 600;
    }
    .plate-header-sep {
      color: var(--hairline-strong);
    }
    .plate-header-right {
      color: var(--ink-muted);
      font-size: 17px;
      letter-spacing: 0.04em;
    }

    /* =========================================================================
       1. HERO MASTHEAD (1600 x 380)
       ========================================================================= */
    .hero-plate {
      width: 1600px;
      height: 380px;
      padding: 16px;
    }
    .hero-frame {
      width: 100%;
      height: 100%;
      border: 1px solid var(--hairline-mid);
      display: grid;
      grid-template-rows: 52px 1fr;
    }
    .hero-top {
      border-bottom: 1px solid var(--hairline);
      background: var(--surface);
      padding: 0 38px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 17px;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--ink-muted);
    }
    .hero-top-left {
      display: flex;
      align-items: center;
      gap: 11px;
      color: var(--ink);
      font-weight: 500;
    }
    .hero-body {
      display: grid;
      grid-template-columns: 60% 40%;
      height: 100%;
    }
    .hero-left {
      border-right: 1px solid var(--hairline);
      padding: 34px 44px 36px 42px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .hero-wordmark {
      display: flex;
      align-items: baseline;
      gap: 18px;
      margin: 0;
      font-family: var(--font-serif);
      font-size: 62px;
      font-weight: 500;
      letter-spacing: -0.025em;
      line-height: 1.05;
      color: var(--ink);
    }
    .hero-version {
      font-style: italic;
      font-weight: 400;
      font-size: 42px;
      color: var(--ink-muted);
      letter-spacing: -0.01em;
    }
    .hero-tagline-wrap {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .hero-tagline-jp {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 28px;
      font-weight: 500;
      line-height: 1.35;
      color: var(--ink);
      white-space: nowrap;
    }
    .hero-tagline-en {
      margin: 0;
      font-family: var(--font-mono);
      font-size: 17px;
      color: var(--ink-muted);
      letter-spacing: 0.02em;
    }
    .hero-right {
      display: grid;
      grid-template-rows: 1fr 1fr 1fr;
      background: var(--bg);
    }
    .hero-ledger-row {
      padding: 0 36px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 5px;
    }
    .hero-ledger-row + .hero-ledger-row {
      border-top: 1px solid var(--hairline);
    }
    .hero-ledger-k {
      font-family: var(--font-mono);
      font-size: 16px;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--ink-muted);
    }
    .hero-ledger-v {
      font-family: var(--font-sans);
      font-size: 21px;
      font-weight: 400;
      color: var(--ink);
      line-height: 1.25;
    }

    /* =========================================================================
       2. LIVE DEMO BANNER — PLAN B (1600 x 615)
       ========================================================================= */
    .plan-b {
      width: 1600px;
      height: 615px;
      padding: 16px;
    }
    .plan-b-frame {
      width: 100%;
      height: 100%;
      border: 1px solid var(--hairline-mid);
      display: grid;
      grid-template-rows: 72px 1fr;
    }
    .bench-strip {
      border-bottom: 1px solid var(--hairline);
      display: grid;
      grid-template-columns: 35% 43% 22%;
      background: var(--surface);
    }
    .bench-param {
      display: flex;
      align-items: center;
      padding: 0 28px;
      font-family: var(--font-mono);
      font-size: 20px;
      font-weight: 500;
      color: var(--ink-secondary);
      white-space: nowrap;
    }
    .bench-param + .bench-param { border-left: 1px solid var(--hairline); }
    .bench-param-fonts { color: var(--ink); letter-spacing: 0.01em; }
    .bench-slider-wrap {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      font-variant-numeric: tabular-nums;
    }
    .bench-slider-track {
      position: relative;
      flex: 1;
      height: 1px;
      background: var(--hairline-strong);
      min-width: 96px;
    }
    .bench-slider-knob {
      position: absolute;
      top: 50%;
      left: 56%;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--jade);
      transform: translate(-50%, -50%);
    }
    .bench-modes {
      justify-content: center;
      gap: 14px;
      font-family: var(--font-sans);
      font-size: 22px;
    }
    .bench-mode-active {
      color: var(--ink);
      font-weight: 700;
      padding-bottom: 3px;
      border-bottom: 2px solid var(--ink);
    }
    .bench-mode-sep { color: var(--hairline-strong); font-family: var(--font-mono); }
    .bench-mode-inactive { color: var(--ink-muted); font-weight: 400; }
    .bench-body {
      display: grid;
      grid-template-columns: 64.5% 35.5%;
      height: 100%;
    }
    .bench-stage {
      border-right: 1px solid var(--hairline);
      padding: 36px 52px 34px 48px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: var(--bg);
      min-width: 0;
    }
    .bench-stage-kicker {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 20px;
      font-weight: 500;
      letter-spacing: 0.05em;
      color: var(--ink-muted);
      text-transform: uppercase;
    }
    .bench-heading-wrap { margin: 8px 0 10px 0; }
    .bench-heading {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 43px;
      font-weight: 600;
      line-height: 1.28;
      color: var(--ink);
      white-space: nowrap;
    }
    .bench-prose-box {
      position: relative;
      padding-right: 14px;
      margin-top: 4px;
    }
    .bench-prose {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 24px;
      font-weight: 400;
      line-height: 1.78;
      color: var(--ink-secondary);
      max-width: 890px;
    }
    .bench-flush-rule {
      position: absolute;
      top: 6px;
      bottom: 6px;
      right: 0;
      width: 2px;
      background: var(--jade);
    }
    .bench-flush-cap-top, .bench-flush-cap-bot {
      position: absolute;
      right: -4px;
      width: 10px;
      height: 1px;
      background: var(--jade);
    }
    .bench-flush-cap-top { top: 6px; }
    .bench-flush-cap-bot { bottom: 6px; }
    .bench-stage-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 16px;
      border-top: 1px solid var(--hairline);
      font-family: var(--font-mono);
      font-size: 20px;
      color: var(--ink-muted);
      font-variant-numeric: tabular-nums;
    }
    .bench-stage-foot .jade-val { color: var(--jade); font-weight: 600; }
    .bench-right { display: grid; grid-template-rows: 46% 54%; }
    .bench-telemetry {
      border-bottom: 1px solid var(--hairline);
      padding: 28px 36px 24px 36px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: var(--bg);
    }
    .bench-telem-title {
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: var(--font-mono);
      font-size: 20px;
      font-weight: 500;
      letter-spacing: 0.06em;
      color: var(--ink-muted);
      text-transform: uppercase;
    }
    .bench-telem-rows { display: flex; flex-direction: column; }
    .bench-telem-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      padding: 11px 0;
      border-top: 1px solid var(--hairline);
      font-family: var(--font-mono);
      font-size: 20px;
      font-variant-numeric: tabular-nums;
    }
    .bench-telem-row .k { color: var(--ink-muted); }
    .bench-telem-row .v { color: var(--ink); font-weight: 500; }
    .bench-cta-cell {
      padding: 34px 36px 32px 36px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: var(--surface-cta);
    }
    .bench-cta-top { display: flex; flex-direction: column; gap: 14px; }
    .bench-cta-title {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-serif);
      font-size: 36px;
      font-weight: 500;
      line-height: 1.15;
      color: var(--ink);
      letter-spacing: -0.01em;
    }
    .bench-cta-title .arrow {
      font-family: var(--font-mono);
      font-size: 34px;
      font-weight: 600;
      color: var(--jade);
    }
    .bench-cta-jp {
      font-family: var(--font-sans);
      font-size: 23px;
      font-weight: 400;
      color: var(--ink-secondary);
      line-height: 1.4;
    }
    .bench-cta-url-bar {
      padding-top: 18px;
      border-top: 1px solid var(--hairline-mid);
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 20px;
      color: var(--ink-muted);
    }
    .bench-cta-url-bar .live-tag {
      color: var(--jade);
      font-weight: 600;
      letter-spacing: 0.06em;
    }

    /* =========================================================================
       3. FIG. 01 — SPECIMEN COMPARISON (1600 x 800)
       ========================================================================= */
    .fig01-plate {
      width: 1600px;
      height: 800px;
      padding: 16px;
    }
    .fig01-frame {
      width: 100%;
      height: 100%;
      border: 1px solid var(--hairline-mid);
      display: grid;
      grid-template-rows: 58px 236px 1fr;
    }
    .fig01-bay1 {
      border-bottom: 1px solid var(--hairline);
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .fig01-h-col {
      padding: 22px 36px 24px 36px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .fig01-h-col + .fig01-h-col {
      border-left: 1px solid var(--hairline);
      background: var(--surface);
    }
    .bay-kicker {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 16px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ink-muted);
      font-variant-numeric: tabular-nums;
    }
    .bay-kicker-left {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .bay-kicker-left.is-after { color: var(--ink); font-weight: 500; }
    .bay-kicker .jade-val { color: var(--jade); font-weight: 600; }
    .fig01-h-specimen {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 35px;
      font-weight: 600;
      line-height: 1.3;
      white-space: nowrap;
      display: inline-block;
      align-self: flex-start;
    }
    .fig01-h-specimen.is-raw { color: var(--ink-before); }
    .fig01-h-specimen.is-after { color: var(--ink); }
    .fig01-h-note {
      font-family: var(--font-sans);
      font-size: 17px;
      color: var(--ink-muted);
      line-height: 1.4;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 12px;
      border-top: 1px solid var(--hairline);
    }
    .fig01-h-note .mono {
      font-family: var(--font-mono);
      font-size: 16px;
      font-variant-numeric: tabular-nums;
    }
    .fig01-h-note .jade-val { color: var(--jade); font-weight: 600; }

    .fig01-lower {
      display: grid;
      grid-template-columns: 56% 44%;
      min-height: 0;
    }
    .fig01-bay2 {
      border-right: 1px solid var(--hairline);
      padding: 24px 36px 24px 36px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .fig01-prose-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 32px;
      margin: 14px 0;
      flex: 1;
      align-items: start;
    }
    .prose-col {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .prose-col-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--hairline);
      font-family: var(--font-mono);
      font-size: 15px;
      letter-spacing: 0.05em;
      color: var(--ink-muted);
      text-transform: uppercase;
    }
    .prose-col-head.is-after {
      border-bottom-color: var(--jade);
      color: var(--ink);
    }
    .prose-col-head .jade-val { color: var(--jade); font-weight: 600; }
    .prose-col-head .fault-val { color: var(--fault); font-weight: 600; }
    .prose-sample-raw {
      margin: 0;
      width: 356px;
      font-family: var(--font-serif);
      font-size: 18px;
      line-height: 1.82;
      color: var(--ink-before);
      word-break: normal;
      text-align: justify;
      text-justify: inter-ideograph;
    }
    .prose-sample-raw .is-fractured {
      text-decoration: underline;
      text-decoration-color: var(--fault);
      text-decoration-thickness: 1.5px;
      text-underline-offset: 4px;
    }
    .prose-sample-engine-wrap {
      position: relative;
      width: 368px;
      padding-right: 12px;
    }
    .prose-sample-engine {
      margin: 0;
      width: 356px;
      font-family: var(--font-serif);
      font-size: 18px;
      line-height: 1.82;
      color: var(--ink);
    }
    .prose-flush-bar {
      position: absolute;
      top: 5px;
      bottom: 5px;
      right: 0;
      width: 2px;
      background: var(--jade);
    }
    .prose-col-foot {
      font-family: var(--font-sans);
      font-size: 16px;
      color: var(--ink-muted);
      line-height: 1.45;
    }

    .fig01-bay3 {
      padding: 24px 36px 24px 36px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: var(--surface);
      min-width: 0;
    }
    .fig01-vert-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin: 14px 0;
      flex: 1;
      align-items: stretch;
    }
    .vert-col {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .vert-stage-box {
      position: relative;
      height: 306px;
      border: 1px solid var(--hairline);
      background: var(--bg);
      padding: 18px 14px;
      display: flex;
      justify-content: center;
      align-items: stretch;
      overflow: hidden;
    }
    .vert-guide-top, .vert-guide-bot {
      position: absolute;
      left: 12px;
      right: 12px;
      height: 1px;
      pointer-events: none;
    }
    .vert-guide-top { top: 11px; background: var(--guide-subtle); }
    .vert-guide-bot { bottom: 11px; background: var(--guide-subtle); }
    .vert-col.is-after .vert-guide-top,
    .vert-col.is-after .vert-guide-bot {
      background: var(--jade);
      opacity: 0.72;
    }
    .vert-inner {
      writing-mode: vertical-rl;
      text-orientation: mixed;
      height: 100%;
      font-family: var(--font-cjk-serif);
      color: var(--ink);
    }
    .vert-inner.is-raw {
      color: var(--ink-before);
    }
    .vert-inner .ed-tcy {
      font-family: var(--font-serif);
      font-size: 0.92em;
    }
    .vert-h {
      margin: 0 0 0 18px;
      font-size: 20px;
      font-weight: 600;
      line-height: 1.35;
    }
    .vert-p {
      margin: 0 0 0 12px;
      font-size: 15.5px;
      line-height: 1.78;
    }
    .vert-p:last-child { margin-left: 0; }
    .vert-p.is-raw {
      text-align: left;
      word-break: normal;
    }

    /* =========================================================================
       4. FIG. 02 — 2D OPTICAL PAIRWISE SPACING PROOF (1600 x 650)
       ========================================================================= */
    .fig02-plate {
      width: 1600px;
      height: 650px;
      padding: 16px;
    }
    .fig02-frame {
      width: 100%;
      height: 100%;
      border: 1px solid var(--hairline-mid);
      display: grid;
      grid-template-rows: 58px 282px 1fr;
    }
    .fig02-upper {
      border-bottom: 1px solid var(--hairline);
      padding: 24px 42px 24px 42px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
      background: var(--bg);
    }
    .caliper-stage {
      position: relative;
      padding: 46px 0 42px 0;
    }
    .caliper-specimen {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 52px;
      font-weight: 600;
      line-height: 1.2;
      color: var(--ink);
      white-space: nowrap;
      display: inline-block;
      position: relative;
    }
    .caliper-overlay {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    .caliper-tick {
      position: absolute;
      width: 2px;
      background: var(--jade);
    }
    .caliper-label {
      position: absolute;
      transform: translateX(-50%);
      font-family: var(--font-mono);
      font-size: 16px;
      font-weight: 600;
      color: var(--jade);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      padding: 2px 6px;
      background: var(--bg);
      border: 1px solid var(--hairline-mid);
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
    }
    .caliper-pair {
      font-family: var(--font-cjk-serif);
      font-size: 13px;
      font-weight: 500;
      color: var(--ink-muted);
      letter-spacing: 0.02em;
    }
    .fig02-width-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 17px;
      color: var(--ink-muted);
      font-variant-numeric: tabular-nums;
    }
    .fig02-width-bar .jade-val { color: var(--jade); font-weight: 600; }

    .fig02-lower {
      display: grid;
      grid-template-columns: 56% 44%;
    }
    .fig02-wao {
      border-right: 1px solid var(--hairline);
      padding: 24px 42px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: var(--surface);
      min-width: 0;
    }
    .wao-pair-stack {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .wao-row {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .wao-row-label {
      font-family: var(--font-mono);
      font-size: 15px;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--ink-muted);
      display: flex;
      justify-content: space-between;
    }
    .wao-row-label.is-after { color: var(--ink); }
    .wao-row-label .jade-val { color: var(--jade); font-weight: 600; }
    .wao-line {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 32px;
      font-weight: 600;
      line-height: 1.28;
      white-space: nowrap;
    }
    .wao-line.is-raw { color: var(--ink-before); }
    .wao-line.is-after { color: var(--ink); }
    .wao-foot {
      font-family: var(--font-mono);
      font-size: 16px;
      color: var(--ink-muted);
      padding-top: 12px;
      border-top: 1px solid var(--hairline);
      font-variant-numeric: tabular-nums;
    }

    .fig02-invariants {
      padding: 24px 38px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: var(--bg);
    }
    .inv-table {
      display: flex;
      flex-direction: column;
    }
    .inv-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 12px 0;
      border-top: 1px solid var(--hairline);
      gap: 16px;
    }
    .inv-k {
      font-family: var(--font-mono);
      font-size: 16px;
      color: var(--ink-muted);
      white-space: nowrap;
    }
    .inv-v {
      font-family: var(--font-mono);
      font-size: 16px;
      color: var(--ink);
      font-weight: 500;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .inv-v.is-jade { color: var(--jade); font-weight: 600; }

    /* =========================================================================
       5. FIG. 03 — SYSTEM ARCHITECTURE MONOGRAPH (1600 x 600)
       ========================================================================= */
    .fig03-plate {
      width: 1600px;
      height: 600px;
      padding: 16px;
    }
    .fig03-frame {
      width: 100%;
      height: 100%;
      border: 1px solid var(--hairline-mid);
      display: grid;
      grid-template-rows: 58px 1fr 54px;
    }
    .arch-canvas {
      display: grid;
      grid-template-columns: 31% 39% 30%;
      position: relative;
      background: var(--bg);
    }
    .arch-col {
      padding: 26px 32px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .arch-col + .arch-col {
      border-left: 1px solid var(--hairline);
    }
    .arch-col.is-mid {
      background: var(--surface);
    }
    .arch-flow-arrow {
      position: absolute;
      top: 56%;
      transform: translate(-50%, -50%);
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 1px solid var(--hairline-mid);
      background: var(--bg);
      color: var(--ink-muted);
      font-family: var(--font-mono);
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 2;
    }
    .arch-flow-arrow.is-1 { left: 31%; }
    .arch-flow-arrow.is-2 { left: 70%; }
    .arch-col-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--hairline-mid);
      font-family: var(--font-mono);
      font-size: 16px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ink);
      font-weight: 500;
    }
    .arch-col-step {
      color: var(--jade);
      font-weight: 600;
    }
    .arch-cards {
      display: flex;
      flex-direction: column;
      gap: 14px;
      flex: 1;
      justify-content: center;
      margin-top: 14px;
    }
    .arch-card {
      border: 1px solid var(--hairline-mid);
      background: var(--bg);
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .arch-col:not(.is-mid) .arch-card {
      background: var(--surface);
    }
    .arch-card-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
    }
    .arch-card-title {
      font-family: var(--font-mono);
      font-size: 17px;
      font-weight: 600;
      color: var(--ink);
    }
    .arch-card-tag {
      font-family: var(--font-mono);
      font-size: 14px;
      color: var(--ink-muted);
      letter-spacing: 0.04em;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .arch-card-tag.is-jade { color: var(--jade); font-weight: 600; }
    .arch-card-desc {
      font-family: var(--font-sans);
      font-size: 16px;
      line-height: 1.48;
      color: var(--ink-secondary);
      word-break: keep-all;
      overflow-wrap: break-word;
    }
    .arch-footer {
      border-top: 1px solid var(--hairline);
      background: var(--surface);
      padding: 0 36px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 16px;
      color: var(--ink-muted);
    }
    .arch-footer-flow {
      display: flex;
      align-items: center;
      gap: 14px;
      color: var(--ink);
    }
    .arch-footer-arrow {
      color: var(--jade);
      font-weight: 600;
    }

    /* =========================================================================
       6. OGP / GITHUB SOCIAL PREVIEW (1280 x 640 @ 1x)
       ========================================================================= */
    .og-plate {
      width: 1280px;
      height: 640px;
      padding: 18px;
    }
    .og-plate.theme-light {
      --bg: #f7f7f4;
      --surface: #efefe9;
      --ink: #111211;
      --ink-secondary: #3e3e39;
      --ink-muted: #585851;
      --ink-before: #484842;
      --hairline: #d4d4cc;
      --hairline-mid: #b2b2a8;
      --hairline-strong: #2a2a26;
      --jade: #1b6b5a;
    }
    .og-frame {
      width: 100%;
      height: 100%;
      border: 1px solid var(--hairline-mid);
      display: grid;
      grid-template-rows: 58px 1fr 164px 66px;
    }
    .og-top {
      border-bottom: 1px solid var(--hairline);
      background: var(--surface);
      padding: 0 38px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 16px;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--ink-muted);
    }
    .og-top-left {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--ink);
      font-weight: 500;
    }
    .og-identity {
      border-bottom: 1px solid var(--hairline);
      padding: 34px 40px 28px 40px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 12px;
      background: var(--bg);
    }
    .og-title {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 62px;
      font-weight: 500;
      letter-spacing: -0.025em;
      line-height: 1.05;
      color: var(--ink);
      display: flex;
      align-items: baseline;
      gap: 18px;
    }
    .og-title .ver {
      font-style: italic;
      font-weight: 400;
      font-size: 40px;
      color: var(--ink-muted);
    }
    .og-sub {
      margin: 0;
      font-family: var(--font-sans);
      font-size: 22px;
      color: var(--ink-secondary);
      line-height: 1.4;
    }
    .og-proof {
      border-bottom: 1px solid var(--hairline);
      background: var(--surface);
      padding: 20px 40px;
      display: grid;
      grid-template-rows: 1fr 1fr;
      gap: 10px;
      align-items: center;
    }
    .og-proof-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 24px;
    }
    .og-proof-tag {
      font-family: var(--font-mono);
      font-size: 15px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ink-muted);
      width: 112px;
      flex-shrink: 0;
    }
    .og-proof-tag.is-after {
      color: var(--jade);
      font-weight: 600;
    }
    .og-proof-line-wrap {
      flex: 1;
      min-width: 0;
    }
    .og-proof-line {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 38px;
      font-weight: 600;
      line-height: 1.24;
      white-space: nowrap;
      display: inline-block;
    }
    .og-proof-line.is-raw { color: var(--ink-before); }
    .og-proof-line.is-after { color: var(--ink); }
    .og-proof-metric {
      font-family: var(--font-mono);
      font-size: 16px;
      color: var(--ink-muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .og-proof-metric .jade-val { color: var(--jade); font-weight: 600; }
    .og-foot {
      padding: 0 40px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 17px;
      color: var(--ink-muted);
      background: var(--bg);
    }
    .og-foot-url {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--ink);
      font-weight: 500;
    }
    .og-foot-url .arrow { color: var(--jade); font-weight: 600; }
  </style>
</head>
<body>
  <div id="mount" style="display:flex; flex-direction:column; gap:0;"></div>

  <script type="module">
    import { formatEditorialHtml, formatOpticalHeadingHtml } from "/web/editorial.mjs";
    import { hydrateOpticalElements, fitProseParagraphs, OPTICAL_MODEL } from "/web/optical-kerning.mjs";
    import { autoCalibrateWao } from "/web/wao-calibrate.mjs";

    const HERO_TAGLINE = "文字の呼吸を整えれば、言葉はもっと静かに届く。";
    const SPECIMEN_10YR = "10年後のスタンダードを、東京からつくる。";
    const SPECIMEN_WAO = "生成AI時代のEditorial Designと品質基準";

    const PLAN_B_PROSE =
      "プロダクトの信頼性は、機能の多さだけでなく画面上のテキストがどれだけストレスなく読めるかで決まります。スマートフォンからデスクトップまで幅が変化しても、最小語境界の改行と繊細な字間調整で端正な箱組みを保ちます。";
    const PLAN_B_PROTECT = ["プロダクト", "信頼性", "スマートフォン", "デスクトップ", "最小語境界", "箱組み"];

    const FIG01_PROSE =
      "読みやすい本文組版を実現するには、複合語や固有名詞の意味を途中で割らない改行制御と、行末を端正に揃える箱組みの両立が欠かせません。画面幅が絶えず変化する環境でも、語境界の保護と微細な字間調整を重ねることで静かな読書体験を保ちます。";
    const FIG01_PROTECT = ["本文組版", "複合語", "固有名詞", "改行制御", "箱組み", "画面幅", "環境", "語境界", "読書体験"];

    const V_HEAD = "12月4日・第35回AI会議";
    const V_P1 = "画面の上で長い日本語を読むとき、私たちは無意識に視線の速度を測っている。数字やUI・AIのような二文字略語が自然に正立し、天と地がぴたりと揃うとき、言葉そのものが立ち上がる。";

    function applyCalibration(el, cal) {
      if (!cal) return;
      const scale = cal.scale ?? 1;
      const shiftEm = cal.baselineShiftEm ?? 0;
      const capsRatio = cal.scale ? cal.capsScale / cal.scale : 0.96;
      el.style.setProperty("--ed-latin-scale", String(Number(scale.toFixed(4))));
      el.style.setProperty("--ed-latin-shift", \`\${Number(shiftEm.toFixed(4))}em\`);
      el.style.setProperty("--ed-latin-word-space", \`\${cal.wordSpaceAdjustEm ?? 0}em\`);
      el.style.setProperty("--ed-caps-scale", String(Number((scale * capsRatio).toFixed(4))));
      el.style.setProperty("--ed-caps-tracking", \`\${cal.capsTrackingEm ?? 0.045}em\`);
    }

    function extractSolvedDeltas(container) {
      const out = [];
      const units = Array.from(container.querySelectorAll("[data-ed-u]"));
      units.forEach((u, idx) => {
        const ls = parseFloat(u.style.letterSpacing || "0") || 0;
        const wr = parseFloat(u.style.getPropertyValue("--ed-wao-right") || "0") || 0;
        const val = Math.abs(wr) >= 0.004 ? wr : ls;
        const nextEl = units[idx + 1] || null;
        const nextText = nextEl?.textContent || "";
        if (Math.abs(val) >= 0.005) {
          out.push({ idx, char: u.textContent || "", next: nextText, pair: \`\${u.textContent || ""}\${nextText}\`, val, el: u, nextEl });
        }
      });
      return out;
    }

    function regMarksHtml() {
      return \`
        <span class="reg-mark reg-tl-h"></span><span class="reg-mark reg-tl-v"></span>
        <span class="reg-mark reg-tr-h"></span><span class="reg-mark reg-tr-v"></span>
        <span class="reg-mark reg-bl-h"></span><span class="reg-mark reg-bl-v"></span>
        <span class="reg-mark reg-br-h"></span><span class="reg-mark reg-br-v"></span>
      \`;
    }

    function createHero(theme) {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = \`hero-\${theme}\`;
      root.className = \`plate-canvas hero-plate theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        \${regMarksHtml()}
        <div class="hero-frame">
          <div class="hero-top">
            <span class="hero-top-left"><span class="jade-sq"></span><span>JP-EDITORIAL-ENGINE · EDITION 3.0</span></span>
            <span>2D OPTICAL CONTOUR · WAO CALIBRATION · HAKOGUMI</span>
          </div>
          <div class="hero-body">
            <div class="hero-left">
              <h1 class="hero-wordmark"><span>jp-editorial-engine</span><span class="hero-version">v3.0</span></h1>
              <div class="hero-tagline-wrap">
                <p class="hero-tagline-jp ed-heading" data-role="hero-tagline"></p>
                <p class="hero-tagline-en">Japanese &amp; Latin editorial typesetting for Responsive Web and Print PDF</p>
              </div>
            </div>
            <div class="hero-right">
              <div class="hero-ledger-row">
                <span class="hero-ledger-k">WEB RUNTIME · 0 KB DICTIONARY</span>
                <span class="hero-ledger-v">Next.js · Astro · React · Rehype</span>
              </div>
              <div class="hero-ledger-row">
                <span class="hero-ledger-k">2D PAIRWISE CONTOUR · 0 LOOKUP TABLES</span>
                <span class="hero-ledger-v">Optical Kerning · Companion-Latin WAO</span>
              </div>
              <div class="hero-ledger-row">
                <span class="hero-ledger-k">HAKOGUMI · VERTICAL-RL · PRINT PDF</span>
                <span class="hero-ledger-v">Auto-TCY · Janome + PyMuPDF Audit</span>
              </div>
            </div>
          </div>
        </div>
      \`;
      return root;
    }

    function createPlanB(theme) {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = \`demo-\${theme}\`;
      root.className = \`plate-canvas plan-b theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        <div class="plan-b-frame">
          <div class="bench-strip">
            <div class="bench-param bench-param-fonts">Newsreader + Shippori Mincho</div>
            <div class="bench-param">
              <div class="bench-slider-wrap">
                <span>Width: 375px</span>
                <span class="bench-slider-track"><span class="bench-slider-knob"></span></span>
                <span>1280px</span>
              </div>
            </div>
            <div class="bench-param bench-modes">
              <span class="bench-mode-active">横組み</span>
              <span class="bench-mode-sep">/</span>
              <span class="bench-mode-inactive">縦組み</span>
            </div>
          </div>
          <div class="bench-body">
            <div class="bench-stage">
              <div class="bench-stage-kicker">
                <span>OPTICAL HEADING + HAKOGUMI PROSE</span>
                <span data-role="b-wao-pill"></span>
              </div>
              <div class="bench-heading-wrap">
                <h2 class="bench-heading ed-heading" data-role="b-heading"></h2>
              </div>
              <div class="bench-prose-box">
                <p class="bench-prose ed-prose" data-role="b-prose"></p>
                <span class="bench-flush-rule"></span>
                <span class="bench-flush-cap-top"></span>
                <span class="bench-flush-cap-bot"></span>
              </div>
              <div class="bench-stage-foot">
                <span data-role="b-prose-diag"></span>
                <span><span class="jade-val">│</span> FLUSH RIGHT · 0 RAG</span>
              </div>
            </div>
            <div class="bench-right">
              <div class="bench-telemetry">
                <div class="bench-telem-title">
                  <span class="jade-sq"></span>
                  <span>MEASURED ENGINE OUTPUT</span>
                </div>
                <div class="bench-telem-rows">
                  <div class="bench-telem-row">
                    <span class="k">WAO SCALE</span>
                    <span class="v" data-role="b-telem-wao">—</span>
                  </div>
                  <div class="bench-telem-row">
                    <span class="k">PEAK KERN</span>
                    <span class="v" data-role="b-telem-peak">—</span>
                  </div>
                  <div class="bench-telem-row">
                    <span class="k">PROSE CANVAS</span>
                    <span class="v" data-role="b-telem-canvas">0 calls</span>
                  </div>
                </div>
              </div>
              <div class="bench-cta-cell">
                <div class="bench-cta-top">
                  <div class="bench-cta-title">
                    <span>Try your own text</span>
                    <span class="arrow">→</span>
                  </div>
                  <div class="bench-cta-jp">自分の文章・書体で試す</div>
                </div>
                <div class="bench-cta-url-bar">
                  <span>jp-editorial-engine.vercel.app</span>
                  <span class="live-tag">LIVE</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      \`;
      return root;
    }

    function createFig01(theme) {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = \`fig01-\${theme}\`;
      root.className = \`plate-canvas fig01-plate theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        \${regMarksHtml()}
        <div class="fig01-frame">
          <div class="plate-header">
            <div class="plate-header-left">
              <span class="jade-sq"></span>
              <span class="plate-fig-num">FIG. 01</span>
              <span class="plate-header-sep">/</span>
              <span>SPECIMEN COMPARISON · HEADING · BOX PROSE · VERTICAL-RL</span>
            </div>
            <span class="plate-header-right">REAL ENGINE OUTPUT · BEFORE VS AFTER</span>
          </div>

          <div class="fig01-bay1">
            <div class="fig01-h-col">
              <div class="bay-kicker">
                <span class="bay-kicker-left">01 · BEFORE · CSS DEFAULT · 35PX</span>
                <span data-role="f1-before-w"></span>
              </div>
              <p class="fig01-h-specimen is-raw specimen-raw-before" data-role="f1-before-h"></p>
              <div class="fig01-h-note">
                <span>読点・仮名・数字の余白が不均等に開く素のブラウザ描画</span>
                <span class="mono">letter-spacing: normal</span>
              </div>
            </div>
            <div class="fig01-h-col">
              <div class="bay-kicker">
                <span class="bay-kicker-left is-after"><span class="jade-sq"></span><span>01 · AFTER · JP-EDITORIAL-ENGINE · 35PX</span></span>
                <span data-role="f1-after-w"></span>
              </div>
              <p class="fig01-h-specimen is-after ed-heading" data-role="f1-after-h"></p>
              <div class="fig01-h-note">
                <span>実ピクセル2D輪郭と和欧較正で文字間リズムを均等化</span>
                <span class="mono" data-role="f1-after-peak"></span>
              </div>
            </div>
          </div>

          <div class="fig01-lower">
            <div class="fig01-bay2">
              <div class="bay-kicker">
                <span class="bay-kicker-left is-after">02 · HAKOGUMI BOX PROSE (356PX COLUMN)</span>
                <span data-role="f1-prose-canvas">0 CANVAS CALLS</span>
              </div>
              <div class="fig01-prose-grid">
                <div class="prose-col">
                  <div class="prose-col-head">
                    <span>BEFORE · CSS DEFAULT</span>
                    <span class="fault-val" data-role="f1-fracture-count"></span>
                  </div>
                  <p class="prose-sample-raw" data-role="f1-prose-raw"></p>
                  <div class="prose-col-foot">任意1文字で折り返すため複合語や名詞が語中で分断される</div>
                </div>
                <div class="prose-col">
                  <div class="prose-col-head is-after">
                    <span>AFTER · .ED-PROSE</span>
                    <span class="jade-val">0 SPLITS · 0 WIDOW</span>
                  </div>
                  <div class="prose-sample-engine-wrap">
                    <p class="prose-sample-engine ed-prose" data-role="f1-prose-eng"></p>
                    <span class="prose-flush-bar"></span>
                  </div>
                  <div class="prose-col-foot">最小語境界 &lt;wbr&gt; と微細追い込みで語中分断と短行落ちを防ぎ右端を揃える</div>
                </div>
              </div>
            </div>

            <div class="fig01-bay3">
              <div class="bay-kicker">
                <span class="bay-kicker-left is-after">03 · VERTICAL-RL &amp; AUTO-TCY</span>
                <span>CJK-FIRST AXIS</span>
              </div>
              <div class="fig01-vert-grid">
                <div class="vert-col">
                  <div class="prose-col-head">
                    <span>BEFORE · RAW</span>
                    <span>ROTATED</span>
                  </div>
                  <div class="vert-stage-box">
                    <span class="vert-guide-top"></span>
                    <span class="vert-guide-bot"></span>
                    <div class="vert-inner is-raw">
                      <h3 class="vert-h specimen-raw-before" data-role="f1-v-raw-h"></h3>
                      <p class="vert-p is-raw" data-role="f1-v-raw-p"></p>
                    </div>
                  </div>
                </div>
                <div class="vert-col is-after">
                  <div class="prose-col-head is-after">
                    <span>AFTER · AUTO-TCY</span>
                    <span class="jade-val">CENTERED</span>
                  </div>
                  <div class="vert-stage-box" data-role="f1-v-after-box">
                    <span class="vert-guide-top"></span>
                    <span class="vert-guide-bot"></span>
                    <div class="vert-inner" data-role="f1-v-after-inner">
                      <h3 class="vert-h ed-heading ed-vertical" data-role="f1-v-after-h"></h3>
                      <p class="vert-p ed-prose ed-vertical" data-role="f1-v-after-p"></p>
                    </div>
                  </div>
                </div>
              </div>
              <div class="prose-col-foot">12・35・AI・UIを縦中横で中心正立し、天地の揃いを維持</div>
            </div>
          </div>
        </div>
      \`;
      return root;
    }

    function createFig02(theme) {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = \`fig02-\${theme}\`;
      root.className = \`plate-canvas fig02-plate theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        \${regMarksHtml()}
        <div class="fig02-frame">
          <div class="plate-header">
            <div class="plate-header-left">
              <span class="jade-sq"></span>
              <span class="plate-fig-num">FIG. 02</span>
              <span class="plate-header-sep">/</span>
              <span>2D PAIRWISE CONTOUR PROOF · ZERO LOOKUP TABLES</span>
            </div>
            <span class="plate-header-right">MEASURED DIRECTLY FROM RENDERED GLYPH PIXELS</span>
          </div>

          <div class="fig02-upper">
            <div class="bay-kicker">
              <span class="bay-kicker-left is-after">LIVE MEASURED PAIRWISE DELTAS · NEWSREADER × SHIPPORI MINCHO (52PX)</span>
              <span data-role="f2-summary"></span>
            </div>
            <div class="caliper-stage" data-role="f2-stage">
              <p class="caliper-specimen ed-heading" data-role="f2-specimen"></p>
              <div class="caliper-overlay" data-role="f2-overlay"></div>
            </div>
            <div class="fig02-width-bar">
              <span data-role="f2-before-after-w"></span>
              <span data-role="f2-delta-count"></span>
            </div>
          </div>

          <div class="fig02-lower">
            <div class="fig02-wao">
              <div class="bay-kicker">
                <span class="bay-kicker-left is-after">COMPANION-LATIN WAO CALIBRATION &amp; GPOS PROTECTION</span>
                <span data-role="f2-wao-badge"></span>
              </div>
              <div class="wao-pair-stack">
                <div class="wao-row">
                  <div class="wao-row-label">
                    <span>BEFORE · CSS DEFAULT</span>
                    <span>UNSCALED · NO AUTOSPACE</span>
                  </div>
                  <p class="wao-line is-raw specimen-raw-before" data-role="f2-wao-before"></p>
                </div>
                <div class="wao-row">
                  <div class="wao-row-label is-after">
                    <span>AFTER · AUTO-CALIBRATED + 2D BOUNDARY</span>
                    <span class="jade-val" data-role="f2-wao-metrics"></span>
                  </div>
                  <p class="wao-line is-after ed-heading" data-role="f2-wao-after"></p>
                </div>
              </div>
              <div class="wao-foot">1 unbroken Latin run preserves native HarfBuzz GPOS kern &amp; ligatures</div>
            </div>

            <div class="fig02-invariants">
              <div class="bay-kicker">
                <span class="bay-kicker-left is-after"><span class="jade-sq"></span><span>PURE-MATH SOLVER CONSTANTS</span></span>
                <span>OPTICAL_MODEL</span>
              </div>
              <div class="inv-table">
                <div class="inv-row">
                  <span class="inv-k">CONTOUR ENVELOPE</span>
                  <span class="inv-v" data-role="f2-const-depth"></span>
                </div>
                <div class="inv-row">
                  <span class="inv-k">REFERENCE RHYTHM</span>
                  <span class="inv-v">Font&apos;s own kanji (国東永書)</span>
                </div>
                <div class="inv-row">
                  <span class="inv-k">CHARACTER TABLES</span>
                  <span class="inv-v is-jade">0 lookup tables (pure 2D)</span>
                </div>
                <div class="inv-row">
                  <span class="inv-k">MIN 2D CLEARANCE</span>
                  <span class="inv-v" data-role="f2-const-clear"></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      \`;
      return root;
    }

    function createFig03(theme) {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = \`fig03-\${theme}\`;
      root.className = \`plate-canvas fig03-plate theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        \${regMarksHtml()}
        <div class="fig03-frame">
          <div class="plate-header">
            <div class="plate-header-left">
              <span class="jade-sq"></span>
              <span class="plate-fig-num">FIG. 03</span>
              <span class="plate-header-sep">/</span>
              <span>SYSTEM ARCHITECTURE · WEB RUNTIME · PREKERN · PRINT PDF · QA</span>
            </div>
            <span class="plate-header-right">ZERO RUNTIME DEPENDENCIES (WEB)</span>
          </div>

          <div class="arch-canvas">
            <div class="arch-col">
              <div class="arch-col-head">
                <span>01 · SHARED CORE MODULES</span>
                <span class="arch-col-step">CORE</span>
              </div>
              <div class="arch-cards">
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">web/editorial.mjs</span>
                    <span class="arch-card-tag is-jade">0 CANVAS</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">Intl.Segmenter 最小語 &lt;wbr&gt;・複合語保護・ルビ保護・和欧 / 縦中横分離</div>
                </div>
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">web/optical-kerning.mjs</span>
                    <span class="arch-card-tag">2D CONTOUR</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">web/core/* 純粋 ASCII 2D モデル・横 / 縦統一ソルバー・高速箱組み</div>
                </div>
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">web/wao-calibrate.mjs</span>
                    <span class="arch-card-tag">WAO AUTO</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">和文書体付属欧文を基準にサイズ・ベースライン・語間を自動較正</div>
                </div>
              </div>
            </div>

            <span class="arch-flow-arrow is-1" aria-hidden="true">→</span>

            <div class="arch-col is-mid">
              <div class="arch-col-head">
                <span>02 · DELIVERY PIPELINES</span>
                <span class="arch-col-step">BUILD / RUN</span>
              </div>
              <div class="arch-cards">
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">Web Runtime (Next.js / Astro / React)</span>
                    <span class="arch-card-tag is-jade">7–17 / 0.2 MS</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">SSR 後、client.mjs で見出しをハイドレート・SPA / 箱組みを自動追従</div>
                </div>
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">Build-Time Static Prekern</span>
                    <span class="arch-card-tag is-jade">0 MS JS</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">prekern_html.mjs で一括焼込・--emit-map 出力・calibrate_fonts.mjs</div>
                </div>
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">Long-Form Print PDF</span>
                    <span class="arch-card-tag">A4 / B5</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">word_segmenter.py (Janome) + build_pdf.py (Pandoc + Chromium + CSS)</div>
                </div>
              </div>
            </div>

            <span class="arch-flow-arrow is-2" aria-hidden="true">→</span>

            <div class="arch-col">
              <div class="arch-col-head">
                <span>03 · CLOSED-LOOP QA GATE</span>
                <span class="arch-col-step">EXIT 0</span>
              </div>
              <div class="arch-cards">
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">scripts/audit_web.mjs</span>
                    <span class="arch-card-tag">CDP</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">Headless Chrome で 375 / 768 / 1280px の語中分断・縦中横を自動検証</div>
                </div>
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">scripts/audit_spacing.mjs</span>
                    <span class="arch-card-tag">9 CHECKS</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">2D スキャンライン積分で白面積ムラ・欧文 GPOS・和欧高比を定量監査</div>
                </div>
                <div class="arch-card">
                  <div class="arch-card-top">
                    <span class="arch-card-title">scripts/audit_typesetting.py</span>
                    <span class="arch-card-tag">PYMUPDF</span>
                  </div>
                  <div class="arch-card-desc" data-role="arch-desc">PDF 実座標で全頁の端欠け・短行落ち・頁数を最終確認</div>
                </div>
              </div>
            </div>
          </div>

          <div class="arch-footer">
            <div class="arch-footer-flow">
              <span>SHARED CORE</span>
              <span class="arch-footer-arrow">→</span>
              <span>WEB / PREKERN / PDF</span>
              <span class="arch-footer-arrow">→</span>
              <span>HEADLESS CHROME &amp; PYMUPDF GATE</span>
              <span class="arch-footer-arrow">→</span>
              <span>PRODUCTION</span>
            </div>
            <span>MIT LICENSE · JP-EDITORIAL-ENGINE</span>
          </div>
        </div>
      \`;
      return root;
    }

    function createOgCard(theme = "light") {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = isDark ? "og-card-dark" : "og-card";
      root.className = \`plate-canvas og-plate theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        \${regMarksHtml()}
        <div class="og-frame">
          <div class="og-top">
            <span class="og-top-left"><span class="jade-sq"></span><span>JP-EDITORIAL-ENGINE · EDITION 3.0</span></span>
            <span>OPEN-SOURCE JAPANESE &amp; LATIN TYPESETTING</span>
          </div>
          <div class="og-identity">
            <h1 class="og-title"><span>jp-editorial-engine</span><span class="ver">v3.0</span></h1>
            <p class="og-sub">2D光学カーニング・和欧自動較正・箱組み・縦組み天地揃えを Web と印刷 PDF で一貫自動化</p>
          </div>
          <div class="og-proof">
            <div class="og-proof-row">
              <span class="og-proof-tag">BEFORE</span>
              <div class="og-proof-line-wrap"><p class="og-proof-line is-raw specimen-raw-before" data-role="og-before"></p></div>
              <span class="og-proof-metric" data-role="og-before-w"></span>
            </div>
            <div class="og-proof-row">
              <span class="og-proof-tag is-after">AFTER</span>
              <div class="og-proof-line-wrap"><p class="og-proof-line is-after ed-heading" data-role="og-after"></p></div>
              <span class="og-proof-metric" data-role="og-after-w"></span>
            </div>
          </div>
          <div class="og-foot">
            <span>ZERO LOOKUP TABLES · 0 KB DICT · 0 PROSE CANVAS</span>
            <span class="og-foot-url"><span>jp-editorial-engine.vercel.app</span><span class="arrow">→</span></span>
          </div>
        </div>
      \`;
      return root;
    }

    async function runAll() {
      const mount = document.getElementById("mount");

      await Promise.all([
        document.fonts.load('400 46px "Newsreader"'),
        document.fonts.load('italic 400 42px "Newsreader"'),
        document.fonts.load('500 62px "Newsreader"'),
        document.fonts.load('600 52px "Newsreader"'),
        document.fonts.load('400 24px "Shippori Mincho"'),
        document.fonts.load('500 52px "Shippori Mincho"'),
        document.fonts.load('600 52px "Shippori Mincho"'),
        document.fonts.load('400 22px "LINE Seed JP"'),
        document.fonts.load('700 24px "LINE Seed JP"'),
        document.fonts.load('400 20px "JetBrains Mono"'),
        document.fonts.load('500 20px "JetBrains Mono"'),
        document.fonts.load('600 20px "JetBrains Mono"'),
      ]);
      await document.fonts.ready;

      const report = { fonts: {}, proseCanvasCalls: 0, assets: {} };
      for (const fam of ["Newsreader", "Shippori Mincho", "LINE Seed JP", "JetBrains Mono"]) {
        const loaded = Array.from(document.fonts).filter(
          (f) => f.family.replace(/^["']|["']$/g, "") === fam && f.status === "loaded"
        );
        report.fonts[fam] = { loaded: loaded.length > 0, faces: loaded.length };
      }

      const nodes = {
        "hero-dark": createHero("dark"),
        "hero-light": createHero("light"),
        "demo-dark": createPlanB("dark"),
        "demo-light": createPlanB("light"),
        "fig01-dark": createFig01("dark"),
        "fig01-light": createFig01("light"),
        "fig02-dark": createFig02("dark"),
        "fig02-light": createFig02("light"),
        "fig03-dark": createFig03("dark"),
        "fig03-light": createFig03("light"),
        "og-card": createOgCard("light"),
      };
      for (const el of Object.values(nodes)) mount.appendChild(el);

      // Shared WAO calibrations by size
      const calCache = new Map();
      async function getCal(weight, sizePx) {
        const k = \`\${weight}|\${sizePx}\`;
        if (calCache.has(k)) return calCache.get(k);
        const c = await autoCalibrateWao({
          target: document.createElement("span"),
          jpFont: "Shippori Mincho",
          latinFont: "Newsreader",
          fontWeight: weight,
          fontSizePx: sizePx,
        });
        calCache.set(k, c);
        return c;
      }

      function measureProseWithZeroCanvasGuard(fn) {
        const origGetContext = HTMLCanvasElement.prototype.getContext;
        let calls = 0;
        HTMLCanvasElement.prototype.getContext = function (...args) {
          calls++;
          return origGetContext.apply(this, args);
        };
        try {
          fn();
        } finally {
          HTMLCanvasElement.prototype.getContext = origGetContext;
        }
        report.proseCanvasCalls += calls;
        return calls;
      }

      // 1. Hero Masthead
      for (const theme of ["dark", "light"]) {
        const sec = nodes[\`hero-\${theme}\`];
        const tag = sec.querySelector('[data-role="hero-tagline"]');
        tag.innerHTML = formatOpticalHeadingHtml(HERO_TAGLINE, {
          fontSizePx: 28,
          fontWeight: 500,
          darkMode: theme === "dark",
        });
        await hydrateOpticalElements(tag);
        report.assets[\`hero-\${theme}\`] = { hydrated: Boolean(tag.querySelector("[data-ed-hydrated]")) };
      }

      // 2. Plan B Live Demo Banner
      const cal43 = await getCal(600, 43);
      for (const theme of ["dark", "light"]) {
        const isDark = theme === "dark";
        const sec = nodes[\`demo-\${theme}\`];
        const hEl = sec.querySelector('[data-role="b-heading"]');
        const pEl = sec.querySelector('[data-role="b-prose"]');

        hEl.innerHTML = formatOpticalHeadingHtml(SPECIMEN_WAO, { fontSizePx: 43, fontWeight: 600, darkMode: isDark });
        applyCalibration(hEl, cal43);
        await hydrateOpticalElements(hEl);

        const cCalls = measureProseWithZeroCanvasGuard(() => {
          pEl.innerHTML = formatEditorialHtml(PLAN_B_PROSE, { protect: PLAN_B_PROTECT });
          delete pEl._edFitDim;
          fitProseParagraphs(sec);
        });

        const deltas = extractSolvedDeltas(hEl);
        const peak = [...deltas].sort((a, b) => Math.abs(b.val) - Math.abs(a.val))[0];
        const waoPct = ((cal43?.scale ?? 1) * 100).toFixed(1);
        const waoShift = cal43?.baselineShiftEm ?? 0;
        const fitOffset = pEl.style.getPropertyValue("--ed-fit-offset") || "0em";

        sec.querySelector('[data-role="b-wao-pill"]').textContent = \`WAO \${waoPct}%\`;
        sec.querySelector('[data-role="b-telem-wao"]').textContent = \`\${waoPct}% / \${waoShift >= 0 ? "+" : ""}\${waoShift.toFixed(3)}em\`;
        sec.querySelector('[data-role="b-telem-peak"]').textContent = peak ? \`\${peak.pair} \${peak.val > 0 ? "+" : ""}\${peak.val.toFixed(2)}em\` : "0.00em";
        sec.querySelector('[data-role="b-telem-canvas"]').textContent = \`\${cCalls} calls (DOM)\`;
        sec.querySelector('[data-role="b-prose-diag"]').textContent = \`FIT \${fitOffset} · WBR ATOMIC BREAKS\`;

        report.assets[\`demo-\${theme}\`] = {
          hydrated: Boolean(hEl.querySelector("[data-ed-hydrated]")),
          proseCanvasCalls: cCalls,
          waoScalePct: Number(waoPct),
          peakDelta: peak ? { pair: peak.pair, em: Number(peak.val.toFixed(3)) } : null,
        };
      }

      // 3. FIG. 01 Specimen Comparison
      const cal35 = await getCal(600, 35);
      for (const theme of ["dark", "light"]) {
        const isDark = theme === "dark";
        const sec = nodes[\`fig01-\${theme}\`];
        const bH = sec.querySelector('[data-role="f1-before-h"]');
        const aH = sec.querySelector('[data-role="f1-after-h"]');

        bH.textContent = SPECIMEN_10YR;
        aH.innerHTML = formatOpticalHeadingHtml(SPECIMEN_10YR, { fontSizePx: 35, fontWeight: 600, darkMode: isDark });
        applyCalibration(aH, cal35);
        await hydrateOpticalElements(aH);

        const bw = Math.round(bH.getBoundingClientRect().width);
        const aw = Math.round(aH.getBoundingClientRect().width);
        const deltas = extractSolvedDeltas(aH);
        const peak = [...deltas].sort((a, b) => Math.abs(b.val) - Math.abs(a.val))[0];
        const waoPct = ((cal35?.scale ?? 1) * 100).toFixed(1);

        sec.querySelector('[data-role="f1-before-w"]').textContent = \`RAW \${bw} px\`;
        sec.querySelector('[data-role="f1-after-w"]').innerHTML = \`WAO \${waoPct}% · <span class="jade-val">\${aw - bw} px</span>\`;
        sec.querySelector('[data-role="f1-after-peak"]').innerHTML = peak
          ? \`PEAK <span class="jade-val">\${peak.pair} \${peak.val.toFixed(2)}em</span>\`
          : "";

        // Bay 02 Prose
        const rawP = sec.querySelector('[data-role="f1-prose-raw"]');
        let rawHtml = FIG01_PROSE;
        for (const w of FIG01_PROTECT) {
          rawHtml = rawHtml.replace(w, \`<span data-w="\${w}">\${w}</span>\`);
        }
        rawP.innerHTML = rawHtml;
        let fractures = 0;
        rawP.querySelectorAll("[data-w]").forEach((s) => {
          const split = s.getClientRects().length > 1;
          s.classList.toggle("is-fractured", split);
          if (split) fractures++;
        });
        // Detect trailing short widow line (<= 3 chars on last visual line of raw prose)
        let hasWidow = false;
        try {
          const walker = document.createTreeWalker(rawP, NodeFilter.SHOW_TEXT);
          const charsPos = [];
          let tn;
          while ((tn = walker.nextNode())) {
            const v = tn.nodeValue || "";
            for (let ci = 0; ci < v.length; ci++) {
              const rg = document.createRange();
              rg.setStart(tn, ci);
              rg.setEnd(tn, ci + 1);
              const cr = rg.getBoundingClientRect();
              if (cr.width > 0) charsPos.push(Math.round(cr.top));
            }
          }
          if (charsPos.length > 0) {
            const maxTop = Math.max(...charsPos);
            const lastLineChars = charsPos.filter((y) => Math.abs(y - maxTop) <= 4).length;
            hasWidow = lastLineChars <= 3;
          }
        } catch {}
        sec.querySelector('[data-role="f1-fracture-count"]').textContent = hasWidow
          ? \`\${fractures} SPLITS · 1 WIDOW\`
          : \`\${fractures} MID-WORD SPLITS\`;

        const engP = sec.querySelector('[data-role="f1-prose-eng"]');
        const pCalls = measureProseWithZeroCanvasGuard(() => {
          engP.innerHTML = formatEditorialHtml(FIG01_PROSE, { protect: FIG01_PROTECT });
          delete engP._edFitDim;
          fitProseParagraphs(sec.querySelector(".fig01-bay2"));
        });
        sec.querySelector('[data-role="f1-prose-canvas"]').textContent = \`\${pCalls} CANVAS CALLS\`;

        // Bay 03 Vertical-RL + Auto-TCY
        sec.querySelector('[data-role="f1-v-raw-h"]').textContent = V_HEAD;
        sec.querySelector('[data-role="f1-v-raw-p"]').textContent = V_P1;

        const vAfterH = sec.querySelector('[data-role="f1-v-after-h"]');
        const vAfterP = sec.querySelector('[data-role="f1-v-after-p"]');
        vAfterH.innerHTML = formatOpticalHeadingHtml(V_HEAD, { direction: "vertical", fontSizePx: 20, fontWeight: 600, darkMode: isDark });
        await hydrateOpticalElements(vAfterH);
        const vpCalls = measureProseWithZeroCanvasGuard(() => {
          vAfterP.innerHTML = formatEditorialHtml(V_P1, { direction: "vertical", tcy: true });
          delete vAfterP._edFitDim;
          fitProseParagraphs(sec.querySelector('[data-role="f1-v-after-box"]'));
        });

        const bCs = getComputedStyle(bH);
        report.assets[\`fig01-\${theme}\`] = {
          beforeRawOk: bCs.letterSpacing === "normal" && bCs.fontFeatureSettings === "normal" && bH.children.length === 0,
          afterHydrated: Boolean(aH.querySelector("[data-ed-hydrated]")),
          verticalHydrated: Boolean(vAfterH.querySelector("[data-ed-hydrated]")),
          verticalTcyCount: sec.querySelectorAll('[data-role="f1-v-after-inner"] .ed-tcy').length,
          proseFracturesRaw: fractures,
          proseCanvasCalls: pCalls + vpCalls,
          headingWidthBefore: bw,
          headingWidthAfter: aw,
        };
      }

      // 4. FIG. 02 2D Pairwise Contour Proof
      const cal52 = await getCal(600, 52);
      const cal32 = await getCal(600, 32);
      for (const theme of ["dark", "light"]) {
        const isDark = theme === "dark";
        const sec = nodes[\`fig02-\${theme}\`];
        const spEl = sec.querySelector('[data-role="f2-specimen"]');
        const overlay = sec.querySelector('[data-role="f2-overlay"]');
        const stage = sec.querySelector('[data-role="f2-stage"]');

        // Measure raw width of identical string first using hidden exact-styled clone
        const rawProbe = document.createElement("p");
        rawProbe.className = "caliper-specimen specimen-raw-before";
        rawProbe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;";
        rawProbe.textContent = SPECIMEN_10YR;
        stage.appendChild(rawProbe);
        const rawW = Math.round(rawProbe.getBoundingClientRect().width);
        rawProbe.remove();

        spEl.innerHTML = formatOpticalHeadingHtml(SPECIMEN_10YR, { fontSizePx: 52, fontWeight: 600, darkMode: isDark });
        applyCalibration(spEl, cal52);
        await hydrateOpticalElements(spEl);

        const afterW = Math.round(spEl.getBoundingClientRect().width);
        const deltas = extractSolvedDeltas(spEl);
        const stageRect = stage.getBoundingClientRect();
        const textRect = spEl.getBoundingClientRect();

        // Measure exact rendered ink x-bounds per glyph so callout ticks point at the true visual valley
        const inkCanvas = document.createElement("canvas");
        const inkCtx = inkCanvas.getContext("2d", { willReadFrequently: true });
        const inkCache = new Map();
        function measureInkBoundsPx(el) {
          const ch = el.textContent || "";
          const cs = getComputedStyle(el);
          const font = \`\${cs.fontStyle} \${cs.fontWeight} \${cs.fontSize} \${cs.fontFamily}\`;
          const key = \`\${font}|\${ch}\`;
          if (inkCache.has(key)) return inkCache.get(key);
          const fpx = parseFloat(cs.fontSize) || 52;
          const pad = Math.ceil(fpx * 0.4);
          inkCtx.font = font;
          const m = inkCtx.measureText(ch);
          const adv = m.width || fpx;
          const cw = Math.max(8, Math.ceil(adv + pad * 2));
          const chH = Math.max(8, Math.ceil(fpx * 1.8));
          inkCanvas.width = cw;
          inkCanvas.height = chH;
          inkCtx.clearRect(0, 0, cw, chH);
          inkCtx.font = font;
          inkCtx.fillStyle = "#000";
          inkCtx.textBaseline = "alphabetic";
          inkCtx.fillText(ch, pad, Math.round(fpx * 1.25));
          const px = inkCtx.getImageData(0, 0, cw, chH).data;
          let minX = cw, maxX = -1;
          for (let y = 0; y < chH; y++) {
            const row = y * cw * 4;
            for (let x = 0; x < cw; x++) {
              if (px[row + x * 4 + 3] > 28) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
              }
            }
          }
          const res = maxX >= minX
            ? { inkL: minX - pad, inkR: maxX + 1 - pad, adv }
            : { inkL: 0, inkR: adv, adv };
          inkCache.set(key, res);
          return res;
        }

        // Pick non-overlapping prominent deltas (>= 0.08em magnitude, >= 132px horizontal separation per tier)
        const sorted = [...deltas].filter((d) => Math.abs(d.val) >= 0.08 && d.nextEl).sort((a, b) => Math.abs(b.val) - Math.abs(a.val));
        const placedTop = [];
        const placedBot = [];
        const annotated = [];
        for (const d of sorted) {
          const uRect = d.el.getBoundingClientRect();
          const nRect = d.nextEl.getBoundingClientRect();
          const bA = measureInkBoundsPx(d.el);
          const bB = measureInkBoundsPx(d.nextEl);
          const inkRightA = uRect.left + bA.inkR;
          const inkLeftB = nRect.left + bB.inkL;
          const x = Math.round((inkRightA + inkLeftB) / 2 - stageRect.left);
          const fitsTop = placedTop.every((px) => Math.abs(px - x) >= 134);
          const fitsBot = placedBot.every((px) => Math.abs(px - x) >= 134);
          let tier = null;
          if (fitsTop && placedTop.length < 4) {
            tier = "top";
            placedTop.push(x);
          } else if (fitsBot && placedBot.length < 4) {
            tier = "bot";
            placedBot.push(x);
          }
          if (!tier) continue;
          annotated.push({ pair: d.pair, em: Number(d.val.toFixed(3)), x, tier });

          const tick = document.createElement("span");
          tick.className = "caliper-tick";
          const lbl = document.createElement("span");
          lbl.className = "caliper-label";
          lbl.innerHTML = \`<span class="caliper-pair">\${d.pair}</span><span>\${d.val > 0 ? "+" : ""}\${d.val.toFixed(2)}em</span>\`;

          if (tier === "top") {
            const topEdge = Math.round(textRect.top - stageRect.top - 10);
            tick.style.left = \`\${x}px\`;
            tick.style.top = \`\${topEdge - 14}px\`;
            tick.style.height = "14px";
            lbl.style.left = \`\${x}px\`;
            lbl.style.top = \`\${topEdge - 42}px\`;
          } else {
            const botEdge = Math.round(textRect.bottom - stageRect.top + 4);
            tick.style.left = \`\${x}px\`;
            tick.style.top = \`\${botEdge}px\`;
            tick.style.height = "14px";
            lbl.style.left = \`\${x}px\`;
            lbl.style.top = \`\${botEdge + 14}px\`;
          }
          overlay.append(tick, lbl);
        }

        const wao52Pct = ((cal52?.scale ?? 1) * 100).toFixed(1);
        sec.querySelector('[data-role="f2-summary"]').innerHTML = \`WAO \${wao52Pct}% · <span class="jade-val">\${afterW - rawW} px</span>\`;
        sec.querySelector('[data-role="f2-before-after-w"]').innerHTML = \`RAW \${rawW} px → ENGINE \${afterW} px (<span class="jade-val">\${afterW - rawW} px</span>)\`;
        sec.querySelector('[data-role="f2-delta-count"]').textContent = \`\${deltas.length} PAIRWISE ADJUSTMENTS SOLVED LIVE\`;

        // Lower WAO comparison
        const wb = sec.querySelector('[data-role="f2-wao-before"]');
        const wa = sec.querySelector('[data-role="f2-wao-after"]');
        wb.textContent = SPECIMEN_WAO;
        wa.innerHTML = formatOpticalHeadingHtml(SPECIMEN_WAO, { fontSizePx: 32, fontWeight: 600, darkMode: isDark });
        applyCalibration(wa, cal32);
        await hydrateOpticalElements(wa);

        const w32Pct = ((cal32?.scale ?? 1) * 100).toFixed(1);
        const w32Shift = cal32?.baselineShiftEm ?? 0;
        sec.querySelector('[data-role="f2-wao-badge"]').textContent = \`32PX · \${cal32?.reference || "companion-latin"}\`;
        sec.querySelector('[data-role="f2-wao-metrics"]').textContent = \`SCALE \${w32Pct}% · SHIFT \${w32Shift >= 0 ? "+" : ""}\${w32Shift.toFixed(3)}em\`;

        sec.querySelector('[data-role="f2-const-depth"]').textContent = \`depth \${OPTICAL_MODEL.depthEm}em · 45° + pinch\`;
        sec.querySelector('[data-role="f2-const-clear"]').textContent = \`\${OPTICAL_MODEL.minInkClearanceEm}em Euclidean floor\`;

        const wbCs = getComputedStyle(wb);
        report.assets[\`fig02-\${theme}\`] = {
          hydrated: Boolean(spEl.querySelector("[data-ed-hydrated]") && wa.querySelector("[data-ed-hydrated]")),
          waoBeforeRawOk: wbCs.letterSpacing === "normal" && wbCs.fontFeatureSettings === "normal" && wb.children.length === 0,
          rawW,
          afterW,
          annotatedCount: annotated.length,
          annotated,
          wao32ScalePct: Number(w32Pct),
        };
      }

      // 5. FIG. 03 Architecture (format card descriptions with real formatEditorialHtml — 0 canvas calls!)
      const ARCH_PROTECT = ["追い込み", "見出し", "縦中横", "箱組み", "一括焼込", "自動較正", "語中分断", "自動検証", "定量監査", "最終確認", "実座標", "短行落ち", "複合語保護", "ルビ保護", "白面積ムラ", "ベースライン", "ハイドレート", "自動追従", "統一ソルバー", "高速箱組み", "web/core/*"];
      for (const theme of ["dark", "light"]) {
        const sec = nodes[\`fig03-\${theme}\`];
        const aCalls = measureProseWithZeroCanvasGuard(() => {
          sec.querySelectorAll('[data-role="arch-desc"]').forEach((d) => {
            const raw = (d.textContent || "").trim();
            const esc = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            d.innerHTML = formatEditorialHtml(esc, { protect: ARCH_PROTECT, waoIsolate: false });
          });
        });
        report.assets[\`fig03-\${theme}\`] = { rendered: true, formattedCards: 9, proseCanvasCalls: aCalls };
      }

      // 6. OGP Social Preview (1280 x 640 — Silver Paper Light)
      {
        const cal38 = await getCal(600, 38);
        const sec = nodes["og-card"];
        const ob = sec.querySelector('[data-role="og-before"]');
        const oa = sec.querySelector('[data-role="og-after"]');
        ob.textContent = SPECIMEN_10YR;
        oa.innerHTML = formatOpticalHeadingHtml(SPECIMEN_10YR, { fontSizePx: 38, fontWeight: 600, darkMode: false });
        applyCalibration(oa, cal38);
        await hydrateOpticalElements(oa);
        const bw = Math.round(ob.getBoundingClientRect().width);
        const aw = Math.round(oa.getBoundingClientRect().width);
        const wPct = ((cal38?.scale ?? 1) * 100).toFixed(1);
        sec.querySelector('[data-role="og-before-w"]').textContent = \`38PX · RAW \${bw} px\`;
        sec.querySelector('[data-role="og-after-w"]').innerHTML = \`WAO \${wPct}% · <span class="jade-val">\${aw - bw} px</span>\`;
        const obCs = getComputedStyle(ob);
        const secRect = sec.getBoundingClientRect();
        const overflow = sec.scrollWidth > sec.clientWidth || sec.scrollHeight > sec.clientHeight || Math.round(secRect.width) !== 1280 || Math.round(secRect.height) !== 640;
        report.assets["og-card"] = {
          beforeRawOk: obCs.letterSpacing === "normal" && obCs.fontFeatureSettings === "normal" && ob.children.length === 0,
          hydrated: Boolean(oa.querySelector("[data-ed-hydrated]")),
          rawW: bw,
          afterW: aw,
          diffPx: aw - bw,
          waoScalePct: Number(wPct),
          overflow,
        };
      }

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__ASSETS_REPORT__ = report;
      window.__ASSETS_READY__ = true;
    }

    runAll().catch((err) => {
      window.__ASSETS_ERROR__ = String(err && err.stack ? err.stack : err);
      console.error(err);
    });
  </script>
</body>
</html>`;
}

function buildGithubPreviewHtml(theme, dataUrls) {
  const isDark = theme === "dark";
  const bg = isDark ? "#0d1117" : "#ffffff";
  const border = isDark ? "#30363d" : "#d0d7de";
  const fg = isDark ? "#e6edf3" : "#1f2328";
  const muted = isDark ? "#8b949e" : "#59636e";
  const link = isDark ? "#58a6ff" : "#0969da";
  const badgeBg = isDark ? "#21262d" : "#24292f";
  const jade = "#1B6B5A";
  const suf = isDark ? "dark" : "light";

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>GitHub README ${theme} Simulation</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/400.css" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/700.css" />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      background: ${bg};
      color: ${fg};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "LINE Seed JP", sans-serif;
      font-size: 15px;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .gh-wrap {
      width: 896px;
      margin: 0 auto;
      border: 1px solid ${border};
      border-radius: 6px;
      overflow: hidden;
    }
    .gh-bar {
      padding: 10px 18px;
      border-bottom: 1px solid ${border};
      font-family: "JetBrains Mono", monospace;
      font-size: 12px;
      color: ${muted};
      display: flex;
      justify-content: space-between;
    }
    .gh-md {
      padding: 28px 32px 36px 32px;
    }
    .gh-md img.plate {
      display: block;
      width: 100%;
      height: auto;
      margin: 0 0 18px 0;
    }
    .badges {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0 0 18px 0;
    }
    .badge {
      display: inline-flex;
      font-family: "JetBrains Mono", monospace;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.04em;
      line-height: 1;
      overflow: hidden;
    }
    .badge .l { background: #1c1c1c; color: #e5e5e0; padding: 5px 8px; }
    .badge .r { background: ${badgeBg}; color: #ffffff; padding: 5px 9px; }
    .badge.is-jade .r { background: ${jade}; color: #ffffff; }
    .lead {
      text-align: center;
      margin: 0 0 22px 0;
      font-size: 15px;
    }
    .lead sub {
      display: block;
      margin-top: 6px;
      color: ${muted};
      font-size: 12.5px;
    }
    h2 {
      font-size: 20px;
      margin: 26px 0 12px 0;
      padding-bottom: 8px;
      border-bottom: 1px solid ${border};
    }
    .quiet-link {
      text-align: center;
      font-size: 13.5px;
      color: ${muted};
      margin: 8px 0 22px 0;
    }
    .quiet-link a {
      color: ${link};
      text-decoration: none;
    }
    hr {
      border: 0;
      border-top: 1px solid ${border};
      margin: 24px 0;
    }
  </style>
</head>
<body>
  <div class="gh-wrap">
    <div class="gh-bar">
      <span>README.md — GitHub ${isDark ? "Dark (#0D1117)" : "Light (#FFFFFF)"} · 896px Column Simulation</span>
      <span>prefers-color-scheme: ${theme}</span>
    </div>
    <div class="gh-md">
      <img class="plate" src="${dataUrls[`hero-banner-${suf}.png`]}" />
      <div class="badges">
        <span class="badge is-jade"><span class="l">LIVE DEMO</span><span class="r">INTERACTIVE SPECIMEN</span></span>
        <span class="badge"><span class="l">AGENT SKILL</span><span class="r">CLAUDE | CODEX | ANTIGRAVITY</span></span>
        <span class="badge"><span class="l">WEB v3.0</span><span class="r">NEXT.JS | ASTRO | REACT</span></span>
        <span class="badge"><span class="l">PDF</span><span class="r">JANOME + PYMUPDF</span></span>
        <span class="badge"><span class="l">LICENSE</span><span class="r">MIT</span></span>
      </div>
      <div class="lead">
        <b>Web（<code>Next.js</code> / <code>Astro</code> / <code>React</code>）と印刷 PDF の日本語・英数字混じりの文字組みを、自動で「プロの編集デザイン品質」に整える組版エンジンです。</b>
        <sub>Japanese &amp; Latin editorial typesetting engine for Responsive Web and Print PDF — clean line breaks, optical heading kerning, automatic Wao calibration, and vertical Hakogumi.</sub>
      </div>
      <img class="plate" src="${dataUrls[`live-demo-banner-${suf}.png`]}" />
      <h2>Before / After — 従来の CSS 組版との違い</h2>
      <img class="plate" src="${dataUrls[`specimen-comparison-${suf}.png`]}" />
      <div class="quiet-link">この比較を自分のテキストで試す → <a href="#">https://jp-editorial-engine.vercel.app/</a></div>
      <h2>What's New in v3.0 — 2D Pairwise Optical Contour &amp; Companion-Latin WAO</h2>
      <img class="plate" src="${dataUrls[`spacing-proof-${suf}.png`]}" />
      <h2>Dual-Pipeline Closed-Loop Architecture</h2>
      <img class="plate" src="${dataUrls[`architecture-flow-${suf}.png`]}" />
    </div>
  </div>
</body>
</html>`;
}

function buildAllLightGithubPreviewHtml(theme) {
  const isDark = theme === "dark";
  const bg = isDark ? "#0d1117" : "#ffffff";
  const border = isDark ? "#30363d" : "#d0d7de";
  const fg = isDark ? "#e6edf3" : "#1f2328";
  const muted = isDark ? "#8b949e" : "#59636e";
  const link = isDark ? "#58a6ff" : "#0969da";
  const codeBg = isDark ? "rgba(110, 118, 129, 0.4)" : "rgba(175, 184, 193, 0.2)";
  const badgeRight = "#2E2E2E";
  const jade = "#1B6B5A";
  const pillSrc = isDark ? "/assets/live-demo-banner-dark.png" : "/assets/live-demo-banner-light.png";

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>GitHub README ${theme} Simulation — All-Light Silver Paper Plates</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/400.css" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/700.css" />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      background: ${bg};
      color: ${fg};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "LINE Seed JP", sans-serif;
      font-size: 15px;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .gh-wrap {
      width: 896px;
      margin: 0 auto;
      border: 1px solid ${border};
      border-radius: 6px;
      overflow: hidden;
      background: ${bg};
    }
    .gh-bar {
      padding: 10px 18px;
      border-bottom: 1px solid ${border};
      font-family: "JetBrains Mono", monospace;
      font-size: 12px;
      color: ${muted};
      display: flex;
      justify-content: space-between;
    }
    .gh-md {
      padding: 28px 32px 36px 32px;
    }
    .gh-md img.plate {
      display: block;
      width: 100%;
      height: auto;
      margin: 0 0 18px 0;
    }
    .gh-md img.pill {
      display: block;
      width: 100%;
      height: auto;
      margin: 0 0 8px 0;
    }
    .badges {
      display: flex;
      justify-content: center;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0 0 18px 0;
    }
    .badge {
      display: inline-flex;
      font-family: "JetBrains Mono", monospace;
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
      line-height: 1;
      overflow: hidden;
    }
    .badge .l { background: #1c1c1c; color: #e5e5e0; padding: 5px 8px; }
    .badge .r { background: ${badgeRight}; color: #ffffff; padding: 5px 9px; }
    .badge.is-jade .r { background: ${jade}; color: #ffffff; }
    .lead {
      text-align: center;
      margin: 0 0 22px 0;
      font-size: 15px;
    }
    .lead code {
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 85%;
      background: ${codeBg};
      padding: 0.16em 0.4em;
      border-radius: 6px;
      font-weight: 500;
    }
    .lead sub {
      display: block;
      margin-top: 6px;
      color: ${muted};
      font-size: 12.5px;
    }
    .helper-link {
      text-align: center;
      font-size: 12.5px;
      color: ${muted};
      margin: 0 0 24px 0;
    }
    .helper-link a {
      color: ${link};
      text-decoration: none;
    }
    h2 {
      font-size: 20px;
      margin: 26px 0 14px 0;
      padding-bottom: 8px;
      border-bottom: 1px solid ${border};
    }
    .quiet-link {
      text-align: center;
      font-size: 13px;
      color: ${muted};
      margin: 8px 0 22px 0;
    }
    .quiet-link a {
      color: ${link};
      text-decoration: none;
    }
  </style>
</head>
<body>
  <div class="gh-wrap">
    <div class="gh-bar">
      <span>README.md — GitHub ${isDark ? "Dark (#0D1117)" : "Light (#FFFFFF)"} · 896px Column · All-Light Silver Paper</span>
      <span>prefers-color-scheme: ${theme}</span>
    </div>
    <div class="gh-md">
      <img class="plate" src="/assets/hero-banner-light.png" alt="Hero Masthead — Silver Paper" />
      <div class="badges">
        <span class="badge is-jade"><span class="l">LIVE DEMO</span><span class="r">INTERACTIVE SPECIMEN</span></span>
        <span class="badge"><span class="l">AGENT SKILL</span><span class="r">CLAUDE | CODEX | ANTIGRAVITY</span></span>
        <span class="badge"><span class="l">WEB v3.0</span><span class="r">NEXT.JS | ASTRO | REACT (0KB DICT)</span></span>
        <span class="badge"><span class="l">PDF</span><span class="r">JANOME + PYMUPDF AUDIT</span></span>
        <span class="badge"><span class="l">LICENSE</span><span class="r">MIT</span></span>
      </div>
      <div class="lead">
        <b>Web（<code>Next.js</code> / <code>Astro</code> / <code>React</code>）と印刷 PDF の日本語・英数字混じりの文字組みを、自動で「プロの編集デザイン品質」に整える組版エンジンです。</b>
        <sub>Japanese &amp; Latin editorial typesetting engine for Responsive Web and Print PDF — clean line breaks, optical heading kerning, automatic Wao calibration, and vertical Hakogumi.</sub>
      </div>
      <img class="pill" src="${pillSrc}" alt="Live Interactive Demo Pill A" />
      <div class="helper-link">Live Demo → <a href="https://jp-editorial-engine.vercel.app/">https://jp-editorial-engine.vercel.app/</a></div>
      <h2>Before / After — 従来の CSS 組版との違い</h2>
      <img class="plate" src="/assets/specimen-comparison-light.png" alt="FIG. 01 — Silver Paper" />
      <div class="quiet-link">この比較を自分のテキストで試す → <a href="https://jp-editorial-engine.vercel.app/">https://jp-editorial-engine.vercel.app/</a></div>
      <h2>What's New in v3.0 — 2D Polygon Optical Spacing, Native Latin Metrics &amp; Vertical Hakogumi</h2>
      <img class="plate" src="/assets/spacing-proof-light.png" alt="FIG. 02 — Silver Paper" />
      <h2>Dual-Pipeline Closed-Loop Architecture</h2>
      <img class="plate" src="/assets/architecture-flow-light.png" alt="FIG. 03 — Silver Paper" />
    </div>
  </div>
</body>
</html>`;
}

function startLocalServer(routes) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      if (routes[urlPath]) {
        const html = typeof routes[urlPath] === "function" ? routes[urlPath]() : routes[urlPath];
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }
      const relPath = urlPath.replace(/^\/+/, "");
      const absPath = path.resolve(REPO_ROOT, relPath);
      if (!absPath.startsWith(REPO_ROOT) || !fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }
      const ext = path.extname(absPath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(absPath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function main() {
  const reviewDir = parseReviewDir(process.argv);
  const allLightPreviewDir = parseAllLightPreviewDir(process.argv);
  const onlyIds = parseOnlyIds(process.argv);
  const selectedAssets = onlyIds ? ASSETS.filter((a) => onlyIds.has(a.id)) : ASSETS;
  if (onlyIds && selectedAssets.length === 0) {
    throw new Error(`--only matched no assets: ${Array.from(onlyIds).join(", ")}`);
  }

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  if (reviewDir) fs.mkdirSync(reviewDir, { recursive: true });
  if (allLightPreviewDir) fs.mkdirSync(allLightPreviewDir, { recursive: true });

  const previewHtmls = { dark: "", light: "" };
  const { server, port } = await startLocalServer({
    "/assets.html": buildAssetsHtml(),
    "/preview-dark.html": () => previewHtmls.dark,
    "/preview-light.html": () => previewHtmls.light,
    "/all-light-preview-dark.html": () => buildAllLightGithubPreviewHtml("dark"),
    "/all-light-preview-light.html": () => buildAllLightGithubPreviewHtml("light"),
  });

  const chromeBin = findChromeBinary();
  const { wsUrl, cleanup } = await launchHeadlessCDP(chromeBin);
  const cdp = new CDPClient(wsUrl);

  const consoleErrors = [];
  const pageExceptions = [];
  const failedRequests = [];
  const httpErrors = [];

  try {
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);

    cdp.on("Runtime.consoleAPICalled", (p) => {
      if (p.type === "error") consoleErrors.push(p.args?.map((a) => a.value ?? a.description).join(" ") || "console.error");
    });
    cdp.on("Runtime.exceptionThrown", (p) => {
      pageExceptions.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "exception");
    });
    cdp.on("Network.loadingFailed", (p) => {
      failedRequests.push(`${p.errorText} (${p.type})`);
    });
    cdp.on("Network.responseReceived", (p) => {
      if (p.response?.status >= 400) httpErrors.push(`${p.response.status} ${p.response.url}`);
    });

    const totalHeight = ASSETS.reduce((acc, a) => acc + a.height, 0);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1600, height: totalHeight + 100, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/assets.html` }, sessionId);

    let ready = false;
    for (let i = 0; i < 200; i++) {
      const check = await cdp.send(
        "Runtime.evaluate",
        { expression: "JSON.stringify({ ready: !!window.__ASSETS_READY__, err: window.__ASSETS_ERROR__ || null })", returnByValue: true },
        sessionId
      );
      const parsed = JSON.parse(check?.result?.value || "{}");
      if (parsed.err) throw new Error(`Page hydration error: ${parsed.err}`);
      if (parsed.ready) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!ready) throw new Error("Timed out waiting for __ASSETS_READY__");

    const reportRes = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify(window.__ASSETS_REPORT__)", returnByValue: true },
      sessionId
    );
    const report = JSON.parse(reportRes.result.value);

    const dataUrls = {};
    const jadeRatios = {};

    for (const a of selectedAssets) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: 1600, height: totalHeight + 100, deviceScaleFactor: a.dpr, mobile: false },
        sessionId
      );
      const rectRes = await cdp.send(
        "Runtime.evaluate",
        {
          expression: `(() => { const r = document.getElementById(${JSON.stringify(a.id)}).getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height }); })()`,
          returnByValue: true,
        },
        sessionId
      );
      const rect = JSON.parse(rectRes.result.value);
      const shot = await cdp.send(
        "Page.captureScreenshot",
        {
          format: "png",
          fromSurface: true,
          clip: { x: rect.x, y: rect.y, width: a.width, height: a.height, scale: 1 },
        },
        sessionId
      );
      const buf = Buffer.from(shot.data, "base64");
      const outPath = path.join(ASSETS_DIR, a.file);
      fs.writeFileSync(outPath, buf);
      if (a.fallback) {
        fs.writeFileSync(path.join(ASSETS_DIR, a.fallback), buf);
      }
      if (reviewDir && a.reviewFile) {
        fs.writeFileSync(path.join(reviewDir, a.reviewFile), buf);
      }
      if (allLightPreviewDir && a.id === "og-card") {
        fs.writeFileSync(path.join(allLightPreviewDir, "03_og_image_light_1280x640.png"), buf);
      }

      const dataUrl = `data:image/png;base64,${shot.data}`;
      dataUrls[a.file] = dataUrl;

      // Measure exact Mineral Jade pixel ratio on the captured PNG
      const jadeRes = await cdp.send(
        "Runtime.evaluate",
        {
          expression: `(async () => {
            const img = new Image();
            img.src = ${JSON.stringify(dataUrl)};
            await img.decode();
            const c = document.createElement("canvas");
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            const ctx = c.getContext("2d");
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, c.width, c.height).data;
            let jadePixels = 0;
            const totalPixels = c.width * c.height;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i], g = data[i + 1], bl = data[i + 2];
              const max = Math.max(r, g, bl);
              const min = Math.min(r, g, bl);
              const delta = max - min;
              if (delta < 14) continue;
              let h = 0;
              if (max === r) h = 60 * (((g - bl) / delta) % 6);
              else if (max === g) h = 60 * ((bl - r) / delta + 2);
              else h = 60 * ((r - g) / delta + 4);
              if (h < 0) h += 360;
              if (h >= 130 && h <= 200) jadePixels++;
            }
            return JSON.stringify({
              width: c.width,
              height: c.height,
              jadePixels,
              totalPixels,
              jadePct: Number(((jadePixels / totalPixels) * 100).toFixed(4)),
            });
          })()`,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
      jadeRatios[a.file] = JSON.parse(jadeRes.result.value);
    }

    // Generate GitHub Dark & Light README full-column previews if reviewDir requested
    if (reviewDir) {
      previewHtmls.dark = buildGithubPreviewHtml("dark", dataUrls);
      previewHtmls.light = buildGithubPreviewHtml("light", dataUrls);

      for (const [theme, outName] of [
        ["dark", "01_readme_github_dark_preview.png"],
        ["light", "02_readme_github_light_preview.png"],
      ]) {
        await cdp.send(
          "Emulation.setDeviceMetricsOverride",
          { width: 980, height: 1200, deviceScaleFactor: 2, mobile: false },
          sessionId
        );
        await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/preview-${theme}.html` }, sessionId);
        for (let i = 0; i < 80; i++) {
          const r = await cdp.send(
            "Runtime.evaluate",
            {
              expression: "document.readyState === 'complete' && Array.from(document.images).every(im => im.complete && im.naturalWidth > 0)",
              returnByValue: true,
            },
            sessionId
          );
          if (r?.result?.value === true) break;
          await new Promise((res) => setTimeout(res, 100));
        }
        await cdp.send("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true }, sessionId);
        const szRes = await cdp.send(
          "Runtime.evaluate",
          { expression: "JSON.stringify({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })", returnByValue: true },
          sessionId
        );
        const sz = JSON.parse(szRes.result.value);
        await cdp.send(
          "Emulation.setDeviceMetricsOverride",
          { width: Math.max(980, sz.w), height: sz.h, deviceScaleFactor: 2, mobile: false },
          sessionId
        );
        const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
        fs.writeFileSync(path.join(reviewDir, outName), Buffer.from(shot.data, "base64"));
      }
    }

    // Generate All-Light-Mode GitHub README Dark/Light Previews
    const allLightPreviews = {};
    if (allLightPreviewDir) {
      const jobs = [
        { route: "/all-light-preview-dark.html", outName: "01_readme_all_light_on_github_dark.png", width: 980, dpr: 2 },
        { route: "/all-light-preview-light.html", outName: "02_readme_all_light_on_github_light.png", width: 980, dpr: 2 },
      ];
      for (const job of jobs) {
        await cdp.send(
          "Emulation.setDeviceMetricsOverride",
          { width: job.width, height: 1200, deviceScaleFactor: job.dpr, mobile: false },
          sessionId
        );
        await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}${job.route}` }, sessionId);
        for (let i = 0; i < 80; i++) {
          const r = await cdp.send(
            "Runtime.evaluate",
            {
              expression: "document.readyState === 'complete' && Array.from(document.images).every(im => im.complete && im.naturalWidth > 0)",
              returnByValue: true,
            },
            sessionId
          );
          if (r?.result?.value === true) break;
          await new Promise((res) => setTimeout(res, 100));
        }
        await cdp.send("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true }, sessionId);
        const szRes = await cdp.send(
          "Runtime.evaluate",
          {
            expression: "JSON.stringify({ w: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: document.documentElement.scrollHeight, imgs: Array.from(document.images).map(i => ({ src: i.getAttribute('src'), nw: i.naturalWidth, nh: i.naturalHeight })) })",
            returnByValue: true,
          },
          sessionId
        );
        const sz = JSON.parse(szRes.result.value);
        await cdp.send(
          "Emulation.setDeviceMetricsOverride",
          { width: Math.max(job.width, sz.w), height: sz.h, deviceScaleFactor: job.dpr, mobile: false },
          sessionId
        );
        const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
        const outBuf = Buffer.from(shot.data, "base64");
        const outPath = path.join(allLightPreviewDir, job.outName);
        fs.writeFileSync(outPath, outBuf);
        allLightPreviews[job.outName] = {
          path: outPath,
          cssWidth: Math.max(job.width, sz.w),
          cssHeight: sz.h,
          pixelWidth: Math.max(job.width, sz.w) * job.dpr,
          pixelHeight: sz.h * job.dpr,
          bytes: outBuf.length,
          horizontalOverflow: sz.w > sz.cw,
          imageCount: sz.imgs.length,
          brokenImages: sz.imgs.filter((im) => im.nw === 0).length,
        };
      }
    }

    const summary = {
      assetsDir: ASSETS_DIR,
      reviewDir,
      allLightPreviewDir,
      errors: { consoleErrors, pageExceptions, failedRequests, httpErrors },
      fonts: report.fonts,
      proseCanvasCalls: report.proseCanvasCalls,
      assets: report.assets,
      jadeRatios,
      allLightPreviews,
    };
    console.log(JSON.stringify(summary, null, 2));

    const loadedFonts = Object.values(report.fonts).filter((f) => f.loaded).length;
    if (loadedFonts !== 4) throw new Error(`Expected 4/4 Web Fonts loaded, got ${loadedFonts}/4`);
    if (consoleErrors.length || pageExceptions.length || failedRequests.length || httpErrors.length) {
      throw new Error(`Runtime/network errors detected: ${JSON.stringify(summary.errors)}`);
    }
    if (report.proseCanvasCalls !== 0) {
      throw new Error(`Expected 0 canvas calls on prose, got ${report.proseCanvasCalls}`);
    }
    for (const [file, info] of Object.entries(jadeRatios)) {
      if (info.jadePct > 2.0) {
        throw new Error(`Mineral Jade pixel budget exceeded on ${file}: ${info.jadePct}% > 2.0%`);
      }
    }
  } finally {
    cdp.close();
    cleanup();
    await new Promise((r) => server.close(r));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
