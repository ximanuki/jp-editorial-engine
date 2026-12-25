/**
 * web/core/hakogumi-fit.mjs — W3C JLReq Responsive Hakogumi Micro-Fitter (`追い込み / 突き出し`),
 * Pitch-Dispersion-Aware Scoring (Stage 1), Knuth-Plass Paragraph Composer (Stage 2),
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

/** Default cap for the per-paragraph Stage 1 tracking offset (`--ed-fit-offset`), in em. */
export const FIT_OFFSET_MAX_EM = 0.016;
/** Tracking up to this much may be taken away whole, though it is more than `FIT_OFFSET_MAX_EM` (see `_withSolidOffset`). */
const SOLID_OFFSET_MAX_EM = 0.028;
/** The same, where a dark background or a tone has added to the tracking. */
const SOLID_OFFSET_MAX_EM_ADDED = 0.02;
/** Taken away on top of the tracking for solid setting. Chromium rounds the width of every run of text (between two `<wbr>`,
 * or in a `<span>`) up to 1/64px, so at a tracking of exactly 0 a line of N characters can come out wider than N em. */
const SOLID_OFFSET_SPARE_EM = 0.0002;

const _KP_OPAQUE_SEL = "code, .ed-tcy, .ed-nowrap, .nowrap, ruby";
const _KP_PROTECTED_INLINE_SEL =
  "code, .ed-latin, .ed-latin-pure, .ed-caps, .ed-caps-phrase, .ed-caps-optical, .ed-tcy, .ed-nowrap, .nowrap, ruby";
const _KP_SKIP_BLOCK_DESC_SEL = "br, img, svg, table, input, button, textarea, select";

const _KANJI_RE = /^[\u4e00-\u9fff]$/;
const _OPEN_PUNCT = "「『（【〔〈《";
const _CLOSE_PUNCT = "、。，．！？）」』】〕〉》・：；";
const _CORE_STRIP_RE =
  /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g;
const _INTERNAL_BREAK_HINT_RE = /[ \t、。，．！？）」』】〕〉》「『（【〔〈《・：；\-/]/;

function _estimateLineNaturalEm(visStr, isVertical = false) {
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

function _stripCorePunct(str) {
  return String(str || "").replace(_CORE_STRIP_RE, "");
}

function _medianNumber(arr) {
  if (!arr.length) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

/**
 * Pure helper (Stage 1): compute inter-line pitch dispersion statistics (`min`, `max`, `mean`,
 * `spread`, `stdDev`) across valid justified preceding lines `0..N-2`.
 *
 * @param {number[]} lineExpansions
 * @returns {{ count: number, min: number, max: number, mean: number, spread: number, stdDev: number }}
 */
export function computePitchDispersion(lineExpansions) {
  if (!Array.isArray(lineExpansions) || lineExpansions.length === 0) {
    return { count: 0, min: 0, max: 0, mean: 0, spread: 0, stdDev: 0 };
  }
  const vals = [];
  for (let i = 0; i < lineExpansions.length; i++) {
    const v = lineExpansions[i];
    if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
  }
  const n = vals.length;
  if (n === 0) {
    return { count: 0, min: 0, max: 0, mean: 0, spread: 0, stdDev: 0 };
  }
  let min = vals[0];
  let max = vals[0];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = vals[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = vals[i] - mean;
    varSum += d * d;
  }
  return {
    count: n,
    min,
    max,
    mean,
    spread: max - min,
    stdDev: Math.sqrt(varSum / n),
  };
}

/**
 * Pure helper (Stage 1): pitch-dispersion-aware candidate scoring for `--ed-fit-offset`.
 * Minimizes paragraph-wide pitch unevenness (`spread` + `stdDev`), worst-line rivers, crowding,
 * and widows while preferring line-count preservation and smaller `|deltaEm|` on ties.
 */
export function scoreHakogumiCandidate(metrics, deltaEm = 0, baseMetrics = null) {
  if (!metrics) return Infinity;
  const maxStretch = typeof metrics.maxStretch === "number" ? metrics.maxStretch : 0;
  const minExtra = typeof metrics.minExtra === "number" ? metrics.minExtra : 0;
  const lastCoreLen = typeof metrics.lastCoreLen === "number" ? metrics.lastCoreLen : 99;
  const lineCount = typeof metrics.lineCount === "number" ? metrics.lineCount : 0;
  const exps = Array.isArray(metrics.lineExpansions) ? metrics.lineExpansions : [];
  const disp = computePitchDispersion(exps);
  const spread = typeof metrics.pitchSpread === "number" ? metrics.pitchSpread : disp.spread;
  const stdDev = typeof metrics.pitchStdDev === "number" ? metrics.pitchStdDev : disp.stdDev;

  const contentDimPx = Number(metrics.contentDimPx ?? baseMetrics?.contentDimPx) || 0;
  const fs = Number(metrics.fs ?? baseMetrics?.fs) || 16;
  const stretchLimit =
    contentDimPx > 0 ? Math.max(0.19, 5.2 / Math.max(12, contentDimPx / fs)) : 0.22;

  let score =
    Math.max(0, maxStretch - 0.15) * 28 +
    Math.max(0, -0.02 - minExtra) * 45 +
    Math.max(0, maxStretch) +
    spread * 6.0 +
    stdDev * 10.0 +
    (lastCoreLen > 0 && lastCoreLen <= 3 ? (4 - lastCoreLen) * 6 : 0) +
    Math.abs(deltaEm) * 0.9;

  if (baseMetrics) {
    const baseExps = Array.isArray(baseMetrics.lineExpansions) ? baseMetrics.lineExpansions : [];
    const baseDisp = computePitchDispersion(baseExps);
    const countAbove = (arr, t) => {
      let c = 0;
      for (let i = 0; i < arr.length; i++) if (arr[i] > t) c++;
      return c;
    };
    const baseStretched = countAbove(baseExps, stretchLimit);
    const candStretched = countAbove(exps, stretchLimit);
    const baseOver25 = countAbove(baseExps, 0.25);
    const candOver25 = countAbove(exps, 0.25);

    if (candStretched > baseStretched) {
      score += (candStretched - baseStretched) * 14.0;
    }
    if (candOver25 > baseOver25) {
      score += (candOver25 - baseOver25) * 18.0;
    }

    if (typeof baseMetrics.lineCount === "number" && lineCount !== baseMetrics.lineCount) {
      const baseHasWidow = baseMetrics.lastCoreLen > 0 && baseMetrics.lastCoreLen <= 3;
      const solvedWidow = baseHasWidow && lastCoreLen > 3;
      const baseHasSevereRiver = (baseMetrics.maxStretch || 0) > 0.165;
      const solvedSevereRiver =
        baseHasSevereRiver &&
        maxStretch < (baseMetrics.maxStretch || 0) * 0.78 &&
        candStretched <= baseStretched &&
        candOver25 <= baseOver25;
      const baseHasSevereCrowd = (baseMetrics.minExtra || 0) < -0.025;
      if (lineCount > baseMetrics.lineCount) {
        const degradedCleanLines =
          candStretched > baseStretched ||
          candOver25 > baseOver25 ||
          (baseExps.length > 0 && exps.length > 0 && disp.min > baseDisp.min + 0.08 && !solvedWidow && !solvedSevereRiver);
        const perLinePen = degradedCleanLines ? 32.0 : solvedWidow || solvedSevereRiver ? 1.4 : 10.0;
        score += (lineCount - baseMetrics.lineCount) * perLinePen;
      } else if (!baseHasWidow && !baseHasSevereRiver && !baseHasSevereCrowd) {
        score += (baseMetrics.lineCount - lineCount) * 0.65;
      }
    }
  }
  return score;
}

/**
 * Pure helper (Stage 2): Knuth-Plass dynamic programming paragraph composer.
 * Preserves the exact target line count `N` while minimizing sum of squared deviation
 * `sum_k (e_k - targetAvg)^2` plus river/widow penalties across justified lines `0..N-2`.
 *
 * @param {Array<{startPx:number,endPx:number,visLen:number,coreLen:number,justSlots:number,allCode?:boolean,spaceAfter?:boolean,insideProtectedAfter?:boolean}>} segments
 * @param {object} opts
 */
export function solveKnuthPlassLineBreaks(segments, opts = {}) {
  if (!Array.isArray(segments) || segments.length === 0) return null;
  const M = segments.length;
  const N = opts.targetLines | 0;
  const contentDimPx = Number(opts.contentDimPx) || 0;
  const fontSizePx = Number(opts.fontSizePx) || 16;
  const textIndentPx = Number(opts.textIndentPx) || 0;
  const minLastCore = typeof opts.minLastCore === "number" ? opts.minLastCore : 4;
  const safetyMarginPx =
    typeof opts.safetyMarginPx === "number" ? opts.safetyMarginPx : Math.max(1.0, fontSizePx * 0.08);
  const maxCompressionEm = typeof opts.maxCompressionEm === "number" ? opts.maxCompressionEm : -0.02;
  const softBreakCost = typeof opts.softBreakCost === "number" ? opts.softBreakCost : 0.012;
  const innerBreakCost = typeof opts.innerBreakCost === "number" ? opts.innerBreakCost : 0.4;
  const linkBreakCost = typeof opts.linkBreakCost === "number" ? opts.linkBreakCost : LINK_BREAK_COST;

  if (N < 2 || M < N || contentDimPx <= 0 || fontSizePx <= 0) return null;

  const maxFitPx = contentDimPx - safetyMarginPx;
  const cumVis = new Int32Array(M + 1);
  const cumCore = new Int32Array(M + 1);
  const cumSlots = new Int32Array(M + 1);
  const cumSpace = new Int32Array(M + 1);
  const cumNonCode = new Int32Array(M + 1);

  for (let i = 0; i < M; i++) {
    const s = segments[i];
    cumVis[i + 1] = cumVis[i] + (s.visLen | 0);
    cumCore[i + 1] = cumCore[i] + (s.coreLen | 0);
    cumSlots[i + 1] = cumSlots[i] + (s.justSlots | 0);
    cumSpace[i + 1] = cumSpace[i] + (s.spaceAfter ? 1 : 0);
    cumNonCode[i + 1] = cumNonCode[i] + (s.allCode ? 0 : 1);
  }

  const lineInfo = (i, j, isFirst) => {
    const natPx = segments[j].endPx - segments[i].startPx + (isFirst ? textIndentPx : 0);
    const visLen = cumVis[j + 1] - cumVis[i];
    const coreLen = cumCore[j + 1] - cumCore[i];
    const allCode = cumNonCode[j + 1] - cumNonCode[i] === 0;
    const internalSpaces = cumSpace[j] - cumSpace[i];
    const rawSlots = cumSlots[j + 1] - cumSlots[i] + internalSpaces;
    const slots = Math.max(1, rawSlots - (segments[j].allCode ? 0 : 1));
    const expEm = (contentDimPx - natPx) / (slots * fontSizePx);
    return { natPx, visLen, coreLen, allCode, slots, expEm };
  };

  // Build adaptive target-expansion anchors capped safely below the column's aesthetic stretch limit
  // so the DP never intentionally stretches healthy lines into rivers to match an unfixable outlier.
  const capEm = Math.max(12, contentDimPx / fontSizePx);
  const stretchLimit = Math.max(0.19, 5.2 / capEm);
  const maxAnchor = Math.max(0.14, stretchLimit * 0.92);
  const baseMean =
    typeof opts.baselineMeanExp === "number" && Number.isFinite(opts.baselineMeanExp)
      ? Math.max(0, Math.min(maxAnchor, opts.baselineMeanExp))
      : 0.05;
  const rawAnchors = [0.015, 0.035, 0.06, 0.095, baseMean, Math.min(maxAnchor, baseMean * 1.15)];
  if (
    typeof opts.baselineMinExp === "number" &&
    typeof opts.baselineMaxExp === "number" &&
    Number.isFinite(opts.baselineMinExp) &&
    Number.isFinite(opts.baselineMaxExp)
  ) {
    const mid = Math.max(0, Math.min(maxAnchor, (opts.baselineMinExp + opts.baselineMaxExp) * 0.5));
    rawAnchors.push(mid);
  }
  rawAnchors.sort((a, b) => a - b);
  const anchors = [];
  for (let i = 0; i < rawAnchors.length; i++) {
    if (!anchors.length || rawAnchors[i] - anchors[anchors.length - 1] >= 0.01) {
      anchors.push(rawAnchors[i]);
    }
  }

  let bestResult = null;
  const INF = 1e15;
  const riverThresh1 = Math.min(stretchLimit * 0.85, Math.max(0.145, baseMean + 0.04));
  const riverThresh2 = stretchLimit;
  const meanCap = Math.min(stretchLimit * 0.85, Math.max(0.11, baseMean + 0.04));

  for (let aIdx = 0; aIdx < anchors.length; aIdx++) {
    const targetAvg = anchors[aIdx];
    const dp = new Array(N + 1);
    const prevBreak = new Array(N + 1);
    for (let l = 0; l <= N; l++) {
      dp[l] = new Float64Array(M);
      dp[l].fill(INF);
      prevBreak[l] = new Int32Array(M);
      prevBreak[l].fill(-1);
    }

    // Unified DP for justified lines `1 .. N-1`
    for (let line = 1; line <= N - 1; line++) {
      const minStart = line === 1 ? 0 : line - 1;
      const maxStart = line === 1 ? 0 : M - (N - line + 1);
      const maxEnd = M - (N - line) - 1;
      for (let i = minStart; i <= maxStart; i++) {
        const baseCost = line === 1 ? 0 : dp[line - 1][i - 1];
        if (baseCost >= INF * 0.5) continue;
        for (let j = i; j <= maxEnd; j++) {
          const info = lineInfo(i, j, line === 1);
          if (j > i && info.natPx > maxFitPx) break;
          if (j > i && info.expEm < maxCompressionEm) continue;
          // Must-Fix #2: never strand a short all-code / zero-slot unexpandable token alone on a non-final line
          // where CSS justification cannot stretch it to the right/bottom edge (causes a mid-paragraph ragged void).
          if ((info.allCode || info.slots <= 1) && info.natPx < contentDimPx * 0.88) continue;
          const singleOversize = j === i && info.natPx > contentDimPx + 2;
          const effExp = singleOversize || info.allCode ? targetAvg : info.expEm;
          const diff = effExp - targetAvg;
          let cost = baseCost + diff * diff;
          if (!singleOversize && !info.allCode) {
            if (effExp > riverThresh1) {
              const r1 = effExp - riverThresh1;
              cost += r1 * r1 * 10;
            }
            if (effExp > 0.22) {
              const r22 = effExp - 0.22;
              cost += r22 * r22 * 40;
            }
            // Must-Fix #1: discrete per-line severe river surcharge prevents trading 1 river for 2-3 new rivers
            if (effExp > 0.25) cost += 0.22;
            if (effExp > riverThresh2) {
              const r2 = effExp - riverThresh2;
              cost += 0.35 + r2 * r2 * 60;
            }
            if (info.visLen < 4 && effExp > 0.2) cost += 50;
          }
          if (segments[j].insideProtectedAfter) cost += 0.002;
          // Ending a line at a soft fold starts the next one with a particle: only worth it for a real gain.
          if (segments[j].softAfter) cost += softBreakCost;
          // Ending a line at an inner fold splits a word (`問い／合わせ`): a last resort, worth it only where it takes
          // a line out of the range the river surcharges above punish.
          if (segments[j].innerAfter) cost += innerBreakCost;
          if (segments[j].linkAfter) cost += linkBreakCost;
          if (cost < dp[line][j]) {
            dp[line][j] = cost;
            prevBreak[line][j] = i - 1;
          }
        }
      }
    }

    // Line N (final unjustified line ending at M - 1)
    let bestLastPrev = -1;
    let bestFinalCost = INF;
    for (let i = N - 1; i <= M - 1; i++) {
      const baseCost = dp[N - 1][i - 1];
      if (baseCost >= INF * 0.5) continue;
      const info = lineInfo(i, M - 1, false);
      if (i < M - 1 && info.natPx > maxFitPx) continue;
      let cost = baseCost;
      if (info.coreLen > 0 && info.coreLen < minLastCore) {
        cost += (minLastCore - info.coreLen) * 25;
      }
      const fill = info.natPx / contentDimPx;
      if (fill > 0.96) {
        const ov = fill - 0.96;
        cost += ov * ov * 20;
      } else if (fill < 0.18) {
        const un = 0.18 - fill;
        cost += un * un * 0.5;
      }
      if (cost < bestFinalCost) {
        bestFinalCost = cost;
        bestLastPrev = i - 1;
      }
    }

    if (bestLastPrev < 0 || bestFinalCost >= INF * 0.5) continue;

    // Reconstruct breaks `[b_0, ..., b_{N-2}]`
    const breaks = new Array(N - 1);
    let cur = bestLastPrev;
    for (let l = N - 1; l >= 1; l--) {
      breaks[l - 1] = cur;
      cur = prevBreak[l][cur];
    }

    const lineRanges = [];
    const validExps = [];
    let maxStretch = 0;
    let minExtra = 0;
    let protectedSplits = 0;
    let innerSplits = 0;
    let linkSplits = 0;
    let sStart = 0;
    for (let l = 0; l < N; l++) {
      const sEnd = l < N - 1 ? breaks[l] : M - 1;
      lineRanges.push([sStart, sEnd]);
      const info = lineInfo(sStart, sEnd, l === 0);
      if (l < N - 1) {
        if (segments[sEnd].insideProtectedAfter) protectedSplits++;
        if (segments[sEnd].innerAfter) innerSplits++;
        if (segments[sEnd].linkAfter) linkSplits++;
        if (!info.allCode && info.visLen >= 4) validExps.push(info.expEm);
        if (!info.allCode && info.visLen >= 2) {
          if (info.expEm > maxStretch) maxStretch = info.expEm;
          if (info.expEm < minExtra) minExtra = info.expEm;
        }
      }
      sStart = sEnd + 1;
    }

    const lastRange = lineRanges[N - 1];
    const lastInfo = lineInfo(lastRange[0], lastRange[1], false);
    const disp = computePitchDispersion(validExps);
    let riverPen = 0;
    let over25Count = 0;
    let overStretchCount = 0;
    for (let k = 0; k < validExps.length; k++) {
      const e = validExps[k];
      if (e > riverThresh1) riverPen += (e - riverThresh1) * (e - riverThresh1) * 10;
      if (e > 0.22) riverPen += (e - 0.22) * (e - 0.22) * 40;
      if (e > 0.25) over25Count++;
      if (e > riverThresh2) {
        overStretchCount++;
        riverPen += (e - riverThresh2) * (e - riverThresh2) * 60;
      }
    }
    const widowPen =
      lastInfo.coreLen > 0 && lastInfo.coreLen < minLastCore ? (minLastCore - lastInfo.coreLen) * 25 : 0;
    const meanPen = disp.mean > meanCap ? (disp.mean - meanCap) * (disp.mean - meanCap) * 4 : 0;
    const trueObj =
      disp.stdDev * disp.stdDev * 14 +
      disp.spread * disp.spread * 6 +
      riverPen +
      over25Count * 0.35 +
      overStretchCount * 0.5 +
      widowPen +
      meanPen +
      protectedSplits * 0.002 +
      innerSplits * innerBreakCost +
      linkSplits * linkBreakCost;

    if (!bestResult || trueObj < bestResult.trueObj - 1e-9) {
      bestResult = {
        breaks,
        lineRanges,
        lineExpansions: validExps,
        dispersion: disp,
        maxStretch,
        minExtra,
        lastCoreLen: lastInfo.coreLen,
        lastFill: lastInfo.natPx / contentDimPx,
        trueObj,
      };
    }
  }

  return bestResult;
}

/**
 * What a break at a link fold (`report.／pdf`) costs a plan, in squared em like the openings of its lines: a space or a
 * `/` is taken instead where the lines come out about as closed.
 */
const LINK_BREAK_COST = 0.03;

/**
 * A line with two places to open is weighed as if it had three, one with a single place as if it had 2.5: wide as they
 * are, they are pauses between phrases. One hole still weighs more than the same slack in two (`橋を渡ると、　　　　古い`).
 */
const SEEN_FEW_PLACES = 3;
const SEEN_ONE_PLACE = 2.5;
/** A line with no place to open (Latin only) is weighed as if its slack went into this many. */
const SEEN_NO_PLACE = 8;

/**
 * Pure helper: how open a line looks, as the `em` of a line of Japanese text that is as conspicuous.
 *
 * What the eye catches first is a line whose characters stand apart one by one (`く　わ　し　い`): that is its opening,
 * slack over places. A single wide space (`詳細は　　https://…`) reads as a pause between two phrases, and a line of
 * Latin letters that ends short of the edge reads as ragged and has no hole in it at all. So the same slack weighs less
 * in them, and no line of Japanese text is opened to close one of those.
 *
 * @param {number} slackEm what the line lacks to the edge
 * @param {number} places where it can open
 * @param {number} [codeSpaces] spaces inside a `<code>`, which a browser opens where the line has nothing else
 * @returns {number}
 */
export function seenOpening(slackEm, places, codeSpaces = 0) {
  const few = Math.max(SEEN_FEW_PLACES, places || codeSpaces);
  return Math.max(0, slackEm) / (places === 1 ? SEEN_ONE_PLACE : places || codeSpaces ? few : SEEN_NO_PLACE);
}

/**
 * Pure helper: how wide a justified line opens, from its slack and what the browser can widen in it.
 * A browser opens the space after every Japanese character and every word space, and also the seam before a Japanese
 * character that follows Latin letters or figures (`80|名`). `peakEm` is the widest advance: a character after such a
 * seam carries both spaces in its own box, so audits that read glyph boxes see it twice as open as the eye does.
 *
 * @param {{ slackPx: number, units: number, endsWithUnit: boolean, seams: number, spaces: number, codeSpaces?: number }} line
 *        `codeSpaces`: spaces inside a `<code>`. The engine never widens them, but a browser does where a line has
 *        nothing else to open (`install　　　--save-dev`), so such a line has a hole and does not just end short
 * @param {number} fontSizePx
 * @param {{ afterUnitsOnly?: boolean }} [opts] `afterUnitsOnly`: the engine fills the line itself (Stage 4), which
 *        opens only the space after Japanese characters. In a line that has none (`form.pdf に`) the browser opens the
 *        word space, and that is a hole
 * @returns {{ openEm: number, peakEm: number, seenEm: number }} `seenEm`: how open it looks (`seenOpening`), which is what
 *          settings are compared by
 */
export function lineOpening(line, fontSizePx, opts = {}) {
  const slack = Math.max(0, line.slackPx);
  const own = line.units - (line.endsWithUnit ? 1 : 0);
  const gaps = opts.afterUnitsOnly ? own || line.spaces : own + line.seams + line.spaces;
  const slackEm = slack / (fontSizePx > 0 ? fontSizePx : 16);
  const openEm = slackEm / Math.max(1, gaps);
  return { openEm, peakEm: !opts.afterUnitsOnly && line.seams > 0 ? openEm * 2 : openEm, seenEm: seenOpening(slackEm, gaps, line.codeSpaces) };
}

/**
 * Pure helper: the line breaks that keep the widest line of a justified paragraph as closed as they can.
 *
 * `solveKnuthPlassLineBreaks` trades one open line against the evenness of all the others, which is right while every
 * line is within the allowance and wrong once one is not. Here the order is strict: (1) no line looks open past
 * `allowanceEm` (`seenOpening`), or as little past it as any plan with `targetLines` lines allows; (2) the same for the widest glyph
 * advance (`peakEm`); (3) among those plans, the most even one.
 *
 * @param {Array<{ startPx: number, endPx: number, fitEndPx?: number, coreLen: number, units: number, seams: number, spaces: number, firstUnit: boolean, lastUnit: boolean, spaceAfter?: boolean, softAfter?: boolean, innerAfter?: boolean, linkAfter?: boolean, codeAfter?: boolean, codeSpaces?: number, tracked?: number }>} segments
 *        `tracked`: characters the paragraph's own tracking reaches. `codeAfter`: a space inside a `<code>` follows
 * @param {{ targetLines: number, contentDimPx: number, fontSizePx: number, textIndentPx?: number, minLastCore?: number, allowanceEm?: number, afterUnitsOnly?: boolean, safetyMarginPx?: number, softBreakCost?: number, innerBreakCost?: number, linkBreakCost?: number, wholeWords?: boolean, offsetPx?: number }} opts
 *        `wholeWords`: never break inside a word. `offsetPx`: tracking the plan will be set with, on top of the measured
 *        widths. It decides what fits, and it opens a line as the justification does, so it counts as opening
 * @returns {{ breaks: number[], lineRanges: number[][], maxOpenEm: number, maxSeenEm: number, maxPeakEm: number, cost: number } | null}
 */
export function solveBreaksWithinAllowance(segments, opts = {}) {
  const M = Array.isArray(segments) ? segments.length : 0;
  const N = opts.targetLines | 0;
  const W = Number(opts.contentDimPx) || 0;
  const fs = Number(opts.fontSizePx) || 16;
  if (N < 2 || M < N || W <= 0) return null;
  const allowance = opts.allowanceEm > 0 ? opts.allowanceEm : 0.3;
  const minLastCore = Number.isFinite(opts.minLastCore) ? opts.minLastCore : 4;
  const maxFit = W - (Number.isFinite(opts.safetyMarginPx) ? opts.safetyMarginPx : Math.max(1, fs * 0.08));
  const softCost = Number.isFinite(opts.softBreakCost) ? opts.softBreakCost : 0.012;
  const innerCost = Number.isFinite(opts.innerBreakCost) ? opts.innerBreakCost : 0.4;
  const linkCost = Number.isFinite(opts.linkBreakCost) ? opts.linkBreakCost : LINK_BREAK_COST;
  const offsetPx = Number.isFinite(opts.offsetPx) ? opts.offsetPx : 0;

  // Every line a plan may use: `lines[i]` = the lines that start at segment i, `tail[i]` = segments i… fit as the last one
  const lines = [];
  const tail = [];
  for (let i = 0; i < M; i++) {
    lines.push([]);
    const indent = i === 0 ? Number(opts.textIndentPx) || 0 : 0;
    const L = { units: 0, seams: 0, spaces: 0, codeSpaces: 0 };
    let core = 0;
    let tracked = 0;
    let fits = true;
    for (let j = i; j < M; j++) {
      const g = segments[j];
      const prev = j > i ? segments[j - 1] : null;
      L.units += g.units;
      L.spaces += g.spaces + (prev && prev.spaceAfter ? 1 : 0);
      L.codeSpaces += (g.codeSpaces || 0) + (prev && prev.codeAfter ? 1 : 0);
      L.seams += g.seams + (prev && !prev.spaceAfter && !prev.lastUnit && g.firstUnit ? 1 : 0);
      core += g.coreLen;
      tracked += g.tracked || 0;
      const end = j === M - 1 ? g.endPx : Number.isFinite(g.fitEndPx) ? g.fitEndPx : g.endPx;
      if (end - segments[i].startPx + indent + offsetPx * tracked > maxFit) {
        fits = false;
        break;
      }
      if (j === M - 1) break;
      if (opts.wholeWords && g.innerAfter) continue;
      const slackPx = W - (g.endPx - segments[i].startPx + indent);
      const o = _openingWithOffset({ ...L, slackPx, endsWithUnit: g.lastUnit, tracked }, fs, offsetPx, opts);
      const fold = g.softAfter || g.codeAfter ? softCost : g.innerAfter ? innerCost : g.linkAfter ? linkCost : 0;
      // The widest advance of a line with few places weighs as little as the line itself
      const peak = o.openEm > 0 ? o.peakEm * (o.seenEm / o.openEm) : o.peakEm;
      lines[i].push({ j, open: o.openEm, seen: o.seenEm, peak, cost: o.seenEm * o.seenEm + fold });
    }
    tail.push(fits && core >= minLastCore);
  }

  // Backwards over the segments: `value(line, rest)` combines a line with the best of what follows it
  const run = (value, start) => {
    const best = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(Infinity));
    const next = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(-1));
    for (let i = 0; i < M; i++) if (tail[i]) best[1][i] = start;
    for (let n = 2; n <= N; n++) {
      for (let i = 0; i < M; i++) {
        for (const ln of lines[i]) {
          const rest = best[n - 1][ln.j + 1];
          if (rest === Infinity) continue;
          const v = value(ln, rest);
          if (v < best[n][i]) {
            best[n][i] = v;
            next[n][i] = ln.j;
          }
        }
      }
    }
    return { v: best[N][0], next };
  };
  const eps = 1e-9;
  const minSeen = run((ln, rest) => Math.max(ln.seen, rest), 0).v;
  if (minSeen === Infinity) return null;
  const seenCap = Math.max(allowance, minSeen) + eps;
  const minPeak = run((ln, rest) => (ln.seen > seenCap ? Infinity : Math.max(ln.peak, rest)), 0).v;
  const peakCap = Math.max(allowance, minPeak) + eps;
  const plan = run((ln, rest) => (ln.seen > seenCap || ln.peak > peakCap ? Infinity : ln.cost + rest), 0);

  const breaks = [];
  const lineRanges = [];
  let maxOpenEm = 0;
  let maxSeenEm = 0;
  let maxPeakEm = 0;
  let i = 0;
  for (let n = N; n >= 2; n--) {
    const j = plan.next[n][i];
    const ln = lines[i].find((x) => x.j === j);
    maxOpenEm = Math.max(maxOpenEm, ln.open);
    maxSeenEm = Math.max(maxSeenEm, ln.seen);
    maxPeakEm = Math.max(maxPeakEm, ln.peak);
    breaks.push(j);
    lineRanges.push([i, j]);
    i = j + 1;
  }
  lineRanges.push([i, M - 1]);
  return { breaks, lineRanges, maxOpenEm, maxSeenEm, maxPeakEm, cost: plan.v };
}

