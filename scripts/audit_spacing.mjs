#!/usr/bin/env node
/**
 * audit_spacing.mjs — Optical Letter-Spacing, Gray-Value Uniformity & 4-Stage Proofing Sheet CLI (v2.0)
 *
 * Implements Chapters 1–6 numerical auditing and designer objective proofing (`Ch 2-8` & `Ch 3-2`):
 *   1. Numerical DOM + Canvas Scanline Auditor (`exit 0` clean / `exit 1` issues):
 *      - `GAP_HOLE`:                Excessive white-area void between sparse kana / small-kana pairs
 *      - `INK_CLUMP`:               Glyph collision or severe counter crush (`W_gap < 0.022em`)
 *      - `WAO_MISMATCH`:            Latin optical height (`0.45*Cap + 0.55*x`) out of harmony with JP ideographic face
 *      - `LOWERCASE_TRACKING_LEAK`: Non-zero tracking leaked onto lowercase English words (`Ch 4-2` & `Ch 6-5`)
 *   2. `--proof <out.png>` 4-Stage Visual Proofing Sheet (`@2x` Retina PNG, pure `#FFFFFF` editorial layout):
 *      - 通常表示（実寸レンダリング比較）
 *      - ブラー黒み検査（目を細めた濃淡グレーリボン比較）
 *      - 180°反転検査（意味を消した造形重心・間隔バランス確認）
 *      - 文字間白面積ヒートマップ＆1次元黒み濃度波形（CV%改善値の定量可視化）
 *
 * Usage:
 *   node scripts/audit_spacing.mjs http://localhost:3000
 *   node scripts/audit_spacing.mjs page.html --proof spacing-proof.png
 *   node scripts/audit_spacing.mjs --text "美しいTypographyとひらがなの呼吸" --jp "A P-OTF A1 Mincho StdN" --en "Adobe Garamond Pro" --proof proof.png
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
    size: 40,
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
    else if (a === "--size" && argv[i + 1]) opts.size = parseFloat(argv[++i]) || 40;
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
  letter-spacing: 0.045em; /* Typical naive uniform CSS tracking put on Japanese headings */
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

