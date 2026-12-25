/**
 * web/core/word-glue.mjs — keep a word (and its okurigana / inflection) on one line.
 *
 * `Intl.Segmenter("ja", { granularity: "word" })` follows ICU's dictionary, which cuts inside inflected words:
 * `くだ|さい`, `細か|く`, `確か|め|てい|ます`, `置|き|換え|ます`, `意識|せ|ず|に`, `読み|やす|さ`. The engine turns every
 * token boundary into a `<wbr>`, so each of those cuts became a place where a line could break in the middle of a
 * word (`お問い合わせくだ／さい」を`, `置き／換えます`). This module decides, for two neighbouring tokens, whether
 * the boundary between them sits inside one word or one 文節-tight chain and must not be a line-break opportunity.
 *
 * Rules (each one is a boundary the reader never expects a line to break at):
 *   - `okurigana`     kanji stem + its inflection tail: `細か|く`, `確か|め`, `置か|ず`, `意識せ|ずに`, `くだ|さい`, `読み|やすさ`
 *   - `compound-verb` 連用形 + verb: `置き|換えます`, `折り|返さ`
 *   - `kanji-kana`    a kanji followed by hiragana is okurigana or a particle: `目|につく`, `十数行|にわたって`
 *                     (long heads keep the compound-particle break the segmenter already allows: `持続可能性|について`)
 *   - `te-form`       verb in て/で + auxiliary: `測って|います`, `確かめ|ています`, `入って|いけます`
 *   - `latin-particle` Latin word or version + particle: `kintone|とも`, `v1.2.5|では`
 *
 * Pure string logic shared by the web renderers (and through `scripts/segment_html.mjs`, the PDF pipeline).
 */

