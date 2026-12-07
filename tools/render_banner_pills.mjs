#!/usr/bin/env node
/**
 * render_banner_pills.mjs
 *
 * Renders 3 distinct exhibition-grade Pill-Shaped ("ピル型") Live Demo Banner
 * variations for jp-editorial-engine (Darkroom & Silver Paper themes) using the
 * real jp-editorial-engine runtime (web/editorial.mjs, web/optical-kerning.mjs,
 * web/wao-calibrate.mjs, assets/editorial-web.css) in Headless Chrome via CDP.
 *
 * Does NOT modify README.md, assets/, or demo/.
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
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, "tmp", "banner-pills");

function parseOutDir(argv) {
  const idx = argv.indexOf("--out-dir");
  if (idx >= 0 && argv[idx + 1]) return path.resolve(argv[idx + 1]);
  const outIdx = argv.indexOf("--out");
  if (outIdx >= 0 && argv[outIdx + 1]) return path.resolve(argv[outIdx + 1]);
  return DEFAULT_OUT_DIR;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".gif": "image/gif",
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-pills-cdp-"));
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

function startLocalServer(routes, outDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      if (routes[urlPath]) {
        const html = typeof routes[urlPath] === "function" ? routes[urlPath]() : routes[urlPath];
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }
      if (urlPath.startsWith("/out/")) {
        const rel = urlPath.slice(5);
        const abs = path.resolve(outDir, rel);
        if (abs.startsWith(outDir) && fs.existsSync(abs) && !fs.statSync(abs).isDirectory()) {
          const ext = path.extname(abs).toLowerCase();
          res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
          fs.createReadStream(abs).pipe(res);
          return;
        }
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

function encodeGifWithFfmpeg({ framePattern, framerate, outPath, maxColors = 128, statsMode = "diff" }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-pill-gif-"));
  const palettePath = path.join(tmpDir, "palette.png");
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-framerate",
        String(framerate),
        "-i",
        framePattern,
        "-vf",
        `palettegen=max_colors=${maxColors}:stats_mode=${statsMode}`,
        palettePath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-framerate",
        String(framerate),
        "-i",
        framePattern,
        "-i",
        palettePath,
        "-lavfi",
        "paletteuse=dither=none:diff_mode=rectangle",
        "-loop",
        "0",
        outPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function getPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

function getGifInfo(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 10 || buf.toString("ascii", 0, 3) !== "GIF") return null;
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), bytes: buf.length };
}

const FONT_LINKS = `
  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/400.css" />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.2/700.css" />
  <link
    href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Shippori+Mincho:wght@400;500;600;700&display=swap"
    rel="stylesheet"
  />
`;

function arrowUpRightSvg(size = 20, stroke = "currentColor", sw = 2.2, fullBleed = false) {
  const paths = fullBleed
    ? `<path d="M5 19L19 5"/><path d="M7 5H19V17"/>`
    : `<path d="M7 17L17 7"/><path d="M9 7H17V15"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${paths}</svg>`;
}

function buildPillABHtml() {
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>jp-editorial-engine — Pill A &amp; Pill B</title>
  ${FONT_LINKS}
  <link rel="stylesheet" href="/assets/editorial-web.css" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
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
    .canvas-slot {
      position: relative;
      width: 1600px;
      height: 240px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-sans);
    }
    .dot-jade {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    /* =========================================================================
       PILL A: 明暗反転・巨大ピルボタン (Inverted Editorial Pill) — 1600 x 240
       Outer capsule: 1460 x 176 (outerR = 88px)
       Right disc: 108 x 108 (innerR = 54px, inset = 34px => 88 - 34 = 54 concentric!)
       ========================================================================= */
    .pilla-canvas.is-gh-dark {
      background: #0D1117;
      --pa-bg: #F4F3EE;
      --pa-rim: rgba(255, 255, 255, 0.12);
      --pa-shadow: 0 12px 30px rgba(0, 0, 0, 0.42);
      --pa-ink: #111211;
      --pa-sub: #525450;
      --pa-sep: #BEBEB5;
      --pa-badge-bg: #E7E6DF;
      --pa-badge-rim: #D0CFC6;
      --pa-jade: #1B6B5A;
      --pa-disc-bg: #111211;
      --pa-disc-fg: #F4F3EE;
    }
    .pilla-canvas.is-gh-light {
      background: #FFFFFF;
      --pa-bg: #111211;
      --pa-rim: #282B29;
      --pa-shadow: 0 12px 28px rgba(17, 18, 17, 0.14);
      --pa-ink: #F5F5F0;
      --pa-sub: #B0B3AE;
      --pa-sep: #424542;
      --pa-badge-bg: #1C1E1D;
      --pa-badge-rim: #313533;
      --pa-jade: #36A58D;
      --pa-disc-bg: #F5F5F0;
      --pa-disc-fg: #111211;
    }
    .pilla-capsule {
      width: 1460px;
      height: 176px;
      border-radius: 9999px;
      background: var(--pa-bg);
      border: 1px solid var(--pa-rim);
      box-shadow: var(--pa-shadow);
      padding: 0 34px 0 54px;
      display: grid;
      grid-template-columns: auto 1fr auto 108px;
      align-items: center;
      gap: 40px;
    }
    .pilla-url {
      font-family: var(--font-mono);
      font-size: 14px;
      font-weight: 500;
      letter-spacing: 0.02em;
      color: var(--pa-sub);
      opacity: 0.92;
      white-space: nowrap;
      padding: 10px 18px;
      border-radius: 9999px;
      border: 1px solid var(--pa-badge-rim);
      background: var(--pa-badge-bg);
    }
    .pilla-badge {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      height: 44px;
      padding: 0 22px;
      border-radius: 9999px;
      background: var(--pa-badge-bg);
      border: 1px solid var(--pa-badge-rim);
      font-family: var(--font-mono);
      font-size: 13.5px;
      font-weight: 600;
      letter-spacing: 0.12em;
      color: var(--pa-ink);
      white-space: nowrap;
    }
    .pilla-badge .dot-jade { background: var(--pa-jade); }
    .pilla-center {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 10px;
      min-width: 0;
    }
    .pilla-heading {
      margin: 0;
      font-family: var(--font-cjk-serif);
      font-size: 42px;
      font-weight: 600;
      line-height: 1.18;
      color: var(--pa-ink);
      white-space: nowrap;
    }
    .pilla-sub {
      display: flex;
      align-items: center;
      gap: 12px;
      font-family: var(--font-sans);
      font-size: 15.5px;
      color: var(--pa-sub);
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
    .pilla-sub .sep { color: var(--pa-sep); font-weight: 700; }
    .pilla-sub .mono {
      font-family: var(--font-mono);
      font-size: 14.5px;
      font-weight: 500;
      color: var(--pa-ink);
    }
    .pilla-disc {
      width: 108px;
      height: 108px;
      border-radius: 50%;
      background: var(--pa-disc-bg);
      color: var(--pa-disc-fg);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    /* =========================================================================
       PILL B: ネストピル入力バー (Nested Prompt Pill) — 1600 x 240
       Outer capsule: 1500 x 156 (outerR = 78px)
       Inner CTA pill: height 112 (innerR = 56px, inset = 22px => 78 - 22 = 56 concentric!)
       ========================================================================= */
    .pillb-canvas.is-gh-dark {
      background: #0D1117;
      --pb-bg: #16191D;
      --pb-rim: #3B434D;
      --pb-shadow: 0 12px 30px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      --pb-ink: #F5F5F0;
      --pb-sec: #B6BCC4;
      --pb-sep: #333A42;
      --pb-badge-bg: #1E2329;
      --pb-badge-rim: #343C45;
      --pb-jade: #36A58D;
      --pb-btn-bg: #F5F5F0;
      --pb-btn-fg: #111211;
      --pb-btn-arrow: #1B6B5A;
    }
    .pillb-canvas.is-gh-light {
      background: #FFFFFF;
      --pb-bg: #F6F6F2;
      --pb-rim: #C8C8BE;
      --pb-shadow: 0 10px 26px rgba(17, 18, 17, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9);
      --pb-ink: #121312;
      --pb-sec: #4E514D;
      --pb-sep: #D2D2C8;
      --pb-badge-bg: #ECECE6;
      --pb-badge-rim: #D4D4CA;
      --pb-jade: #1B6B5A;
      --pb-btn-bg: #111211;
      --pb-btn-fg: #F7F7F4;
      --pb-btn-arrow: #36A58D;
    }
    .pillb-capsule {
      width: 1500px;
      height: 156px;
      border-radius: 9999px;
      background: var(--pb-bg);
      border: 1.5px solid var(--pb-rim);
      box-shadow: var(--pb-shadow);
      padding: 0 22px 0 44px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
    }
    .pillb-left {
      display: flex;
      align-items: center;
      gap: 22px;
      min-width: 0;
      flex: 1;
    }
    .pillb-badge {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      height: 38px;
      padding: 0 16px;
      border-radius: 9999px;
      background: var(--pb-badge-bg);
      border: 1px solid var(--pb-badge-rim);
      font-family: var(--font-mono);
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: 0.11em;
      color: var(--pb-sec);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .pillb-badge .dot-jade { background: var(--pb-jade); }
    .pillb-vrule {
      width: 1px;
      height: 40px;
      background: var(--pb-sep);
      flex-shrink: 0;
    }
    .pillb-prompt-wrap {
      display: inline-flex;
      align-items: center;
      min-width: 0;
    }
    .pillb-heading {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 35px;
      font-weight: 600;
      line-height: 1.2;
      color: var(--pb-ink);
      white-space: nowrap;
    }
    .pillb-caret {
      display: inline-block;
      width: 2.5px;
      height: 40px;
      background: var(--pb-jade);
      border-radius: 1px;
      margin-left: -9px;
      flex-shrink: 0;
    }
    .pillb-caret.is-off { opacity: 0; }
    .pillb-cta {
      height: 112px;
      padding: 0 42px;
      border-radius: 9999px;
      background: var(--pb-btn-bg);
      color: var(--pb-btn-fg);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      font-family: var(--font-sans);
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.03em;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .pillb-cta svg { color: var(--pb-btn-arrow); }
  </style>
</head>
<body>
  <div id="mount"></div>

  <script type="module">
    import { formatOpticalHeadingHtml } from "/web/editorial.mjs";
    import { hydrateOpticalElements } from "/web/optical-kerning.mjs";
    import { autoCalibrateWao } from "/web/wao-calibrate.mjs";

    const PILLA_HEADING = "ブラウザでライブデモを試す";
    const PILLB_HEADING = "10年後のスタンダードを、東京からつくる。";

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

    /**
     * Exact arc-clearance check for any inner box inside a stadium/pill capsule.
     * Returns minimum signed clearance in px (> 0 means safely inside arc).
     */
    function measureCapsuleClearance(capsuleEl, childEls) {
      const cap = capsuleEl.getBoundingClientRect();
      const R = cap.height / 2;
      const leftCx = cap.left + R;
      const rightCx = cap.right - R;
      const cy = cap.top + R;
      let minClear = Infinity;

      for (const el of childEls) {
        const r = el.getBoundingClientRect();
        const pts = [
          [r.left, r.top],
          [r.left, r.bottom],
          [r.right, r.top],
          [r.right, r.bottom],
        ];
        for (const [px, py] of pts) {
          let clear;
          if (px < leftCx) {
            clear = R - Math.hypot(px - leftCx, py - cy);
          } else if (px > rightCx) {
            clear = R - Math.hypot(px - rightCx, py - cy);
          } else {
            clear = Math.min(py - cap.top, cap.bottom - py);
          }
          if (clear < minClear) minClear = clear;
        }
      }
      return Number(minClear.toFixed(1));
    }

    function createPillA(ghTheme) {
      const capsuleIsDark = ghTheme === "light";
      const root = document.createElement("section");
      root.id = \`pilla-\${ghTheme}\`;
      root.className = \`canvas-slot pilla-canvas is-gh-\${ghTheme}\`;
      root.innerHTML = \`
        <div class="pilla-capsule \${capsuleIsDark ? "ed-on-dark" : "light"}" data-theme="\${capsuleIsDark ? "dark" : "light"}">
          <span class="pilla-badge" data-chk="1"><span class="dot-jade"></span>LIVE DEMO</span>
          <div class="pilla-center" data-chk="1">
            <h2 class="pilla-heading ed-heading" data-role="pa-heading"></h2>
            <div class="pilla-sub">
              <span>文章入力</span><span class="sep">·</span>
              <span>書体切替</span><span class="sep">·</span>
              <span>段幅 <span class="mono">300–660px</span></span><span class="sep">·</span>
              <span>縦組み対応</span><span class="sep">·</span>
              <span>HTML / CSS 出力</span>
            </div>
          </div>
          <span class="pilla-url" data-chk="1">jp-editorial-engine.vercel.app</span>
          <div class="pilla-disc" data-chk="1">
            ${arrowUpRightSvg(46, "currentColor", 2.25, true)}
          </div>
        </div>
      \`;
      return root;
    }

    function createPillB(ghTheme) {
      const isDark = ghTheme === "dark";
      const root = document.createElement("section");
      root.id = \`pillb-\${ghTheme}\`;
      root.className = \`canvas-slot pillb-canvas is-gh-\${ghTheme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", ghTheme);
      root.innerHTML = \`
        <div class="pillb-capsule">
          <div class="pillb-left">
            <span class="pillb-badge" data-chk="1"><span class="dot-jade"></span>LIVE DEMO</span>
            <span class="pillb-vrule"></span>
            <div class="pillb-prompt-wrap" data-chk="1">
              <p class="pillb-heading ed-heading" data-role="pb-heading"></p>
              <span class="pillb-caret" data-role="pb-caret"></span>
            </div>
          </div>
          <div class="pillb-cta" data-chk="1">
            <span>ライブデモを開く</span>
            ${arrowUpRightSvg(20, "currentColor", 2.4)}
          </div>
        </div>
      \`;
      return root;
    }

    async function initAB() {
      const mount = document.getElementById("mount");
      await Promise.all([
        document.fonts.load('400 42px "Newsreader"'),
        document.fonts.load('600 42px "Newsreader"'),
        document.fonts.load('400 20px "Shippori Mincho"'),
        document.fonts.load('600 42px "Shippori Mincho"'),
        document.fonts.load('400 18px "LINE Seed JP"'),
        document.fonts.load('700 20px "LINE Seed JP"'),
        document.fonts.load('400 16px "JetBrains Mono"'),
        document.fonts.load('500 16px "JetBrains Mono"'),
        document.fonts.load('600 16px "JetBrains Mono"'),
      ]);
      await document.fonts.ready;

      const report = { fonts: {}, pills: {} };
      for (const fam of ["Newsreader", "Shippori Mincho", "LINE Seed JP", "JetBrains Mono"]) {
        const loaded = Array.from(document.fonts).filter(
          (f) => f.family.replace(/^["']|["']$/g, "") === fam && f.status === "loaded"
        );
        report.fonts[fam] = { loaded: loaded.length > 0, faces: loaded.length };
      }

      const cal35 = await autoCalibrateWao({
        target: document.createElement("span"),
        jpFont: "Shippori Mincho",
        latinFont: "Newsreader",
        fontWeight: 600,
        fontSizePx: 35,
      });

      const nodes = {
        "pilla-dark": createPillA("dark"),
        "pilla-light": createPillA("light"),
        "pillb-dark": createPillB("dark"),
        "pillb-light": createPillB("light"),
      };
      for (const el of Object.values(nodes)) mount.appendChild(el);

      for (const theme of ["dark", "light"]) {
        // Hydrate Pill A
        const pa = nodes[\`pilla-\${theme}\`];
        const capsuleIsDark = theme === "light";
        const pah = pa.querySelector('[data-role="pa-heading"]');
        pah.innerHTML = formatOpticalHeadingHtml(PILLA_HEADING, { fontSizePx: 42, fontWeight: 600, darkMode: capsuleIsDark });
        await hydrateOpticalElements(pah);

        const paCap = pa.querySelector(".pilla-capsule");
        const paDisc = pa.querySelector(".pilla-disc");
        const paCenter = pa.querySelector(".pilla-center");
        report.pills[\`pillA-\${theme}\`] = {
          hydrated: Boolean(pah.querySelector("[data-ed-hydrated]")),
          outerR: 88,
          discR: 54,
          concentricInsetPx: 34,
          minArcClearancePx: measureCapsuleClearance(paCap, [pa.querySelector(".pilla-badge"), paCenter]),
          centerToDiscGapPx: Math.round(paDisc.getBoundingClientRect().left - pah.getBoundingClientRect().right),
        };

        // Hydrate Pill B
        const pb = nodes[\`pillb-\${theme}\`];
        const isDark = theme === "dark";
        const pbh = pb.querySelector('[data-role="pb-heading"]');
        pbh.innerHTML = formatOpticalHeadingHtml(PILLB_HEADING, { fontSizePx: 35, fontWeight: 600, darkMode: isDark });
        applyCalibration(pbh, cal35);
        await hydrateOpticalElements(pbh);

        const pbCap = pb.querySelector(".pillb-capsule");
        const pbCaret = pb.querySelector('[data-role="pb-caret"]');
        const pbCta = pb.querySelector(".pillb-cta");
        report.pills[\`pillB-\${theme}\`] = {
          hydrated: Boolean(pbh.querySelector("[data-ed-hydrated]")),
          waoScalePct: Number(((cal35?.scale ?? 1) * 100).toFixed(1)),
          outerR: 78,
          innerBtnR: 56,
          concentricInsetPx: 22,
          minArcClearancePx: measureCapsuleClearance(pbCap, [pb.querySelector(".pillb-badge"), pb.querySelector(".pillb-prompt-wrap")]),
          caretToBtnGapPx: Math.round(pbCta.getBoundingClientRect().left - pbCaret.getBoundingClientRect().right),
        };
      }

      window.__setPillBCaret = (theme, visible) => {
        const el = document.querySelector(\`#pillb-\${theme} [data-role="pb-caret"]\`);
        if (el) el.classList.toggle("is-off", !visible);
      };

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__AB_REPORT__ = report;
      window.__AB_READY__ = true;
    }

    initAB().catch((err) => {
      window.__AB_ERROR__ = String(err && err.stack ? err.stack : err);
      console.error(err);
    });
  </script>
</body>
</html>`;
}

function buildPillCHtml() {
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>jp-editorial-engine — Pill C Animated Live Specimen Pill</title>
  ${FONT_LINKS}
  <link rel="stylesheet" href="/assets/editorial-web.css" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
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
    .pillc-canvas {
      width: 1200px;
      height: 280px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-sans);
    }
    .pillc-canvas.theme-dark {
      background: #0D1117;
      --pc-bg: #121518;
      --pc-rim: #343B42;
      --pc-shadow: 0 10px 28px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      --pc-divider: #293036;
      --pc-hairline: #23292F;
      --pc-ruler-bg: #171B20;
      --pc-track: #242A30;
      --pc-ink: #F5F5F0;
      --pc-sec: #B8BDB7;
      --pc-muted: #9EA49E;
      --pc-jade: #36A58D;
      --pc-jade-soft: rgba(54, 165, 141, 0.14);
      --pc-jade-border: rgba(54, 165, 141, 0.40);
      --pc-fault: #D47A65;
      --pc-fault-soft: rgba(212, 122, 101, 0.14);
      --pc-btn-bg: #F5F5F0;
      --pc-btn-fg: #111211;
    }
    .pillc-canvas.theme-light {
      background: #FFFFFF;
      --pc-bg: #F5F5F0;
      --pc-rim: #C9C9C0;
      --pc-shadow: 0 10px 24px rgba(17, 18, 17, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9);
      --pc-divider: #D6D6CE;
      --pc-hairline: #E0E0D8;
      --pc-ruler-bg: #ECECE5;
      --pc-track: #D8D8CF;
      --pc-ink: #121312;
      --pc-sec: #4A4C48;
      --pc-muted: #5F625D;
      --pc-jade: #1B6B5A;
      --pc-jade-soft: rgba(27, 107, 90, 0.10);
      --pc-jade-border: rgba(27, 107, 90, 0.34);
      --pc-fault: #A8442E;
      --pc-fault-soft: rgba(168, 68, 46, 0.10);
      --pc-btn-bg: #111211;
      --pc-btn-fg: #F7F7F4;
    }

    /* Sleek full capsule: 1144 x 228 (outerR = 114px) */
    .pillc-capsule {
      width: 1144px;
      height: 228px;
      border-radius: 9999px;
      background: var(--pc-bg);
      border: 1.5px solid var(--pc-rim);
      box-shadow: var(--pc-shadow);
      display: grid;
      grid-template-columns: 716px 1px 1fr;
      align-items: center;
      overflow: hidden;
    }

    /* Left ~62%: generous 82px left inset clears the R=114 semicircular arc cleanly */
    .pillc-stage {
      height: 100%;
      padding: 20px 26px 18px 82px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .pillc-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-shrink: 0;
    }
    .pillc-cut-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 3px 10px;
      border-radius: 9999px;
      background: var(--pc-jade-soft);
      border: 1px solid var(--pc-jade-border);
      font-family: var(--font-mono);
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.08em;
      color: var(--pc-ink);
      white-space: nowrap;
    }
    .pillc-cut-pill .dot {
      width: 5.5px;
      height: 5.5px;
      border-radius: 50%;
      background: var(--pc-jade);
    }
    .pillc-badge {
      font-family: var(--font-mono);
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.06em;
      padding: 3px 9px;
      border-radius: 9999px;
      color: var(--pc-muted);
      background: var(--pc-ruler-bg);
      border: 1px solid var(--pc-hairline);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .pillc-badge.is-before {
      color: var(--pc-fault);
      background: var(--pc-fault-soft);
      border-color: transparent;
    }
    .pillc-badge.is-after {
      color: var(--pc-jade);
      background: var(--pc-jade-soft);
      border-color: var(--pc-jade-border);
    }

    .pillc-vp {
      position: relative;
      flex: 1;
      margin: 6px 0;
      overflow: hidden;
    }
    .pillc-scene {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
    }
    .pillc-scene.is-active {
      opacity: 1;
      pointer-events: auto;
    }

    /* Cut 1: Optical Kerning Snap */
    .pc1-line {
      display: inline-flex;
      align-items: center;
    }
    .pc1-heading {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 27px;
      font-weight: 600;
      line-height: 1.24;
      color: var(--pc-ink);
      white-space: nowrap;
      display: inline-block;
    }
    .pc1-caret {
      display: inline-block;
      width: 2.5px;
      height: 30px;
      background: var(--pc-jade);
      border-radius: 1px;
      margin-left: -7px;
    }
    .pc1-caret.is-off { opacity: 0; }
    .pc1-bar-row {
      margin-top: 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--pc-muted);
      font-variant-numeric: tabular-nums;
    }
    .pc1-bar-outer {
      position: relative;
      flex: 1;
      height: 5px;
      border-radius: 9999px;
      background: var(--pc-track);
      overflow: hidden;
    }
    .pc1-bar-inner {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      background: var(--pc-jade);
      border-radius: 9999px;
    }
    .pc1-meta-row {
      margin-top: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--pc-muted);
      font-variant-numeric: tabular-nums;
    }
    .pc1-meta-row .jade { color: var(--pc-jade); font-weight: 600; }

    /* Cut 2: Hakogumi 375px Flush-Right Prose */
    .pc2-ruler {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--pc-muted);
      font-variant-numeric: tabular-nums;
    }
    .pc2-track {
      position: relative;
      flex: 1;
      height: 4px;
      border-radius: 9999px;
      background: var(--pc-track);
    }
    .pc2-fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      border-radius: 9999px;
      background: var(--pc-jade);
    }
    .pc2-knob {
      position: absolute;
      top: 50%;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--pc-ink);
      border: 2px solid var(--pc-jade);
      transform: translate(-50%, -50%);
    }
    .pc2-prose-box {
      position: relative;
      width: 560px;
    }
    .pc2-prose {
      margin: 0;
      font-family: var(--font-cjk-serif);
      font-size: 14.5px;
      line-height: 1.72;
      color: var(--pc-ink);
      text-align: justify;
      text-justify: inter-character;
    }
    .pc2-prose.is-mobile-col {
      font-feature-settings: "palt" 1, "kern" 1;
      letter-spacing: calc(0.006em + var(--ed-tone-offset) + var(--ed-irradiation-offset) + var(--ed-fit-offset, 0em));
    }
    .pc2-flush-bar {
      position: absolute;
      top: 2px;
      bottom: 2px;
      right: -10px;
      width: 2px;
      background: var(--pc-jade);
    }
    .pc2-flush-lbl {
      position: absolute;
      top: 2px;
      left: calc(100% + 18px);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.08em;
      color: var(--pc-jade);
      white-space: nowrap;
      line-height: 1.5;
    }

    /* Cut 3: Horizontal -> Vertical-RL + Auto-TCY */
    .pc3-horiz {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 8px;
    }
    .pc3-horiz-h {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 21px;
      font-weight: 600;
      color: var(--pc-ink);
    }
    .pc3-horiz-p {
      margin: 0;
      font-family: var(--font-cjk-serif);
      font-size: 14px;
      line-height: 1.7;
      color: var(--pc-sec);
    }
    .pc3-vert {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
    }
    .pc3-meta {
      width: 224px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pc3-meta-k {
      font-family: var(--font-mono);
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.08em;
      color: var(--pc-jade);
    }
    .pc3-meta-txt {
      margin: 0;
      font-family: var(--font-sans);
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--pc-sec);
    }
    .pc3-chips {
      display: flex;
      gap: 6px;
    }
    .pc3-chip {
      font-family: var(--font-mono);
      font-size: 10px;
      padding: 3px 7px;
      border-radius: 9999px;
      background: var(--pc-ruler-bg);
      border: 1px solid var(--pc-hairline);
      color: var(--pc-ink);
    }
    .pc3-vstage {
      position: relative;
      flex: 1;
      height: 132px;
      padding: 8px 18px;
      background: var(--pc-ruler-bg);
      border: 1px solid var(--pc-hairline);
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .pc3-vguide {
      position: absolute;
      left: 14px;
      right: 14px;
      height: 1.5px;
      background: var(--pc-jade);
      opacity: 0.8;
      pointer-events: none;
    }
    .pc3-vguide.is-top { top: 3px; }
    .pc3-vguide.is-bot { bottom: 3px; }
    .pc3-vinner {
      writing-mode: vertical-rl;
      text-orientation: mixed;
      height: 114px;
      font-family: var(--font-cjk-serif);
      color: var(--pc-ink);
    }
    .pc3-vinner .ed-tcy {
      font-family: var(--font-serif);
      font-size: 0.92em;
    }
    .pc3-vh {
      margin: 0 0 0 18px;
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.3;
      white-space: nowrap;
    }
    .pc3-vp {
      margin: 0;
      font-size: 12.5px;
      line-height: 1.72;
    }

    /* Bottom 3-tab progress indicator */
    .pillc-foot {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      flex-shrink: 0;
    }
    .pillc-seg {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .pillc-seg-lbl {
      font-family: var(--font-mono);
      font-size: 9.5px;
      font-weight: 600;
      letter-spacing: 0.08em;
      color: var(--pc-muted);
    }
    .pillc-seg.is-on .pillc-seg-lbl { color: var(--pc-ink); }
    .pillc-seg-bar {
      height: 2.5px;
      border-radius: 9999px;
      background: var(--pc-track);
      overflow: hidden;
    }
    .pillc-seg-fill {
      height: 100%;
      width: 0%;
      background: var(--pc-jade);
      border-radius: 9999px;
    }

    /* Vertical hairline divider (inset cleanly top & bottom inside capsule) */
    .pillc-vdiv {
      width: 1px;
      height: 154px;
      background: var(--pc-divider);
    }

    /* Right ~38%: Pixel-stable Motionless CTA End (ZERO jitter across all 54 frames!) */
    .pillc-cta-pane {
      height: 100%;
      padding: 24px 56px 24px 32px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
    }
    .pillc-cta-kicker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-family: var(--font-mono);
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.12em;
      color: var(--pc-sec);
    }
    .pillc-cta-kicker .dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 50%;
      background: var(--pc-jade);
    }
    .pillc-btn {
      height: 62px;
      padding: 0 32px;
      border-radius: 9999px;
      background: var(--pc-btn-bg);
      color: var(--pc-btn-fg);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      font-family: var(--font-sans);
      font-size: 17px;
      font-weight: 700;
      letter-spacing: 0.03em;
      white-space: nowrap;
      line-height: 1;
    }
    .pillc-url {
      font-family: var(--font-mono);
      font-size: 12px;
      font-weight: 500;
      color: var(--pc-sec);
      letter-spacing: 0.03em;
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <div id="mount"></div>

  <script type="module">
    import { formatEditorialHtml, formatOpticalHeadingHtml } from "/web/editorial.mjs";
    import { hydrateOpticalElements, fitProseParagraphs } from "/web/optical-kerning.mjs";
    import { autoCalibrateWao } from "/web/wao-calibrate.mjs";

    const C1_TEXT = "10年後のスタンダードを、東京からつくる。";
    const C2_PROSE =
      "読みやすい本文組版を実現するには、複合語の意味を割らない改行制御と行末を揃える箱組みの両立が欠かせません。幅が変わっても語境界を守ります。";
    const C2_PROTECT = ["本文組版", "複合語", "改行制御", "箱組み", "語境界"];
    const C3_HEAD = "12月4日・AI会議";
    const C3_PROSE = "数字やAIの二文字略語が自然に正立し、天地が端正に揃う。";

    function applyCalInterpolated(el, cal, t) {
      const targetScale = cal?.scale ?? 1;
      const targetShift = cal?.baselineShiftEm ?? 0;
      const targetWord = cal?.wordSpaceAdjustEm ?? 0;
      const targetCapsRatio = cal?.scale ? cal.capsScale / cal.scale : 0.96;
      const targetCapsTrack = cal?.capsTrackingEm ?? 0.045;

      const scale = 1 + (targetScale - 1) * t;
      const shift = targetShift * t;
      const word = targetWord * t;
      const capsScale = 1 + (targetScale * targetCapsRatio - 1) * t;
      const capsTrack = targetCapsTrack * t;

      el.style.setProperty("--ed-latin-scale", String(Number(scale.toFixed(4))));
      el.style.setProperty("--ed-latin-shift", \`\${Number(shift.toFixed(4))}em\`);
      el.style.setProperty("--ed-latin-word-space", \`\${Number(word.toFixed(4))}em\`);
      el.style.setProperty("--ed-caps-scale", String(Number(capsScale.toFixed(4))));
      el.style.setProperty("--ed-caps-tracking", \`\${Number(capsTrack.toFixed(4))}em\`);
    }

    function measureCapsuleClearance(capsuleEl, childEls) {
      const cap = capsuleEl.getBoundingClientRect();
      const R = cap.height / 2;
      const leftCx = cap.left + R;
      const rightCx = cap.right - R;
      const cy = cap.top + R;
      let minClear = Infinity;
      for (const el of childEls) {
        const r = el.getBoundingClientRect();
        for (const [px, py] of [
          [r.left, r.top],
          [r.left, r.bottom],
          [r.right, r.top],
          [r.right, r.bottom],
        ]) {
          let clear;
          if (px < leftCx) clear = R - Math.hypot(px - leftCx, py - cy);
          else if (px > rightCx) clear = R - Math.hypot(px - rightCx, py - cy);
          else clear = Math.min(py - cap.top, cap.bottom - py);
          if (clear < minClear) minClear = clear;
        }
      }
      return Number(minClear.toFixed(1));
    }

    function measureFullLineRights(pEl) {
      const range = document.createRange();
      const walker = document.createTreeWalker(pEl, NodeFilter.SHOW_TEXT);
      const chars = [];
      let node;
      while ((node = walker.nextNode())) {
        const text = node.nodeValue || "";
        for (let i = 0; i < text.length; i++) {
          const ch = text[i];
          if (!ch.trim()) continue;
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          chars.push({ ch, top: r.top, right: r.right });
        }
      }
      const lines = [];
      for (const c of chars) {
        let line = lines.find((l) => Math.abs(l.top - c.top) < 7);
        if (!line) {
          line = { top: c.top, right: c.right, lastChar: c.ch, chars: 1 };
          lines.push(line);
        } else {
          line.chars++;
          if (c.right >= line.right) {
            line.right = c.right;
            line.lastChar = c.ch;
          }
        }
      }
      const fullLines = lines.slice(0, -1);
      const boxRight = pEl.getBoundingClientRect().right;
      const spreadPx =
        fullLines.length >= 2
          ? Number((Math.max(...fullLines.map((l) => l.right)) - Math.min(...fullLines.map((l) => l.right))).toFixed(2))
          : 0;
      return {
        totalLines: lines.length,
        fullLineCount: fullLines.length,
        fullLineDetails: fullLines.map((l) => ({
          chars: l.chars,
          lastChar: l.lastChar,
          offsetFromBoxRightPx: Number((l.right - boxRight).toFixed(2)),
        })),
        spreadPx,
      };
    }

    function createPillC(theme) {
      const isDark = theme === "dark";
      const root = document.createElement("section");
      root.id = \`pillc-\${theme}\`;
      root.className = \`pillc-canvas theme-\${theme} \${isDark ? "ed-on-dark" : "light"}\`;
      root.setAttribute("data-theme", theme);
      root.innerHTML = \`
        <div class="pillc-capsule">
          <div class="pillc-stage">
            <div class="pillc-top">
              <span class="pillc-cut-pill"><span class="dot"></span><span data-role="cut-label">01 · OPTICAL KERNING</span></span>
              <span class="pillc-badge" data-role="state-badge">BEFORE · CSS DEFAULT</span>
            </div>

            <div class="pillc-vp">
              <!-- Cut 1: Optical Kerning -->
              <div class="pillc-scene is-active" data-scene="1">
                <div class="pc1-line">
                  <h3 class="pc1-heading ed-heading" data-role="c1-heading"></h3>
                  <span class="pc1-caret" data-role="c1-caret"></span>
                </div>
                <div class="pc1-bar-row">
                  <span>WIDTH</span>
                  <div class="pc1-bar-outer"><div class="pc1-bar-inner" data-role="c1-bar" style="width:100%;"></div></div>
                  <span data-role="c1-wtxt">100%</span>
                </div>
                <div class="pc1-meta-row">
                  <span data-role="c1-ml">CSS DEFAULT · UNKERNED GAPS</span>
                  <span data-role="c1-mr">WAO 100.0% · PEAK 0.00em</span>
                </div>
              </div>

              <!-- Cut 2: Hakogumi 375px -->
              <div class="pillc-scene" data-scene="2">
                <div class="pc2-ruler">
                  <span>WIDTH</span>
                  <div class="pc2-track">
                    <div class="pc2-fill" data-role="c2-fill" style="width:100%;"></div>
                    <div class="pc2-knob" data-role="c2-knob" style="left:100%;"></div>
                  </div>
                  <span data-role="c2-px">1280px</span>
                </div>
                <div class="pc2-prose-box" data-role="c2-box">
                  <span class="pc2-flush-bar"></span>
                  <span class="pc2-flush-lbl" data-role="c2-flbl">FLUSH RIGHT<br/>0 SPLITS</span>
                  <p class="pc2-prose ed-prose" data-role="c2-prose"></p>
                </div>
              </div>

              <!-- Cut 3: Vertical-RL + Auto-TCY -->
              <div class="pillc-scene" data-scene="3">
                <div class="pc3-horiz" data-role="c3-horiz">
                  <h3 class="pc3-horiz-h ed-heading" data-role="c3-horiz-h"></h3>
                  <p class="pc3-horiz-p ed-prose" data-role="c3-horiz-p"></p>
                </div>
                <div class="pc3-vert" data-role="c3-vert" style="opacity:0;">
                  <div class="pc3-meta">
                    <span class="pc3-meta-k">VERTICAL-RL · AUTO-TCY</span>
                    <p class="pc3-meta-txt">2桁数字・英字略語を自動正立し、天地を端正に揃えます。</p>
                    <div class="pc3-chips">
                      <span class="pc3-chip">12 → TCY</span>
                      <span class="pc3-chip">4 → TCY</span>
                      <span class="pc3-chip">AI → TCY</span>
                    </div>
                  </div>
                  <div class="pc3-vstage" data-role="c3-vstage">
                    <span class="pc3-vguide is-top"></span>
                    <span class="pc3-vguide is-bot"></span>
                    <div class="pc3-vinner">
                      <h3 class="pc3-vh ed-heading ed-vertical" data-role="c3-vert-h"></h3>
                      <p class="pc3-vp ed-prose ed-vertical" data-role="c3-vert-p"></p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="pillc-foot">
              <div class="pillc-seg is-on" data-seg="1">
                <span class="pillc-seg-lbl">01 KERNING</span>
                <div class="pillc-seg-bar"><div class="pillc-seg-fill" data-seg-fill="1"></div></div>
              </div>
              <div class="pillc-seg" data-seg="2">
                <span class="pillc-seg-lbl">02 HAKOGUMI</span>
                <div class="pillc-seg-bar"><div class="pillc-seg-fill" data-seg-fill="2"></div></div>
              </div>
              <div class="pillc-seg" data-seg="3">
                <span class="pillc-seg-lbl">03 VERTICAL-RL</span>
                <div class="pillc-seg-bar"><div class="pillc-seg-fill" data-seg-fill="3"></div></div>
              </div>
            </div>
          </div>

          <div class="pillc-vdiv"></div>

          <div class="pillc-cta-pane">
            <span class="pillc-cta-kicker"><span class="dot"></span>LIVE DEMO</span>
            <div class="pillc-btn">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3 2.2L13.5 8L3 13.8V2.2Z"/></svg>
              <span>ライブデモを開く</span>
              ${arrowUpRightSvg(16, "currentColor", 2.3)}
            </div>
            <span class="pillc-url">jp-editorial-engine.vercel.app</span>
          </div>
        </div>
      \`;
      return root;
    }

    const store = {};

    async function initC() {
      const mount = document.getElementById("mount");
      await Promise.all([
        document.fonts.load('400 30px "Newsreader"'),
        document.fonts.load('600 30px "Newsreader"'),
        document.fonts.load('400 20px "Shippori Mincho"'),
        document.fonts.load('600 30px "Shippori Mincho"'),
        document.fonts.load('400 18px "LINE Seed JP"'),
        document.fonts.load('700 18px "LINE Seed JP"'),
        document.fonts.load('400 14px "JetBrains Mono"'),
        document.fonts.load('500 14px "JetBrains Mono"'),
        document.fonts.load('600 14px "JetBrains Mono"'),
      ]);
      await document.fonts.ready;

      const cal27 = await autoCalibrateWao({
        target: document.createElement("span"),
        jpFont: "Shippori Mincho",
        latinFont: "Newsreader",
        fontWeight: 600,
        fontSizePx: 27,
      });

      const report = { proseCanvasCalls: 0, themes: {} };

      function runProseZeroCanvas(fn) {
        const orig = HTMLCanvasElement.prototype.getContext;
        let calls = 0;
        HTMLCanvasElement.prototype.getContext = function (...args) {
          calls++;
          return orig.apply(this, args);
        };
        try {
          fn();
        } finally {
          HTMLCanvasElement.prototype.getContext = orig;
        }
        report.proseCanvasCalls += calls;
        return calls;
      }

      for (const theme of ["dark", "light"]) {
        const isDark = theme === "dark";
        const sec = createPillC(theme);
        mount.appendChild(sec);

        const c1h = sec.querySelector('[data-role="c1-heading"]');
        c1h.innerHTML = formatOpticalHeadingHtml(C1_TEXT, { fontSizePx: 27, fontWeight: 600, darkMode: isDark });
        applyCalInterpolated(c1h, cal27, 1.0);
        await hydrateOpticalElements(c1h);

        const afterW = Math.round(c1h.getBoundingClientRect().width);
        const units = Array.from(c1h.querySelectorAll("[data-ed-u]")).map((u) => ({
          el: u,
          ls: parseFloat(u.style.letterSpacing || "0") || 0,
          wr: parseFloat(u.style.getPropertyValue("--ed-wao-right") || "0") || 0,
          ch: u.textContent || "",
        }));
        let peakVal = 0;
        let peakPair = "";
        units.forEach((u, idx) => {
          const val = Math.abs(u.wr) >= 0.004 ? u.wr : u.ls;
          if (Math.abs(val) > Math.abs(peakVal)) {
            peakVal = val;
            peakPair = u.ch + (units[idx + 1]?.ch || "");
          }
        });

        applyCalInterpolated(c1h, cal27, 0.0);
        for (const u of units) {
          u.el.style.letterSpacing = "0em";
          u.el.style.setProperty("--ed-wao-right", "0em");
        }
        const rawW = Math.round(c1h.getBoundingClientRect().width);

        // Hydrate Cut 2
        const c2p = sec.querySelector('[data-role="c2-prose"]');
        runProseZeroCanvas(() => {
          c2p.innerHTML = formatEditorialHtml(C2_PROSE, { protect: C2_PROTECT });
          delete c2p._edFitDim;
          fitProseParagraphs(sec.querySelector('[data-role="c2-box"]'));
        });

        // Hydrate Cut 3
        const c3hh = sec.querySelector('[data-role="c3-horiz-h"]');
        const c3hp = sec.querySelector('[data-role="c3-horiz-p"]');
        c3hh.innerHTML = formatOpticalHeadingHtml(C3_HEAD, { fontSizePx: 21, fontWeight: 600, darkMode: isDark });
        await hydrateOpticalElements(c3hh);
        runProseZeroCanvas(() => {
          c3hp.innerHTML = formatEditorialHtml(C3_PROSE);
        });

        const c3vh = sec.querySelector('[data-role="c3-vert-h"]');
        const c3vp = sec.querySelector('[data-role="c3-vert-p"]');
        c3vh.innerHTML = formatOpticalHeadingHtml(C3_HEAD, { direction: "vertical", fontSizePx: 13.5, fontWeight: 600, darkMode: isDark });
        await hydrateOpticalElements(c3vh);
        runProseZeroCanvas(() => {
          c3vp.innerHTML = formatEditorialHtml(C3_PROSE, { direction: "vertical", tcy: true });
          delete c3vp._edFitDim;
          fitProseParagraphs(sec.querySelector('[data-role="c3-vstage"]'));
        });

        const tcyCount = sec.querySelectorAll(".pc3-vinner .ed-tcy").length;
        const cap = sec.querySelector(".pillc-capsule");
        const minArcClearancePx = measureCapsuleClearance(cap, [
          sec.querySelector(".pillc-top"),
          sec.querySelector(".pillc-foot"),
          sec.querySelector(".pillc-btn"),
          sec.querySelector(".pillc-url"),
        ]);

        store[theme] = {
          sec,
          c1h,
          units,
          rawW,
          afterW,
          peakVal,
          peakPair,
          waoPct: ((cal27?.scale ?? 1) * 100).toFixed(1),
        };
        report.themes[theme] = {
          rawW,
          afterW,
          diffPx: afterW - rawW,
          barPctBefore: 100,
          barPctAfter: Number(((afterW / rawW) * 100).toFixed(1)),
          peakPair,
          peakEm: Number(peakVal.toFixed(3)),
          waoPct: Number(((cal27?.scale ?? 1) * 100).toFixed(1)),
          verticalTcyCount: tcyCount,
          minArcClearancePx,
          cut2Settled375: null,
        };
      }

      // 54 frames @ 12fps = 4.50s
      window.__setPillCFrame = (theme, frameIdx) => {
        const st = store[theme];
        const { sec, c1h, units, rawW, peakVal, waoPct } = st;
        const cutLabel = sec.querySelector('[data-role="cut-label"]');
        const stateBadge = sec.querySelector('[data-role="state-badge"]');
        const scenes = [1, 2, 3].map((i) => sec.querySelector(\`[data-scene="\${i}"]\`));
        const segItems = [1, 2, 3].map((i) => sec.querySelector(\`[data-seg="\${i}"]\`));
        const segFills = [1, 2, 3].map((i) => sec.querySelector(\`[data-seg-fill="\${i}"]\`));

        const activeCut = frameIdx < 18 ? 0 : frameIdx < 36 ? 1 : 2;
        const localF = frameIdx - activeCut * 18;

        scenes.forEach((s, i) => s.classList.toggle("is-active", i === activeCut));
        segItems.forEach((s, i) => s.classList.toggle("is-on", i === activeCut));
        segFills.forEach((f, i) => {
          if (i < activeCut) f.style.width = "100%";
          else if (i > activeCut) f.style.width = "0%";
          else f.style.width = \`\${Math.round(((localF + 1) / 18) * 100)}%\`;
        });

        stateBadge.classList.remove("is-before", "is-after");

        if (activeCut === 0) {
          cutLabel.textContent = "01 · OPTICAL KERNING";
          const ramp = [0, 0, 0, 0, 0, 0, 0.14, 0.36, 0.64, 0.88, 1, 1, 1, 1, 1, 1, 1, 1];
          const t = ramp[localF];
          applyCalInterpolated(c1h, cal27, t);
          for (const u of units) {
            u.el.style.letterSpacing = \`\${(u.ls * t).toFixed(4)}em\`;
            u.el.style.setProperty("--ed-wao-right", \`\${(u.wr * t).toFixed(4)}em\`);
          }
          const curW = Math.round(c1h.getBoundingClientRect().width);
          const caret = sec.querySelector('[data-role="c1-caret"]');
          caret.classList.toggle("is-off", !(localF < 4 || (localF >= 6 && localF <= 14)));

          const barPct = Math.max(0, Math.min(100, (curW / rawW) * 100));
          sec.querySelector('[data-role="c1-bar"]').style.width = \`\${barPct.toFixed(1)}%\`;
          const diff = curW - rawW;
          const diffStr = \`\${diff >= 0 ? "+" : ""}\${diff}px\`;
          const peakStr = \`\${peakVal >= 0 ? "+" : ""}\${peakVal.toFixed(2)}em\`;

          const wTxt = sec.querySelector('[data-role="c1-wtxt"]');
          const ml = sec.querySelector('[data-role="c1-ml"]');
          const mr = sec.querySelector('[data-role="c1-mr"]');

          if (t === 0) {
            stateBadge.textContent = "BEFORE · CSS DEFAULT";
            stateBadge.classList.add("is-before");
            wTxt.textContent = \`\${curW}px (100%)\`;
            ml.textContent = "CSS DEFAULT · UNKERNED GAPS";
            mr.textContent = "WAO 100.0% · PEAK 0.00em";
          } else if (t < 1) {
            stateBadge.textContent = "SOLVING 2D CONTOURS...";
            wTxt.textContent = \`\${curW}px (\${diffStr})\`;
            ml.textContent = "APPLYING PAIRWISE OPTICAL DELTAS";
            mr.innerHTML = \`<span class="jade">WAO \${(100 + (Number(waoPct) - 100) * t).toFixed(1)}%</span>\`;
          } else {
            stateBadge.textContent = "AFTER · 2D OPTICAL KERN";
            stateBadge.classList.add("is-after");
            wTxt.textContent = \`\${curW}px (\${diffStr})\`;
            ml.innerHTML = \`<span class="jade">2D OPTICAL KERNING ACTIVE</span>\`;
            mr.innerHTML = \`<span class="jade">WAO \${waoPct}% · PEAK \${peakStr}</span>\`;
          }
        } else if (activeCut === 1) {
          cutLabel.textContent = "02 · HAKOGUMI 375PX";
          const steps = [
            [1280, 520], [1280, 520], [1280, 520],
            [1120, 492], [960, 464], [800, 434], [660, 408], [540, 384], [450, 366], [400, 354],
            [375, 344], [375, 344], [375, 344], [375, 344], [375, 344], [375, 344], [375, 344], [375, 344],
          ];
          const [vpPx, boxW] = steps[localF];
          const ratio = (vpPx - 375) / (1280 - 375);
          const fillPct = Math.round(18 + ratio * 82);
          sec.querySelector('[data-role="c2-fill"]').style.width = \`\${fillPct}%\`;
          sec.querySelector('[data-role="c2-knob"]').style.left = \`\${fillPct}%\`;
          sec.querySelector('[data-role="c2-px"]').textContent = \`\${vpPx}px\`;

          const box = sec.querySelector('[data-role="c2-box"]');
          box.style.width = \`\${boxW}px\`;
          const p = sec.querySelector('[data-role="c2-prose"]');
          p.classList.toggle("is-mobile-col", vpPx <= 639);
          delete p._edFitDim;
          fitProseParagraphs(box);

          sec.querySelector('[data-role="c2-flbl"]').style.opacity = vpPx <= 540 ? "1" : "0";

          if (frameIdx === 32) {
            report.themes[theme].cut2Settled375 = measureFullLineRights(p);
          }

          stateBadge.textContent = \`WIDTH \${vpPx}px · FLUSH RIGHT\`;
          stateBadge.classList.add("is-after");
        } else {
          cutLabel.textContent = "03 · VERTICAL-RL + AUTO-TCY";
          const horiz = sec.querySelector('[data-role="c3-horiz"]');
          const vert = sec.querySelector('[data-role="c3-vert"]');
          if (localF < 4) {
            horiz.style.opacity = "1";
            vert.style.opacity = "0";
            stateBadge.textContent = "HORIZONTAL → VERTICAL-RL";
          } else if (localF < 7) {
            const k = (localF - 3) / 4;
            horiz.style.opacity = String(Number((1 - k).toFixed(2)));
            vert.style.opacity = String(Number(k.toFixed(2)));
            stateBadge.textContent = "SWITCHING WRITING-MODE...";
          } else {
            horiz.style.opacity = "0";
            vert.style.opacity = "1";
            stateBadge.textContent = "AUTO-TCY CENTERED · 天地揃え";
            stateBadge.classList.add("is-after");
          }
        }
      };

      // Pre-measure Frame 32 settled 375px flush-right prose
      window.__setPillCFrame("dark", 32);
      window.__setPillCFrame("light", 32);
      // Default to Frame 14 (Cut 1 After)
      window.__setPillCFrame("dark", 14);
      window.__setPillCFrame("light", 14);

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__C_REPORT__ = report;
      window.__C_READY__ = true;
    }

    initC().catch((err) => {
      window.__C_ERROR__ = String(err && err.stack ? err.stack : err);
      console.error(err);
    });
  </script>
</body>
</html>`;
}

function buildPillCKeyframeAuditHtml(theme, keyframeUrls) {
  const isDark = theme === "dark";
  const bg = isDark ? "#0D1117" : "#FFFFFF";
  const fg = isDark ? "#E6EDF3" : "#1F2328";
  const muted = isDark ? "#8B949E" : "#59636E";
  const border = isDark ? "#30363D" : "#D0D7DE";
  const items = [
    { label: "FRAME 02 / 54 (0.17s) — CUT 1 BEFORE · CSS DEFAULT", src: keyframeUrls[0] },
    { label: "FRAME 14 / 54 (1.17s) — CUT 1 AFTER · 2D OPTICAL KERNING + WAO", src: keyframeUrls[1] },
    { label: "FRAME 32 / 54 (2.67s) — CUT 2 HAKOGUMI 375px · FLUSH RIGHT PROSE", src: keyframeUrls[2] },
    { label: "FRAME 48 / 54 (4.00s) — CUT 3 VERTICAL-RL + AUTO-TCY CENTERED", src: keyframeUrls[3] },
  ];
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>Pill C Keyframe Audit Sheet (${theme})</title>
  ${FONT_LINKS}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; padding: 20px; background: ${bg}; color: ${fg}; font-family: "JetBrains Mono", monospace; }
    .sheet { width: 1200px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; padding-bottom: 10px; border-bottom: 1px solid ${border}; font-size: 13px; }
    .hdr .muted { color: ${muted}; }
    .kf-block { display: flex; flex-direction: column; gap: 6px; }
    .kf-label { font-size: 11.5px; font-weight: 600; letter-spacing: 0.06em; color: ${muted}; }
    .kf-block img { display: block; width: 1200px; height: 280px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <span>PILL C ANIMATED SPECIMEN — 4-KEYFRAME 1:1 AUDIT SHEET (${theme.toUpperCase()})</span>
      <span class="muted">1200 × 280 · 54 FRAMES @ 12FPS · 4.5s LOOP</span>
    </div>
    ${items
      .map(
        (it) => `<div class="kf-block">
      <div class="kf-label">${it.label}</div>
      <img src="${it.src}" />
    </div>`
      )
      .join("\n")}
  </div>
</body>
</html>`;
}

function buildGithubPillsContextHtml(theme) {
  const isDark = theme === "dark";
  const bg = isDark ? "#0D1117" : "#FFFFFF";
  const border = isDark ? "#30363D" : "#D0D7DE";
  const fg = isDark ? "#E6EDF3" : "#1F2328";
  const muted = isDark ? "#8B949E" : "#59636E";
  const linkColor = isDark ? "#58A6FF" : "#0969DA";
  const badgeBg = isDark ? "#21262D" : "#24292F";
  const labelBg = isDark ? "#161B22" : "#F6F8FA";
  const suf = isDark ? "dark" : "light";

  const pills = [
    {
      tag: "PILL A — 明暗反転・巨大ピル (Inverted Editorial Pill)",
      meta: "1600×240 · Static 2x PNG · Concentric 108px ↗ Disc",
      src: `/out/${isDark ? "01_pillA_inverted_dark.png" : "02_pillA_inverted_light.png"}`,
    },
    {
      tag: "PILL B — ネストピル入力バー (Nested Prompt Pill · GIF)",
      meta: "1600×240 · 2-Frame Blinking Caret GIF + Static PNG",
      src: `/out/${isDark ? "03_pillB_prompt_dark.png" : "04_pillB_prompt_light.png"}`,
    },
    {
      tag: "PILL C — 動くライブ組版ピル (Animated Live Specimen · GIF Keyframe)",
      meta: "1200×280 · 4.5s 3-Cut Loop GIF",
      src: `/out/_pillc_context_still_${suf}.png`,
    },
  ];

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>GitHub README ${theme} — 3 Pill Banner Candidates Context Sheet</title>
  ${FONT_LINKS}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 0;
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
    .gh-md { padding: 28px 32px 36px 32px; }
    .gh-md img.plate { display: block; width: 100%; height: auto; margin: 0 0 18px 0; }
    .badges { display: flex; justify-content: center; flex-wrap: wrap; gap: 6px; margin: 0 0 18px 0; }
    .badge { display: inline-flex; font-family: "JetBrains Mono", monospace; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; line-height: 1; }
    .badge .l { background: #1C1C1C; color: #E5E5E0; padding: 5px 8px; }
    .badge .r { background: ${badgeBg}; color: #FFFFFF; padding: 5px 9px; }
    .badge.is-jade .r { background: #1B6B5A; color: #FFFFFF; }
    .lead { text-align: center; margin: 0 0 24px 0; font-size: 14.5px; }
    .lead sub { display: block; margin-top: 6px; color: ${muted}; font-size: 12px; }
    .pill-block { margin: 0 0 26px 0; }
    .pill-label {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 6px 12px;
      margin-bottom: 10px;
      background: ${labelBg};
      border: 1px solid ${border};
      border-radius: 4px;
      font-family: "JetBrains Mono", "LINE Seed JP", monospace;
      font-size: 11.5px;
      font-weight: 600;
      color: ${fg};
    }
    .pill-label .meta { color: ${muted}; font-weight: 400; font-size: 11px; }
    .pill-block img { display: block; width: 100%; height: auto; }
    .helper-link {
      text-align: center;
      margin: 6px 0 0 0;
      font-size: 12.5px;
      color: ${muted};
    }
    .helper-link a {
      color: ${linkColor};
      text-decoration: none;
    }
    h2 {
      font-size: 20px;
      margin: 30px 0 14px 0;
      padding-bottom: 8px;
      border-bottom: 1px solid ${border};
    }
    .fig-note {
      font-family: "JetBrains Mono", monospace;
      font-size: 11px;
      color: ${muted};
      margin: 0 0 10px 0;
    }
  </style>
</head>
<body>
  <div class="gh-wrap">
    <div class="gh-bar">
      <span>README.md — GitHub ${isDark ? "Dark (#0D1117)" : "Light (#FFFFFF)"} · 896px Column · 3 Pill Banner Candidates</span>
      <span>prefers-color-scheme: ${theme}</span>
    </div>
    <div class="gh-md">
      <img class="plate" src="/assets/hero-banner-light.png" />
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

      ${pills
        .map(
          (p) => `<div class="pill-block">
        <div class="pill-label"><span>${p.tag}</span><span class="meta">${p.meta}</span></div>
        <img src="${p.src}" />
        <div class="helper-link">Live Demo → <a href="https://jp-editorial-engine.vercel.app/">https://jp-editorial-engine.vercel.app/</a></div>
      </div>`
        )
        .join("\n")}

      <h2>Before / After — 従来の CSS 組版との違い</h2>
      <div class="fig-note">STATIC RECTANGULAR PLATE BELOW (FIG. 01) — CONTRAST AGAINST FULL-CAPSULE PILLS ABOVE</div>
      <img class="plate" src="/assets/specimen-comparison-light.png" />
    </div>
  </div>
</body>
</html>`;
}

function buildMobile350pxPillsHtml() {
  const rows = [
    { label: "PILL A — 明暗反転・巨大ピル", dark: "/out/01_pillA_inverted_dark.png", light: "/out/02_pillA_inverted_light.png" },
    { label: "PILL B — ネストピル入力バー (GIF)", dark: "/out/03_pillB_prompt_dark.png", light: "/out/04_pillB_prompt_light.png" },
    { label: "PILL C — 動くライブ組版ピル (GIF)", dark: "/out/_pillc_context_still_dark.png", light: "/out/_pillc_context_still_light.png" },
  ];
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <link rel="icon" href="data:," />
  <title>Mobile 350px GitHub Column Check — 3 Pill Variations</title>
  ${FONT_LINKS}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: #16181C;
      font-family: "JetBrains Mono", "LINE Seed JP", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .grid {
      width: 820px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: 398px 398px;
      gap: 24px;
    }
    .col {
      padding: 20px 24px 28px 24px;
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      gap: 22px;
    }
    .col-dark { background: #0D1117; color: #E6EDF3; border: 1px solid #30363D; --muted: #8B949E; --link: #58A6FF; }
    .col-light { background: #FFFFFF; color: #1F2328; border: 1px solid #D0D7DE; --muted: #59636E; --link: #0969DA; }
    .col-hdr {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.06em;
      padding-bottom: 10px;
      border-bottom: 1px solid currentColor;
      opacity: 0.72;
    }
    .item { display: flex; flex-direction: column; gap: 6px; }
    .item-lbl { font-size: 10.5px; font-weight: 600; opacity: 0.78; }
    .item img { display: block; width: 350px; height: auto; }
    .helper {
      text-align: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 10.5px;
      color: var(--muted);
      margin-top: 2px;
    }
    .helper span { color: var(--link); }
  </style>
</head>
<body>
  <div class="grid">
    <div class="col col-dark">
      <div class="col-hdr">GITHUB DARK (#0D1117) · EXACT 350px MOBILE COLUMN</div>
      ${rows
        .map(
          (r) => `<div class="item">
        <span class="item-lbl">${r.label}</span>
        <img src="${r.dark}" />
        <div class="helper">Live Demo → <span>https://jp-editorial-engine.vercel.app/</span></div>
      </div>`
        )
        .join("\n")}
    </div>
    <div class="col col-light">
      <div class="col-hdr">GITHUB LIGHT (#FFFFFF) · EXACT 350px MOBILE COLUMN</div>
      ${rows
        .map(
          (r) => `<div class="item">
        <span class="item-lbl">${r.label}</span>
        <img src="${r.light}" />
        <div class="helper">Live Demo → <span>https://jp-editorial-engine.vercel.app/</span></div>
      </div>`
        )
        .join("\n")}
    </div>
  </div>
</body>
</html>`;
}

function buildInteractivePillsGalleryHtml(fileStats) {
  return `<!doctype html>
<html lang="ja" data-theme="dark" data-viewport="desktop">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="icon" href="data:," />
  <title>jp-editorial-engine — 3 Pill-Shaped Live Demo Banner Variations</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    :root {
      --bg: #0D1117;
      --surface: #161B22;
      --border: #30363D;
      --ink: #E6EDF3;
      --muted: #8B949E;
      --link: #58A6FF;
      --jade: #36A58D;
      --btn-bg: #21262D;
      --btn-active: #F5F5F0;
      --btn-active-fg: #0D1117;
    }
    html[data-theme="light"] {
      --bg: #FFFFFF;
      --surface: #F6F8FA;
      --border: #D0D7DE;
      --ink: #1F2328;
      --muted: #59636E;
      --link: #0969DA;
      --jade: #1B6B5A;
      --btn-bg: #F3F4F6;
      --btn-active: #111211;
      --btn-active-fg: #FFFFFF;
    }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", sans-serif;
      line-height: 1.6;
      transition: background 180ms ease, color 180ms ease;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 50;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 12px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 600;
    }
    .brand .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--jade); }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .seg {
      display: inline-flex;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      background: var(--btn-bg);
    }
    .seg button {
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--muted);
      padding: 7px 13px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .seg button.is-active { background: var(--btn-active); color: var(--btn-active-fg); }
    .nav-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .nav-pills button {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--btn-bg);
      color: var(--ink);
      padding: 6px 11px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .nav-pills button.is-active { border-color: var(--jade); color: var(--jade); }

    .stage-wrap { padding: 28px 16px 64px 16px; display: flex; justify-content: center; }
    .gh-frame {
      width: 896px;
      max-width: 100%;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--bg);
      overflow: hidden;
      transition: width 220ms ease;
    }
    html[data-viewport="mobile"] .gh-frame { width: 382px; }
    .gh-frame-bar {
      padding: 9px 16px;
      border-bottom: 1px solid var(--border);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
    }
    .gh-md { padding: 26px 32px 36px 32px; }
    html[data-viewport="mobile"] .gh-md { padding: 16px 15px 24px 15px; }
    .gh-md img.plate { display: block; width: 100%; height: auto; margin: 0 0 16px 0; }
    .badges { display: flex; justify-content: center; flex-wrap: wrap; gap: 5px; margin: 0 0 16px 0; }
    .badge { display: inline-flex; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; font-weight: 600; line-height: 1; }
    .badge .l { background: #1C1C1C; color: #E5E5E0; padding: 4px 7px; }
    .badge .r { background: #2E2E2E; color: #FFFFFF; padding: 4px 8px; }
    .badge.is-jade .r { background: #1B6B5A; }
    .lead { text-align: center; margin: 0 0 22px 0; font-size: 14px; }
    .lead sub { display: block; margin-top: 5px; color: var(--muted); font-size: 11.5px; }
    .candidate-card { margin: 0 0 28px 0; }
    .candidate-card.is-hidden { display: none; }
    .candidate-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      padding: 7px 12px;
      margin-bottom: 10px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 5px;
      font-size: 12px;
    }
    .candidate-title { font-weight: 700; display: flex; align-items: center; gap: 8px; }
    .tag-gif {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      padding: 2px 7px;
      border-radius: 9999px;
      background: var(--jade);
      color: #FFFFFF;
    }
    .candidate-meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); }
    .banner-link { display: block; text-decoration: none; transition: transform 140ms ease, opacity 140ms ease; }
    .banner-link:hover { opacity: 0.96; transform: translateY(-1px); }
    .banner-link img { display: block; width: 100%; height: auto; }
    .helper-link { text-align: center; margin-top: 6px; font-size: 12.5px; color: var(--muted); }
    .helper-link a { color: var(--link); text-decoration: none; }
    .helper-link a:hover { text-decoration: underline; }
    h2 { font-size: 19px; margin: 28px 0 12px 0; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
    .ref-note { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); margin-bottom: 10px; }
  </style>
</head>
<body>
  <header class="toolbar">
    <div class="brand">
      <span class="dot"></span>
      <span>jp-editorial-engine · 3 Pill-Shaped Live Demo Banner Variations</span>
    </div>
    <div class="controls">
      <div class="seg" role="group" aria-label="GitHub Theme">
        <button type="button" data-set-theme="dark" class="is-active">GitHub Dark (#0D1117)</button>
        <button type="button" data-set-theme="light">GitHub Light (#FFFFFF)</button>
      </div>
      <div class="seg" role="group" aria-label="Viewport Width">
        <button type="button" data-set-vp="desktop" class="is-active">Desktop 896px</button>
        <button type="button" data-set-vp="mobile">Mobile 350px</button>
      </div>
      <div class="nav-pills" role="group" aria-label="Filter Pill">
        <button type="button" data-filter="all" class="is-active">All 3 Pills</button>
        <button type="button" data-filter="pillA">Pill A 反転巨大ピル</button>
        <button type="button" data-filter="pillB">Pill B ネスト入力ピル</button>
        <button type="button" data-filter="pillC">Pill C 動く組版ピル</button>
      </div>
    </div>
  </header>

  <main class="stage-wrap">
    <div class="gh-frame">
      <div class="gh-frame-bar">
        <span id="frameLabel">README.md — GitHub Dark (#0D1117) · 896px Desktop Column</span>
        <span>Click any pill → jp-editorial-engine.vercel.app</span>
      </div>
      <div class="gh-md">
        <img class="plate" data-dark="context-assets/hero-banner-light.png" data-light="context-assets/hero-banner-light.png" src="context-assets/hero-banner-light.png" alt="Hero Banner" />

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

        <section class="candidate-card" data-pat="pillA">
          <div class="candidate-head">
            <span class="candidate-title">PILL A — 明暗反転・巨大ピル (Inverted Editorial Pill)</span>
            <span class="candidate-meta">1600×240 (2x PNG) · Concentric 108px ↗ Disc</span>
          </div>
          <a class="banner-link" href="https://jp-editorial-engine.vercel.app/" target="_blank" rel="noopener noreferrer">
            <img data-dark="01_pillA_inverted_dark.png" data-light="02_pillA_inverted_light.png" src="01_pillA_inverted_dark.png" alt="Pill A Inverted Editorial Pill" />
          </a>
          <div class="helper-link">Live Demo → <a href="https://jp-editorial-engine.vercel.app/" target="_blank" rel="noopener noreferrer">https://jp-editorial-engine.vercel.app/</a></div>
        </section>

        <section class="candidate-card" data-pat="pillB">
          <div class="candidate-head">
            <span class="candidate-title">PILL B — ネストピル入力バー (Nested Prompt Pill) <span class="tag-gif">BLINKING CARET GIF</span></span>
            <span class="candidate-meta">1600×240 · 2-Frame 1.4s · Dark ${fileStats.pillBDarkKB}KB / Light ${fileStats.pillBLightKB}KB</span>
          </div>
          <a class="banner-link" href="https://jp-editorial-engine.vercel.app/" target="_blank" rel="noopener noreferrer">
            <img data-dark="03_pillB_prompt_dark.gif" data-light="04_pillB_prompt_light.gif" src="03_pillB_prompt_dark.gif" alt="Pill B Nested Prompt Pill GIF" />
          </a>
          <div class="helper-link">Live Demo → <a href="https://jp-editorial-engine.vercel.app/" target="_blank" rel="noopener noreferrer">https://jp-editorial-engine.vercel.app/</a></div>
        </section>

        <section class="candidate-card" data-pat="pillC">
          <div class="candidate-head">
            <span class="candidate-title">PILL C — 動くライブ組版ピル (Animated Live Specimen Pill) <span class="tag-gif">LIVE 3-CUT GIF</span></span>
            <span class="candidate-meta">1200×280 · 54f 4.5s · Dark ${fileStats.pillCDarkKB}KB / Light ${fileStats.pillCLightKB}KB</span>
          </div>
          <a class="banner-link" href="https://jp-editorial-engine.vercel.app/" target="_blank" rel="noopener noreferrer">
            <img data-dark="05_pillC_animated_dark.gif" data-light="06_pillC_animated_light.gif" src="05_pillC_animated_dark.gif" alt="Pill C Animated Live Specimen Pill GIF" />
          </a>
          <div class="helper-link">Live Demo → <a href="https://jp-editorial-engine.vercel.app/" target="_blank" rel="noopener noreferrer">https://jp-editorial-engine.vercel.app/</a></div>
        </section>

        <h2>Before / After — 従来の CSS 組版との違い</h2>
        <div class="ref-note">STATIC RECTANGULAR REFERENCE PLATE (FIG. 01) — COMPARE AGAINST FULL-CAPSULE PILLS ABOVE</div>
        <img class="plate" data-dark="context-assets/specimen-comparison-light.png" data-light="context-assets/specimen-comparison-light.png" src="context-assets/specimen-comparison-light.png" alt="FIG. 01 Specimen Comparison" />
      </div>
    </div>
  </main>

  <script>
    const root = document.documentElement;
    const frameLabel = document.getElementById("frameLabel");
    function updateImages() {
      const theme = root.getAttribute("data-theme");
      const vp = root.getAttribute("data-viewport");
      document.querySelectorAll("img[data-dark]").forEach((img) => {
        const next = img.getAttribute(theme === "dark" ? "data-dark" : "data-light");
        if (img.getAttribute("src") !== next) img.setAttribute("src", next);
      });
      frameLabel.textContent =
        "README.md — " +
        (theme === "dark" ? "GitHub Dark (#0D1117)" : "GitHub Light (#FFFFFF)") +
        " · " +
        (vp === "desktop" ? "896px Desktop Column" : "350px Mobile Column");
    }
    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-set-theme]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        root.setAttribute("data-theme", btn.getAttribute("data-set-theme"));
        updateImages();
      });
    });
    document.querySelectorAll("[data-set-vp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-set-vp]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        root.setAttribute("data-viewport", btn.getAttribute("data-set-vp"));
        updateImages();
      });
    });
    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const val = btn.getAttribute("data-filter");
        document.querySelectorAll(".candidate-card").forEach((c) => {
          c.classList.toggle("is-hidden", val !== "all" && c.getAttribute("data-pat") !== val);
        });
      });
    });
  </script>
