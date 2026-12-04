#!/usr/bin/env node
/**
 * audit_web.mjs — Zero-Dependency Multi-Viewport Web Japanese Typesetting Auditor
 *
 * Launches local Headless Chrome/Chromium via DevTools Protocol (CDP — 0 npm packages required)
 * across mobile (`375px`), tablet (`768px`), and desktop (`1280px`) viewports on any live URL
 * (`http://localhost:3000`, `http://localhost:4321`) or local `.html` file, measuring exact
 * rendered line breaks via DOM `Range.getClientRects()` to detect:
 *   - MID_WORD (語中分割: line wrap inside an atomic Japanese word)
 *   - WIDOW    (短行落ち: final line <= N non-punctuation characters, default 3 on responsive Web)
 *   - STRETCH  (字間爆発: justified line stretched > +0.18em/char, e.g. accidental mobile justify)
 *   - RAG      (行末欠け: non-final line in a justified desktop block stopping short of right edge)
 *
 * Usage:
 *   node scripts/audit_web.mjs http://localhost:3000
 *   node scripts/audit_web.mjs dist/index.html --viewports 375,768,1280 --min-last 3
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { segmentJapaneseWords } from "../web/editorial.mjs";

function findChromeBinary() {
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
      // ignore
    }
  }
  const paths = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of paths) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome/Chromium binary not found. Set CHROME_BIN=/path/to/chrome.");
}

function cleanVisible(s) {
  return s.replace(/[\s\u200b\u2060]+/g, "");
}

function stripPunct(s) {
  return s.replace(
    /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g,
    ""
  );
}

function estimateNaturalEm(visStr, isVertical = false) {
  const s = isVertical
    ? visStr.replace(/(?<![0-9.])[0-9]{1,2}(?![0-9.])|(?<![A-Za-z])[A-Z]{2}(?![A-Za-z])|[!?！？]{2}|[%％]/g, "漢")
    : visStr;
  let em = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) || 0;
    if (cp < 128) em += 0.52;
    else if (!isVertical && "「」（）【】『』〔〕〈〉《》・：；".includes(ch)) em += 0.68;
    else if (!isVertical && "、。．，".includes(ch)) em += 0.92;
    else em += 1.0;
  }
  return em;
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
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
      }
    });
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-cdp-"));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--allow-file-access-from-files",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ];
  if (typeof process.geteuid === "function" && process.geteuid() === 0) {
    args.unshift("--no-sandbox");
  }

  const proc = spawn(chromeBin, args, { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => reject(new Error(`Timed out launching Chrome: ${stderrBuf}`)), 10000);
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

// Executed inside the browser page at each viewport width
const DOM_EXTRACT_SCRIPT = `
(async () => {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  if (document.querySelector("script[type='module']")) {
    await new Promise((r) => setTimeout(r, 80));
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const selectors = "p, li, td, blockquote, dd, figcaption, h1, h2, h3, h4";
  const elems = Array.from(document.querySelectorAll(selectors));
  const results = [];

  for (const el of elems) {
    if (el.closest("pre, code, svg, script, style, .not-prose")) continue;
    // Skip outer <li> if it contains nested block <p> or <ul> so we don't double-count
    if (el.tagName === "LI" && el.querySelector("p")) continue;

    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) continue;
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const box = el.getBoundingClientRect();
    if (isVertical ? (box.height < 100 || box.width < 8) : (box.width < 100 || box.height < 8)) continue;

    // Collect text nodes excluding .ed-sr-only / .sr-only, nested <pre>/<svg>/<ul>/<ol>
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (p) {
          if (p.closest("pre, svg, .ed-sr-only, .sr-only")) return NodeFilter.FILTER_REJECT;
          if (p.closest("ul, ol") && p.closest("ul, ol") !== el.closest("ul, ol")) {
            return NodeFilter.FILTER_REJECT;
          }
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const gSeg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;
    const charRects = [];
    const missingTcy = [];
    const range = document.createRange();
    let tNode;
    while ((tNode = walker.nextNode())) {
      const pEl = tNode.parentElement;
      const inCode = Boolean(pEl && pEl.closest("code"));
      const inTcy = Boolean(pEl && (pEl.closest(".ed-tcy") || getComputedStyle(pEl).textCombineUpright === "all"));
      const str = tNode.nodeValue || "";
      if (isVertical && !inCode && !inTcy) {
        const m = str.match(/(?:^|[^A-Za-z0-9.])([0-9]{1,2}|[A-Z]{2})(?![A-Za-z0-9.])/);
        if (m) missingTcy.push(m[1]);
      }
      const graphemes = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
      let u16 = 0;
      for (const ch of graphemes) {
        const len16 = ch.length;
        if (ch !== "\\u2060" && ch !== "\\u200b" && ch !== "\\r" && ch !== "\\n") {
          range.setStart(tNode, u16);
          range.setEnd(tNode, u16 + len16);
          const rects = range.getClientRects();
          if (rects.length) {
            const r = rects[rects.length - 1];
            if (!((isVertical ? r.height : r.width) === 0 && /\\s/.test(ch))) {
              charRects.push({ ch, inCode, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height });
            }
          }
        }
        u16 += len16;
      }
    }

    if (!charRects.length) continue;
    const fullText = charRects.map((c) => c.ch).join("");
    if (!/[\\u3040-\\u30ff\\u4e00-\\u9fff]/.test(fullText)) continue;

    const fsEst = parseFloat(cs.fontSize) || 16;
    const lines = [];
    for (const c of charRects) {
      const prev = lines[lines.length - 1];
      if (isVertical) {
        const cx = (c.left + c.right) * 0.5;
        if (!prev || Math.abs(cx - prev.cx) > fsEst * 0.85) {
          lines.push({ text: c.ch, hasCode: c.inCode, left: c.top, right: c.bottom, top: cx, cx });
        } else {
          prev.text += c.ch;
          prev.hasCode = prev.hasCode || c.inCode;
          prev.left = Math.min(prev.left, c.top);
          prev.right = Math.max(prev.right, c.bottom);
        }
      } else if (!prev || Math.abs(c.top - prev.top) > Math.max(4, prev.height * 0.45)) {
        lines.push({ text: c.ch, hasCode: c.inCode, left: c.left, right: c.right, top: c.top, height: c.height });
      } else {
        prev.text += c.ch;
        prev.hasCode = prev.hasCode || c.inCode;
        prev.left = Math.min(prev.left, c.left);
        prev.right = Math.max(prev.right, c.right);
      }
    }

    if (lines.length >= 2 || (isVertical && missingTcy.length > 0)) {
      const padStart = parseFloat(isVertical ? cs.paddingTop : cs.paddingLeft) || 0;
      const padEnd = parseFloat(isVertical ? cs.paddingBottom : cs.paddingRight) || 0;
      const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
      results.push({
        tag: el.tagName.toLowerCase(),
        isVertical,
        missingTcy,
        textAlign: cs.textAlign,
        fontSize: parseFloat(cs.fontSize) || 16,
        letterSpacingPx: lsPx,
        contentWidth: (isVertical ? box.height : box.width) - padStart - padEnd,
        lines: lines.map((l) => ({
          text: l.text.trim(),
          hasCode: l.hasCode,
          width: l.right - l.left,
          left: l.left,
          right: l.right,
          top: Math.round(l.top),
        })).filter((l) => l.text.length > 0),
      });
    }
  }
  return results;
})()
`;

function parseArgs(argv) {
  const opts = {
    target: "",
    viewports: [375, 768, 1280],
    minLast: 3,
    protect: [],
    json: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--viewports" && argv[i + 1]) {
      opts.viewports = argv[++i]
        .split(",")
        .map((x) => parseInt(x.trim(), 10))
        .filter((n) => n > 0);
    } else if (a === "--min-last" && argv[i + 1]) {
      opts.minLast = parseInt(argv[++i], 10);
    } else if (a === "--protect") {
      while (argv[i + 1] && !argv[i + 1].startsWith("-")) {
        opts.protect.push(argv[++i]);
      }
    } else if (a === "--json") {
      opts.json = true;
    } else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: node scripts/audit_web.mjs <url-or-html-path> [--viewports 375,768,1280] [--min-last 3] [--protect WORD ...] [--json]"
      );
      process.exit(0);
    } else if (!opts.target) {
      opts.target = a;
    }
  }
  if (!opts.target) {
    console.error("Error: Missing <url-or-html-path>.");
    process.exit(2);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv);
  const url = /^https?:\/\/|^file:\/\//i.test(opts.target)
    ? opts.target
    : pathToFileURL(path.resolve(opts.target)).href;

  const chromeBin = findChromeBinary();
  const { wsUrl, cleanup } = await launchHeadlessCDP(chromeBin);
  const cdp = new CDPClient(wsUrl);

  const report = {
    target: opts.target,
    viewports: {},
    total_issues: 0,
  };

  try {
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);

    await cdp.send("Page.navigate", { url }, sessionId);
    // Wait until document readyState === "complete"
    for (let retry = 0; retry < 50; retry++) {
      const r = await cdp.send(
        "Runtime.evaluate",
        { expression: "document.readyState", returnByValue: true },
        sessionId
      );
      if (r?.result?.value === "complete") break;
      await new Promise((res) => setTimeout(res, 100));
    }

    if (!opts.json) {
      console.log(`=== Web Editorial Typesetting Audit: ${opts.target} ===`);
    }

    for (const width of opts.viewports) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        {
          width,
          height: 900,
          deviceScaleFactor: 2,
          mobile: false,
        },
        sessionId
      );

      const evalRes = await cdp.send(
        "Runtime.evaluate",
        {
          expression: DOM_EXTRACT_SCRIPT,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );

      const blocks = evalRes?.result?.value || [];
      const vpIssues = [];

      for (const blk of blocks) {
        const isHeading = /^h[1-6]$/.test(blk.tag);
        if (blk.isVertical && blk.missingTcy && blk.missingTcy.length > 0) {
          vpIssues.push({
            type: "MISSING_TCY",
            tag: blk.tag,
            y: blk.lines[0] ? blk.lines[0].top : 0,
            context: `縦組みで 1〜2桁数字/2文字略語が横倒し: ${Array.from(new Set(blk.missingTcy)).join(", ")}`,
          });
        }
        const lines = blk.lines.map((l) => ({ ...l, vis: cleanVisible(l.text) })).filter((l) => l.vis.length > 0);
        if (lines.length < 2) continue;

        // 1. Widow check on final line
        const last = lines[lines.length - 1];
        const lastCore = stripPunct(last.vis);
        if (lastCore.length > 0 && lastCore.length <= opts.minLast) {
          vpIssues.push({
            type: "WIDOW",
            tag: blk.tag,
            chars: lastCore.length,
            y: last.top,
            context: `...${lines[lines.length - 2].vis.slice(-12)} / '${last.vis}'`,
          });
        }

        // 2. Mid-word split check (for body prose blocks)
        if (!isHeading) {
          const fullVis = lines.map((l) => l.vis).join("");
          const validTokens = segmentJapaneseWords(fullVis, {
            protect: opts.protect,
            minTailChars: 0,
          })
            .map((t) => cleanVisible(t))
            .filter(Boolean);

          const validBreaks = new Set();
          let acc = 0;
          for (const vt of validTokens) {
            acc += vt.length;
            validBreaks.add(acc);
          }

          let curPos = 0;
          for (let i = 0; i < lines.length - 1; i++) {
            curPos += lines[i].vis.length;
            if (!validBreaks.has(curPos) && !lines[i].hasCode && !lines[i + 1].hasCode) {
              let tAcc = 0;
              let broken = "";
              for (const vt of validTokens) {
                if (tAcc < curPos && curPos < tAcc + vt.length) {
                  broken = `${vt.slice(0, curPos - tAcc)} / ${vt.slice(curPos - tAcc)} (in '${vt}')`;
                  break;
                }
                tAcc += vt.length;
              }
              vpIssues.push({
                type: "MID_WORD",
                tag: blk.tag,
                y: lines[i].top,
                context: `'${lines[i].vis.slice(-8)}' / '${lines[i + 1].vis.slice(0, 8)}' -> 語中分割: ${broken}`,
              });
            }
          }
        }

        // 3. Stretch & Rag checks on justified prose blocks
        const isJustified = blk.textAlign === "justify";
        if (isJustified && !isHeading) {
          const colRight = Math.max(...lines.map((l) => l.right));
          const capEm = Math.max(12, blk.contentWidth / blk.fontSize);
          const stretchLimit = Math.max(0.19, 5.2 / capEm);
          for (let i = 0; i < lines.length - 1; i++) {
            const ln = lines[i];
            if (ln.vis.length >= 10) {
              const natPx = estimateNaturalEm(ln.vis, Boolean(blk.isVertical)) * blk.fontSize + ln.vis.length * (blk.letterSpacingPx || 0);
              const extraPerCharEm = (ln.width - natPx) / Math.max(1, ln.vis.length - 1) / blk.fontSize;
              if (extraPerCharEm > stretchLimit) {
                vpIssues.push({
                  type: "STRETCH",
                  tag: blk.tag,
                  extra_em: Number(extraPerCharEm.toFixed(2)),
                  y: ln.top,
                  context: `${ln.vis.slice(0, 20)}...`,
                });
              }
            }
            if (blk.contentWidth >= 260) {
              const gapEm = (colRight - ln.right) / blk.fontSize;
              if (gapEm > 0.85) {
                vpIssues.push({
                  type: "RAG",
                  tag: blk.tag,
                  gap_em: Number(gapEm.toFixed(2)),
                  y: ln.top,
                  context: `...${ln.vis.slice(-16)}`,
                });
              }
            }
          }
        }
      }

      report.viewports[String(width)] = {
        audited_blocks: blocks.length,
        issues: vpIssues,
      };
      report.total_issues += vpIssues.length;

      if (!opts.json) {
        if (vpIssues.length === 0) {
          console.log(`\nViewport ${width}px: CLEAN (0 issues across ${blocks.length} blocks)`);
        } else {
          console.log(`\nViewport ${width}px (${vpIssues.length} items across ${blocks.length} blocks):`);
          for (const iss of vpIssues) {
            if (iss.type === "WIDOW") {
              console.log(`  [WIDOW/${iss.chars}文字落ち] <${iss.tag}> y=${iss.y}: ${iss.context}`);
            } else if (iss.type === "STRETCH") {
              console.log(`  [STRETCH/字間開き +${iss.extra_em}em/字] <${iss.tag}> y=${iss.y}: ${iss.context}`);
            } else if (iss.type === "RAG") {
              console.log(`  [RAG/行末欠け ${iss.gap_em}em] <${iss.tag}> y=${iss.y}: ${iss.context}`);
            } else {
              console.log(`  [${iss.type}] <${iss.tag}> y=${iss.y}: ${iss.context}`);
            }
          }
        }
      }
    }

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n=== Total detected Web typesetting issues: ${report.total_issues} ===`);
    }
  } finally {
    cdp.close();
    cleanup();
  }

  process.exit(report.total_issues > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
