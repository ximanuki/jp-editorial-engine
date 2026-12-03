/**
 * editorial.mjs — Zero-Dependency Japanese Editorial Typesetting Engine for Web (Next.js / Astro / React)
 *
 * Uses standard `Intl.Segmenter("ja", { granularity: "word" })` (built into Node 18+, Edge Runtime,
 * Cloudflare Workers, Bun, Deno, and all modern browsers — 0 KB external dictionary) enhanced with:
 *   1. Prefix forward-gluing (お/ご/再/未/非/不/無/大/小/新/旧/各/同/本/総/全/第/約...)
 *   2. Particle, auxiliary, okurigana, suffix, and punctuation backward-gluing
 *   3. Number + unit / percent / era / date compound protection
 *   4. Unicode UAX #14 Word Joiner (\u2060) injection after closing brackets & percent signs
 *   5. Responsive Sentence-Tail Anti-Widow Lock (`minTailChars`, default 6 on Web) so fluid
 *      mobile-to-desktop viewports NEVER drop 1-to-4 char stubs like "す。" or "ます。" onto a new line.
 */

export const WORD_JOINER = "\u2060";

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
  "だ", "です", "ます", "でした", "ました", "ません", "でしょう", "ましょう",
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
]);

const DEFAULT_PROTECTED = [
  "サプライチェーン", "パートナーシップ", "エレクトロニクス", "インバウンド",
  "レジリエンス", "コンベンション", "デジタルスタンプ", "シャトルバス",
  "SA・PA", "Uターン", "お願い申し上げます。", "まいりたいと存じます。",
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

/**
 * Segment plain Japanese text into editorial minimal word units.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {string[]} [options.protect=[]] Additional proper nouns / phrases to keep indivisible
 * @param {number} [options.minTailChars=4] Minimum core chars on sentence-ending token (set 0 for fixed PDF micro-fitting, 4 for responsive Web)
 * @returns {string[]}
 */
export function segmentJapaneseWords(text, options = {}) {
  if (!text) return [];
  const { protect = [], minTailChars = 4 } = options;

  const terms = Array.from(new Set([...DEFAULT_PROTECTED, ...protect])).filter(Boolean);
  terms.sort((a, b) => b.length - a.length);
  const escaped = terms.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const protRe = escaped.length ? new RegExp(`(${escaped.join("|")})`, "g") : null;

  const rawChunks = protRe ? text.split(protRe) : [text];
  const rawTokens = [];

  for (const chunk of rawChunks) {
    if (!chunk) continue;
    if (protRe && terms.includes(chunk)) {
      rawTokens.push({ s: chunk, wordLike: true, protected: true });
      continue;
    }
    const subParts = chunk.split(/(・|／|：|\s+)/);
    for (const sp of subParts) {
      if (!sp) continue;
      if (/^\s+$/.test(sp) || sp === "・" || sp === "／" || sp === "：") {
        rawTokens.push({ s: sp, wordLike: false, protected: false });
        continue;
      }
      if (_SEGMENTER) {
        for (const seg of _SEGMENTER.segment(sp)) {
          rawTokens.push({ s: seg.segment, wordLike: Boolean(seg.isWordLike), protected: false });
        }
      } else {
        rawTokens.push({ s: sp, wordLike: true, protected: false });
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
        prev.s += surf;
        continue;
      }
      if (
        /[0-9A-Za-z.,:=\-]$/.test(ps) &&
        /^[0-9A-Za-z.,:=\-%％万円億兆人名件店舗社回年ヶカ月日車線倍割歳号丁目番地]+$/.test(surf)
      ) {
        prev.s += surf;
        prev.wordLike = true;
        continue;
      }
      if (
        /(?:令和|昭和|平成|第|約|n=|p\.|〒|国道|県道|TEL：|\d+年|\d+月|\d+丁目)$/.test(ps) &&
        /^[0-9０-９]/.test(surf)
      ) {
        prev.s += surf;
        prev.wordLike = true;
        continue;
      }
      if (
        /[0-9０-９](?:年|月|カ|ヶ|丁)?$/.test(ps) &&
        /^(?:年度|年|月|日|カ年|ヶ月|カ月|時間|分|秒|万|億|兆|円|％|%|人|名|件|店|店舗|回|台|車線|km|m|kg|g|超|規模|強|弱|余|号|目)$/.test(surf)
      ) {
        prev.s += surf;
        prev.wordLike = true;
        continue;
      }
      if (KATAKANA_ONLY_RE.test(ps.slice(-1)) && KATAKANA_ONLY_RE.test(surf)) {
        prev.s += surf;
        continue;
      }
    }
    m1.push({ ...item });
  }

  // Pass 2: Merge prefixes (お/ご/再/未/大/不...) forward
  const m2 = [];
  for (let i = 0; i < m1.length; i++) {
    const cur = m1[i];
    if (
      i + 1 < m1.length &&
      !cur.protected &&
      PREFIX_SET.has(cur.s) &&
      !/^\s+$/.test(m1[i + 1].s) &&
      !CLOSE_BR_RE.test(m1[i + 1].s) &&
      !OPEN_BR_RE.test(m1[i + 1].s)
    ) {
      m1[i + 1].s = cur.s + m1[i + 1].s;
      continue;
    }
    m2.push(cur);
  }

  // Pass 3: Attach opening brackets forward
  const m3 = [];
  for (let i = 0; i < m2.length; i++) {
    const cur = m2[i];
    if (OPEN_BR_RE.test(cur.s) && i + 1 < m2.length && !/^\s+$/.test(m2[i + 1].s)) {
      m2[i + 1].s = cur.s + m2[i + 1].s;
      continue;
    }
    m3.push(cur);
  }

  // Pass 4: Attach closing punctuation, suffixes, particles, auxiliaries, and okurigana backward
  const m4 = [];
  for (const cur of m3) {
    const surf = cur.s;
    if (m4.length > 0 && !/^\s+$/.test(surf) && !/^\s+$/.test(m4[m4.length - 1].s)) {
      const prev = m4[m4.length - 1];
      const ps = prev.s;
      let attachBack = false;

      if (CLOSE_BR_RE.test(surf)) {
        attachBack = true;
      } else if (BACKWARD_GRAMMAR_SET.has(surf)) {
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
        // Short polite verb/auxiliary chains (e.g. 申し + 上げ -> 申し上げ)
        (ps.endsWith("申し") && surf.startsWith("上げ")) ||
        (ps.endsWith("寄せ") && surf.startsWith("られ"))
      ) {
        attachBack = true;
      }

      if (attachBack) {
        prev.s += surf;
        continue;
      }
    }
    m4.push(cur);
  }

  // Pass 5 (Responsive Web Anti-Widow Lock):
  // Ensure sentence-ending tokens (ending with 。！？) have at least `minTailChars` core characters
  // so fluid viewports never leave a 1-to-4 char stub ("す。", "ます。", "です。") alone on the last line.
  if (minTailChars > 0 && m4.length >= 2) {
    const m5 = [];
    for (const cur of m4) {
      m5.push(cur);
      while (
        m5.length >= 2 &&
        /[。！？!?][」』）】)]*$/.test(m5[m5.length - 1].s) &&
        coreLength(m5[m5.length - 1].s) < minTailChars &&
        !/^\s+$/.test(m5[m5.length - 2].s) &&
        coreLength(m5[m5.length - 2].s) + coreLength(m5[m5.length - 1].s) <= 11
      ) {
        const tail = m5.pop();
        m5[m5.length - 1].s += tail.s;
      }
    }
    return m5.map((x) => x.s);
  }

  return m4.map((x) => x.s);
}