</body>
</html>`;
}

async function waitForFlag(cdp, sessionId, flagName, errName) {
  for (let i = 0; i < 240; i++) {
    const res = await cdp.send(
      "Runtime.evaluate",
      {
        expression: `JSON.stringify({ ready: !!window.${flagName}, err: window.${errName} || null })`,
        returnByValue: true,
      },
      sessionId
    );
    const parsed = JSON.parse(res?.result?.value || "{}");
    if (parsed.err) throw new Error(`Page error (${errName}): ${parsed.err}`);
    if (parsed.ready) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${flagName}`);
}

async function waitForImagesAndFonts(cdp, sessionId) {
  for (let i = 0; i < 100; i++) {
    const r = await cdp.send(
      "Runtime.evaluate",
      {
        expression:
          "document.readyState === 'complete' && Array.from(document.images).every(im => im.complete && im.naturalWidth > 0)",
        returnByValue: true,
      },
      sessionId
    );
    if (r?.result?.value === true) break;
    await new Promise((res) => setTimeout(res, 100));
  }
  await cdp.send("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true }, sessionId);
  await cdp.send(
    "Runtime.evaluate",
    { expression: "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))", awaitPromise: true },
    sessionId
  );
}

async function captureElementPng(cdp, sessionId, elemId, width, height, { omitBackground = false } = {}) {
  const rectRes = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `(() => { const r = document.getElementById(${JSON.stringify(elemId)}).getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height }); })()`,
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
      omitBackground,
      clip: { x: rect.x, y: rect.y, width, height, scale: 1 },
    },
    sessionId
  );
  return Buffer.from(shot.data, "base64");
}