/**
 * `lineOpening` of a line set with `offsetPx` of tracking on its `tracked` characters. `slackPx` is what the bare text
 * leaves free, so the tracking counts as opening. A negative one takes room from every character and hands it to the
 * gaps, so those are read as they stand too.
 */
function _openingWithOffset(line, fs, offsetPx, opts) {
  const text = lineOpening(line, fs, opts);
  if (!offsetPx) return text;
  const asSet = lineOpening({ ...line, slackPx: line.slackPx - offsetPx * line.tracked }, fs, opts);
  const add = Math.max(0, offsetPx) / fs;
  return {
    openEm: Math.max(text.openEm, asSet.openEm + add),
    peakEm: Math.max(text.peakEm, asSet.peakEm + add),
    seenEm: Math.max(text.seenEm, asSet.seenEm + add),
  };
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

/**
 * Unwrap all Stage 2 Knuth-Plass `<span data-ed-kp-join="1">` glue spans, restore suppressed
 * `<wbr data-ed-kp-wbr="1">` nodes, and (unless `keepCodeMitigation` is set) remove oversized
 * `<code>` soft-break `<wbr data-ed-kp-codewbr="1">` hints and CSS `data-ed-kp-codewrap="1"` fallbacks.
 * Soft folds taken back by Stage 0 (`<wbr data-ed-soft="off">`) and link folds are put back too unless `keepSoftFolds` is set.
 */
export function unwrapParagraphBalance(el, opts = {}) {
  if (!el || !el.querySelectorAll) return 0;
  // Stage 4 (line fill, line-edge 和欧アキ) sits on top of Stage 2, so it goes first
  let count = unwrapLineFill(el);
  const joins = Array.from(el.querySelectorAll('span[data-ed-kp-join="1"]'));
  const touchedParents = new Set();
  for (let i = 0; i < joins.length; i++) {
    const sp = joins[i];
    const parent = sp.parentNode;
    if (!parent) continue;
    touchedParents.add(parent);
    while (sp.firstChild) {
      parent.insertBefore(sp.firstChild, sp);
    }
    parent.removeChild(sp);
    count++;
  }
  const wbrs = Array.from(el.querySelectorAll('wbr[data-ed-kp-wbr="1"]'));
  for (let i = 0; i < wbrs.length; i++) {
    const w = wbrs[i];
    w.removeAttribute("data-ed-kp-wbr");
    w.style.removeProperty("display");
    if (!w.getAttribute("style")?.trim()) w.removeAttribute("style");
    count++;
  }
  const added = Array.from(el.querySelectorAll('wbr[data-ed-kp-addwbr="1"]'));
  for (let i = 0; i < added.length; i++) added[i].remove();
  // Inner folds the composer turned on go back to dormant
  const innerOn = Array.from(el.querySelectorAll('wbr[data-ed-inner="on"]'));
  for (let i = 0; i < innerOn.length; i++) {
    innerOn[i].setAttribute("data-ed-inner", "");
    count++;
  }
  if (!opts.keepCodeMitigation) {
    const codeWbrs = Array.from(el.querySelectorAll('wbr[data-ed-kp-codewbr="1"]'));
    for (let i = 0; i < codeWbrs.length; i++) {
      const w = codeWbrs[i];
      const parent = w.parentNode;
      if (!parent) continue;
      touchedParents.add(parent);
      parent.removeChild(w);
      count++;
    }
    const codeWraps = Array.from(el.querySelectorAll('[data-ed-kp-codewrap="1"]'));
    for (let i = 0; i < codeWraps.length; i++) {
      const cEl = codeWraps[i];
      const prevOw = cEl.getAttribute("data-ed-kp-prev-ow");
      const prevWb = cEl.getAttribute("data-ed-kp-prev-wb");
      cEl.removeAttribute("data-ed-kp-codewrap");
      cEl.removeAttribute("data-ed-kp-prev-ow");
      cEl.removeAttribute("data-ed-kp-prev-wb");
      if (prevOw) cEl.style.overflowWrap = prevOw;
      else cEl.style.removeProperty("overflow-wrap");
      if (prevWb) cEl.style.wordBreak = prevWb;
      else cEl.style.removeProperty("word-break");
      if (!cEl.getAttribute("style")?.trim()) cEl.removeAttribute("style");
      count++;
    }
  }
  for (const p of touchedParents) {
    if (typeof p.normalize === "function") p.normalize();
  }
  // Soft folds the fitter took back (Stage 0) are runtime state too; the fitter's own mid-run calls keep them.
  if (!opts.keepSoftFolds) {
    count += unwrapSoftFolds(el);
    // (the fitter sets a paragraph with its link folds and without: which of the two is not for a stage to change)
    if (!opts.keepLinkFolds) {
      count += _setLinkFolds(el, false);
      count += _unwrapAutoBreaks(el);
    }
  }
  return count;
}

function _appendRectSegment(lines, text, r, fs, isVertical, frames, chunkMeta = null) {
  const prev = lines[lines.length - 1];
  const frame = _frameAt(frames, isVertical ? r.top : r.left);
  const isNew =
    !prev ||
    prev.frame !== frame ||
    (prev.boxOnly
      ? !_besideBox(prev, r, isVertical)
      : isVertical
        ? Math.abs((r.left + r.right) * 0.5 - prev.cx) > fs * 0.85
        : Math.abs((r.top + r.bottom) * 0.5 - prev.midY) > Math.max(4, fs * 0.45));
  if (isNew) {
    const line = isVertical
      ? { text, start: r.top, end: r.bottom, cx: (r.left + r.right) * 0.5, frame, chunks: [] }
      : {
          text,
          start: r.left,
          end: r.right,
          top: r.top,
          midY: (r.top + r.bottom) * 0.5,
          height: r.height || fs,
          frame,
          chunks: [],
        };
    if (chunkMeta) line.chunks.push(chunkMeta);
    lines.push(line);
  } else {
    if (prev.boxOnly) _settleOnText(prev, r, fs, isVertical);
    prev.text += text;
    prev.start = Math.min(prev.start, isVertical ? r.top : r.left);
    prev.end = Math.max(prev.end, isVertical ? r.bottom : r.right);
    if (chunkMeta) {
      const lastChunk = prev.chunks[prev.chunks.length - 1];
      if (
        lastChunk &&
        lastChunk.node === chunkMeta.node &&
        lastChunk.endU16 === chunkMeta.startU16 &&
        lastChunk.inCode === chunkMeta.inCode
      ) {
        lastChunk.endU16 = chunkMeta.endU16;
        lastChunk.raw += chunkMeta.raw;
      } else {
        prev.chunks.push(chunkMeta);
      }
    }
  }
}

/** Does `r` stand on the line of the box that `line` begins with (no text on it yet)? */
function _besideBox(line, r, isVertical) {
  const [lo, hi, start] = isVertical ? [r.left, r.right, r.top] : [r.top, r.bottom, r.left];
  return start >= line.end - 1 && lo < line.boxHi - 2 && hi > line.boxLo + 2;
}

function _settleOnText(line, r, fs, isVertical) {
  line.boxOnly = false;
  line.cx = (r.left + r.right) * 0.5;
  line.midY = (r.top + r.bottom) * 0.5;
  line.top = r.top;
  line.height = (isVertical ? r.width : r.height) || fs;
}

/** Set an atomic inline box (an icon, an `inline-block`) on its line. Returns the line. */
function _appendBox(lines, r, fs, isVertical, frames) {
  const [lo, hi, start, end] = isVertical ? [r.left, r.right, r.top, r.bottom] : [r.top, r.bottom, r.left, r.right];
  const frame = _frameAt(frames, start);
  const prev = lines[lines.length - 1];
  const mid = prev && (isVertical ? prev.cx : prev.midY);
  if (prev && prev.frame === frame && start >= prev.end - 1 && (prev.boxOnly ? _besideBox(prev, r, isVertical) : mid > lo - fs * 0.4 && mid < hi + fs * 0.4)) {
    prev.end = Math.max(prev.end, end);
    return prev;
  }
  const line = { text: "", start, end, top: r.top, midY: (r.top + r.bottom) * 0.5, cx: (r.left + r.right) * 0.5, height: hi - lo, frame, boxOnly: true, boxLo: lo, boxHi: hi, chunks: [], chars: [] };
  lines.push(line);
  return line;
}

/**
 * Where the lines of `el` run: `{ lo, hi }`, the two ends of its content on the inline axis, one for each column or page
 * it is set across (`getBoundingClientRect` spans all of them). `outer`: with padding and border.
 */
function _framesOf(el, isVertical, cs = null) {
  const { before, after, width, count, gap } = _measured && _measured.el === el ? (_measured.insets ||= _insetsOf(el, isVertical, cs)) : _insetsOf(el, isVertical, cs);
  const rects = Array.from(el.getClientRects());
  if (!rects.length) rects.push(el.getBoundingClientRect());
  const frames = [];
  for (const r of rects) {
    const [a, b] = isVertical ? [r.top, r.bottom] : [r.left, r.right];
    if (!frames.some((f) => Math.abs(f.lo - before - a) < 1)) frames.push({ lo: a + before, hi: b - after, outer: b - a });
  }
  if (frames.length === 1 && (width > 0 || count > 1)) {
    // Columns of its own
    const [{ lo, hi }] = frames;
    const room = width > 0 ? Math.max(1, Math.floor((hi - lo + gap + 0.01) / (width + gap))) : Infinity;
    const n = Math.min(room, count > 0 ? count : Infinity);
    const size = (hi - lo - gap * (n - 1)) / n;
    return Array.from({ length: n }, (_, i) => ({ lo: lo + i * (size + gap), hi: lo + i * (size + gap) + size, outer: size }));
  }
  return frames.sort((a, b) => a.lo - b.lo);
}

function _insetsOf(el, isVertical, cs) {
  cs ||= getComputedStyle(el);
  const px = (v) => parseFloat(v) || 0;
  return {
    before: isVertical ? px(cs.paddingTop) + px(cs.borderTopWidth) : px(cs.paddingLeft) + px(cs.borderLeftWidth),
    after: isVertical ? px(cs.paddingBottom) + px(cs.borderBottomWidth) : px(cs.paddingRight) + px(cs.borderRightWidth),
    width: parseFloat(cs.columnWidth),
    count: parseInt(cs.columnCount, 10),
    gap: cs.columnGap === "normal" ? px(cs.fontSize) : px(cs.columnGap),
  };
}

/** The column a glyph that starts at `at` stands in. */
function _frameAt(frames, at) {
  let i = 0;
  while (i < frames.length - 1 && at > (frames[i].hi + frames[i + 1].lo) / 2) i++;
  return i;
}

/** How far `el` reaches on the block axis, all its columns put together. */
function _blockSizeOf(el, isVertical) {
  let size = 0;
  for (const r of el.getClientRects()) size += isVertical ? r.width : r.height;
  return size;
}

/**
 * While one paragraph is being fitted, the stages come back to the same setting again and again (a plan is tried,
 * taken out, and set again). Nothing outside the paragraph changes meanwhile, so what was measured for the same markup
 * and offset still holds. `value` must hold no DOM nodes. Off outside `fitProseParagraphs`.
 */
let _measured = null;
function _measuredOnce(el, what, value) {
  if (!_measured || _measured.el !== el) return value();
  const key = `${what}|${el.outerHTML}`;
  if (!_measured.values.has(key)) _measured.values.set(key, value());
  return _measured.values.get(key);
}

const _RUBY_TAG_RE = /^(RUBY|RT|RP|RB|RTC)$/;
const _ATOMIC_TAG_RE = /^(IMG|SVG|CANVAS|VIDEO|INPUT|BUTTON|SELECT|TEXTAREA|IFRAME|OBJECT|MATH)$/i;

/**
 * What stands in `el` besides its own running text.
 * `blocks`: the blocks inside it (a nested list, a `<footer>`): their text is theirs, set to their own width.
 * `boxes`: atomic inline boxes (an icon, a button, an `inline-block`): each is one thing on its line, and the text in it,
 * if it holds any (`words`), is never opened or closed.
 * `tails`: inline boxes that can reach past the last glyph of a line (a padded or `::after` box, an icon with a margin).
 * `starts`: where the text begins a new line by itself, as the places of these characters among those `_ownText` counts.
 */
function _flowOf(el) {
  if (_measured && _measured.el === el) return (_measured.flow ||= _readFlow(el));
  return _readFlow(el);
}

function _readFlow(el) {
  const blocks = new Set();
  const boxes = new Map();
  const tails = [];
  let box = null;
  let plain = true;
  for (const n of el.getElementsByTagName("*")) {
    // The engine's own spans are inline, and there are many of them
    if (n.tagName === "WBR") continue;
    if (n.tagName === "BR") plain = false;
    if (n.tagName === "BR" || _RUBY_TAG_RE.test(n.tagName)) continue;
    if (n.tagName === "SPAN" && (/(^|\s)ed-/.test(n.className) || n.getAttributeNames().some((a) => a.startsWith("data-ed-") && a !== "data-ed-box"))) continue;
    plain = false;
    if (box && box.contains(n)) continue;
    const cs = getComputedStyle(n);
    if (cs.display === "none") continue;
    if (/^(block|flow-root|flex|grid|list-item|table)/.test(cs.display)) {
      blocks.add(n);
      continue;
    }
    const vertical = cs.writingMode.startsWith("vertical");
    const margin = parseFloat(vertical ? cs.marginBottom : cs.marginRight) || 0;
    const pad = (parseFloat(vertical ? cs.paddingBottom : cs.paddingRight) || 0) + (parseFloat(vertical ? cs.borderBottomWidth : cs.borderRightWidth) || 0);
    const after = getComputedStyle(n, "::after").content;
    const atomic = _ATOMIC_TAG_RE.test(n.tagName);
    if (atomic || /^inline-/.test(cs.display)) {
      box = n;
      boxes.set(n, { margin, words: /\S/.test(n.textContent || "") && !/^(svg|select|textarea|math)$/i.test(n.tagName) });
    }
    if (margin > 0 || pad > 0 || atomic || boxes.has(n) || (after && !/^(none|normal|""|'')$/.test(after))) tails.push({ el: n, margin, atomic });
  }
  return {
    blocks,
    boxes,
    tails: tails.filter((t) => _blockAround(t.el, el, blocks) === el),
    get starts() {
      const value = plain && _nothingEnds(el) ? [] : _startsOf(el, this);
      Object.defineProperty(this, "starts", { value });
      return value;
    },
  };
}

/** Can no line of `el` end by itself? For a paragraph that holds nothing but text and the engine's own marks. */
function _nothingEnds(el) {
  const text = el.textContent || "";
  if (/[\u2028\u2029\u0085\v\f]/.test(text)) return false;
  if (/\n/.test(text) && !/^(normal|nowrap)$/.test(getComputedStyle(el).whiteSpace)) return false;
  return ["::before", "::after"].every((which) => /^(none|normal|""|'')$/.test(getComputedStyle(el, which).content || "none"));
}

/**
 * The places in the text of `el` where a new line begins whatever the width: at a `<br>`, a line feed that is kept
 * (`white-space: pre-line` on any element, `content: "\A"`), U+2028 in Safari, a block in between.
 *
 * No list of these is kept. The paragraph is set for a moment as wide as its text asks for: every line that was only
 * wrapped is gone then, the engine's own folds and those of `text-wrap: pretty` with it, and what still begins a line
 * was put there by the text.
 */
function _startsOf(el, flow) {
  const cs = getComputedStyle(el);
  const isVertical = cs.writingMode.startsWith("vertical");
  const px = (v) => parseFloat(v) || 0;
  const fs = px(cs.fontSize) || 16;
  const leading = px(cs.lineHeight);
  const own = el.getAttribute("style");
  const starts = [];
  try {
    // Out of the flow, or a table cell and a grid item would keep the width of their column
    const wide = { position: "absolute", float: "none", "inline-size": "max-content", "min-inline-size": "0", "max-inline-size": "none", "block-size": "auto", "min-block-size": "0", "max-block-size": "none", columns: "auto", "text-align": "start", transition: "none" };
    for (const k in wide) el.style.setProperty(k, wide[k], "important");
    const box = el.getBoundingClientRect();
    const size = isVertical
      ? box.width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth)
      : box.height - px(cs.paddingTop) - px(cs.paddingBottom) - px(cs.borderTopWidth) - px(cs.borderBottomWidth);
    // One line: nothing ends by itself (nearly every paragraph)
    if (leading > 0 && size < leading * 1.9) return starts;

    const range = document.createRange();
    let prev = null;
    const place = (r, at) => {
      const [mid, start, end] = isVertical ? [(r.left + r.right) / 2, r.top, r.bottom] : [(r.top + r.bottom) / 2, r.left, r.right];
      if (prev && Math.abs(mid - prev.mid) > (leading || fs * 1.2) * 0.55 && start < prev.end - fs * 0.4) starts.push(at);
      prev = { mid, end };
    };
    for (const { node, box: atom, at } of _ownText(el, flow, true)) {
      if (atom) {
        const r = atom.getBoundingClientRect();
        if (r.width || r.height) place(r, at);
        continue;
      }
      if (node.parentElement.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) continue;
      const text = node.nodeValue || "";
      if (!_VISIBLE_RE.test(text)) continue;
      range.selectNodeContents(node);
      const whole = range.getClientRects();
      if (whole.length === 1) {
        place(whole[0], at);
        continue;
      }
      let k = at;
      for (let i = 0; i < text.length; ) {
        const ch = String.fromCodePoint(text.codePointAt(i));
        if (_VISIBLE_RE.test(ch)) {
          range.setStart(node, i);
          range.setEnd(node, i + ch.length);
          const r = Array.from(range.getClientRects())
            .filter((b) => b.width > 0.1 || b.height > 0.1)
            .pop();
          if (r) place(r, k);
          k += ch.length;
        }
        i += ch.length;
      }
    }
    return starts;
  } finally {
    if (own === null) el.removeAttribute("style");
    else el.setAttribute("style", own);
  }
}

/** `(k) => boolean`, asked with the places of the characters of `el` in order: does a line begin by itself up to `k`? */
function _startsAt(flow) {
  const { starts } = flow;
  let i = 0;
  return (k) => {
    const from = i;
    while (i < starts.length && starts[i] <= k) i++;
    return i > from;
  };
}

/** How many icons of `el` have dropped to the line after the character they stand behind (browsers break there). */
function _looseBoxes(el, flow, range, isVertical) {
  const boxes = flow.tails.filter((t) => t.atomic);
  if (!boxes.length) return 0;
  const texts = Array.from(_ownText(el, flow), (t) => t.node).filter((n) => n && /\S/.test(n.nodeValue));
  return boxes.filter(({ el: box }) => {
    const before = texts.filter((n) => box.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING).pop();
    if (!before) return false;
    const end = before.nodeValue.trimEnd().length;
    range.setStart(before, end - 1);
    range.setEnd(before, end);
    const a = range.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    return isVertical ? b.right < a.left + 1 : b.top > a.bottom - 1;
  }).length;
}

/** The block `node` is set in: the nearest one of `blocks` around it, or `el`. */
function _blockAround(node, el, blocks) {
  for (let p = node.parentElement; p && p !== el; p = p.parentElement) if (blocks.has(p)) return p;
  return el;
}

const _VISIBLE_RE = /[^\s\u200b\u2060\ufeff\u00ad]/;
/** How many visible characters `text` holds (code units). */
const _visibleIn = (text) => text.replace(/[\s\u200b\u2060\ufeff\u00ad]+/g, "").length;

/**
 * What `el` sets itself, in order: its text nodes (`node`) and its atomic inline boxes (`box`), not what is in its blocks.
 * `at`: how many visible characters come before (a box is one), where `counted` or a line of `el` begins by itself.
 * Joins, folds and spacing leave that number as it is.
 */
function* _ownText(el, flow = _flowOf(el), counted = flow.starts.length > 0) {
  let at = 0;
  if (!flow.blocks.size && !flow.boxes.size) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      yield { node: w.currentNode, at };
      if (counted) at += _visibleIn(w.currentNode.nodeValue || "");
    }
    return;
  }
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === 3 || flow.boxes.has(n)) return NodeFilter.FILTER_ACCEPT;
      return flow.blocks.has(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });
  let inside = null;
  while (w.nextNode()) {
    const n = w.currentNode;
    if (inside && inside.contains(n)) continue;
    if (n.nodeType === 1) {
      inside = n;
      yield { box: n, at };
      at++;
      continue;
    }
    yield { node: n, at };
    if (counted) at += _visibleIn(n.nodeValue || "");
  }
}

function _measureParagraphHakogumi(el, gSeg, range, isVertical = false) {
  return _measuredOnce(el, "lines", () => _measureParagraphNow(el, gSeg, range, isVertical));
}

function _measureParagraphNow(el, gSeg, range, isVertical) {
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const lsTotalEm = lsPx / fs;
  const frames = _framesOf(el, isVertical, cs);
  const contentDimPx = frames[0].hi - frames[0].lo;

  const flow = _flowOf(el);
  const ends = flow.starts.length > 0;
  const startsAt = _startsAt(flow);
  const lines = [];
  const endLine = () => {
    if (lines.length) lines[lines.length - 1].hard = true;
  };
  for (const { node: tNode, box, at } of _ownText(el, flow)) {
    if (box) {
      const r = box.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (startsAt(at)) endLine();
      const line = _appendBox(lines, r, fs, isVertical, frames);
      if (flow.boxes.get(box).words) {
        line.text += "\ufffc";
        line.chunks.push({ node: null, startU16: 0, endU16: 1, raw: "\ufffc", inCode: false });
      }
      continue;
    }
    if (tNode.parentElement?.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) continue;
    const str = tNode.nodeValue || "";
    if (!str) continue;
    const stripped = str.replace(/[\u2060\u200b\r\n]+/g, "");
    if (!stripped) continue;
    const pEl = tNode.parentElement;
    const inCode = Boolean(pEl && pEl.closest("code"));

    // Fast path: when an entire `<wbr>`-delimited text node occupies a single visual rect,
    // record it in 1 `getClientRects()` call instead of probing every grapheme individually.
    range.selectNodeContents(tNode);
    const wholeRects = range.getClientRects();
    if (wholeRects.length === 1) {
      const r = wholeRects[0];
      const span = isVertical ? r.height : r.width;
      if (!(span === 0 && /^\s+$/.test(stripped))) {
        if (ends && _VISIBLE_RE.test(stripped) && startsAt(at)) endLine();
        _appendRectSegment(lines, stripped, r, fs, isVertical, frames, {
          node: tNode,
          startU16: 0,
          endU16: str.length,
          raw: str,
          inCode,
        });
      }
      continue;
    }

    const gs = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
    let u16 = 0;
    let k = at;
    for (const ch of gs) {
      const len16 = ch.length;
      if (ch !== "\u2060" && ch !== "\u200b" && ch !== "\r" && ch !== "\n") {
        range.setStart(tNode, u16);
        range.setEnd(tNode, u16 + len16);
        const rects = range.getClientRects();
        if (ends && _VISIBLE_RE.test(ch)) {
          if (startsAt(k)) endLine();
          k += _visibleIn(ch);
        }
        if (rects.length) {
          const r = rects[rects.length - 1];
          if (!((isVertical ? r.height : r.width) === 0 && /\s/.test(ch))) {
            _appendRectSegment(lines, ch, r, fs, isVertical, frames, {
              node: tNode,
              startU16: u16,
              endU16: u16 + len16,
              raw: ch,
              inCode,
            });
          }
        }
      }
      u16 += len16;
    }
  }

  const visLines = lines
    .map((l) => {
      const vis = l.text.replace(/[\s\u200b\u2060]+/g, "");
      let nonCodeVisCount = 0;
      for (let c = 0; c < l.chunks.length; c++) {
        if (!l.chunks[c].inCode && l.chunks[c].raw.replace(/[\s\u200b\u2060]+/g, "").length > 0) {
          nonCodeVisCount++;
        }
      }
      return {
        ...l,
        vis,
        allCode: vis.length > 0 && nonCodeVisCount === 0,
        spanPx: l.end - l.start,
      };
    })
    .filter((l) => l.vis.length > 0);

  if (visLines.length < 2) {
    return {
      maxStretch: 0,
      minExtra: 0,
      lastCoreLen: visLines.length === 1 ? _stripCorePunct(visLines[0].vis).length : 99,
      lineCount: visLines.length,
      lineExpansions: [],
      pitchSpread: 0,
      pitchStdDev: 0,
      pitchMean: 0,
      pitchMin: 0,
      pitchMax: 0,
      validLineCount: 0,
      maxLineSpanPx: visLines.length === 1 ? visLines[0].spanPx : 0,
      minNonFinalFillRatio: 1,
      contentDimPx,
      fs,
      lsPx,
      lsTotalEm,
    };
  }

  let maxStretch = 0;
  let minExtra = 0;
  let maxLineSpanPx = 0;
  let minNonFinalFillRatio = 1;
  let kanjiAllLines = true;
  const lineExpansions = [];

  // Where the browser does not widen the gaps between ideographs (WebKit outside macOS/iOS), the lines read here are
  // not justified yet: Stage 4 fills them afterwards. Each line's expansion is then what that fill will add (its
  // shortfall spread over the gaps after its Japanese characters), so Stages 1 and 2 judge the same lines the reader
  // will see, as they do where the browser justifies.
  const fillsLater = _ideographJustifyCache === false;

  for (let i = 0; i < visLines.length; i++) {
    if (visLines[i].spanPx > maxLineSpanPx) maxLineSpanPx = visLines[i].spanPx;
    if (i < visLines.length - 1 && !visLines[i].hard && contentDimPx > 0) {
      const fr = fillsLater && !visLines[i].allCode ? Math.max(1, visLines[i].spanPx / contentDimPx) : visLines[i].spanPx / contentDimPx;
      if (fr < minNonFinalFillRatio) minNonFinalFillRatio = fr;
    }
  }

  // The rendered lines cannot be read for this: WebKit puts a line's whole slack into its word spaces, so a line
  // holding one (`金額が出るQuote Simulatorに`) looks full although the fill will open its Japanese gaps wide. The
  // natural geometry (justification off) says how far each line really has to open.
  let naturalOpenings = null;
  if (fillsLater && contentDimPx > 0) {
    const { fill } = _naturalLines(el, gSeg, range, isVertical);
    if (fill.length === visLines.length) naturalOpenings = fill;
  }

  for (let i = 0; i < visLines.length - 1; i++) {
    const ln = visLines[i];
    if (ln.hard) continue;
    if (fillsLater) {
      if (!ln.allCode && ln.vis.length >= 2 && contentDimPx > 0) {
        let extraEm;
        if (naturalOpenings) {
          extraEm = naturalOpenings[i];
        } else {
          // The fill widens only the gaps after Japanese characters
          let units = 0;
          let lastIsUnit = false;
          for (const ch of ln.vis) {
            lastIsUnit = _FILL_UNIT_RE.test(ch);
            if (lastIsUnit) units++;
          }
          extraEm = (contentDimPx - ln.spanPx) / Math.max(1, units - (lastIsUnit ? 1 : 0)) / fs;
        }
        if (ln.vis.length >= 4) lineExpansions.push(extraEm);
        if (extraEm > maxStretch) maxStretch = extraEm;
        if (extraEm < minExtra) minExtra = extraEm;
      }
      continue;
    }
    const isFullJustified = !ln.allCode && (contentDimPx <= 0 || ln.spanPx >= contentDimPx * 0.85);
    if (isFullJustified && ln.vis.length >= 4) {
      // Find the last visible character coordinate on this line so we exclude it (no trailing justify expansion)
      let lastChunkIdx = -1;
      let lastCharOff = -1;
      for (let c = ln.chunks.length - 1; c >= 0; c--) {
        const raw = ln.chunks[c].raw;
        for (let k = raw.length - 1; k >= 0; k--) {
          const ch = raw[k];
          if (!/[\s\u200b\u2060\r\n]/.test(ch)) {
            lastChunkIdx = c;
            lastCharOff = ln.chunks[c].startU16 + k;
            break;
          }
        }
        if (lastChunkIdx >= 0) break;
      }

      const kanjiPitchesEm = [];
      for (let c = 0; c < ln.chunks.length; c++) {
        const ck = ln.chunks[c];
        if (ck.inCode) continue;
        const raw = ck.raw;
        for (let k = 0; k < raw.length; k++) {
          const u16 = ck.startU16 + k;
          if (c === lastChunkIdx && u16 === lastCharOff) continue;
          const ch = raw[k];
          if (_KANJI_RE.test(ch)) {
            range.setStart(ck.node, u16);
            range.setEnd(ck.node, u16 + 1);
            const rects = range.getClientRects();
            if (rects.length) {
              const r = rects[rects.length - 1];
              const span = isVertical ? r.height : r.width;
              if (span > 0) kanjiPitchesEm.push(span / fs);
            }
          }
        }
      }

      let extraEm;
      if (kanjiPitchesEm.length >= 1) {
        extraEm = _medianNumber(kanjiPitchesEm) - (1.0 + lsTotalEm);
      } else {
        kanjiAllLines = false;
        const natPx = _estimateLineNaturalEm(ln.vis, isVertical) * fs + ln.vis.length * lsPx;
        extraEm = (ln.spanPx - natPx) / Math.max(1, ln.vis.length - 1) / fs;
      }

      lineExpansions.push(extraEm);
      if (extraEm > maxStretch) maxStretch = extraEm;
      if (extraEm < minExtra) minExtra = extraEm;
    } else if (isFullJustified && ln.vis.length >= 2) {
      kanjiAllLines = false;
      const natPx = _estimateLineNaturalEm(ln.vis, isVertical) * fs + ln.vis.length * lsPx;
      const extraEm = (ln.spanPx - natPx) / Math.max(1, ln.vis.length - 1) / fs;
      if (extraEm > maxStretch) maxStretch = extraEm;
      if (extraEm < minExtra) minExtra = extraEm;
    } else {
      kanjiAllLines = false;
    }
  }

  const disp = computePitchDispersion(lineExpansions);
  const lastCore = _stripCorePunct(visLines[visLines.length - 1].vis);
  return {
    maxStretch,
    minExtra,
    lastCoreLen: lastCore.length,
    lineCount: visLines.length,
    lineExpansions,
    pitchSpread: disp.spread,
    pitchStdDev: disp.stdDev,
    pitchMean: disp.mean,
    pitchMin: disp.min,
    pitchMax: disp.max,
    validLineCount: disp.count,
    maxLineSpanPx,
    minNonFinalFillRatio,
    kanjiAllLines,
    contentDimPx,
    fs,
    lsPx,
    lsTotalEm,
  };
}

