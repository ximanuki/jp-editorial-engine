#!/usr/bin/env node
/**
 * audit_spacing.mjs — True 2D Pixel-Physics Optical Spacing Auditor & 4-Stage Proofing CLI (v3.0)
 *
 * Zero font-name switches, zero character-name lookup tables, unified across BOTH Japanese & Latin:
 *   1. `COUNTER_FUSION`:          2D stroke collision (`minClear < 0.018em`), Gestalt internal-counter
 *                                 inversion (`しい` / `H-I` clamped tighter than internal rhythm), or
 *                                 narrow-to-wide mass crush (`と+和` crushed below font's kanji stem channel).
 *   2. `TRIAD_ASYMMETRY`:         Chapter 2-6 3-character method violation — middle unit (`c_i` in
 *                                 `c_{i-1} c_i c_{i+1}`, e.g. `Typ`, `AVA`, `美しい`, `行と光`) sits
 *                                 visibly off-center between its left and right optical white gaps.
 *   3. `GAP_HOLE`:                Perceived 2D optical gap exceeds the active font's own measured
 *                                 reference stem channel (`"東"/"国"` for CJK, `"H"/"n"/"o"` for Latin).
 *   4. `WAO_MISMATCH`:            Mixed Japanese-Latin optical height ratio (`0.45*Cap + 0.55*x` vs `jpFace`)
 *                                 outside `[0.605, 0.718]`.
 *   5. `LOWERCASE_TRACKING_LEAK`: Uniform non-zero tracking (`|ls| > 0.018em`) leaked onto lowercase English.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { formatOpticalHeadingHtml } from "../web/editorial.mjs";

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

function buildSpecimenHtml(opts, webCss) {
  const sampleText = opts.text || "美しいTypographyとひらがなの呼吸";
  const afterInner = formatOpticalHeadingHtml(sampleText, {
    fontSizePx: opts.size,
    fontWeight: opts.weight,
    darkMode: opts.dark,
    tone: opts.tone,
    fontFamily: `${opts.en}, ${opts.jp}`,
  });

  const bg = opts.dark ? "#111318" : "#FFFFFF";
  const fg = opts.dark ? "#F4F4F5" : "#18181B";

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
  letter-spacing: 0.045em;
  font-feature-settings: normal;
  font-kerning: none;
  text-autospace: no-autospace;
  white-space: nowrap;
}
.specimen-v2 {
  font-family: "${opts.jp}", serif;
  font-size: ${opts.size}px;
  font-weight: ${opts.weight};
  line-height: 1.4;
  white-space: nowrap;
}
.specimen-v2 .ed-latin,
.specimen-v2 .ed-latin-optical,
.specimen-v2 .ed-caps,
.specimen-v2 .ed-caps-optical {
  font-family: "${opts.en}", "${opts.jp}", serif;
}
</style>
</head>
<body>
  <div id="raw-target" class="specimen-raw">${escapeHtml(sampleText)}</div>
  <h1 id="v2-target" class="ed-heading specimen-v2 ${opts.dark ? "ed-on-dark" : ""}" data-ed-tone="${escapeHtml(opts.tone)}">${afterInner}</h1>
</body>
</html>`;
}

function makeBrowserAuditScript(config) {
  return `(async () => {
    const cfg = ${JSON.stringify(config)};
    await document.fonts.ready;

    let calibratedWao = null;
    if (cfg.isSpecimen) {
      const waoMod = await import(cfg.waoModuleUrl);
      const optMod = await import(cfg.optModuleUrl);
      calibratedWao = await waoMod.autoCalibrateWao({
        jpFont: \`"\${cfg.jp}"\`,
        latinFont: \`"\${cfg.en}"\`,
        fontWeight: cfg.weight,
      });
      await optMod.hydrateOpticalElements(document);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }

    const S_REF = 120;
    const refCanvas = document.createElement("canvas");
    refCanvas.width = S_REF * 3;
    refCanvas.height = S_REF * 2;
    refCanvas.style.cssText = "position:fixed;left:-9999px;visibility:hidden;pointer-events:none;";
    document.body.appendChild(refCanvas);
    const refCtx = refCanvas.getContext("2d", { willReadFrequently: true });
    const refCache = new Map();

    function measureSingleGlyphMetrics(unit, fontWeight, fontFamily, palt) {
      const key = \`\${fontWeight}|\${fontFamily}|\${palt}|\${unit}\`;
      if (refCache.has(key)) return refCache.get(key);
      refCanvas.style.fontFeatureSettings = palt ? '"palt" 1, "liga" 1' : '"liga" 1';
      const W = refCanvas.width, H = refCanvas.height, pad = 60, base = Math.round(S_REF * 1.35);
      refCtx.clearRect(0, 0, W, H);
      refCtx.font = \`\${fontWeight} \${S_REF}px \${fontFamily}\`;
      refCtx.fillStyle = "#000";
      refCtx.textBaseline = "alphabetic";
      const adv = refCtx.measureText(unit).width / S_REF;
      refCtx.fillText(unit, pad, base);
      const img = refCtx.getImageData(0, 0, W, H).data;
      const left = new Float32Array(H).fill(Infinity);
      const right = new Float32Array(H).fill(-Infinity);
      let yMin = H, yMax = -1;
      const counters = [];
      for (let y = 0; y < H; y++) {
        const off = y * W * 4;
        let inInk = false, whiteRun = 0, seenInk = false;
        for (let x = 0; x < W; x++) {
          if (img[off + x * 4 + 3] > 40) {
            const xe = (x - pad) / S_REF;
            if (xe < left[y]) left[y] = xe;
            if (xe > right[y]) right[y] = xe;
            if (y < yMin) yMin = y;
            if (y > yMax) yMax = y;
            if (seenInk && !inInk && whiteRun >= 2) counters.push(whiteRun / S_REF);
            inInk = true; seenInk = true; whiteRun = 0;
          } else if (seenInk) {
            inInk = false; whiteRun++;
          }
        }
      }
      if (yMax < yMin) {
        const emp = { isSpace: true, adv };
        refCache.set(key, emp);
        return emp;
      }
      const actL = [], actR = [];
      for (let y = yMin; y <= yMax; y++) {
        if (left[y] < Infinity) actL.push(left[y]);
        if (right[y] > -Infinity) actR.push(right[y]);
      }
      actL.sort((a, b) => a - b);
      actR.sort((a, b) => a - b);
      const optMinX = actL[Math.floor(actL.length * 0.08)];
      const optMaxX = actR[Math.floor(actR.length * 0.92)];
      counters.sort((a, b) => a - b);
      const optW = Math.max(0.05, optMaxX - optMinX);
      const bboxH = Math.max(0.05, (yMax - yMin + 1) / S_REF);
      const topAboveBase = (base - yMin) / S_REF;
      const botBelowBase = Math.max(0, (yMax - base) / S_REF);
      const counterEm = counters.length ? counters[Math.floor(counters.length * 0.45)] : optW * 0.38;
      const res = {
        isSpace: false,
        adv,
        optMinX,
        optMaxX,
        lsb: optMinX,
        rsb: adv - optMaxX,
        optW,
        bboxH,
        topAboveBase,
        botBelowBase,
        counterEm,
        heightEm: bboxH,
      };
      refCache.set(key, res);
      return res;
    }

    function isAsciiAlnum(u) {
      return /^[A-Za-z0-9]+$/.test(u);
    }
    function isPunctOrSpace(u) {
      return /^\\s+$/.test(u) || /^[、。．，「」『』（）【】〔〕〈〉《》・：；！？!?.,:;'"“”‘’\\-—/／]+$/.test(u);
    }
    function isCursiveFam(fam) {
      return /\\b(?:script|cursive|brush|hand|calligraphy|zapfino|snell)\\b/i.test(fam || "");
    }

    const _gSeg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;

    // Extract rendered visual units (supporting both [data-ed-u] spans AND raw unkerned text nodes with ligature grouping)
    function extractRenderedUnits(el) {
      const ariaHiddenRoot = el.querySelector('[aria-hidden="true"]');
      const walkRoot = ariaHiddenRoot || el;
      const unitEls = Array.from(walkRoot.querySelectorAll("[data-ed-u]"));

      if (unitEls.length >= 2) {
        const out = [];
        for (const sp of unitEls) {
          const cs = getComputedStyle(sp);
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          const txt = sp.textContent || "";
          if (!txt || /[\\u200b\\u2060\\r\\n]/.test(txt)) continue;
          const r = document.createRange();
          r.selectNodeContents(sp);
          const rect = r.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          const fsPx = parseFloat(cs.fontSize) || 16;
          const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
          out.push({
            unit: txt,
            x0: rect.left,
            x1: rect.right,
            y0: rect.top,
            y1: rect.bottom,
            fontSizePx: fsPx,
            fontWeight: cs.fontWeight,
            fontFamily: cs.fontFamily,
            letterSpacingEm: lsPx / fsPx,
            palt: cs.fontFeatureSettings.includes("palt"),
            opticallyKerned: true,
          });
        }
        return out;
      }

      const walker = document.createTreeWalker(walkRoot, NodeFilter.SHOW_TEXT);
      const items = [];
      let tNode;
      while ((tNode = walker.nextNode())) {
        const parent = tNode.parentElement;
        if (!parent || parent.closest(".ed-sr-only")) continue;
        const tag = parent.tagName.toLowerCase();
        if (tag === "script" || tag === "style" || tag === "code" || tag === "pre") continue;
        const cs = getComputedStyle(parent);
        if (cs.display === "none" || cs.visibility === "hidden") continue;

        const str = tNode.nodeValue || "";
        const gs = _gSeg ? Array.from(_gSeg.segment(str), (s) => s.segment) : Array.from(str);
        const rawLsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
        // Blink disables OpenType common ligatures whenever non-zero letter-spacing is active!
        const ligaOn = Math.abs(rawLsPx) < 0.2 && cs.fontVariantLigatures !== "none" && !cs.fontFeatureSettings.includes('"liga" 0');
        let idx = 0;
        let u16 = 0;
        while (idx < gs.length) {
          let unit = gs[idx];
          let step = 1;
          if (ligaOn) {
            const tri = (gs[idx] || "") + (gs[idx + 1] || "") + (gs[idx + 2] || "");
            const bi = (gs[idx] || "") + (gs[idx + 1] || "");
            if (tri === "ffi" || tri === "ffl") { unit = tri; step = 3; }
            else if (bi === "fi" || bi === "fl" || bi === "ff") { unit = bi; step = 2; }
          }
          const len16 = unit.length;
          if (!/^[\\u200b\\u2060\\r\\n]+$/.test(unit)) {
            const r = document.createRange();
            r.setStart(tNode, u16);
            r.setEnd(tNode, u16 + len16);
            const rect = r.getBoundingClientRect();
            if (rect.width > 0 || rect.height > 0) {
              const fsPx = parseFloat(cs.fontSize) || 16;
              const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
              items.push({
                unit,
                x0: rect.left,
                x1: rect.right,
                y0: rect.top,
                y1: rect.bottom,
                fontSizePx: fsPx,
                fontWeight: cs.fontWeight,
                fontFamily: cs.fontFamily,
                letterSpacingEm: lsPx / fsPx,
                palt: cs.fontFeatureSettings.includes("palt"),
                opticallyKerned: Boolean(parent.closest(".ed-optical")),
              });
            }
          }
          u16 += len16;
          idx += step;
        }
      }
      return items;
    }

    function analyzeElementSpacing(el, label) {
      const issues = [];
      const units = extractRenderedUnits(el);
      if (units.length < 2) {
        return { label, text: el.textContent?.trim() || "", issues, gapCV: 0, densityCV: 0, pairGaps: [], densityCurve: [] };
      }

      const rootCs = getComputedStyle(el);
      const baseFs = parseFloat(rootCs.fontSize) || 28;
      const isDarkEl = cfg.dark || el.classList.contains("ed-on-dark") || Boolean(el.closest(".dark, [data-theme='dark']"));
      const darkOff = isDarkEl ? 0.018 : 0;
      const isDisplaySize = baseFs >= 22 && !el.classList.contains("ed-lead") && !el.classList.contains("ed-prose");

      // 1. Check LOWERCASE_TRACKING_LEAK (uniform tracking leaked onto 3+ unkerned lowercase units, Ch 4-2 & 6-5)
      let lowRun = [];
      const flushLowRun = () => {
        if (lowRun.length >= 3) {
          const nonOpt = lowRun.every((x) => !x.opticallyKerned);
          const firstLs = lowRun[0].letterSpacingEm;
          const isUniformLeak = nonOpt && Math.abs(firstLs) > 0.018 && lowRun.every((x) => Math.abs(x.letterSpacingEm - firstLs) < 0.003);
          if (isUniformLeak) {
            const word = lowRun.map((x) => x.unit).join("");
            issues.push({
              type: "LOWERCASE_TRACKING_LEAK",
              word,
              trackingEm: Number(firstLs.toFixed(4)),
              detail: \`欧文小文字 '\${word}' に一律トラッキング (\${firstLs > 0 ? "+" : ""}\${firstLs.toFixed(3)}em) が漏出しています（Ch 4-2 / 6-5）\`,
            });
          }
        }
        lowRun = [];
      };
      for (const u of units) {
        if (/^[a-z]+$/.test(u.unit)) lowRun.push(u);
        else flushLowRun();
      }
      flushLowRun();

      // 2. Check WAO_MISMATCH if element contains both CJK and Latin letters
      const jpU = units.find((u) => !isAsciiAlnum(u.unit) && !isPunctOrSpace(u.unit));
      const latU = units.find((u) => /^[a-z]+$/.test(u.unit)) || units.find((u) => /^[A-Z]+$/.test(u.unit));
      let waoRatio = null;
      if (jpU && latU) {
        const jpFace = measureSingleGlyphMetrics("国", jpU.fontWeight, jpU.fontFamily, jpU.palt);
        const capM = measureSingleGlyphMetrics("H", latU.fontWeight, latU.fontFamily, false);
        const xM = measureSingleGlyphMetrics("x", latU.fontWeight, latU.fontFamily, false);
        const scaleRatio = latU.fontSizePx / jpU.fontSizePx;
        if (!jpFace.isSpace && !capM.isSpace && !xM.isSpace) {
          waoRatio = Number((((0.45 * capM.heightEm + 0.55 * xM.heightEm) * scaleRatio) / jpFace.heightEm).toFixed(4));
          if (waoRatio < 0.605 || waoRatio > 0.718) {
            issues.push({
              type: "WAO_MISMATCH",
              opticalRatio: waoRatio,
              detail: \`和欧の光学サイズ比 (\${waoRatio}) が調和域 [0.605, 0.718] を外れています（Ch 6-2）\`,
            });
          }
        }
      }

      // 3. Filter first visual line for 2D Pixel Reconstruction & Unified CJK+Latin Invariant Checks
      const firstMidY = (units[0].y0 + units[0].y1) * 0.5;
      const lineUnits = units.filter((u) => Math.abs((u.y0 + u.y1) * 0.5 - firstMidY) < baseFs * 0.58);
      if (lineUnits.length < 3) {
        return { label, text: lineUnits.map((u) => u.unit).join(""), issues, gapCV: 0, densityCV: 0, waoRatio, pairGaps: [], densityCurve: [] };
      }

      const DPR = 2;
      const padX = Math.ceil(baseFs * 0.9) * DPR;
      const padY = Math.ceil(baseFs * 0.7) * DPR;
      const minX = Math.min(...lineUnits.map((u) => u.x0));
      const maxX = Math.max(...lineUnits.map((u) => u.x1));
      const totalSpanPx = Math.max(1, (maxX - minX) * DPR);
      const lineW = Math.max(48, Math.ceil(totalSpanPx) + padX * 2);
      const lineH = Math.ceil(baseFs * 2.2 * DPR) + padY * 2;
      const baselineY = Math.round(padY + baseFs * 1.25 * DPR);

      const cCan = document.createElement("canvas");
      cCan.width = lineW;
      cCan.height = lineH;
      cCan.style.cssText = "position:fixed;left:-9999px;visibility:hidden;";
      document.body.appendChild(cCan);
      const cCtx = cCan.getContext("2d", { willReadFrequently: true });

      const fullCan = document.createElement("canvas");
      fullCan.width = lineW;
      fullCan.height = lineH;
      fullCan.style.cssText = "position:fixed;left:-9999px;visibility:hidden;";
      document.body.appendChild(fullCan);
      const fCtx = fullCan.getContext("2d", { willReadFrequently: true });

      const contours = [];
      let globalYMin = lineH;
      let globalYMax = 0;

      for (let idx = 0; idx < lineUnits.length; idx++) {
        const uObj = lineUnits[idx];
        const prevObj = idx > 0 ? lineUnits[idx - 1] : null;
        const feat = uObj.palt ? '"palt" 1, "liga" 1' : '"liga" 1';
        cCan.style.fontFeatureSettings = feat;
        fullCan.style.fontFeatureSettings = feat;
        cCtx.clearRect(0, 0, lineW, lineH);
        cCtx.fillStyle = "#000";
        cCtx.textBaseline = "alphabetic";
        cCtx.font = \`\${uObj.fontWeight} \${uObj.fontSizePx * DPR}px \${uObj.fontFamily}\`;

        // Account for leading CSS text-autospace inside Range.left when CJK follows ASCII
        const prevIsAsc = prevObj && isAsciiAlnum(prevObj.unit);
        const curIsCjk = !isAsciiAlnum(uObj.unit) && !isPunctOrSpace(uObj.unit);
        const natAdvPx = cCtx.measureText(uObj.unit).width;
        const rectWPx = (uObj.x1 - uObj.x0) * DPR;
        const lsPx = uObj.letterSpacingEm * uObj.fontSizePx * DPR;
        const autospaceShift = prevIsAsc && curIsCjk && rectWPx - lsPx > natAdvPx + 1.5 ? Math.min(uObj.fontSizePx * DPR * 0.16, rectWPx - lsPx - natAdvPx) : 0;
        const drawX = padX + (uObj.x0 - minX) * DPR + autospaceShift;

        cCtx.fillText(uObj.unit, drawX, baselineY);
        fCtx.fillStyle = "#000";
        fCtx.textBaseline = "alphabetic";
        fCtx.font = cCtx.font;
        fCtx.fillText(uObj.unit, drawX, baselineY);

        const img = cCtx.getImageData(0, 0, lineW, lineH).data;
        const leftE = new Float32Array(lineH).fill(Infinity);
        const rightE = new Float32Array(lineH).fill(-Infinity);
        let yMin = lineH, yMax = -1, inkMinX = lineW, inkMaxX = 0, inkCount = 0;
        const counters = [];

        for (let y = 0; y < lineH; y++) {
          const rOff = y * lineW * 4;
          let inInk = false, whiteRun = 0, seenInk = false;
          for (let x = 0; x < lineW; x++) {
            if (img[rOff + x * 4 + 3] > 40) {
              inkCount++;
              if (x < leftE[y]) leftE[y] = x;
              if (x > rightE[y]) rightE[y] = x;
              if (y < yMin) yMin = y;
              if (y > yMax) yMax = y;
              if (x < inkMinX) inkMinX = x;
              if (x > inkMaxX) inkMaxX = x;
              if (seenInk && !inInk && whiteRun >= 2) counters.push(whiteRun / (uObj.fontSizePx * DPR));
              inInk = true; seenInk = true; whiteRun = 0;
            } else if (seenInk) {
              inInk = false; whiteRun++;
            }
          }
        }

        let optMinX = inkMinX, optMaxX = inkMaxX, rightWallSpread = 0, leftWallSpread = 0;
        if (inkCount > 0) {
          if (yMin < globalYMin) globalYMin = yMin;
          if (yMax > globalYMax) globalYMax = yMax;
          const actL = [], actR = [];
          for (let y = yMin; y <= yMax; y++) {
            if (leftE[y] < Infinity) actL.push(leftE[y]);
            if (rightE[y] > -Infinity) actR.push(rightE[y]);
          }
          actL.sort((a, b) => a - b);
          actR.sort((a, b) => a - b);
          optMinX = actL[Math.floor(actL.length * 0.08)];
          optMaxX = actR[Math.floor(actR.length * 0.92)];
          leftWallSpread = (actL[Math.floor(actL.length * 0.80)] - actL[Math.floor(actL.length * 0.20)]) / (uObj.fontSizePx * DPR);
          rightWallSpread = (actR[Math.floor(actR.length * 0.80)] - actR[Math.floor(actR.length * 0.20)]) / (uObj.fontSizePx * DPR);
        }
        counters.sort((a, b) => a - b);
        const uEmPx = uObj.fontSizePx * DPR;
        const optW = inkCount > 0 ? Math.max(0.05, (optMaxX - optMinX) / uEmPx) : 0;
        const bboxH = inkCount > 0 ? (yMax - yMin + 1) / uEmPx : 0;
        const topAboveBase = inkCount > 0 ? (baselineY - yMin) / uEmPx : 0;
        const botBelowBase = inkCount > 0 ? Math.max(0, (yMax - baselineY) / uEmPx) : 0;
        const counterEm = counters.length ? counters[Math.floor(counters.length * 0.45)] : optW * 0.38;
        const renderedAdvEm = (rectWPx - autospaceShift) / uEmPx;

        contours.push({
          ...uObj,
          uEmPx,
          leftE,
          rightE,
          yMin,
          yMax,
          inkMinX,
          inkMaxX,
          optMinX,
          optMaxX,
          leftWallSpread,
          rightWallSpread,
          optW,
          bboxH,
          topAboveBase,
          botBelowBase,
          counterEm,
          renderedAdvEm,
          inkCount,
        });
      }

      // Measure font-intrinsic reference channels directly for the element's CJK & Latin fonts
      const sampleCjk = contours.find((c) => !isAsciiAlnum(c.unit) && !isPunctOrSpace(c.unit));
      const sampleLat = contours.find((c) => isAsciiAlnum(c.unit));

      let cjkRefGap = 0.08;
      if (sampleCjk) {
        const k1 = measureSingleGlyphMetrics("東", sampleCjk.fontWeight, sampleCjk.fontFamily, sampleCjk.palt);
        const k2 = measureSingleGlyphMetrics("国", sampleCjk.fontWeight, sampleCjk.fontFamily, sampleCjk.palt);
        if (!k1.isSpace && !k2.isSpace) cjkRefGap = ((k1.rsb + k1.lsb) + (k2.rsb + k2.lsb)) * 0.5;
      }

      let latLowerRef = 0.075, latCapRef = 0.11, latOXHeight = 0.44;
      if (sampleLat) {
        const rn = measureSingleGlyphMetrics("n", sampleLat.fontWeight, sampleLat.fontFamily, false);
        const ro = measureSingleGlyphMetrics("o", sampleLat.fontWeight, sampleLat.fontFamily, false);
        const rH = measureSingleGlyphMetrics("H", sampleLat.fontWeight, sampleLat.fontFamily, false);
        if (!rn.isSpace && !ro.isSpace) {
          latLowerRef = ((rn.rsb + rn.lsb) + (ro.rsb + ro.lsb)) * 0.5 + 0.012;
          latOXHeight = ro.topAboveBase;
        }
        if (!rH.isSpace) latCapRef = Math.max(0.095, rH.rsb + rH.lsb + 0.042);
      }

      // Evaluate EVERY adjacent non-space, non-punct same-script pair (BOTH CJK AND LATIN!)
      const pairGaps = [];
      for (let i = 0; i < contours.length - 1; i++) {
        const g1 = contours[i];
        const g2 = contours[i + 1];
        if (g1.inkCount === 0 || g2.inkCount === 0) continue;
        if (isPunctOrSpace(g1.unit) || isPunctOrSpace(g2.unit)) continue;
        const a1 = isAsciiAlnum(g1.unit);
        const a2 = isAsciiAlnum(g2.unit);
        if (a1 !== a2) continue;

        const pairEmPx = (g1.uEmPx + g2.uEmPx) * 0.5;
        const bGap = (g2.optMinX - g1.optMaxX) / pairEmPx;

        const allTop = Math.min(g1.yMin, g2.yMin);
        const allBot = Math.max(g1.yMax, g2.yMax);
        let minClearPx = Infinity;
        for (let y = allTop; y <= allBot; y++) {
          if (g1.rightE[y] !== -Infinity && g2.leftE[y] !== Infinity) {
            const dist = g2.leftE[y] - g1.rightE[y];
            if (dist < minClearPx) minClearPx = dist;
          }
        }
        const minClearEm = minClearPx === Infinity ? bGap + 0.15 : minClearPx / pairEmPx;

        let yA = Math.max(g1.yMin, g2.yMin);
        let yB = Math.min(g1.yMax, g2.yMax);
        if ((yB - yA) / pairEmPx < 0.18) {
          yA = allTop;
          yB = allBot;
        }
        let sumBand = 0, cntBand = 0;
        const capIn = 0.14 * pairEmPx;
        for (let y = yA; y <= yB; y++) {
          const r1 = g1.rightE[y] === -Infinity ? g1.optMaxX - capIn : Math.max(g1.optMaxX - capIn, g1.rightE[y]);
          const l2 = g2.leftE[y] === Infinity ? g2.optMinX + capIn : Math.min(g2.optMinX + capIn, g2.leftE[y]);
          sumBand += (l2 - r1) / pairEmPx;
          cntBand++;
        }
        const bandGap = cntBand > 0 ? sumBand / cntBand : bGap;
        const tuckScale = a1 && a2 ? 1.0 : Math.max(0, Math.min(1.0, (g1.renderedAdvEm + g2.renderedAdvEm - 1.68) / 0.28));
        const interlock = Math.max(0, Math.min(0.20, minClearEm - bGap)) * tuckScale;
        const shallowCavity = Math.max(0, bandGap - bGap) * (0.25 + 0.75 * tuckScale);
        const effGap = bGap + 0.50 * interlock + 0.18 * shallowCavity;

        const bothTallCaps =
          a1 &&
          g1.topAboveBase > latOXHeight * 1.28 &&
          g2.topAboveBase > latOXHeight * 1.28 &&
          g1.botBelowBase < 0.04 &&
          g2.botBelowBase < 0.04;

        const holeCeil = a1
          ? (bothTallCaps ? latCapRef + 0.12 : latLowerRef + 0.12) + darkOff
          : (isDisplaySize ? cjkRefGap + 0.215 : cjkRefGap + 0.275) + darkOff;

        let status = "ok";

        // Rule 1: COUNTER_FUSION (2D collision, Gestalt internal-counter inversion, or narrow-to-wide kanji wall crush)
        const cursive = a1 && isCursiveFam(g1.fontFamily);
        if (!cursive) {
          const maxCounter = Math.max(g1.counterEm, g2.counterEm);
          const cjkCounterInverted =
            !a1 &&
            interlock < 0.03 &&
            Math.min(g1.optW, g2.optW) < 0.82 &&
            maxCounter >= 0.24 &&
            bGap < 0.36 * maxCounter;
          const cjkWallCrushed =
            !a1 &&
            interlock < 0.03 &&
            g1.bboxH > 0.62 &&
            g2.bboxH > 0.62 &&
            Math.abs(g1.optW - g2.optW) > 0.25 &&
            bGap < cjkRefGap + 0.038;
          // Parallel straight vertical walls on ALL CAPS (H-I, I-M) have wallSpread < 0.06em (unlike diagonal V-E!)
          const bothVerticalWalls = g1.rightWallSpread < 0.06 && g2.leftWallSpread < 0.06;
          const latCapsClamped = bothTallCaps && bothVerticalWalls && bGap < 0.068;
          const strokeOverlap = a1 ? minClearEm < -0.024 : minClearEm < 0.015;

          if (strokeOverlap || cjkCounterInverted || cjkWallCrushed || latCapsClamped) {
            status = "clump";
            issues.push({
              type: "COUNTER_FUSION",
              pair: g1.unit + g2.unit,
              gapEm: Number(effGap.toFixed(4)),
              bGapEm: Number(bGap.toFixed(4)),
              detail: \`文字間 '\${g1.unit}\${g2.unit}' が文字内部の懐 (\${maxCounter.toFixed(2)}em) や隣接量感に対して詰まり過ぎています (外枠間隔 \${bGap.toFixed(3)}em / 最短距離 \${minClearEm.toFixed(3)}em)\`,
            });
          }
        }

        // Rule 3: GAP_HOLE (only check Latin pairs on display headings >=22px, CJK on all)
        if (status === "ok" && (!a1 || isDisplaySize) && effGap > holeCeil) {
          status = "hole";
          issues.push({
            type: "GAP_HOLE",
            pair: g1.unit + g2.unit,
            gapEm: Number(effGap.toFixed(4)),
            ceilEm: Number(holeCeil.toFixed(4)),
            detail: \`文字間 '\${g1.unit}\${g2.unit}' の知覚白面積 (\${effGap.toFixed(3)}em) がフォント基準上限 (\${holeCeil.toFixed(3)}em) を超えて白抜けしています\`,
          });
        }

        pairGaps.push({
          idx: i,
          pair: g1.unit + g2.unit,
          u1: g1.unit,
          u2: g2.unit,
          isAscii: a1,
          bothTallCaps,
          bGapEm: Number(bGap.toFixed(4)),
          gapEm: Number(effGap.toFixed(4)),
          holeCeil: Number(holeCeil.toFixed(4)),
          status,
          top1: g1.topAboveBase,
          top2: g2.topAboveBase,
          xLeftNorm: (g1.inkMaxX - padX) / totalSpanPx,
          xRightNorm: (g2.inkMinX - padX) / totalSpanPx,
        });
      }

      // Rule 2: TRIAD_ASYMMETRY (Chapter 2-6 3-Character Optical Center Test across consecutive pairs!)
      for (let p = 0; p < pairGaps.length - 1; p++) {
        const leftP = pairGaps[p];
        const rightP = pairGaps[p + 1];
        if (rightP.idx !== leftP.idx + 1) continue;
        if (leftP.isAscii !== rightP.isAscii) continue;
        if (leftP.isAscii && !isDisplaySize) continue;

        const eL = Math.max(0.02, leftP.gapEm);
        const eR = Math.max(0.02, rightP.gapEm);
        const hi = Math.max(eL, eR);
        const lo = Math.min(eL, eR);
        const diff = Math.abs(eL - eR);
        const ratio = hi / lo;

        if (hi > 0.145 && diff > 0.085 && ratio > 1.92) {
          const triadStr = leftP.u1 + leftP.u2 + rightP.u2;
          issues.push({
            type: "TRIAD_ASYMMETRY",
            triad: triadStr,
            leftGapEm: leftP.gapEm,
            rightGapEm: rightP.gapEm,
            detail: \`3文字 '\${triadStr}' の中央文字 '\${leftP.u2}' の左右白面積が非対称に偏っています (左 \${leftP.gapEm.toFixed(3)}em vs 右 \${rightP.gapEm.toFixed(3)}em・Ch 2-6違反)\`,
          });
        }
      }

      // Compute White-Gap CV across same-script groups (weighted average of CJK CV and Latin CV)
      function calcCV(vals) {
        if (vals.length < 2) return null;
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        if (mean <= 0) return 0;
        const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
        return (std / mean) * 100;
      }
      const cjkVals = pairGaps.filter((p) => !p.isAscii).map((p) => p.gapEm);
      const latCapVals = pairGaps.filter((p) => p.isAscii && p.bothTallCaps).map((p) => p.gapEm);
      const latLowVals = pairGaps.filter((p) => p.isAscii && !p.bothTallCaps).map((p) => p.gapEm);
      const groups = [cjkVals, latCapVals, latLowVals].filter((arr) => arr.length >= 2);
      let gapCV = 0;
      if (groups.length > 0) {
        const totalN = groups.reduce((s, a) => s + a.length, 0);
        const weighted = groups.reduce((s, a) => s + calcCV(a) * a.length, 0) / totalN;
        gapCV = Number(weighted.toFixed(1));
      }

      // Compute 1D Gaussian-blurred ink density ribbon across rendered line (Ch 2-8 & Ch 3-2)
      const fullImg = fCtx.getImageData(0, 0, lineW, lineH).data;
      cCan.remove();
      fullCan.remove();

      const nonEmpty = contours.filter((c) => c.inkCount > 0);
      const xStart = Math.max(0, Math.min(...nonEmpty.map((c) => c.inkMinX)));
      const xEnd = Math.min(lineW - 1, Math.max(...nonEmpty.map((c) => c.inkMaxX)));
      const spanW = Math.max(1, xEnd - xStart + 1);
      const emPx = baseFs * DPR;
      const colInk = new Float32Array(spanW);
      for (let x = xStart; x <= xEnd; x++) {
        let s = 0;
        for (let y = globalYMin; y <= globalYMax; y++) {
          s += fullImg[(y * lineW + x) * 4 + 3] / 255;
        }
        colInk[x - xStart] = s / Math.max(1, emPx);
      }

      const sigma = Math.max(4, emPx * 0.34);
      const rad = Math.ceil(sigma * 2.5);
      const blurred = new Float32Array(spanW);
      for (let i = 0; i < spanW; i++) {
        let wSum = 0, vSum = 0;
        for (let d = -rad; d <= rad; d++) {
          const idx = Math.min(spanW - 1, Math.max(0, i + d));
          const w = Math.exp(-(d * d) / (2 * sigma * sigma));
          wSum += w;
          vSum += colInk[idx] * w;
        }
        blurred[i] = vSum / wSum;
      }

      const trim = Math.floor(spanW * 0.08);
      const interior = blurred.slice(trim, Math.max(trim + 1, spanW - trim));
      const dMean = interior.reduce((a, b) => a + b, 0) / interior.length;
      const dStd = Math.sqrt(interior.reduce((a, b) => a + (b - dMean) ** 2, 0) / interior.length);
      const densityCV = dMean > 0 ? Number(((dStd / dMean) * 100).toFixed(1)) : 0;

      const curvePts = [];
      const SAMPLES = 120;
      for (let s = 0; s < SAMPLES; s++) {
        const idx = Math.min(spanW - 1, Math.floor((s / (SAMPLES - 1)) * (spanW - 1)));
        curvePts.push(Number(blurred[idx].toFixed(4)));
      }

      return {
        label,
        text: lineUnits.map((c) => c.unit).join(""),
        issues,
        gapCV,
        densityCV,
        densityMean: Number(dMean.toFixed(4)),
        waoRatio,
        pairGaps,
        densityCurve: curvePts,
        totalWidthPx: Number(((xEnd - xStart) / DPR).toFixed(1)),
      };
    }

    let report;
    let rawRes = null;
    let v2Res = null;

    if (cfg.isSpecimen) {
      rawRes = analyzeElementSpacing(document.getElementById("raw-target"), "Before (未調整デフォルト)");
      v2Res = analyzeElementSpacing(document.getElementById("v2-target"), "After (jp-editorial-engine v3.0)");
      const active = cfg.auditRaw ? rawRes : v2Res;
      report = {
        mode: "specimen",
        fontPair: { jp: cfg.jp, en: cfg.en, calibratedWao },
        before: rawRes,
        after: v2Res,
        auditedTarget: cfg.auditRaw ? "before" : "after",
        totalIssues: active.issues.length,
        issues: active.issues,
      };
    } else {
      const els = Array.from(document.querySelectorAll(cfg.selector));
      const results = els.map((el, idx) => analyzeElementSpacing(el, \`\${el.tagName.toLowerCase()}#\${idx + 1}\`));
      const allIssues = results.flatMap((r) => r.issues.map((iss) => ({ element: r.label, text: r.text.slice(0, 28), ...iss })));
      report = {
        mode: "document",
        auditedElements: results.length,
        totalIssues: allIssues.length,
        issues: allIssues,
        elements: results,
      };
      if (cfg.renderProof && results.length > 0) {
        v2Res = results[0];
      }
    }

    refCanvas.remove();

    if (cfg.renderProof) {
      const sampleText = cfg.text || (v2Res ? v2Res.text : "美しいTypographyとひらがなの呼吸");
      const rawHtmlStr = document.getElementById("raw-target")
        ? document.getElementById("raw-target").innerHTML
        : sampleText;
      const v2HtmlStr = document.getElementById("v2-target")
        ? document.getElementById("v2-target").innerHTML
        : sampleText;

      if (!rawRes) {
        const tmpRaw = document.createElement("div");
        tmpRaw.style.cssText = \`font-family: "\${cfg.en}", "\${cfg.jp}", serif; font-size: \${cfg.size}px; font-weight: \${cfg.weight}; letter-spacing: 0.045em; font-feature-settings: normal; font-kerning: none; white-space: nowrap; position: fixed; left: 0; top: 0;\`;
        tmpRaw.textContent = sampleText;
        document.body.appendChild(tmpRaw);
        rawRes = analyzeElementSpacing(tmpRaw, "Before (未調整デフォルト)");
        tmpRaw.remove();
      }

      const sheetBg = "#FFFFFF";
      const specimenPanelBg = cfg.dark ? "#13161F" : "#FAFAFA";
      const specimenFg = cfg.dark ? "#F4F4F5" : "#18181B";
      const borderCol = "#E4E4E7";
      const maxMeasuredW = Math.max(rawRes.totalWidthPx || 1, v2Res.totalWidthPx || 1);
      const displayFs = Number((cfg.size * Math.min(1.0, 556 / maxMeasuredW)).toFixed(2));

      document.body.style.cssText = "margin:0; padding:0; background:#FFFFFF; color:#18181B; width:1360px;";
      document.body.innerHTML = \`
        <style>
          .proof-wrap {
            width: 1360px;
            padding: 40px 48px 44px 48px;
            background: \${sheetBg};
            font-family: "AxisStd-Regular", "Hiragino Sans", "Noto Sans JP", sans-serif;
            box-sizing: border-box;
          }
          .proof-header {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            padding-bottom: 16px;
            border-bottom: 2px solid #16325C;
            margin-bottom: 22px;
          }
          .proof-title {
            font-size: 21px;
            font-weight: 700;
            color: #18181B;
            letter-spacing: 0.01em;
            margin: 0 0 4px 0;
          }
          .proof-sub {
            font-size: 12.5px;
            color: #52525B;
            margin: 0;
          }
          .proof-meta {
            text-align: right;
            font-size: 12px;
            color: #52525B;
            line-height: 1.55;
          }
          .col-headers {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 28px;
            margin-bottom: 14px;
          }
          .col-head-before {
            padding: 8px 14px;
            border-left: 3.5px solid #C42B2B;
            background: #FEF2F2;
            font-size: 13px;
            font-weight: 600;
            color: #991B1B;
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .col-head-after {
            padding: 8px 14px;
            border-left: 3.5px solid #16325C;
            background: #F0F4FA;
            font-size: 13px;
            font-weight: 600;
            color: #16325C;
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .stage-block {
            border-top: 1px solid \${borderCol};
            padding: 15px 0 18px 0;
          }
          .stage-label-row {
            display: flex;
            align-items: baseline;
            gap: 12px;
            margin-bottom: 10px;
          }
          .stage-name {
            font-size: 13.5px;
            font-weight: 700;
            color: #16325C;
          }
          .stage-desc {
            font-size: 12px;
            color: #71717A;
          }
          .stage-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 28px;
          }
          .specimen-box {
            background: \${specimenPanelBg};
            color: \${specimenFg};
            border: 1px solid \${cfg.dark ? "#27272A" : "#E4E4E7"};
            padding: 20px 24px;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 82px;
            overflow: hidden;
          }
          .render-raw {
            font-family: "\${cfg.en}", "\${cfg.jp}", serif;
            font-size: \${displayFs}px;
            font-weight: \${cfg.weight};
            line-height: 1.35;
            letter-spacing: 0.045em;
            font-feature-settings: normal;
            font-kerning: none;
            text-autospace: no-autospace;
            white-space: nowrap;
          }
          .render-v2 {
            font-family: "\${cfg.jp}", serif;
            font-size: \${displayFs}px;
            font-weight: \${cfg.weight};
            line-height: 1.35;
            white-space: nowrap;
          }
          .render-v2 .ed-latin,
          .render-v2 .ed-latin-optical,
          .render-v2 .ed-caps,
          .render-v2 .ed-caps-optical {
            font-family: "\${cfg.en}", "\${cfg.jp}", serif;
          }
          .blur-filter {
            filter: blur(3.5px);
            opacity: 0.92;
          }
          .flip-180 {
            transform: rotate(180deg);
          }
          .heatmap-box {
            background: #FAFAFA;
            border: 1px solid #E4E4E7;
            padding: 14px 18px 12px 18px;
          }
          .metrics-strip {
            display: flex;
            justify-content: space-between;
            font-size: 11.5px;
            color: #3F3F46;
            margin-top: 8px;
            padding-top: 7px;
            border-top: 1px dashed #D4D4D8;
          }
          .badge-bad { color: #C42B2B; font-weight: 700; }
          .badge-good { color: #16325C; font-weight: 700; }
        </style>
        <div id="proof-sheet" class="proof-wrap">
          <div class="proof-header">
            <div>
              <h1 class="proof-title">レタースペーシング客観視・4段比較校正シート（2Dピクセル輪郭光学解）</h1>
              <p class="proof-sub">和欧共通の実ピクセル輪郭計測・懐との逆転防止・3文字左右対称連立解の定量検証</p>
            </div>
            <div class="proof-meta">
              <div>和文: <strong>\${cfg.jp}</strong> ／ 欧文: <strong>\${cfg.en}</strong></div>
              <div>サイズ: \${cfg.size}px (weight \${cfg.weight}) ／ トーン: \${cfg.tone}\${cfg.dark ? " ／ 光滲補正 ON" : ""}\${calibratedWao ? \` ／ 和欧自動較正: \${calibratedWao.sizeAdjustPct}\` : ""}</div>
            </div>
          </div>

          <div class="col-headers">
            <div class="col-head-before">
              <span>未調整デフォルト（ベタ組み・ペアカーニング未適用）</span>
              <span>検出課題: \${rawRes.issues.length} 件</span>
            </div>
            <div class="col-head-after">
              <span>jp-editorial-engine v3.0（実ピクセル輪郭3文字連立解＋和欧較正）</span>
              <span>検出課題: \${v2Res.issues.length} 件</span>
            </div>
          </div>

          <div class="stage-block">
            <div class="stage-label-row">
              <span class="stage-name">通常表示</span>
              <span class="stage-desc">実寸レンダリング比較（和文・欧文双方のペア調整、合字保持、かな・漢字間のパーソナルスペース均衡）</span>
            </div>
            <div class="stage-grid">
              <div class="specimen-box"><div id="p1-raw" class="render-raw">\${rawHtmlStr}</div></div>
              <div class="specimen-box"><div id="p1-v2" class="ed-heading render-v2 \${cfg.dark ? "ed-on-dark" : ""}" data-ed-tone="\${cfg.tone}">\${v2HtmlStr}</div></div>
            </div>
          </div>

          <div class="stage-block">
            <div class="stage-label-row">
              <span class="stage-name">ブラー黒み検査</span>
              <span class="stage-desc">文字列を「模様（グレーの帯）」として観察 — 白抜けや黒ダマが消え、滑らかな濃淡帯に揃うかを確認</span>
            </div>
            <div class="stage-grid">
              <div class="specimen-box"><div class="render-raw blur-filter">\${rawHtmlStr}</div></div>
              <div class="specimen-box"><div class="ed-heading render-v2 \${cfg.dark ? "ed-on-dark" : ""} blur-filter" data-ed-tone="\${cfg.tone}">\${v2HtmlStr}</div></div>
            </div>
          </div>

          <div class="stage-block">
            <div class="stage-label-row">
              <span class="stage-name">180°反転検査</span>
              <span class="stage-desc">上下逆転により意味のバイアスを遮断し、3文字ごとの左右白面積バランスと重心を客観視</span>
            </div>
            <div class="stage-grid">
              <div class="specimen-box"><div class="render-raw flip-180">\${rawHtmlStr}</div></div>
              <div class="specimen-box"><div class="ed-heading render-v2 \${cfg.dark ? "ed-on-dark" : ""} flip-180" data-ed-tone="\${cfg.tone}">\${v2HtmlStr}</div></div>
            </div>
          </div>

          <div class="stage-block" style="padding-bottom: 0;">
            <div class="stage-label-row">
              <span class="stage-name">和欧共通・白面積ヒートマップ＆黒み濃度波形</span>
              <span class="stage-desc">隣接ペアの知覚白面積（朱色＝白抜け／詰まり異常、紺色＝適正均衡）とガウシアン黒み濃度曲線 D(x)</span>
            </div>
            <div class="stage-grid">
              <div class="heatmap-box">
                <canvas id="cv-raw" width="584" height="128" style="width:584px;height:128px;display:block;"></canvas>
                <div class="metrics-strip">
                  <span>知覚白面積 CV: <span class="badge-bad">\${rawRes.gapCV.toFixed(1)}%</span></span>
                  <span>黒み波形 CV: <span class="badge-bad">\${rawRes.densityCV.toFixed(1)}%</span></span>
                  <span>和欧光学高比: <span class="\${rawRes.waoRatio && (rawRes.waoRatio < 0.605 || rawRes.waoRatio > 0.718) ? "badge-bad" : ""}">\${rawRes.waoRatio ?? "-"}</span></span>
                </div>
              </div>
              <div class="heatmap-box">
                <canvas id="cv-v2" width="584" height="128" style="width:584px;height:128px;display:block;"></canvas>
                <div class="metrics-strip">
                  <span>知覚白面積 CV: <span class="badge-good">\${v2Res.gapCV.toFixed(1)}%</span></span>
                  <span>黒み波形 CV: <span class="badge-good">\${v2Res.densityCV.toFixed(1)}%</span></span>
                  <span>和欧光学高比: <span class="badge-good">\${v2Res.waoRatio ?? "-"}</span></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      \`;

      function drawHeatmapAndWave(canvasId, domSourceId, analysis, isAfter) {
        const cv = document.getElementById(canvasId);
        const srcEl = document.getElementById(domSourceId);
        if (!cv || !srcEl) return;
        const W = 584, H = 128, DPR = 2;
        cv.width = W * DPR;
        cv.height = H * DPR;
        const ctx = cv.getContext("2d");
        ctx.scale(DPR, DPR);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, W, H);

        const chs = extractRenderedUnits(srcEl);
        if (chs.length === 0) return;
        const minX = Math.min(...chs.map((c) => c.x0));
        const maxX = Math.max(...chs.map((c) => c.x1));
        const natW = Math.max(1, maxX - minX);
        const fitScale = Math.min(1.0, (W - 36) / natW);
        const startX = (W - natW * fitScale) * 0.5;
        const glyphBaseY = 48;
        const renderedSpanW = natW * fitScale;

        // 1. Shade BOTH CJK and Latin inter-glyph gap bands!
        for (const g of analysis.pairGaps) {
          const gx0 = startX + Math.max(0, g.xLeftNorm) * renderedSpanW;
          const gx1 = startX + Math.max(g.xLeftNorm + 0.004, g.xRightNorm) * renderedSpanW;
          const isBad = g.status !== "ok";
          ctx.fillStyle = isBad
            ? "rgba(196, 43, 43, 0.24)"
            : isAfter
            ? "rgba(22, 50, 92, 0.09)"
            : "rgba(161, 161, 170, 0.14)";
          ctx.fillRect(gx0, 12, Math.max(2, gx1 - gx0), 46);
          if (isBad) {
            ctx.fillStyle = "#C42B2B";
            ctx.fillRect(gx0, 56, Math.max(2, gx1 - gx0), 2.5);
          }
        }

        // 2. Render units in crisp ink with active palt/liga features
        ctx.fillStyle = "#18181B";
        ctx.textBaseline = "alphabetic";
        for (const c of chs) {
          cv.style.fontFeatureSettings = c.palt ? '"palt" 1, "liga" 1' : '"liga" 1';
          ctx.font = \`\${c.fontWeight} \${c.fontSizePx * fitScale}px \${c.fontFamily}\`;
          ctx.fillText(c.unit, startX + (c.x0 - minX) * fitScale, glyphBaseY);
        }

        // 3. Plot 1D Gaussian Ink-Density Waveform
        const plotTop = 72, plotBot = 116, plotH = plotBot - plotTop;
        ctx.strokeStyle = "#E4E4E7";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(14, 66);
        ctx.lineTo(W - 14, 66);
        ctx.stroke();

        const curve = analysis.densityCurve || [];
        if (curve.length >= 2) {
          const maxVal = Math.max(0.45, ...curve) * 1.12;
          const meanY = plotBot - (analysis.densityMean / maxVal) * plotH;

          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = "#A1A1AA";
          ctx.beginPath();
          ctx.moveTo(startX, meanY);
          ctx.lineTo(startX + renderedSpanW, meanY);
          ctx.stroke();
          ctx.restore();

          const strokeCol = isAfter ? "#16325C" : "#C42B2B";
          const fillCol = isAfter ? "rgba(22, 50, 92, 0.12)" : "rgba(196, 43, 43, 0.12)";
          ctx.beginPath();
          for (let i = 0; i < curve.length; i++) {
            const px = startX + (i / (curve.length - 1)) * renderedSpanW;
            const py = plotBot - (curve[i] / maxVal) * plotH;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          ctx.lineTo(startX + renderedSpanW, plotBot);
          ctx.lineTo(startX, plotBot);
          ctx.closePath();
          ctx.fillStyle = fillCol;
          ctx.fill();
        }
      }

      drawHeatmapAndWave("cv-raw", "p1-raw", rawRes, false);
      drawHeatmapAndWave("cv-v2", "p1-v2", v2Res, true);

      const sheetRect = document.getElementById("proof-sheet").getBoundingClientRect();
      report.proofClip = { x: 0, y: 0, width: Math.ceil(sheetRect.width), height: Math.ceil(sheetRect.height), scale: 1 };
    }

    return report;
  })()`;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (!opts.target && !opts.text) {
    opts.text = "美しいTypographyとひらがなの呼吸";
  }

  const isSpecimen = !opts.target;
  const chromeBin = findChrome();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-ed-spacing-"));

  let targetUrl = opts.target;
  if (isSpecimen) {
    const webCss = fs.readFileSync(path.join(REPO_ROOT, "assets", "editorial-web.css"), "utf8");
    const htmlPath = path.join(tmpDir, "specimen.html");
    fs.writeFileSync(htmlPath, buildSpecimenHtml(opts, webCss), "utf8");
    targetUrl = pathToFileURL(htmlPath).href;
  } else if (!/^https?:\/\//i.test(opts.target) && !/^file:\/\//i.test(opts.target)) {
    targetUrl = pathToFileURL(path.resolve(opts.target)).href;
  }

  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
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
    const page = targetInfos.find((t) => t.type === "page");
    const { sessionId } = await call("Target.attachToTarget", { targetId: page.targetId, flatten: true });

    await call("Page.enable", {}, sessionId);
    await call(
      "Emulation.setDeviceMetricsOverride",
      { width: 1360, height: 1200, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    await call("Page.navigate", { url: targetUrl }, sessionId);
    await new Promise((r) => setTimeout(r, 350));

    const evalRes = await call(
      "Runtime.evaluate",
      {
        expression: makeBrowserAuditScript({
          isSpecimen,
          text: opts.text,
          jp: opts.jp,
          en: opts.en,
          size: opts.size,
          weight: opts.weight,
          tone: opts.tone,
          dark: opts.dark,
          selector: opts.selector,
          renderProof: Boolean(opts.proof),
          auditRaw: opts.auditRaw,
          optModuleUrl: pathToFileURL(path.join(REPO_ROOT, "web", "optical-kerning.mjs")).href,
          waoModuleUrl: pathToFileURL(path.join(REPO_ROOT, "web", "wao-calibrate.mjs")).href,
        }),
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId
    );

    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text);
    }

    const report = evalRes.result.value;

    if (opts.proof && report.proofClip) {
      await call(
        "Emulation.setDeviceMetricsOverride",
        {
          width: report.proofClip.width,
          height: report.proofClip.height,
          deviceScaleFactor: 2,
          mobile: false,
        },
        sessionId
      );
      await new Promise((r) => setTimeout(r, 120));
      const shot = await call(
        "Page.captureScreenshot",
        { format: "png", clip: report.proofClip, captureBeyondViewport: true },
        sessionId
      );
      const outProof = path.resolve(opts.proof);
      fs.mkdirSync(path.dirname(outProof), { recursive: true });
      fs.writeFileSync(outProof, Buffer.from(shot.data, "base64"));
      report.proofPath = outProof;
    }

    ws.close();

    if (opts.json) {
      const compact = { ...report };
      delete compact.proofClip;
      console.log(JSON.stringify(compact, null, 2));
    } else if (report.mode === "specimen") {
      console.log(`=== 2D Pixel-Physics Optical Spacing Audit (v3.0) ===`);
      console.log(`Specimen : "${report.after.text}"`);
      console.log(
        `Fonts    : JP="${opts.jp}" / EN="${opts.en}"${
          report.fontPair.calibratedWao
            ? ` (auto-calibrated scale=${report.fontPair.calibratedWao.sizeAdjustPct}, shift=${report.fontPair.calibratedWao.baselineShiftEm}em)`
            : ""
        }`
      );
      console.log(
        `Before   : ${report.before.issues.length} issues | Perceived-Gap CV=${report.before.gapCV}% | Gray-Ribbon CV=${report.before.densityCV}% | Wao Ratio=${report.before.waoRatio ?? "-"}`
      );
      for (const iss of report.before.issues) {
        console.log(`  - [Before/${iss.type}] ${iss.detail}`);
      }
      console.log(
        `After    : ${report.after.issues.length} issues | Perceived-Gap CV=${report.after.gapCV}% | Gray-Ribbon CV=${report.after.densityCV}% | Wao Ratio=${report.after.waoRatio ?? "-"}`
      );
      for (const iss of report.after.issues) {
        console.log(`  - [After/${iss.type}] ${iss.detail}`);
      }
      if (report.proofPath) {
        console.log(`Proof PNG: ${report.proofPath}`);
      }
    } else {
      console.log(`=== Document 2D Optical Spacing Audit (${report.auditedElements} elements) ===`);
      if (report.totalIssues === 0) {
        console.log(`CLEAN: 0 spacing / Wao-konshoku issues detected.`);
      } else {
        for (const iss of report.issues) {
          console.log(`  [${iss.type}] ${iss.element} "${iss.text}": ${iss.detail}`);
        }
      }
      if (report.proofPath) {
        console.log(`Proof PNG: ${report.proofPath}`);
      }
    }

    process.exitCode = report.totalIssues > 0 ? 1 : 0;
  } finally {
    proc.kill("SIGKILL");
    await new Promise((r) => {
      proc.once("exit", r);
      setTimeout(r, 300);
    });
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 60 });
    } catch {}
  }
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exit(1);
});
