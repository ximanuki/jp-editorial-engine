#!/usr/bin/env node
/**
 * audit_web.mjs — Zero-Dependency Multi-Viewport Web Japanese Typesetting Auditor
 *
 * Launches local Headless Chrome/Chromium via DevTools Protocol (CDP — 0 npm packages required)
 * across mobile (`375px`), tablet (`768px`), and desktop (`1280px`) viewports (and optional
 * Light / Dark color schemes) on any live URL or local `.html` file, measuring exact rendered
 * line breaks via DOM `Range.getClientRects()` to detect:
 *   - MID_WORD (語中分割: line wrap inside an atomic Japanese word, preserving intentional whitespace)
 *   - WIDOW    (短行落ち: final line <= N non-punctuation characters, default 3 on responsive Web)
 *   - STRETCH  (字間爆発: justified line stretched above limit, including short 2–9 char lines before `<code>`)
 *   - RAG      (行末欠け: non-final line in a justified desktop block stopping short of right edge)
 *   - KINSOKU  (禁則違反: JLREQ line-start/line-end prohibited characters, split `——`/`……`, a number split
 *              from its separator, sign, unit or counter). Checked independently of the engine's segmenter,
 *              so it also catches breaks the engine itself put in the wrong place.
 *
 * Usage:
 *   node scripts/audit_web.mjs http://localhost:3000
 *   node scripts/audit_web.mjs dist/index.html --viewports 375,430,768,1280 --color-scheme both --min-last 3
 */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { segmentJapaneseWords } from "../web/editorial.mjs";
import { findKinsokuViolations, isRangeBreak } from "../web/core/kinsoku.mjs";
import { findLinkBreakOffsets } from "../web/core/break-levels.mjs";
import { NUMBER_GROUP_SOURCE } from "../web/core/wao-tokens.mjs";
import { launchChromeCdp } from "./lib/cdp.mjs";

export function cleanVisible(s) {
  return String(s || "").replace(/[\s\u200b\u2060]+/g, "");
}

export function stripPunct(s) {
  return String(s || "").replace(
    /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g,
    ""
  );
}

const NUMBER_GROUP_G_RE = new RegExp(NUMBER_GROUP_SOURCE, "g");

/**
 * Natural advance of a line in em. In vertical text one- and two-digit numbers are 縦中横 (one em), a figure joined
 * by symbols (`10:30`, `¥12,800`) lies sideways as one run (about half an em per character) and, where the level
 * stands long numbers upright (`uprightFigures`), each digit of `2026` takes one em.
 */
