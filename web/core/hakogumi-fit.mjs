/**
 * web/core/hakogumi-fit.mjs — W3C JLReq Responsive Hakogumi Micro-Fitter (`追い込み / 突き出し`)
 * & Justified Last-Line Average-Pitch Matcher.
 *
 * Uses zero `<canvas>` calls and zero external imports. Fast-paths single-line text nodes
 * (most `<wbr>`-delimited tokens fit on one visual line, cutting `Range.getClientRects()` layout
 * queries by ~4-6x vs per-character probing) while falling back to per-grapheme inspection
 * whenever a text node wraps across lines.
 */

const _GRAPHEME_SEG =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;

const _DEFAULT_SELECTOR =
  ".ed-prose, .ed-prose-justify, .ed-container p, .ed-container li, .ed-container td, .ed-container dd, .ed-container blockquote";

const _LAST_LINE_SKIP_ANCESTOR_SEL =
  "code, pre, svg, rt, rp, .ed-sr-only, .sr-only, .ed-latin, .ed-latin-pure, .ed-caps, .ed-caps-phrase, .ed-caps-optical, .ed-tcy";

const _KANJI_RE = /^[\u4e00-\u9fff]$/;

function _estimateLineNaturalEm(visStr) {
  let em = 0;
  for (const ch of visStr) {
    const cp = ch.codePointAt(0) || 0;
    if (cp < 128) em += 0.52;
    else if ("「」（）【】『』〔〕〈〉《》・：；".includes(ch)) em += 0.68;
    else if ("、。．，".includes(ch)) em += 0.92;
    else em += 1.0;
  }
  return em;
}

/**
 * Pure helper: compute robust representative extra inter-character expansion (`em`)
 * across preceding justified lines `0..N-2` while shielding against single-line river outliers.
 *
 * @param {number[]} lineExpansions
 * @returns {number}
 */
export function computeRepresentativeExpansion(lineExpansions) {
  if (!Array.isArray(lineExpansions) || lineExpansions.length === 0) return 0;
  const clamped = [];
  for (const v of lineExpansions) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    clamped.push(Math.max(0, Math.min(0.12, v)));
  }
  const n = clamped.length;
  if (n === 0) return 0;
  if (n === 1) return clamped[0];
  if (n === 2) {
    const lo = Math.min(clamped[0], clamped[1]);
    const hi = Math.max(clamped[0], clamped[1]);
    return lo * 0.6 + hi * 0.4;
  }
  const sorted = clamped.slice().sort((a, b) => a - b);
  if (n >= 5) {
    const trimmed = sorted.slice(1, -1);
    return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
  }
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

/**
 * Pure helper: compute safe clamped last-line target `letter-spacing` (`em`) with width-budget
 * protection, aesthetic upper/lower bounds, and imperceptible deadband suppression.
 */
export function computeLastLineTarget({
  lsTotalEm = 0,
  lsBaseEm = 0,
  repExpansionEm = 0,
  lastSpanPx = 0,
  contentDimPx = 0,
  lastSlots = 0,
  fontSizePx = 16,
  budgetRatio = 0.95,
  maxBoostAboveBase = 0.055,
  deadbandEm = 0.006,
} = {}) {
  if (lastSlots < 1 || fontSizePx <= 0 || contentDimPx <= 0) {
    return { apply: false, deltaEm: 0, targetLsEm: lsTotalEm };
  }
  const rawTarget = lsTotalEm + Math.max(0, repExpansionEm);
  const minTarget = Math.max(lsTotalEm, 0);
  const maxTarget = lsBaseEm + maxBoostAboveBase;
  const clampedTarget = Math.min(maxTarget, Math.max(minTarget, rawTarget));
  const desiredDelta = Math.max(0, clampedTarget - lsTotalEm);

  const availPx = Math.max(0, budgetRatio * contentDimPx - lastSpanPx);
  const budgetDelta = availPx / (lastSlots * fontSizePx);
  const deltaEm = Math.min(desiredDelta, budgetDelta);

  if (deltaEm < deadbandEm) {
    return { apply: false, deltaEm: 0, targetLsEm: lsTotalEm };
  }
  const roundedDelta = Number(deltaEm.toFixed(4));
  const targetLsEm = Number((lsTotalEm + roundedDelta).toFixed(4));
  return { apply: true, deltaEm: roundedDelta, targetLsEm };
}

/**
 * Detect whether a DOM element is managed by a React Fiber tree so we avoid mutating
 * React-owned Text nodes unless the caller explicitly opts in.
 */