const KANJI = "\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff々〆";
const HIRA = "\\u3041-\\u3096";
const INVISIBLE_RE = /[\u2060\u200b\u00ad\ufeff]/g;
const LEAD_STRIP_RE = /^[\s「『（【〔〈《［｛(["“‘]+/;
const TRAIL_STRIP_RE = /[\s。、．，・：；！？!?）」』】〕〉》］｝)\]"”’.,:;]+$/;

const KANJI_END_RE = new RegExp(`[${KANJI}]$`);
const HIRA_START_RE = new RegExp(`^[${HIRA}]`);
const HIRA_RUN_RE = new RegExp(`^[${HIRA}ー]+`);
/** A kanji stem with 1–3 kana of okurigana at the end of a token: `細か`, `確か`, `意識せ`, `置か`, `読み`. */
const STEM_END_RE = new RegExp(`[${KANJI}][${HIRA}]{1,3}$`);
/** A whole token that is a 連用形 verb stem: `置き`, `折り`, `取り`, `見せ`, `組み`. */
const RENYOU_TOKEN_RE = new RegExp(`^[${KANJI}]{1,2}[きぎしじちぢひびぴみりけげせぜべぺめれ]$`);
const VERB_HEAD_RE = new RegExp(`^[${KANJI}]{1,2}[${HIRA}]`);
const LATIN_END_RE = /[A-Za-z0-9]$/;

/** Inflection tails that only ever continue the word before them (followed, at most, by one particle). */
const OKURIGANA_TAIL_RE = new RegExp(
  `^(?:ず|ずに|ずと|ぬ|く|くて|くない|くなる|くなった|かった|かろう|け|けれ|め|める|めた|めて|さ|さい|やす[いさくかけ]|にく[いさくかけ]|づら[いさくかけ]|がた[いさく]|そう|すぎる|すぎ)` +
    `(?:[はがをにでとのへやもかね]|から|まで|より|だけ|ほど)?$`
);
/** Auxiliary verbs after a て/で form: `います`, `いける`, `おく`, `しまう`, `みる`, `ある`, `くる`, `いく`. */
const TE_AUX_RE = new RegExp(
  "^(?:い|いる|いた|いて|います|いました|いません|いない|いけ|いける|いけます|いく|いき|いった|おく|おき|おいた|おいて|おり|おります|" +
    "しまう|しまった|しまいます|みる|みた|みて|みます|ある|あり|あります|あった|くる|きた|きます|くれ|くれる|くれた)" +
    "(?:[はがをにでとのへやもかね]|から|まで|ので|のに)?$"
);
/** A token that opens with the て/で of a て-form followed by an auxiliary: `ています`, `ておく`, `でいる`. */
const TE_LEAD_RE = /^[てで](?:い|お|しま|み|あ|く|き)/;
/** Compound particles that the segmenter deliberately leaves breakable after a long head (`持続可能性|について`). */
const LONG_HEAD_PARTICLE_RE = /^(?:ながら|ばかり|くらい|ぐらい|として|とともに|によって|における|について|に関して|に対して|において|にとって|をめぐる|を通じて)/;
/** The する-auxiliary chunk after a サ変 noun: `される`, `させて`, `します`, `する`. */
const SURU_AUX_RE = /^(?:さ(?:れ|せ)|し(?:た|て|ます|まし|ない|なが)|する|すれ|せず|せよ)/;
/** Short particles a Latin word takes without a break: `kintoneとも`, `v1.2.5では`, `Slackや`. */
const LATIN_PARTICLE_RE = /^(?:は|が|を|に|で|と|の|へ|や|も|か|とも|では|には|にも|でも|とは|から|まで|より|など|だけ|って|です|でした|だ|な|する|した|して|される|され)(?![\u3041-\u3096])/;

function core(s) {
  return String(s || "").replace(INVISIBLE_RE, "").replace(LEAD_STRIP_RE, "").replace(TRAIL_STRIP_RE, "");
}
function coreLen(s) {
  return Array.from(core(s)).length;
}

/**
 * Is the boundary between token `before` and token `after` inside one word (or one tight 文節 chain)?
 * Only the touching ends of the two tokens matter, so the check is O(1) and idempotent.
 *
 * @param {string} before
 * @param {string} after
 * @param {{ maxTightChars?: number }} [opts] `maxTightChars` (default 14) caps how long a token may grow through
 *        the looser chains (`kanji-kana`, `te-form`, `latin-particle`); a word-internal cut is always closed.
 * @returns {{ glue: boolean, rule?: string }}
 */
export function checkWordGlue(before, after, opts = {}) {
  const maxTight = Number.isFinite(opts.maxTightChars) ? opts.maxTightChars : 14;
  const a = String(before || "").replace(INVISIBLE_RE, "");
  const b = String(after || "").replace(INVISIBLE_RE, "");
  if (!a || !b) return { glue: false };
  // A space, a punctuation mark or a bracket at the boundary is a legitimate break point.
  if (/[\s。、．，！？!?）」』】〕〉》］｝)\]]$/.test(a) || /^[\s「『（【〔〈《［｛(\[]/.test(b)) return { glue: false };
  const run = (b.match(HIRA_RUN_RE) || [""])[0];
  const fits = coreLen(a) + coreLen(b) <= maxTight;

  if (run) {
    // くだ|さい, な|さい: the imperative of ください / なさい
    if (/(?:くだ|な)$/.test(a) && /^さい/.test(run)) return { glue: true, rule: "okurigana" };
    if (STEM_END_RE.test(a) && OKURIGANA_TAIL_RE.test(run)) return { glue: true, rule: "okurigana" };
    if (/[てで]$/.test(a) && TE_AUX_RE.test(run) && fits) return { glue: true, rule: "te-form" };
    // the auxiliary itself cut by the dictionary: `入ってい|けます`, `測ってい|ます`
    if (/[てで](?:い|お|しま|み|あ|く)$/.test(a) && fits) return { glue: true, rule: "te-form" };
    // a polite ending never starts a word: `いけ|ます`, `換え|ました`
    if (/^(?:ます|ました|ません|ましょう|まして)/.test(run) && new RegExp(`[${KANJI}${HIRA}]$`).test(a)) return { glue: true, rule: "okurigana" };
    if (new RegExp(`[${KANJI}][${HIRA}]*$`).test(a) && /[\u3041-\u3096]$/.test(a) && TE_LEAD_RE.test(run) && fits) {
      return { glue: true, rule: "te-form" };
    }
    if (KANJI_END_RE.test(a)) {
      const longHead = coreLen(a) >= 6 || (coreLen(a) >= 4 && LONG_HEAD_PARTICLE_RE.test(run));
      // A サ変 noun keeps the break before its する-auxiliary chunk that the segmenter opens on purpose (`左右|されます`).
      const suruChunk = coreLen(a) >= 2 && SURU_AUX_RE.test(run);
      if (!longHead && !suruChunk && fits) return { glue: true, rule: "kanji-kana" };
    }
    if (LATIN_END_RE.test(a) && LATIN_PARTICLE_RE.test(run) && fits) return { glue: true, rule: "latin-particle" };
  }
  if (RENYOU_TOKEN_RE.test(core(a)) && core(a) === a && VERB_HEAD_RE.test(b)) return { glue: true, rule: "compound-verb" };
  return { glue: false };
}

export function isWordGlued(before, after, opts) {
  return checkWordGlue(before, after, opts).glue;
}

/**
 * Merge neighbouring tokens whose boundary falls inside a word. Whitespace tokens are kept as-is. Idempotent.
 * @param {string[]} tokens
 * @param {{ maxTightChars?: number }} [opts]
 * @returns {string[]}
 */
export function mergeWordGlueTokens(tokens, opts) {
  const out = [];
  for (const tok of tokens) {
    if (!tok) continue;
    const prev = out.length ? out[out.length - 1] : null;
    if (prev !== null && !/^\s+$/.test(prev) && !/^\s+$/.test(tok) && isWordGlued(prev, tok, opts)) {
      out[out.length - 1] = prev + tok;
      continue;
    }
    out.push(tok);
  }
  return out;
}