/** An inline `<code>` the browser folds at its spaces (`git branch -d`): between two of them it is kept whole. */
function _foldsAtSpaces(code) {
  return /\S[ \t\r\n]+\S/.test(code.textContent || "") && !/^(nowrap|pre)$/.test(getComputedStyle(code).whiteSpace);
}

/**
 * The word of `code` around `[start, end)` of `node`: `{ from, start, to, end }`, the text nodes and offsets of its two
 * ends. A word can run over several text nodes (break hints, highlighting).
 */
function _codeWord(code, node, start, end) {
  const texts = [];
  const w = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) if (w.currentNode.nodeValue) texts.push(w.currentNode);
  let i = texts.indexOf(node);
  let j = i;
  let from = start;
  let to = end;
  const space = (n, k) => /[ \t\r\n]/.test(n.nodeValue[k]);
  for (;;) {
    while (from > 0 && !space(texts[i], from - 1)) from--;
    if (from > 0 || i === 0 || space(texts[i - 1], texts[i - 1].nodeValue.length - 1)) break;
    from = texts[--i].nodeValue.length;
  }
  for (;;) {
    while (to < texts[j].nodeValue.length && !space(texts[j], to)) to++;
    if (to < texts[j].nodeValue.length || j === texts.length - 1 || space(texts[j + 1], 0)) break;
    j++;
    to = 0;
  }
  return { from: texts[i], start: from, to: texts[j], end: to };
}

/** Is this link fold (`<wbr data-ed-link>`) live: at a level that has them, and not taken back by the fitter? */
function _isLiveLink(w) {
  return w.getAttribute("data-ed-link") !== "off" && (w.hasAttribute("data-ed-kp-wbr") || getComputedStyle(w).display !== "none");
}

/** A Latin word a line may break in (`report.／pdf`) is not one piece to the composer. */
function _holdsLiveLink(el) {
  return el.matches(".ed-latin") && Array.from(el.querySelectorAll("wbr[data-ed-link]")).some(_isLiveLink);
}

function _isElementHidden(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.matches("pre, svg, rt, rp, .ed-sr-only, .sr-only, script, style")) return true;
  const cs = getComputedStyle(el);
  return cs.display === "none" || cs.visibility === "hidden";
}

function _extractParagraphSegments(el, gSeg, range, isVertical, contentDimPx = 0, extractOpts = {}) {
  if (el.querySelector(_KP_SKIP_BLOCK_DESC_SEL)) return null;
  const flow = _flowOf(el);
  if (flow.starts.length) return null;
  // A soft fold (`<wbr data-ed-soft>`) is a boundary only while it is live: not dormant at this level, not taken back.
  // An inner fold (`<wbr data-ed-inner>`) is one only once it is on, or while the composer is asked to consider them.
  const softLive = _softFoldsLive(el);
  const offerInner = Boolean(extractOpts.innerFolds) && softLive;
  // The spaces of a `<code>` are boundaries on request only: the composer keeps a command on one line where it can
  const offerCode = Boolean(extractOpts.codeFolds);
  const isDeadSoft = (w) =>
    (w.hasAttribute("data-ed-soft") && (!softLive || w.getAttribute("data-ed-soft") === "off")) ||
    (w.hasAttribute("data-ed-inner") && !offerInner && w.getAttribute("data-ed-inner") !== "on") ||
    (w.hasAttribute("data-ed-link") && !_isLiveLink(w));

  const segs = [];
  const bounds = [];
  let curSeg = null;
  let pendingBound = null;

  const ensureSeg = () => {
    if (!curSeg) {
      if (segs.length > 0) {
        bounds.push(
          pendingBound || {
            wbrs: [],
            hasSpace: false,
            hasPunct: false,
            insideProtected: false,
            soft: false,
          }
        );
      }
      pendingBound = null;
      curSeg = {
        parts: [],
        visLen: 0,
        coreLen: 0,
        justSlots: 0,
        allCode: true,
        hasInlineEl: false,
        rawText: "",
        startPx: 0,
        endPx: 0,
        spaceAfter: false,
        insideProtectedAfter: false,
      };
      segs.push(curSeg);
    }
    return curSeg;
  };

  const closeSegWithBoundary = (type, meta = {}) => {
    if (curSeg) {
      curSeg = null;
      pendingBound = {
        wbrs: [],
        hasSpace: false,
        hasPunct: false,
        insideProtected: Boolean(meta.insideProtected),
        soft: false,
        inCode: Boolean(meta.inCode),
      };
    } else if (!pendingBound && segs.length > 0) {
      pendingBound = {
        wbrs: [],
        hasSpace: false,
        hasPunct: false,
        insideProtected: Boolean(meta.insideProtected),
        soft: false,
      };
    }
    if (pendingBound) {
      if (type === "wbr" && meta.node) {
        pendingBound.wbrs.push(meta.node);
        if (meta.node.hasAttribute("data-ed-soft")) pendingBound.soft = true;
        if (meta.node.hasAttribute("data-ed-inner")) pendingBound.inner = true;
        if (meta.node.hasAttribute("data-ed-link")) pendingBound.link = true;
      }
      if (type === "space") pendingBound.hasSpace = true;
      if (type === "punct") pendingBound.hasPunct = true;
      if (meta.insideProtected) pendingBound.insideProtected = true;
    }
  };

  const addTextSlice = (tNode, startU16, endU16, inCode, inProtected) => {
    const slice = (tNode.nodeValue || "").slice(startU16, endU16);
    const vis = slice.replace(/[\s\u200b\u2060]+/g, "");
    if (!vis.length) return;
    const seg = ensureSeg();
    seg.parts.push({ node: tNode, startU16, endU16, inCode, inProtected });
    const gs = gSeg ? Array.from(gSeg.segment(vis), (s) => s.segment) : Array.from(vis);
    seg.visLen += gs.length;
    seg.coreLen += _stripCorePunct(vis).length;
    if (!inCode) seg.allCode = false;
    if (!inCode && !inProtected) {
      seg.justSlots += gs.length;
    }
    seg.rawText += slice;
  };

  const walk = (node, inCode, inProtected) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) {
        if (child.tagName === "WBR") {
          if (!inCode && !isDeadSoft(child)) closeSegWithBoundary("wbr", { node: child, insideProtected: inProtected });
          continue;
        }
        if (_isElementHidden(child)) continue;
        if (flow.blocks.has(child)) continue;
        if (flow.boxes.has(child)) {
          // One thing on the line, and nothing in it to widen
          const seg = ensureSeg();
          seg.parts.push({ el: child, box: true, inCode, inProtected: true });
          seg.visLen++;
          seg.coreLen++;
          seg.allCode = false;
          seg.hasInlineEl = true;
          seg.rawText += "\ufffc";
          continue;
        }

        const childInCode = inCode || child.tagName === "CODE";
        const isProtectedInline = child.matches(_KP_PROTECTED_INLINE_SEL);
        const childText = child.textContent || "";
        // A glue box whose soft folds are live can break at them, so it is walked like plain text.
        const isOpenSplit =
          softLive && child.hasAttribute("data-ed-split") && child.getAttribute("data-ed-split") !== "off";
        const isOpenCode = offerCode && child.tagName === "CODE" && _foldsAtSpaces(child);
        const isOpaque =
          !isOpenSplit &&
          !isOpenCode &&
          !_holdsLiveLink(child) &&
          (child.matches(_KP_OPAQUE_SEL) || (isProtectedInline && !/[ \t\r\n]/.test(childText)));

        if (isOpaque) {
          const vis = childText.replace(/[\s\u200b\u2060]+/g, "");
          if (!vis.length) continue;
          // If previous segment ended with closing punctuation (not joined by \u2060), emit natural punct break
          if (curSeg && curSeg.rawText.length > 0) {
            const lastCh = curSeg.rawText[curSeg.rawText.length - 1];
            if (_CLOSE_PUNCT.includes(lastCh)) {
              closeSegWithBoundary("punct", { insideProtected: inProtected });
            }
          }
          const seg = ensureSeg();
          seg.parts.push({ el: child, inCode: childInCode, inProtected: true });
          const gs = gSeg ? Array.from(gSeg.segment(vis), (s) => s.segment) : Array.from(vis);
          seg.visLen += gs.length;
          seg.coreLen += _stripCorePunct(vis).length;
          if (!childInCode) seg.allCode = false;
          seg.hasInlineEl = true;
          seg.rawText += childText;
          continue;
        }

        if (isOpenCode && curSeg && _CLOSE_PUNCT.includes(curSeg.rawText[curSeg.rawText.length - 1])) {
          closeSegWithBoundary("punct", { insideProtected: inProtected });
        }
        if (child !== el) {
          // Track inline wrapper presence on segments that contain it
          walk(child, childInCode, isOpenSplit ? inProtected : inProtected || isProtectedInline);
        }
      } else if (child.nodeType === 3) {
        const str = child.nodeValue || "";
        if (!str) continue;
        const len = str.length;
        let runStart = -1;
        let i = 0;

        while (i < len) {
          const ch = str[i];
          if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
            if (runStart >= 0) {
              addTextSlice(child, runStart, i, inCode, inProtected);
              runStart = -1;
            }
            while (i < len && (str[i] === " " || str[i] === "\t" || str[i] === "\r" || str[i] === "\n")) {
              i++;
            }
            // Not the space before the first word of a `<code>`, nor the one after its last
            if (!inCode) closeSegWithBoundary("space", { insideProtected: inProtected });
            else if (curSeg && curSeg.parts[curSeg.parts.length - 1].inCode) closeSegWithBoundary("space", { insideProtected: true, inCode: true });
            continue;
          }

          // Opening bracket break before `「` etc. when not joined by \u2060
          if (!inCode && !inProtected && _OPEN_PUNCT.includes(ch)) {
            const prevCh = i > 0 ? str[i - 1] : curSeg && curSeg.rawText ? curSeg.rawText[curSeg.rawText.length - 1] : "";
            if (prevCh && prevCh !== "\u2060" && prevCh !== "\u200b" && !_OPEN_PUNCT.includes(prevCh) && !/\s/.test(prevCh)) {
              if (runStart >= 0) {
                addTextSlice(child, runStart, i, inCode, inProtected);
                runStart = -1;
              }
              closeSegWithBoundary("punct", { insideProtected: false });
            }
          }

          if (runStart < 0) runStart = i;

          // Closing/pause punctuation break after `、` `。` etc. when followed by non-closing visible char
          if (!inCode && !inProtected && _CLOSE_PUNCT.includes(ch)) {
            const nextCh = i + 1 < len ? str[i + 1] : "";
            if (nextCh && nextCh !== "\u2060" && nextCh !== "\u200b" && !_CLOSE_PUNCT.includes(nextCh) && !/\s/.test(nextCh)) {
              addTextSlice(child, runStart, i + 1, inCode, inProtected);
              runStart = -1;
              closeSegWithBoundary("punct", { insideProtected: false });
            }
          }

          i++;
        }

        if (runStart >= 0) {
          addTextSlice(child, runStart, len, inCode, inProtected);
        }
      }
    }
  };

  walk(el, false, false);
  if (segs.length < 3) return null;

  for (let b = 0; b < bounds.length; b++) {
    // A space of a `<code>` is a break opportunity but no gap to widen
    segs[b].codeAfter = Boolean(bounds[b].inCode);
    segs[b].spaceAfter = bounds[b].hasSpace && !bounds[b].inCode;
    segs[b].insideProtectedAfter = bounds[b].insideProtected;
    segs[b].softAfter = Boolean(bounds[b].soft);
    segs[b].innerAfter = Boolean(bounds[b].inner) && !bounds[b].soft && !bounds[b].hasSpace && !bounds[b].hasPunct;
    segs[b].linkAfter = Boolean(bounds[b].link);
  }

  const spans = _measuredOnce(el, `segments ${offerInner} ${offerCode} ${contentDimPx}`, () => _measureSegments(el, segs, range, isVertical, contentDimPx));
  if (!spans) return null;
  segs.forEach((seg, i) => Object.assign(seg, spans[i]));
  return { segs, bounds };
}

/** `{ startPx, endPx, hasInlineEl }` of every extracted segment, or `null` where the paragraph cannot be balanced. */
function _measureSegments(el, segs, range, isVertical, contentDimPx) {
  // Measure every segment's exact unexpanded inline coordinate on ONE single-line pass (zero `<canvas>`)
  const allWbrs = Array.from(el.querySelectorAll("wbr"));
  const savedWbrDisp = new Array(allWbrs.length);
  const savedTextAlign = el.style.textAlign;
  const savedTextAlignLast = el.style.textAlignLast;
  const savedWhiteSpace = el.style.whiteSpace;
  const savedSplitWs = el.style.getPropertyValue("--ed-split-ws");

  try {
    for (let i = 0; i < allWbrs.length; i++) {
      savedWbrDisp[i] = allWbrs[i].style.display;
      allWbrs[i].style.display = "none";
    }
    el.style.textAlign = "start";
    el.style.textAlignLast = "auto";
    el.style.whiteSpace = "nowrap";
    // A glue box whose soft folds are live is `white-space: normal` inside: closed for this pass, or the text in it
    // wraps and its segments measure as wide as the wrap (the composer then gave the whole paragraph up).
    el.style.setProperty("--ed-split-ws", "nowrap");

    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      let minS = Infinity;
      let maxE = -Infinity;

      for (let p = 0; p < seg.parts.length; p++) {
        const part = seg.parts[p];
        if (part.el) {
          const b = part.el.getBoundingClientRect();
          const pcs = getComputedStyle(part.el);
          const ms = parseFloat(isVertical ? pcs.marginTop : pcs.marginLeft) || 0;
          const me = parseFloat(isVertical ? pcs.marginBottom : pcs.marginRight) || 0;
          const sCoord = (isVertical ? b.top : b.left) - ms;
          const eCoord = (isVertical ? b.bottom : b.right) + me;
          if (eCoord > sCoord) {
            if (sCoord < minS) minS = sCoord;
            if (eCoord > maxE) maxE = eCoord;
          }
        } else {
          range.setStart(part.node, part.startU16);
          range.setEnd(part.node, part.endU16);
          const rects = range.getClientRects();
          for (let r = 0; r < rects.length; r++) {
            const b = rects[r];
            const sCoord = isVertical ? b.top : b.left;
            const eCoord = isVertical ? b.bottom : b.right;
            if (eCoord > sCoord) {
              if (sCoord < minS) minS = sCoord;
              if (eCoord > maxE) maxE = eCoord;
            }
          }
          // Account for inline box padding/margin when a segment starts or ends inside <mark>/<a>/etc.
          const par = part.node.parentElement;
          if (par && par !== el && el.contains(par)) {
            seg.hasInlineEl = true;
            if (p === 0 && part.startU16 === 0 && !part.node.previousSibling) {
              const pcs = getComputedStyle(par);
              const padM =
                (parseFloat(isVertical ? pcs.paddingTop : pcs.paddingLeft) || 0) +
                (parseFloat(isVertical ? pcs.borderTopWidth : pcs.borderLeftWidth) || 0) +
                (parseFloat(isVertical ? pcs.marginTop : pcs.marginLeft) || 0);
              if (padM > 0 && Number.isFinite(minS)) minS -= padM;
            }
            if (
              p === seg.parts.length - 1 &&
              part.endU16 === (part.node.nodeValue || "").length &&
              !part.node.nextSibling
            ) {
              const pcs = getComputedStyle(par);
              const padM =
                (parseFloat(isVertical ? pcs.paddingBottom : pcs.paddingRight) || 0) +
                (parseFloat(isVertical ? pcs.borderBottomWidth : pcs.borderRightWidth) || 0) +
                (parseFloat(isVertical ? pcs.marginBottom : pcs.marginRight) || 0);
              if (padM > 0 && Number.isFinite(maxE)) maxE += padM;
            }
          }
        }
      }

      if (!Number.isFinite(minS) || !Number.isFinite(maxE) || maxE < minS) {
        return null;
      }
      seg.startPx = minS;
      seg.endPx = maxE;
      // Must-Fix #2: if any single opaque token (e.g. an unbreakable long `<code>` or URL) exceeds
      // 95% of contentDimPx, Blink must break inside it via `word-break: break-all` / `overflow-wrap`;
      // abort Stage 2 cleanly (0 DOM mutations) so its wrapped tail is never stranded alone on a line.
      if (contentDimPx > 0 && seg.hasInlineEl && maxE - minS > contentDimPx * 0.95) {
        return null;
      }
    }
  } finally {
    el.style.textAlign = savedTextAlign;
    el.style.textAlignLast = savedTextAlignLast;
    el.style.whiteSpace = savedWhiteSpace;
    if (savedSplitWs) el.style.setProperty("--ed-split-ws", savedSplitWs);
    else el.style.removeProperty("--ed-split-ws");
    for (let i = 0; i < allWbrs.length; i++) {
      if (savedWbrDisp[i]) {
        allWbrs[i].style.display = savedWbrDisp[i];
      } else {
        allWbrs[i].style.removeProperty("display");
        if (!allWbrs[i].getAttribute("style")?.trim()) allWbrs[i].removeAttribute("style");
      }
    }
  }

  return segs.map(({ startPx, endPx, hasInlineEl }) => ({ startPx, endPx, hasInlineEl }));
}

function _liftToWrapperRoot(node, isStart, el, boundaryNode) {
  let cur = node;
  while (cur && cur.parentNode && cur.parentNode !== el) {
    const parent = cur.parentNode;
    if (parent.nodeType !== 1) break;
    if (isStart) {
      if (cur.previousSibling) break;
      // Only lift if boundaryNode is NOT inside parent before cur (always true when no previousSibling)
      if (boundaryNode && parent.contains(boundaryNode)) break;
    } else {
      if (cur.nextSibling) break;
      if (boundaryNode && parent.contains(boundaryNode)) break;
    }
    cur = parent;
  }
  return cur;
}

/**
 * `strict` holds the browser to the plan where the glue alone does not: a glue box inside a planned line is closed with
 * it (its own `white-space` would open it again: `10〜｜14行`), and a line that starts or ends inside such a box or
 * another inline tag is glued with `_joinRun`.
 */
function _applyParagraphBalance(el, extracted, solution, contentDimPx, { strict = false } = {}) {
  const { segs, bounds } = extracted;
  const breakSet = new Set(solution.breaks);

  // 1. Reversibly suppress all `<wbr>` nodes at non-break boundaries. An inner fold is dormant by itself: the ones
  //    the plan breaks at are turned on, the others are left as they are.
  for (let b = 0; b < bounds.length; b++) {
    const wbrs = bounds[b].wbrs;
    if (breakSet.has(b)) {
      for (let k = 0; k < wbrs.length; k++) if (wbrs[k].hasAttribute("data-ed-inner")) wbrs[k].setAttribute("data-ed-inner", "on");
      continue;
    }
    for (let k = 0; k < wbrs.length; k++) {
      const w = wbrs[k];
      if (w.hasAttribute("data-ed-inner")) {
        if (w.getAttribute("data-ed-inner") === "on") w.setAttribute("data-ed-inner", "");
        continue;
      }
      w.setAttribute("data-ed-kp-wbr", "1");
      w.style.display = "none";
    }
  }

  // 2. Wrap planned lines `r = N-1 .. 1` in reverse order so boundary text splits never shift earlier offsets.
  // Line 0 never gets pulled up onto a previous line, so only lines `r >= 1` need glue against premature pull-up.
  const lineRanges = solution.lineRanges;
  for (let r = lineRanges.length - 1; r >= 1; r--) {
    const [sStart, sEnd] = lineRanges[r];
    if (sStart > sEnd) continue;
    const lineNatPx = segs[sEnd].endPx - segs[sStart].startPx;
    // Never wrap an oversized unbreakable single segment in nowrap
    if (lineNatPx > contentDimPx) continue;

    // Check if this line actually has any non-<wbr> internal break risk (space, punct, or inline element boundary)
    let needsJoin = false;
    for (let s = sStart; s <= sEnd; s++) {
      if (s < sEnd && (bounds[s].hasSpace || bounds[s].hasPunct)) {
        needsJoin = true;
        break;
      }
      if (segs[s].hasInlineEl || _INTERNAL_BREAK_HINT_RE.test(segs[s].rawText)) {
        needsJoin = true;
        break;
      }
    }
    if (!needsJoin) continue;

    const firstPart = segs[sStart].parts[0];
    const lastPart = segs[sEnd].parts[segs[sEnd].parts.length - 1];
    if (!firstPart || !lastPart) continue;

    // Resolve exact DOM start/end nodes (splitting boundary Text nodes in reverse order: end first, then start)
    let endNode = lastPart.el || lastPart.node;
    let startNode = firstPart.el || firstPart.node;
    if (!startNode || !endNode || !el.contains(startNode) || !el.contains(endNode)) continue;

    const inOpenBox = (n) => n.nodeType === 3 && n.parentElement.closest('[data-ed-split]:not([data-ed-split="off"])') !== null;
    if (strict && (inOpenBox(startNode) || inOpenBox(endNode))) {
      const first = { node: startNode, start: firstPart.el ? 0 : firstPart.startU16 };
      const last = { node: endNode, end: lastPart.el ? 0 : lastPart.endU16 };
      _joinRun(el, first, last, { closed: true });
      continue;
    }

    // Nor is a Latin word taken in whole where the line starts or ends at a link fold in it
    if ((sStart > 0 && segs[sStart - 1].linkAfter) || segs[sEnd].linkAfter) {
      _joinRun(el, { node: startNode, start: firstPart.el ? 0 : firstPart.startU16 }, { node: endNode, end: lastPart.el ? 0 : lastPart.endU16 }, { closed: true });
      continue;
    }

    // A line that starts or ends at a space of a `<code>` cuts that element: glued in pieces too
    if ((sStart > 0 && segs[sStart - 1].codeAfter) || segs[sEnd].codeAfter) {
      const last = lastPart.el ? { node: lastPart.el.lastChild, end: 0 } : { node: endNode, end: lastPart.endU16 };
      _joinRun(el, { node: firstPart.el ? firstPart.el.firstChild : startNode, start: firstPart.el ? 0 : firstPart.startU16 }, last, { closed: true });
      continue;
    }

    // Never mutate inside protected atomic inline spans (.ed-latin, .ed-caps, <code>, .ed-tcy, <ruby>)
    const startProt = startNode.nodeType === 3 ? startNode.parentElement?.closest(_KP_PROTECTED_INLINE_SEL) : null;
    const endProt = endNode.nodeType === 3 ? endNode.parentElement?.closest(_KP_PROTECTED_INLINE_SEL) : null;
    if (startProt || endProt) {
      // If the ENTIRE protected element lies within [sStart..sEnd], lift to wrap around it instead of inside it
      if (startProt && !firstPart.el) {
        if (firstPart.startU16 === 0 && !startNode.previousSibling) {
          startNode = startProt;
        } else {
          continue;
        }
      }
      if (endProt && !lastPart.el) {
        if (lastPart.endU16 === (endNode.nodeValue || "").length && !endNode.nextSibling) {
          endNode = endProt;
        } else {
          continue;
        }
      }
    }

    // Split boundary text nodes safely (end first, then start)
    const sameTextNode = !firstPart.el && !lastPart.el && firstPart.node === lastPart.node;
    if (!lastPart.el && endNode.nodeType === 3) {
      const len = endNode.nodeValue ? endNode.nodeValue.length : 0;
      if (lastPart.endU16 < len) {
        endNode.splitText(lastPart.endU16);
      }
    }
    if (!firstPart.el && startNode.nodeType === 3) {
      if (firstPart.startU16 > 0) {
        const split = startNode.splitText(firstPart.startU16);
        startNode = split;
        if (sameTextNode) endNode = split;
      }
    }

    // Lift startNode / endNode up to a common parent ONLY when the whole ancestor element belongs to this line
    const prevSegLastPart = sStart > 0 ? segs[sStart - 1].parts[segs[sStart - 1].parts.length - 1] : null;
    const nextSegFirstPart = sEnd + 1 < segs.length ? segs[sEnd + 1].parts[0] : null;
    const prevBoundNode = prevSegLastPart ? prevSegLastPart.el || prevSegLastPart.node : null;
    const nextBoundNode = nextSegFirstPart ? nextSegFirstPart.el || nextSegFirstPart.node : null;

    if (startNode.parentNode !== endNode.parentNode) {
      startNode = _liftToWrapperRoot(startNode, true, el, prevBoundNode);
      endNode = _liftToWrapperRoot(endNode, false, el, nextBoundNode);
    }

    if (!startNode.parentNode || startNode.parentNode !== endNode.parentNode) {
      // Line starts or ends mid-inline-tag (e.g. inside <mark> or <a>): do NOT split the inline tag.
      // Hidden <wbr> suppression already preserves the non-break inside the inline tag cleanly.
      if (strict && startNode.parentNode) {
        const last = { node: endNode, end: (endNode.nodeValue || "").length };
        _joinRun(el, { node: startNode, start: 0 }, last, { closed: true });
      }
      continue;
    }

    const parent = startNode.parentNode;
    if (parent.closest && parent.closest(_KP_PROTECTED_INLINE_SEL)) continue;

    // Verify startNode precedes or equals endNode among parent's children
    let cur = startNode;
    let foundEnd = false;
    while (cur) {
      if (cur === endNode) {
        foundEnd = true;
        break;
      }
      cur = cur.nextSibling;
    }
    if (!foundEnd) continue;

    const span = document.createElement("span");
    span.setAttribute("data-ed-kp-join", "1");
    span.style.whiteSpace = "nowrap";
    if (strict) span.style.setProperty("--ed-split-ws", "nowrap");
    parent.insertBefore(span, startNode);
    cur = startNode;
    while (cur) {
      const next = cur === endNode ? null : cur.nextSibling;
      span.appendChild(cur);
      if (cur === endNode) break;
      cur = next;
    }
  }
}