// In-browser audit & 4-stage proof renderer expression
function makeBrowserAuditScript(config) {
  return `(async () => {
    await document.fonts.ready;

    const cfg = ${JSON.stringify(config)};

    // 1. Auto-calibrate Wao CSS custom properties when in specimen mode (or when jp/en explicitly specified)
    function measureInkV(ctx, w, h, baselineY, S, text, fontSpec) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#000";
      ctx.textBaseline = "alphabetic";
      ctx.font = fontSpec;
      ctx.fillText(text, 24, baselineY);
      const data = ctx.getImageData(0, 0, w, h).data;
      let yMin = h, yMax = -1;
      for (let y = 0; y < h; y++) {
        const row = y * w * 4;
        for (let x = 0; x < w; x++) {
          if (data[row + x * 4 + 3] > 32) {
            if (y < yMin) yMin = y;
            if (y > yMax) yMax = y;
          }
        }
      }
      if (yMax < yMin) return null;
      return { topEm: (baselineY - yMin) / S, bottomEm: (baselineY - yMax) / S, heightEm: (yMax - yMin + 1) / S };
    }

    const calCanvas = document.createElement("canvas");
    const S_CAL = 120;
    calCanvas.width = S_CAL * 5;
    calCanvas.height = S_CAL * 2;
    const calCtx = calCanvas.getContext("2d", { willReadFrequently: true });

    let calibratedWao = null;
    if (cfg.isSpecimen && calCtx) {
      const base = Math.round(S_CAL * 1.3);
      const jpM = measureInkV(calCtx, calCanvas.width, calCanvas.height, base, S_CAL, "国永東", \`\${cfg.weight} \${S_CAL}px "\${cfg.jp}", serif\`);
      const capM = measureInkV(calCtx, calCanvas.width, calCanvas.height, base, S_CAL, "H", \`\${cfg.weight} \${S_CAL}px "\${cfg.en}", serif\`);
      const xM = measureInkV(calCtx, calCanvas.width, calCanvas.height, base, S_CAL, "x", \`\${cfg.weight} \${S_CAL}px "\${cfg.en}", serif\`);
      if (jpM && capM && xM) {
        const isSerif = /mincho|明朝|serif|garamond|caslon|baskerville|times/i.test(cfg.jp + " " + cfg.en);
        const targetRatio = isSerif ? 0.642 : 0.662;
        const optLat = 0.45 * capM.heightEm + 0.55 * xM.heightEm;
        const scale = Math.max(0.86, Math.min(1.18, (targetRatio * jpM.heightEm) / Math.max(0.25, optLat)));
        const jpCenter = jpM.bottomEm + jpM.heightEm * 0.5;
        const latCenter = (capM.topEm * scale) * 0.5;
        const shift = Math.max(-0.08, Math.min(0.08, (jpCenter - latCenter) * 0.35));
        document.documentElement.style.setProperty("--ed-latin-scale", scale.toFixed(4));
        document.documentElement.style.setProperty("--ed-latin-shift", \`\${shift.toFixed(4)}em\`);
        document.documentElement.style.setProperty("--ed-caps-scale", (scale * 0.955).toFixed(4));
        calibratedWao = { scale: Number(scale.toFixed(4)), shiftEm: Number(shift.toFixed(4)), jpFaceEm: Number(jpM.heightEm.toFixed(4)), capEm: Number(capM.heightEm.toFixed(4)), xEm: Number(xM.heightEm.toFixed(4)) };
      }

      // Also apply Tier-B real-font Canvas contour refinement on #v2-target CJK spans!
      const v2El = document.getElementById("v2-target");
      if (v2El) {
        // Trigger reflow after CSS variable update
        v2El.getBoundingClientRect();
      }
    }

    // Helper: classify character
    const SMALL_KANA = new Set("ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ".split(""));
    function charKind(ch) {
      const cp = ch.codePointAt(0) || 0;
      if (/\\s/.test(ch)) return "space";
      if ("「『（【〔〈《([“‘」』）】〕〉》)]”’。、．，・：；！？!?".includes(ch)) return "punct";
      if (SMALL_KANA.has(ch)) return "small_kana";
      if (ch === "ー" || ch === "〜") return "chouon";
      if (cp >= 0x41 && cp <= 0x5a) return "latin_upper";
      if (cp >= 0x61 && cp <= 0x7a) return "latin_lower";
      if (cp >= 0x30 && cp <= 0x39) return "digit";
      if (cp >= 0x3041 && cp <= 0x3096) return "hiragana";
      if (cp >= 0x30a1 && cp <= 0x30fa) return "katakana";
      if ((cp >= 0x4e00 && cp <= 0x9fff) || ch === "々") return "kanji";
      return "other";
    }

    function isCjkBodyKind(k) {
      return k === "kanji" || k === "hiragana" || k === "katakana" || k === "small_kana" || k === "chouon";
    }

    // Extract exact rendered grapheme positions inside an element (preferring aria-hidden visual layer, skipping .ed-sr-only)
    const _gSeg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;
    function extractRenderedChars(el) {
      const ariaHiddenRoot = el.querySelector('[aria-hidden="true"]');
      const walkRoot = ariaHiddenRoot || el;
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
        const graphemes = _gSeg ? Array.from(_gSeg.segment(str), (s) => s.segment) : Array.from(str);
        let u16 = 0;
        for (const ch of graphemes) {
          const len16 = ch.length;
          if (!/[\\u200b\\u2060\\r\\n]/.test(ch)) {
            const r = document.createRange();
            r.setStart(tNode, u16);
            r.setEnd(tNode, u16 + len16);
            const rect = r.getBoundingClientRect();
            if (rect.width > 0 || rect.height > 0) {
              const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
              const fsPx = parseFloat(cs.fontSize) || 16;
              items.push({
                char: ch,
                kind: charKind(ch),
                x0: rect.left,
                x1: rect.right,
                y0: rect.top,
                y1: rect.bottom,
                fontSizePx: fsPx,
                fontWeight: cs.fontWeight,
                fontFamily: cs.fontFamily,
                letterSpacingEm: lsPx / fsPx,
                palt: cs.fontFeatureSettings.includes("palt"),
              });
            }
          }
          u16 += len16;
        }
      }
      return items;
    }

    // Reconstruct first visual line of an element onto a 2x offscreen canvas & compute white-area gaps + 1D Gaussian density
    function analyzeElementSpacing(el, label) {
      const issues = [];
      const chars = extractRenderedChars(el);
      if (chars.length < 2) {
        return { label, text: el.textContent?.trim() || "", issues, gapCV: 0, densityCV: 0, pairGaps: [], densityCurve: [] };
      }

      const rootCs = getComputedStyle(el);
      const baseFs = parseFloat(rootCs.fontSize) || 28;

      // 1. Check LOWERCASE_TRACKING_LEAK across text runs
      let runLower = "";
      let runMaxLeakEm = 0;
      for (const c of chars) {
        if (c.kind === "latin_lower") {
          runLower += c.char;
          if (Math.abs(c.letterSpacingEm) > Math.abs(runMaxLeakEm)) runMaxLeakEm = c.letterSpacingEm;
        } else {
          if (runLower.length >= 3 && Math.abs(runMaxLeakEm) > 0.018) {
            issues.push({
              type: "LOWERCASE_TRACKING_LEAK",
              word: runLower,
              trackingEm: Number(runMaxLeakEm.toFixed(4)),
              detail: \`欧文小文字 '\${runLower}' にトラッキング (\${runMaxLeakEm > 0 ? "+" : ""}\${runMaxLeakEm.toFixed(3)}em) が漏出しています（Ch 4-2 / 6-5違反）\`,
            });
          }
          runLower = "";
          runMaxLeakEm = 0;
        }
      }
      if (runLower.length >= 3 && Math.abs(runMaxLeakEm) > 0.018) {
        issues.push({
          type: "LOWERCASE_TRACKING_LEAK",
          word: runLower,
          trackingEm: Number(runMaxLeakEm.toFixed(4)),
          detail: \`欧文小文字 '\${runLower}' にトラッキング (\${runMaxLeakEm > 0 ? "+" : ""}\${runMaxLeakEm.toFixed(3)}em) が漏出しています（Ch 4-2 / 6-5違反）\`,
        });
      }

      // 2. Check WAO_MISMATCH if element contains both CJK and Latin letters
      const jpChar = chars.find((c) => c.kind === "kanji" || c.kind === "hiragana");
      const latChar = chars.find((c) => c.kind === "latin_lower") || chars.find((c) => c.kind === "latin_upper");
      let waoRatio = null;
      if (jpChar && latChar && calCtx) {
        const baseY = Math.round(S_CAL * 1.3);
        const scaleRatio = latChar.fontSizePx / jpChar.fontSizePx;
        const jpM = measureInkV(calCtx, calCanvas.width, calCanvas.height, baseY, S_CAL, "国永東", \`\${jpChar.fontWeight} \${S_CAL}px \${jpChar.fontFamily}\`);
        const capM = measureInkV(calCtx, calCanvas.width, calCanvas.height, baseY, S_CAL, "H", \`\${latChar.fontWeight} \${S_CAL * scaleRatio}px \${latChar.fontFamily}\`);
        const xM = measureInkV(calCtx, calCanvas.width, calCanvas.height, baseY, S_CAL, "x", \`\${latChar.fontWeight} \${S_CAL * scaleRatio}px \${latChar.fontFamily}\`);
        if (jpM && capM && xM) {
          waoRatio = Number(((0.45 * capM.heightEm + 0.55 * xM.heightEm) / jpM.heightEm).toFixed(4));
          if (waoRatio < 0.605 || waoRatio > 0.718) {
            issues.push({
              type: "WAO_MISMATCH",
              opticalRatio: waoRatio,
              detail: \`和欧の光学サイズ比 (\${waoRatio}) が調和域 [0.605, 0.718] を外れています（Ch 6-2: calibrate_fonts.mjs で要較正）\`,
            });
          }
        }
      }

      // 3. Filter first visual line for scanline inter-glyph white-area & 1D Gaussian ink density
      const firstMidY = (chars[0].y0 + chars[0].y1) * 0.5;
      const lineChars = chars.filter((c) => Math.abs((c.y0 + c.y1) * 0.5 - firstMidY) < baseFs * 0.55);
      if (lineChars.length < 3) {
        return { label, text: lineChars.map((c) => c.char).join(""), issues, gapCV: 0, densityCV: 0, waoRatio, pairGaps: [], densityCurve: [] };
      }

      const DPR = 2;
      const padX = Math.ceil(baseFs * 0.8) * DPR;
      const padY = Math.ceil(baseFs * 0.6) * DPR;
      const minX = Math.min(...lineChars.map((c) => c.x0));
      const maxX = Math.max(...lineChars.map((c) => c.x1));
      const lineW = Math.max(40, Math.ceil((maxX - minX) * DPR) + padX * 2);
      const lineH = Math.ceil(baseFs * 2.0 * DPR) + padY * 2;
      const baselineY = Math.round(padY + baseFs * 1.15 * DPR);

      // Measure each character's own ink contour at its exact rendered x0 on a scratch canvas
      const cCan = document.createElement("canvas");
      cCan.width = lineW;
      cCan.height = lineH;
      cCan.style.position = "fixed";
      cCan.style.left = "-9999px";
      cCan.style.visibility = "hidden";
      document.body.appendChild(cCan);
      const cCtx = cCan.getContext("2d", { willReadFrequently: true });

      const fullCan = document.createElement("canvas");
      fullCan.width = lineW;
      fullCan.height = lineH;
      fullCan.style.position = "fixed";
      fullCan.style.left = "-9999px";
      fullCan.style.visibility = "hidden";
      document.body.appendChild(fullCan);
      const fCtx = fullCan.getContext("2d", { willReadFrequently: true });

      const charContours = [];
      let globalYMin = lineH;
      let globalYMax = 0;

      for (let cIdx = 0; cIdx < lineChars.length; cIdx++) {
        const chObj = lineChars[cIdx];
        const prevObj = cIdx > 0 ? lineChars[cIdx - 1] : null;
        cCan.style.fontFeatureSettings = chObj.palt ? '"palt" 1, "kern" 1' : "normal";
        fullCan.style.fontFeatureSettings = chObj.palt ? '"palt" 1, "kern" 1' : "normal";
        cCtx.clearRect(0, 0, lineW, lineH);
        cCtx.fillStyle = "#000";
        cCtx.textBaseline = "alphabetic";
        cCtx.font = \`\${chObj.fontWeight} \${chObj.fontSizePx * DPR}px \${chObj.fontFamily}\`;
        // When Chrome inserts CSS text-autospace before a CJK char right after Latin, Range.left includes that leading cushion!
        const prevIsLat = prevObj && (prevObj.kind === "latin_lower" || prevObj.kind === "latin_upper" || prevObj.kind === "digit");
        const glyphAdv = cCtx.measureText(chObj.char).width;
        const rectW = (chObj.x1 - chObj.x0) * DPR;
        const autospaceShift = prevIsLat && isCjkBodyKind(chObj.kind) && rectW > glyphAdv + 1 ? rectW - glyphAdv : 0;
        const drawX = padX + (chObj.x0 - minX) * DPR + autospaceShift;
        cCtx.fillText(chObj.char, drawX, baselineY);
        fCtx.fillStyle = "#000";
        fCtx.textBaseline = "alphabetic";
        fCtx.font = cCtx.font;
        fCtx.fillText(chObj.char, drawX, baselineY);

        const img = cCtx.getImageData(0, 0, lineW, lineH).data;
        const leftE = new Float32Array(lineH).fill(Infinity);
        const rightE = new Float32Array(lineH).fill(-Infinity);
        let yMin = lineH, yMax = 0, inkMinX = lineW, inkMaxX = 0, inkCount = 0;
        for (let y = 0; y < lineH; y++) {
          const rOff = y * lineW * 4;
          for (let x = 0; x < lineW; x++) {
            if (img[rOff + x * 4 + 3] > 32) {
              inkCount++;
              if (x < leftE[y]) leftE[y] = x;
              if (x > rightE[y]) rightE[y] = x;
              if (y < yMin) yMin = y;
              if (y > yMax) yMax = y;
              if (x < inkMinX) inkMinX = x;
              if (x > inkMaxX) inkMaxX = x;
            }
          }
        }
        if (inkCount > 0) {
          if (yMin < globalYMin) globalYMin = yMin;
          if (yMax > globalYMax) globalYMax = yMax;
        }
        charContours.push({ ...chObj, leftE, rightE, yMin, yMax, inkMinX, inkMaxX, inkCount, drawX });
      }

      // Compute pairwise inter-glyph optical white gap via Ch 2-3 "Taut Optical Membrane" (視覚的な端)
      const emPx = baseFs * DPR;
      const maxRecess = emPx * 0.13; // Max inward cavity depth perceived as inter-letter space ("ラップを張る感覚")
      const envRad = Math.max(2, Math.round(emPx * 0.16));
      const totalSpanPx = Math.max(1, (maxX - minX) * DPR);
      const pairGaps = [];

      function buildOpticalEdge(contour, side) {
        const clamped = new Float32Array(lineH);
        for (let y = 0; y < lineH; y++) {
          if (side === "right") {
            const raw = contour.rightE[y] === -Infinity ? contour.inkMaxX - maxRecess : contour.rightE[y];
            clamped[y] = Math.max(contour.inkMaxX - maxRecess, raw);
          } else {
            const raw = contour.leftE[y] === Infinity ? contour.inkMinX + maxRecess : contour.leftE[y];
            clamped[y] = Math.min(contour.inkMinX + maxRecess, raw);
          }
        }
        const env = new Float32Array(lineH);
        for (let y = 0; y < lineH; y++) {
          if (side === "right") {
            let best = clamped[y];
            for (let dy = -envRad; dy <= envRad; dy++) {
              const yy = Math.min(lineH - 1, Math.max(0, y + dy));
              const cand = clamped[yy] - Math.abs(dy) * 0.45;
              if (cand > best) best = cand;
            }
            env[y] = best;
          } else {
            let best = clamped[y];
            for (let dy = -envRad; dy <= envRad; dy++) {
              const yy = Math.min(lineH - 1, Math.max(0, y + dy));
              const cand = clamped[yy] + Math.abs(dy) * 0.45;
              if (cand < best) best = cand;
            }
            env[y] = best;
          }
        }
        return env;
      }

      const rightMembranes = charContours.map((c) => buildOpticalEdge(c, "right"));
      const leftMembranes = charContours.map((c) => buildOpticalEdge(c, "left"));

      for (let i = 0; i < charContours.length - 1; i++) {
        const g1 = charContours[i];
        const g2 = charContours[i + 1];
        if (g1.inkCount === 0 || g2.inkCount === 0) continue;
        const top = Math.max(0, Math.min(g1.yMin, g2.yMin));
        const bot = Math.min(lineH - 1, Math.max(g1.yMax, g2.yMax));
        const rMem = rightMembranes[i];
        const lMem = leftMembranes[i + 1];
        let sumDist = 0, rows = 0, minRowDist = Infinity;
        for (let y = top; y <= bot; y++) {
          const hasBoth = g1.rightE[y] !== -Infinity && g2.leftE[y] !== Infinity;
          if (hasBoth) {
            const rowDist = g2.leftE[y] - g1.rightE[y];
            if (rowDist < minRowDist) minRowDist = rowDist;
          }
          sumDist += lMem[y] - rMem[y];
          rows++;
        }
        const gapEm = rows > 0 ? sumDist / rows / emPx : 0.15;
        const minRowDistEm = minRowDist === Infinity ? gapEm : minRowDist / emPx;
        pairGaps.push({
          pair: g1.char + g2.char,
          k1: g1.kind,
          k2: g2.kind,
          gapEm: Number(gapEm.toFixed(4)),
          minRowDistEm: Number(minRowDistEm.toFixed(4)),
          xLeftNorm: (g1.inkMaxX - padX) / totalSpanPx,
          xRightNorm: (g2.inkMinX - padX) / totalSpanPx,
        });
      }

      // Evaluate CJK interior pair white-area uniformity
      const cjkPairs = pairGaps.filter((p) => isCjkBodyKind(p.k1) && isCjkBodyKind(p.k2));
      let gapCV = 0;
      if (cjkPairs.length >= 2) {
        const vals = cjkPairs.map((p) => p.gapEm);
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
        gapCV = mean > 0 ? Number(((std / mean) * 100).toFixed(1)) : 0;

        const isSerifEl = /mincho|明朝|serif|garamond|caslon|baskerville|shippori/i.test(rootCs.fontFamily);
        const isDarkEl = cfg.dark || el.classList.contains("ed-on-dark") || Boolean(el.closest(".dark, [data-theme='dark']"));
        const isLeadOrBody = el.classList.contains("ed-lead") || el.classList.contains("ed-prose") || baseFs < 22;
        // Slender Mincho strokes naturally carry ~0.045em more intra-membrane air than thick Sans strokes (Ch 4-3 & 5-6)
        const baseCeil = isLeadOrBody ? 0.355 : isSerifEl ? 0.342 : 0.295;
        const holeCeil = baseCeil + (isDarkEl ? 0.018 : 0);
        const minGap = Math.min(...vals);
        const refTight = Math.min(isSerifEl ? 0.205 : 0.185, Math.max(0.115, minGap));
        for (const p of cjkPairs) {
          const isKanaInvolved = p.k1 !== "kanji" || p.k2 !== "kanji";
          if ((isKanaInvolved && p.gapEm > holeCeil) || (p.gapEm > holeCeil - 0.015 && p.gapEm > refTight * 1.88)) {
            issues.push({
              type: "GAP_HOLE",
              pair: p.pair,
              gapEm: p.gapEm,
              detail: \`文字間 '\${p.pair}' の視覚的白面積 (\${p.gapEm.toFixed(3)}em) が基準 (\${refTight.toFixed(3)}em) に対して開き過ぎています（白抜け穴・Ch 5-7/5-9）\`,
            });
          }
          if (p.minRowDistEm < 0.025 || p.gapEm < 0.115) {
            issues.push({
              type: "INK_CLUMP",
              pair: p.pair,
              gapEm: p.gapEm,
              detail: \`文字間 '\${p.pair}' が詰まり過ぎて窮屈・圧迫感を起こしています (白面積 \${p.gapEm.toFixed(3)}em / 最短距離 \${p.minRowDistEm.toFixed(3)}em・Ch 2-4/3-5）\`,
            });
          }
        }
      }

      // Compute 1D Gaussian-blurred ink density curve across interior glyph span (Ch 2-8 & Ch 3-2)
      const fullImg = fCtx.getImageData(0, 0, lineW, lineH).data;
      cCan.remove();
      fullCan.remove();
      const xStart = Math.max(0, Math.min(...charContours.filter((c) => c.inkCount > 0).map((c) => c.inkMinX)));
      const xEnd = Math.min(lineW - 1, Math.max(...charContours.filter((c) => c.inkCount > 0).map((c) => c.inkMaxX)));
      const spanW = Math.max(1, xEnd - xStart + 1);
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

      // Trim 8% edges to evaluate interior gray ribbon uniformity
      const trim = Math.floor(spanW * 0.08);
      const interior = blurred.slice(trim, Math.max(trim + 1, spanW - trim));
      const dMean = interior.reduce((a, b) => a + b, 0) / interior.length;
      const dStd = Math.sqrt(interior.reduce((a, b) => a + (b - dMean) ** 2, 0) / interior.length);
      const densityCV = dMean > 0 ? Number(((dStd / dMean) * 100).toFixed(1)) : 0;

      // Downsample curve to 120 points for compact JSON & proof canvas plotting
      const curvePts = [];
      const SAMPLES = 120;
      for (let s = 0; s < SAMPLES; s++) {
        const idx = Math.min(spanW - 1, Math.floor((s / (SAMPLES - 1)) * (spanW - 1)));
        curvePts.push(Number(blurred[idx].toFixed(4)));
      }

      return {
        label,
        text: lineChars.map((c) => c.char).join(""),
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

    // Run audit on target elements
    let report;
    let rawRes = null;
    let v2Res = null;

    if (cfg.isSpecimen) {
      rawRes = analyzeElementSpacing(document.getElementById("raw-target"), "Before (未調整デフォルト)");
      v2Res = analyzeElementSpacing(document.getElementById("v2-target"), "After (jp-editorial-engine v2.0)");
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

    // Build 4-Stage Designer Objective Proofing Sheet DOM if --proof requested!
    if (cfg.renderProof) {
      const sampleText = cfg.text || (v2Res ? v2Res.text : "美しいTypographyとひらがなの呼吸");
      const rawHtmlStr = document.getElementById("raw-target")
        ? document.getElementById("raw-target").innerHTML
        : sampleText;
      const v2HtmlStr = document.getElementById("v2-target")
        ? document.getElementById("v2-target").innerHTML
        : sampleText;

      // If in document mode without #raw-target, synthesize a raw comparison node to measure Before metrics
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
      // Auto-fit display font size so neither Before nor After ever clips inside the 570px specimen panel!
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
              <h1 class="proof-title">レタースペーシング客観視・4段比較校正シート</h1>
              <p class="proof-sub">文字間の「白い面積」の等量化・和欧混植の光学サイズ自動較正・小文字トラッキング保護の定量検証</p>
            </div>
            <div class="proof-meta">
              <div>和文フォント: <strong>\${cfg.jp}</strong> ／ 欧文フォント: <strong>\${cfg.en}</strong></div>
              <div>サイズ: \${cfg.size}px (weight \${cfg.weight}) ／ トーン: \${cfg.tone}\${cfg.dark ? " ／ ダーク背景光滲補正 ON" : ""}\${calibratedWao ? \` ／ 自動較正 scale: \${(calibratedWao.scale * 100).toFixed(1)}%\` : ""}</div>
            </div>
          </div>

          <div class="col-headers">
            <div class="col-head-before">
              <span>未調整デフォルト（一律トラッキング・和欧未較正）</span>
              <span>検出課題: \${rawRes.issues.length} 件</span>
            </div>
            <div class="col-head-after">
              <span>jp-editorial-engine v2.0（3文字光学カーニング＋和欧自動較正）</span>
              <span>検出課題: \${v2Res.issues.length} 件</span>
            </div>
          </div>

          <div class="stage-block">
            <div class="stage-label-row">
              <span class="stage-name">通常表示</span>
              <span class="stage-desc">実寸レンダリング比較（ひらがな・小書き文字の白抜け解消、欧文光学サイズ一致、小文字の側距保護）</span>
            </div>
            <div class="stage-grid">
              <div class="specimen-box"><div id="p1-raw" class="render-raw">\${rawHtmlStr}</div></div>
              <div class="specimen-box"><div id="p1-v2" class="ed-heading render-v2 \${cfg.dark ? "ed-on-dark" : ""}" data-ed-tone="\${cfg.tone}">\${v2HtmlStr}</div></div>
            </div>
          </div>

          <div class="stage-block">
            <div class="stage-label-row">
              <span class="stage-name">ブラー黒み検査</span>
              <span class="stage-desc">文字列を「模様（グレーの帯）」として観察 — 左列のひらがな白抜け・欧文の細りが、右列では均一な濃淡帯に揃う</span>
            </div>
            <div class="stage-grid">
              <div class="specimen-box"><div class="render-raw blur-filter">\${rawHtmlStr}</div></div>
              <div class="specimen-box"><div class="ed-heading render-v2 \${cfg.dark ? "ed-on-dark" : ""} blur-filter" data-ed-tone="\${cfg.tone}">\${v2HtmlStr}</div></div>
            </div>
          </div>

          <div class="stage-block">
            <div class="stage-label-row">
              <span class="stage-name">180°反転検査</span>
              <span class="stage-desc">上下逆転により「読めてしまうバイアス」を遮断し、純粋な白い面積のリズムと上下重心を客観視</span>
            </div>
            <div class="stage-grid">
              <div class="specimen-box"><div class="render-raw flip-180">\${rawHtmlStr}</div></div>
              <div class="specimen-box"><div class="ed-heading render-v2 \${cfg.dark ? "ed-on-dark" : ""} flip-180" data-ed-tone="\${cfg.tone}">\${v2HtmlStr}</div></div>
            </div>
          </div>

          <div class="stage-block" style="padding-bottom: 0;">
            <div class="stage-label-row">
              <span class="stage-name">文字間白面積ヒートマップ＆黒み濃度波形</span>
              <span class="stage-desc">隣接字間の余剰白面積（朱色＝白抜け箇所）と、ガウシアン黒み濃度曲線 D(x) の変動係数（CV%が低いほど均一）</span>
            </div>
            <div class="stage-grid">
              <div class="heatmap-box">
                <canvas id="cv-raw" width="584" height="128" style="width:584px;height:128px;display:block;"></canvas>
                <div class="metrics-strip">
                  <span>和文白面積ばらつき CV: <span class="badge-bad">\${rawRes.gapCV.toFixed(1)}%</span></span>
                  <span>黒み波形 CV: <span class="badge-bad">\${rawRes.densityCV.toFixed(1)}%</span></span>
                  <span>和欧光学高比: <span class="\${rawRes.waoRatio && (rawRes.waoRatio < 0.605 || rawRes.waoRatio > 0.718) ? "badge-bad" : ""}">\${rawRes.waoRatio ?? "-"}</span></span>
                </div>
              </div>
              <div class="heatmap-box">
                <canvas id="cv-v2" width="584" height="128" style="width:584px;height:128px;display:block;"></canvas>
                <div class="metrics-strip">
                  <span>和文白面積ばらつき CV: <span class="badge-good">\${v2Res.gapCV.toFixed(1)}%</span></span>
                  <span>黒み波形 CV: <span class="badge-good">\${v2Res.densityCV.toFixed(1)}%</span></span>
                  <span>和欧光学高比: <span class="badge-good">\${v2Res.waoRatio ?? "-"}</span></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      \`;

      // Draw crisp @2x Canvas Heatmaps + 1D Density Waveforms on #cv-raw and #cv-v2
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

        const chs = extractRenderedChars(srcEl);
        if (chs.length === 0) return;
        const minX = Math.min(...chs.map((c) => c.x0));
        const maxX = Math.max(...chs.map((c) => c.x1));
        const natW = Math.max(1, maxX - minX);
        const fitScale = Math.min(1.0, (W - 36) / natW);
        const startX = (W - natW * fitScale) * 0.5;
        const glyphBaseY = 48;

        // 1. Shade inter-glyph gap bands using normalized [0..1] span coordinates
        const isSerifSrc = /mincho|明朝|serif|garamond|caslon|baskerville|shippori/i.test(getComputedStyle(srcEl).fontFamily);
        const heatHoleCeil = (isSerifSrc ? 0.342 : 0.295) + (cfg.dark ? 0.018 : 0);
        const renderedSpanW = natW * fitScale;
        for (const g of analysis.pairGaps) {
          const isCjk = isCjkBodyKind(g.k1) && isCjkBodyKind(g.k2);
          if (!isCjk) continue;
          const gx0 = startX + Math.max(0, g.xLeftNorm) * renderedSpanW;
          const gx1 = startX + Math.max(g.xLeftNorm + 0.004, g.xRightNorm) * renderedSpanW;
          const isHole = g.gapEm > heatHoleCeil;
          ctx.fillStyle = isHole ? "rgba(196, 43, 43, 0.22)" : isAfter ? "rgba(22, 50, 92, 0.09)" : "rgba(161, 161, 170, 0.14)";
          ctx.fillRect(gx0, 12, Math.max(2, gx1 - gx0), 46);
          if (isHole) {
            ctx.fillStyle = "#C42B2B";
            ctx.fillRect(gx0, 56, Math.max(2, gx1 - gx0), 2.5);
          }
        }

        // 2. Render glyphs in crisp ink
        ctx.fillStyle = "#18181B";
        ctx.textBaseline = "alphabetic";
        for (const c of chs) {
          ctx.font = \`\${c.fontWeight} \${c.fontSizePx * fitScale}px \${c.fontFamily}\`;
          ctx.fillText(c.char, startX + (c.x0 - minX) * fitScale, glyphBaseY);
        }

        // 3. Divider & 1D Gaussian Ink-Density Waveform plot area (y = 70..118)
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

          // Target mean dashed reference line
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = "#A1A1AA";
          ctx.beginPath();
          ctx.moveTo(startX, meanY);
          ctx.lineTo(startX + natW * fitScale, meanY);
          ctx.stroke();
          ctx.restore();

          // Filled area under density waveform
          const strokeCol = isAfter ? "#16325C" : "#C42B2B";
          const fillCol = isAfter ? "rgba(22, 50, 92, 0.12)" : "rgba(196, 43, 43, 0.12)";
          ctx.beginPath();
          for (let i = 0; i < curve.length; i++) {
            const px = startX + (i / (curve.length - 1)) * natW * fitScale;
            const py = plotBot - (curve[i] / maxVal) * plotH;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          ctx.lineTo(startX + natW * fitScale, plotBot);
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
    await new Promise((r) => setTimeout(r, 450));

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
      console.log(`=== Letter-Spacing & Wao-Konshoku Audit (v2.0) ===`);
      console.log(`Specimen : "${report.after.text}"`);
      console.log(`Fonts    : JP="${opts.jp}" / EN="${opts.en}"${report.fontPair.calibratedWao ? ` (auto-calibrated scale=${(report.fontPair.calibratedWao.scale * 100).toFixed(1)}%, shift=${report.fontPair.calibratedWao.shiftEm}em)` : ""}`);
      console.log(
        `Before   : ${report.before.issues.length} issues | White-Gap CV=${report.before.gapCV}% | Gray-Ribbon CV=${report.before.densityCV}% | Wao Ratio=${report.before.waoRatio ?? "-"}`
      );
      for (const iss of report.before.issues) {
        console.log(`  - [Before/${iss.type}] ${iss.detail}`);
      }
      console.log(
        `After    : ${report.after.issues.length} issues | White-Gap CV=${report.after.gapCV}% | Gray-Ribbon CV=${report.after.densityCV}% | Wao Ratio=${report.after.waoRatio ?? "-"}`
      );
      for (const iss of report.after.issues) {
        console.log(`  - [After/${iss.type}] ${iss.detail}`);
      }
      if (report.proofPath) {
        console.log(`Proof PNG: ${report.proofPath}`);
      }
    } else {
      console.log(`=== Document Spacing Audit (${report.auditedElements} elements) ===`);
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