/**
 * Return protected token chunks ready to be joined by `<wbr>` (or rendered as React `<Fragment>` + `<wbr />`).
 */
export function toEditorialSegments(text, options = {}) {
  const words = segmentJapaneseWords(text, options);
  return words.map((w) => (/^\s+$/.test(w) ? w : protectInternalBreaks(w)));
}

/**
 * Transform an HTML fragment or document by inserting `<wbr>` at valid morphological word boundaries
 * and `\u2060` Word Joiners inside indivisible tokens (preserving `<svg>`, `<pre>`, `<code>`, `<style>`, `<script>`).
 */
export function formatEditorialHtml(htmlStr, options = {}) {
  if (!htmlStr) return "";
  const stashed = [];
  const staged = htmlStr.replace(
    /<(svg|pre|code|style|script|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi,
    (match) => {
      stashed.push(match);
      return `<x-ed-stash-${stashed.length - 1}/>`;
    }
  );

  const parts = staged.split(/(<[^>]+>)/);
  let skipDepth = 0;
  const out = [];

  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx];
    if (part.startsWith("<")) {
      if (/class=["'][^"']*\b(?:nowrap|ed-nowrap|prop-badge)\b/.test(part)) {
        skipDepth++;
      } else if (part === "</span>" && skipDepth > 0) {
        skipDepth--;
      }
      out.push(part);
    } else {
      if (skipDepth > 0 || !part || /^\s+$/.test(part)) {
        out.push(part);
        continue;
      }
      const wsMatch = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
      const lead = wsMatch ? wsMatch[1] : "";
      const body = wsMatch ? wsMatch[2] : part;
      const trail = wsMatch ? wsMatch[3] : "";
      if (!body) {
        out.push(part);
        continue;
      }
      const segs = toEditorialSegments(body, options);
      const buf = [];
      for (const seg of segs) {
        if (/^\s+$/.test(seg)) {
          buf.push(seg);
        } else {
          if (buf.length > 0 && !/^\s+$/.test(buf[buf.length - 1])) {
            buf.push("<wbr>");
          }
          buf.push(seg);
        }
      }
      let joined = buf.join("");
      if (idx >= 2 && parts[idx - 1].startsWith("</") && /^[はがをにでとのへやも、。）」』】]/.test(body)) {
        joined = WORD_JOINER + joined;
      }
      out.push(`${lead}${joined}${trail}`);
    }
  }

  let res = out.join("");
  for (let i = 0; i < stashed.length; i++) {
    res = res.replace(`<x-ed-stash-${i}/>`, stashed[i]);
  }
  return res;
}