/**
 * Pure helper (Stage 2 verification guard): accept a Stage 2 Knuth-Plass balance only when
 * line count is preserved, zero overflow/ragged-void/new-widow/crowding is introduced,
 * rivers are NEVER multiplied (`> stretchLimit`, `> 0.25em`, or clean `<= 0.12em` → `> 0.25em`),
 * and pitch dispersion (or severe river stretch) genuinely improved.
 */
export function shouldAcceptParagraphBalance(baseMetrics, afterMetrics, opts = {}) {
  if (!baseMetrics || !afterMetrics) return false;
  const contentDimPx = Number(opts.contentDimPx ?? baseMetrics.contentDimPx) || 0;
  const fs = Number(opts.fontSizePx ?? baseMetrics.fs) || 16;
  const minLastCore = typeof opts.minLastCore === "number" ? opts.minLastCore : 4;

  const capEm = Math.max(12, contentDimPx > 0 ? contentDimPx / fs : 20);
  const stretchLimit = Math.max(0.19, 5.2 / capEm);
  const baseExps = Array.isArray(baseMetrics.lineExpansions) ? baseMetrics.lineExpansions : [];
  const afterExps = Array.isArray(afterMetrics.lineExpansions) ? afterMetrics.lineExpansions : [];
  const countAbove = (exps, thresh) => {
    let n = 0;
    for (let i = 0; i < exps.length; i++) if (exps[i] > thresh) n++;
    return n;
  };
  const baseStretched = countAbove(baseExps, stretchLimit);
  const afterStretched = countAbove(afterExps, stretchLimit);
  const baseOver25 = countAbove(baseExps, 0.25);
  const afterOver25 = countAbove(afterExps, 0.25);

  // Must-Fix #1: reject if any previously clean line (<= 0.12em) regressed into a severe river (> 0.25em)
  let cleanLineRegressed = false;
  if (baseExps.length > 0 && baseExps.length === afterExps.length) {
    for (let i = 0; i < baseExps.length; i++) {
      if (baseExps[i] <= 0.12 && afterExps[i] > 0.25) {
        cleanLineRegressed = true;
        break;
      }
    }
  }

  // Must-Fix #2: verify every non-final line stays flush (no stranded short <code> ragged void)
  const baseMinFill =
    typeof baseMetrics.minNonFinalFillRatio === "number" ? baseMetrics.minNonFinalFillRatio : 1;
  const afterMinFill =
    typeof afterMetrics.minNonFinalFillRatio === "number" ? afterMetrics.minNonFinalFillRatio : 1;
  const minAllowedFill = baseMinFill >= 0.88 ? 0.88 : Math.max(0.85, baseMinFill - 0.03);
  const noRaggedVoid = afterMinFill >= minAllowedFill;

  const sameLineCount = afterMetrics.lineCount === baseMetrics.lineCount;
  const noOverflow = contentDimPx <= 0 || afterMetrics.maxLineSpanPx <= contentDimPx + 2.0;
  const noNewWidow = afterMetrics.lastCoreLen >= minLastCore || afterMetrics.lastCoreLen >= baseMetrics.lastCoreLen;
  const noCrowding = afterMetrics.minExtra >= -0.025;
  const noNewStretch = afterStretched <= baseStretched;
  const noNewSevereRiver = afterOver25 <= baseOver25 && !cleanLineRegressed;
  const noWorseRiver = afterMetrics.maxStretch <= Math.max(baseMetrics.maxStretch + 0.015, stretchLimit * 0.85);
  const genuineImprovement =
    afterMetrics.pitchSpread < baseMetrics.pitchSpread - 0.008 ||
    (afterMetrics.pitchStdDev < baseMetrics.pitchStdDev - 0.004 &&
      afterMetrics.pitchSpread <= baseMetrics.pitchSpread + 0.004) ||
    (afterMetrics.maxStretch < baseMetrics.maxStretch - 0.025 &&
      afterMetrics.pitchSpread <= baseMetrics.pitchSpread + 0.01);

  return (
    sameLineCount &&
    noOverflow &&
    noRaggedVoid &&
    noNewWidow &&
    noCrowding &&
    noNewStretch &&
    noNewSevereRiver &&
    noWorseRiver &&
    genuineImprovement
  );
}

/**
 * Does a line of this paragraph, as it is set now, open past the level's allowance (`--ed-stretch-max`, 0.3em)?
 * Read from the natural lines (justification off), the way the comparison and `measureLineOpenings` read them.
 * Only then are inner folds offered to the composer, and only at the 語 level.
 */
function _wantsInnerFolds(el, gSeg, range, isVertical, metrics, opts) {
  if (opts.innerFolds === false || !metrics || metrics.lineCount < 2) return false;
  if (!el.querySelector("wbr[data-ed-inner]") || !_softFoldsLive(el)) return false;
  const allowance = _stretchAllowanceEm(el, opts);
  if (!(metrics.maxStretch > allowance - 0.06)) return false;
  return _naturalLines(el, gSeg, range, isVertical).fill.some((v) => v > allowance + 1e-3);
}

/**
 * Stage 2. Without `innerPass` the composer keeps every word whole. With `innerPass: { mustBeat }` it is offered
 * the inner folds as well and its plan stands only if it breaks at one and beats `mustBeat` (the metrics of the
 * best whole-word setting) by a real margin.
 */
function _applyKnuthPlassBalance(el, gSeg, range, isVertical, baseMetrics, opts = {}, innerPass = null) {
  if (!baseMetrics) return null;
  // The composer plans with the engine's break opportunities (`<wbr>`, spaces, punctuation). At the char level
  // (`word-break: normal`) the browser breaks between any two characters and the lines are already solid.
  if (_breaksAtCharLevel(el)) return null;
  const contentDimPx = baseMetrics.contentDimPx;
  const fs = baseMetrics.fs;
  if (contentDimPx < 120 || fs <= 0) return null;

  const minSpread = typeof opts.minBalanceSpread === "number" ? opts.minBalanceSpread : 0.04;
  // What the composer does by itself: three lines or more, and something to even out.
  const balances =
    baseMetrics.lineCount >= 3 && baseMetrics.validLineCount >= 2 && !(baseMetrics.pitchSpread < minSpread && baseMetrics.maxStretch <= 0.16);
  const cs = getComputedStyle(el);
  const textIndentPx = parseFloat(cs.textIndent) || 0;
  const minLastCore = typeof opts.minLastCore === "number" ? opts.minLastCore : 4;

  // One pass: plan, apply, verify; the DOM is left balanced on success and untouched otherwise.
  const pass = (offerInner, mustBeat) => {
    const extracted = _extractParagraphSegments(el, gSeg, range, isVertical, contentDimPx, { innerFolds: offerInner });
    if (!extracted) return null;
    const solution = solveKnuthPlassLineBreaks(extracted.segs, {
      targetLines: baseMetrics.lineCount,
      contentDimPx,
      fontSizePx: fs,
      textIndentPx,
      minLastCore,
      baselineMeanExp: baseMetrics.pitchMean,
      baselineMinExp: baseMetrics.pitchMin,
      baselineMaxExp: baseMetrics.pitchMax,
      innerBreakCost: opts.innerBreakCost,
    });
    if (!solution) return null;
    if (offerInner && !solution.breaks.some((b) => extracted.segs[b] && extracted.segs[b].innerAfter)) return null;

    // Skip DOM touch if DP predicts negligible improvement over baseline
    if (
      solution.dispersion.spread >= baseMetrics.pitchSpread - 0.008 &&
      solution.dispersion.stdDev >= baseMetrics.pitchStdDev - 0.003 &&
      solution.maxStretch >= baseMetrics.maxStretch - 0.02
    ) {
      return null;
    }

    _applyParagraphBalance(el, extracted, solution, contentDimPx);

    // Immediate post-apply verification guard: revert cleanly if line count grew, overflow occurred,
    // a new widow or new stretched river line appeared, crowding worsened, or pitch dispersion did not genuinely improve.
    const after = _measureParagraphHakogumi(el, gSeg, range, isVertical);
    if (
      shouldAcceptParagraphBalance(baseMetrics, after, { contentDimPx, fontSizePx: fs, minLastCore }) &&
      // A word is split only for a real gain over the best setting that keeps every word whole
      (!mustBeat || after.maxStretch < mustBeat.maxStretch - 0.03)
    ) {
      return after;
    }
    unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
    return null;
  };

  if (innerPass) return baseMetrics.lineCount >= 2 ? pass(true, innerPass.mustBeat || null) : null;
  return balances ? pass(false, null) : null;
}

/** Runs that set their own tracking: the paragraph's `--ed-fit-offset` does not reach them. */
const _OWN_TRACKING_SEL = ".ed-latin, .ed-caps, .ed-caps-phrase, .ed-caps-optical, .ed-tcy";

/** Add to each extracted segment what the browser can widen in it (see `lineOpening`). */
function _countSegmentGaps(segs, gSeg, el, fs) {
  for (const seg of segs) {
    seg.units = 0;
    seg.seams = 0;
    seg.spaces = 0;
    seg.tracked = 0;
    seg.codeSpaces = 0;
    seg.firstUnit = false;
    seg.lastUnit = false;
    let prev = null; // "unit" | "other" | "space"
    let lastNode = null;
    const add = (node, from, to) => {
      const parent = node.parentElement;
      if (!parent || parent.closest(".ed-sr-only, .sr-only, rt, rp")) return;
      const skip = Boolean(parent.closest(_FILL_SKIP_SEL));
      const verbatim = Boolean(parent.closest(_FILL_VERBATIM_SEL));
      const tracked = !parent.closest(_OWN_TRACKING_SEL);
      const text = (node.nodeValue || "").slice(from, to);
      for (const g of gSeg ? Array.from(gSeg.segment(text), (x) => x.segment) : Array.from(text)) {
        if (/^[\u2060\u200b\u00ad\ufeff]+$/.test(g)) continue;
        if (/^\s+$/.test(g)) {
          if (prev !== null && prev !== "space") seg[verbatim ? "codeSpaces" : "spaces"]++;
          if (prev !== null) prev = "space";
          continue;
        }
        const unit = !skip && _FILL_UNIT_RE.test(g);
        if (tracked) seg.tracked++;
        if (unit) seg.units++;
        if (unit && prev === "other") seg.seams++;
        if (prev === null) seg.firstUnit = unit;
        prev = unit ? "unit" : "other";
        seg.lastUnit = unit;
        lastNode = node;
      }
    };
    for (const part of seg.parts) {
      if (part.box) {
        if (prev === null) seg.firstUnit = false;
        prev = "other";
        seg.lastUnit = false;
        lastNode = null;
      } else if (part.el) {
        const w = document.createTreeWalker(part.el, NodeFilter.SHOW_TEXT);
        while (w.nextNode()) add(w.currentNode, 0, w.currentNode.nodeValue.length);
      } else add(part.node, part.startU16, part.endU16);
    }
    // A line that ends here still holds the 1/8 em 和欧アキ of its last box while the browser breaks the line
    const aki = lastNode && !seg.linkAfter && lastNode.parentElement ? lastNode.parentElement.closest(".ed-as-e") : null;
    if (aki && el.contains(aki)) seg.fitEndPx = seg.endPx + fs * 0.125;
  }
}

/**
 * The openings of the lines as they are set now (`lineOpening` over the natural line geometry). `offsetEm`: the
 * `--ed-fit-offset` in force, to be counted as opening rather than as text.
 */
function _currentOpenings(el, gSeg, range, isVertical, offsetEm = 0) {
  return _measuredOnce(el, `openings ${offsetEm}`, () => _openingsNow(el, gSeg, range, isVertical, offsetEm));
}

/**
 * The lines as they are set now with justification off, in numbers (no DOM nodes, so that one reading serves every
 * stage). `fill`: `computeLineOpenings` of them.
 */
function _summarizeNaturalGeo(geo, isVertical = false) {
  const lines = geo.lines.map((L) => {
    let seams = 0;
    let places = L.spaces.length;
    const spaced = new Set(L.spaces.map((sp) => sp.after));
    for (let k = 1; k < L.items.length; k++) {
      if (spaced.has(k)) continue;
      const [a, b] = [L.items[k - 1], L.items[k]];
      if (b.unit && !a.unit) seams++;
      if (a.unit || b.unit || a.box || b.box) places++;
    }
    const { hard, endPx, edgePx, hungFromPx, units, endsWithUnit, codeSpaces } = L;
    const tracked = L.items.filter((x) => !x.node.parentElement.closest(_OWN_TRACKING_SEL)).length;
    const vnums = isVertical ? L.items.filter((x) => !x.box && x.node.parentElement?.closest(".ed-vnum")).length : 0;
    return { hard, endPx, edgePx, hungFromPx, units, endsWithUnit, codeSpaces, seams, places, spaces: L.spaces.length, tracked, vnums };
  });
  const { fontSizePx } = geo;
  // A word wider than the column, cut where its line happened to end
  const cuts = geo.lines.filter((L, i) => {
    const a = i && geo.lines[i - 1].items[geo.lines[i - 1].items.length - 1];
    const b = L.items[0];
    return a && b && a.node === b.node && /[a-z0-9]$/i.test(_itemText(a)) && /^[a-z0-9]/i.test(_itemText(b)) && a.start + _itemText(a).length === b.start;
  }).length;
  return {
    lines,
    cuts,
    fontSizePx,
    fill: computeLineOpenings(geo.lines, geo.edge, fontSizePx),
    lastCore: geo.lines.length ? _stripCorePunct(_lineText(geo.lines[geo.lines.length - 1])).length : 0,
  };
}

function _naturalLines(el, gSeg, range, isVertical) {
  return _measuredOnce(el, "natural lines", () => _summarizeNaturalGeo(_naturalLineGeometry(el, gSeg, range, isVertical), isVertical));
}

function _visibleOpeningFromNatural(nat, cs, isVertical) {
  const { lines, fontSizePx: fs } = nat;
  if (lines.length < 2) return { maxOpenEm: 0, lineCount: lines.length };
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const upVnum = isVertical && parseFloat(cs.getPropertyValue("--ed-vfig-up")) > 0.5;
  let maxOpenEm = 0;
  for (let i = 0; i < lines.length - 1; i++) {
    const L = lines[i];
    // Code, URL and Latin-only lines (< 4 Japanese characters) cannot close under `char`, so exclude them from `auto`
    if (L.hard || L.units < 4) continue;
    const own = L.units - (L.endsWithUnit ? 1 : 0);
    const gaps = own + L.seams + L.spaces;
    const denom = gaps > 0 ? gaps : L.codeSpaces || 0;
    if (!(denom > 0)) continue;
    const tracked = L.tracked + (upVnum ? L.vnums || 0 : 0);
    const slackPx = L.edgePx - L.endPx + lsPx * tracked;
    const openEm = Math.max(0, slackPx) / denom / fs;
    if (openEm > maxOpenEm) maxOpenEm = openEm;
  }
  return { maxOpenEm, lineCount: lines.length };
}

function _openingsNow(el, gSeg, range, isVertical, offsetEm) {
  const { lines: set, fontSizePx, lastCore, cuts } = _naturalLines(el, gSeg, range, isVertical);
  const hangs = /end/.test(getComputedStyle(el).hangingPunctuation || "");
  const afterUnitsOnly = _ideographJustifyCache === false;
  const offsetPx = offsetEm * fontSizePx;
  const lines = set.map((L, i) => {
    if (i === set.length - 1 || L.hard) return { openEm: 0, peakEm: 0, seenEm: 0, places: L.places };
    const line = { ...L, slackPx: L.edgePx - L.endPx + offsetPx * L.tracked };
    const o = _openingWithOffset(line, fontSizePx, offsetPx, { afterUnitsOnly });
    // (`places`: every place between two things on the line, whether this browser widens there or not)
    return { ...o, places: L.places, peakEm: o.openEm > 0 ? o.peakEm * (o.seenEm / o.openEm) : o.peakEm, spreadEm: seenOpening(line.slackPx / fontSizePx, L.places, L.codeSpaces) };
  });
  return {
    lines,
    maxOpenEm: Math.max(0, ...lines.map((l) => l.openEm)),
    maxSeenEm: Math.max(0, ...lines.map((l) => l.seenEm)),
    maxPeakEm: Math.max(0, ...lines.map((l) => l.peakEm)),
    maxSpreadEm: Math.max(0, ...lines.map((l) => l.spreadEm || 0)),
    fits: set.every((L) => L.endPx <= L.edgePx + 0.5),
    // The same with ぶら下げ (`hanging-punctuation`): a 、 or 。 set outside the edge is where it belongs. Safari puts the
    // glyph before it on a whole pixel
    fitsHanging: set.every((L) => L.endPx <= L.edgePx + 0.5 || (hangs && L.hungFromPx <= L.edgePx + 1)),
    lastCore,
    cuts,
  };
}

/**
 * Stage 2b (語の段, justified text). When a line of the setting chosen so far opens past the level's allowance
 * (`--ed-stretch-max`, 0.3em), choose the breaks again with that line as the first concern
 * (`solveBreaksWithinAllowance`), over the same break opportunities and with the same number of lines. The new breaks
 * stay only if the lines, measured again, are really better: the widest one closes and no more lines open past the
 * allowance than before. The browser's own setting is weighed too: an offset or a plan that opened a line wider than it
 * is dropped. Otherwise the DOM is left without a plan and the caller restores the earlier setting.
 *
 * @returns {{ delta: number, wide: boolean, apply: () => void } | null} `wide`: a line still opens to within a pixel of
 *          the allowance; `apply` sets the same plan again after an unwrap
 */
function _applyBreaksWithinAllowance(el, gSeg, range, isVertical, contentDimPx, deltas, opts) {
  const allowance = _stretchAllowanceEm(el, opts);
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  // Safari sets justified glyphs on whole pixels, so in a line that opens by 0.28em some gaps are a pixel wider.
  // The plan aims a pixel below the allowance, and a line within that pixel is already worth a second look.
  const target = allowance - 1 / fs;
  // What the reader sees is the opening the justification adds plus the offset on every character
  const read = (d) => {
    const r = _currentOpenings(el, gSeg, range, isVertical);
    const add = Math.max(0, d);
    const past = (k, limit) => r.lines.filter((l) => l[k] + add > limit + 1e-3).length;
    return {
      ...r,
      open: r.maxSeenEm + add,
      peak: r.maxPeakEm + add,
      openPast: past("seenEm", allowance),
      peakPast: past("peakEm", allowance),
      openNear: past("seenEm", target),
    };
  };
  // Closing the widest line counts first. A narrower advance after a seam alone must not be paid for with lines that
  // open visibly wider than before
  const better = (a, b) => a.open < b.open - 0.02 || (a.open <= Math.max(target - 1 / fs, b.open) && a.peak < b.peak - 0.02);

  const nowDelta = parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0;
  const now = read(nowDelta);
  const N = now.lines.length;
  if (N < 2 || contentDimPx < 120 || !now.fits) return null;
  if (Math.max(now.open, now.peak) <= target + 1e-3) return null;

  const setDelta = (d) => {
    unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
    if (d === 0) el.style.removeProperty("--ed-fit-offset");
    else el.style.setProperty("--ed-fit-offset", `${d}em`);
  };
  const apply = (d, solution) => {
    setDelta(d);
    const extracted = solution && _extractParagraphSegments(el, gSeg, range, isVertical, contentDimPx);
    if (extracted) _applyParagraphBalance(el, extracted, solution, contentDimPx);
  };
  // The bar to clear is the better of the setting chosen so far and the browser's own
  let bar = now;
  let kept = null;
  if (deltas.includes(0)) {
    setDelta(0);
    const natural = read(0);
    if (natural.lines.length === N && natural.fits && natural.lastCore >= Math.min(4, now.lastCore) && better(natural, now)) {
      bar = natural;
      kept = { delta: 0, wide: natural.open > target + 1e-3, apply: () => apply(0, null) };
    }
  }
  const minLastCore = Math.min(typeof opts.minLastCore === "number" ? opts.minLastCore : 4, bar.lastCore);

  const plans = [];
  for (const d of deltas) {
    setDelta(d);
    const extracted = _extractParagraphSegments(el, gSeg, range, isVertical, contentDimPx);
    if (!extracted) continue;
    _countSegmentGaps(extracted.segs, gSeg, el, fs);
    const solution = solveBreaksWithinAllowance(extracted.segs, {
      targetLines: N,
      contentDimPx,
      fontSizePx: fs,
      textIndentPx: parseFloat(cs.textIndent) || 0,
      minLastCore,
      allowanceEm: target - Math.max(0, d),
      afterUnitsOnly: _ideographJustifyCache === false,
    });
    if (!solution) continue;
    const over = (v) => Math.max(0, v + Math.max(0, d) - target);
    plans.push({ d, solution, rank: [over(solution.maxSeenEm), over(solution.maxPeakEm), solution.cost + Math.abs(d) * 0.9] });
  }
  plans.sort((a, b) => {
    for (let k = 0; k < 2; k++) if (Math.abs(a.rank[k] - b.rank[k]) > 0.005) return a.rank[k] - b.rank[k];
    return a.rank[2] - b.rank[2];
  });
  for (const { d, solution } of plans.slice(0, 3)) {
    apply(d, solution);
    const after = read(d);
    if (
      better(after, bar) &&
      after.lines.length === N &&
      after.fits &&
      after.lastCore >= minLastCore &&
      after.openPast <= bar.openPast &&
      after.peakPast <= bar.peakPast &&
      // Closing the widest line by less than a pixel is no reason to open others
      (after.openNear <= bar.openNear || after.open < bar.open - 1 / fs)
    ) {
      return { delta: d, wide: after.open > target + 1e-3, apply: () => apply(d, solution) };
    }
  }
  if (kept) kept.apply();
  else setDelta(nowDelta);
  return kept;
}

/**
 * The last look at a paragraph that still has a line past the allowance after everything else. Its widest line is all
 * that counts here: one line at 1.1em is a hole in the page and two at 0.4em in its place are not, so a plan that closes
 * it stands even if more lines end up past the allowance. The line count stays, the last line keeps its length, and a
 * word is split only where whole words do not bring the paragraph inside.
 *
 * @returns {boolean} whether the paragraph is set anew. If not, it is left without a plan, at its offset
 */
function _closeWidestLine(el, gSeg, range, isVertical, contentDimPx, deltas, opts) {
  const allowance = _stretchAllowanceEm(el, opts);
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const read = (d) => {
    const { maxSeenEm: open, lines, fitsHanging: fits, lastCore } = _currentOpenings(el, gSeg, range, isVertical, d);
    return { open, count: lines.length, fits, lastCore };
  };
  const nowDelta = parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0;
  let now = read(nowDelta);
  const N = now.count;
  if (N < 2 || contentDimPx < 120 || !now.fits || now.open <= allowance) return false;
  const minLastCore = Math.min(typeof opts.minLastCore === "number" ? opts.minLastCore : 4, now.lastCore);

  const setDelta = (d) => {
    unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
    if (d === 0) el.style.removeProperty("--ed-fit-offset");
    else el.style.setProperty("--ed-fit-offset", `${d}em`);
  };
  const extract = () =>
    _extractParagraphSegments(el, gSeg, range, isVertical, contentDimPx, { innerFolds: opts.innerFolds !== false, codeFolds: true });
  const apply = ({ d, solution }) => {
    setDelta(d);
    const extracted = solution && extract();
    if (extracted) _applyParagraphBalance(el, extracted, solution, contentDimPx, { strict: true });
  };

  setDelta(0);
  const natural = read(0);
  const extracted = extract();
  if (extracted) _countSegmentGaps(extracted.segs, gSeg, el, fs);
  // Browsers round gaps to whole pixels, so a plan aims a pixel inside
  const target = allowance - 1 / fs;
  const plansWith = (wholeWords) => {
    const plans = [];
    // Tracking opens a line as much as it fills it, so only a tightening one can better a plan (it lets a line take more).
    // The second margin fills a line to its last pixel: a plan the browser wraps after all is not kept
    for (const d of deltas) {
      for (const safetyMarginPx of [undefined, 0.25]) {
        const solution = solveBreaksWithinAllowance(extracted.segs, {
          targetLines: N,
          contentDimPx,
          fontSizePx: fs,
          textIndentPx: parseFloat(cs.textIndent) || 0,
          minLastCore,
          allowanceEm: target,
          afterUnitsOnly: _ideographJustifyCache === false,
          safetyMarginPx,
          innerBreakCost: opts.innerBreakCost,
          wholeWords,
          offsetPx: d * fs,
        });
        if (!solution) continue;
        const same = plans.some((p) => p.d === d && p.solution.breaks.join() === solution.breaks.join());
        const rank = [Math.max(0, solution.maxSeenEm - target), Math.max(0, solution.maxPeakEm - target), solution.cost - d * 0.9];
        if (!same) plans.push({ d, solution, rank });
      }
    }
    plans.sort((a, b) => {
      for (let k = 0; k < 2; k++) if (Math.abs(a.rank[k] - b.rank[k]) > 0.005) return a.rank[k] - b.rank[k];
      return a.rank[2] - b.rank[2];
    });
    return plans.slice(0, 4);
  };
  // Text moves for a gain the eye sees, to get inside the allowance, or to take back a setting that opened a line wider
  // than the browser's own did
  const closes = (open) =>
    open < now.open - 0.025 ||
    (open <= allowance && open < now.open - 0.003) ||
    (now.open > natural.open + 0.004 && open <= natural.open + 1e-3);
  let chosen = null;
  const inner = Boolean(extracted) && extracted.segs.some((g) => g.innerAfter);
  for (const wholeWords of inner ? [true, false] : [true]) {
    const plans = extracted ? plansWith(wholeWords) : [];
    if (!chosen) plans.push({ d: 0, solution: null });
    for (const plan of plans) {
      if (plan.solution && !closes(plan.solution.maxSeenEm)) continue;
      apply(plan);
      const after = read(plan.d);
      if (after.count !== N || !after.fits || after.lastCore < minLastCore || !closes(after.open)) continue;
      chosen = plan;
      now = after;
      break;
    }
    if (now.open <= allowance) break;
  }
  if (chosen) apply(chosen);
  else setDelta(nowDelta);
  return Boolean(chosen);
}

