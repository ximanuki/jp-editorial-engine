import test from "node:test";
import assert from "node:assert/strict";
import { checkWordGlue, mergeWordGlueTokens } from "../web/core/word-glue.mjs";
import { segmentJapaneseWords, formatEditorialHtml } from "../web/editorial.mjs";

// Boundaries inside one word: never a line-break opportunity.
const GLUED = [
  ["「お問い合わせくだ", "さい」を、", "okurigana"],
  ["細か", "く", "okurigana"],
  ["確か", "め", "okurigana"],
  ["置か", "ず、", "okurigana"],
  ["意識せ", "ずに", "okurigana"],
  ["読み", "やすさと", "okurigana"],
  ["置き", "換えます。", "compound-verb"],
  ["折り", "返さず、", "compound-verb"],
  ["目", "につくのは", "kanji-kana"],
  ["十数行", "にわたって", "kanji-kana"],
  ["測って", "います。", "te-form"],
  ["確かめ", "ています。", "te-form"],
  ["入って", "いけます。", "te-form"],
  ["入ってい", "けます。", "te-form"],
  ["換え", "ました。", "okurigana"],
  ["kintone", "とも", "latin-particle"],
  ["v1.2.5", "では、", "latin-particle"],
];
// Real boundaries between words: must stay breakable.
const BREAKABLE = [
  ["とも", "つながり、"],
  ["知らない", "うちに"],
  ["画面で", "長い"],
  ["一瞬で", "文章を"],
  ["四角い", "面として"],
  ["行頭に", "置かず、"],
  ["左右", "されます。"], // サ変 noun | する-auxiliary: the segmenter's intended break (ADV-4)
  ["持続可能性", "について"], // long head + compound particle
  ["初期", "費用は"],
  ["揃え、", "本文を"],
  ["Allo", "（Interを"],
];

test("word glue: boundaries inside a word are closed", () => {
  for (const [a, b, rule] of GLUED) {
    const r = checkWordGlue(a, b);
    assert.equal(r.glue, true, `${a}|${b} should be glued`);
    assert.equal(r.rule, rule, `${a}|${b} rule`);
  }
});

test("word glue: boundaries between words stay open", () => {
  for (const [a, b] of BREAKABLE) assert.equal(checkWordGlue(a, b).glue, false, `${a}|${b} should stay breakable`);
});

test("word glue: merge is idempotent", () => {
  const toks = ["お問い合わせ", "くだ", "さい", "」を、", "置き", "換えます。"];
  const once = mergeWordGlueTokens(toks);
  assert.deepEqual(mergeWordGlueTokens(once), once);
});

// Sentences from the LINE Seed JP × Allo specimen, where ICU's dictionary cut words apart.
const SPECIMEN = [
  ["XBRは、問い合わせフォームの「お問い合わせください」を、その場で金額が出るQuote Simulatorに置き換えます。導入は最短2週間、初期費用は30万円から。", ["ください", "置き換えます", "2週間", "30万円"]],
  ["数字の読みやすさと丸み（ROND軸）を細かく選べるからです。v1.2.5では、等幅数字も使えます。", ["読みやすさ", "細かく", "v1.2.5では"]],
  ["箱組みは、行頭に置かず、語の途中でも折り返さず、ひとかたまりのまま保ちます。", ["箱組み", "置かず", "折り返さず"]],
  ["私たちは知らないうちに視線の速さを測っています。読む人は意識せずに内容へ入っていけます。", ["測っています", "意識せずに", "入っていけます"]],
  ["私たちは知らないうちに視線の速さを測っています。読む人は文字の並びを意識せずに内容へ入っていけます。この見本では、縦に組んだときの収まりも確かめています。", ["入っていけます", "確かめています"]],
  ["AlloとLINE Seed JPを縦に組んだときの収まりも確かめています。まず目につくのは大きさです。", ["確かめています", "目につく"]],
];

test("segmenter: no break opportunity inside the specimen's words", () => {
  for (const [text, words] of SPECIMEN) {
    const toks = segmentJapaneseWords(text, { protect: ["Quote Simulator", "LINE Seed JP"] });
    let off = 0;
    const bounds = new Set();
    for (const t of toks) { off += t.length; bounds.add(off); }
    for (const w of words) {
      const at = text.indexOf(w);
      assert.ok(at >= 0, w);
      for (let i = at + 1; i < at + w.length; i++) {
        assert.ok(!bounds.has(i), `break opportunity inside 「${w}」: ${toks.join("|")}`);
      }
    }
  }
});

test("segmenter: the words still break between themselves", () => {
  const toks = segmentJapaneseWords("私たちは知らないうちに視線の速さを測っています。");
  assert.ok(toks.length >= 5, toks.join("|"));
  const html = formatEditorialHtml("お問い合わせください");
  assert.ok(!/くだ<wbr>さい/.test(html), html);
});