async function main() {
  const outDir = parseOutDir(process.argv);
  const contextAssetsDir = path.join(outDir, "context-assets");
  fs.mkdirSync(contextAssetsDir, { recursive: true });

  for (const fname of [
    "hero-banner-light.png",
    "specimen-comparison-light.png",
  ]) {
    fs.copyFileSync(path.join(ASSETS_DIR, fname), path.join(contextAssetsDir, fname));
  }

  const dynamicRoutes = {
    "/ab.html": buildPillABHtml(),
    "/pillc.html": buildPillCHtml(),
    "/audit-pillc-dark.html": "",
    "/audit-pillc-light.html": "",
    "/context-dark.html": () => buildGithubPillsContextHtml("dark"),
    "/context-light.html": () => buildGithubPillsContextHtml("light"),
    "/mobile-350.html": () => buildMobile350pxPillsHtml(),
  };

  const { server, port } = await startLocalServer(dynamicRoutes, outDir);
  const chromeBin = findChromeBinary();
  const { wsUrl, cleanup } = await launchHeadlessCDP(chromeBin);
  const cdp = new CDPClient(wsUrl);

  const consoleErrors = [];
  const pageExceptions = [];
  const failedRequests = [];
  const httpErrors = [];
  const tmpFramesRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-pill-frames-"));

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

    // =========================================================================
    // STAGE 1: Pill A (2x PNG) + Pill B (2x PNG + 2-frame blinking caret GIF)
    // =========================================================================
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1600, height: 1100, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/ab.html` }, sessionId);
    await waitForFlag(cdp, sessionId, "__AB_READY__", "__AB_ERROR__");

    const abReportRes = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify(window.__AB_REPORT__)", returnByValue: true },
      sessionId
    );
    const abReport = JSON.parse(abReportRes.result.value);

    if (process.argv.includes("--pilla-assets")) {
      await cdp.send(
        "Runtime.evaluate",
        {
          expression: `(() => {
            document.documentElement.style.background = "transparent";
            document.body.style.background = "transparent";
            document.querySelectorAll(".pilla-canvas").forEach(el => { el.style.background = "transparent"; });
            return true;
          })()`,
          returnByValue: true,
        },
        sessionId
      );
      await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
      const assetsDir = path.join(REPO_ROOT, "assets");
      for (const c of [
        { id: "pilla-dark", file: "live-demo-banner-dark.png" },
        { id: "pilla-light", file: "live-demo-banner-light.png" },
      ]) {
        const buf = await captureElementPng(cdp, sessionId, c.id, 1600, 240, { omitBackground: true });
        fs.writeFileSync(path.join(assetsDir, c.file), buf);
      }
      console.log(JSON.stringify({ mode: "pilla-assets", abReport }, null, 2));
      return;
    }

    for (const c of [
      { id: "pilla-dark", file: "01_pillA_inverted_dark.png" },
      { id: "pilla-light", file: "02_pillA_inverted_light.png" },
      { id: "pillb-dark", file: "03_pillB_prompt_dark.png" },
      { id: "pillb-light", file: "04_pillB_prompt_light.png" },
    ]) {
      const buf = await captureElementPng(cdp, sessionId, c.id, 1600, 240);
      fs.writeFileSync(path.join(outDir, c.file), buf);
    }

    // Pill B 2-frame blinking caret GIFs at 1x DPR (1600x240, crisp & < 40KB)
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    for (const [theme, gifName] of [
      ["dark", "03_pillB_prompt_dark.gif"],
      ["light", "04_pillB_prompt_light.gif"],
    ]) {
      const fDir = path.join(tmpFramesRoot, `pillb-${theme}`);
      fs.mkdirSync(fDir, { recursive: true });
      for (const [idx, visible] of [
        [0, true],
        [1, false],
      ]) {
        await cdp.send(
          "Runtime.evaluate",
          {
            expression: `window.__setPillBCaret(${JSON.stringify(theme)}, ${visible}); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));`,
            awaitPromise: true,
          },
          sessionId
        );
        const buf = await captureElementPng(cdp, sessionId, `pillb-${theme}`, 1600, 240);
        fs.writeFileSync(path.join(fDir, `frame_${String(idx).padStart(2, "0")}.png`), buf);
      }
      encodeGifWithFfmpeg({
        framePattern: path.join(fDir, "frame_%02d.png"),
        framerate: "10/7",
        outPath: path.join(outDir, gifName),
        maxColors: 64,
        statsMode: "full",
      });
    }

    // =========================================================================
    // STAGE 2: Pill C (54f @ 12fps = 4.5s loop GIF) + 4-Keyframe Audit Sheets
    // =========================================================================
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1200, height: 640, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/pillc.html` }, sessionId);
    await waitForFlag(cdp, sessionId, "__C_READY__", "__C_ERROR__");

    const cReportRes = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify(window.__C_REPORT__)", returnByValue: true },
      sessionId
    );
    const cReport = JSON.parse(cReportRes.result.value);

    const KEYFRAME_INDICES = [2, 14, 32, 48];
    const pillCKeyframes = { dark: [], light: [] };

    for (const [theme, gifName] of [
      ["dark", "05_pillC_animated_dark.gif"],
      ["light", "06_pillC_animated_light.gif"],
    ]) {
      const fDir = path.join(tmpFramesRoot, `pillc-${theme}`);
      fs.mkdirSync(fDir, { recursive: true });
      for (let f = 0; f < 54; f++) {
        await cdp.send(
          "Runtime.evaluate",
          {
            expression: `window.__setPillCFrame(${JSON.stringify(theme)}, ${f}); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));`,
            awaitPromise: true,
          },
          sessionId
        );
        const buf = await captureElementPng(cdp, sessionId, `pillc-${theme}`, 1200, 280);
        fs.writeFileSync(path.join(fDir, `frame_${String(f).padStart(3, "0")}.png`), buf);
        if (KEYFRAME_INDICES.includes(f)) {
          pillCKeyframes[theme].push(`data:image/png;base64,${buf.toString("base64")}`);
        }
        if (f === 14) {
          fs.writeFileSync(path.join(outDir, `_pillc_context_still_${theme}.png`), buf);
        }
      }
      encodeGifWithFfmpeg({
        framePattern: path.join(fDir, "frame_%03d.png"),
        framerate: 12,
        outPath: path.join(outDir, gifName),
        maxColors: 128,
        statsMode: "diff",
      });
    }

    dynamicRoutes["/audit-pillc-dark.html"] = buildPillCKeyframeAuditHtml("dark", pillCKeyframes.dark);
    dynamicRoutes["/audit-pillc-light.html"] = buildPillCKeyframeAuditHtml("light", pillCKeyframes.light);

    for (const [theme, outName] of [
      ["dark", "audit_pillC_keyframes_dark.png"],
      ["light", "audit_pillC_keyframes_light.png"],
    ]) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: 1240, height: 1320, deviceScaleFactor: 1, mobile: false },
        sessionId
      );
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/audit-pillc-${theme}.html` }, sessionId);
      await waitForImagesAndFonts(cdp, sessionId);
      const szRes = await cdp.send(
        "Runtime.evaluate",
        { expression: "JSON.stringify({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })", returnByValue: true },
        sessionId
      );
      const sz = JSON.parse(szRes.result.value);
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: Math.max(1240, sz.w), height: sz.h, deviceScaleFactor: 1, mobile: false },
        sessionId
      );
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
      fs.writeFileSync(path.join(outDir, outName), Buffer.from(shot.data, "base64"));
    }

    // =========================================================================
    // STAGE 3: GitHub Dark & Light Context Sheets (896px col in 1020px frame)
    // =========================================================================
    for (const [theme, outName] of [
      ["dark", "07_github_dark_pills_context.png"],
      ["light", "08_github_light_pills_context.png"],
    ]) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: 1020, height: 1400, deviceScaleFactor: 2, mobile: false },
        sessionId
      );
      await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/context-${theme}.html` }, sessionId);
      await waitForImagesAndFonts(cdp, sessionId);
      const szRes = await cdp.send(
        "Runtime.evaluate",
        { expression: "JSON.stringify({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })", returnByValue: true },
        sessionId
      );
      const sz = JSON.parse(szRes.result.value);
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width: 1020, height: sz.h, deviceScaleFactor: 2, mobile: false },
        sessionId
      );
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
      fs.writeFileSync(path.join(outDir, outName), Buffer.from(shot.data, "base64"));
    }

    // =========================================================================
    // STAGE 4: Mobile 350px Check Sheet (Dark + Light side-by-side)
    // =========================================================================
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 868, height: 200, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/mobile-350.html` }, sessionId);
    await waitForImagesAndFonts(cdp, sessionId);
    const mobSzRes = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify({ w: document.documentElement.scrollWidth, h: Math.ceil(document.body.getBoundingClientRect().height) })", returnByValue: true },
      sessionId
    );
    const mobSz = JSON.parse(mobSzRes.result.value);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 868, height: mobSz.h, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    const mobShot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
    fs.writeFileSync(path.join(outDir, "09_mobile_350px_pills_check.png"), Buffer.from(mobShot.data, "base64"));

    // Clean temporary context stills
    for (const f of ["_pillc_context_still_dark.png", "_pillc_context_still_light.png"]) {
      const p = path.join(outDir, f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }

    // =========================================================================
    // STAGE 5: Standalone Interactive Comparison Gallery HTML
    // =========================================================================
    const fileStats = {
      pillBDarkKB: Math.round(fs.statSync(path.join(outDir, "03_pillB_prompt_dark.gif")).size / 1024),
      pillBLightKB: Math.round(fs.statSync(path.join(outDir, "04_pillB_prompt_light.gif")).size / 1024),
      pillCDarkKB: Math.round(fs.statSync(path.join(outDir, "05_pillC_animated_dark.gif")).size / 1024),
      pillCLightKB: Math.round(fs.statSync(path.join(outDir, "06_pillC_animated_light.gif")).size / 1024),
    };
    fs.writeFileSync(path.join(outDir, "00_pills_comparison_gallery.html"), buildInteractivePillsGalleryHtml(fileStats));

    // Verify interactive gallery loads cleanly in Chrome (Dark + Light)
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/out/00_pills_comparison_gallery.html` }, sessionId);
    await waitForImagesAndFonts(cdp, sessionId);
    const galDarkRes = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify({ total: document.images.length, ok: Array.from(document.images).filter(i => i.complete && i.naturalWidth > 0).length })", returnByValue: true },
      sessionId
    );
    await cdp.send("Runtime.evaluate", { expression: 'document.querySelector("[data-set-theme=light]").click()' }, sessionId);
    await waitForImagesAndFonts(cdp, sessionId);
    const galLightRes = await cdp.send(
      "Runtime.evaluate",
      { expression: "JSON.stringify({ total: document.images.length, ok: Array.from(document.images).filter(i => i.complete && i.naturalWidth > 0).length })", returnByValue: true },
      sessionId
    );

    const expectedFiles = [
      "00_pills_comparison_gallery.html",
      "01_pillA_inverted_dark.png",
      "02_pillA_inverted_light.png",
      "03_pillB_prompt_dark.gif",
      "04_pillB_prompt_light.gif",
      "03_pillB_prompt_dark.png",
      "04_pillB_prompt_light.png",
      "05_pillC_animated_dark.gif",
      "06_pillC_animated_light.gif",
      "audit_pillC_keyframes_dark.png",
      "audit_pillC_keyframes_light.png",
      "07_github_dark_pills_context.png",
      "08_github_light_pills_context.png",
      "09_mobile_350px_pills_check.png",
    ];
    const filesSummary = {};
    for (const fname of expectedFiles) {
      const abs = path.join(outDir, fname);
      if (!fs.existsSync(abs)) throw new Error(`Missing deliverable: ${abs}`);
      const st = fs.statSync(abs);
      if (st.size === 0) throw new Error(`Zero-byte deliverable: ${abs}`);
      if (fname.endsWith(".png")) filesSummary[fname] = getPngDimensions(abs);
      else if (fname.endsWith(".gif")) filesSummary[fname] = getGifInfo(abs);
      else filesSummary[fname] = { bytes: st.size };
    }

    const summary = {
      outDir,
      errors: { consoleErrors, pageExceptions, failedRequests, httpErrors },
      fonts: abReport.fonts,
      proseCanvasCalls: cReport.proseCanvasCalls,
      pillsAB: abReport.pills,
      pillC: cReport.themes,
      galleryCheck: {
        dark: JSON.parse(galDarkRes.result.value),
        light: JSON.parse(galLightRes.result.value),
      },
      files: filesSummary,
    };
    console.log(JSON.stringify(summary, null, 2));

    const loadedFonts = Object.values(abReport.fonts).filter((f) => f.loaded).length;
    if (loadedFonts !== 4) throw new Error(`Expected 4/4 Web Fonts loaded, got ${loadedFonts}/4`);
    if (consoleErrors.length || pageExceptions.length || failedRequests.length || httpErrors.length) {
      throw new Error(`Runtime/network errors detected: ${JSON.stringify(summary.errors)}`);
    }
    if (cReport.proseCanvasCalls !== 0) {
      throw new Error(`Expected 0 prose canvas calls, got ${cReport.proseCanvasCalls}`);
    }
  } finally {
    cdp.close();
    cleanup();
    fs.rmSync(tmpFramesRoot, { recursive: true, force: true });
    await new Promise((r) => server.close(r));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
