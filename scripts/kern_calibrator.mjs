#!/usr/bin/env node
/**
 * kern_calibrator.mjs — Zero-Dependency Illustrator/Ae-Style Interactive Kerning Calibration Server
 *
 * Serves the Kerning Calibration Studio on 127.0.0.1 along with live `/web/*` and `/assets/*`
 * modules from this repository, and persists TOMO's ground-truth kerning JSON atomically to `--out`.
 *
 * Usage:
 *   node scripts/kern_calibrator.mjs [--port <n>] [--out <jsonPath>]
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const STUDIO_DIR = path.join(__dirname, "kern-calibrator");
const WEB_DIR = path.join(REPO_ROOT, "web");
const ASSETS_DIR = path.join(REPO_ROOT, "assets");

const DEFAULT_OUT = path.resolve(process.cwd(), ".kern-calibrator-truth.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function parseArgs(argv) {
  const opts = { port: 0, out: DEFAULT_OUT };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port" && argv[i + 1] !== undefined) {
      const p = Number(argv[++i]);
      if (!Number.isInteger(p) || p < 0 || p > 65535) {
        throw new Error(`Invalid --port value: ${argv[i]}`);
      }
      opts.port = p;
    } else if (a.startsWith("--port=")) {
      const p = Number(a.slice("--port=".length));
      if (!Number.isInteger(p) || p < 0 || p > 65535) {
        throw new Error(`Invalid --port value: ${a}`);
      }
      opts.port = p;
    } else if (a === "--out" && argv[i + 1] !== undefined) {
      opts.out = path.resolve(argv[++i]);
    } else if (a.startsWith("--out=")) {
      opts.out = path.resolve(a.slice("--out=".length));
    } else if (a === "-h" || a === "--help") {
      console.log(
        `Usage: node scripts/kern_calibrator.mjs [--port <n>] [--out <jsonPath>]\n` +
          `  --port <n>       Localhost port on 127.0.0.1 (default: 0 = ephemeral)\n` +
          `  --out <jsonPath> Output JSON file path (default: ${DEFAULT_OUT})`
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function safeResolveUnder(baseDir, relPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(relPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const full = path.resolve(baseDir, "." + (decoded.startsWith("/") ? decoded : "/" + decoded));
  const rel = path.relative(baseDir, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return full;
}

function serveFile(res, filePath) {
  if (!filePath) return sendText(res, 403, "Forbidden");
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return sendText(res, 404, "Not Found");
  }
  if (!stat.isFile()) return sendText(res, 404, "Not Found");
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const content = fs.readFileSync(filePath);
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "Content-Length": content.length,
  });
  res.end(content);
}

function isLocalOrigin(origin) {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
  } catch {
    return false;
  }
}

function isLocalHost(hostHeader) {
  if (!hostHeader) return true;
  const host = String(hostHeader).split(":")[0].toLowerCase();
  return host === "127.0.0.1" || host === "localhost";
}

function readRequestBody(req, maxBytes = 16 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function atomicWriteJson(outPath, payloadObj) {
  const dir = path.dirname(outPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${outPath}.tmp.${process.pid}.${Date.now()}`;
  const serialized = JSON.stringify(payloadObj, null, 2) + "\n";
  fs.writeFileSync(tmpPath, serialized, "utf8");
  fs.renameSync(tmpPath, outPath);
}

function readSavedState(outPath) {
  try {
    if (!fs.existsSync(outPath)) return null;
    const raw = fs.readFileSync(outPath, "utf8");
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function validateSavePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return "Payload must be a JSON object";
  }
  if (!Array.isArray(payload.specimens)) {
    return "Payload must include a 'specimens' array";
  }
  for (const s of payload.specimens) {
    if (!s || typeof s !== "object") return "Invalid specimen entry";
    if (typeof s.id !== "string" || typeof s.text !== "string") return "Specimen missing id or text";
    if (s.typeface !== "mincho" && s.typeface !== "gothic") return "Specimen invalid typeface";
    if (s.status !== "edited" && s.status !== "approved") return "Specimen invalid status";
    if (!Array.isArray(s.pairs)) return "Specimen missing pairs array";
  }
  return null;
}

export function createCalibratorServer({ outPath }) {
  return http.createServer(async (req, res) => {
    try {
      if (!isLocalHost(req.headers.host)) {
        return sendText(res, 403, "Forbidden host");
      }
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = reqUrl.pathname;

      if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        return serveFile(res, path.join(STUDIO_DIR, "index.html"));
      }

      if (req.method === "GET" && pathname.startsWith("/studio/")) {
        const filePath = safeResolveUnder(STUDIO_DIR, pathname.slice("/studio".length));
        return serveFile(res, filePath);
      }

      if (req.method === "GET" && pathname.startsWith("/web/")) {
        const filePath = safeResolveUnder(WEB_DIR, pathname.slice("/web".length));
        return serveFile(res, filePath);
      }

      if (req.method === "GET" && pathname.startsWith("/assets/")) {
        const filePath = safeResolveUnder(ASSETS_DIR, pathname.slice("/assets".length));
        return serveFile(res, filePath);
      }

      if (req.method === "GET" && pathname === "/api/state") {
        const state = readSavedState(outPath);
        return sendJson(res, 200, { ok: true, path: outPath, state });
      }

      if (req.method === "POST" && pathname === "/api/save") {
        if (!isLocalOrigin(req.headers.origin)) {
          return sendJson(res, 403, { ok: false, error: "Cross-origin POST rejected" });
        }
        const raw = await readRequestBody(req);
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return sendJson(res, 400, { ok: false, error: "Invalid JSON body" });
        }
        const err = validateSavePayload(parsed);
        if (err) {
          return sendJson(res, 400, { ok: false, error: err });
        }
        const savedAt = new Date().toISOString();
        const toWrite = {
          schemaVersion: 1,
          savedAt,
          stepConfig: parsed.stepConfig || { fine: 10, coarse: 50 },
          customSpecimens: Array.isArray(parsed.customSpecimens) ? parsed.customSpecimens : [],
          specimens: parsed.specimens,
        };
        atomicWriteJson(outPath, toWrite);
        const savedPairs = toWrite.specimens.reduce((acc, s) => acc + (Array.isArray(s.pairs) ? s.pairs.length : 0), 0);
        const editedPairs = toWrite.specimens.reduce(
          (acc, s) => acc + (Array.isArray(s.pairs) ? s.pairs.filter((p) => p && p.edited).length : 0),
          0
        );
        return sendJson(res, 200, {
          ok: true,
          path: outPath,
          savedSpecimens: toWrite.specimens.length,
          savedPairs,
          editedPairs,
          savedAt,
        });
      }

      return sendText(res, 404, "Not Found");
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err?.message || "Internal server error" });
    }
  });
}

async function main() {
  const opts = parseArgs(process.argv);
  const server = createCalibratorServer({ outPath: opts.out });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, "127.0.0.1", resolve);
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : opts.port;
  console.log(`kern-calibrator: http://127.0.0.1:${actualPort}/  (out=${opts.out})`);

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