/**
 * Keep the text from `first` to `last` (geometry items) on one line with reversible `[data-ed-kp-join]` spans, the
 * glue Stage 2 uses. Whole groups (Latin, 縦中横, ruby, inseparable figures) are taken in, never cut. Where the run
 * starts or ends in the middle of an inline tag, the rest of that tag keeps its breaks, and a
 * `<wbr data-ed-kp-addwbr>` reopens the one right before the run (browsers disagree on a break between two boxes).
 * `closed`: the run may cut a glue box at its live folds, and closes the boxes inside it.
 * @returns {() => void} takes the join back
 */
function _joinRun(el, first, last, { closed = false } = {}) {
  const atom = (node) => {
    let top = null;
    for (let p = node.parentElement; p && p !== el; p = p.parentElement) {
      if (p.tagName === "CODE" && _foldsAtSpaces(p)) continue;
      const open = closed && ((p.hasAttribute("data-ed-split") && p.getAttribute("data-ed-split") !== "off") || _holdsLiveLink(p));
      if (!open && p.matches(_KP_PROTECTED_INLINE_SEL)) top = p;
    }
    return top;
  };
  const empty = (n) => (n.nodeType === 1 ? n.tagName === "WBR" : !(n.nodeValue || "").replace(/[\s\u2060\u200b\ufeff]+/g, ""));
  const spans = [];
  const touched = new Set();
  const wrap = (from, to, whiteSpace) => {
    const span = document.createElement("span");
    span.setAttribute("data-ed-kp-join", "1");
    span.style.whiteSpace = whiteSpace;
    from.parentNode.insertBefore(span, from);
    for (let n = from; n; ) {
      const next = n === to ? null : n.nextSibling;
      span.appendChild(n);
      n = next;
    }
    spans.push(span);
    return span;
  };
  let a = atom(first.node) || first.node;
  let b = atom(last.node) || last.node;
  // A `<code>` with spaces is taken in word by word
  const word = (it, node) => {
    const code = node.nodeType === 3 ? node.parentElement.closest("code") : null;
    const at = it.start ?? it.end;
    return code && el.contains(code) ? _codeWord(code, node, at, it.end ?? at) : null;
  };
  const head = word(first, a);
  const tail = word(last, b);
  if (head) {
    a = head.from;
    first = { node: a, start: head.start };
  }
  if (tail) {
    b = tail.to;
    last = { node: b, end: tail.end };
  }
  if (b.nodeType === 3 && last.end < b.nodeValue.length) {
    b.splitText(last.end);
    touched.add(b.parentNode);
  }
  if (a.nodeType === 3 && first.start > 0) {
    const rest = a.splitText(first.start);
    if (a === b) b = rest;
    a = rest;
    touched.add(a.parentNode);
  }
  let host = a.parentNode;
  while (host !== el && !host.contains(b)) host = host.parentNode;
  const outside = (n, side) => {
    for (let q = n[side]; q; q = q[side]) if (!empty(q)) return true;
    return false;
  };
  let reopen = null;
  const reopenBefore = (parent, node) => {
    reopen = document.createElement("wbr");
    reopen.setAttribute("data-ed-kp-addwbr", "1");
    parent.insertBefore(reopen, node);
  };
  const glue = [];
  if (_nowrapNeighboursHold()) {
    // The run in pieces side by side, one per tag it cuts. (WebKit draws text twice when a `normal` span inside a
    // `nowrap` one wraps, so the form below must never reach it.)
    const climb = (n, side) => {
      let cut = false;
      while (n.parentNode !== host) {
        const parent = n.parentNode;
        if (cut ? n[side === "previousSibling" ? "nextSibling" : "previousSibling"] : outside(n, side)) {
          const [from, to] = side === "previousSibling" ? [cut ? n.nextSibling : n, parent.lastChild] : [parent.firstChild, cut ? n.previousSibling : n];
          glue.push(wrap(from, to, "nowrap"));
          if (!cut && side === "previousSibling") reopenBefore(parent, glue[glue.length - 1]);
          cut = true;
        }
        n = parent;
      }
      return { n, cut };
    };
    const up = climb(a, "previousSibling");
    const down = climb(b, "nextSibling");
    const from = up.cut ? up.n.nextSibling : up.n;
    const to = down.cut ? down.n.previousSibling : down.n;
    if (from && to && from !== down.n.nextSibling && !(up.cut && down.cut && from === down.n)) glue.push(wrap(from, to, "nowrap"));
  } else {
    // One box over the whole run; what a tag holds outside the run is set as before
    const climb = (n, side) => {
      for (let depth = 0; n.parentNode !== host; depth++) {
        const parent = n.parentNode;
        if (outside(n, side)) {
          if (side === "previousSibling") {
            const free = wrap(parent.firstChild, n.previousSibling, "normal");
            if (depth === 0) reopenBefore(free, null);
          } else wrap(n.nextSibling, parent.lastChild, "normal");
        }
        n = parent;
      }
      return n;
    };
    a = climb(a, "previousSibling");
    b = climb(b, "nextSibling");
    glue.push(wrap(a, b, "nowrap"));
  }
  if (glue.length > 1) for (const span of glue) span.style.wordBreak = "keep-all";
  if (closed) for (const span of glue) span.style.setProperty("--ed-split-ws", "nowrap");
  const folds = glue
    .flatMap((span) => Array.from(span.querySelectorAll("wbr:not([data-ed-kp-wbr]):not([data-ed-inner]):not([data-ed-kp-addwbr])")))
    .filter((w) => w.closest('[data-ed-kp-join="1"]').style.whiteSpace === "nowrap");
  for (const w of folds) {
    w.setAttribute("data-ed-kp-wbr", "1");
    w.style.display = "none";
  }
  return () => {
    for (const w of folds) {
      w.removeAttribute("data-ed-kp-wbr");
      w.style.removeProperty("display");
      if (!w.getAttribute("style")?.trim()) w.removeAttribute("style");
    }
    if (reopen) reopen.remove();
    for (const span of spans.reverse()) {
      while (span.firstChild) span.parentNode.insertBefore(span.firstChild, span);
      span.remove();
    }
    touched.forEach((n) => n.normalize());
  };
}

/**
 * 字単位の段 (`char`): no paragraph ends in a line of a single character (`す。`). A character is brought down from the
 * line before, and where that line has no room left to open, every line in between passes one on, so a line further up
 * gives it. The browser keeps choosing the break itself, so kinsoku and inseparable groups hold. The line count stays,
 * no line opens past the level's allowance (四分), and a paragraph that cannot do it within that is left as it was.
 *
 * How far the lines have to open depends on `--ed-fit-offset`: a tightening one leaves each of them more to fill, and
 * a loosening one shares that out over every character. Where the character cannot be had with the offset chosen so
 * far, `offsets` (em) are tried; what they add counts as opening.
 */
function _fillLastLineStub(el, gSeg, range, isVertical, opts, offsets) {
  if (_passDownToStub(el, gSeg, range, isVertical, opts)) return true;
  const measure = () => _naturalLineGeometry(el, gSeg, range, isVertical);
  const openings = (geo) => computeLineOpenings(geo.lines, geo.edge, geo.fontSizePx);
  const ends = (geo) => _stripCorePunct(_lineText(geo.lines[geo.lines.length - 1])).length;
  const was = measure();
  if (was.lines.length < 2 || ends(was) !== 1) return false;
  const chosen = el.style.getPropertyValue("--ed-fit-offset");
  const allowance = _stretchAllowanceEm(el, opts);
  const before = openings(was);
  for (const d of offsets) {
    if (d === (parseFloat(chosen) || 0)) continue;
    if (d === 0) el.style.removeProperty("--ed-fit-offset");
    else el.style.setProperty("--ed-fit-offset", `${d}em`);
    const geo = measure();
    if (geo.lines.length !== was.lines.length) continue;
    // The offset alone can be enough
    if (ends(geo) > 1 ? openings(geo).every((v, i) => v <= allowance - Math.max(0, d) || v <= before[i] + 1e-3) : _passDownToStub(el, gSeg, range, isVertical, opts)) return true;
  }
  if (chosen) el.style.setProperty("--ed-fit-offset", chosen);
  else el.style.removeProperty("--ed-fit-offset");
  return false;
}

function _passDownToStub(el, gSeg, range, isVertical, opts) {
  const measure = () => _naturalLineGeometry(el, gSeg, range, isVertical);
  const coreOf = (L) => Array.from(_stripCorePunct(_lineText(L))).length;
  const geo = measure();
  const N = geo.lines.length;
  if (N < 2 || coreOf(geo.lines[N - 1]) !== 1) return false;
  const offset = Math.max(0, parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0);
  const allowance = _stretchAllowanceEm(el, opts) - offset;
  const before = computeLineOpenings(geo.lines, geo.edge, geo.fontSizePx);
  // The nearest line that stays a pixel inside the allowance (browsers round gaps to whole pixels) gives the character;
  // failing that, the nearest one inside the allowance.
  // depth: how many line starts move; take: how many characters the last line is given
  const tries = [];
  for (const limit of [allowance - 1 / geo.fontSizePx, allowance]) {
    for (let depth = 1; depth < N; depth++) for (let take = 1; take <= 3; take++) tries.push({ limit, depth, take });
  }
  for (const { limit, depth, take } of tries) {
    const undo = [];
    let joined = true;
    for (let k = 0; k < depth && joined; k++) {
      // From the end of the paragraph upwards, measured again each time: a join splits text nodes
      const now = k === 0 ? geo.lines : measure().lines;
      const line = now[N - 1 - k];
      const above = now[N - 2 - k];
      const from = above && !above.hard && above.items[above.items.length - (k === 0 ? take : 1)];
      // The closing punctuation after the last character never starts a line, so the run need not reach over it
      // (`<strong>お願いします</strong>。`)
      const to = line && (k === 0 ? line.items.find((it) => _stripCorePunct(_itemText(it))) : line.items[0]);
      if (from && to) undo.push(_joinRun(el, from, to));
      else joined = false;
    }
    if (joined) {
      const after = measure();
      const open = computeLineOpenings(after.lines, after.edge, after.fontSizePx);
      if (
        after.lines.length === N &&
        coreOf(after.lines[N - 1]) > 1 &&
        after.lines.every((L) => L.endPx <= L.edgePx + 0.5) &&
        open.every((v, i) => v <= limit + 1e-3 || v <= before[i] + 1e-3)
      ) {
        return true;
      }
    }
    while (undo.length) undo.pop()();
    Object.assign(geo, measure());
  }
  return false;
}

/**
 * Mitigate severe pre-code justified rivers (`> 0.50em`) caused by oversized inline `<code>`
 * identifiers/paths/URLs:
 * 1. On non-React DOM, reversibly insert `<wbr data-ed-kp-codewbr="1">` immediately after natural
 *    identifier delimiters (`_`, `/`, `-`, `.`) inside oversized `<code>` elements so tokens flow
 *    naturally onto the preceding line without mid-word/mid-number splits or copy-paste corruption.
 * 2. If a delimiter-free oversized `<code>` or React-owned element still leaves a `> 0.60em`
 *    pre-code river, apply reversible CSS `overflow-wrap: anywhere; word-break: break-all`
 *    (`data-ed-kp-codewrap="1"`) without mutating React's child node tree.
 */
function _mitigateOversizedCodeRivers(el, gSeg, range, isVertical, baseMetrics, isNonReactOrOptIn) {
  if (!baseMetrics || baseMetrics.lineCount < 2 || baseMetrics.maxStretch <= 0.45) return null;
  const contentDimPx = baseMetrics.contentDimPx || 0;
  if (contentDimPx < 120) return null;
  const codes = Array.from(el.querySelectorAll("code"));
  if (!codes.length) return null;

  // Identify oversized `<code>` spans (> 42% of container inline width when unbreakable)
  const oversized = [];
  for (let i = 0; i < codes.length; i++) {
    const cEl = codes[i];
    if (_isElementHidden(cEl)) continue;
    const txt = (cEl.textContent || "").trim();
    if (txt.length < 10) continue;
    const savedWs = cEl.style.whiteSpace;
    let dimPx = 0;
    try {
      cEl.style.whiteSpace = "nowrap";
      const b = cEl.getBoundingClientRect();
      dimPx = isVertical ? b.height : b.width;
    } finally {
      if (savedWs) cEl.style.whiteSpace = savedWs;
      else {
        cEl.style.removeProperty("white-space");
        if (!cEl.getAttribute("style")?.trim()) cEl.removeAttribute("style");
      }
    }
    if (dimPx > contentDimPx * 0.42) {
      oversized.push(cEl);
    }
  }
  if (!oversized.length) return null;

  let insertedWbrs = 0;
  if (isNonReactOrOptIn) {
    for (let i = 0; i < oversized.length; i++) {
      const cEl = oversized[i];
      const walker = document.createTreeWalker(cEl, NodeFilter.SHOW_TEXT);
      const tNodes = [];
      let tn;
      while ((tn = walker.nextNode())) tNodes.push(tn);
      for (let t = 0; t < tNodes.length; t++) {
        const node = tNodes[t];
        const str = node.nodeValue || "";
        if (str.length < 3 || !/[_/\-.]/.test(str)) continue;
        // Find delimiter-run boundaries strictly between non-delimiter non-whitespace characters
        const splitPositions = [];
        const delimRe = /([_/\-.]+)(?=[^\s_/\-.])/g;
        let m;
        while ((m = delimRe.exec(str))) {
          const startIdx = m.index;
          const endIdx = startIdx + m[1].length;
          if (startIdx > 0 && !/[\s_/\-.]/.test(str[startIdx - 1]) && endIdx < str.length) {
            splitPositions.push(endIdx);
          }
        }
        if (!splitPositions.length) continue;
        const frag = document.createDocumentFragment();
        let prev = 0;
        for (let s = 0; s < splitPositions.length; s++) {
          const pos = splitPositions[s];
          frag.appendChild(document.createTextNode(str.slice(prev, pos)));
          const wbr = document.createElement("wbr");
          wbr.setAttribute("data-ed-kp-codewbr", "1");
          frag.appendChild(wbr);
          insertedWbrs++;
          prev = pos;
        }
        if (prev < str.length) {
          frag.appendChild(document.createTextNode(str.slice(prev)));
        }
        if (node.parentNode) {
          node.parentNode.replaceChild(frag, node);
        }
      }
    }
  }

  let currentMetrics = insertedWbrs > 0 ? _measureParagraphHakogumi(el, gSeg, range, isVertical) : baseMetrics;
  // Revert delimiter `<wbr>` hints if they did not reduce the pre-code river
  if (insertedWbrs > 0 && currentMetrics.maxStretch >= baseMetrics.maxStretch - 0.05) {
    unwrapParagraphBalance(el, { keepSoftFolds: true });
    insertedWbrs = 0;
    currentMetrics = baseMetrics;
  }

  // Fallback for delimiter-free oversized `<code>` or React-owned elements when severe river (> 0.60em) remains
  let appliedCssWrap = false;
  if (currentMetrics.maxStretch > 0.60) {
    const appliedEls = [];
    for (let i = 0; i < oversized.length; i++) {
      const cEl = oversized[i];
      if (cEl.style.overflowWrap) cEl.setAttribute("data-ed-kp-prev-ow", cEl.style.overflowWrap);
      if (cEl.style.wordBreak) cEl.setAttribute("data-ed-kp-prev-wb", cEl.style.wordBreak);
      cEl.setAttribute("data-ed-kp-codewrap", "1");
      cEl.style.overflowWrap = "anywhere";
      cEl.style.wordBreak = "break-all";
      appliedEls.push(cEl);
    }
    const afterCss = _measureParagraphHakogumi(el, gSeg, range, isVertical);
    if (afterCss.maxStretch < currentMetrics.maxStretch - 0.05) {
      currentMetrics = afterCss;
      appliedCssWrap = true;
    } else {
      for (let i = 0; i < appliedEls.length; i++) {
        const cEl = appliedEls[i];
        const prevOw = cEl.getAttribute("data-ed-kp-prev-ow");
        const prevWb = cEl.getAttribute("data-ed-kp-prev-wb");
        cEl.removeAttribute("data-ed-kp-codewrap");
        cEl.removeAttribute("data-ed-kp-prev-ow");
        cEl.removeAttribute("data-ed-kp-prev-wb");
        if (prevOw) cEl.style.overflowWrap = prevOw;
        else cEl.style.removeProperty("overflow-wrap");
        if (prevWb) cEl.style.wordBreak = prevWb;
        else cEl.style.removeProperty("word-break");
        if (!cEl.getAttribute("style")?.trim()) cEl.removeAttribute("style");
      }
    }
  }

  return insertedWbrs > 0 || appliedCssWrap ? currentMetrics : null;
}

function _measureDetailedLinesForLastLine(el, gSeg, range, isVertical) {
  const cs = getComputedStyle(el);
  const fs = parseFloat(cs.fontSize) || 16;
  const lsPx = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
  const flow = _flowOf(el);
  const frames = _framesOf(el, isVertical, cs);
  const ends = flow.starts.length > 0;
  const startsAt = _startsAt(flow);
  const lines = [];
  const endLine = () => {
    if (lines.length) lines[lines.length - 1].hard = true;
  };
  for (const { node: tNode, box, at } of _ownText(el, flow)) {
    if (box) {
      const r = box.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (startsAt(at)) endLine();
      const line = _appendBox(lines, r, fs, isVertical, frames);
      if (flow.boxes.get(box).words) line.chars.push({ ch: "\ufffc", node: null, startU16: 0, endU16: 1, spanPx: 0, inCode: false, isProtected: true, isSpace: false });
      continue;
    }
    if (tNode.parentElement?.closest("pre, svg, rt, rp, .ed-sr-only, .sr-only")) continue;
    const str = tNode.nodeValue || "";
    if (!str) continue;
    const pEl = tNode.parentElement;
    const inCode = Boolean(pEl && pEl.closest("code"));
    const isProtected = Boolean(pEl && pEl.closest(_LAST_LINE_SKIP_ANCESTOR_SEL));
    const gs = gSeg ? Array.from(gSeg.segment(str), (s) => s.segment) : Array.from(str);
    let u16 = 0;
    let k = at;
    for (const ch of gs) {
      const len16 = ch.length;
      if (ends && _VISIBLE_RE.test(ch)) {
        if (startsAt(k)) endLine();
        k += _visibleIn(ch);
      }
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
            const frame = _frameAt(frames, startCoord);
            const isNewLine =
              !prev ||
              prev.frame !== frame ||
              (prev.boxOnly ? !_besideBox(prev, r, isVertical) : isVertical ? Math.abs(cx - prev.cx) > fs * 0.85 : Math.abs(midY - prev.midY) > Math.max(4, fs * 0.45));
            if (isNewLine) {
              lines.push({
                start: startCoord,
                end: endCoord,
                top: r.top,
                midY,
                cx,
                height: r.height || fs,
                frame,
                chars: [],
              });
            } else {
              if (prev.boxOnly) _settleOnText(prev, r, fs, isVertical);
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
  const [frame] = _framesOf(el, isVertical, cs);
  const contentDimPx = frame.hi - frame.lo;
  if (contentDimPx < 120) return false;

  const lsTotalEm = lsPx / fs;
  const cssFitOffsetEm = parseFloat(cs.getPropertyValue("--ed-fit-offset")) || 0;
  const activeFitEm = bestFitDeltaEm || cssFitOffsetEm;
  // Never allow negative micro-fitting (`--ed-fit-offset` or print `.fit-tight-*`) to depress base tracking below 0em.
  const lsBaseEm = Math.max(0, lsTotalEm - activeFitEm);
  const expansions = [];

  // A box in whole pixels does not tell the pitch: a character of 17px reads 18, and the last line under lines set solid
  // would be opened by that pixel. There the openings come from the room each line leaves, shared among its gaps.
  let openings = null;
  if (_browserRoundsBoxes()) {
    const geo = _naturalLineGeometry(el, gSeg, range, isVertical);
    if (geo.lines.length !== lines.length) return false;
    openings = computeLineOpenings(geo.lines, geo.edge, geo.fontSizePx);
  }

  for (let i = 0; i < lines.length - 1; i++) {
    const ln = lines[i];
    if (ln.hard || ln.allCode || ln.vis.length < 4 || ln.spanPx < contentDimPx * 0.85) continue;
    if (openings) {
      expansions.push(openings[i]);
    } else if (ln.kanjiPitchesEm.length >= 1) {
      expansions.push(_medianNumber(ln.kanjiPitchesEm) - (1.0 + lsTotalEm));
    } else {
      const natPx = _estimateLineNaturalEm(ln.vis, isVertical) * fs + ln.vis.length * lsPx;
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

  // Layer 2 guard: verify zero accidental line wrap AND zero horizontal/vertical overflow;
  // back off once at 0.5x delta or revert completely.
  const after = _measureParagraphHakogumi(el, gSeg, range, isVertical);
  if (after.lineCount <= baseLineCount && after.maxLineSpanPx <= contentDimPx + 1.5) return true;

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
        if (after2.lineCount <= baseLineCount && after2.maxLineSpanPx <= contentDimPx + 1.5) return true;
        unwrapLastLineSpans(el);
      }
    }
  }
  return false;
}

/**
 * W3C JLReq-compliant responsive Hakogumi micro-fitter (both horizontal-tb AND vertical-rl!):
 * - Stage 1 (zero DOM mutation, safe everywhere incl. React): pitch-dispersion-aware `--ed-fit-offset`
 *   micro-fitting capped at `±FIT_OFFSET_MAX_EM` (0.016em, and down to solid setting at `editorial`, `magazine` and `book`;
 *   `opts.fitOffsetMaxEm` to change) while `.ed-latin` and `.ed-tcy` remain locked at `0em`.
 * - Stage 2 (reversible DOM glue, auto-skipped on React-managed elements): Knuth-Plass paragraph line-break
 *   balancing preserving exact line count `N` with zero `<br>` and 100% native `text-align: justify`.
 * - Last-line average-pitch matching: harmonizes the final line with the newly balanced preceding lines.
 */
/* -------------------------------------------------------------------------------------------------------------
 * Stage 4: line fill where the browser does not justify Japanese (WebKit / Safari).
 *
 * The engine hands the last step of 箱組み to native `text-align: justify`. Chromium and Firefox widen the gaps
 * between ideographs; WebKit (Safari, and every in-app web view on iOS and macOS) widens only spaces, so under
 * `word-break: keep-all` a line that broke at a word boundary stays short (measured: up to 50px at 26ic, 130px at
 * phone width). When a non-final line ends short of the box edge, its shortfall is spread over the gaps between its
 * Japanese characters with `letter-spacing` on the text runs of that line only. Latin, caps, tcy, code and ruby
 * keep their own spacing. Breaks are never changed: if a line would move, the fill is taken back.
 * ----------------------------------------------------------------------------------------------------------- */

const _FILL_UNIT_RE = /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff01-\uff60々〆]/;
const _FILL_SKIP_SEL =
  "code, pre, svg, rt, rp, ruby, .ed-sr-only, .sr-only, .ed-latin, .ed-latin-pure, .ed-latin-ch, .ed-caps, .ed-caps-phrase, .ed-caps-optical, .ed-tcy, [data-ed-last-line]";
/** Spaces in here are part of the content (a command, a key name), not word spaces the fill may widen. */
const _FILL_VERBATIM_SEL = "code, pre, kbd, samp, svg, math";
/** Smallest shortfall (px) worth filling, and the margin kept from the edge so a line never overflows. */
const _FILL_MIN_PX = 0.75;
const _FILL_SAFETY_PX = 0.3;

/**
 * Pure planner: how much extra spacing each gap of each line gets.
 * @param {{ endPx: number, units: number, endsWithUnit: boolean, edgePx?: number }[]} lines all lines of the block, in
 *        order; `edgePx`: where this line ends, if not where the others do (columns)
 * @param {number} edgePx content edge (inline end) of the block
 * @param {{ minPx?: number, safetyPx?: number, maxPerGapEm?: number, fontSizePx?: number }} [opts]
 * @returns {number[]} extra px per gap for each line (0 = left alone; the last line is always 0)
 */
export function planLineFill(lines, edgePx, opts = {}) {
  const minPx = Number.isFinite(opts.minPx) ? opts.minPx : _FILL_MIN_PX;
  const safety = Number.isFinite(opts.safetyPx) ? opts.safetyPx : _FILL_SAFETY_PX;
  const maxPer = Number.isFinite(opts.maxPerGapEm) && Number.isFinite(opts.fontSizePx) ? opts.maxPerGapEm * opts.fontSizePx : Infinity;
  return lines.map((L, i) => {
    if (i === lines.length - 1 || L.hard) return 0;
    const slack = (L.edgePx ?? edgePx) - L.endPx - safety;
    const gaps = L.units - (L.endsWithUnit ? 1 : 0);
    if (!(slack > minPx - safety) || gaps <= 0) return 0;
    return Math.min(maxPer, slack / gaps);
  });
}

function _restoreFillAlign(host) {
  if (!host || !host.hasAttribute || !host.hasAttribute("data-ed-fill-align")) return;
  for (const b of host.querySelectorAll("[data-ed-fill-keep]")) {
    b.style.textAlign = b.getAttribute("data-ed-fill-keep");
    b.removeAttribute("data-ed-fill-keep");
    if (!b.getAttribute("style")?.trim()) b.removeAttribute("style");
  }
  const prev = host.getAttribute("data-ed-fill-align");
  host.removeAttribute("data-ed-fill-align");
  host.style.removeProperty("text-align");
  if (prev) host.style.textAlign = prev;
  if (!host.getAttribute("style")?.trim()) host.removeAttribute("style");
}

/** Remove every `<span data-ed-line-fill>` inside `el` and restore plain text nodes. */
export function unwrapLineFill(el) {
  if (!el || !el.querySelectorAll) return 0;
  el._edPreFillNat = null;
  const edges = _untrimAutospace(el);
  const spans = Array.from(el.querySelectorAll("span[data-ed-line-fill]"));
  const parents = new Set();
  for (const sp of spans) {
    const parent = sp.parentNode;
    if (!parent) continue;
    parents.add(parent);
    while (sp.firstChild) parent.insertBefore(sp.firstChild, sp);
    parent.removeChild(sp);
  }
  for (const p of parents) if (typeof p.normalize === "function") p.normalize();
  for (const host of el.querySelectorAll("[data-ed-line-fill]")) host.removeAttribute("data-ed-line-fill");
  for (const host of el.querySelectorAll("[data-ed-fill-align]")) _restoreFillAlign(host);
  _restoreFillAlign(el);
  if (el.hasAttribute && el.hasAttribute("data-ed-line-fill")) el.removeAttribute("data-ed-line-fill");
  return spans.length + edges;
}

function _lineFillGeometry(el, gSeg, range, isVertical) {
  const cs = getComputedStyle(el);
  const frames = _framesOf(el, isVertical, cs);
  const flow = _flowOf(el);
  const ends = flow.starts.length > 0;
  const startsAt = _startsAt(flow);
  const items = [];
  let glyph = null;
  for (const { node, box: atom, at } of _ownText(el, flow)) {
    if (atom) {
      const r = atom.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (startsAt(at) && glyph) glyph.hard = true;
      const { margin, words } = flow.boxes.get(atom);
      glyph = {
        node: atom,
        box: true,
        words,
        start: 0,
        end: 0,
        at: isVertical ? r.top : r.left,
        lo: isVertical ? r.left : r.top,
        hi: isVertical ? r.right : r.bottom,
        endPx: (isVertical ? r.bottom : r.right) + margin,
        unit: false,
      };
      items.push(glyph);
      continue;
    }
    const text = node.nodeValue || "";
    if (!text) continue;
    const parent = node.parentElement;
    if (!parent || parent.closest(".ed-sr-only, .sr-only, rt, rp")) continue;
    const skip = Boolean(parent.closest(_FILL_SKIP_SEL));
    const verbatim = Boolean(parent.closest(_FILL_VERBATIM_SEL));
    // Two figures set 縦中横 stand side by side across the column: neither shows how wide the column is, so a column
    // that starts with them would read as two
    const tcy = parent.closest(".ed-tcy");
    const box = tcy && isVertical ? tcy.getBoundingClientRect() : null;
    // A text node set as one box (most are: `<wbr>` cuts the text into words) is read once, not glyph by glyph
    let whole = null;
    if (!/\s/.test(text)) {
      range.selectNodeContents(node);
      const boxes = range.getClientRects();
      if (boxes.length === 1 && (boxes[0].width > 0.1 || boxes[0].height > 0.1)) whole = boxes[0];
    }
    let off = 0;
    let k = at;
    const graphemes = gSeg ? Array.from(gSeg.segment(text), (g) => g.segment) : Array.from(text);
    for (const g of graphemes) {
      const start = off;
      off += g.length;
      if (/^[\u2060\u200b\u00ad\ufeff]+$/.test(g)) continue;
      if (/^[ \u00a0]+$/.test(g)) {
        // A word space: no box of its own for line grouping; remembered for the line it sits in
        items.push({ node, start, end: off, space: true, code: verbatim });
        continue;
      }
      if (/^\s+$/.test(g)) continue;
      if (ends) {
        if (startsAt(k) && glyph) glyph.hard = true;
        k += _visibleIn(g);
      }
      let r = whole;
      if (!r) {
        range.setStart(node, start);
        range.setEnd(node, off);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0.1 || r.height > 0.1);
        r = rects[rects.length - 1];
      }
      if (!r) continue;
      glyph = {
        node,
        start,
        end: off,
        at: isVertical ? (box || r).top : r.left,
        lo: isVertical ? (box || r).left : r.top,
        hi: isVertical ? (box || r).right : r.bottom,
        // of the glyph, or of the box it ends in (`boxed`)
        endPx: isVertical ? (box || r).bottom : r.right,
        boxed: r === whole && !box,
        unit: !skip && _FILL_UNIT_RE.test(g),
      };
      items.push(glyph);
    }
  }
  // Lines: consecutive glyphs whose cross-axis extents overlap (scaled Latin sits a little off the kana)
  const lines = [];
  for (const it of items) {
    if (it.space) {
      const L = lines[lines.length - 1];
      if (L) (it.code ? (L.codeSpaces ||= []) : (L.spaces ||= [])).push({ ...it, after: L.items.length });
      continue;
    }
    const L = lines[lines.length - 1];
    const frame = _frameAt(frames, it.at);
    if (L && L.frame === frame && it.lo < L.hi - 2 && it.hi > L.lo + 2) {
      L.items.push(it);
      L.lo = Math.min(L.lo, it.lo);
      L.hi = Math.max(L.hi, it.hi);
    } else {
      lines.push({ lo: it.lo, hi: it.hi, frame, edgePx: frames[frame].hi, items: [it] });
    }
  }
  for (const L of lines) {
    // The text ends it there: like the last line, it is not set to the edge
    L.hard = L.items.some((it) => it.hard);
    // only spaces between two glyphs of the line count (a trailing space hangs at the break)
    L.spaces = (L.spaces || []).filter((sp) => sp.after < L.items.length);
    L.codeSpaces = (L.codeSpaces || []).filter((sp) => sp.after < L.items.length).length;
    L.units = L.items.filter((x) => x.unit).length;
    const last = L.items[L.items.length - 1];
    L.endsWithUnit = Boolean(last && last.unit);
    // The box of a word can reach past its last glyph (WebKit justifies after a 。 that ends the line): the line ends
    // where that glyph does
    if (last.boxed) {
      range.setStart(last.node, last.start);
      range.setEnd(last.node, last.end);
      const r = range.getBoundingClientRect();
      const end = isVertical ? r.bottom : r.right;
      for (let i = L.items.length - 1; i >= 0 && L.items[i].node === last.node; i--) L.items[i].endPx = Math.min(L.items[i].endPx, end);
    }
    L.endPx = Math.max(...L.items.map((x) => x.endPx));
    // Where a 、 or 。 that ends past the edge begins (it may be hanging there)
    if (L.endPx > L.edgePx + 0.5 && /^[、。，．]$/.test(_itemText(last))) {
      range.setStart(last.node, last.start);
      range.setEnd(last.node, last.end);
      const r = range.getBoundingClientRect();
      L.hungFromPx = isVertical ? r.top : r.left;
    }
  }
  for (const { el: box, margin } of flow.tails) {
    if (flow.boxes.has(box)) continue;
    for (const r of box.getClientRects()) {
      const at = isVertical ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2;
      const frame = _frameAt(frames, isVertical ? r.top : r.left);
      const L = lines.find((x) => x.frame === frame && at > x.lo && at < x.hi);
      if (!L) continue;
      L.endPx = Math.max(L.endPx, (isVertical ? r.bottom : r.right) + margin);
      L.boxes = (L.boxes || 0) + 1;
    }
  }
  return { edge: frames[0].hi, lines, fontSizePx: parseFloat(cs.fontSize) || 16 };
}

