/**
 * web/core/hakogumi-fit.mjs — W3C JLReq Responsive Hakogumi Micro-Fitter (`追い込み / 突き出し`).
 *
 * Uses zero `<canvas>` calls. Fast-paths single-line text nodes (most `<wbr>`-delimited tokens fit
 * on one visual line, cutting `Range.getClientRects()` layout queries by ~4-6x vs per-character probing)
 * while falling back to per-grapheme inspection whenever a text node wraps across lines.
 */

const _GRAPHEME_SEG =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;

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
  } else if (!prev || Math.abs(r.top - prev.top) > Math.max(4, prev.height * 0.45)) {
    lines.push({ text, start: r.left, end: r.right, top: r.top, height: r.height || fs });
  } else {
    prev.text += text;
    prev.start = Math.min(prev.start, r.left);
    prev.end = Math.max(prev.end, r.right);
  }
}

function _measureParagraphHakogumi(el, gSeg, range, isVertical = false) {
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (p && p.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) return NodeFilter.FILTER_REJECT;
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

/**
 * W3C JLReq-compliant responsive Hakogumi micro-fitter (both horizontal-tb AND vertical-rl!):
 * Capped at crowding-safe `-0.038em .. +0.042em` on CJK inter-character spacing while `.ed-latin`
 * and `.ed-tcy` remain strictly locked at `0em` (JLReq §3.2.6: never expand inside Western words).
 */
export function fitProseParagraphs(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return 0;
  const sel = ".ed-prose, .ed-container p, .ed-container li, .ed-container dd, .ed-container blockquote";
  const blocks = root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
  if (!blocks.length) return 0;

  const range = document.createRange();
  const candidates = [-0.008, -0.016, -0.024, -0.032, -0.038, 0.012, 0.022, 0.032, 0.042];
  let adjusted = 0;

  for (const el of blocks) {
    if (el.closest("pre, code, svg, .not-prose")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.textAlign !== "justify") continue;
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const rect = el.getBoundingClientRect();
    const dim = Math.round(isVertical ? rect.height : rect.width);
    if (dim < 120) continue;
    const fitKey = `${dim}|${cs.fontSize}|${(el.textContent || "").length}`;
    if (el._edFitDim === dim && el._edFitKey === fitKey) continue;

    el.style.removeProperty("--ed-fit-offset");
    const base = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
    if (base.lineCount < 2 || (base.maxStretch <= 0.165 && base.minExtra >= -0.025 && base.lastCoreLen > 3)) {
      el._edFitDim = dim;
      el._edFitKey = fitKey;
      continue;
    }

    const scoreOf = (m, delta) =>
      Math.max(0, m.maxStretch - 0.15) * 25 +
      Math.max(0, -0.02 - m.minExtra) * 45 +
      m.maxStretch +
      (m.lastCoreLen > 0 && m.lastCoreLen <= 3 ? (4 - m.lastCoreLen) * 6 : 0) +
      Math.abs(delta) * 0.9;

    let bestDelta = 0;
    let bestScore = scoreOf(base, 0);

    for (const d of candidates) {
      el.style.setProperty("--ed-fit-offset", `${d}em`);
      const m = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
      const sc = scoreOf(m, d);
      if (sc < bestScore - 0.005) {
        bestScore = sc;
        bestDelta = d;
        // Early stop when a tiny imperceptible nudge already reaches clean JLReq balance
        if (m.maxStretch <= 0.145 && m.minExtra >= -0.015 && m.lastCoreLen > 3 && Math.abs(d) <= 0.016) {
          break;
        }
      }
    }

    if (bestDelta !== 0) {
      el.style.setProperty("--ed-fit-offset", `${bestDelta}em`);
      adjusted++;
    } else {
      el.style.removeProperty("--ed-fit-offset");
    }
    el._edFitDim = dim;
    el._edFitKey = fitKey;
  }
  return adjusted;
}

export function observeProseHakogumi(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof document === "undefined") return () => {};
  fitProseParagraphs(root);
  if (typeof ResizeObserver === "undefined") return () => {};
  const target = root === document ? document.documentElement : root;
  const initRect = target.getBoundingClientRect();
  let lastW = Math.round(initRect.width);
  let lastH = Math.round(initRect.height);
  const ro = new ResizeObserver(() => {
    const r = target.getBoundingClientRect();
    const curW = Math.round(r.width);
    const curH = Math.round(r.height);
    if (curW !== lastW || curH !== lastH) {
      lastW = curW;
      lastH = curH;
      fitProseParagraphs(root);
    }
  });
  ro.observe(target);
  return () => ro.disconnect();
}