export function isReactManagedElement(el) {
  if (!el || typeof el !== "object") return false;
  const keys = Object.keys(el);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k.startsWith("__reactFiber$") || k.startsWith("__reactProps$")) return true;
  }
  return false;
}

/**
 * Unwrap all `<span data-ed-last-line="1">` wrappers inside `el`, restoring clean text nodes.
 */
export function unwrapLastLineSpans(el) {
  if (!el || !el.querySelectorAll) return 0;
  const spans = Array.from(el.querySelectorAll('span[data-ed-last-line="1"]'));
  if (!spans.length) return 0;
  const touchedParents = new Set();
  for (const sp of spans) {
    const parent = sp.parentNode;
    if (!parent) continue;
    touchedParents.add(parent);
    while (sp.firstChild) {
      parent.insertBefore(sp.firstChild, sp);
    }
    parent.removeChild(sp);
  }
  for (const p of touchedParents) {
    if (typeof p.normalize === "function") p.normalize();
  }
  return spans.length;
}

function _appendRectSegment(lines, text, r, fs, isVertical) {
  const prev = lines[lines.length - 1];
  if (isVertical) {
    const cx = (r.left + r.right) * 0.5;
    if (!prev || Math.abs(cx - prev.cx) > fs * 0.85) {
      lines.push({ text, start: r.top, end: r.bottom, cx });
    } else {
      prev.text += text;
      prev.start = Math.min(prev.start, r.top);
      prev.end = Math.max(prev.end, r.bottom);
    }
  } else {
    const midY = (r.top + r.bottom) * 0.5;
    if (!prev || Math.abs(midY - prev.midY) > Math.max(4, fs * 0.45)) {
      lines.push({ text, start: r.left, end: r.right, top: r.top, midY, height: r.height || fs });
    } else {
      prev.text += text;
      prev.start = Math.min(prev.start, r.left);
      prev.end = Math.max(prev.end, r.right);
    }
  }
}