/** The `.ed-as-e` box a line ends with, if it still carries its 1/8 em 和欧アキ there (not trimmed by `data-ed-as-edge`). */
function _keptLineEndAutospace(el, L) {
  const last = L.items[L.items.length - 1];
  const host = last && last.node.parentElement ? last.node.parentElement.closest(".ed-as-e") : null;
  if (!host || !el.contains(host) || host.hasAttribute("data-ed-as-edge")) return null;
  if (last.end < (last.node.nodeValue || "").trimEnd().length) return null;
  const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  let lastText = null;
  while (w.nextNode()) if ((w.currentNode.nodeValue || "").trim()) lastText = w.currentNode;
  return lastText === last.node ? host : null;
}

/** Of the fill targets of a line, those whose text node is covered from its first to its last character. */
function _wholeNodeTargets(targets) {
  const byNode = new Map();
  for (const it of targets) {
    if (!byNode.has(it.node)) byNode.set(it.node, []);
    byNode.get(it.node).push(it);
  }
  const out = [];
  for (const [node, list] of byNode) {
    list.sort((a, b) => a.start - b.start);
    let at = 0;
    for (const it of list) {
      if (it.start !== at) break;
      at = it.end;
    }
    if (at === (node.nodeValue || "").length && list[0].start === 0) out.push(...list);
  }
  return out;
}

/** The character of a geometry item; a box with text in it stands for one. */
const _itemText = (it) => (it.box ? (it.words ? "\ufffc" : "") : it.node.nodeValue.slice(it.start, it.end));

function _lineText(L) {
  return L.items.map(_itemText).join("");
}

/** What stands on a line: its text and how many inline boxes (an icon that drops to the next line changes this one). */
function _lineHolds(L) {
  return `${_lineText(L)}${"\ufffc".repeat((L.boxes || 0) + L.items.filter((it) => it.box && !it.words).length)}`;
}

/** Wrap the given graphemes of one line in `span[data-ed-line-fill]` runs (one span per contiguous run per text node). */
function _wrapFillRuns(items) {
  const byNode = new Map();
  for (const it of items) {
    if (!byNode.has(it.node)) byNode.set(it.node, []);
    byNode.get(it.node).push(it);
  }
  const spans = [];
  for (const [node, list] of byNode) {
    if (!node.parentNode) continue;
    list.sort((a, b) => a.start - b.start);
    const runs = [];
    for (const it of list) {
      const R = runs[runs.length - 1];
      if (R && R.end === it.start) R.end = it.end;
      else runs.push({ start: it.start, end: it.end });
    }
    const base = parseFloat(getComputedStyle(node.parentElement).letterSpacing) || 0;
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i];
      let target = node;
      if (run.end < target.nodeValue.length) target.splitText(run.end);
      if (run.start > 0) target = target.splitText(run.start);
      const span = document.createElement("span");
      span.setAttribute("data-ed-line-fill", "1");
      span._edFillBase = base;
      target.parentNode.insertBefore(span, target);
      span.appendChild(target);
      spans.push(span);
    }
  }
  return spans;
}

/** Take fill spans out again and give their parents back the text nodes they had. */
function _dropFillSpans(spans) {
  for (const sp of spans) {
    const parent = sp.parentNode;
    if (!parent) continue;
    while (sp.firstChild) parent.insertBefore(sp.firstChild, sp);
    parent.removeChild(sp);
    parent.normalize();
  }
}

function _fillSpaces(el, gSeg, range, isVertical, i, L, restPx, text) {
  const spans = [];
  for (const sp of [...L.spaces].reverse()) {
    let target = sp.node;
    if (!target.parentNode) continue;
    if (sp.end < target.nodeValue.length) target.splitText(sp.end);
    if (sp.start > 0) target = target.splitText(sp.start);
    const span = document.createElement("span");
    span.setAttribute("data-ed-line-fill", "1");
    span._edWordBase = parseFloat(getComputedStyle(target.parentElement).wordSpacing) || 0;
    target.parentNode.insertBefore(span, target);
    span.appendChild(target);
    spans.push(span);
  }
  let add = restPx / spans.length;
  for (let step = 0; step < 6 && add > 0.05; step++) {
    for (const span of spans) span.style.wordSpacing = `${(span._edWordBase + add).toFixed(3)}px`;
    const g = _lineFillGeometry(el, gSeg, range, isVertical);
    if (g.lines[i] && _lineText(g.lines[i]) === text && g.lines[i].endPx <= g.lines[i].edgePx + 0.5) return true;
    add *= 0.8;
  }
  _dropFillSpans(spans);
  return false;
}

function _setFill(spans, per) {
  for (const sp of spans) sp.style.letterSpacing = `${((sp._edFillBase || 0) + per).toFixed(3)}px`;
}

/**
 * Fill one line at a time, top to bottom (a fill never moves the lines above it). Browsers do not add exactly
 * `letter-spacing × gaps` (WebKit measured +17% on a mixed line), so each line is corrected from its measured end
 * in a few steps; a line that would rewrap is backed off, and if a line still moves, everything is taken back.
 */
function _applyLineFill(el, gSeg, range, isVertical, opts = {}) {
  // Where the browser leaves Japanese lines short it pours the whole shortfall into word spaces instead
  // (`LINE      Seed      JP`), so the fill takes over every line: alignment goes to start (it never moves a
  // break) and each line gets its gaps widened evenly, spaces keeping their calibrated width.
  if (!el.hasAttribute("data-ed-fill-align")) {
    // A block inside takes its alignment from here, and has lines of its own
    for (const b of _flowOf(el).blocks) {
      if (b.hasAttribute("data-ed-fill-keep") || getComputedStyle(b).textAlign !== "justify") continue;
      b.setAttribute("data-ed-fill-keep", b.style.textAlign || "");
      b.style.textAlign = "justify";
    }
    el.setAttribute("data-ed-fill-align", el.style.textAlign || "");
    // `important`: utility classes such as `.ed-prose-justify` set `text-align: justify !important`
    el.style.setProperty("text-align", "start", "important");
  }
  let geo = _lineFillGeometry(el, gSeg, range, isVertical);
  if (geo.lines.length < 2) {
    _restoreFillAlign(el);
    return false;
  }
  const preFillNat = _summarizeNaturalGeo(geo, isVertical);
  const maxPer = (Number.isFinite(opts.lineFillMaxEm) ? opts.lineFillMaxEm : 1) * geo.fontSizePx;
  const texts = geo.lines.map(_lineHolds);
  const blockBefore = _blockSizeOf(el, isVertical);
  let filled = 0;

  for (let i = 0; i < geo.lines.length - 1; i++) {
    const L = geo.lines[i];
    if (L.hard) continue;
    const slack0 = L.edgePx - L.endPx - _FILL_SAFETY_PX;
    if (!(slack0 > _FILL_MIN_PX - _FILL_SAFETY_PX)) continue;
    const fillTargets = (line) => {
      const lastIdx = line.items.length - 1;
      return line.items.filter((it, k) => it.unit && !(k === lastIdx && line.endsWithUnit));
    };
    let targets = fillTargets(L);
    if (!targets.length) continue;
    const tailHost = _keptLineEndAutospace(el, L);
    let spans = [];
    let per = 0;
    let good = 0;
    const tryFill = (line) => {
      spans = _wrapFillRuns(targets);
      per = Math.min(maxPer, slack0 / targets.length);
      good = 0;
      let bad = Infinity;
      for (let step = 0; step < 10; step++) {
        _setFill(spans, per);
        geo = _lineFillGeometry(el, gSeg, range, isVertical);
        const now = geo.lines[i];
        const intact = now && _lineHolds(now) === texts[i] && geo.lines.length === texts.length;
        if (!intact || now.endPx > now.edgePx + 0.5) {
          // The line rewrapped: WebKit's line breaker can need a few px more than the glyph boxes show
          bad = per;
          per = (good + bad) / 2;
          if (bad - good < 0.02) break;
          continue;
        }
        const added = now.endPx - line.endPx;
        if (step === 0 && added < 0.2 * per * targets.length) {
          // The browser absorbed the spacing into its own justification: nothing to fill here
          break;
        }
        good = per;
        const rest = now.edgePx - now.endPx - _FILL_SAFETY_PX;
        if (Math.abs(rest) <= 0.35 || per >= maxPer) break;
        let next = added > 0.01 ? per * (slack0 / added) : per + rest / targets.length;
        next = Math.min(maxPer, next);
        if (next >= bad - 0.01) next = (good + bad) / 2;
        if (Math.abs(next - per) < 0.005) break;
        per = next;
      }
    };
    const dropSpans = () => {
      _dropFillSpans(spans);
      spans = [];
      geo = _lineFillGeometry(el, gSeg, range, isVertical);
    };
    tryFill(L);
    if (!(good > 0)) {
      // Cutting a text node costs the line its kerning across the cut (WebKit shapes each text node on its own), and a
      // line with a pixel of slack cannot afford that: it rewraps before any spacing is added. Such a line is filled
      // through the text nodes that take the fill whole, which need no cut.
      dropSpans();
      const again = geo.lines.length === texts.length ? geo.lines[i] : null;
      targets = again && _lineHolds(again) === texts[i] ? _wholeNodeTargets(fillTargets(again)) : [];
      if (targets.length) {
        tryFill(again);
        if (!(good > 0)) dropSpans();
      }
    }
    if (good > 0) {
      if (good !== per) {
        _setFill(spans, good);
        geo = _lineFillGeometry(el, gSeg, range, isVertical);
      }
      // A line end that kept its 1/8 em 和欧アキ (dropping it would have pulled the next word up): now that the line
      // is full the next word no longer fits, so the アキ goes and its width is spread over the line as well.
      if (tailHost && good < maxPer) {
        const holds = (g) => g.lines.length === texts.length && g.lines[i] && _lineHolds(g.lines[i]) === texts[i] && g.lines[i].endPx <= g.lines[i].edgePx + 0.5;
        tailHost.setAttribute("data-ed-as-edge", "1");
        let g2 = _lineFillGeometry(el, gSeg, range, isVertical);
        if (holds(g2)) {
          preFillNat.lines[i].endPx -= preFillNat.fontSizePx * 0.125;
          const rest2 = g2.lines[i].edgePx - g2.lines[i].endPx - _FILL_SAFETY_PX;
          for (const share of [1, 0.6]) {
            if (!(rest2 > 0.35)) break;
            const per2 = Math.min(maxPer, good + (rest2 * share) / targets.length);
            _setFill(spans, per2);
            g2 = _lineFillGeometry(el, gSeg, range, isVertical);
            if (holds(g2)) {
              good = per2;
              break;
            }
            _setFill(spans, good);
          }
        } else {
          tailHost.removeAttribute("data-ed-as-edge");
        }
        geo = _lineFillGeometry(el, gSeg, range, isVertical);
      }
      // A loose line with few Japanese gaps: once they reach the cap, the rest goes to its word spaces
      const nowL = geo.lines[i];
      const restPx = nowL ? nowL.edgePx - nowL.endPx - _FILL_SAFETY_PX : 0;
      if (good >= maxPer - 1e-6 && restPx > _FILL_MIN_PX && nowL.spaces && nowL.spaces.length) {
        _fillSpaces(el, gSeg, range, isVertical, i, nowL, restPx, texts[i]);
        geo = _lineFillGeometry(el, gSeg, range, isVertical);
      }
      filled++;
    }
  }
  if (!filled) {
    _restoreFillAlign(el);
    return false;
  }
  el.setAttribute("data-ed-line-fill", "1");

  // Breaks must not move: same lines, same text on each, same block size
  const after = _lineFillGeometry(el, gSeg, range, isVertical);
  const blockAfter = _blockSizeOf(el, isVertical);
  const moved = after.lines.length !== texts.length || after.lines.some((Lx, k) => _lineHolds(Lx) !== texts[k]);
  if (moved || Math.abs(blockAfter - blockBefore) > 0.5) {
    unwrapLineFill(el);
    return false;
  }
  el._edPreFillNat = preFillNat;
  return true;
}

/**
 * 和欧間のアキ at a line edge (JLREQ §3.2.2: none at the start or end of a line). The engine sets the 1/8 em as a margin
 * on `.ed-as-e` / `.ed-as-s`, which the browser keeps when the line breaks right there, so the line ends 1/8 em short
 * of the edge in every browser. Mark those edges (`data-ed-as-edge`, zeroed in the stylesheet) once lines are known.
 * Reverted if any line would change. Returns how many marks were set.
 */
function _trimAutospaceAtLineEdges(el, gSeg, range, isVertical) {
  if (!el.querySelector(".ed-as-e, .ed-as-s")) return 0;
  const geo = _lineFillGeometry(el, gSeg, range, isVertical);
  if (geo.lines.length < 2) return 0;
  const lastTextIn = (host) => {
    const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    let last = null;
    while (w.nextNode()) if ((w.currentNode.nodeValue || "").trim()) last = w.currentNode;
    return last;
  };
  const firstTextIn = (host) => {
    const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if ((w.currentNode.nodeValue || "").trim()) return w.currentNode;
    return null;
  };
  const marks = [];
  geo.lines.forEach((L, i) => {
    const first = L.items[0];
    const last = L.items[L.items.length - 1];
    if (i < geo.lines.length - 1 && last) {
      const host = last.node.parentElement && last.node.parentElement.closest(".ed-as-e");
      if (host && el.contains(host) && lastTextIn(host) === last.node && last.end >= (last.node.nodeValue || "").trimEnd().length) marks.push(host);
    }
    if (i > 0 && first) {
      const host = first.node.parentElement && first.node.parentElement.closest(".ed-as-s");
      if (host && el.contains(host) && firstTextIn(host) === first.node && first.start === 0) marks.push(host);
    }
  });
  if (!marks.length) return 0;
  // One edge at a time: a line that loses its 1/8 em may now take the next word, which would move the breaks the
  // earlier stages chose, so such an edge keeps its space (the line then ends at most 1/8 em short).
  const texts = geo.lines.map(_lineHolds);
  let kept = 0;
  for (const m of marks) {
    m.setAttribute("data-ed-as-edge", "1");
    const after = _lineFillGeometry(el, gSeg, range, isVertical);
    if (after.lines.length !== texts.length || after.lines.some((Lx, k) => _lineHolds(Lx) !== texts[k])) {
      m.removeAttribute("data-ed-as-edge");
    } else {
      kept++;
    }
  }
  return kept;
}

function _untrimAutospace(el) {
  if (!el || !el.querySelectorAll) return 0;
  const marks = Array.from(el.querySelectorAll("[data-ed-as-edge]"));
  for (const m of marks) m.removeAttribute("data-ed-as-edge");
  return marks.length;
}

/* -------------------------------------------------------------------------------------------------------------
 * Stage 0 (opt-in, `preferPhraseBreaks: true`): soft folds of the 語 (`word`) level.
 *
 * At that level the markup carries `<wbr data-ed-soft>` before a particle that follows a content word and between
 * number groups. They are live in justified body text by CSS alone, so no line is left wide open because a long
 * phrase did not fit, with no script and no layout shift. A line that starts with a particle is still the weaker
 * break, so this stage can take a fold back (`data-ed-soft="off"`) wherever the phrase can stay whole within the
 * level's allowance (`--ed-stretch-max`, 0.3em) and the paragraph keeps its line count. Only attributes change and
 * nothing below the paragraph moves, but words do move from one line to the next inside it, which the Layout
 * Instability API counts (a word that hops to the start of the next line travels a whole line width). That is why
 * the stage is off by default: use it where the paragraph is fitted before it is shown.
 * ----------------------------------------------------------------------------------------------------------- */

function _softFoldsLive(el) {
  if (!el || typeof getComputedStyle !== "function") return false;
  const v = getComputedStyle(el).getPropertyValue("--ed-soft-wbr").trim();
  return v !== "" && v !== "none";
}

function _breaksAtCharLevel(el) {
  const wb = getComputedStyle(el).wordBreak;
  return Boolean(wb) && wb !== "keep-all";
}

function _stretchAllowanceEm(el, opts = {}) {
  if (Number.isFinite(opts.maxStretchEm)) return opts.maxStretchEm;
  const v = parseFloat(getComputedStyle(el).getPropertyValue("--ed-stretch-max"));
  return Number.isFinite(v) && v > 0 ? v : 0.3;
}

function _charOverLimitEm(cs) {
  const v = parseFloat(cs.getPropertyValue("--ed-char-over"));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

function _canAutoSwitchBreak(el) {
  if (!el || !el.getAttribute) return false;
  if (el.closest && el.closest("td, th")) return false;
  if (!el.hasAttribute("data-ed-break")) return true;
  if (el.hasAttribute("data-ed-break-auto")) return true;
  return (el.getAttribute("data-ed-break") || "").trim().toLowerCase() === "auto";
}

function _clearAutoBreak(el) {
  if (!el || !el.hasAttribute || !el.hasAttribute("data-ed-break-auto")) return false;
  const prev = el.getAttribute("data-ed-break-auto");
  el.removeAttribute("data-ed-break-auto");
  if (el.getAttribute("data-ed-break") === "char") {
    if (prev) el.setAttribute("data-ed-break", prev);
    else el.removeAttribute("data-ed-break");
  }
  el._edFitKey = null;
  el._edFitDim = null;
  return true;
}

function _unwrapAutoBreaks(el) {
  if (!el) return 0;
  let n = _clearAutoBreak(el) ? 1 : 0;
  if (el.querySelectorAll) {
    for (const node of Array.from(el.querySelectorAll("[data-ed-break-auto]"))) {
      if (_clearAutoBreak(node)) n++;
    }
  }
  return n;
}

function _setSoftFold(w, off) {
  w.setAttribute("data-ed-soft", off ? "off" : "");
  const box = w.parentElement && w.parentElement.hasAttribute("data-ed-split") ? w.parentElement : null;
  if (box) {
    let allOff = true;
    for (let c = box.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1 && c.tagName === "WBR" && c.hasAttribute("data-ed-soft") && c.getAttribute("data-ed-soft") !== "off") allOff = false;
    }
    box.setAttribute("data-ed-split", allOff ? "off" : "");
  }
}

/** Put every soft fold the fitter took back into its natural state again. Returns how many were restored. */
export function unwrapSoftFolds(el) {
  if (!el || !el.querySelectorAll) return 0;
  const offs = Array.from(el.querySelectorAll('wbr[data-ed-soft="off"]'));
  for (const w of offs) w.setAttribute("data-ed-soft", "");
  for (const box of el.querySelectorAll('[data-ed-split="off"]')) box.setAttribute("data-ed-split", "");
  return offs.length;
}

/** Take the link folds of a paragraph out of play, or put them back. Returns how many were changed. */
function _setLinkFolds(el, off) {
  const links = Array.from(el.querySelectorAll(off ? 'wbr[data-ed-link]:not([data-ed-link="off"])' : 'wbr[data-ed-link="off"]'));
  for (const w of links) w.setAttribute("data-ed-link", off ? "off" : "");
  return links.length;
}

/**
 * The text in an `inline-block` is not the paragraph's to space: what the fit sets on the paragraph or around the box is
 * kept out of it. Returns how many boxes were changed.
 */
function _shieldBoxes(el, flow) {
  let n = 0;
  for (const [box, { words }] of flow.boxes) {
    if (!words || box.hasAttribute("data-ed-box")) continue;
    const cs = getComputedStyle(box);
    const own = [];
    for (const k of ["letterSpacing", "whiteSpace", "wordBreak"]) {
      own.push(box.style[k]);
      box.style[k] = cs[k];
    }
    box.setAttribute("data-ed-box", own.join("|"));
    n++;
  }
  return n;
}

function _unshieldBoxes(el) {
  const boxes = Array.from(el.querySelectorAll("[data-ed-box]"));
  for (const box of boxes) {
    const own = box.getAttribute("data-ed-box").split("|");
    ["letterSpacing", "whiteSpace", "wordBreak"].forEach((k, i) => (box.style[k] = own[i] || ""));
    box.removeAttribute("data-ed-box");
    if (!box.getAttribute("style")?.trim()) box.removeAttribute("style");
  }
  return boxes.length;
}

/** Line geometry with justification switched off, so each line shows its natural end. */
function _naturalLineGeometry(el, gSeg, range, isVertical) {
  const prev = el.style.getPropertyValue("text-align");
  const prio = el.style.getPropertyPriority("text-align");
  el.style.setProperty("text-align", "start", "important");
  try {
    return _lineFillGeometry(el, gSeg, range, isVertical);
  } finally {
    if (prev) el.style.setProperty("text-align", prev, prio);
    else el.style.removeProperty("text-align");
    if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
  }
}

/**
 * Pure helper: how far each non-final line has to open to reach the edge, in em per gap (a gap = the space after a
 * Japanese character, or a word space). The last line is `0`, and so is a `hard` one (it ends at a `<br>`).
 * @param {{ endPx: number, units: number, endsWithUnit: boolean, spaces?: unknown[], hard?: boolean, edgePx?: number }[]} lines
 * @param {number} edgePx
 * @param {number} fontSizePx
 * @returns {number[]}
 */
export function computeLineOpenings(lines, edgePx, fontSizePx) {
  const fs = fontSizePx > 0 ? fontSizePx : 16;
  return lines.map((L, i) => {
    if (i === lines.length - 1 || L.hard) return 0;
    const slack = (L.edgePx ?? edgePx) - L.endPx;
    if (!(slack > 0)) return 0;
    const gaps = L.units - (L.endsWithUnit ? 1 : 0) + (Array.isArray(L.spaces) ? L.spaces.length : 0);
    return slack / Math.max(1, gaps) / fs;
  });
}

/** The live soft fold a line starts at (the fold directly before its first character), or `null`. */
function _softFoldBefore(item, el) {
  if (!item || item.start !== 0) return null;
  let cur = item.node;
  while (cur && cur !== el) {
    let p = cur.previousSibling;
    while (p && p.nodeType === 3 && !(p.nodeValue || "").replace(/[\u2060\u200b\ufeff]+/g, "")) p = p.previousSibling;
    if (p) {
      if (p.nodeType === 1 && p.tagName === "WBR" && p.hasAttribute("data-ed-soft") && p.getAttribute("data-ed-soft") !== "off") return p;
      return null;
    }
    cur = cur.parentNode;
  }
  return null;
}

