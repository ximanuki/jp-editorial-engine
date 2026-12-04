#!/usr/bin/env node
/**
 * prekern_html.mjs — Build-Time & PDF Pipeline HT Letterspacer Optical Pre-Kerner CLI
 *
 * Opens an HTML file in Headless Chrome, waits for `document.fonts.ready`, runs universal Wao-konshoku
 * auto-calibration + DOM-attached `<canvas>` HT Letterspacer optical kerning (`hydrateOpticalElements`),
 * removing the temporary probe `<canvas>` before writing back clean static HTML.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(__dirname);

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

async function main() {
  let inPath = "";
  let outPath = "";
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if ((a === "-o" || a === "--output") && process.argv[i + 1]) outPath = process.argv[++i];
    else if (!a.startsWith("-") && !inPath) inPath = a;
    else if (!a.startsWith("-") && !outPath) outPath = a;
  }
  if (!inPath) {
    console.error("Usage: node scripts/prekern_html.mjs <input.html> [-o output.html]");
    process.exit(1);
  }
  const absIn = path.resolve(inPath);
  const absOut = outPath ? path.resolve(outPath) : absIn;
  const modUrl = pathToFileURL(path.join(REPO_ROOT, "web", "optical-kerning.mjs")).href;
  const waoUrl = pathToFileURL(path.join(REPO_ROOT, "web", "wao-calibrate.mjs")).href;

  const chromeBin = findChrome();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-prekern-"));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--allow-file-access-from-files",
    "--remote-debugging-port=0",
    `--user-data-dir=${tmpDir}`,
    "about:blank",
  ];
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

    const { targetInfos } = await call("Target.getTargets");
    const { sessionId } = await call("Target.attachToTarget", {
      targetId: targetInfos.find((t) => t.type === "page").targetId,
      flatten: true,
    });
    await call("Page.enable", {}, sessionId);
    await call("Page.navigate", { url: pathToFileURL(absIn).href }, sessionId);
    await new Promise((r) => setTimeout(r, 300));

    const evalRes = await call(
      "Runtime.evaluate",
      {
        expression: `(async () => {
          const optMod = await import(${JSON.stringify(modUrl)});
          const waoMod = await import(${JSON.stringify(waoUrl)});
          await waoMod.autoCalibrateWao();
          await optMod.hydrateOpticalElements(document);
          document.querySelectorAll("canvas[aria-hidden='true']").forEach((c) => c.remove());
          return "<!DOCTYPE html>\\n" + document.documentElement.outerHTML;
        })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId
    );
    ws.close();

    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text);
    }
    fs.writeFileSync(absOut, evalRes.result.value, "utf8");
  } finally {
    proc.kill("SIGKILL");
    await new Promise((r) => {
      proc.once("exit", r);
      setTimeout(r, 250);
    });
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch {}
  }
}

main().catch((err) => {
  console.error("prekern_html error:", err.message || err);
  process.exit(1);
});