function _measureParagraphHakogumi(el, gSeg, range, isVertical = false) {
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (p) {
        if (p.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) return NodeFilter.FILTER_REJECT;
        if (p.closest("ul, ol") && p.closest("ul, ol") !== el.closest("ul, ol")) return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const lines = [];
  let tNode;
  while ((tNode = walker.nextNode())) {
    const str = tNode.nodeValue || "";
    if (!str) continue;
    const stripped = str.replace(/[\u2060\u200b\r\n]+/g, "");
    if (!stripped) continue;

    // Fast path: when an entire `<wbr>`-delimited text node occupies a single visual rect,
    // record it in 1 `getClientRects()` call instead of probing every grapheme individually.
    range.selectNodeContents(tNode);
    const wholeRects = range.getClientRects();
    if (wholeRects.length === 1) {
      const r = wholeRects[0];
      const span = isVertical ? r.height : r.width;
      if (!(span === 0 && /^\s+$/.test(stripped))) {
        _appendRectSegment(lines, stripped, r, fs, isVertical);
      }
      continue;
    }

    const gs = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
    let u16 = 0;
    for (const ch of gs) {
      const len16 = ch.length;
      if (ch !== "\u2060" && ch !== "\u200b" && ch !== "\r" && ch !== "\n") {
        range.setStart(tNode, u16);
        range.setEnd(tNode, u16 + len16);
        const rects = range.getClientRects();
        if (rects.length) {
          const r = rects[rects.length - 1];
          if (!((isVertical ? r.height : r.width) === 0 && /\s/.test(ch))) {
            _appendRectSegment(lines, ch, r, fs, isVertical);
          }
        }
      }
      u16 += len16;
    }
  }

  const visLines = lines
    .map((l) => ({ ...l, vis: l.text.replace(/[\s\u200b\u2060]+/g, ""), spanPx: l.end - l.start }))
    .filter((l) => l.vis.length > 0);
  if (visLines.length < 2) return { maxStretch: 0, minExtra: 0, lastCoreLen: 99, lineCount: visLines.length };

  let maxStretch = 0;
  let minExtra = 0;
  for (let i = 0; i < visLines.length - 1; i++) {
    const ln = visLines[i];
    if (ln.vis.length >= 8) {
      const natPx = _estimateLineNaturalEm(ln.vis) * fs + ln.vis.length * lsPx;
      const extraEm = (ln.spanPx - natPx) / Math.max(1, ln.vis.length - 1) / fs;
      if (extraEm > maxStretch) maxStretch = extraEm;
      if (extraEm < minExtra) minExtra = extraEm;
    }
  }
  const lastVis = visLines[visLines.length - 1].vis;
  const lastCore = lastVis.replace(
    /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g,
    ""
  );
  return { maxStretch, minExtra, lastCoreLen: lastCore.length, lineCount: visLines.length };
}

function _measureDetailedLinesForLastLine(el, gSeg, range, isVertical) {
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (p) {
        if (p.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) return NodeFilter.FILTER_REJECT;
        if (p.closest("ul, ol") && p.closest("ul, ol") !== el.closest("ul, ol")) return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const lines = [];
  let tNode;
  while ((tNode = walker.nextNode())) {
    const str = tNode.nodeValue || "";
    if (!str) continue;
    const pEl = tNode.parentElement;
    const inCode = Boolean(pEl && pEl.closest("code"));
    const isProtected = Boolean(pEl && pEl.closest(_LAST_LINE_SKIP_ANCESTOR_SEL));
    const gs = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
    let u16 = 0;
    for (const ch of gs) {
      const len16 = ch.length;
      if (ch !== "\u2060" && ch !== "\u200b" && ch !== "\r" && ch !== "\n") {
        range.setStart(tNode, u16);
        range.setEnd(tNode, u16 + len16);
        const rects = range.getClientRects();
        if (rects.length) {
          const r = rects[rects.length - 1];
          const span = isVertical ? r.height : r.width;
          if (!(span === 0 && /\s/.test(ch))) {
            const startCoord = isVertical ? r.top : r.left;
            const endCoord = isVertical ? r.bottom : r.right;
            const midY = (r.top + r.bottom) * 0.5;
            const cx = (r.left + r.right) * 0.5;
            const prev = lines[lines.length - 1];
            const isNewLine = isVertical
              ? !prev || Math.abs(cx - prev.cx) > fs * 0.85
              : !prev || Math.abs(midY - prev.midY) > Math.max(4, fs * 0.45);
            if (isNewLine) {
              lines.push({
                start: startCoord,
                end: endCoord,
                top: r.top,
                midY,
                cx,
                height: r.height || fs,
                chars: [],
              });
            } else {
              prev.start = Math.min(prev.start, startCoord);
              prev.end = Math.max(prev.end, endCoord);
            }
            lines[lines.length - 1].chars.push({
              ch,
              node: tNode,
              startU16: u16,
              endU16: u16 + len16,
              spanPx: span,
              inCode,
              isProtected,
              isSpace: /^\s+$/.test(ch),
            });
          }
        }
      }
      u16 += len16;
    }
  }

  return {
    fs,
    lsPx,
    lines: lines
      .map((l) => {
        const visChars = l.chars.filter((c) => !c.isSpace);
        const vis = visChars.map((c) => c.ch).join("");
        const allCode = visChars.length > 0 && visChars.every((c) => c.inCode);
        const kanjiPitchesEm = [];
        for (let k = 0; k < l.chars.length - 1; k++) {
          const c = l.chars[k];
          if (!c.inCode && !c.isSpace && _KANJI_RE.test(c.ch) && c.spanPx > 0) {
            kanjiPitchesEm.push(c.spanPx / fs);
          }
        }
        return {
          ...l,
          vis,
          visChars,
          allCode,
          kanjiPitchesEm,
          spanPx: l.end - l.start,
        };
      })
      .filter((l) => l.vis.length > 0),
  };
}

function _buildLastLineSlices(lastLineChars) {
  // Exclude the very last visible grapheme on the line so trailing letter-spacing never overhangs.
  let lastVisIdx = -1;
  for (let i = lastLineChars.length - 1; i >= 0; i--) {
    if (!lastLineChars[i].isSpace) {
      lastVisIdx = i;
      break;
    }
  }
  const slices = [];
  let slotCount = 0;
  for (let i = 0; i < lastLineChars.length; i++) {
    const c = lastLineChars[i];
    if (i === lastVisIdx || c.isProtected || c.isSpace) continue;
    slotCount++;
    const prev = slices[slices.length - 1];
    if (prev && prev.node === c.node && prev.endU16 === c.startU16) {
      prev.endU16 = c.endU16;
    } else {
      slices.push({ node: c.node, startU16: c.startU16, endU16: c.endU16 });
    }
  }
  return { slices, slotCount };
}

function _onlyWbrBetween(prevNode, nextNode) {
  if (!prevNode || !nextNode || prevNode.parentNode !== nextNode.parentNode) return false;
  let cur = prevNode.nextSibling;
  while (cur && cur !== nextNode) {
    if (cur.nodeType === 1 && cur.tagName === "WBR") {
      cur = cur.nextSibling;
      continue;
    }
    if (cur.nodeType === 3 && !(cur.nodeValue || "").replace(/[\u2060\u200b]+/g, "")) {
      cur = cur.nextSibling;
      continue;
    }
    return false;
  }
  return cur === nextNode;
}

function _wrapLastLineSlices(slices, targetLsEm) {
  if (!slices.length) return;
  const lsVal = `${Number(targetLsEm.toFixed(4))}em`;

  // Step 1: Split boundary Text nodes in reverse document order so offsets on shared Text nodes stay exact.
  const exactNodes = new Array(slices.length);
  for (let i = slices.length - 1; i >= 0; i--) {
    const { node, startU16, endU16 } = slices[i];
    if (!node || !node.parentNode) continue;
    const len = node.nodeValue ? node.nodeValue.length : 0;
    const s = Math.max(0, Math.min(startU16, len));
    const e = Math.max(s, Math.min(endU16, len));
    if (e <= s) continue;
    if (e < len) node.splitText(e);
    exactNodes[i] = s > 0 ? node.splitText(s) : node;
  }

  // Step 2: Group contiguous sibling slices separated only by `<wbr>` into a SINGLE span per parent run.
  const groups = [];
  for (let i = 0; i < exactNodes.length; i++) {
    const tNode = exactNodes[i];
    if (!tNode || !tNode.parentNode) continue;
    const prevGrp = groups[groups.length - 1];
    if (prevGrp && _onlyWbrBetween(prevGrp.endNode, tNode)) {
      prevGrp.endNode = tNode;
    } else {
      groups.push({ parent: tNode.parentNode, startNode: tNode, endNode: tNode });
    }
  }

  for (const grp of groups) {
    const { parent, startNode, endNode } = grp;
    if (!parent || startNode.parentNode !== parent || endNode.parentNode !== parent) continue;
    const span = document.createElement("span");
    span.setAttribute("data-ed-last-line", "1");
    span.style.letterSpacing = lsVal;
    parent.insertBefore(span, startNode);
    let cur = startNode;
    while (cur) {
      const next = cur === endNode ? null : cur.nextSibling;
      span.appendChild(cur);
      if (cur === endNode) break;
      cur = next;
    }
  }
}

function _applyLastLinePitchMatch(el, gSeg, range, isVertical, bestFitDeltaEm, opts = {}) {
  const detail = _measureDetailedLinesForLastLine(el, gSeg, range, isVertical);
  const { fs, lsPx, lines } = detail;
  if (lines.length < 2) return false;

  const lastLn = lines[lines.length - 1];
  if (lastLn.vis.length < 3) return false;

  const cs = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const padStart = parseFloat(isVertical ? cs.paddingTop : cs.paddingLeft) || 0;
  const padEnd = parseFloat(isVertical ? cs.paddingBottom : cs.paddingRight) || 0;
  const contentDimPx = (isVertical ? box.height : box.width) - padStart - padEnd;
  if (contentDimPx < 120) return false;

  const lsTotalEm = lsPx / fs;
  const cssFitOffsetEm = parseFloat(cs.getPropertyValue("--ed-fit-offset")) || 0;
  const activeFitEm = bestFitDeltaEm || cssFitOffsetEm;
  // Never allow negative micro-fitting (`--ed-fit-offset` or print `.fit-tight-*`) to depress base tracking below 0em.
  const lsBaseEm = Math.max(0, lsTotalEm - activeFitEm);
  const expansions = [];

  for (let i = 0; i < lines.length - 1; i++) {
    const ln = lines[i];
    if (ln.allCode || ln.vis.length < 4 || ln.spanPx < contentDimPx * 0.85) continue;
    if (ln.kanjiPitchesEm.length >= 1) {
      const sorted = ln.kanjiPitchesEm.slice().sort((a, b) => a - b);
      const mid = sorted.length >> 1;
      const medPitch = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
      expansions.push(medPitch - (1.0 + lsTotalEm));
    } else {
      const natPx = _estimateLineNaturalEm(ln.vis) * fs + ln.vis.length * lsPx;
      expansions.push((ln.spanPx - natPx) / Math.max(1, ln.vis.length - 1) / fs);
    }
  }
  if (!expansions.length) return false;

  const repExpansionEm = computeRepresentativeExpansion(expansions);
  const { slices, slotCount } = _buildLastLineSlices(lastLn.chars);
  if (!slices.length || slotCount < 1) return false;

  const budgetRatio = typeof opts.lastLineBudgetRatio === "number" ? opts.lastLineBudgetRatio : 0.95;
  const target = computeLastLineTarget({
    lsTotalEm,
    lsBaseEm,
    repExpansionEm,
    lastSpanPx: lastLn.spanPx,
    contentDimPx,
    lastSlots: slotCount,
    fontSizePx: fs,
    budgetRatio,
  });
  if (!target.apply) return false;

  const baseLineCount = lines.length;
  _wrapLastLineSlices(slices, target.targetLsEm);

  // Layer 2 guard: verify zero accidental line wrap; back off once at 0.5x delta or revert completely.
  const after = _measureParagraphHakogumi(el, gSeg, range, isVertical);
  if (after.lineCount <= baseLineCount) return true;

  unwrapLastLineSpans(el);
  const halfDelta = target.deltaEm * 0.5;
  if (halfDelta >= 0.006) {
    const retryDetail = _measureDetailedLinesForLastLine(el, gSeg, range, isVertical);
    if (retryDetail.lines.length === baseLineCount) {
      const retryLast = retryDetail.lines[retryDetail.lines.length - 1];
      const retrySlices = _buildLastLineSlices(retryLast.chars).slices;
      if (retrySlices.length) {
        _wrapLastLineSlices(retrySlices, lsTotalEm + halfDelta);
        const after2 = _measureParagraphHakogumi(el, gSeg, range, isVertical);
        if (after2.lineCount <= baseLineCount) return true;
        unwrapLastLineSpans(el);
      }
    }
  }
  return false;
}

/**
 * W3C JLReq-compliant responsive Hakogumi micro-fitter (both horizontal-tb AND vertical-rl!):
 * Capped at crowding-safe `-0.038em .. +0.042em` on CJK inter-character spacing while `.ed-latin`
 * and `.ed-tcy` remain strictly locked at `0em` (JLReq §3.2.6: never expand inside Western words).
 * Optionally matches justified final-line character pitch to the representative pitch of preceding
 * justified lines (automatically skipped on React-managed elements unless opted in).
 */
export function fitProseParagraphs(root = typeof document !== "undefined" ? document : null, opts = {}) {
  if (!root || typeof document === "undefined") return 0;
  const sel = typeof opts.selector === "string" && opts.selector ? opts.selector : _DEFAULT_SELECTOR;
  const blocks = root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
  if (!blocks.length) return 0;

  const allowFitOffset = opts.fitOffset !== false;
  const matchLastLineOpt = opts.matchLastLine !== undefined ? opts.matchLastLine : true;
  const forceRefit = Boolean(opts.force);

  const range = document.createRange();
  const candidates = [-0.008, -0.016, -0.024, -0.032, -0.038, 0.012, 0.022, 0.032, 0.042];
  let adjusted = 0;

  for (const el of blocks) {
    if (el.closest("pre, code, svg, .not-prose")) continue;
    if ((el.tagName === "LI" || el.tagName === "BLOCKQUOTE") && el.querySelector("p")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.textAlign !== "justify") continue;
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const rect = el.getBoundingClientRect();
    const dim = Math.round(isVertical ? rect.height : rect.width);
    if (dim < 120) continue;

    const baseTrack = `${cs.getPropertyValue("--ed-tracking")}|${cs.getPropertyValue("--ed-prose-tracking")}|${cs.getPropertyValue("--ed-tone-offset")}|${cs.getPropertyValue("--ed-irradiation-offset")}`;
    const fitKey = `${dim}|${cs.fontSize}|${cs.fontFamily}|${cs.writingMode}|${baseTrack}|${(el.textContent || "").length}`;
    if (!forceRefit && el._edFitDim === dim && el._edFitKey === fitKey) continue;

    unwrapLastLineSpans(el);

    let bestDelta = 0;
    let changed = false;

    if (allowFitOffset) {
      el.style.removeProperty("--ed-fit-offset");
      const base = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
      if (base.lineCount >= 2 && !(base.maxStretch <= 0.165 && base.minExtra >= -0.025 && base.lastCoreLen > 3)) {
        const scoreOf = (m, delta) =>
          Math.max(0, m.maxStretch - 0.15) * 25 +
          Math.max(0, -0.02 - m.minExtra) * 45 +
          m.maxStretch +
          (m.lastCoreLen > 0 && m.lastCoreLen <= 3 ? (4 - m.lastCoreLen) * 6 : 0) +
          Math.abs(delta) * 0.9;

        let bestScore = scoreOf(base, 0);
        for (const d of candidates) {
          el.style.setProperty("--ed-fit-offset", `${d}em`);
          const m = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
          const sc = scoreOf(m, d);
          if (sc < bestScore - 0.005) {
            bestScore = sc;
            bestDelta = d;
            if (m.maxStretch <= 0.145 && m.minExtra >= -0.015 && m.lastCoreLen > 3 && Math.abs(d) <= 0.016) {
              break;
            }
          }
        }

        if (bestDelta !== 0) {
          el.style.setProperty("--ed-fit-offset", `${bestDelta}em`);
          changed = true;
        } else {
          el.style.removeProperty("--ed-fit-offset");
        }
      }
    }

    const canWrapLastLine =
      matchLastLineOpt === "force" ||
      (matchLastLineOpt !== false &&
        (!isReactManagedElement(el) || el.hasAttribute("data-ed-static-dom")));
    if (canWrapLastLine) {
      if (_applyLastLinePitchMatch(el, _GRAPHEME_SEG, range, isVertical, bestDelta, opts)) {
        changed = true;
      }
    }

    if (changed) adjusted++;
    el._edFitDim = dim;
    el._edFitKey = fitKey;
  }
  return adjusted;
}

export function observeProseHakogumi(root = typeof document !== "undefined" ? document : null, opts = {}) {
  if (!root || typeof document === "undefined") return () => {};
  let disposed = false;
  let isFitting = false;
  let scheduledId = null;
  let pendingForce = false;

  const runFit = (force = false) => {
    if (disposed || isFitting) return;
    isFitting = true;
    try {
      fitProseParagraphs(root, force ? { ...opts, force: true } : opts);
    } finally {
      isFitting = false;
    }
  };

  const scheduleFit = (force = false) => {
    if (disposed || isFitting) return;
    if (force) pendingForce = true;
    if (scheduledId !== null) return;
    const exec = () => {
      scheduledId = null;
      const f = pendingForce;
      pendingForce = false;
      runFit(f);
    };
    if (typeof requestAnimationFrame === "function") {
      scheduledId = requestAnimationFrame(exec);
    } else {
      scheduledId = setTimeout(exec, 16);
    }
  };

  runFit(false);

  const cleanups = [];

  if (typeof ResizeObserver !== "undefined") {
    const target = root === document ? document.documentElement : root;
    const initRect = target.getBoundingClientRect();
    let lastW = Math.round(initRect.width);
    let lastH = Math.round(initRect.height);
    const ro = new ResizeObserver(() => {
      if (isFitting) return;
      const r = target.getBoundingClientRect();
      const curW = Math.round(r.width);
      const curH = Math.round(r.height);
      if (curW !== lastW || curH !== lastH) {
        lastW = curW;
        lastH = curH;
        scheduleFit(false);
      }
    });
    ro.observe(target);
    cleanups.push(() => ro.disconnect());
  }

  if (typeof MutationObserver !== "undefined") {
    const obsTarget = root === document ? document.body || document.documentElement : root;
    if (obsTarget) {
      const mo = new MutationObserver(() => {
        if (isFitting) return;
        scheduleFit(false);
      });
      mo.observe(obsTarget, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          "class",
          "style",
          "hidden",
          "open",
          "aria-hidden",
          "data-theme",
          "data-ed-preset",
          "data-ed-tone",
        ],
      });
      cleanups.push(() => mo.disconnect());
    }
  }

  if (typeof root.addEventListener === "function") {
    const onToggle = () => scheduleFit(false);
    root.addEventListener("toggle", onToggle, true);
    cleanups.push(() => root.removeEventListener("toggle", onToggle, true));
  }

  if (document.fonts) {
    const onFontsLoaded = () => scheduleFit(true);
    if (typeof document.fonts.addEventListener === "function") {
      document.fonts.addEventListener("loadingdone", onFontsLoaded);
      cleanups.push(() => document.fonts.removeEventListener("loadingdone", onFontsLoaded));
    }
    if (document.fonts.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready.then(() => {
        if (!disposed) scheduleFit(true);
      });
    }
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => scheduleFit(true);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onScheme);
      cleanups.push(() => mq.removeEventListener("change", onScheme));
    }
  }

  return () => {
    disposed = true;
    if (scheduledId !== null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(scheduledId);
      else clearTimeout(scheduledId);
      scheduledId = null;
    }
    for (const fn of cleanups) {
      try {
        fn();
      } catch {}
    }
  };
}