function _preferPhraseBreaks(el, gSeg, range, isVertical, allowanceEm) {
  if (!el.querySelector("wbr[data-ed-soft]")) return 0;
  let geo = _naturalLineGeometry(el, gSeg, range, isVertical);
  if (geo.lines.length < 2) return 0;
  let openings = computeLineOpenings(geo.lines, geo.edge, geo.fontSizePx);
  let taken = 0;
  let guard = 0;
  for (let i = 1; i < geo.lines.length && guard < 400; guard++) {
    const first = geo.lines[i].items[0];
    const fold = _softFoldBefore(first, el);
    if (!fold) {
      i++;
      continue;
    }
    _setSoftFold(fold, true);
    const next = _naturalLineGeometry(el, gSeg, range, isVertical);
    const nextOpen = computeLineOpenings(next.lines, next.edge, next.fontSizePx);
    const nowFirst = next.lines[i] && next.lines[i].items[0];
    const moved = Boolean(nowFirst) && !(nowFirst.node === first.node && nowFirst.start === first.start);
    const fits = next.lines.every((L) => L.endPx <= L.edgePx + 0.5);
    const within = nextOpen.every((v, k) => v <= allowanceEm + 1e-3 || v <= (openings[k] || 0) + 1e-3);
    if (moved && fits && within && next.lines.length === geo.lines.length) {
      geo = next;
      openings = nextOpen;
      taken++;
      // The line may now start at an earlier fold of the same phrase (`10:30〜／18:00／で`): look again.
    } else {
      _setSoftFold(fold, false);
      i++;
    }
  }
  return taken;
}

/**
 * How far each line of a justified paragraph opens, as the reader sees it: `{ text, openingEm }` per line, measured
 * on a hidden copy with justification and the engine's line fill removed (so it reads the same in every browser).
 * For audits and tests; `maxOpeningEm` is the widest non-final line.
 *
 * @param {Element} el
 * @returns {{ lines: Array<{ text: string, openingEm: number }>, maxOpeningEm: number, fontSizePx: number } | null}
 */
export function measureLineOpenings(el) {
  if (!el || typeof document === "undefined" || !el.parentNode) return null;
  const cs = getComputedStyle(el);
  const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));
  const rect = el.getBoundingClientRect();
  const copy = el.cloneNode(true);
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.style.setProperty("box-sizing", "border-box", "important");
  copy.style.setProperty("width", `${rect.width}px`, "important");
  copy.style.setProperty("height", isVertical ? `${rect.height}px` : "auto", "important");
  copy.style.setProperty("position", "absolute", "important");
  copy.style.setProperty("visibility", "hidden", "important");
  copy.style.setProperty("margin", "0", "important");
  copy.style.setProperty("pointer-events", "none", "important");
  el.parentNode.insertBefore(copy, el.nextSibling);
  try {
    unwrapLineFill(copy);
    unwrapLastLineSpans(copy);
    const range = document.createRange();
    const fontSizePx = parseFloat(cs.fontSize) || 16;
    const lines = [copy, ..._flowOf(copy).blocks].flatMap((b) => {
      const geo = _naturalLineGeometry(b, _GRAPHEME_SEG, range, isVertical);
      const openings = computeLineOpenings(geo.lines, geo.edge, geo.fontSizePx);
      return geo.lines.map((L, i) => ({ text: _lineText(L), openingEm: Number(openings[i].toFixed(4)) }));
    });
    return { lines, maxOpeningEm: lines.reduce((m, l) => Math.max(m, l.openingEm), 0), fontSizePx };
  } finally {
    copy.remove();
  }
}

let _nowrapNeighboursCache = null;
/**
 * Does a line stay whole across two `nowrap` `keep-all` spans that stand side by side? (WebKit: yes. Chromium and Firefox break
 * between them.) Probed once on two spans in a box too narrow for both.
 */
function _nowrapNeighboursHold() {
  if (_nowrapNeighboursCache !== null) return _nowrapNeighboursCache;
  if (typeof document === "undefined" || !document.body) return false;
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden;width:3em;font-size:16px;line-height:2;white-space:normal;word-break:normal;writing-mode:horizontal-tb";
  box.innerHTML = '<span style="white-space:nowrap;word-break:keep-all">ああ。</span><span style="white-space:nowrap;word-break:keep-all">いい</span>';
  document.body.appendChild(box);
  _nowrapNeighboursCache = Math.abs(box.lastChild.getBoundingClientRect().top - box.firstChild.getBoundingClientRect().top) < 4;
  box.remove();
  return _nowrapNeighboursCache;
}

let _ideographJustifyCache = null;
/**
 * Does this browser widen the gaps between ideographs under `text-align: justify` with `word-break: keep-all`?
 * (Chromium and Firefox: yes. WebKit: no, it widens only spaces, so a line with a word space gets all its slack
 * there.) Probed once on a hidden 12em box holding 10em of kana that may break only at `<wbr>`.
 */
function _browserJustifiesIdeographs() {
  if (_ideographJustifyCache !== null) return _ideographJustifyCache;
  if (typeof document === "undefined" || !document.body) return true;
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText =
    "position:absolute;left:-9999px;top:0;visibility:hidden;width:12em;font-size:16px;line-height:2;" +
    "text-align:justify;word-break:keep-all;line-break:strict;letter-spacing:0;white-space:normal;writing-mode:horizontal-tb";
  box.innerHTML = "あいうえお<wbr>かきくけこ<wbr>さしすせそ<wbr>たちつてと";
  document.body.appendChild(box);
  try {
    const r = document.createRange();
    const t = box.firstChild;
    r.setStart(t, 0);
    r.setEnd(t, 1);
    const first = r.getBoundingClientRect();
    const t2 = box.childNodes[2];
    r.setStart(t2, t2.nodeValue.length - 1);
    r.setEnd(t2, t2.nodeValue.length);
    const end = r.getBoundingClientRect();
    const edge = box.getBoundingClientRect().right;
    // both on line 1 and the line reaches the edge → the browser justified between the kana
    _ideographJustifyCache = Math.abs(end.top - first.top) < 4 ? edge - end.right < 4 : true;
  } catch {
    _ideographJustifyCache = true;
  } finally {
    box.remove();
  }
  return _ideographJustifyCache;
}

let _roundedBoxCache = null;
/**
 * Does this browser report the box of a character in whole pixels, larger than its pitch? (WebKit: yes. Chromium and Firefox
 * give fractions.) Probed once on a row of one character: its boxes against the distance from the first to the last. Not by
 * asking for whole numbers, which a zoomed page in Safari does not give.
 */
function _browserRoundsBoxes() {
  if (_roundedBoxCache !== null) return _roundedBoxCache;
  if (typeof document === "undefined" || !document.body) return false;
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText =
    "position:absolute;left:-9999px;top:0;visibility:hidden;width:max-content;font-size:16px;letter-spacing:0.3px;" +
    "white-space:nowrap;writing-mode:horizontal-tb";
  box.textContent = "国".repeat(12);
  document.body.appendChild(box);
  try {
    const r = document.createRange();
    const boxes = Array.from(box.textContent, (_, i) => {
      r.setStart(box.firstChild, i);
      r.setEnd(box.firstChild, i + 1);
      return r.getBoundingClientRect();
    });
    const pitch = (boxes[11].left - boxes[0].left) / 11;
    _roundedBoxCache = boxes.slice(1, -1).some((b) => Math.abs(b.width - pitch) > 0.25);
  } catch {
    _roundedBoxCache = false;
  } finally {
    box.remove();
  }
  return _roundedBoxCache;
}

/**
 * Does the browser leave justified non-final lines short of the edge (WebKit with `keep-all`)?
 * A line shorter by more than `_FILL_MIN_PX` that still has Japanese gaps to widen means it does.
 */
function _needsLineFill(el, gSeg, range, isVertical) {
  const geo = _lineFillGeometry(el, gSeg, range, isVertical);
  return geo.lines.slice(0, -1).some((L) => {
    if (L.hard) return false;
    const short = L.edgePx - L.endPx;
    if (!(short > _FILL_MIN_PX) || L.units - (L.endsWithUnit ? 1 : 0) <= 0) return false;
    // a line that only keeps its 1/8 em 和欧アキ before Latin (see _trimAutospaceAtLineEdges) is justified already
    const last = L.items[L.items.length - 1];
    const keptAki = last && last.node.parentElement && last.node.parentElement.closest(".ed-as-e:not([data-ed-as-edge])");
    return !(keptAki && short <= geo.fontSizePx * 0.13);
  });
}

/**
 * Where a browser puts the glyphs of vertical text across the column:
 *   - "column":   every ideograph on the column's centre, whichever font draws it (Gecko)
 *   - "baseline": a fallback font's glyphs on the first font's alphabetic baseline (Blink, WebKit)
 *   - "":         not known, or without `font-size-adjust`, which the measurement needs
 */
function _verticalGlyphModel() {
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return "";
  if (CSS.supports("-moz-orient", "inline")) return "column";
  return CSS.supports("font-size-adjust", "0.5") ? "baseline" : "";
}

/**
 * How far right figures have to move to share the centre line of the ideographs of a vertical block, in em:
 * `up` for upright ones, which stand on the column's centre, and `side` for a sideways run, which lies on the
 * alphabetic baseline of the first font.
 *
 * With a Latin family first in `font-family`, the browser centres *that* font on the column and draws the ideographs
 * of the Japanese font further down the list on its alphabetic baseline. The two centres then differ by the
 * difference of the fonts' own (ascent - descent) / 2, and the figures, which come from the first font, look pushed
 * to the left of the text above and below them.
 * The middle of a sideways run is half the capital height above the baseline (`1cap`; lining figures are as tall),
 * so it is off the column's centre by that much less the first font's own centre, whatever draws the ideographs.
 *
 * Everything is read from boxes, with no `<canvas>` and no font names:
 *   - a listed family is available when its Latin text is as wide over a `serif` fallback as over `monospace`
 *   - the family that draws ideographs is the first one whose Latin `font-size-adjust` resizes by as much as an
 *     ideograph (a glyph from any other font is resized by that font's x-height instead)
 *   - a font's centre above the baseline comes from the box of a span and a zero-size inline-block on its baseline
 */
function _figureShiftsEm(host, fontFamily, fontSizePx, model) {
  const families = (fontFamily.match(/"[^"]*"|'[^']*'|[^,]+/g) || []).map((f) => f.trim()).filter(Boolean);
  const box = (family, html, px, adjust = "none") => {
    host.style.fontFamily = family;
    host.style.fontSize = `${px}px`;
    host.style.setProperty("font-size-adjust", adjust);
    host.innerHTML = html;
    return host.firstChild.getBoundingClientRect();
  };
  const LATIN = "<span>mmmiiiWWW</span>";
  const IDEOGRAPH = "<span>\u56fd</span>";
  const centre = (family) => {
    const r = box(family, '<span>x</span><i style="display:inline-block;width:0;height:0"></i>', fontSizePx);
    return host.lastChild.getBoundingClientRect().bottom - (r.top + r.bottom) / 2;
  };
  const available = families.filter(
    (f) => Math.abs(box(`${f}, monospace`, LATIN, 200).width - box(`${f}, serif`, LATIN, 200).width) < 0.5
  );
  const resized = (list, html) => box(list, html, 200, "0.5").width / box(list, html, 200).width;
  const drawsIdeographs = available.find((f) =>
    // A web font served in slices may report the x-height of its regular weight for the ideographs of a bold one
    ["normal", '"wght" 400'].some((axis) => {
      host.style.fontVariationSettings = axis;
      const own = resized(f, LATIN);
      // Two fallbacks of different x-heights: a font without ideographs may agree with one of them by chance
      const drawn = own > 0 && [`${f}, serif`, `${f}, sans-serif`].every((list) => Math.abs(resized(list, IDEOGRAPH) - own) < own * 0.005);
      host.style.fontVariationSettings = "normal";
      return drawn;
    })
  );
  if (!available.length || (model === "baseline" && !drawsIdeographs)) return NO_FIGURE_SHIFT;
  const own = centre(available[0]);
  const ideographs = model === "column" || drawsIdeographs === available[0] ? 0 : centre(drawsIdeographs) - own;
  const capitals = box(available[0], '<i style="display:inline-block;width:1cap"></i>', fontSizePx).width / 2;
  // WebKit places the runs of a font that draws the ideographs too in a way no box tells; they are left as they are
  const known = capitals > 0 && (ideographs || !CSS.supports("hanging-punctuation", "allow-end"));
  const em = (px, least) => (Math.abs(px) >= least * fontSizePx && Math.abs(px) < 0.5 * fontSizePx ? px / fontSizePx : 0);
  return { up: em(ideographs, 0.01), side: known ? em(ideographs + own - capitals, 0.02) : 0 };
}
const NO_FIGURE_SHIFT = { up: 0, side: 0 };
/** Runs that lie sideways in vertical text. A long number (`.ed-vnum`) stands or lies as the preset says. */
const _SIDEWAYS_SEL = [".ed-latin", ".ed-caps", ".ed-caps-phrase", ".ed-caps-optical"].map((c) => `.ed-vertical ${c}`).join(", ");

/**
 * How far right of its own box a 縦中横 is drawn, in px (0: in the middle; `null`: not laid out, ask again later).
 * Chromium squeezes figures wider than 1.1em (`25` in Noto Sans JP or a bold Shippori Mincho, which have no half-width
 * forms) and then starts them where the unsqueezed text would have started, up to 0.18em to the right. The box of
 * the text itself, unlike the element's, tells where they are; in the other browsers the two agree.
 */
function _combinedTextOffsetPx(el, range) {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0)) return null;
  range.selectNodeContents(el);
  const t = range.getBoundingClientRect();
  return t.width > 0 ? (t.left + t.right - r.left - r.right) / 2 : 0;
}

/**
 * Chromium keeps a 縦中横 box laid out with the fallback font's metrics when a web font arrives after the first layout
 * (the figures stay up to a quarter em off the column until something lays them out again). Lay them out once more.
 */
function _relayoutCombinedText(figures) {
  if (!document.fonts || !document.fonts.size) return;
  const combined = Array.from(figures).filter((el) => el.classList.contains("ed-tcy"));
  if (!combined.length) return;
  for (const el of combined) el.style.setProperty("text-combine-upright", "none");
  void document.documentElement.offsetHeight;
  for (const el of combined) {
    el.style.removeProperty("text-combine-upright");
    if (!el.getAttribute("style")) el.removeAttribute("style");
  }
}

/**
 * Vertical text: put figures on the centre line of the ideographs around them. Upright ones (縦中横 `.ed-tcy`,
 * one-digit-per-character `.ed-vnum`) get `--ed-vfig-shift`; sideways ones (`10:30`, `¥12,800`) get `--ed-vside-shift`,
 * and so do the Latin words, so figures and words keep one baseline. The stylesheet applies both as a relative offset
 * across the column, so no line, width or break changes. The property is removed where nothing is off centre.
 * `fitProseParagraphs` and `hydrateOpticalElements` call this; `force` measures again (after web fonts load).
 *
 * @returns {number} figures whose offset changed
 */
export function alignVerticalFigures(root = typeof document !== "undefined" ? document : null, opts = {}) {
  if (!root || typeof document === "undefined" || !root.querySelectorAll) return 0;
  const figures = root.querySelectorAll(`.ed-tcy, ${_SIDEWAYS_SEL}`);
  if (!figures.length) return 0;
  const model = _verticalGlyphModel();
  if (!model) return 0;

  const todo = [];
  for (const el of figures) {
    if (!el.parentElement) continue;
    const cs = getComputedStyle(el.parentElement);
    const lang = el.closest("[lang]")?.getAttribute("lang") || "";
    const key = cs.writingMode.startsWith("vertical")
      ? `${cs.fontFamily}|${cs.fontSize}|${cs.fontWeight}|${cs.fontStyle}|${cs.fontStretch}|${lang}`
      : "";
    if (!opts.force && el._edVfigKey === key) continue;
    todo.push({
      el,
      key,
      lang,
      family: cs.fontFamily,
      px: parseFloat(cs.fontSize),
      weight: cs.fontWeight,
      style: cs.fontStyle,
      stretch: cs.fontStretch,
    });
  }
  if (!todo.length) return 0;
  if (opts.force) _relayoutCombinedText(figures);

  // Outside <body>, so an observer of the page's content does not see the measurement
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;writing-mode:horizontal-tb;" +
    // A synthetic bold raises the x-height Chromium reports, but not that of a slice of the font without an `x` in it
    "line-height:normal;letter-spacing:0;text-transform:none;font-feature-settings:normal;font-variant:normal;font-synthesis:none";
  const shifts = new Map([["", NO_FIGURE_SHIFT]]);
  document.documentElement.appendChild(host);
  try {
    for (const { key, lang, family, px, weight, style, stretch } of todo) {
      if (shifts.has(key)) continue;
      host.lang = lang;
      host.style.fontWeight = weight;
      host.style.fontStyle = style;
      host.style.fontStretch = stretch;
      shifts.set(key, px > 0 ? _figureShiftsEm(host, family, px, model) : NO_FIGURE_SHIFT);
    }
  } finally {
    host.remove();
  }

  let changed = 0;
  const put = (el, name, shift) => {
    const next = shift ? `${Number(shift.toFixed(4))}em` : "";
    if (el.style.getPropertyValue(name) === next) return false;
    if (next) el.style.setProperty(name, next);
    else {
      el.style.removeProperty(name);
      if (!el.getAttribute("style")) el.removeAttribute("style");
    }
    return true;
  };
  const range = document.createRange();
  for (const job of todo) job.off = job.key && job.el.matches(".ed-tcy") ? _combinedTextOffsetPx(job.el, range) : 0;
  for (const { el, key, px, off } of todo) {
    const { up, side } = shifts.get(key);
    if (off !== null) el._edVfigKey = key;
    const own = off ? up - off / px : up;
    const upright = el.matches(".ed-tcy, .ed-vnum") && put(el, "--ed-vfig-shift", Math.abs(own) >= 0.01 ? own : 0);
    const sideways = !el.matches(".ed-tcy") && put(el, "--ed-vside-shift", side);
    if (upright || sideways) changed++;
  }
  // A web font served in slices may still be loading the one the measurement needs: measure once more when it is in
  if (!opts.settled && document.fonts && document.fonts.status === "loading") {
    document.fonts.ready.then(() => alignVerticalFigures(root, { force: true, settled: true }));
  }
  return changed;
}

/** Here the stylesheet sets no dots by itself, in any browser. */
const _EM_WAITING_SEL = ':is(.ed-prose, .ed-lead)[style*="line-height:"]';
const _EM_HEADING_SEL = "h1, h2, h3, h4, h5, h6, .ed-heading, .ed-optical";
/** Leading (line height over font size) the dots of 圏点 need between two lines. */
const _EM_MIN_LEADING = 1.75;
/**
 * Safari draws the dots at the top of the first font of the list, whatever draws the character. That font may reach up
 * to 1.05em above the baseline; in a taller one the dots stand by the line before.
 */
const _EM_MAX_ASCENT = 1.05;

/**
 * 圏点 on `<em>` where they fit, by the custom property `--ed-em-fits` on the element (`editorial-web.css` reads it).
 *
 * In every browser a line set tighter than 1.75 has no room for them; a paragraph with a `line-height` in its `style` gets
 * them here, where there is room, and not from the stylesheet. In Safari the stylesheet sets none by itself: here
 * the height of the first font is read from a box (no `<canvas>`, no font names), and the dots are set where they come
 * out nearer to their own character than to the line before. The line pitch is the same with and without them.
 * `--ed-em-mark` and `data-ed-em` go before all of this. `fitProseParagraphs` and `hydrateOpticalElements` call it.
 *
 * @returns {number} `<em>` elements whose setting changed
 */
export function settleEmphasisMarks(root = typeof document !== "undefined" ? document : null, opts = {}) {
  if (!root || typeof document === "undefined" || !root.querySelectorAll) return 0;
  const words = Array.from(root.querySelectorAll("em")).filter((em) => em.closest(".ed-prose, .ed-lead, .ed-container") && !em.closest(_EM_HEADING_SEL));
  if (!words.length) return 0;
  const safari = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("hanging-punctuation", "first");
  const jobs = words.map((em) => {
    const own = getComputedStyle(em);
    // In Safari the stylesheet takes the line height of `em` itself away
    let around = em.parentElement;
    while (around.closest("em")) around = around.closest("em").parentElement;
    return {
      em,
      waiting: Boolean(em.closest(_EM_WAITING_SEL)),
      asked: own.getPropertyValue("--ed-em-mark").trim() !== "" || Boolean(em.closest("[data-ed-em]")),
      mark: own.getPropertyValue("--ed-em-auto").trim() || "filled sesame",
      font: own.fontFamily,
      weight: own.fontWeight,
      lang: em.closest("[lang]")?.getAttribute("lang") || "",
      leading: parseFloat(getComputedStyle(around).lineHeight) / parseFloat(own.fontSize),
    };
  });

  const ascents = new Map();
  const fontOf = (j) => `${j.font}|${j.weight}|${j.lang}`;
  if (safari) {
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;writing-mode:horizontal-tb;line-height:normal;font-size:100px";
    host.innerHTML = '<span>\u56fd</span><i style="display:inline-block;width:0;height:0"></i>';
    document.documentElement.appendChild(host);
    try {
      for (const j of jobs) {
        if (ascents.has(fontOf(j))) continue;
        host.lang = j.lang;
        host.style.fontFamily = j.font;
        host.style.fontWeight = j.weight;
        ascents.set(fontOf(j), (host.lastChild.getBoundingClientRect().bottom - host.firstChild.getBoundingClientRect().top) / 100);
      }
    } finally {
      host.remove();
    }
  }

  let changed = 0;
  for (const j of jobs) {
    const roomy = j.leading >= _EM_MIN_LEADING - 1e-3;
    let next = j.asked ? "" : !roomy ? "none" : j.waiting && j.mark !== "none" ? j.mark : "";
    if (safari && !j.asked) {
      // The dot stands (ascent - 0.63em) off its own character and (leading - ascent - 0.56em) off the line before
      const ascent = ascents.get(fontOf(j));
      next = roomy && j.mark !== "none" && ascent > 0 && ascent <= Math.min(_EM_MAX_ASCENT, j.leading / 2 + 0.035) ? j.mark : "";
    }
    if (j.em.style.getPropertyValue("--ed-em-fits").trim() === next) continue;
    if (next) j.em.style.setProperty("--ed-em-fits", next);
    else {
      j.em.style.removeProperty("--ed-em-fits");
      if (!j.em.getAttribute("style")) j.em.removeAttribute("style");
    }
    changed++;
  }
  if (safari && !opts.settled && document.fonts && document.fonts.status === "loading") {
    document.fonts.ready.then(() => settleEmphasisMarks(root, { settled: true }));
  }
  return changed;
}

/**
 * Where the tracking of a paragraph is a little past `FIT_OFFSET_MAX_EM` (0.018em at `editorial`, 0.02em at `magazine`,
 * 0.028em at `book`), the offset that takes all of it away is offered too: set solid (ベタ組み), a line of N em holds N
 * characters. At -0.016em the 0.002em or 0.012em left on each would send the last one down. Where a dark background or a
 * tone has added tracking the limit is lower, so that what it adds at the other presets stays. `cs` is read without an
 * offset on the paragraph.
 */
function _withSolidOffset(offsets, cs, opts) {
  if (Number.isFinite(opts.fitOffsetMaxEm)) return offsets;
  const tracking = Math.round(((parseFloat(cs.letterSpacing) || 0) / (parseFloat(cs.fontSize) || 16)) * 1e4) / 1e4;
  const added = (name) => !(parseFloat(cs.getPropertyValue(name) || "0") <= 0);
  const max = added("--ed-irradiation-offset") || added("--ed-tone-offset") ? SOLID_OFFSET_MAX_EM_ADDED : SOLID_OFFSET_MAX_EM;
  if (!(tracking > FIT_OFFSET_MAX_EM && tracking <= max)) return offsets;
  const solid = -Math.round((tracking + SOLID_OFFSET_SPARE_EM) * 1e4) / 1e4;
  return [...offsets.filter((d) => d < 0), solid, ...offsets.filter((d) => d > 0)];
}

/** Has the browser set the lines of `el` from scratch, and leaves its style as it was. */
function _layOutAnew(el) {
  const ws = el.style.wordSpacing;
  el.style.wordSpacing = "0.01px";
  el.getBoundingClientRect();
  el.style.wordSpacing = ws;
  if (!el.getAttribute("style")) el.removeAttribute("style");
}

/**
 * While a paragraph with `<em>` is measured the stylesheet takes its 圏点 away (`data-ed-fitting`). Safari reports vertical
 * text with dots 0.9em beside the line it is drawn on, which made one line count as two, and Chromium makes a line taller
 * where dots stood at some trial. The dots change neither the pitch of the lines nor the place of a character.
 */
let _undotted = null;
function _setUndotted(el) {
  if (_undotted) _undotted.removeAttribute("data-ed-fitting");
  _undotted = el;
  if (el) el.setAttribute("data-ed-fitting", "");
}

export function fitProseParagraphs(root = typeof document !== "undefined" ? document : null, opts = {}) {
  try {
    return _fitParagraphs(root, opts);
  } finally {
    _setUndotted(null);
  }
}

