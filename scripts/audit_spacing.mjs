#!/usr/bin/env node
/**
 * audit_spacing.mjs — HT Letterspacer 2D Polygon & Native Latin Metrics Spacing Auditor + 4-Stage Proof CLI (v3.0)
 *
 * Enforces research-backed physical & typographic invariants across Japanese, Latin, and Wao-Konshoku:
 *   1. `COUNTER_FUSION`:          CJK stroke collision (`minCl < 0.05em`), Gestalt internal-counter inversion,
 *                                 or narrow-kana-to-wide-kanji wall crush (`しい`, `とひ`, `と和` under raw/over-tight `palt`)
 *   2. `TRIAD_ASYMMETRY`:         3-character CJK middle glyph off-center (`ratio > 1.78` in HTLS normalized channel)
 *   3. `GAP_HOLE`:                Excessive CJK white void (`ちょ`, `ょっ`, `って`, `ー`, or unkerned `palt=0` kana)
 *   4. `WAO_MISMATCH`:            Rendered Latin optical height (`0.45*Cap + 0.55*x`) / CJK face height outside `[0.605, 0.718]`
 *   5. `LOWERCASE_TRACKING_LEAK`: Non-zero tracking (`|ls| > 0.008em`) leaked onto lowercase English prose/words
 *   6. `LATIN_METRICS_CORRUPTION`: Contiguous mixed/lowercase English word (`Official`, `Typography`) split into
 *                                  per-char spans with mutated `letter-spacing` (severing HarfBuzz GPOS `kern`)
 *   7. `LATIN_OVERHANG_HOLE`:     Latin overhang pair (`VA`, `WA`, `AV`, `LT`, `Ty`, `To`) rendered without GPOS `kern`
 *   8. `CAPS_STEM_CLAMP`:         Straight-stemmed ALL CAPS (`HI`, `IG`, `GH`, `ME`, `UI`) lacking 5-12% tracking (`< 0.025em`)
 *
 * Usage:
 *   node scripts/audit_spacing.mjs page.html [--proof out.png] [--json]
 *   node scripts/audit_spacing.mjs --text "思考を止めない、新しいワークスペース。" --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro" --proof proof.png
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { formatOpticalHeadingHtml } from "../web/editorial.mjs";
import { findChrome } from "./lib/cdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.dirname(__dirname);

function parseArgs(argv) {
  const opts = {
    target: "",
    text: "",
    jp: "A P-OTF A1 Mincho StdN",
    en: "Adobe Garamond Pro",
    size: 38,
    weight: 600,
    tone: "neutral",
    dark: false,
    selector: "h1, h2, h3, .ed-heading, .ed-lead",
    proof: "",
    auditRaw: false,
    json: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--text" && argv[i + 1]) opts.text = argv[++i];
    else if (a === "--jp" && argv[i + 1]) opts.jp = argv[++i];
    else if (a === "--en" && argv[i + 1]) opts.en = argv[++i];
    else if (a === "--size" && argv[i + 1]) opts.size = parseFloat(argv[++i]) || 38;
    else if (a === "--weight" && argv[i + 1]) opts.weight = parseInt(argv[++i], 10) || 600;
    else if (a === "--tone" && argv[i + 1]) opts.tone = argv[++i];
    else if (a === "--dark") opts.dark = true;
    else if (a === "--selector" && argv[i + 1]) opts.selector = argv[++i];
    else if (a === "--proof" && argv[i + 1]) opts.proof = argv[++i];
    else if (a === "--audit-raw") opts.auditRaw = true;
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") {
      console.log(
        [
          "Usage:",
          "  node scripts/audit_spacing.mjs <url-or-html> [--selector 'h1,h2,.ed-lead'] [--proof out.png] [--json]",
          "  node scripts/audit_spacing.mjs --text '見出し文字列' [--jp 'Font'] [--en 'Font'] [--proof out.png] [--audit-raw] [--json]",
        ].join("\n")
      );
      process.exit(0);
    } else if (!a.startsWith("-") && !opts.target) {
      opts.target = a;
    }
  }
  return opts;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildSpecimenHtml(opts, webCss, optModUrl, waoModUrl) {
  const sampleText = opts.text || "思考を止めない、新しいワークスペース。";
  const hasCjk = /[\u3040-\u30ff\u4e00-\u9fff]/.test(sampleText);
  const afterInner = formatOpticalHeadingHtml(sampleText, {
    fontSizePx: opts.size,
    fontWeight: opts.weight,
    darkMode: opts.dark,
    tone: opts.tone,
    fontFamily: `${opts.en}, ${opts.jp}`,
  });

  const bg = opts.dark ? "#111318" : "#FFFFFF";
  const fg = opts.dark ? "#F4F4F5" : "#18181B";
  // Pure English unadjusted baseline: no GPOS kerning (`font-kerning: none`) and zero ALL CAPS tracking.
  // Mixed/Japanese unadjusted baseline: typical naive uniform tracking (`0.04em`) leaking onto Latin + no GPOS/palt.
  const rawLs = hasCjk ? "0.04em" : "0em";

  return `<!doctype html>
<html lang="ja" class="${opts.dark ? "dark" : "light"}">
<head>
<meta charset="utf-8">
<style>
${webCss}
body {
  margin: 0;
  padding: 40px;
  background: ${bg};
  color: ${fg};
  font-family: "${opts.jp}", "Hiragino Mincho ProN", "Hiragino Sans", sans-serif;
}
.specimen-raw {
  font-family: "${opts.en}", "${opts.jp}", serif;
  font-size: ${opts.size}px;
  font-weight: ${opts.weight};
  line-height: 1.4;
  letter-spacing: ${rawLs};
  font-feature-settings: "kern" 0, "palt" 0;
  font-kerning: none;
  text-autospace: no-autospace;
  white-space: nowrap;
}
.specimen-v3 {
  font-family: "${opts.jp}", serif;
  font-size: ${opts.size}px;
  font-weight: ${opts.weight};
  line-height: 1.4;
  white-space: nowrap;
}
.specimen-v3 .ed-latin,
.specimen-v3 .ed-caps,
.specimen-v3 .ed-caps-phrase,
.specimen-v3 .ed-caps-optical {
  font-family: "${opts.en}", "${opts.jp}", serif;
}
</style>
</head>
<body>
  <div id="raw-target" class="specimen-raw">${escapeHtml(sampleText)}</div>
  <h1 id="v3-target" class="ed-heading specimen-v3 ${opts.dark ? "ed-on-dark" : ""}" data-ed-tone="${escapeHtml(opts.tone)}">${afterInner}</h1>
  <script type="module">
    import { autoCalibrateWao } from ${JSON.stringify(waoModUrl)};
    import { hydrateOpticalElements } from ${JSON.stringify(optModUrl)};
    await autoCalibrateWao({ jpFont: ${JSON.stringify(opts.jp)}, latinFont: ${JSON.stringify(opts.en)}, fontWeight: ${opts.weight} });
    await hydrateOpticalElements(document);
    window.__ED_READY = true;
  </script>
</body>
</html>`;
}

// Executed inside Chrome to evaluate all 8 physical & Metrics invariants on rendered DOM elements
const BROWSER_AUDIT_SOURCE = `
(async (selectorStr, isDarkGlobal) => {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  for (let i = 0; i < 25 && typeof window.__ED_READY === "undefined" && document.querySelector("script[type='module']"); i++) {
    await new Promise((r) => setTimeout(r, 40));
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const S = 120, CW = 300, CH = 220, OX = 52, BASE_Y = 152;
  const c = document.createElement("canvas");
  c.width = CW; c.height = CH;
  c.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;visibility:hidden;pointer-events:none;";
  document.body.appendChild(c);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const gCache = new Map();

  function rasterGlyph(ch, fontCss, featStr) {
    const key = fontCss + "|" + featStr + "|" + ch;
    if (gCache.has(key)) return gCache.get(key);
    c.style.fontFeatureSettings = featStr || "normal";
    ctx.clearRect(0, 0, CW, CH);
    ctx.font = fontCss;
    ctx.fontKerning = "normal";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#000";
    const adv = ctx.measureText(ch).width / S;
    ctx.fillText(ch, OX, BASE_Y);
    const img = ctx.getImageData(0, 0, CW, CH).data;

    const fullL = new Float32Array(CH).fill(1e6);
    const fullR = new Float32Array(CH).fill(-1e6);
    let yMin = CH, yMax = -1, lFull = 1e6, rFull = -1e6;
    const counters = [];
    const colMass = new Float32Array(CW);

    for (let y = 0; y < CH; y++) {
      const row = y * CW * 4;
      let lx = -1, rx = -1, prevInk = false, segEnd = -1, maxGap = 0;
      for (let x = 0; x < CW; x++) {
        const a = img[row + x * 4 + 3];
        if (a > 0) colMass[x] += a / 255;
        const ink = a > 42;
        if (ink) {
          if (lx < 0) lx = x;
          rx = x;
          if (!prevInk && segEnd >= 0) {
            const g = (x - segEnd) / S;
            if (g > maxGap) maxGap = g;
          }
          prevInk = true;
        } else if (prevInk) {
          segEnd = x;
          prevInk = false;
        }
      }
      if (lx >= 0) {
        const le = (lx - OX) / S;
        const re = (rx + 1 - OX) / S;
        fullL[y] = le; fullR[y] = re;
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
        if (le < lFull) lFull = le;
        if (re > rFull) rFull = re;
        if (maxGap > 0.03) counters.push(maxGap);
      }
    }
    counters.sort((a, b) => a - b);
    const internalCounter = counters.length ? counters[Math.floor(counters.length * 0.55)] : 0.12;
    const res = yMax < yMin
      ? { ch, adv: Math.max(0.25, adv), lFull: 0, rFull: 0.25, bodySpan: 0, internalCounter: 0.12, yMin: BASE_Y - 60, yMax: BASE_Y, fullL, fullR, colMass, empty: true }
      : { ch, adv, lFull, rFull, bodySpan: rFull - lFull, internalCounter, yMin, yMax, fullL, fullR, colMass, empty: false };
    gCache.set(key, res);
    return res;
  }

  function htlsMargins(raw, zTop, zBot, depthRatio) {
    if (!raw || raw.empty) return { effLead: 0.14, effTrail: 0.14, lsb: 0.12, rsb: 0.12 };
    const z0 = Math.max(0, Math.min(CH - 1, zTop));
    const z1 = Math.max(z0, Math.min(CH - 1, zBot));
    let lExt = 1e6, rExt = -1e6;
    for (let y = z0; y <= z1; y++) {
      if (raw.fullL[y] < lExt) lExt = raw.fullL[y];
      if (raw.fullR[y] > rExt) rExt = raw.fullR[y];
    }
    if (lExt > 1e5) { lExt = raw.lFull; rExt = raw.rFull; }
    const zoneH = Math.max(0.25, (z1 - z0) / S);
    const depth = zoneH * depthRatio;
    const n = z1 - z0 + 1;
    const mL = new Float32Array(n);
    const mR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      mL[i] = Math.min(raw.fullL[z0 + i], lExt + depth);
      mR[i] = Math.max(raw.fullR[z0 + i], rExt - depth);
    }
    const stepEm = 1 / S;
    for (let i = 0; i < n - 1; i++) {
      if (mL[i + 1] - mL[i] > stepEm) mL[i + 1] = mL[i] + stepEm;
      if (mR[i + 1] - mR[i] < -stepEm) mR[i + 1] = mR[i] - stepEm;
    }
    for (let i = n - 2; i >= 0; i--) {
      if (mL[i] - mL[i + 1] > stepEm) mL[i] = mL[i + 1] + stepEm;
      if (mR[i] - mR[i + 1] < -stepEm) mR[i] = mR[i + 1] - stepEm;
    }
    let sL = 0, sR = 0;
    for (let i = 0; i < n; i++) {
      sL += Math.max(0, mL[i] - lExt);
      sR += Math.max(0, rExt - mR[i]);
    }
    const distL = Math.max(0, lExt - raw.lFull);
    const distR = Math.max(0, raw.rFull - rExt);
    return {
      effLead: (lExt - distL) + sL / n,
      effTrail: (raw.adv - rExt - distR) + sR / n,
      lsb: raw.lFull,
      rsb: raw.adv - raw.rFull,
    };
  }

  function pairwiseHtlsChannelEm(rawA, rawB, zTop, zBot, depthRatio, stepEm) {
    if (!rawA || !rawB || rawA.empty || rawB.empty) return 0.20;
    const z0 = Math.max(0, Math.min(CH - 1, zTop));
    const z1 = Math.max(z0, Math.min(CH - 1, zBot));
    let rExtA = -1e6, lExtB = 1e6;
    for (let y = z0; y <= z1; y++) {
      if (rawA.fullR[y] > rExtA) rExtA = rawA.fullR[y];
      if (rawB.fullL[y] < lExtB) lExtB = rawB.fullL[y];
    }
    if (rExtA < -1e5) rExtA = rawA.rFull;
    if (lExtB > 1e5) lExtB = rawB.lFull;
    const depth = Math.max(0.25, (z1 - z0) / S) * depthRatio;
    const n = z1 - z0 + 1;
    const mRA = new Float32Array(n);
    const mLB = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      mRA[i] = Math.max(rawA.fullR[z0 + i], rExtA - depth);
      mLB[i] = Math.min(rawB.fullL[z0 + i], lExtB + depth);
    }
    const diag = 1 / S;
    for (let i = 0; i < n - 1; i++) {
      if (mRA[i + 1] - mRA[i] < -diag) mRA[i + 1] = mRA[i] - diag;
      if (mLB[i + 1] - mLB[i] > diag) mLB[i + 1] = mLB[i] + diag;
    }
    for (let i = n - 2; i >= 0; i--) {
      if (mRA[i] - mRA[i + 1] < -diag) mRA[i] = mRA[i + 1] - diag;
      if (mLB[i] - mLB[i + 1] > diag) mLB[i] = mLB[i + 1] + diag;
    }
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += Math.max(0.02, (stepEm + mLB[i]) - mRA[i]);
    }
    return sum / n;
  }

  function classifyCjkOrLat(ch) {
    if ("ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ".includes(ch)) return "small_kana";
    if (ch === "ー" || ch === "〜" || ch === "～") return "chouon";
    const cp = ch.codePointAt(0) || 0;
    if (cp >= 0x3040 && cp <= 0x309f) return "hiragana";
    if (cp >= 0x30a0 && cp <= 0x30ff) return "katakana";
    if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0xf900 && cp <= 0xfaff) || ch === "々") return "kanji";
    if (cp >= 0x41 && cp <= 0x5a) return "latin_upper";
    if (cp >= 0x61 && cp <= 0x7a) return "latin_lower";
    if (cp >= 0x30 && cp <= 0x39) return "digit";
    if (/^\\s+$/.test(ch)) return "space";
    return "punct";
  }

  const gSeg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;
  const elems = Array.from(document.querySelectorAll(selectorStr));
  const results = [];

  for (const el of elems) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.writingMode.startsWith("vertical")) continue;
    const baseFs = parseFloat(cs.fontSize) || 32;
    const fw = parseInt(cs.fontWeight, 10) || 600;
    const isDark = isDarkGlobal || el.classList.contains("ed-on-dark") || Boolean(el.closest(".dark, [data-theme='dark']"));
    const ctxDark = isDark ? 0.018 : 0;
    // Detect intentional uniform tracking (orthogonal --ed-tracking / [data-ed-preset] via margin-inline-end,
    // or [data-ed-tone] / explicit container letter-spacing) so wide aki-gumi is not misflagged as GAP_HOLE.
    const TONE_MAP = { tight: -0.015, neutral: 0, airy: 0.028, relaxed: 0.065, spacious: 0.12, monumental: 0.2 };
    const toneEl = el.closest("[data-ed-tone]");
    let ctxTone = 0;
    if (toneEl) {
      const tv = (toneEl.getAttribute("data-ed-tone") || "").trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(TONE_MAP, tv)) ctxTone = TONE_MAP[tv];
      else {
        const pn = parseFloat(tv.replace(/em$/, ""));
        if (Number.isFinite(pn)) ctxTone = pn;
      }
    }
    let ctxTrack = 0;
    const allUnits = el.querySelectorAll(".ed-optical [data-ed-u]");
    let sampleCjkUnit = el.querySelector('.ed-optical [data-ed-u]:not(.ed-latin):not(.ed-caps):not(.ed-caps-phrase):not(.ed-caps-optical):not(.ed-tcy):not([data-ed-end="1"]):not(:last-child)');
    if (!sampleCjkUnit && allUnits.length > 1) {
      for (let ui = 0; ui < allUnits.length - 1; ui++) {
        const u = allUnits[ui];
        if (!u.matches('.ed-latin, .ed-caps, .ed-caps-phrase, .ed-caps-optical, .ed-tcy, [data-ed-end="1"]')) {
          sampleCjkUnit = u;
          break;
        }
      }
    }
    if (sampleCjkUnit) {
      const mEnd = parseFloat(getComputedStyle(sampleCjkUnit).marginInlineEnd) || 0;
      ctxTrack = mEnd / baseFs;
    } else if (el.querySelector(".ed-optical")) {
      const rawTrack = (cs.getPropertyValue("--ed-tracking") || "").trim() || (cs.getPropertyValue("--ed-heading-tracking") || "").trim();
      const parsedTrack = parseFloat(rawTrack);
      if (Number.isFinite(parsedTrack)) ctxTrack = parsedTrack;
    } else {
      const hostLs = cs.letterSpacing === "normal" ? 0 : (parseFloat(cs.letterSpacing) || 0) / baseFs;
      if (hostLs > 0.03) ctxTrack = hostLs;
    }
    const capsRatioRaw = parseFloat(cs.getPropertyValue("--ed-caps-tracking-ratio"));
    const capsRatio = Number.isFinite(capsRatioRaw) ? capsRatioRaw : 0.45;
    const ctxAir = ctxDark + Math.max(0, ctxTone) + Math.max(0, ctxTrack);

    // Collect rendered grapheme boxes excluding .ed-sr-only
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.parentElement && n.parentElement.closest(".ed-sr-only, .sr-only, script, style, svg")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const range = document.createRange();
    const items = [];
    let tNode;
    while ((tNode = walker.nextNode())) {
      const pEl = tNode.parentElement || el;
      const pCs = getComputedStyle(pEl);
      const fs = parseFloat(pCs.fontSize) || baseFs;
      const lsPx = pCs.letterSpacing === "normal" ? 0 : parseFloat(pCs.letterSpacing) || 0;
      const kernDisabled = pCs.fontKerning === "none" || pCs.fontFeatureSettings.includes('"kern" 0');
      const str = tNode.nodeValue || "";
      const gs = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
      let u16 = 0;
      for (const ch of gs) {
        const len16 = ch.length;
        if (ch !== "\\u2060" && ch !== "\\u200b" && ch !== "\\r" && ch !== "\\n") {
          range.setStart(tNode, u16);
          range.setEnd(tNode, u16 + len16);
          const rects = range.getClientRects();
          if (rects.length) {
            const r = rects[rects.length - 1];
            items.push({
              ch,
              kind: classifyCjkOrLat(ch),
              left: r.left,
              right: r.right,
              top: r.top,
              width: r.width,
              fs,
              lsEm: lsPx / fs,
              fontFamily: pCs.fontFamily,
              feat: pCs.fontFeatureSettings,
              kernDisabled,
              ownerEl: pEl,
            });
          }
        }
        u16 += len16;
      }
    }
    if (items.length < 2) continue;

    // Filter to first visual line for clean 1D waveform & pair analysis
    const lineTop = items[0].top;
    const lineItems = items.filter((it) => Math.abs(it.top - lineTop) < baseFs * 0.65);
    const fullText = lineItems.map((it) => it.ch).join("");

    // Reference CJK font metrics
    const jpFontCss = fw + " " + S + "px " + cs.fontFamily;
    const jpFeat = cs.fontFeatureSettings;
    const rK1 = rasterGlyph("国", jpFontCss, jpFeat);
    const rK2 = rasterGlyph("東", jpFontCss, jpFeat);
    const zTop = Math.round((rK1.yMin + rK2.yMin) / 2 + (rK1.yMax - rK1.yMin) * 0.06);
    const zBot = Math.round((rK1.yMax + rK2.yMax) / 2 - (rK1.yMax - rK1.yMin) * 0.06);
    const mK1 = htlsMargins(rK1, zTop, zBot, 0.18);
    const mK2 = htlsMargins(rK2, zTop, zBot, 0.18);
    const refCh = 0.5 * ((mK1.effTrail + mK2.effLead) + (mK2.effTrail + mK1.effLead));

    const issues = [];
    const issueIndices = new Set();
    const pairGaps = [];

    // 1. Audit WAO_MISMATCH if both CJK and Latin exist on the line
    const hasCjk = lineItems.some((it) => ["kanji", "hiragana", "katakana"].includes(it.kind));
    const latItem = lineItems.find((it) => it.kind === "latin_upper" || it.kind === "latin_lower");
    let waoRatio = null;
    if (hasCjk && latItem) {
      const latFontCss = fw + " " + S + "px " + latItem.fontFamily;
      const rCap = rasterGlyph("H", latFontCss, latItem.feat);
      const rX = rasterGlyph("x", latFontCss, latItem.feat);
      const jpH = ((rK1.yMax - rK1.yMin + rK2.yMax - rK2.yMin) * 0.5) / S;
      const capH = ((rCap.yMax - rCap.yMin) / S) * (latItem.fs / baseFs);
      const xH = ((rX.yMax - rX.yMin) / S) * (latItem.fs / baseFs);
      waoRatio = Number(((0.45 * capH + 0.55 * xH) / Math.max(0.4, jpH)).toFixed(4));
      if (waoRatio < 0.605 || waoRatio > 0.718) {
        issues.push({ type: "WAO_MISMATCH", detail: "waoOpticalRatio=" + waoRatio + " outside [0.605, 0.718]" });
      }
    }

    // 2. Audit contiguous Latin words (Metrics preservation, lowercase tracking leak, GPOS overhang, ALL CAPS stems)
    let idx = 0;
    while (idx < lineItems.length) {
      const it = lineItems[idx];
      if (it.kind === "latin_upper" || it.kind === "latin_lower") {
        let j = idx + 1;
        while (j < lineItems.length && (lineItems[j].kind === "latin_upper" || lineItems[j].kind === "latin_lower" || lineItems[j].ch === "." || lineItems[j].ch === "-")) {
          j++;
        }
        const wordSlice = lineItems.slice(idx, j);
        const wordStr = wordSlice.map((x) => x.ch).join("");
        const hasLower = wordSlice.some((x) => x.kind === "latin_lower");
        const isAllCaps = !hasLower && wordSlice.filter((x) => x.kind === "latin_upper").length >= 2;

        if (hasLower) {
          // Check lowercase tracking leak (exclude final char if container margin cancels, check lowercase chars)
          const leaky = wordSlice.find((x, k) => x.kind === "latin_lower" && k < wordSlice.length - 1 && Math.abs(x.lsEm) > 0.008);
          if (leaky) {
            issues.push({ type: "LOWERCASE_TRACKING_LEAK", pair: wordStr, detail: "lowercase tracking=" + leaky.lsEm.toFixed(3) + "em != 0" });
            for (let k = idx; k < j - 1; k++) issueIndices.add(k);
          }
          // Check Latin Metrics Corruption: distinct owner elements or per-char letter-spacing inside a mixed/lowercase word!
          const distinctOwners = new Set(wordSlice.map((x) => x.ownerEl));
          const mutatedHead = wordSlice.find((x, k) => k < wordSlice.length - 1 && Math.abs(x.lsEm) > 0.006);
          if (distinctOwners.size > 1 && mutatedHead) {
            issues.push({ type: "LATIN_METRICS_CORRUPTION", pair: wordStr, detail: "word split across spans with mutated letter-spacing=" + mutatedHead.lsEm.toFixed(3) + "em (breaks GPOS kern & sidebearings)" });
            for (let k = idx; k < j - 1; k++) issueIndices.add(k);
          }
        }

        // Only enforce +0.025em uppercase stem opening on standalone ALL-CAPS headings or CJK-embedded acronyms
        // (In mixed-case English sentences like "WAVE HIGH LT Official Typography", uniform 0em Illustrator Metrics
        // keeps word-spaces and cap rhythm cohesive across all words!)
        const lineHasAnyLower = lineItems.some((x) => x.kind === "latin_lower");
        if (isAllCaps && (!lineHasAnyLower || hasCjk)) {
          const straightCaps = "BDEFHIKLMNPRU";
          for (let k = idx; k < j - 1; k++) {
            const a = lineItems[k], b = lineItems[k + 1];
            if (straightCaps.includes(a.ch) && straightCaps.includes(b.ch) && !(a.ch === "L" && b.ch === "T")) {
              if (a.lsEm < 0.025) {
                issues.push({ type: "CAPS_STEM_CLAMP", pair: a.ch + b.ch, detail: "ALL CAPS straight stems ls=" + a.lsEm.toFixed(3) + "em < 0.025em" });
                issueIndices.add(k);
              }
            }
          }
        }

        // Check unkerned overhang holes (VA, WA, AV, LT, Ty, To, Ta, We, Yo)
        const overhangRe = /^(?:VA|WA|AV|LT|LV|LY|TV|TW|TY|VY|WY|Ty|To|Ta|Te|Tu|Tw|Va|Ve|Vo|Wa|We|Wo|Ya|Ye|Yo)$/;
        const latFontCss = fw + " " + S + "px " + wordSlice[0].fontFamily;
        for (let k = idx; k < j - 1; k++) {
          const a = lineItems[k], b = lineItems[k + 1];
          const pairStr = a.ch + b.ch;
          if (overhangRe.test(pairStr)) {
            c.style.fontFeatureSettings = '"kern" 1';
            ctx.font = latFontCss;
            ctx.fontKerning = "none";
            const wNoK = (ctx.measureText(a.ch).width + ctx.measureText(b.ch).width) / S;
            ctx.fontKerning = "normal";
            const wWithK = ctx.measureText(pairStr).width / S;
            const fontHasKernForPair = (wNoK - wWithK) >= 0.025;
            if (a.kernDisabled && fontHasKernForPair) {
              issues.push({ type: "LATIN_OVERHANG_HOLE", pair: pairStr, detail: "GPOS kern disabled (" + (wNoK - wWithK).toFixed(3) + "em overhang left unkerned)" });
              issueIndices.add(k);
            }
          }
        }

        // Record real rendered HTLS inter-glyph white channel for CV% calculation (grouping active OpenType f-ligatures)
        const latUnits = [];
        const ligaOn = !wordSlice[0].feat.includes('"liga" 0');
        let kPtr = idx;
        while (kPtr < j) {
          if (ligaOn && lineItems[kPtr].ch === "f") {
            const rem = lineItems.slice(kPtr, Math.min(j, kPtr + 3)).map((x) => x.ch).join("");
            const ligMatch = rem.match(/^(ffi|ffl|ff|fi|fl)/);
            if (ligMatch) {
              const ligStr = ligMatch[1];
              const ligLen = ligStr.length;
              latUnits.push({
                ...lineItems[kPtr],
                ch: ligStr,
                right: lineItems[kPtr + ligLen - 1].right,
              });
              kPtr += ligLen;
              continue;
            }
          }
          latUnits.push({ ...lineItems[kPtr] });
          kPtr++;
        }
        const refX = rasterGlyph("x", latFontCss, wordSlice[0].feat);
        const refN = rasterGlyph("n", latFontCss, wordSlice[0].feat);
        const refH = rasterGlyph("H", latFontCss, wordSlice[0].feat);
        const zLatTop = refX.yMin + 2;
        const zLatBot = refX.yMax - 2;
        const zCapTop = refH.yMin + 2;
        const zCapBot = refH.yMax - 2;
        const refNCh = pairwiseHtlsChannelEm(refN, refN, zLatTop, zLatBot, 0.15, refN.adv);
        const capsExtra = Math.max(0, ctxTrack) * capsRatio;
        const refHCh = pairwiseHtlsChannelEm(refH, refH, zCapTop, zCapBot, 0.15, refH.adv + (isAllCaps && (!lineHasAnyLower || hasCjk) ? 0.045 + capsExtra : 0));
        for (let u = 0; u < latUnits.length - 1; u++) {
          const a = latUnits[u], b = latUnits[u + 1];
          if (a.ch === "." || b.ch === "." || a.ch === "-" || b.ch === "-") continue;
          const rA = rasterGlyph(a.ch, latFontCss, a.feat);
          const rB = rasterGlyph(b.ch, latFontCss, b.feat);
          const aIsCap = /^[A-Z]$/.test(a.ch);
          const bIsCap = /^[A-Z]$/.test(b.ch);
          const useCapZone = aIsCap && bIsCap;
          const stepLatEm = (b.left - a.left) / a.fs;
          const wLat = pairwiseHtlsChannelEm(rA, rB, useCapZone ? zCapTop : zLatTop, useCapZone ? zCapBot : zLatBot, 0.15, stepLatEm);
          const latTarget = useCapZone ? refHCh : refNCh;
          pairGaps.push({ idx: idx + u, pair: a.ch + b.ch, w: (wLat / Math.max(0.08, latTarget)) * 0.22, target: 0.22, kind: "latin" });
        }
        // Check Ch 1-3 WORD_SPACE_FUSION: if an ALL-CAPS word is followed by an inter-word space and another word,
        // the space width must remain clearly wider (>= 1.55x) than the tracked cap-to-cap advance gap!
        if (isAllCaps && j + 1 < lineItems.length && lineItems[j].kind === "space" && lineItems[j + 1].kind.startsWith("latin")) {
          const spW = lineItems[j].right - lineItems[j].left;
          const prevLetterGap = wordSlice.length >= 2
            ? Math.max(2, (wordSlice[wordSlice.length - 1].left - wordSlice[wordSlice.length - 2].left) - wordSlice[wordSlice.length - 2].width * 0.65)
            : 0;
          if (spW < wordSlice[0].fs * 0.19 || (wordSlice[0].lsEm > 0.03 && spW < prevLetterGap * 1.45)) {
            issues.push({ type: "WORD_SPACE_FUSION", pair: wordStr + " ", detail: "wordSpace=" + (spW / wordSlice[0].fs).toFixed(3) + "em fused into tracked ALL CAPS" });
            issueIndices.add(j - 1);
          }
        }
        idx = j;
        continue;
      }
      idx++;
    }

    // 3. Audit CJK pairs & 3-character triplets via exact HT Letterspacer polygons + rendered DOM positions
    const cjkData = new Map();
    const isCjk = (k) => ["kanji", "hiragana", "katakana", "small_kana", "chouon"].includes(k);

    for (let i = 0; i < lineItems.length; i++) {
      const it = lineItems[i];
      if (!isCjk(it.kind)) continue;
      const gRaw = rasterGlyph(it.ch, fw + " " + S + "px " + it.fontFamily, it.feat);
      const gM = htlsMargins(gRaw, zTop, zBot, 0.18);
      cjkData.set(i, { raw: gRaw, m: gM });
    }

    const cjkPairMetrics = [];
    for (let i = 0; i < lineItems.length - 1; i++) {
      const a = lineItems[i], b = lineItems[i + 1];
      if (!isCjk(a.kind) || !isCjk(b.kind)) continue;
      const dA = cjkData.get(i), dB = cjkData.get(i + 1);
      // Actual rendered step in em (includes palt, GPOS, and CSS letter-spacing!)
      const stepEm = (b.left - a.left) / baseFs;
      const extraShiftEm = stepEm - dA.raw.adv;

      let minCl = 1e6;
      for (let y = 0; y < CH; y++) {
        if (dA.raw.fullR[y] > -1e5 && dB.raw.fullL[y] < 1e5) {
          const cl = (dA.raw.adv - dA.raw.fullR[y]) + dB.raw.fullL[y] + extraShiftEm;
          if (cl < minCl) minCl = cl;
        }
      }
      if (minCl > 1e5) minCl = dA.m.rsb + dB.m.lsb + extraShiftEm;
      const bGap = dA.m.rsb + dB.m.lsb + extraShiftEm;
      const interlock = Math.max(0, minCl - bGap);
      const w = dA.m.effTrail + dB.m.effLead + extraShiftEm - interlock * 0.35;

      let tgt = refCh + ctxAir;
      if (a.ch === "・" || b.ch === "・") {
        tgt = refCh * 1.82 + ctxAir;
      } else if (a.kind === "small_kana" || b.kind === "small_kana" || a.kind === "chouon" || b.kind === "chouon") {
        tgt = refCh * 1.24 + ctxAir;
      } else if (a.kind !== "kanji" || b.kind !== "kanji") {
        const meanCnt = 0.5 * (dA.raw.internalCounter + dB.raw.internalCounter);
        tgt = Math.max(refCh * 1.46, Math.min(refCh * 1.68, meanCnt * 0.94)) + ctxAir;
      }

      // Check COUNTER_FUSION (stroke collision, Gestalt counter inversion, or narrow-kana-to-wide-kanji wall crush, scaled to refCh)
      const isSmallPair = a.kind === "small_kana" || b.kind === "small_kana" || a.kind === "chouon" || b.kind === "chouon";
      const narrowA = !isSmallPair && dA.raw.bodySpan > 0 && dA.raw.bodySpan < 0.78;
      const narrowB = !isSmallPair && dB.raw.bodySpan > 0 && dB.raw.bodySpan < 0.78;
      const wallCrush = ((narrowA && dB.raw.bodySpan >= 0.88) || (narrowB && dA.raw.bodySpan >= 0.88)) && bGap < refCh * 0.65 && minCl < refCh * 0.82;
      const twinCrush = narrowA && narrowB && bGap < refCh * 0.70;
      const counterInv = !isSmallPair && (a.kind !== "kanji" && b.kind !== "kanji") && narrowA && narrowB && w < Math.min(dA.raw.internalCounter, dB.raw.internalCounter) * 0.76;

      if (minCl < 0.048 || wallCrush || twinCrush || counterInv) {
        issues.push({
          type: "COUNTER_FUSION",
          pair: a.ch + b.ch,
          detail: "bGap=" + bGap.toFixed(3) + "em, w=" + w.toFixed(3) + "em, minCl=" + minCl.toFixed(3) + "em",
        });
        issueIndices.add(i);
      } else if (!(a.kind === "kanji" && b.kind === "kanji") && w > tgt + 0.088) {
        issues.push({
          type: "GAP_HOLE",
          pair: a.ch + b.ch,
          detail: "w=" + w.toFixed(3) + "em > target=" + tgt.toFixed(3) + "em (+0.082em ceiling)",
        });
        issueIndices.add(i);
      }

      const pm = { idx: i, pair: a.ch + b.ch, w, tgt, kA: a.kind, kB: b.kind };
      cjkPairMetrics.push(pm);
      pairGaps.push({ idx: i, pair: a.ch + b.ch, w: w / Math.max(0.12, tgt) * 0.22, target: 0.22, kind: "cjk" });
    }

    // 4. Check CJK 3-character TRIAD_ASYMMETRY
    for (let p = 0; p < cjkPairMetrics.length - 1; p++) {
      const L = cjkPairMetrics[p];
      const R = cjkPairMetrics[p + 1];
      if (R.idx !== L.idx + 1) continue;
      // Skip kanji-kanji-kanji which follows native designer rhythm
      if (L.kA === "kanji" && L.kB === "kanji" && R.kB === "kanji") continue;
      const rL = L.w / Math.max(0.12, L.tgt);
      const rR = R.w / Math.max(0.12, R.tgt);
      const ratio = Math.max(rL, rR) / Math.max(0.05, Math.min(rL, rR));
      if (ratio > 1.78 && Math.abs(L.w - R.w) > 0.065) {
        const triadStr = lineItems[L.idx].ch + lineItems[L.idx + 1].ch + lineItems[L.idx + 2].ch;
        issues.push({
          type: "TRIAD_ASYMMETRY",
          pair: triadStr,
          detail: "leftRatio=" + rL.toFixed(2) + " vs rightRatio=" + rR.toFixed(2) + " (ratio=" + ratio.toFixed(2) + " > 1.78)",
        });
        issueIndices.add(L.idx);
        issueIndices.add(R.idx);
      }
    }

    // 5. Compute perceptual white-area CV% and Gaussian-smoothed 1D ink density waveform CV%
    const gapVals = pairGaps.map((g) => g.w).filter((v) => v > 0);
    const meanGap = gapVals.length ? gapVals.reduce((s, v) => s + v, 0) / gapVals.length : 0.22;
    const stdGap = gapVals.length
      ? Math.sqrt(gapVals.reduce((s, v) => s + (v - meanGap) ** 2, 0) / gapVals.length)
      : 0;
    const gapCvPct = Number(((stdGap / Math.max(0.05, meanGap)) * 100).toFixed(1));

    // Synthesize 1D ink ribbon at actual rendered glyph x-coordinates
    const x0 = lineItems[0].left;
    const totalW = Math.max(80, Math.ceil(lineItems[lineItems.length - 1].right - x0 + 20));
    const ribbon = new Float32Array(totalW);
    for (let i = 0; i < lineItems.length; i++) {
      const it = lineItems[i];
      if (it.kind === "space") continue;
      const gRaw = rasterGlyph(it.ch, fw + " " + S + "px " + it.fontFamily, it.feat);
      const scale = it.fs / S;
      const startX = it.left - x0 - gRaw.lFull * it.fs;
      for (let cx = 0; cx < CW; cx++) {
        if (gRaw.colMass[cx] > 0) {
          const px = Math.round(startX + (cx - OX) * scale);
          if (px >= 0 && px < totalW) ribbon[px] += gRaw.colMass[cx] * scale;
        }
      }
    }
    const sigma = Math.max(6, baseFs * 0.42);
    const kRad = Math.ceil(sigma * 2.5);
    const smooth = [];
    const pad = Math.round(baseFs * 0.35);
    for (let x = pad; x < totalW - pad; x += 2) {
      let sum = 0, wSum = 0;
      for (let d = -kRad; d <= kRad; d++) {
        const idxX = x + d;
        if (idxX >= 0 && idxX < totalW) {
          const wt = Math.exp(-(d * d) / (2 * sigma * sigma));
          sum += ribbon[idxX] * wt;
          wSum += wt;
        }
      }
      smooth.push(wSum > 0 ? sum / wSum : 0);
    }
    const meanInk = smooth.length ? smooth.reduce((s, v) => s + v, 0) / smooth.length : 1;
    const stdInk = smooth.length ? Math.sqrt(smooth.reduce((s, v) => s + (v - meanInk) ** 2, 0) / smooth.length) : 0;
    const inkCvPct = Number(((stdInk / Math.max(0.05, meanInk)) * 100).toFixed(1));

    // Downsample waveform to 120 points for SVG plotting
    const wavePts = [];
    const nPts = 120;
    for (let k = 0; k < nPts; k++) {
      const si = Math.min(smooth.length - 1, Math.floor((k / (nPts - 1)) * smooth.length));
      wavePts.push(Number((smooth[si] || 0).toFixed(3)));
    }

    const bars = [];
    for (let i = 0; i < lineItems.length - 1; i++) {
      const a = lineItems[i], b = lineItems[i + 1];
      if (a.kind === "space" || b.kind === "space") continue;
      bars.push({
        xPct: Number((((a.right + b.left) * 0.5 - x0) / Math.max(1, totalW - 20) * 100).toFixed(2)),
        bad: issueIndices.has(i),
      });
    }

    results.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || "",
      text: fullText,
      html: el.innerHTML,
      fontSize: baseFs,
      issues,
      gapCvPct,
      inkCvPct,
      waoRatio,
      wavePts,
      bars,
    });
  }

  c.remove();
  return results;
})
`;

function renderWaveformSvg(wavePts, colorStroke, colorFill) {
  if (!wavePts || !wavePts.length) return "";
  const maxV = Math.max(0.01, ...wavePts) * 1.18;
  const W = 520;
  const H = 44;
  const pts = wavePts.map((v, i) => {
    const x = ((i / (wavePts.length - 1)) * W).toFixed(1);
    const y = (H - (v / maxV) * (H - 6) - 2).toFixed(1);
    return `${x},${y}`;
  });
  const dLine = `M ${pts.join(" L ")}`;
  const dArea = `${dLine} L ${W},${H} L 0,${H} Z`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="44" style="display:block;margin-top:8px;">
    <path d="${dArea}" fill="${colorFill}" />
    <path d="${dLine}" fill="none" stroke="${colorStroke}" stroke-width="1.8" />
  </svg>`;
}

function buildProofSheetHtml(opts, webCss, rawRes, v3Res, scalePct) {
  const boxBg = opts.dark ? "#131720" : "#FAFAFA";
  const boxFg = opts.dark ? "#F4F4F5" : "#18181B";
  const blurPx = Math.max(3.5, opts.size * 0.105).toFixed(1);

  const renderBars = (bars, isAfter) =>
    (bars || [])
      .map((b) => {
        const col = b.bad ? "rgba(220,38,38,0.34)" : isAfter ? "rgba(22,50,92,0.08)" : "rgba(113,113,122,0.10)";
        const w = b.bad ? "5px" : "2px";
        return `<span style="position:absolute;left:${b.xPct}%;top:6px;bottom:6px;width:${w};background:${col};transform:translateX(-50%);pointer-events:none;"></span>`;
      })
      .join("");

  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>
${webCss}
body { margin:0; padding:34px 44px; width:1360px; background:#FFFFFF; color:#18181B; font-family:"AxisStd-Regular","Hiragino Sans",sans-serif; box-sizing:border-box; }
.hdr { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; border-bottom:2px solid #16325C; padding-bottom:12px; margin-bottom:20px; }
.hdr h1 { margin:0 0 4px 0; font-size:17px; font-weight:700; color:#18181B; white-space:nowrap; }
.hdr .sub { font-size:11px; color:#52525B; white-space:nowrap; }
.hdr .meta { text-align:right; font-size:11px; color:#3F3F46; line-height:1.5; white-space:nowrap; }
.cols { display:grid; grid-template-columns:1fr 1fr; gap:24px; margin-bottom:16px; }
.badge { display:flex; justify-content:space-between; align-items:center; padding:8px 14px; font-size:12.5px; font-weight:700; border-left:4px solid; }
.badge.bad { background:#FEF2F2; color:#991B1B; border-color:#DC2626; }
.badge.good { background:#EFF6FF; color:#1E3A8A; border-color:#16325C; }
.sec-lbl { font-size:12px; font-weight:700; color:#16325C; margin:14px 0 6px 0; }
.sec-lbl span { font-weight:400; color:#52525B; margin-left:8px; }
.stage-box { background:${boxBg}; color:${boxFg}; border:1px solid #E4E4E7; padding:24px 18px; display:flex; align-items:center; justify-content:center; min-height:66px; overflow:hidden; position:relative; }
.heat-card { background:#FFFFFF; border:1px solid #E4E4E7; padding:18px 18px 14px 18px; }
.heat-line { position:relative; display:inline-block; padding:10px 0; color:#18181B; white-space:nowrap !important; text-wrap:nowrap !important; }
.metrics { display:flex; justify-content:space-between; font-size:11.5px; color:#52525B; border-top:1px dashed #E4E4E7; padding-top:8px; margin-top:6px; }
.raw-line { font-family:"${opts.en}","${opts.jp}",serif; font-size:${opts.size}px; font-weight:${opts.weight}; letter-spacing:${/[\u3040-\u30ff\u4e00-\u9fff]/.test(rawRes.text) ? "0.04em" : "0em"}; font-kerning:none; font-feature-settings:"kern" 0,"palt" 0; white-space:nowrap !important; text-wrap:nowrap !important; }
.v3-line { font-family:"${opts.jp}",serif; font-size:${opts.size}px; font-weight:${opts.weight}; white-space:nowrap !important; text-wrap:nowrap !important; }
.v3-line wbr { display:none; }
.v3-line .ed-latin, .v3-line .ed-caps, .v3-line .ed-caps-phrase, .v3-line .ed-caps-optical { font-family:"${opts.en}","${opts.jp}",serif; }
</style></head><body>
<div class="hdr">
  <div>
    <h1>レタースペーシング客観視・4段比較校正シート（HT Letterspacer 膜張り面積 ＋ 欧文 Metrics 保護）</h1>
    <div class="sub">欧文 GPOS kern・合字・小文字側距の無分割保護 × 和文 45° 開放カウンター閉鎖ポリゴン・3文字均衡の定量検証</div>
  </div>
  <div class="meta">
    <div><strong>和文:</strong> ${escapeHtml(opts.jp)} ／ <strong>欧文:</strong> ${escapeHtml(opts.en)}</div>
    <div>サイズ: ${opts.size}px (weight ${opts.weight}) ／ トーン: ${escapeHtml(opts.tone)}${opts.dark ? " ／ 光滲補正 ON" : ""}${scalePct ? ` ／ 和欧自動較正: ${scalePct}` : ""}</div>
  </div>
</div>

<div class="cols">
  <div class="badge bad"><span>未調整デフォルト（GPOS未適用・一律字間）</span><span>検出課題: ${rawRes.issues.length} 件</span></div>
  <div class="badge good"><span>jp-editorial-engine v3.0（欧文Metrics保護 ＋ 和文HTLSポリゴン解）</span><span>検出課題: ${v3Res.issues.length} 件</span></div>
</div>

<div class="sec-lbl">通常表示<span>実寸レンダリング比較（欧文 Official/Typography の GPOS・合字保護、大文字トラッキング、和文の懐均衡）</span></div>
<div class="cols">
  <div class="stage-box"><div class="raw-line">${escapeHtml(rawRes.text)}</div></div>
  <div class="stage-box"><div class="v3-line ed-heading ${opts.dark ? "ed-on-dark" : ""}">${v3Res.html}</div></div>
</div>

<div class="sec-lbl">ブラー黒み検査<span>文字列を「模様（グレーの帯）」として観察 — 白抜けや黒ダマが消え、滑らかな濃淡帯に揃うかを確認</span></div>
<div class="cols">
  <div class="stage-box"><div class="raw-line" style="filter:blur(${blurPx}px)">${escapeHtml(rawRes.text)}</div></div>
  <div class="stage-box"><div class="v3-line ed-heading ${opts.dark ? "ed-on-dark" : ""}" style="filter:blur(${blurPx}px)">${v3Res.html}</div></div>
</div>

<div class="sec-lbl">180° 反転検査<span>上下逆転により意味のバイアスを遮断し、文字間の白い面積リズムと重心を客観視</span></div>
<div class="cols">
  <div class="stage-box"><div class="raw-line" style="transform:rotate(180deg)">${escapeHtml(rawRes.text)}</div></div>
  <div class="stage-box"><div class="v3-line ed-heading ${opts.dark ? "ed-on-dark" : ""}" style="transform:rotate(180deg)">${v3Res.html}</div></div>
</div>

<div class="sec-lbl">知覚白面積ヒートマップ＆黒み濃度波形<span>朱色バー＝検出されたスペーシング課題箇所、波形＝ガウシアン黒み濃度曲線 D(x)</span></div>
<div class="cols">
  <div class="heat-card">
    <div style="text-align:center;"><div class="heat-line raw-line">${renderBars(rawRes.bars, false)}${escapeHtml(rawRes.text)}</div></div>
    ${renderWaveformSvg(rawRes.wavePts, "#DC2626", "rgba(220,38,38,0.10)")}
    <div class="metrics">
      <span>知覚白面積 CV: <strong style="color:#DC2626">${rawRes.gapCvPct}%</strong></span>
      <span>黒み波形 CV: <strong style="color:#DC2626">${rawRes.inkCvPct}%</strong></span>
      <span>和欧光学高比: <strong>${rawRes.waoRatio ?? "-"}</strong></span>
    </div>
  </div>
  <div class="heat-card">
    <div style="text-align:center;"><div class="heat-line v3-line ed-heading">${renderBars(v3Res.bars, true)}${v3Res.html}</div></div>
    ${renderWaveformSvg(v3Res.wavePts, "#16325C", "rgba(22,50,92,0.10)")}
    <div class="metrics">
      <span>知覚白面積 CV: <strong style="color:#16325C">${v3Res.gapCvPct}%</strong></span>
      <span>黒み波形 CV: <strong style="color:#16325C">${v3Res.inkCvPct}%</strong></span>
      <span>和欧光学高比: <strong style="color:#16325C">${v3Res.waoRatio ?? "-"}</strong></span>
    </div>
  </div>
</div>
</body></html>`;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (!opts.target && !opts.text) {
    opts.text = "思考を止めない、新しいワークスペース。";
  }

  const chromeBin = findChrome();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-audit-spacing-"));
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
    await call("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 2, mobile: false }, sessionId);

    const webCss = fs.readFileSync(path.join(REPO_ROOT, "assets", "editorial-web.css"), "utf8");
    const optModUrl = pathToFileURL(path.join(REPO_ROOT, "web", "optical-kerning.mjs")).href;
    const waoModUrl = pathToFileURL(path.join(REPO_ROOT, "web", "wao-calibrate.mjs")).href;

    let pageUrl = "";
    const isSpecimenMode = !opts.target;
    if (isSpecimenMode) {
      const specPath = path.join(tmpDir, "specimen.html");
      fs.writeFileSync(specPath, buildSpecimenHtml(opts, webCss, optModUrl, waoModUrl), "utf8");
      pageUrl = pathToFileURL(specPath).href;
    } else {
      pageUrl = /^https?:\/\/|^file:\/\//i.test(opts.target)
        ? opts.target
        : pathToFileURL(path.resolve(opts.target)).href;
    }

    await call("Page.navigate", { url: pageUrl }, sessionId);
    await new Promise((r) => setTimeout(r, 350));

    const sel = isSpecimenMode ? "#raw-target, #v3-target" : opts.selector;
    const evalRes = await call(
      "Runtime.evaluate",
      {
        expression: `(${BROWSER_AUDIT_SOURCE})(${JSON.stringify(sel)}, ${Boolean(opts.dark)})`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId
    );
    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text);
    }

    const audited = evalRes.result.value || [];

    if (isSpecimenMode && audited.length >= 2) {
      const rawRes = audited.find((x) => x.id === "raw-target") || audited[0];
      const v3Res = audited.find((x) => x.id === "v3-target") || audited[1];

      const scaleEval = await call(
        "Runtime.evaluate",
        {
          expression: `(() => {
            const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ed-latin-scale")) || 1;
            return (s * 100).toFixed(1) + "%";
          })()`,
          returnByValue: true,
        },
        sessionId
      );
      const scalePct = /[\u3040-\u30ff\u4e00-\u9fff]/.test(rawRes.text) ? scaleEval.result.value : "";

      if (opts.proof) {
        const proofHtmlPath = path.join(tmpDir, "proof.html");
        const rootVarsEval = await call(
          "Runtime.evaluate",
          {
            expression: `document.documentElement.getAttribute("style") || ""`,
            returnByValue: true,
          },
          sessionId
        );
        const proofHtml = buildProofSheetHtml(opts, `:root { ${rootVarsEval.result.value} }\n` + webCss, rawRes, v3Res, scalePct);
        fs.writeFileSync(proofHtmlPath, proofHtml, "utf8");
        await call("Emulation.setDeviceMetricsOverride", { width: 1360, height: 1100, deviceScaleFactor: 2, mobile: false }, sessionId);
        await call("Page.navigate", { url: pathToFileURL(proofHtmlPath).href }, sessionId);
        await new Promise((r) => setTimeout(r, 350));
        const hEval = await call(
          "Runtime.evaluate",
          { expression: "Math.ceil(document.body.getBoundingClientRect().height)", returnByValue: true },
          sessionId
        );
        const shot = await call(
          "Page.captureScreenshot",
          { format: "png", clip: { x: 0, y: 0, width: 1360, height: hEval.result.value, scale: 1 }, captureBeyondViewport: true },
          sessionId
        );
        fs.writeFileSync(path.resolve(opts.proof), Buffer.from(shot.data, "base64"));
      }

      const activeTarget = opts.auditRaw ? rawRes : v3Res;
      if (opts.json) {
        console.log(JSON.stringify({ before: rawRes, after: v3Res }, null, 2));
      } else {
        console.log(`=== Optical Letter-Spacing Audit: "${v3Res.text}" ===`);
        console.log(
          `  Before (unadjusted): ${rawRes.issues.length} issues | White-Area CV=${rawRes.gapCvPct}% | Ink CV=${rawRes.inkCvPct}% | Wao=${rawRes.waoRatio ?? "-"}`
        );
        for (const iss of rawRes.issues) {
          console.log(`    - [${iss.type}] ${iss.pair ? `'${iss.pair}': ` : ""}${iss.detail}`);
        }
        console.log(
          `  After  (v3.0 HTLS):  ${v3Res.issues.length} issues | White-Area CV=${v3Res.gapCvPct}% | Ink CV=${v3Res.inkCvPct}% | Wao=${v3Res.waoRatio ?? "-"}`
        );
        for (const iss of v3Res.issues) {
          console.log(`    - [${iss.type}] ${iss.pair ? `'${iss.pair}': ` : ""}${iss.detail}`);
        }
        if (opts.proof) console.log(`  Proof PNG saved: ${path.resolve(opts.proof)}`);
      }
      ws.close();
      process.exit(activeTarget.issues.length > 0 ? 1 : 0);
    }

    // Document mode (`audit_spacing.mjs page.html`)
    let totalIssues = 0;
    for (const r of audited) totalIssues += r.issues.length;
    if (opts.json) {
      console.log(JSON.stringify({ elements: audited, total_issues: totalIssues }, null, 2));
    } else {
      console.log(`=== Document 2D Optical Spacing Audit (${audited.length} elements) ===`);
      for (const r of audited) {
        if (r.issues.length > 0) {
          console.log(`ELEMENT <${r.tag}> "${r.text}":`);
          for (const iss of r.issues) {
            console.log(`  [${iss.type}] ${iss.pair ? `'${iss.pair}' ` : ""}(${iss.detail})`);
          }
        }
      }
      if (totalIssues === 0) {
        console.log("CLEAN: 0 spacing / Wao-konshoku / Metrics issues detected.");
      } else {
        console.log(`FAILED: ${totalIssues} spacing issues detected.`);
      }
    }
    ws.close();
    process.exit(totalIssues > 0 ? 1 : 0);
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
  console.error("audit_spacing error:", err.message || err);
  process.exit(1);
});
