/**
 * editorial.mjs — Zero-Dependency Japanese Editorial Typesetting Engine for Web (Next.js / Astro / React)
 *
 * Uses standard `Intl.Segmenter("ja", { granularity: "word" })` (built into Node 18+, Edge Runtime,
 * Cloudflare Workers, Bun, Deno, and all modern browsers — 0 KB external dictionary) enhanced with:
 *   1. Prefix forward-gluing (お/ご/再/未/非/不/無/大/小/新/旧/各/同/本/総/全/第/約...)
 *   2. Particle, auxiliary, okurigana, suffix, and punctuation backward-gluing
 *   3. Number + unit / percent / era / date compound protection
 *   4. Unicode UAX #14 Word Joiner (\u2060) injection after closing brackets & percent signs
 *   5. Responsive Block-Tail Anti-Widow Lock (`minTailChars`, default 4 on Web, 5 on headings/leads) so fluid
 *      mobile-to-desktop viewports NEVER drop 1-to-3 char stubs like "す。" or "ます。" onto a new line.
 */

export const WORD_JOINER = "\u2060";

export {
  classifyChar,
  getGlyphOpticalProfile,
  computeContextualTrackingOffset,
  hasNativeLatinGposKern,
  solveOpticalKerning,
  solveCanvasOpticalKerning,
  solveVerticalCanvasOpticalKerning,
  measureCanvasOpticalKerning,
  hydrateOpticalElements,
  computePitchDispersion,
  scoreHakogumiCandidate,
  solveKnuthPlassLineBreaks,
  shouldAcceptParagraphBalance,
  computeRepresentativeExpansion,
  computeLastLineTarget,
  isReactManagedElement,
  unwrapLastLineSpans,
  unwrapParagraphBalance,
  unwrapLineFill,
  planLineFill,
  unwrapSoftFolds,
  computeLineOpenings,
  measureLineOpenings,
  fitProseParagraphs,
  observeProseHakogumi,
  isCursiveFontFamily,
  groupOpticalRuns,
  normalizeJapaneseKana,
  splitGraphemes,
  tokenizeOpticalUnits,
  OPTICAL_MODEL,
  VERTICAL_OPTICAL_MODEL,
  OPTICAL_STRENGTH_PRESETS,
  SPACING_TONE_PRESETS,
  resolveOpticalStrength,
  resolveSpacingTone,
  resolveTrackingEm,
  formatEmValue,
  isFontFeatureEnabled,
  buildSideEnvelope,
  measurePairGap,
  measureSameRowGap,
  measureInkClearance,
  measureEuclidStop,
  buildOpticalSide,
  solveOpticalLine,
  measureOpticalLineGeometry,
  measureVerticalOpticalLineGeometry,
  solveOpticalGaps,
  measureReferenceRhythm,
  measureEdgePause,
  ensureFontsForText,
} from "./optical-kerning.mjs";

export {
  computeWaoHarmonyFromMetrics,
  probeFontPairOnCanvas,
  autoCalibrateWao,
  formatCalibratedCss,
  resolveCssFontFamily,
} from "./wao-calibrate.mjs";

export {
  MEDIUM_PRESETS,
  MEDIUM_PRESET_NAMES,
  getMediumPreset,
  listMediumPresets,
  resolveMediumPreset,
  recommendMediumPreset,
  formatPresetCss,
  formatBreakLevelCss,
} from "./core/presets.mjs";

import { getMediumPreset } from "./core/presets.mjs";
import { resolveTrackingEm, formatEmValue } from "./core/wao-tokens.mjs";

import {
  solveOpticalKerning,
  groupOpticalRuns,
  normalizeJapaneseKana,
  splitGraphemes,
} from "./optical-kerning.mjs";
import { tokenizeWaoSegment, waoTokenClass, computeOpticalWbrIndices } from "./core/wao-tokens.mjs";
import { isWordGlued } from "./core/word-glue.mjs";
import { isBreakAllowed, findNativeBreaksToSuppress, findAdjacentPunctuationPairs } from "./core/kinsoku.mjs";
import { findSoftBreakOffsets, findInnerBreakOffsets, planChunkBoxes } from "./core/break-levels.mjs";

export {
  BREAK_LEVELS,
  BREAK_LEVEL_NAMES,
  DEFAULT_BREAK_LEVEL,
  resolveBreakLevel,
  findSoftBreakOffsets,
  findInnerBreakOffsets,
  planChunkBoxes,
} from "./core/break-levels.mjs";

export {
  checkBreak,
  isBreakAllowed,
  mergeKinsokuTokens,
  findKinsokuViolations,
  findNativeBreaksToSuppress,
  findAdjacentPunctuationTrims,
  findAdjacentPunctuationPairs,
  findKeepRanges,
  LINE_START_PROHIBITED,
  LINE_END_PROHIBITED,
} from "./core/kinsoku.mjs";

const _SEGMENTER =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "word" })
    : null;