export function estimateNaturalEm(visStr, isVertical = false, { uprightFigures = false } = {}) {
  let s = visStr;
  if (isVertical) {
    // Sideways groups first (placeholder: one Latin-width character each), so their digits are not counted as 縦中横
    s = s.replace(NUMBER_GROUP_G_RE, (m) => "x".repeat(m.length));
    if (uprightFigures) s = s.replace(/(?<![0-9.])[0-9]{3,}(?![0-9.])/g, (m) => "漢".repeat(m.length));
    s = s.replace(/(?<![0-9.])[0-9]{1,2}(?![0-9.])|(?<![A-Za-z])[A-Z]{2}(?![A-Za-z])|[!?！？]{2}|[%％]/g, "漢");
  }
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

/**
 * Pure block-level typesetting auditor used by both the CDP runner and unit tests.
 */
export function evaluateBlockIssues(blk, { minLast = 3, protect = [], stretchLimitEm, ragLimitEm = 0.85 } = {}) {
  const issues = [];
  if (!blk || !Array.isArray(blk.lines)) return issues;
  const isHeading = /^h[1-6]$/.test(String(blk.tag || ""));

  if (blk.isVertical && Array.isArray(blk.missingTcy) && blk.missingTcy.length > 0) {
    issues.push({
      type: "MISSING_TCY",
      tag: blk.tag,
      y: blk.lines[0] ? blk.lines[0].top : 0,
      context: `縦組みで 1〜2桁数字/2文字略語が横倒し: ${Array.from(new Set(blk.missingTcy)).join(", ")}`,
    });
  }

  const lines = blk.lines
    .map((l) => ({
      ...l,
      vis: cleanVisible(l.text),
      nonCodeVis:
        typeof l.nonCodeText === "string"
          ? cleanVisible(l.nonCodeText)
          : l.allCode
            ? ""
            : cleanVisible(l.text),
    }))
    .filter((l) => l.vis.length > 0);
  if (lines.length < 2) return issues;

  // 1. Widow check on final line
  const last = lines[lines.length - 1];
  const lastCore = stripPunct(last.vis);
  if (lastCore.length > 0 && lastCore.length <= minLast) {
    issues.push({
      type: "WIDOW",
      tag: blk.tag,
      chars: lastCore.length,
      y: last.top,
      context: `...${lines[lines.length - 2].vis.slice(-12)} / '${last.vis}'`,
    });
  }

  // 2. Mid-word split check (for body prose blocks) using whitespace-preserving rawText.
  //    The line-break level decides what counts as a split (改行の4段): at the char level (`word-break: normal`,
  //    書籍の基準) a line may break between any two characters kinsoku allows, so only check 2b applies; at the word
  //    level the soft folds (before a particle, between number groups) are legitimate breaks too, and so are the
  //    inner folds in a paragraph where the fitter turned one on.
  if (!isHeading && blk.wordBreak !== "normal") {
    const fullVis = lines.map((l) => l.vis).join("");
    const sourceText =
      typeof blk.rawText === "string" && cleanVisible(blk.rawText) === fullVis
        ? blk.rawText
        : fullVis;
    const validTokens = segmentJapaneseWords(sourceText, {
      protect,
      minTailChars: 0,
      softSplit: Boolean(blk.softBreaks),
      // Where the fitter turned an inner fold on (a line opened past the allowance), `問い／合わせ` is a legitimate break
      innerSplit: Boolean(blk.softBreaks && blk.innerFolds),
    })
      .map((t) => cleanVisible(t))
      .filter(Boolean);

    const validBreaks = new Set();
    let acc = 0;
    for (const vt of validTokens) {
      acc += vt.length;
      validBreaks.add(acc);
    }
    // Inside a long URL, address or file name a line may also break after `.` `_` `=` `&` `?` (link folds)
    for (const off of findLinkBreakOffsets(sourceText)) validBreaks.add(cleanVisible(sourceText.slice(0, off)).length);

    let curPos = 0;
    for (let i = 0; i < lines.length - 1; i++) {
      curPos += lines[i].vis.length;
      if (!validBreaks.has(curPos) && !isRangeBreak(lines[i].vis, lines[i + 1].vis) && !lines[i].hasCode && !lines[i + 1].hasCode) {
        let tAcc = 0;
        let broken = "";
        for (const vt of validTokens) {
          if (tAcc < curPos && curPos < tAcc + vt.length) {
            broken = `${vt.slice(0, curPos - tAcc)} / ${vt.slice(curPos - tAcc)} (in '${vt}')`;
            break;
          }
          tAcc += vt.length;
        }
        issues.push({
          type: "MID_WORD",
          tag: blk.tag,
          y: lines[i].top,
          context: `'${lines[i].vis.slice(-8)}' / '${lines[i + 1].vis.slice(0, 8)}' -> 語中分割: ${broken}`,
        });
      }
    }
  }

  // 2b. JLREQ kinsoku check (headings included), independent of the segmenter
  // A line that ended at a space broke at a legitimate opportunity: keep the space so the check skips it.
  const rawLines = lines.map(
    (l) => String(typeof l.text === "string" ? l.text : l.vis).replace(/[\u200b\u2060]/g, "") + (l.endsWithSpace ? " " : "")
  );
  for (const v of findKinsokuViolations(rawLines)) {
    issues.push({
      type: "KINSOKU",
      tag: blk.tag,
      rule: v.rule,
      y: lines[v.line - 1] ? lines[v.line - 1].top : 0,
      context: `${v.context} -> 禁則違反 (${v.rule})`,
    });
  }

  // 3. Stretch & Rag checks on justified prose blocks
  const isJustified = blk.textAlign === "justify";
  if (isJustified && !isHeading) {
    const colRight = Math.max(...lines.map((l) => l.right));
    const fs = blk.fontSize || 16;
    const lsPx = blk.letterSpacingPx || 0;
    const capEm = Math.max(12, blk.contentWidth / fs);
    // Extra space per character gap a justified line may take before it reads as loose (em). Default: 0.19em, or
    // 5.2em spread over the line for very short measures. `--stretch-limit` overrides it for stricter house rules.
    const stretchLimit = Number.isFinite(stretchLimitEm) ? stretchLimitEm : Math.max(0.19, 5.2 / capEm);

    for (let i = 0; i < lines.length - 1; i++) {
      const ln = lines[i];
      const nextLn = lines[i + 1];
      const allCode = Boolean(ln.allCode);

      if (!allCode && ln.vis.length >= 2) {
        const figOpts = { uprightFigures: Boolean(blk.uprightFigures) };
        const estimatedFullPx =
          estimateNaturalEm(ln.vis, Boolean(blk.isVertical), figOpts) * fs + ln.vis.length * lsPx;
        let natPx = estimatedFullPx;
        if (ln.hasCode && typeof ln.codeSpanPx === "number" && ln.codeSpanPx > 0) {
          const mixedNatPx =
            estimateNaturalEm(ln.nonCodeVis, Boolean(blk.isVertical), figOpts) * fs +
            ln.nonCodeVis.length * lsPx +
            ln.codeSpanPx;
          natPx = Math.max(estimatedFullPx, mixedNatPx);
        }

        const extraPerCharEm = (ln.width - natPx) / Math.max(1, ln.vis.length - 1) / fs;
        const fillRatio =
          typeof ln.fillRatio === "number"
            ? ln.fillRatio
            : blk.contentWidth > 0
              ? ln.width / blk.contentWidth
              : 0;

        const isNormalLineStretch = ln.vis.length >= 10 && extraPerCharEm > stretchLimit;
        const isShortLineStretch =
          ln.vis.length >= 2 &&
          ln.vis.length < 10 &&
          fillRatio >= 0.85 &&
          extraPerCharEm > Math.max(stretchLimit, 0.3);

        if (isNormalLineStretch || isShortLineStretch) {
          const reasonTag = nextLn?.hasCode
            ? " (pre-code)"
            : isShortLineStretch
              ? " (pre-nonbreaking-token)"
              : "";
          issues.push({
            type: "STRETCH",
            tag: blk.tag,
            extra_em: Number(extraPerCharEm.toFixed(2)),
            y: ln.top,
            ...(nextLn?.hasCode ? { pre_code: true } : {}),
            context: `${ln.vis.slice(0, 20)}${ln.vis.length > 20 ? "..." : ""}${reasonTag}`,
          });
        }
      }

      if (blk.contentWidth >= 260) {
        const gapEm = (colRight - ln.right) / fs;
        if (gapEm > ragLimitEm) {
          issues.push({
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

  return issues;
}

// Executed inside the browser page at each viewport width
const DOM_EXTRACT_SCRIPT = `
(async () => {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  if (document.querySelector("script[type='module'], script[data-ed-hakogumi]")) {
    await new Promise((r) => setTimeout(r, 80));
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const selectors = "p, li, td, blockquote, dd, figcaption, h1, h2, h3, h4";
  const NUMBER_GROUP_G = new RegExp(${JSON.stringify(NUMBER_GROUP_SOURCE)}, "g");
  const elems = Array.from(document.querySelectorAll(selectors));
  const results = [];

  for (const el of elems) {
    if (el.closest("pre, code, svg, script, style, .not-prose")) continue;
    // Skip outer <li> or <blockquote> if it contains nested block <p> so we don't double-count
    if ((el.tagName === "LI" || el.tagName === "BLOCKQUOTE") && el.querySelector("p")) continue;

    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) continue;
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const box = el.getBoundingClientRect();
    if (isVertical ? (box.height < 100 || box.width < 8) : (box.width < 100 || box.height < 8)) continue;

    // Collect text nodes excluding .ed-sr-only / .sr-only, hidden inline descendants, nested <pre>/<svg>/<ul>/<ol>
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (p) {
          if (p.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) return NodeFilter.FILTER_REJECT;
          if (p.closest("ul, ol") && p.closest("ul, ol") !== el.closest("ul, ol")) {
            return NodeFilter.FILTER_REJECT;
          }
          if (p !== el) {
            const pcs = getComputedStyle(p);
            if (pcs.display === "none" || pcs.visibility === "hidden") return NodeFilter.FILTER_REJECT;
          }
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const gSeg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;
    const charRects = [];
    const rawParts = [];
    const missingTcy = [];
    const range = document.createRange();
    let tNode;
    while ((tNode = walker.nextNode())) {
      const pEl = tNode.parentElement;
      const inCode = Boolean(pEl && pEl.closest("code"));
      const inTcy = Boolean(pEl && (pEl.closest(".ed-tcy") || getComputedStyle(pEl).textCombineUpright === "all"));
      const str = tNode.nodeValue || "";
      if (isVertical && !inCode && !inTcy) {
        // A figure joined by symbols (10:30, ¥12,800) lies sideways as one group: its digits are not missing 縦中横
        const m = str.replace(NUMBER_GROUP_G, " ").match(/(?:^|[^A-Za-z0-9.])([0-9]{1,2}|[A-Z]{2})(?![A-Za-z0-9.])/);
        if (m) missingTcy.push(m[1]);
      }
      const graphemes = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
      let u16 = 0;
      for (const ch of graphemes) {
        const len16 = ch.length;
        if (ch === "\\u2060" || ch === "\\u200b") {
          u16 += len16;
          continue;
        }
        if (ch === "\\r" || ch === "\\n" || ch === "\\t" || ch === " ") {
          // Preserve collapsible DOM whitespace in rawText even when width collapses to 0 at line wraps
          rawParts.push(" ");
          if (ch !== "\\r" && ch !== "\\n") {
            range.setStart(tNode, u16);
            range.setEnd(tNode, u16 + len16);
            const rects = range.getClientRects();
            if (rects.length) {
              const r = rects[rects.length - 1];
              if ((isVertical ? r.height : r.width) > 0) {
                charRects.push({ ch, inCode, isSpace: true, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height });
              }
            }
          }
          u16 += len16;
          continue;
        }
        range.setStart(tNode, u16);
        range.setEnd(tNode, u16 + len16);
        const rects = range.getClientRects();
        if (rects.length) {
          const r = rects[rects.length - 1];
          const isSpace = /\\s/.test(ch);
          if (!(isSpace && (isVertical ? r.height : r.width) === 0)) {
            rawParts.push(ch);
            charRects.push({ ch, inCode, isSpace, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height });
          } else {
            rawParts.push(" ");
          }
        }
        u16 += len16;
      }
    }

    if (!charRects.length) continue;
    const fullText = charRects.map((c) => c.ch).join("");
    if (!/[\\u3040-\\u30ff\\u4e00-\\u9fff]/.test(fullText)) continue;

    const rawText = rawParts.join("").replace(/[ \\t\\r\\n]+/g, " ").trim();
    const fsEst = parseFloat(cs.fontSize) || 16;
    const padStart = parseFloat(isVertical ? cs.paddingTop : cs.paddingLeft) || 0;
    const padEnd = parseFloat(isVertical ? cs.paddingBottom : cs.paddingRight) || 0;
    const contentWidth = (isVertical ? box.height : box.width) - padStart - padEnd;

    const lines = [];
    for (const c of charRects) {
      const prev = lines[lines.length - 1];
      const startCoord = isVertical ? c.top : c.left;
      const endCoord = isVertical ? c.bottom : c.right;
      const span = isVertical ? c.height : c.width;
      const isNewLine = isVertical
        ? !prev || Math.abs((c.left + c.right) * 0.5 - prev.cx) > fsEst * 0.85
        : !prev || Math.abs(c.top - prev.top) > Math.max(4, prev.height * 0.45);
      if (isNewLine) {
        lines.push({
          text: c.ch,
          hasCode: c.inCode,
          left: startCoord,
          right: endCoord,
          top: isVertical ? (c.left + c.right) * 0.5 : c.top,
          cx: (c.left + c.right) * 0.5,
          height: c.height || fsEst,
          visCount: c.isSpace ? 0 : 1,
          nonCodeCount: !c.isSpace && !c.inCode ? 1 : 0,
          nonCodeText: !c.isSpace && !c.inCode ? c.ch : "",
          codeSpanPx: !c.isSpace && c.inCode ? span : 0,
          actualGlyphSpan: !c.isSpace ? span : 0,
          nonCodeCoords: !c.isSpace && !c.inCode ? [{ start: startCoord, end: endCoord }] : [],
        });
      } else {
        prev.text += c.ch;
        prev.hasCode = prev.hasCode || c.inCode;
        prev.left = Math.min(prev.left, startCoord);
        prev.right = Math.max(prev.right, endCoord);
        if (!c.isSpace) {
          prev.visCount++;
          prev.actualGlyphSpan += span;
          if (c.inCode) {
            prev.codeSpanPx += span;
          } else {
            prev.nonCodeCount++;
            prev.nonCodeText += c.ch;
            prev.nonCodeCoords.push({ start: startCoord, end: endCoord });
          }
        }
      }
    }

    if (lines.length >= 2 || (isVertical && missingTcy.length > 0)) {
      const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
      results.push({
        tag: el.tagName.toLowerCase(),
        isVertical,
        missingTcy,
        textAlign: cs.textAlign,
        // Line-break level as rendered: word-break normal = 字単位; soft folds live = 語単位
        wordBreak: cs.wordBreak,
        softBreaks: cs.getPropertyValue("--ed-soft-wbr").trim() === "inline",
        innerFolds: el.querySelector('wbr[data-ed-inner="on"]') !== null,
        uprightFigures: cs.getPropertyValue("--ed-vfig-up").trim() === "1",
        fontSize: fsEst,
        letterSpacingPx: lsPx,
        contentWidth,
        rawText,
        lines: lines
          .map((l) => {
            const gaps = [];
            for (let k = 0; k + 1 < l.nonCodeCoords.length; k++) {
              gaps.push((l.nonCodeCoords[k + 1].start - l.nonCodeCoords[k].end) / fsEst);
            }
            gaps.sort((a, b) => a - b);
            const mid = gaps.length >> 1;
            const medianGapEm =
              gaps.length === 0
                ? 0
                : gaps.length % 2 === 1
                  ? gaps[mid]
                  : (gaps[mid - 1] + gaps[mid]) * 0.5;
            const maxGapEm = gaps.length ? gaps[gaps.length - 1] : 0;
            const width = l.right - l.left;
            return {
              text: l.text.trim(),
              endsWithSpace: /\s$/.test(l.text),
              hasCode: l.hasCode,
              allCode: l.visCount > 0 && l.nonCodeCount === 0,
              nonCodeText: l.nonCodeText,
              codeSpanPx: Number(l.codeSpanPx.toFixed(2)),
              actualGlyphSpan: Number(l.actualGlyphSpan.toFixed(2)),
              fillRatio: contentWidth > 0 ? Number((width / contentWidth).toFixed(4)) : 0,
              medianGapEm: Number(medianGapEm.toFixed(4)),
              maxGapEm: Number(maxGapEm.toFixed(4)),
              nonCodeGapCount: gaps.length,
              width,
              left: l.left,
              right: l.right,
              top: Math.round(l.top),
            };
          })
          .filter((l) => l.text.length > 0),
      });
    }
  }
  return results;
})()
`;

export function parseAuditArgs(argv) {
  const opts = {
    target: "",
    viewports: [375, 768, 1280],
    minLast: 3,
    protect: [],
    colorScheme: "light",
    mediaOnly: false,
    json: false,
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--stretch-limit" && argv[i + 1]) {
      opts.stretchLimitEm = parseFloat(argv[++i]);
      continue;
    }
    if (a === "--rag-limit" && argv[i + 1]) {
      opts.ragLimitEm = parseFloat(argv[++i]);
      continue;
    }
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
    } else if (a === "--color-scheme" && argv[i + 1]) {
      const val = String(argv[++i]).trim().toLowerCase();
      if (val !== "light" && val !== "dark" && val !== "both") {
        throw new Error(`Invalid --color-scheme "${val}". Expected: light, dark, or both.`);
      }
      opts.colorScheme = val;
    } else if (a === "--dark") {
      opts.colorScheme = "dark";
    } else if (a === "--media-only") {
      opts.mediaOnly = true;
    } else if (a === "--json") {
      opts.json = true;
    } else if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.target) {
      opts.target = a;
    }
  }
  return opts;
}

function printUsage() {
  console.log(
    "Usage: node scripts/audit_web.mjs <url-or-html-path> [--viewports 375,768,1280] [--min-last 3] [--protect WORD ...] [--color-scheme light|dark|both] [--dark] [--media-only] [--stretch-limit EM] [--rag-limit EM] [--json]"
  );
}

async function applyColorScheme(cdp, sessionId, scheme, mediaOnly) {
  await cdp.send(
    "Emulation.setEmulatedMedia",
    { features: [{ name: "prefers-color-scheme", value: scheme }] },
    sessionId
  );
  if (!mediaOnly) {
    await cdp.send(
      "Runtime.evaluate",
      {
        expression: `(() => {
          const html = document.documentElement;
          if (!window.__ED_AUDIT_ORIG_THEME) {
            window.__ED_AUDIT_ORIG_THEME = {
              className: html.className,
              dataTheme: html.getAttribute("data-theme"),
            };
          }
          const orig = window.__ED_AUDIT_ORIG_THEME;
          if (${JSON.stringify(scheme)} === "dark") {
            html.classList.remove("light");
            html.classList.add("dark");
            if (orig.dataTheme === "light") html.setAttribute("data-theme", "dark");
          } else {
            html.className = orig.className;
            if (orig.dataTheme === null) html.removeAttribute("data-theme");
            else html.setAttribute("data-theme", orig.dataTheme);
          }
        })()`,
        returnByValue: true,
      },
      sessionId
    );
  }
  await cdp.send(
    "Runtime.evaluate",
    {
      expression: "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))",
      awaitPromise: true,
    },
    sessionId
  );
}

async function main() {
  let opts;
  try {
    opts = parseAuditArgs(process.argv);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(2);
  }
  if (opts.help) {
    printUsage();
    process.exit(0);
  }
  if (!opts.target) {
    console.error("Error: Missing <url-or-html-path>.");
    process.exit(2);
  }

  const url = /^https?:\/\/|^file:\/\//i.test(opts.target)
    ? opts.target
    : pathToFileURL(path.resolve(opts.target)).href;

  const cdp = await launchChromeCdp({
    prefix: "jp-ed-cdp-",
    extraArgs: ["--allow-file-access-from-files"],
  });

  const schemes = opts.colorScheme === "both" ? ["light", "dark"] : [opts.colorScheme];
  const isDual = schemes.length > 1;
  const report = isDual
    ? {
        target: opts.target,
        color_scheme: "both",
        schemes: {},
        total_issues: 0,
      }
    : {
        target: opts.target,
        color_scheme: schemes[0],
        viewports: {},
        total_issues: 0,
      };

  try {
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);

    await cdp.send("Page.navigate", { url }, sessionId);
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
      console.log(`=== Web Editorial Typesetting Audit: ${opts.target} (${opts.colorScheme}) ===`);
    }

    for (const scheme of schemes) {
      await applyColorScheme(cdp, sessionId, scheme, opts.mediaOnly);
      const schemeViewports = {};
      let schemeIssues = 0;

      if (!opts.json && isDual) {
        console.log(`\n--- Color Scheme: ${scheme} ---`);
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
          vpIssues.push(
            ...evaluateBlockIssues(blk, {
              minLast: opts.minLast,
              protect: opts.protect,
              stretchLimitEm: opts.stretchLimitEm,
              ragLimitEm: Number.isFinite(opts.ragLimitEm) ? opts.ragLimitEm : 0.85,
            })
          );
        }

        schemeViewports[String(width)] = {
          audited_blocks: blocks.length,
          issues: vpIssues,
        };
        schemeIssues += vpIssues.length;

        if (!opts.json) {
          const schemeLabel = isDual ? ` [${scheme}]` : "";
          if (vpIssues.length === 0) {
            console.log(`\nViewport ${width}px${schemeLabel}: CLEAN (0 issues across ${blocks.length} blocks)`);
          } else {
            console.log(`\nViewport ${width}px${schemeLabel} (${vpIssues.length} items across ${blocks.length} blocks):`);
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

      if (isDual) {
        report.schemes[scheme] = {
          viewports: schemeViewports,
          total_issues: schemeIssues,
        };
      } else {
        report.viewports = schemeViewports;
      }
      report.total_issues += schemeIssues;
    }

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n=== Total detected Web typesetting issues: ${report.total_issues} ===`);
    }
    process.exitCode = report.total_issues > 0 ? 1 : 0;
  } finally {
    await cdp.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    if (err?.code === "ERR_CDP_SIGNAL_ABORT") return;
    console.error(err);
    if (!process.exitCode) process.exitCode = 2;
  });
}