function _fitParagraphs(root, opts) {
  if (!root || typeof document === "undefined") return 0;
  alignVerticalFigures(root, { force: Boolean(opts.force) });
  settleEmphasisMarks(root);
  const sel = typeof opts.selector === "string" && opts.selector ? opts.selector : _DEFAULT_SELECTOR;
  const chosen = root.querySelectorAll ? Array.from(root.querySelectorAll(sel)) : [];
  if (!chosen.length) return 0;
  // A block inside a chosen one (`<footer>` in a quote, `<p>` in `<div class="ed-prose">`) is a paragraph of its own.
  // It comes after the block it is in: that one, set anew, takes out what was done to the blocks in it.
  const owners = new Map(chosen.map((el) => [el, el]));
  const blocks = [];
  for (const el of chosen) {
    blocks.push(el);
    if (!el.firstElementChild || el.closest("pre, code, svg, .not-prose")) continue;
    for (const b of _flowOf(el).blocks) {
      if (owners.has(b) || b.matches("h1, h2, h3, h4, h5, h6, .ed-heading, pre, table, thead, tbody, tfoot, tr, ul, ol, dl")) continue;
      owners.set(b, el);
      blocks.push(b);
    }
  }

  const allowFitOffset = opts.fitOffset !== false;
  const balanceOpt = opts.balanceParagraph !== undefined ? opts.balanceParagraph : true;
  const matchLastLineOpt = opts.matchLastLine !== undefined ? opts.matchLastLine : true;
  const forceRefit = Boolean(opts.force);
  // A paragraph may come out a line shorter, as a heading may; `allowReflow: false` keeps the lines the reader first saw
  const keepLines = opts.allowReflow === false;

  const range = document.createRange();
  // Probe once whether the browser justifies between ideographs, and how it reports boxes: the measurements below depend on it.
  _browserJustifiesIdeographs();
  _browserRoundsBoxes();
  // Every paragraph used to pick its own tracking from -0.038em..+0.042em, so neighbouring paragraphs could
  // differ by 0.08em and the page showed patches of tight and loose texture. The default cap keeps the
  // per-paragraph change below what the eye reads as a different texture; Stage 2 (line-break balancing)
  // does the rest without touching tracking. `fitOffsetMaxEm: 0.042` restores the former range.
  const fitCap = Number.isFinite(opts.fitOffsetMaxEm) ? Math.max(0, opts.fitOffsetMaxEm) : FIT_OFFSET_MAX_EM;
  const offsets = [-0.004, -0.008, -0.012, -0.016, -0.024, -0.032, -0.038, 0.004, 0.008, 0.012, 0.016, 0.022, 0.032, 0.042].filter(
    (d) => Math.abs(d) <= fitCap + 1e-9
  );
  let adjusted = 0;

  const fitOnePass = (el, owner, cs, isVertical, statGate) => {
    // The block size the reader currently sees is the reference: no fit makes a paragraph longer.
    // Spans left by an earlier fit at another width (resize) belong to that width's lines, so the reference is the
    // natural setting at this width: that is what the reader saw before any refinement (SSR / first paint).
    // The offset an earlier fit chose is part of that fit too: left in place, the reference could sit a line off the
    // natural setting and every fit at the new width would be taken back.
    if (allowFitOffset) el.style.removeProperty("--ed-fit-offset");
    const candidates = _withSolidOffset(offsets, cs, opts);
    unwrapLineFill(el);
    unwrapLastLineSpans(el);
    // Keep any `data-ed-break="char"` set for the `auto` second pass while clearing previous balance/fill artifacts
    const savedAuto = el.hasAttribute("data-ed-break-auto") ? [el.getAttribute("data-ed-break"), el.getAttribute("data-ed-break-auto")] : null;
    unwrapParagraphBalance(el);
    if (savedAuto) {
      el.setAttribute("data-ed-break-auto", savedAuto[1]);
      el.setAttribute("data-ed-break", savedAuto[0]);
    }
    unwrapSoftFolds(el);
    _unshieldBoxes(el);
    // In Chromium the dots of a first line at the top of its box take a few pixels of their own, and come and go with
    // them only when the lines are laid out from scratch
    let dottedBlockPx = null;
    if (el.querySelector("em")) {
      _layOutAnew(el);
      dottedBlockPx = _blockSizeOf(el, isVertical);
      _setUndotted(el);
    }
    const shownBlockPx = _blockSizeOf(el, isVertical);

    const isNonReactOrOptIn = !isReactManagedElement(el) || el.hasAttribute("data-ed-static-dom") || owner.hasAttribute("data-ed-static-dom");
    _measured = { el, values: new Map() };
    const flow = _flowOf(el);
    for (const b of flow.blocks) b._edFitKey = null;
    // What the reader saw before, to be held against what comes out
    let natural = null;
    let lastBaseMetrics = null;
    let preStage3Nat = null;
    let breaksUnchanged = false;
    let edgesTrimmed = false;
    const allowance = _stretchAllowanceEm(el, opts);
    const seen = (metrics) => {
      // (a paragraph well inside the allowance is asked only if it leaves it)
      if (metrics.maxStretch > allowance - 0.1 || metrics.minNonFinalFillRatio < 0.85) natural = _currentOpenings(el, _GRAPHEME_SEG, range, isVertical);
      return metrics;
    };
    const inlineSizes = () =>
      [el, el.parentElement].map((x) => {
        const r = x ? x.getBoundingClientRect() : null;
        return r ? (isVertical ? r.height : r.width) : 0;
      });
    const shownInline = inlineSizes();
    _shieldBoxes(el, flow);
    const asServed = () => {
      unwrapLineFill(el);
      unwrapLastLineSpans(el);
      unwrapParagraphBalance(el, { keepLinkFolds: true });
      if (allowFitOffset) el.style.removeProperty("--ed-fit-offset");
    };
    // How open the lines look as they are set now: asked before the line fill, whose letter spacing would count as text
    const linked = Array.from(el.querySelectorAll("wbr[data-ed-link]")).some(_isLiveLink);
    let looks = null;
    const shorter = () => shownBlockPx - _blockSizeOf(el, isVertical) > 2.9;
    const look = (weighed) => {
      if (!linked && !weighed && (keepLines || !shorter())) return;
      const { lines, lastCore, cuts } = _currentOpenings(el, _GRAPHEME_SEG, range, isVertical, parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0);
      // A line of Latin letters alone ends short, and no line of Japanese text is opened for it (`short`: the most one does)
      const by = (l) => Math.max(l.seenEm, l.spreadEm || 0);
      const open = lines.filter((l) => l.places > 0).map(by);
      const short = Math.max(0, ...lines.filter((l) => !l.places).map(by));
      looks = { worst: Math.max(0, ...open), sum: open.reduce((acc, v) => acc + v * v, 0), short, lastCore, cuts };
    };
    const set = (keep = keepLines, weighed = false) => {
      natural = null;
      preStage3Nat = null;
      breaksUnchanged = false;
      edgesTrimmed = false;
      let bestDelta = 0;
      let changed = false;
      let rawBaseMetrics = null;
      let postStage1Metrics = null;

      // Stage 0 (opt-in): keep the phrase whole wherever a soft fold is not needed (attributes only, safe on React trees).
      if (opts.preferPhraseBreaks === true && _softFoldsLive(el) && !_breaksAtCharLevel(el)) {
        if (_preferPhraseBreaks(el, _GRAPHEME_SEG, range, isVertical, _stretchAllowanceEm(el, opts)) > 0) changed = true;
      }

      if (allowFitOffset) {
        el.style.removeProperty("--ed-fit-offset");
        let base = seen(_measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical));
        // MF-1: mitigate severe pre-code rivers caused by oversized inline `<code>` identifiers before Stage 1 scoring
        const mitigated = _mitigateOversizedCodeRivers(
          el,
          _GRAPHEME_SEG,
          range,
          isVertical,
          base,
          isNonReactOrOptIn
        );
        if (mitigated) {
          base = mitigated;
          changed = true;
        }
        rawBaseMetrics = base;
        postStage1Metrics = base;
        const needsStage1 =
          base.lineCount >= 2 &&
          !(
            base.maxStretch <= 0.14 &&
            base.minExtra >= -0.02 &&
            base.lastCoreLen > 3 &&
            base.pitchSpread <= 0.035
          );
        if (needsStage1) {
          let bestScore = scoreHakogumiCandidate(base, 0, base);
          let bestMetrics = base;
          const loose = _looseBoxes(el, _flowOf(el), range, isVertical);
          for (const d of candidates) {
            el.style.setProperty("--ed-fit-offset", `${d}em`);
            const m = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
            // An offset that adds a line would be undone below, and the whole fit with it. So would one that drops a line
            // where the lines are to stay (soft folds make that common: a small squeeze pulls a lone particle up a line)
            if (keep ? m.lineCount !== base.lineCount : m.lineCount > base.lineCount) continue;
            if (_looseBoxes(el, _flowOf(el), range, isVertical) > loose) continue;
            const sc = scoreHakogumiCandidate(m, d, base);
            if (sc < bestScore - 0.015) {
              bestScore = sc;
              bestDelta = d;
              bestMetrics = m;
              if (
                m.lineCount === base.lineCount &&
                m.maxStretch <= 0.135 &&
                m.minExtra >= -0.015 &&
                m.lastCoreLen > 3 &&
                m.pitchSpread <= 0.025 &&
                Math.abs(d) <= 0.016
              ) {
                break;
              }
            }
          }

          // Character level: an offset that sends a word (`git branch ｜-d`) to the next line can leave the line before it
          // wider open than the browser's own setting, past the allowance. No later stage closes it there
          if (bestDelta !== 0 && el.querySelector("code") && _breaksAtCharLevel(el)) {
            const openAt = (d) => {
              if (d === 0) el.style.removeProperty("--ed-fit-offset");
              else el.style.setProperty("--ed-fit-offset", `${d}em`);
              return _currentOpenings(el, _GRAPHEME_SEG, range, isVertical, d).maxOpenEm;
            };
            const open = openAt(bestDelta);
            if (open > _stretchAllowanceEm(el, opts) + 1e-3 && open > openAt(0) + 1e-3) bestDelta = 0;
          }

          if (bestDelta !== 0) {
            el.style.setProperty("--ed-fit-offset", `${bestDelta}em`);
            postStage1Metrics = bestMetrics;
            changed = true;
          } else {
            el.style.removeProperty("--ed-fit-offset");
          }
        }
      } else {
        const base = seen(_measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical));
        const mitigated = _mitigateOversizedCodeRivers(
          el,
          _GRAPHEME_SEG,
          range,
          isVertical,
          base,
          isNonReactOrOptIn || balanceOpt === "force"
        );
        if (mitigated) {
          postStage1Metrics = mitigated;
          changed = true;
        } else {
          postStage1Metrics = base;
        }
      }
      lastBaseMetrics = rawBaseMetrics || postStage1Metrics;

      const canBalanceParagraph =
        balanceOpt === "force" || (balanceOpt !== false && isNonReactOrOptIn);
      if (canBalanceParagraph) {
        const stage2Base = postStage1Metrics || _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
        const afterAtDelta = _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, stage2Base, opts);
        if (afterAtDelta) changed = true;

        // Synergy check: if Stage 1 shifted `--ed-fit-offset` away from 0em and Stage 2 at that delta
        // either couldn't apply or still leaves noticeable dispersion, also compare against Stage 2 at 0em
        // (and, for high-dispersion blocks, compact positive/negative anchors) keeping the lowest-scoring valid plan.
        const curAfter = afterAtDelta || stage2Base;
        if (allowFitOffset && rawBaseMetrics && (!afterAtDelta || curAfter.pitchSpread > 0.05 || curAfter.maxStretch > 0.14)) {
          let bestComboDelta = bestDelta;
          let bestComboBalanced = Boolean(afterAtDelta);
          let bestComboScore = scoreHakogumiCandidate(curAfter, bestDelta, rawBaseMetrics);
          let bestComboBase = stage2Base;

          const altDeltas = [];
          if (bestDelta !== 0) altDeltas.push(0);
          if (curAfter.pitchSpread > 0.08 || curAfter.maxStretch > 0.22) {
            for (const ad of [-0.024, 0.022, 0.042].filter((d) => Math.abs(d) <= fitCap + 1e-9)) {
              if (ad !== bestDelta && !altDeltas.includes(ad)) altDeltas.push(ad);
            }
          }

          for (let ai = 0; ai < altDeltas.length; ai++) {
            const ad = altDeltas[ai];
            unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
            if (ad === 0) el.style.removeProperty("--ed-fit-offset");
            else el.style.setProperty("--ed-fit-offset", `${ad}em`);
            const altBase = ad === 0 ? rawBaseMetrics : _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
            if (altBase.lineCount !== rawBaseMetrics.lineCount) continue;
            const altAfter = _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, altBase, opts);
            if (altAfter) {
              const altScore = scoreHakogumiCandidate(altAfter, ad, rawBaseMetrics);
              if (altScore < bestComboScore - 0.015) {
                bestComboScore = altScore;
                bestComboDelta = ad;
                bestComboBalanced = true;
                bestComboBase = altBase;
              }
            }
          }

          // Restore winning (delta, Stage 2) combination cleanly
          unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
          if (bestComboDelta === 0) el.style.removeProperty("--ed-fit-offset");
          else el.style.setProperty("--ed-fit-offset", `${bestComboDelta}em`);
          if (bestComboBalanced) {
            _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, bestComboBase, opts);
            changed = true;
          }
          bestDelta = bestComboDelta;
        }

        const hasPlan = () => el.querySelector('span[data-ed-kp-join="1"], wbr[data-ed-kp-wbr="1"]') !== null;
        // Sets the plan chosen so far again after a trial took it out of the DOM
        let redo = (more) => _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical), opts, more);
        const balance = redo;

        // Stage 2b: a line still opens past the level's allowance → choose the breaks with that line first
        let applyWithin = null;
        let innerWanted = false;
        if (_softFoldsLive(el) && !_breaksAtCharLevel(el)) {
          const soFar = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
          innerWanted = _wantsInnerFolds(el, _GRAPHEME_SEG, range, isVertical, soFar, opts);
          const wasBalanced = hasPlan();
          const deltas = allowFitOffset ? [bestDelta, 0, -0.008, -0.016, 0.008].filter((d, i, a) => a.indexOf(d) === i && Math.abs(d) <= Math.max(fitCap, Math.abs(bestDelta)) + 1e-9) : [bestDelta];
          const within = _applyBreaksWithinAllowance(el, _GRAPHEME_SEG, range, isVertical, stage2Base.contentDimPx, deltas, opts);
          if (within) {
            applyWithin = within.apply;
            bestDelta = within.delta;
            innerWanted = innerWanted && within.wide;
            changed = true;
            redo = within.apply;
          } else if (wasBalanced && !hasPlan()) {
            redo();
          }
        }

        // Inner folds (`問い／合わせ`): a word is split only where the best setting that keeps every word whole, the one
        // just chosen, still opens a line past the level's allowance. The composer then plans the whole paragraph
        // again with those folds on offer, at the chosen offset and at none; line count and block size stay.
        if (opts.innerFolds !== false && el.querySelector("wbr[data-ed-inner]")) {
          const whole = _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
          if (innerWanted || _wantsInnerFolds(el, _GRAPHEME_SEG, range, isVertical, whole, opts)) {
            const wasBalanced = hasPlan();
            const setDelta = (d) => {
              unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
              if (d === 0) el.style.removeProperty("--ed-fit-offset");
              else el.style.setProperty("--ed-fit-offset", `${d}em`);
              return _measureParagraphHakogumi(el, _GRAPHEME_SEG, range, isVertical);
            };
            let best = null;
            for (const d of allowFitOffset && bestDelta !== 0 ? [bestDelta, 0] : [bestDelta]) {
              const base = setDelta(d);
              if (base.lineCount !== whole.lineCount) continue;
              const after = _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, base, opts, { mustBeat: whole });
              if (!after) continue;
              const score = scoreHakogumiCandidate(after, d, rawBaseMetrics || base);
              if (!best || score < best.score - 0.015) best = { d, score };
            }
            const base = setDelta(best ? best.d : bestDelta);
            if (best) {
              _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, base, opts, { mustBeat: whole });
              bestDelta = best.d;
              changed = true;
              redo = () => balance({ mustBeat: whole });
            } else if (applyWithin) {
              applyWithin();
            } else if (wasBalanced) {
              _applyKnuthPlassBalance(el, _GRAPHEME_SEG, range, isVertical, base, opts);
            }
          }
        }

        if (_softFoldsLive(el) && !_breaksAtCharLevel(el)) {
          const wasBalanced = hasPlan();
          const deltas = allowFitOffset ? [0, -0.008, -0.016].filter((d) => -d <= fitCap + 1e-9) : [0];
          if (_closeWidestLine(el, _GRAPHEME_SEG, range, isVertical, stage2Base.contentDimPx, deltas, opts)) {
            bestDelta = parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0;
            changed = true;
          } else if (wasBalanced && !hasPlan()) {
            redo();
          }
        }

        // Character level: a last line of one character gets company
        const offsets = allowFitOffset ? [0, 0.008, 0.016].filter((d) => d <= fitCap + 1e-9) : [];
        if (_breaksAtCharLevel(el) && _fillLastLineStub(el, _GRAPHEME_SEG, range, isVertical, opts, offsets)) {
          bestDelta = parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0;
          changed = true;
        }
      }

      // Whatever stands in the paragraph, setting it anew must not leave it looking more open than the browser had it,
      // past the allowance of its preset: every stage weighs its own work, and this one looks at what they left together.
      // The paragraph is held against itself as a whole (its worst line, by `seenOpening`): a line of Latin letters that
      // now ends an em shorter is no reason to give back a line of Japanese text that is closed
      const settled = parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0;
      const worst = (r) => (r ? Math.max(r.maxSeenEm, r.maxSpreadEm) : 0);
      const wider = (now) => worst(now) > Math.max(allowance, worst(natural)) + 0.01;
      if (changed && wider(_currentOpenings(el, _GRAPHEME_SEG, range, isVertical, settled))) {
        asServed();
        bestDelta = 0;
        changed = false;
        const offsets = allowFitOffset ? [0, 0.008, 0.016].filter((d) => d <= fitCap + 1e-9) : [];
        if (canBalanceParagraph && _breaksAtCharLevel(el) && _fillLastLineStub(el, _GRAPHEME_SEG, range, isVertical, opts, offsets)) {
          bestDelta = parseFloat(el.style.getPropertyValue("--ed-fit-offset")) || 0;
          changed = true;
        }
      }

      if (statGate !== 0) {
        breaksUnchanged = !changed;
        preStage3Nat = _measured ? _measured.values.get(`natural lines|${el.outerHTML}`) || null : null;
      }

      const canWrapLastLine =
        matchLastLineOpt === "force" || (matchLastLineOpt !== false && isNonReactOrOptIn);
      if (canWrapLastLine) {
        if (_applyLastLinePitchMatch(el, _GRAPHEME_SEG, range, isVertical, bestDelta, opts)) {
          changed = true;
        }
      }

      look(weighed);
      // Stage 4: fill lines the browser left short of the edge (WebKit does not widen gaps between ideographs).
      const lineFillOpt = opts.lineFill !== undefined ? opts.lineFill : true;
      const canFillLines = lineFillOpt === "force" || (lineFillOpt !== false && isNonReactOrOptIn);
      if (canFillLines && _trimAutospaceAtLineEdges(el, _GRAPHEME_SEG, range, isVertical)) {
        changed = true;
        edgesTrimmed = true;
      }
      if (canFillLines && (!_browserJustifiesIdeographs() || _needsLineFill(el, _GRAPHEME_SEG, range, isVertical))) {
        if (_applyLineFill(el, _GRAPHEME_SEG, range, isVertical, opts)) changed = true;
      }

      // Fitting is a refinement: a paragraph that came out longer goes back to the natural setting, and with
      // `allowReflow: false` one that came out shorter too, so that nothing below it moves (CLS).
      {
        // The font of a `<code>` makes its line a fraction of a pixel taller (0.6px for the monospace default at 17px), so
        // the size also tells how many lines hold one. That is no line more or fewer, and browsers count a layout shift
        // from 3px on
        const room = el.querySelector("code") ? 2.9 : 0.5;
        const moved = () => _blockSizeOf(el, isVertical) - shownBlockPx;
        const unwanted = () => (keep ? Math.abs(moved()) : moved()) > room;
        if (Math.abs(moved()) > room) {
          // Chromium keeps 2px for emphasis dots that stood on the first line at some trial until the lines are laid out
          // from scratch: have it do so before believing the size
          _layOutAnew(el);
        }
        if (unwanted()) {
          // The oversized-<code> break hints stay: they remove a visible hole in the line before the code, which is a
          // defect, not a refinement (prekern_html.mjs bakes them in, so static pages do not shift at all).
          unwrapLineFill(el);
          unwrapLastLineSpans(el);
          unwrapParagraphBalance(el, { keepCodeMitigation: true, keepSoftFolds: true });
          unwrapSoftFolds(el);
          el.style.removeProperty("--ed-fit-offset");
          look(weighed);
          changed = el.querySelector('wbr[data-ed-kp-codewbr="1"], [data-ed-kp-codewrap="1"]') !== null;
          preStage3Nat = null;
          breaksUnchanged = !changed;
          edgesTrimmed = false;
          // The natural setting still has to reach the edge where the browser does not justify Japanese: the line
          // fill never moves a break (it takes itself back if one would move), so it is safe to run here.
          if (canFillLines && (!_browserJustifiesIdeographs() || _needsLineFill(el, _GRAPHEME_SEG, range, isVertical))) {
            if (_trimAutospaceAtLineEdges(el, _GRAPHEME_SEG, range, isVertical)) {
              changed = true;
              edgesTrimmed = true;
            }
            if (_applyLineFill(el, _GRAPHEME_SEG, range, isVertical, opts)) changed = true;
          }
        }
      }

      // A box that takes its width from the text in it (a table cell, an `auto` column of a grid, `fit-content`) would take
      // a new one from what the fit adds, and the text beside it would move
      const resized = () => inlineSizes().some((x, i) => Math.abs(x - shownInline[i]) > 1);
      if (resized()) {
        asServed();
        look(weighed);
        preStage3Nat = null;
        breaksUnchanged = true;
        edgesTrimmed = false;
        changed = canFillLines && !_browserJustifiesIdeographs() && _applyLineFill(el, _GRAPHEME_SEG, range, isVertical, opts);
        if (changed && resized()) {
          unwrapLineFill(el);
          changed = false;
        }
      }
      return changed;
    };

    // A paragraph that came out a line shorter is held against the same one with its lines kept: a line less is no gain
    // where it leaves one far more open (`PostgreSQLならEXPLAIN ANALYZEで`, once the word before has moved up)
    const fit = () => {
      const done = set();
      const less = looks;
      if (keepLines || !less || !shorter()) return done;
      const again = (...how) => {
        asServed();
        unwrapSoftFolds(el);
        return set(...how);
      };
      const kept = again(true, true);
      const opener = less.worst > Math.max(allowance, looks.worst) + 0.01 || (less.worst > looks.worst + 0.01 && less.sum > looks.sum);
      return opener ? kept : again();
    };

    let changed = false;
    if (!linked) changed = fit();
    else {
      // A line ends at `report.` or `example.` only where that shows: the paragraph is set without its link folds first,
      // and with them if it could look better. (Without them it may need a line more than the reader saw: then they stay)
      // Where words are kept a last line has four characters, where any two may part it has two
      const minLastCore = _breaksAtCharLevel(el) ? 2 : 4;
      look();
      const shown = Math.max(allowance, looks.worst, looks.short) + 0.01;
      const most = (x) => Math.max(x.worst, x.short);
      const better = (b, a) =>
        b.lastCore >= Math.min(minLastCore, a.lastCore) &&
        (b.worst < a.worst - 0.05 ||
          // (nor should the paragraph come out more open than the reader saw it, short lines of Latin letters included,
          // unless that opens a line of Japanese text by half of what it gains)
          (most(a) > shown && most(b) <= shown && most(a) - most(b) > 2 * (b.worst - a.worst)) ||
          (b.worst <= a.worst + 0.005 && (b.sum < a.sum - LINK_BREAK_COST || b.cuts < a.cuts || (a.short > allowance && b.short < a.short - 0.05))));
      const setWith = (links) => {
        asServed();
        _setLinkFolds(el, !links);
        return fit();
      };
      _setLinkFolds(el, true);
      let without = null;
      if (Math.abs(_blockSizeOf(el, isVertical) - shownBlockPx) <= 0.5) {
        fit();
        changed = true;
        without = looks;
      }
      if (!without || without.sum > LINK_BREAK_COST || without.cuts || without.short > allowance) {
        const now = setWith(true);
        if (without && !better(looks, without)) setWith(false);
        else changed = now;
      }
    }

    if (dottedBlockPx !== null) {
      const expected = _blockSizeOf(el, isVertical) + dottedBlockPx - shownBlockPx;
      _setUndotted(null);
      const moved = () => Math.abs(_blockSizeOf(el, isVertical) - expected);
      if (moved() > 0.5) {
        _layOutAnew(el);
        // (a word with dots that left the first line, or came to it; browsers count a layout shift from 3px on)
        if ((keepLines ? moved() : _blockSizeOf(el, isVertical) - dottedBlockPx) > 2.9) {
          asServed();
          _setLinkFolds(el, false);
          changed = false;
          preStage3Nat = null;
          breaksUnchanged = true;
          edgesTrimmed = false;
        }
      }
    }

    let stat = null;
    if (statGate !== 0) {
      const curCs = getComputedStyle(el);
      if (el._edPreFillNat) {
        stat = _visibleOpeningFromNatural(el._edPreFillNat, curCs, isVertical);
      } else if (preStage3Nat && !edgesTrimmed) {
        stat = _visibleOpeningFromNatural(preStage3Nat, curCs, isVertical);
      } else if (preStage3Nat && statGate > 0) {
        const pre = _visibleOpeningFromNatural(preStage3Nat, curCs, isVertical);
        stat = pre.maxOpenEm <= statGate - 0.025 ? pre : _visibleOpeningFromNatural(_naturalLines(el, _GRAPHEME_SEG, range, isVertical), curCs, isVertical);
      } else if (statGate > 0 && breaksUnchanged && lastBaseMetrics && lastBaseMetrics.lineCount < 2) {
        stat = { maxOpenEm: 0, lineCount: lastBaseMetrics.lineCount };
      } else if (
        statGate > 0 &&
        breaksUnchanged &&
        lastBaseMetrics &&
        lastBaseMetrics.kanjiAllLines &&
        lastBaseMetrics.minNonFinalFillRatio >= 0.98 &&
        lastBaseMetrics.maxStretch + Math.max(0, lastBaseMetrics.lsTotalEm) <= statGate - 0.025
      ) {
        stat = { maxOpenEm: lastBaseMetrics.maxStretch + Math.max(0, lastBaseMetrics.lsTotalEm), lineCount: lastBaseMetrics.lineCount };
      } else {
        stat = _visibleOpeningFromNatural(_naturalLines(el, _GRAPHEME_SEG, range, isVertical), curCs, isVertical);
      }
    }
    if (!changed) _unshieldBoxes(el);
    _measured = null;
    return { changed, stat, inline: inlineSizes() };
  };

  for (const el of blocks) {
    if (el.closest("pre, code, svg, .not-prose")) continue;
    if ((el.tagName === "LI" || el.tagName === "BLOCKQUOTE") && el.querySelector("p")) continue;
    let cs = getComputedStyle(el);
    // A paragraph the line fill has set to start alignment is still a justified one
    const justified = cs.textAlign === "justify" || el.hasAttribute("data-ed-fill-align");
    if (cs.display === "none" || cs.visibility === "hidden" || !justified) continue;
    const isVertical = Boolean(cs.writingMode && cs.writingMode.startsWith("vertical"));

    const dim = Math.round(_framesOf(el, isVertical, cs)[0].outer);
    if (dim < 120) continue;

    const inheritedCharOver = () =>
      el.hasAttribute("data-ed-break-auto")
        ? el.getAttribute("data-ed-break-auto") || (el.parentElement ? getComputedStyle(el.parentElement).getPropertyValue("--ed-char-over").trim() : "")
        : getComputedStyle(el).getPropertyValue("--ed-char-over").trim();
    const makeFitKey = (style) => {
      const baseTrack = `${style.getPropertyValue("--ed-tracking")}|${style.getPropertyValue("--ed-prose-tracking")}|${style.getPropertyValue("--ed-tone-offset")}|${style.getPropertyValue("--ed-irradiation-offset")}`;
      return `${dim}|${style.fontSize}|${style.fontFamily}|${style.writingMode}|${style.wordBreak}|${style.getPropertyValue("--ed-soft-wbr").trim()}|${inheritedCharOver()}|${baseTrack}|${el.textContent || ""}|${allowFitOffset ? 1 : 0}|${String(balanceOpt)}|${String(matchLastLineOpt)}|${String(opts.lineFill)}|${keepLines ? 1 : 0}`;
    };
    if (!forceRefit && el._edFitDim === dim && el._edFitKey === makeFitKey(cs)) continue;

    // Re-fitting always starts from `word` after removing any `auto` switch from an earlier run.
    if (_clearAutoBreak(el)) cs = getComputedStyle(el);
    const owner = owners.get(el);
    const autoLimit = _canAutoSwitchBreak(el) ? _charOverLimitEm(cs) : 0;
    const wordRes = fitOnePass(el, owner, cs, isVertical, autoLimit);
    let changed = wordRes.changed;

    if (autoLimit > 0 && wordRes.stat && wordRes.stat.maxOpenEm > autoLimit) {
      const wordBlockPx = _blockSizeOf(el, isVertical);
      const prevOwn = el.hasAttribute("data-ed-break") ? el.getAttribute("data-ed-break") || "" : "";
      el.setAttribute("data-ed-break-auto", prevOwn);
      el.setAttribute("data-ed-break", "char");
      const charRes = fitOnePass(el, owner, getComputedStyle(el), isVertical, -1);
      const room = el.querySelector("code") ? 2.9 : 0.5;
      if (Math.abs(_blockSizeOf(el, isVertical) - wordBlockPx) > room) _layOutAnew(el);
      const blockDelta = _blockSizeOf(el, isVertical) - wordBlockPx;
      const inlineMoved = charRes.inline.some((x, i) => Math.abs(x - wordRes.inline[i]) > 1);
      const grew = blockDelta > room || charRes.stat.lineCount > wordRes.stat.lineCount;
      const lineCountChanged = keepLines && (charRes.stat.lineCount !== wordRes.stat.lineCount || Math.abs(blockDelta) > room);
      const narrowed = wordRes.stat.maxOpenEm - charRes.stat.maxOpenEm >= 0.02 - 1e-6;
      if (!inlineMoved && !grew && !lineCountChanged && narrowed) {
        changed = true;
      } else {
        _clearAutoBreak(el);
        changed = fitOnePass(el, owner, getComputedStyle(el), isVertical, 0).changed;
      }
    }

    if (changed) adjusted++;
    el._edFitDim = dim;
    el._edFitKey = makeFitKey(getComputedStyle(el));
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
          "data-ed-break",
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
