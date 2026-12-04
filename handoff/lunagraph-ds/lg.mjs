#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MCP_URL = "http://127.0.0.1:21210/mcp";
const SESSION_FILE = fileURLToPath(new globalThis.URL("./lg_staging_session.txt", import.meta.url));

function parseSseOrJson(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const events = trimmed.split(/\r?\n\r?\n/);
  let last = null;
  for (const ev of events) {
    const dataLines = ev
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    if (dataLines.length) {
      try {
        last = JSON.parse(dataLines.join("\n"));
      } catch {}
    }
  }
  return last;
}

async function ensureSession(forceNew = false) {
  if (!forceNew && fs.existsSync(SESSION_FILE)) {
    const sid = fs.readFileSync(SESSION_FILE, "utf8").trim();
    if (sid) return sid;
  }
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "antigravity-lg", version: "1.0.0" },
      },
    }),
  });
  const sid = res.headers.get("mcp-session-id") || "";
  await res.text();
  if (sid) fs.writeFileSync(SESSION_FILE, sid, "utf8");
  await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(sid ? { "mcp-session-id": sid } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });
  return sid;
}

export async function callTool(name, args = {}, retry = true) {
  const sid = await ensureSession(false);
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(sid ? { "mcp-session-id": sid } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Math.floor(Math.random() * 1e6),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  if ((res.status === 400 || res.status === 404) && retry) {
    await ensureSession(true);
    return callTool(name, args, false);
  }
  const text = await res.text();
  const parsed = parseSseOrJson(text);
  if (!parsed) throw new Error(`Empty response (${res.status}): ${text}`);
  if (parsed.error) throw new Error(`RPC Error: ${JSON.stringify(parsed.error)}`);
  return parsed.result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tool = process.argv[2];
  const argsJson = process.argv[3] || "{}";
  const savePng = process.argv[4] || "";
  const result = await callTool(tool, JSON.parse(argsJson));
  if (result?.content) {
    for (const item of result.content) {
      if (item.type === "text") {
        console.log(item.text);
      } else if (item.type === "image" && item.data) {
        const out = savePng || path.join(path.dirname(SESSION_FILE), `${tool}_${Date.now()}.png`);
        fs.writeFileSync(out, Buffer.from(item.data, "base64"));
        console.log(`SAVED_IMAGE: ${out}`);
      } else {
        console.log(JSON.stringify(item));
      }
    }
  } else {
    console.log(JSON.stringify(result, null, 2));
  }
}
