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

const SIGNAL_EXIT_CODES = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143,
};

function killProcessGroup(proc, signal) {
  if (process.platform !== "win32" && proc?.pid) {
    try {
      process.kill(-proc.pid, signal);
    } catch {
      // ignore ESRCH / EPERM; fallback below
    }
  }
  try {
    proc?.kill(signal);
  } catch {
    // ignore ESRCH / already exited
  }
}

function isProcessGroupAlive(proc) {
  if (!proc) return false;
  if (proc.exitCode === null && proc.signalCode === null) return true;
  if (process.platform !== "win32" && proc.pid) {
    try {
      process.kill(-proc.pid, 0);
      return true;
    } catch (err) {
      return err?.code === "EPERM";
    }
  }
  return false;
}

function waitForProcessGroupExit(proc, maxWaitMs) {
  if (!isProcessGroupAlive(proc)) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;
    let deadlineTimer = null;

    const finish = (exited) => {
      if (settled) return;
      settled = true;
      proc.off("exit", onExit);
      if (pollTimer) clearInterval(pollTimer);
      if (deadlineTimer) clearTimeout(deadlineTimer);
      resolve(exited);
    };

    const check = () => {
      if (!isProcessGroupAlive(proc)) finish(true);
    };

    const onExit = () => check();

    proc.on("exit", onExit);
    pollTimer = setInterval(check, 25);
    deadlineTimer = setTimeout(() => finish(!isProcessGroupAlive(proc)), maxWaitMs);
    check();
  });
}