const OPEN_BR_RE = /^[「『（【〔〈《［｛(["“‘]+$/;
const CLOSE_BR_RE = /^[」』）】〕〉》］｝)\]"”’。、．，・：；！？!?％%]+$/;

const PREFIX_SET = new Set([
  "お", "ご", "御", "この", "その", "あの", "どの",
  "同", "各", "全", "本", "新", "旧", "現", "次", "前",
  "総", "好", "高", "多", "大", "小", "再", "未", "非",
  "不", "無", "一", "両", "諸", "第", "約", "超", "反", "準",
]);

const BACKWARD_GRAMMAR_SET = new Set([
  // Case / binding / conjunctive particles & common multi-char compound particles
  "は", "が", "を", "に", "で", "と", "の", "へ", "や", "も", "か", "な", "ね", "よ", "わ", "ぞ", "ぜ", "さ",
  "から", "まで", "より", "ほど", "くらい", "ぐらい", "など", "なり", "だり", "たり", "つつ", "ながら",
  "だけ", "のみ", "ばかり", "さえ", "すら", "こそ", "でも", "しか", "かも", "とか", "って", "て",
  "という", "といった", "による", "により", "によって", "における", "において", "について", "に関して",
  "に対する", "に対して", "にとって", "として", "とともに", "につれ", "にしたがい", "をめぐる", "を通じ", "を通じて",
  // Auxiliaries, copulas, polite endings & common inflectional tails
  "だ", "です", "ます", "まし", "でした", "ました", "ません", "でしょう", "ましょう",
  "た", "だ", "ない", "ぬ", "ん", "れる", "られる", "せる", "させる", "たい", "たがる", "らしい", "よう", "そう",
  "し", "して", "した", "せず", "しろ", "せよ", "され", "される", "された", "できる", "でき", "できた",
  "いる", "いた", "いて", "います", "いました", "おく", "おいた", "いく", "いった", "くる", "きた",
  "ある", "あります", "ありました", "おり", "おります", "おりました", "ござい", "ございます",
  "申し", "上げ", "上げます", "存じ", "ますよう", "いただき", "いただく", "いたします", "いたし",
]);

const SUFFIX_KANJI_SET = new Set([
  "的", "化", "性", "率", "費", "場", "席", "層", "内", "外", "間", "中", "上", "下", "前", "後",
  "用", "向け", "別", "毎", "等", "達", "たち", "ら", "様", "さん", "氏", "殿", "君", "宛",
  "業", "界", "部", "課", "室", "局", "庁", "省", "県", "市", "区", "町", "村", "駅", "線", "道", "港",
  "書", "表", "図", "案", "策", "法", "制", "度", "権", "力", "感", "観", "論", "説", "集", "録", "誌",
  "者", "員", "家", "生", "長", "団", "会", "社", "店", "所", "院", "校", "園", "館", "網", "源", "枠",
  "可能", "可能性", "不能", "不可欠",
]);

const DEFAULT_PROTECTED = [
  "サプライチェーン", "パートナーシップ", "エレクトロニクス", "インバウンド",
  "レジリエンス", "コンベンション", "Uターン",
  "お願い申し上げます。", "まいりたいと存じます。",
];

const KANJI_ONLY_RE = /^[\u4e00-\u9fff々]+$/;
const HIRAGANA_ONLY_RE = /^[\u3041-\u3096ー]+$/;
const KATAKANA_ONLY_RE = /^[\u30A1-\u30FA\u30FC-\u30FF]+$/;
const CORE_CHAR_STRIP_RE = /^[\s\u200b\u2060「『（【〔〈《［｛(["“‘]+|[\s\u200b\u2060。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/g;

function coreLength(token) {
  return token.replace(CORE_CHAR_STRIP_RE, "").length;
}

/**
 * Insert Unicode WORD JOINER (\u2060) inside a single indivisible token where UAX #14
 * would otherwise permit premature line breaks under `word-break: keep-all`.
 */
export function protectInternalBreaks(token) {
  if (!token || token.length <= 1) return token;
  let out = token.replace(/([」』）】〕〉》］｝)％%])(?=[^\s])/g, `$1${WORD_JOINER}`);
  out = out.replace(/([「『（【〔〈《(])/g, `$1${WORD_JOINER}`);
  if (out.includes("SA・PA")) {
    return out.replace(/SA・PA/g, `SA${WORD_JOINER}・${WORD_JOINER}PA`);
  }
  const core = out.slice(0, -1)
    .replace(/-/g, `-${WORD_JOINER}`)
    .replace(/〜/g, `〜${WORD_JOINER}`);
  return core + out.slice(-1);
}

/** Merge token `cur` onto the end of `prev`, remembering where the dictionary's own word boundaries were. */
function appendTok(prev, cur) {
  const off = prev.s.length;
  prev.b.push(off);
  for (const o of cur.b) prev.b.push(o + off);
  prev.s += cur.s;
}

/** Merge token `cur` onto the start of `next` (prefixes, opening brackets). */
function prependTok(next, cur) {
  const off = cur.s.length;
  next.b = [...cur.b, off, ...next.b.map((o) => o + off)];
  next.s = cur.s + next.s;
}

/**
 * Segment plain Japanese text into editorial minimal word units.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {string[]} [options.protect=[]] Additional proper nouns / phrases to keep indivisible
 * @param {number} [options.minTailChars=4] Minimum core chars on sentence-ending token (set 0 for fixed PDF micro-fitting, 4 for responsive Web)
 * @param {boolean} [options.softSplit=false] also split at the soft folds of the 語 (`word`) level: before a
 *        particle that follows a content word, and between number groups; see `core/break-levels.mjs`
 * @param {boolean} [options.innerSplit=false] with `softSplit`, also split at the inner folds (`問い／合わせ`)
 * @returns {string[]}
 */
export function segmentJapaneseWords(rawText, options = {}) {
  const chunks = segmentJapaneseBreaks(rawText, options);
  if (!options.softSplit) return chunks.map((c) => c.text);
  const out = [];
  for (const c of chunks) {
    let at = 0;
    const folds = options.innerSplit ? [...c.soft, ...c.inner].sort((x, y) => x - y) : c.soft;
    for (const off of folds) {
      out.push(c.text.slice(at, off));
      at = off;
    }
    out.push(c.text.slice(at));
  }
  return out;
}

/**
 * Same segmentation as `segmentJapaneseWords`, with the folds of each chunk: `{ text, soft, inner }`. `soft` lists
 * the code-unit offsets inside `text` at which a line may also break at the 語 (`word`) level; `inner` lists the
 * inner folds, the meaning boundaries inside a word (`問い／合わせ`) that the fitter may use as a last resort.
 *
 * @param {string} rawText
 * @param {{ protect?: string[], minTailChars?: number }} [options]
 * @returns {Array<{ text: string, soft: number[], inner: number[] }>}
 */
export function segmentJapaneseBreaks(rawText, options = {}) {
  const text = normalizeJapaneseKana(rawText).replace(
    /\b([A-Za-z][A-Za-z0-9.+#\-_]*)\s+(\d+(?:\.\d+)*)(?![0-9])/g,
    "$1\u00a0$2"
  );
  if (!text) return [];
  const { protect = [], minTailChars = 4 } = options;
  const finish = (toks) =>
    toks.map((x, i) => {
      if (/^\s+$/.test(x.s) || !x.b.length && x.s.length < 4) return { text: x.s, soft: [], inner: [] };
      const next = i + 1 < toks.length ? toks[i + 1].s : "";
      const isBlockTail = i === toks.length - 1 || next.includes("\n") || (i === toks.length - 2 && /^\s+$/.test(next));
      const tail = { minTailChars: isBlockTail ? minTailChars : 0 };
      let soft = findSoftBreakOffsets(x.s, x.b, tail);
      let inner = findInnerBreakOffsets(x.s, x.b, soft, tail);
      // A protected term never splits; the particle after it may still start a line (`Quote Simulator／に`).
      if (x.protected && soft.length + inner.length) {
        const outsideTerms = (off) => {
          for (const term of terms) {
            for (let at = x.s.indexOf(term); at !== -1; at = x.s.indexOf(term, at + 1)) {
              if (off > at && off < at + term.length) return false;
            }
          }
          return true;
        };
        soft = soft.filter(outsideTerms);
        inner = inner.filter(outsideTerms);
      }
      return { text: x.s, soft, inner };
    });

  const terms = Array.from(new Set([...DEFAULT_PROTECTED, ...protect])).filter(Boolean);
  terms.sort((a, b) => b.length - a.length);
  const escaped = terms.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const protRe = escaped.length ? new RegExp(`(${escaped.join("|")})`, "g") : null;

  const rawChunks = protRe ? text.split(protRe) : [text];
  const rawTokens = [];

  for (const chunk of rawChunks) {
    if (!chunk) continue;
    if (protRe && terms.includes(chunk)) {
      rawTokens.push({ s: chunk, wordLike: true, protected: true, b: [] });
      continue;
    }
    const subParts = chunk.split(/(・|／|：|\s+)/);
    for (const sp of subParts) {
      if (!sp) continue;
      if (/^\s+$/.test(sp) || sp === "・" || sp === "／" || sp === "：") {
        rawTokens.push({ s: sp, wordLike: false, protected: false, b: [] });
        continue;
      }
      if (_SEGMENTER) {
        for (const seg of _SEGMENTER.segment(sp)) {
          rawTokens.push({ s: seg.segment, wordLike: Boolean(seg.isWordLike), protected: false, b: [] });
        }
      } else {
        rawTokens.push({ s: sp, wordLike: true, protected: false, b: [] });
      }
    }
  }

  // Pass 1: Merge URLs, numbers + units/counters/eras, ASCII words, and contiguous Katakana
  const m1 = [];
  for (const item of rawTokens) {
    const surf = item.s;
    if (m1.length > 0 && !/^\s+$/.test(surf)) {
      const prev = m1[m1.length - 1];
      const ps = prev.s;
      if (
        (ps.startsWith("http://") || ps.startsWith("https://") || (ps.endsWith("URL：") && surf.startsWith("http"))) &&
        !/^[\s　）)]/.test(surf)
      ) {
        appendTok(prev, item);
        continue;
      }
      if (
        /[0-9A-Za-z.,:=\-&]$/.test(ps) &&
        /^[0-9A-Za-z.,:=\-&%％万円億兆人名件店舗社回年ヶカ月日車線倍割歳号丁目番地]+$/.test(surf)
      ) {
        appendTok(prev, item);
        prev.wordLike = true;
        continue;
      }
      if (
        /(?:令和|昭和|平成|第|約|n=|p\.|〒|国道|県道|TEL：|\d+年|\d+月|\d+丁目)$/.test(ps) &&
        /^[0-9０-９]/.test(surf)
      ) {
        appendTok(prev, item);
        prev.wordLike = true;
        continue;
      }
      if (
        /[0-9０-９](?:年|月|カ|ヶ|丁)?$/.test(ps) &&
        /^(?:年度|年|月|日|カ年|ヶ月|カ月|時間|分|秒|万|億|兆|円|％|%|人|名|件|店|店舗|回|台|車線|km|m|kg|g|超|規模|強|弱|余|号|目)$/.test(surf)
      ) {
        appendTok(prev, item);
        prev.wordLike = true;
        continue;
      }
      if (KATAKANA_ONLY_RE.test(ps.slice(-1)) && KATAKANA_ONLY_RE.test(surf)) {
        appendTok(prev, item);
        continue;
      }
    }
    m1.push({ ...item, b: item.b.slice() });
  }

  // Pass 2: Merge prefixes (お/ご/再/未/大/不...) and standalone 1-kanji compound heads (箱+組み, 枠+組み, 取+組み) forward
  const m2 = [];
  for (let i = 0; i < m1.length; i++) {
    const cur = m1[i];
    if (
      i + 1 < m1.length &&
      !cur.protected &&
      !/^\s+$/.test(m1[i + 1].s) &&
      !CLOSE_BR_RE.test(m1[i + 1].s) &&
      !OPEN_BR_RE.test(m1[i + 1].s)
    ) {
      const nextS = m1[i + 1].s;
      const isPrefix = PREFIX_SET.has(cur.s);
      const prevEndsWithParticle = m2.length === 0 || /[はがをにでとのへやも、。）」』】\s]$/.test(m2[m2.length - 1].s);
      const isSingleKanjiHead =
        cur.s.length === 1 &&
        KANJI_ONLY_RE.test(cur.s) &&
        prevEndsWithParticle &&
        /^[\u4e00-\u9fff][\u3041-\u3096\u4e00-\u9fff]/.test(nextS);
      if (isPrefix || isSingleKanjiHead) {
        prependTok(m1[i + 1], cur);
        continue;
      }
    }
    m2.push(cur);
  }

  // Pass 3: Attach opening brackets forward
  const m3 = [];
  for (let i = 0; i < m2.length; i++) {
    const cur = m2[i];
    if (OPEN_BR_RE.test(cur.s) && i + 1 < m2.length && !/^\s+$/.test(m2[i + 1].s)) {
      prependTok(m2[i + 1], cur);
      continue;
    }
    m3.push(cur);
  }

  // Pass 4: Attach closing punctuation, suffixes, particles, auxiliaries, and okurigana backward
  const m4 = [];
  for (let i = 0; i < m3.length; i++) {
    const cur = m3[i];
    const surf = cur.s;
    const nextS = i + 1 < m3.length ? m3[i + 1].s : "";
    if (m4.length > 0 && !/^\s+$/.test(surf) && !/^\s+$/.test(m4[m4.length - 1].s)) {
      const prev = m4[m4.length - 1];
      const ps = prev.s;
      let attachBack = false;

      if (CLOSE_BR_RE.test(surf)) {
        attachBack = true;
      } else if (
        coreLength(ps) >= 3 &&
        /[にをでと]$/.test(ps) &&
        /^(?:おい|おける|おいて|つい|ついて|よっ|よって|対し|対して|関し|関して|めぐり|めぐる|通じ|通じて)$/.test(surf)
      ) {
        attachBack = false;
      } else if (
        // ADV-4: ICU splits passive/causative suru-verb endings (`左右 + さ + れ + ます`, `出力 + さ + れ + ます`).
        // Start a unified `されます/された/されない/させて` auxiliary chunk at `さ` so lines break cleanly
        // between stem and auxiliary (`左右 / されます。`, `</mark> / されます。`) rather than mid-inflection (`さ / れます。`).
        surf === "さ" &&
        /^(?:れ|れる|れます|れた|れて|れない|せ|せる|せます|せた|せて)$/.test(nextS)
      ) {
        attachBack = false;
      } else if (
        // Glue passive/causative auxiliary (`れ`/`せ`...) onto the leading `さ`
        /^(?:れ|れる|れます|れた|れて|れない|せ|せる|せます|せた|せて)$/.test(surf) &&
        ps === "さ"
      ) {
        attachBack = true;
      } else if (BACKWARD_GRAMMAR_SET.has(surf)) {
        attachBack = !(
          (coreLength(ps) >= 6 && surf.length >= 2) ||
          (coreLength(ps) >= 4 && /^(?:ながら|ばかり|くらい|ぐらい|として|とともに|によって|における|について|に関して|に対して)$/.test(surf))
        );
      } else if (
        // ICU Intl.Segmenter splits polite auxiliary "ました/まして/ません/ましょう" as "ま" + "した/..."
        surf === "ま" &&
        /^(?:した|して|せん|しょう|す)$/.test(nextS) &&
        /[\u3041-\u3096]$/.test(ps) &&
        coreLength(ps) < 6
      ) {
        attachBack = true;
      } else if (SUFFIX_KANJI_SET.has(surf) && KANJI_ONLY_RE.test(ps.slice(-1))) {
        attachBack = true;
      } else if (surf.length === 1 && KANJI_ONLY_RE.test(surf) && KANJI_ONLY_RE.test(ps.slice(-1)) && ps.length <= 2) {
        attachBack = true;
      } else if (
        // 1-to-2 char hiragana okurigana/inflection tail right after a kanji verb/adjective stem (e.g. 賜+り, 申+し, 難+しさ)
        HIRAGANA_ONLY_RE.test(surf) &&
        surf.length <= 2 &&
        KANJI_ONLY_RE.test(ps.slice(-1))
      ) {
        attachBack = true;
      } else if (
        // Short polite verb/auxiliary chains (e.g. 申し + 上げ -> 申し上げ, 重ん + じ -> 重んじ)
        (ps.endsWith("申し") && surf.startsWith("上げ")) ||
        (ps.endsWith("寄せ") && surf.startsWith("られ")) ||
        (ps.length >= 2 && ps.endsWith("ん") && KANJI_ONLY_RE.test(ps.slice(-2, -1)) && /^(?:じ|ぜ|ず|ずる|じた|じて)$/.test(surf))
      ) {
        attachBack = true;
      }

      if (attachBack) {
        appendTok(prev, cur);
        continue;
      }
    }
    m4.push(cur);
  }

  // Pass 4.5 (JLREQ kinsoku / 分離禁止): a token boundary becomes a hard `<wbr>` opportunity that the browser
  // honours even where `line-break: strict` would forbid a break, so merge every boundary JLREQ forbids:
  // line-start-prohibited heads (`〜`, `℃`, `ー`, small kana…), line-end-prohibited tails (`「`, `¥`…),
  // inseparable runs (`——`, `……`) and numbers with their separators, signs, units and counters.
  const m45 = [];
  for (const cur of m4) {
    const prev = m45.length ? m45[m45.length - 1] : null;
    if (prev && !/^\s+$/.test(prev.s) && !/^\s+$/.test(cur.s) && !isBreakAllowed(prev.s, cur.s)) {
      appendTok(prev, cur);
      prev.wordLike = prev.wordLike || cur.wordLike;
      prev.protected = prev.protected || cur.protected;
      continue;
    }
    m45.push(cur);
  }
  m4.length = 0;
  m4.push(...m45);

  // Pass 4.6 (語中分割ゼロ): ICU's dictionary cuts inside inflected words (`くだ|さい`, `細か|く`, `置き|換えます`,
  // `確か|め|ています`), and every token boundary becomes a `<wbr>`. Close each boundary that sits inside a word.
  const m46 = [];
  for (const cur of m4) {
    const prev = m46.length ? m46[m46.length - 1] : null;
    if (prev && !prev.protected && !cur.protected && !/^\s+$/.test(prev.s) && !/^\s+$/.test(cur.s) && isWordGlued(prev.s, cur.s)) {
      appendTok(prev, cur);
      prev.wordLike = prev.wordLike || cur.wordLike;
      continue;
    }
    m46.push(cur);
  }
  m4.length = 0;
  m4.push(...m46);

  // Pass 5 (Responsive Web Block-Tail Anti-Widow Lock):
  // Ensure only paragraph/block-ending tokens (final token or immediately before an explicit newline,
  // ending with 。！？) have at least `minTailChars` core characters so fluid viewports never leave
  // a short stub ("す。", "ます。", "です。") alone on the last line without merging mid-paragraph clauses.
  if (minTailChars > 0 && m4.length >= 2) {
    const m5 = [];
    for (let i = 0; i < m4.length; i++) {
      const cur = m4[i];
      m5.push(cur);
      const next = i + 1 < m4.length ? m4[i + 1].s : "";
      const isBlockTail =
        i === m4.length - 1 ||
        next.includes("\n") ||
        (i === m4.length - 2 && /^\s+$/.test(next));
      if (!isBlockTail) continue;
      while (
        m5.length >= 2 &&
        /[。！？!?][」』）】)]*$/.test(m5[m5.length - 1].s) &&
        coreLength(m5[m5.length - 1].s) < minTailChars &&
        !/^\s+$/.test(m5[m5.length - 2].s) &&
        !/[。！？!?][」』）】)]*$/.test(m5[m5.length - 2].s) &&
        coreLength(m5[m5.length - 2].s) + coreLength(m5[m5.length - 1].s) <= 11
      ) {
        const tail = m5.pop();
        appendTok(m5[m5.length - 1], tail);
      }
    }
    return finish(m5);
  }

  return finish(m4);
}

/**
 * Return protected token chunks ready to be joined by `<wbr>` (or rendered as React `<Fragment>` + `<wbr />`).
 */
export function toEditorialSegments(text, options = {}) {
  const words = segmentJapaneseWords(text, options);
  return words.map((w) => (/^\s+$/.test(w) ? w : protectInternalBreaks(w)));
}

const INLINE_PHRASING_TAGS = new Set([
  "mark", "strong", "b", "em", "i", "u", "s", "del", "ins", "a", "span",
  "small", "sub", "sup", "abbr", "cite", "dfn", "q", "time", "data", "bdi", "bdo", "ruby",
]);

const HTML_SKIP_CLASS_RE =
  /class=["'][^"']*\b(?:nowrap|ed-nowrap|prop-badge|ed-optical|ed-latin|ed-caps|ed-caps-phrase|ed-caps-optical|ed-tcy)\b/;

function parseHtmlTagInfo(tagStr) {
  const m = tagStr.match(/^<\s*(\/)?\s*([A-Za-z][A-Za-z0-9:-]*)\b([\s\S]*?)(\/)?\s*>$/);
  if (!m) return null;
  return {
    isClose: Boolean(m[1]),
    isSelfClose: Boolean(m[4]),
    name: m[2].toLowerCase(),
    attrs: m[3] || "",
  };
}

function normalizeForFlatSegment(text) {
  return normalizeJapaneseKana(text).replace(
    /\b([A-Za-z][A-Za-z0-9.+#\-_]*)\s+(\d+(?:\.\d+)*)(?![0-9])/g,
    "$1\u00a0$2"
  );
}

/** Tokens longer than this are left breakable (an over-long nowrap box would overflow narrow columns). */
const GLUE_MAX_GRAPHEMES = 24;

/** A soft fold of the 語 (`word`) level: live only where the stylesheet says so (justified body text). */
const SOFT_WBR = "<wbr data-ed-soft>";
/** An inner fold (`問い／合わせ`): dormant until the fitter turns it on in a paragraph that opens past the allowance. */
const INNER_WBR = "<wbr data-ed-inner>";

/**
 * Render one chunk (or the part of it inside one text node) with its boxes: inseparable groups
 * (`data-ed-keep`), the glue that holds a native break under `keep-all` (`data-ed-glue`) and the soft folds between
 * its parts. `renderText` turns plain text into HTML (escaping, Wao isolation).
 */
function renderChunkBoxes(plainPiece, soft, renderText, protect, inner = []) {
  const plan = planChunkBoxes(plainPiece, soft, { protect, inner });
  const html = plan.parts
    .map((part) => {
      const body = part.runs
        .map((run) => (run.keep ? `<span class="ed-nowrap" data-ed-keep>${renderText(run.text)}</span>` : renderText(run.text)))
        .join("");
      const fold = part.fold === "inner" ? INNER_WBR : part.fold === "soft" ? SOFT_WBR : "";
      return fold + (part.glue ? `<span class="ed-nowrap" data-ed-glue>${body}</span>` : body);
    })
    .join("");
  if (!plan.outerGlue) return html;
  return `<span class="ed-nowrap" data-ed-glue${plan.split ? " data-ed-split" : ""}>${html}</span>`;
}

/**
 * Wrap a rendered token in a `white-space: nowrap` box when the browser would still find a UAX #14 break
 * opportunity inside it (after `」`, `％`, `〜`, `-`, `・` …). This replaces the U+2060 WORD JOINER the engine
 * used to inject, so the text the reader copies, searches and translates stays exactly the source text.
 */
function glueNativeBreaks(plainPiece, html) {
  if (!findNativeBreaksToSuppress(plainPiece).length) return html;
  if (splitGraphemes(plainPiece).length > GLUE_MAX_GRAPHEMES) return html;
  return `<span class="ed-nowrap" data-ed-glue>${html}</span>`;
}

const GLUE_OPEN_RE =
  /^(?:<span\b[^>]*\bdata-ed-(?:glue|keep|pt|as)\b[^>]*>|<span class="(?:ed-latin(?: ed-vnum)?|ed-caps|ed-tcy)(?: ed-as-[se])*">)$/i;

/**
 * Remove the engine's own inline boxes (glue, punctuation-trim and autospace markers, and the plain Wao spans it
 * generates) so a second `formatEditorialHtml` pass re-derives them identically (idempotency).
 * Spans carrying any other class or attribute are left alone and stay opaque.
 */
function unwrapGlueSpans(html) {
  if (!/data-ed-(?:glue|keep|pt|as)|class="ed-(?:latin|caps|tcy)/.test(html)) return html;
  const parts = html.split(/(<[^>]+>)/);
  const out = [];
  const stack = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("<")) {
      if (/^<span\b/i.test(part) && !/\/>$/.test(part)) {
        const isGlue = GLUE_OPEN_RE.test(part);
        stack.push(isGlue);
        if (isGlue) continue;
      } else if (/^<\/span\s*>$/i.test(part)) {
        const wasGlue = stack.pop();
        if (wasGlue) continue;
      }
    }
    out.push(part);
  }
  return out.join("");
}

/**
 * Punctuation-spacing fallback (約物の連続). Wrap each punctuation mark that JLREQ sets half-width next to
 * another one in `<span class="ed-pt" data-ed-pt>`. The stylesheet turns on the font's `halt` / `vhal` feature
 * for it only where `text-spacing-trim` is unsupported (Safari, Firefox), so Chromium keeps its native trim.
 * Works on the rendered HTML of one block-level run, across inline tags and `<wbr>`.
 */
function applyPunctTrimHtml(html, { atBlockStart = false } = {}) {
  const parts = html.split(/(<[^>]+>|&[A-Za-z0-9#]+;)/);
  const chars = [];
  const where = [];
  const wbrBefore = [];
  let sawWbr = false;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    if (!part) continue;
    if (part.startsWith("<")) {
      if (/^<wbr\b/i.test(part)) sawWbr = true;
      continue;
    }
    if (part.startsWith("&") && part.endsWith(";")) {
      chars.push(unescapeHtmlEntities(part));
      where.push({ p, i: -1 });
      wbrBefore.push(sawWbr);
      sawWbr = false;
      continue;
    }
    let i = 0;
    for (const ch of part) {
      if (ch !== "\u2060") {
        chars.push(ch);
        where.push({ p, i });
        wbrBefore.push(sawWbr);
        sawWbr = false;
      }
      i += ch.length;
    }
  }
  const pairs = findAdjacentPunctuationPairs(chars, { atBlockStart });
  if (!pairs.length) return html;
  const byPart = new Map();
  for (const pair of pairs) {
    const w = where[pair.trim];
    if (w.i < 0) continue;
    // A `<wbr>` between the two marks stops Chromium's native `text-spacing-trim` too (measured: the pair keeps a
    // full em), so such a pair is set half-width in every browser (`.ed-pt-w`), not only as a fallback.
    const acrossWbr = pair.first >= 0 && wbrBefore[pair.second];
    if (!byPart.has(w.p)) byPart.set(w.p, []);
    byPart.get(w.p).push({ off: w.i, cls: acrossWbr ? "ed-pt ed-pt-w" : "ed-pt" });
  }
  for (const [p, list] of byPart) {
    let res = parts[p];
    list.sort((a, b) => b.off - a.off);
    for (const { off, cls } of list) {
      const ch = String.fromCodePoint(res.codePointAt(off));
      res = `${res.slice(0, off)}<span class="${cls}" data-ed-pt>${ch}</span>${res.slice(off + ch.length)}`;
    }
    parts[p] = res;
  }
  return parts.join("");
}

const CJK_LETTER_RE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆]$/u;
const AUTOSPACE_SPAN_RE = /^<span\b[^>]*class="([^"]*\b(?:ed-latin|ed-caps|ed-caps-phrase)\b[^"]*)"[^>]*>$/i;
const ALNUM_RE = /^[A-Za-z0-9]$/;

/**
 * 和欧間のアキ (JLREQ §3.2.2; CSS `text-autospace`) set by the engine itself. Browsers that implement
 * `text-autospace` drop it at every `<wbr>` (measured in Chromium 158 and WebKit 2.52) and WebKit also at inline
 * element boundaries — exactly where the engine places its break opportunities next to Latin words and figures.
 * So the engine marks each side that touches kana or kanji, and the stylesheet sets an explicit 1/8 em there and
 * turns the browser's own autospace off for those paragraphs:
 * - Latin runs (`.ed-latin`, `.ed-caps`) get `ed-as-s` / `ed-as-e`; bare letters and figures get `<span class="ed-num">`.
 * - Where a `<wbr>` sits on the start side, the space goes after the preceding kana/kanji instead (`ed-as-e` on it),
 *   so a line that breaks there starts flush and the space hangs at the end of the line above.
 * Horizontal text only (vertical runs carry their own cushion).
 */
function applyAutospaceHtml(html) {
  const parts = html.split(/(<[^>]+>|&[A-Za-z0-9#]+;)/);
  const chars = []; // visible chars in order
  const loc = []; // for each char: { p, off } when it sits in bare text, else null
  const wbrBefore = [];
  const spans = []; // Latin spans: { part, start, end }
  const stack = [];
  let sawWbr = false;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    if (!part) continue;
    if (part.startsWith("<")) {
      if (/^<wbr\b/i.test(part)) sawWbr = true;
      else if (/^<span\b/i.test(part) && !/\/>$/.test(part)) {
        const m = part.match(AUTOSPACE_SPAN_RE);
        if (m) {
          spans.push({ part: p, start: chars.length, end: -1 });
          stack.push({ kind: "latin", idx: spans.length - 1 });
        } else stack.push({ kind: /\bed-tcy\b/.test(part) ? "skip" : "other" });
      } else if (/^<\/span\s*>$/i.test(part)) {
        const top = stack.pop();
        if (top && top.kind === "latin") spans[top.idx].end = chars.length - 1;
      } else if (/^<(code|kbd|samp|var)\b/i.test(part)) {
        stack.push({ kind: "skip" });
      } else if (/^<\/(code|kbd|samp|var)\s*>$/i.test(part)) {
        stack.pop();
      } else if (!/^<\//.test(part) && !/\/>$/.test(part) && !/^<(?:br|img|input|hr|x-ed-stash)/i.test(part)) {
        stack.push({ kind: "other" });
      } else if (/^<\//.test(part)) {
        stack.pop();
      }
      continue;
    }
    const plain = !stack.some((x) => x.kind === "latin" || x.kind === "skip");
    if (part.startsWith("&") && part.endsWith(";")) {
      chars.push(unescapeHtmlEntities(part));
      loc.push(null);
      wbrBefore.push(sawWbr);
      sawWbr = false;
      continue;
    }
    let off = 0;
    for (const ch of part) {
      chars.push(ch);
      loc.push(plain ? { p, off } : null);
      wbrBefore.push(sawWbr);
      sawWbr = false;
      off += ch.length;
    }
  }
  const isCjk = (i) => i >= 0 && i < chars.length && CJK_LETTER_RE.test(chars[i]);
  const wraps = new Map(); // part -> [{ off, len, cls, num }]
  const addWrap = (l, len, cls, num) => {
    if (!wraps.has(l.p)) wraps.set(l.p, []);
    wraps.get(l.p).push({ off: l.off, len, cls, num });
  };
  // Space on the start side of chars[i]: on the token itself, or after the kana/kanji before it across a <wbr>.
  const startSide = (i, tokenCls) => {
    if (!isCjk(i - 1)) return;
    if (!wbrBefore[i]) {
      tokenCls.push("ed-as-s");
    } else if (loc[i - 1]) {
      addWrap(loc[i - 1], chars[i - 1].length, ["ed-as-e"], false);
    }
  };
  // 1. Latin spans
  for (const sp of spans) {
    if (sp.end < sp.start) continue;
    const cls = [];
    startSide(sp.start, cls);
    if (isCjk(sp.end + 1)) cls.push("ed-as-e");
    if (cls.length) {
      parts[sp.part] = parts[sp.part].replace(/class="([^"]*)"/, (m, c) => {
        const have = new Set(c.split(/\s+/));
        return `class="${[...have, ...cls.filter((x) => !have.has(x))].join(" ")}"`;
      });
    }
  }
  // 2. Bare letters and figures (`12,800`, `A`) in plain text
  for (let i = 0; i < chars.length; i++) {
    if (!loc[i] || !ALNUM_RE.test(chars[i])) continue;
    let e = i;
    while (
      e + 1 < chars.length &&
      loc[e + 1] &&
      loc[e + 1].p === loc[i].p &&
      (ALNUM_RE.test(chars[e + 1]) || (/[.,:]/.test(chars[e + 1]) && /[0-9]/.test(chars[e]) && /[0-9]/.test(chars[e + 2] || "")))
    ) e++;
    const cls = [];
    startSide(i, cls);
    if (isCjk(e + 1)) cls.push("ed-as-e");
    if (cls.length) addWrap(loc[i], loc[e].off + 1 - loc[i].off, cls, true);
    i = e;
  }
  for (const [p, list] of wraps) {
    let res = parts[p];
    list.sort((a, b) => b.off - a.off);
    for (const w of list) {
      const cls = w.num ? `ed-num ${w.cls.join(" ")}` : w.cls.join(" ");
      res = `${res.slice(0, w.off)}<span class="${cls}" data-ed-as>${res.slice(w.off, w.off + w.len)}</span>${res.slice(w.off + w.len)}`;
    }
    parts[p] = res;
  }
  return parts.join("");
}

/**
 * Across an inline tag boundary (`」</strong>は`) the engine cannot wrap both sides in one box, so it still
 * uses a WORD JOINER — but only where the browser would actually break: after closing punctuation, `％`,
 * `〜`, `-`, `・`. Between two letters `word-break: keep-all` already forbids the break, so no joiner is needed.
 */
function needsCrossTagJoiner(prevText, nextText, joinerMode) {
  if (joinerMode === "wj") return true;
  if (typeof prevText !== "string") return false;
  const prevChars = Array.from(String(prevText || "").replace(/\u2060/g, ""));
  const nextChars = Array.from(String(nextText || ""));
  if (!prevChars.length || !nextChars.length) return false;
  return findNativeBreaksToSuppress(prevChars[prevChars.length - 1] + nextChars[0]).length > 0;
}

function formatEditorialPhrasingRun(runParts, options, precededByCloseTag) {
  const useWao = options.waoIsolate !== false;
  const useTcy = options.tcy !== false;
  const dir = options.direction || "horizontal";
  const joinerMode = options.joiner === "wj" ? "wj" : "span";

  // Build flat normalized text across inline phrasing tags (skipping existing `<wbr>` for idempotency)
  const items = [];
  let flatAcc = "";
  for (const part of runParts) {
    if (part.startsWith("<")) {
      const info = parseHtmlTagInfo(part);
      if (info && info.name === "wbr") continue;
      items.push({ type: "tag", raw: part, isClose: Boolean(info?.isClose) });
    } else if (part) {
      const norm = normalizeForFlatSegment(unescapeHtmlEntities(part));
      const start = flatAcc.length;
      flatAcc += norm;
      items.push({ type: "text", raw: part, norm, start, end: flatAcc.length });
    }
  }

  if (!flatAcc.trim()) {
    return runParts.join("");
  }

  const leadWsMatch = flatAcc.match(/^(\s*)/);
  const trailWsMatch = flatAcc.match(/(\s*)$/);
  const leadLen = leadWsMatch ? leadWsMatch[1].length : 0;
  const trailLen = trailWsMatch ? trailWsMatch[1].length : 0;
  const trimBody = flatAcc.slice(leadLen, flatAcc.length - trailLen);
  const chunks = trimBody ? segmentJapaneseBreaks(trimBody, options) : [];
  const segs = chunks.map((c) => c.text);
  const useSoft = options.softBreaks !== false && joinerMode !== "wj";
  const useInner = useSoft && options.innerBreaks !== false;

  const validBreaks = new Set();
  const softBreaks = new Set();
  const innerBreaks = new Set();
  let acc = leadLen;
  for (let s = 0; s < segs.length; s++) {
    if (useSoft) for (const off of chunks[s].soft) softBreaks.add(acc + off);
    if (useInner) for (const off of chunks[s].inner) innerBreaks.add(acc + off);
    acc += segs[s].length;
    if (s + 1 < segs.length && !/^\s+$/.test(segs[s]) && !/^\s+$/.test(segs[s + 1])) {
      validBreaks.add(acc);
    }
  }

  // Render each text item and track boundaries across inline phrasing tags
  const out = [];
  let pendingTags = [];
  let prevTextItem = null;
  let hasEmittedFirstText = false;

  const renderTextSlices = (norm, startOffset) => {
    const pieces = [];
    let sliceStart = 0;
    for (let i = 1; i < norm.length; i++) {
      if (validBreaks.has(startOffset + i)) {
        pieces.push(norm.slice(sliceStart, i));
        sliceStart = i;
      }
    }
    pieces.push(norm.slice(sliceStart));

    const buf = [];
    let pieceStart = startOffset;
    for (const piece of pieces) {
      if (!piece) continue;
      const pieceOffset = pieceStart;
      pieceStart += piece.length;
      if (/^\s+$/.test(piece)) {
        buf.push(piece);
      } else {
        if (buf.length > 0 && !/^\s+$/.test(buf[buf.length - 1])) {
          buf.push("<wbr>");
        }
        if (joinerMode === "wj") {
          const protectedPiece = protectInternalBreaks(piece);
          const safeSeg = escapeHtml(protectedPiece);
          buf.push(useWao ? isolateWaoTokensHtml(safeSeg, { direction: dir, tcy: useTcy }) : safeSeg);
        } else {
          const soft = [];
          const inner = [];
          for (let k = 1; k < piece.length; k++) {
            if (softBreaks.has(pieceOffset + k)) soft.push(k);
            else if (innerBreaks.has(pieceOffset + k)) inner.push(k);
          }
          const renderText = (t) => (useWao ? isolateWaoTokensHtml(escapeHtml(t), { direction: dir, tcy: useTcy }) : escapeHtml(t));
          buf.push(renderChunkBoxes(piece, soft, renderText, options.protect, inner));
        }
      }
    }
    return buf.join("");
  };

  for (const item of items) {
    if (item.type === "tag") {
      pendingTags.push(item);
      continue;
    }

    let rendered = renderTextSlices(item.norm, item.start);

    if (
      !hasEmittedFirstText &&
      precededByCloseTag &&
      /^[はがをにでとのへやも]/.test(item.norm) &&
      needsCrossTagJoiner(precededByCloseTag, item.norm, joinerMode)
    ) {
      rendered = WORD_JOINER + rendered;
    }
    hasEmittedFirstText = true;

    if (prevTextItem && pendingTags.length > 0) {
      const boundaryOffset = item.start;
      const prevEndsWs = /\s$/.test(prevTextItem.norm);
      const curStartsWs = /^\s/.test(item.norm);
      const hasClose = pendingTags.some((t) => t.isClose);
      const hasOpen = pendingTags.some((t) => !t.isClose);

      if (!prevEndsWs && !curStartsWs) {
        if (validBreaks.has(boundaryOffset)) {
          // Place `<wbr>` after any closing tags and before the first opening tag so inline boxes never split awkwardly
          let insertAt = 0;
          while (insertAt < pendingTags.length && pendingTags[insertAt].isClose) {
            insertAt++;
          }
          for (let t = 0; t < insertAt; t++) out.push(pendingTags[t].raw);
          out.push("<wbr>");
          for (let t = insertAt; t < pendingTags.length; t++) out.push(pendingTags[t].raw);
          pendingTags = [];
        } else {
          // A soft fold that falls on a tag boundary sits after the closing tags, like a `<wbr>`; the joiner below
          // still holds the two sides together while the fold is dormant.
          let softAt = -1;
          if (softBreaks.has(boundaryOffset)) {
            softAt = 0;
            while (softAt < pendingTags.length && pendingTags[softAt].isClose) softAt++;
          }
          if (softAt >= 0) pendingTags.splice(softAt, 0, { type: "tag", raw: SOFT_WBR, isClose: false, isSoft: true });
          if (joinerMode === "wj" && hasOpen && /[「『（【〔〈《(]$/.test(prevTextItem.norm) && out.length > 0) {
            out[out.length - 1] += WORD_JOINER;
          }
          for (const t of pendingTags) out.push(t.raw);
          pendingTags = [];
          if (
            hasClose &&
            /^[はがをにでとのへやも、。）」』】]/.test(item.norm) &&
            needsCrossTagJoiner(prevTextItem.norm, item.norm, joinerMode)
          ) {
            rendered = WORD_JOINER + rendered;
          }
        }
      } else {
        for (const t of pendingTags) out.push(t.raw);
        pendingTags = [];
      }
    } else if (pendingTags.length > 0) {
      for (const t of pendingTags) out.push(t.raw);
      pendingTags = [];
    } else if (
      // Two text items with nothing between them (an input `<wbr>` was dropped for idempotency):
      // re-emit the opportunity when the boundary is still a valid break.
      prevTextItem &&
      (validBreaks.has(item.start) || softBreaks.has(item.start) || innerBreaks.has(item.start)) &&
      !/\s$/.test(prevTextItem.norm) &&
      !/^\s/.test(item.norm)
    ) {
      out.push(validBreaks.has(item.start) ? "<wbr>" : softBreaks.has(item.start) ? SOFT_WBR : INNER_WBR);
    }

    out.push(rendered);
    prevTextItem = item;
  }

  for (const t of pendingTags) out.push(t.raw);
  return out.join("");
}

/**
 * Transform an HTML fragment or document by inserting `<wbr>` at valid morphological word boundaries
 * (including across inline phrasing tag boundaries such as `<mark>`, `<strong>`, `<em>`, `<a>`)
 * and `\u2060` Word Joiners inside indivisible tokens (preserving `<svg>`, `<pre>`, `<code>`, `<style>`, `<script>`).
 */
export function formatEditorialHtml(htmlStr, options = {}) {
  if (!htmlStr) return "";
  const stashed = [];
  // Soft folds from an earlier pass go first, so the text on both sides is one run again (idempotency).
  const staged = unwrapGlueSpans(String(htmlStr).replace(/<wbr\b[^>]*\bdata-ed-soft\b[^>]*>/gi, "")).replace(
    /<(svg|pre|code|style|script|textarea|rt|rp)\b[^>]*>[\s\S]*?<\/\1>/gi,
    (match) => {
      stashed.push(match);
      return `<x-ed-stash-${stashed.length - 1}/>`;
    }
  );

  const parts = staged.split(/(<[^>]+>)/);
  let skipDepth = 0;
  let skipStack = [];
  const out = [];
  let runParts = [];
  let runPrecededByCloseTag = false;
  let lastTextSeen = "";

  const flushRun = () => {
    if (!runParts.length) return;
    let runHtml = formatEditorialPhrasingRun(runParts, options, runPrecededByCloseTag);
    if (options.punctTrim !== false) {
      const prevOut = out.length ? out[out.length - 1] : "";
      const atBlockStart = out.length === 0 || /^<(?:p|li|dd|dt|td|th|blockquote|h[1-6]|div|figcaption)\b[^>]*>$/i.test(prevOut);
      runHtml = applyPunctTrimHtml(runHtml, { atBlockStart });
    }
    if (options.autospace !== false && (options.direction || "horizontal") === "horizontal") {
      runHtml = applyAutospaceHtml(runHtml);
    }
    out.push(runHtml);
    runParts = [];
    runPrecededByCloseTag = false;
  };

  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx];
    if (!part) continue;
    if (part.startsWith("<")) {
      const info = parseHtmlTagInfo(part);
      if (skipDepth > 0) {
        if (info && !info.isSelfClose) {
          if (!info.isClose && info.name === skipStack[skipStack.length - 1]) {
            skipDepth++;
            skipStack.push(info.name);
          } else if (info.isClose && info.name === skipStack[skipStack.length - 1]) {
            skipDepth--;
            skipStack.pop();
          }
        }
        out.push(part);
        continue;
      }

      if (info && !info.isClose && !info.isSelfClose && HTML_SKIP_CLASS_RE.test(part)) {
        flushRun();
        skipDepth = 1;
        skipStack = [info.name];
        out.push(part);
        continue;
      }

      const isInlinePhrasing =
        info &&
        (info.name === "wbr" || (INLINE_PHRASING_TAGS.has(info.name) && !info.isSelfClose));

      if (isInlinePhrasing) {
        runParts.push(part);
      } else {
        flushRun();
        out.push(part);
      }
    } else {
      if (skipDepth > 0) {
        out.push(part);
        lastTextSeen = part;
        continue;
      }
      if (runParts.length === 0 && out.length > 0 && /^<\/[A-Za-z]/.test(out[out.length - 1])) {
        runPrecededByCloseTag = lastTextSeen ? unescapeHtmlEntities(lastTextSeen) : true;
      }
      runParts.push(part);
      lastTextSeen = part;
    }
  }
  flushRun();

  let res = out.join("");
  for (let i = 0; i < stashed.length; i++) {
    res = res.replace(`<x-ed-stash-${i}/>`, stashed[i]);
  }
  return res;
}

function unescapeHtmlEntities(s) {
  return String(s)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&#(\d+);/g, (m, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    });
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function isolateWaoTokensHtml(htmlSafeSegment, { direction = "horizontal", tcy = true } = {}) {
  // Split out HTML entities (&amp;, &#123;, etc.) first so entity names are never wrapped!
  return htmlSafeSegment
    .split(/(&[A-Za-z0-9#]+;)/g)
    .map((chunk) => {
      if (chunk.startsWith("&") && chunk.endsWith(";")) return chunk;
      return tokenizeWaoSegment(chunk, { direction, tcy })
        .map((tok) => {
          const cls = waoTokenClass(tok);
          return cls ? `<span class="${cls}">${tok.value}</span>` : tok.value;
        })
        .join("");
    })
    .join("");
}

/**
 * Tier 1 (Display / Headline): Full 1-grapheme 3-char optical kerning HTML with Wao isolation and `tcy`.
 * The kerned spans carry the text once (`a11yLayer: "single"`, default); `a11yLayer: "sr-only"` restores the
 * former visually-hidden copy + `aria-hidden` visual layer.
 */
export function formatOpticalHeadingHtml(rawText, options = {}) {
  const text = normalizeJapaneseKana(rawText);
  if (!text) return "";
  const {
    direction = "horizontal",
    fontSizePx = 32,
    fontWeight = 600,
    darkMode = false,
    tone = "neutral",
    fontFamily = "",
    protect = [],
    maxOpticalLength = 180,
    includeSrOnly = true,
    tcy = true,
    preset,
    tracking,
    strength,
    kerningMap,
  } = options;
  const presetDef = getMediumPreset(preset);
  const effStrength = strength !== undefined && strength !== null ? strength : presetDef ? presetDef.heading.strength : undefined;
  const minTailChars = options.minTailChars !== undefined ? options.minTailChars : presetDef ? presetDef.minTailChars : 5;

  const graphemes = splitGraphemes(text);
  if (graphemes.length > maxOpticalLength) {
    return formatEditorialLeadHtml(text, options);
  }

  // Segment into phrase/word groups first so `<wbr>` only lands at valid semantic boundaries!
  const wordSegs = segmentJapaneseWords(text, { protect, minTailChars });
  const nodes = solveOpticalKerning(text, {
    direction,
    fontSizePx,
    fontWeight,
    darkMode,
    tone,
    strength: effStrength,
    fontFamily,
    tcy,
  });

  const preSolved = kerningMap && Array.isArray(kerningMap[text]) && kerningMap[text].length === nodes.length
    ? kerningMap[text]
    : null;
  if (preSolved) {
    for (let i = 0; i < nodes.length; i++) {
      const v = Number(preSolved[i]) || 0;
      nodes[i] = { ...nodes[i], trackingEm: Math.abs(v) >= 0.004 ? Number(v.toFixed(4)) : 0, measured: true };
    }
  }

  // Compute unit indices where `<wbr>` is permitted (aligned to optical units, never splitting Latin tokens!)
  const wbrIndices = computeOpticalWbrIndices(wordSegs, nodes, splitGraphemes);

  const runs = groupOpticalRuns(nodes, wbrIndices, { direction, tcy });
  const pieces = runs.map((r) => {
    if (r.type === "wbr") return "<wbr>";
    if (r.type === "tcy") {
      const st = r.trackingEm ? ` style="--ed-wao-right:${r.trackingEm}em"` : "";
      return `<span class="ed-tcy" data-ed-u${st}>${escapeHtml(r.text)}</span>`;
    }
    if (r.type === "latin") {
      const cls = r.pureLatin ? "ed-latin ed-latin-pure" : r.figure === "long" ? "ed-latin ed-vnum" : "ed-latin";
      const st = r.trackingEm ? ` style="--ed-wao-right:${r.trackingEm}em"` : "";
      return `<span class="${cls}" data-ed-u${st}>${escapeHtml(r.text)}</span>`;
    }
    if (r.type === "caps_phrase") {
      const st = r.trackingEm ? ` style="--ed-wao-right:${r.trackingEm}em"` : "";
      return `<span class="ed-caps-phrase" data-ed-u${st}>${escapeHtml(r.text)}</span>`;
    }
    if (r.type === "caps") {
      const st = r.trackingEm ? ` style="--ed-wao-right:${r.trackingEm}em"` : "";
      if (r.fallbackCaps) {
        const inner = r.fallbackCaps
          .map((c) =>
            c.trackingEm !== 0
              ? `<span style="letter-spacing:${c.trackingEm}em">${escapeHtml(c.char)}</span>`
              : escapeHtml(c.char)
          )
          .join("");
        return `<span class="ed-caps-optical" data-ed-u${st}>${inner}</span>`;
      }
      return `<span class="ed-caps" data-ed-u${st}>${escapeHtml(r.text)}</span>`;
    }
    const esc = escapeHtml(r.char);
    return r.trackingEm !== 0
      ? `<span data-ed-u style="letter-spacing:${r.trackingEm}em">${esc}</span>`
      : `<span data-ed-u>${esc}</span>`;
  });

  if (!includeSrOnly) {
    return pieces.join("");
  }
  // "single" (default): the kerned spans ARE the text — copy, search, translation, reader view and
  // `textContent` see each character exactly once. "sr-only": the former two-layer markup (a visually
  // hidden copy for assistive technology + an `aria-hidden` visual layer), which duplicates the text.
  const a11yLayer = options.a11yLayer === "sr-only" ? "sr-only" : "single";
  const tcyAttr = tcy === false ? ' data-ed-tcy="false"' : "";
  const presetAttr = presetDef ? ` data-ed-preset="${escapeHtml(presetDef.id)}"` : "";
  const strAttr = effStrength !== undefined && effStrength !== null ? ` data-ed-strength="${escapeHtml(String(effStrength))}"` : "";
  const hasTone = tone !== undefined && tone !== null && tone !== "neutral" && tone !== "";
  const toneAttr = hasTone ? ` data-ed-tone="${escapeHtml(String(tone))}"` : "";
  const trackStyle =
    tracking !== undefined && tracking !== null && tracking !== ""
      ? ` style="--ed-tracking:${formatEmValue(resolveTrackingEm(tracking, 0))}"`
      : "";
  const hydAttr = preSolved ? ' data-ed-hydrated="prekern-map"' : "";
  const attrs = `${presetAttr}${tcyAttr}${strAttr}${toneAttr}${hydAttr}${trackStyle}`;
  if (a11yLayer === "single") {
    return `<span class="ed-optical"${attrs}>${pieces.join("")}</span>`;
  }
  return `<span class="ed-optical"${attrs}><span class="ed-sr-only">${escapeHtml(text)}</span><span aria-hidden="true">${pieces.join("")}</span></span>`;
}

/**
 * Tier 2 (Lead Copy): Selective pair-kerning on sparse kana/small-kana unevenness + Wao isolation
 * + morphological `<wbr>` (keeps DOM lightweight while eliminating kana whitespace holes).
 */
export function formatEditorialLeadHtml(text, options = {}) {
  if (!text) return "";
  const { direction = "horizontal", protect = [], minTailChars = 5, tcy = true } = options;
  const useWj = options.joiner === "wj";
  const words = useWj ? toEditorialSegments(text, { protect, minTailChars }) : segmentJapaneseWords(text, { protect, minTailChars });
  const renderedWords = words.map((word) => {
    if (/^\s+$/.test(word)) return word;
    const cleanWord = word.replace(/\u2060/g, "");
    return useWj ? renderLeadWord(word, cleanWord) : glueNativeBreaks(cleanWord, renderLeadWord(word, cleanWord));
  });
  function renderLeadWord(word, cleanWord) {
    const kerned = solveOpticalKerning(cleanWord, { ...options, tcy, fontSizePx: options.fontSizePx || 19 });
    const hasSignificantKanaDelta = kerned.some(
      (k) => ["hiragana", "katakana", "small_kana", "chouon"].includes(k.kind) && Math.abs(k.trackingEm) >= 0.014
    );
    if (!hasSignificantKanaDelta) {
      return isolateWaoTokensHtml(escapeHtml(word), { direction, tcy });
    }
    const runs = groupOpticalRuns(kerned, new Set(), { direction, tcy });
    return runs
      .map((r) => {
        if (r.type === "tcy") return `<span class="ed-tcy">${escapeHtml(r.text)}</span>`;
        if (r.type === "latin") return `<span class="ed-latin">${escapeHtml(r.text)}</span>`;
        if (r.type === "caps_phrase") return `<span class="ed-caps-phrase">${escapeHtml(r.text)}</span>`;
        if (r.type === "caps") return `<span class="ed-caps">${escapeHtml(r.text)}</span>`;
        const esc = escapeHtml(r.char);
        return Math.abs(r.trackingEm) >= 0.014 ? `<span style="letter-spacing:${r.trackingEm}em">${esc}</span>` : esc;
      })
      .join("");
  }

  const out = [];
  for (let i = 0; i < renderedWords.length; i++) {
    if (
      i > 0 &&
      !/^\s+$/.test(renderedWords[i]) &&
      !/^\s+$/.test(renderedWords[i - 1])
    ) {
      out.push("<wbr>");
    }
    out.push(renderedWords[i]);
  }
  return out.join("");
}
