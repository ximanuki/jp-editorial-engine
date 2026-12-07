/**
 * scripts/lib/cdp.mjs — Shared zero-dependency Chrome/Chromium launcher & minimal CDP client.
 * Uses Node's built-in global `WebSocket` (Node 22+) and avoids duplicate CDP boilerplate across CLIs.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

/**
 * Locate a Chrome / Chromium / Edge binary (`CHROME_BIN` wins when set).
 */
export function findChrome() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const cmds = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"];
  for (const cmd of cmds) {
    try {
      const out = execFileSync(process.platform === "win32" ? "where" : "which", [cmd], {
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim()
        .split(/\r?\n/)[0];
      if (out && fs.existsSync(out)) return out;
    } catch {
      // ignore missing executable
    }
  }
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome/Chromium binary not found. Set CHROME_BIN=/path/to/chrome.");
}

/**
 * Launch Headless Chrome with a temporary profile and return `{ call, onEvent, navigateAndWait, close }`.
 */
export async function launchChromeCdp({
  prefix = "jp-ed-cdp-",
  extraArgs = [],
  timeoutMs = 15000,
} = {}) {
  const chromeBin = findChrome();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--remote-debugging-port=0",
    `--user-data-dir=${tmpDir}`,
    ...extraArgs,
    "about:blank",
  ];
  if (typeof process.geteuid === "function" && process.geteuid() === 0) {
    args.unshift("--no-sandbox");
  }

  const proc = spawn(chromeBin, args, { stdio: ["ignore", "ignore", "pipe"] });
  let ws = null;

  const close = async () => {
    try {
      if (ws && ws.readyState <= 1) ws.close();
    } catch {}
    try {
      if (!proc.killed) proc.kill("SIGKILL");
    } catch {}
    await new Promise((resolve) => {
      if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
      proc.once("exit", resolve);
      setTimeout(resolve, 350);
    });
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 });
    } catch {}
  };

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error(`Chrome launch timeout after ${timeoutMs}ms`)), timeoutMs);
      proc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited prematurely (code ${code}): ${buf.slice(-400)}`));
      });
      proc.stderr.on("data", (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
    });

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", (ev) => reject(ev.error || new Error("CDP WebSocket error")), { once: true });
    });

    let seq = 0;
    const pending = new Map();
    const listeners = new Map();

    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
        return;
      }
      if (msg.method && listeners.has(msg.method)) {
        for (const fn of Array.from(listeners.get(msg.method))) {
          fn(msg.params, msg.sessionId);
        }
      }
    });

    const call = (method, params = {}, sessionId = undefined) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
      });

    const onEvent = (method, handler) => {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(handler);
      return () => listeners.get(method)?.delete(handler);
    };

    const waitForEvent = (method, sessionId, waitMs = 15000) =>
      new Promise((resolve, reject) => {
        const off = onEvent(method, (params, sid) => {
          if (sessionId && sid !== sessionId) return;
          clearTimeout(t);
          off();
          resolve(params);
        });
        const t = setTimeout(() => {
          off();
          reject(new Error(`Timed out waiting for ${method} (${waitMs}ms)`));
        }, waitMs);
      });

    const navigateAndWait = async (url, sessionId, waitMs = 15000) => {
      const loaded = waitForEvent("Page.loadEventFired", sessionId, waitMs);
      await call("Page.navigate", { url }, sessionId);
      await loaded;
      await call(
        "Runtime.evaluate",
        { expression: "document.fonts ? document.fonts.ready : Promise.resolve()", awaitPromise: true },
        sessionId
      );
    };

    return { call, onEvent, waitForEvent, navigateAndWait, close, tmpDir };
  } catch (err) {
    await close();
    throw err;
  }
}