function removeDirSync(dirPath) {
  if (!dirPath) return;
  try {
    fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch {
    // ignore
  }
}

/**
 * Launch Headless Chrome with a temporary profile in its own process group and return
 * `{ call, send, onEvent, on, waitForEvent, navigateAndWait, close, tmpDir, addTempDir, addCleanup }`.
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
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${tmpDir}`,
    ...extraArgs,
    "about:blank",
  ];
  if (typeof process.geteuid === "function" && process.geteuid() === 0) {
    args.unshift("--no-sandbox");
  }

  const detached = process.platform !== "win32";
  const proc = spawn(chromeBin, args, {
    stdio: ["ignore", "ignore", "pipe"],
    detached,
  });
  let ws = null;
  let launchTimer = null;
  let cleanupPromise = null;
  let cleanedUp = false;
  let signalExitInProgress = false;
  const pending = new Map();
  const listeners = new Map();
  const activeWaiters = new Set();
  const extraTempDirs = new Set();
  const extraCleanups = [];

  const createClosedError = () => {
    const err = new Error("CDP connection closed");
    if (signalExitInProgress) err.code = "ERR_CDP_SIGNAL_ABORT";
    return err;
  };

  const rejectPending = () => {
    const err = createClosedError();
    for (const [, { reject }] of pending) {
      reject(err);
    }
    pending.clear();
    for (const cancel of Array.from(activeWaiters)) {
      cancel(err);
    }
    activeWaiters.clear();
  };

  const detachProcessHandlers = () => {
    process.off("exit", onProcessExit);
    for (const [sig, handler] of signalHandlers) {
      process.off(sig, handler);
    }
  };

  const closeSync = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (launchTimer) {
      clearTimeout(launchTimer);
      launchTimer = null;
    }
    try {
      if (ws && ws.readyState <= 1) ws.close();
    } catch {}
    try {
      proc.stderr?.destroy();
    } catch {}
    killProcessGroup(proc, "SIGKILL");
    removeDirSync(tmpDir);
    for (const dir of extraTempDirs) removeDirSync(dir);
  };

  const close = () => {
    if (cleanupPromise) return cleanupPromise;
    cleanupPromise = (async () => {
      try {
        if (launchTimer) {
          clearTimeout(launchTimer);
          launchTimer = null;
        }
        rejectPending();
        try {
          if (ws && ws.readyState <= 1) ws.close();
        } catch {}
        try {
          proc.stderr?.destroy();
        } catch {}

        if (isProcessGroupAlive(proc)) {
          killProcessGroup(proc, "SIGTERM");
          const exitedGracefully = await waitForProcessGroupExit(proc, 500);
          if (!exitedGracefully) {
            killProcessGroup(proc, "SIGKILL");
            await waitForProcessGroupExit(proc, 1500);
          }
        }

        removeDirSync(tmpDir);
        for (const dir of extraTempDirs) removeDirSync(dir);
        for (const fn of extraCleanups) {
          try {
            await fn();
          } catch {}
        }
        cleanedUp = true;
      } finally {
        detachProcessHandlers();
      }
    })();
    return cleanupPromise;
  };

  const onProcessExit = () => {
    closeSync();
  };

  const signalHandlers = new Map();
  for (const [sig, exitCode] of Object.entries(SIGNAL_EXIT_CODES)) {
    const handler = () => {
      if (signalExitInProgress) {
        detachProcessHandlers();
        closeSync();
        process.exit(exitCode);
      }
      signalExitInProgress = true;
      process.exitCode = exitCode;
      close().finally(() => {
        process.exit(exitCode);
      });
    };
    signalHandlers.set(sig, handler);
    process.on(sig, handler);
  }
  process.on("exit", onProcessExit);

  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = "";
      let done = false;

      const finish = (fn, val) => {
        if (done) return;
        done = true;
        if (launchTimer) {
          clearTimeout(launchTimer);
          launchTimer = null;
        }
        proc.off("exit", onExit);
        proc.off("error", onError);
        proc.stderr?.off("data", onData);
        fn(val);
      };

      const onExit = (code, signal) => {
        const reason = signal ? `signal ${signal}` : `code ${code}`;
        const err = new Error(`Chrome exited prematurely (${reason}): ${buf.slice(-400)}`);
        if (signalExitInProgress) err.code = "ERR_CDP_SIGNAL_ABORT";
        finish(reject, err);
      };

      const onError = (err) => {
        finish(reject, err);
      };

      const onData = (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) finish(resolve, m[1]);
      };

      launchTimer = setTimeout(
        () => finish(reject, new Error(`Chrome launch timeout after ${timeoutMs}ms`)),
        timeoutMs
      );
      proc.once("exit", onExit);
      proc.once("error", onError);
      proc.stderr.on("data", onData);
    });

    // Prevent unhandled 'error' events after startup
    proc.on("error", () => {});

    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        ws.removeEventListener("error", onError);
        ws.removeEventListener("close", onClose);
        resolve();
      };
      const onError = (ev) => {
        ws.removeEventListener("open", onOpen);
        ws.removeEventListener("close", onClose);
        reject(signalExitInProgress ? createClosedError() : ev.error || new Error("CDP WebSocket error"));
      };
      const onClose = () => {
        ws.removeEventListener("open", onOpen);
        ws.removeEventListener("error", onError);
        reject(createClosedError());
      };
      ws.addEventListener("open", onOpen, { once: true });
      ws.addEventListener("error", onError, { once: true });
      ws.addEventListener("close", onClose, { once: true });
    });

    let seq = 0;

    ws.addEventListener("close", () => rejectPending());
    ws.addEventListener("error", () => rejectPending());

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
        if (!ws || ws.readyState !== 1) {
          reject(createClosedError());
          return;
        }
        const id = ++seq;
        pending.set(id, { resolve, reject });
        try {
          ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
        } catch (err) {
          pending.delete(id);
          reject(err);
        }
      });

    const onEvent = (method, handler) => {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(handler);
      return () => listeners.get(method)?.delete(handler);
    };

    const waitForEvent = (method, sessionId, waitMs = 15000) =>
      new Promise((resolve, reject) => {
        const cancel = (err) => {
          clearTimeout(t);
          off();
          activeWaiters.delete(cancel);
          reject(err);
        };
        const off = onEvent(method, (params, sid) => {
          if (sessionId && sid !== sessionId) return;
          clearTimeout(t);
          off();
          activeWaiters.delete(cancel);
          resolve(params);
        });
        const t = setTimeout(() => {
          off();
          activeWaiters.delete(cancel);
          reject(new Error(`Timed out waiting for ${method} (${waitMs}ms)`));
        }, waitMs);
        activeWaiters.add(cancel);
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

    const addTempDir = (dirPath) => {
      if (dirPath) extraTempDirs.add(dirPath);
    };

    const addCleanup = (fn) => {
      if (typeof fn === "function") extraCleanups.push(fn);
    };

    return {
      call,
      send: call,
      onEvent,
      on: onEvent,
      waitForEvent,
      navigateAndWait,
      close,
      tmpDir,
      addTempDir,
      addCleanup,
    };
  } catch (err) {
    await close();
    throw err;
  }
}
