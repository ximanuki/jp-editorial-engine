import test from "node:test";
import assert from "node:assert/strict";
import { formatEditorialHtml, formatEditorialLeadHtml, formatOpticalHeadingHtml } from "../web/editorial.mjs";
import * as levels from "../web/core/break-levels.mjs";
import { solveBreaksWithinAllowance } from "../web/core/hakogumi-fit.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";

let React = null;
let server = null;
let react = null;
try {
  React = (await import("react")).default;
  server = await import("react-dom/server");
  react = await import("../web/react.mjs");
} catch {
  // react is an optional peer dependency
}

const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
/** The text with a `¦` at every link fold. */
const folds = (html) => plain(html.replaceAll("<wbr data-ed-link>", "¦"));

const FOLDED = [
  "資料は https://example.¦com/files/2026/annual-report.¦pdf で配っています。",
  "お問い合わせは info@example-clinic.¦jp へ、お名前を書いてお送りください。",
  "寄付は https://donate.¦example.¦org/campaigns/winter-2026?ref=¦letter から受け付けます。",
  "検索は https://shop.¦example.¦com/items?category=¦stationery&¦sort=¦price を開きます。",
  "設定は ~/Library/Application_¦Support/example/config.¦json にあります。",
  "最新の情報は @example_¦matsumoto と @example.¦matsumoto でお知らせします。",
  "一式は「data_¦set_¦final_¦v2.¦csv」から。",
  // The point of a number, and marks with one letter beside them, are left alone
  "見るのは https://example.¦com/a.b/c_d?x=1&yy=¦22 です。",
  "控えは https://192.168.10.24/backup.¦tar.¦gz に。",
];
const WHOLE = [
  "Next.js と example.com と v3.1.0 を比べる。",
  "番号は 192.168.0.1 と 192.168.100.200 と 1234.5678.9012.3456 です。",
  "記録は 2026-12-25.log に残ります。",
  "Mr.Smith と R&D と A_B のこと。",
  "It ends here. Then a new sentence begins, and so on.",
];

test("link folds: after the marks of a long URL, address, path, file or account name, and nowhere else", () => {
  for (const direction of ["horizontal", "vertical"]) {
    for (const want of [...FOLDED, ...WHOLE]) {
      const s = want.replaceAll("¦", "");
      for (const [name, html] of [["body", formatEditorialHtml(s.replace(/&/g, "&amp;"), { direction })], ["lead", formatEditorialLeadHtml(s, { direction })]]) {
        assert.equal(folds(html), want, `${name} ${direction}`);
      }
    }
  }
});

test("link folds: 16 characters from the first to the last, whatever boxes and tags the name is cut into", () => {
  assert.equal(levels.LINK_MIN_CHARS, 16);
  assert.deepEqual(levels.findLinkBreakOffsets("abcdef.example.jp"), [7, 15]);
  assert.deepEqual(levels.findLinkBreakOffsets("abcde.example.jp"), [6, 14]);
  assert.deepEqual(levels.findLinkBreakOffsets("abcd.example.jp。"), []);
  // The full stop of the sentence does not count
  assert.deepEqual(levels.findLinkBreakOffsets("abcd.example.jp. Next"), []);
  assert.equal(folds(formatEditorialHtml('見る <a href="#">https://docs.</a><b>example</b>.co.jp から')), "見る https://docs.¦example.¦co.¦jp から");
  // Behind the tag that ends at the mark, as a `<wbr>` stands
  assert.ok(formatEditorialHtml('見る <a href="#">https://docs.</a><b>example</b>.co.jp から').includes("</a><wbr data-ed-link><b>"));
});

test("link folds: never inside a box that is held on one line, but right behind it", () => {
  for (const s of [...FOLDED.map((x) => x.replaceAll("¦", "")), "型は foo-bar_baz-qux.tar.gz です。", "2026-12-25_report_final.csv を15台"]) {
    for (const html of [formatEditorialHtml(s), formatEditorialLeadHtml(s), formatEditorialHtml(s, { direction: "vertical" })]) {
      const open = [];
      for (const part of html.split(/(<[^>]+>)/)) {
        if (/^<span/.test(part)) open.push(/data-ed-(?:glue|keep)/.test(part));
        else if (part === "</span>") open.pop();
        else if (part === "<wbr data-ed-link>") assert.ok(!open.includes(true), html);
      }
    }
  }
  assert.ok(formatEditorialHtml("お問い合わせは info@example-clinic.jp へ").includes("example-clinic.</span><wbr data-ed-link>jp"));
});

test("link folds: code and headings keep theirs out, and options leave them out", () => {
  const url = "https://docs.example.co.jp/guide_book.html";
  for (const tag of ["code", "kbd", "samp", "pre"]) {
    assert.ok(!formatEditorialHtml(`<p>本文は <${tag}>${url}</${tag}> です。</p>`).includes("data-ed-link"), tag);
    if (server) {
      const el = React.createElement(react.EditorialText, null, "本文は ", React.createElement(tag, null, url), " です。");
      assert.ok(!server.renderToStaticMarkup(el).includes("data-ed-link"), `${tag} in React`);
    }
  }
  for (let n = 1; n <= 6; n++) assert.ok(!formatEditorialHtml(`<h${n}>一覧 ${url}</h${n}>`).includes("data-ed-link"));
  assert.ok(formatEditorialHtml(`<h2>一覧 ${url}</h2><p>本文 ${url}</p>`).includes("data-ed-link"));
  assert.ok(!formatOpticalHeadingHtml(`一覧 ${url} ${"長い見出し".repeat(40)}`).includes("data-ed-link"));
  for (const options of [{ linkBreaks: false }, { joiner: "wj" }]) {
    assert.ok(!formatEditorialHtml(`本文 ${url}`, options).includes("data-ed-link"));
    assert.ok(!formatEditorialLeadHtml(`本文 ${url}`, options).includes("data-ed-link"));
  }
});

test("link folds: HTML, React and rehype put them in the same places, and a second pass changes nothing", () => {
  const esc = (s) => s.replace(/&/g, "&amp;");
  const hast = (node) => {
    if (node.type === "text") return node.value;
    if (node.tagName === "wbr") return "dataEdLink" in node.properties ? "<wbr data-ed-link>" : "";
    return (node.children || []).map(hast).join("");
  };
  const link = (s, a, b) => [s.slice(0, a), s.slice(a, b), s.slice(b)];
  for (const direction of ["horizontal", "vertical"]) {
    for (const want of [...FOLDED, ...WHOLE]) {
      const s = want.replaceAll("¦", "");
      const html = formatEditorialHtml(`<p>${esc(s)}</p>`, { direction });
      assert.equal(formatEditorialHtml(html, { direction }), html);
      assert.equal(plain(html), s, "the text is the source text");
      const tree = { type: "root", children: [{ type: "element", tagName: "p", properties: {}, children: [{ type: "text", value: s }] }] };
      rehypeEditorial({ direction })(tree);
      assert.equal(folds(html), want);
      assert.equal(folds(hast(tree)), want, "rehype");
      if (!server) continue;
      const of = (el) => folds(server.renderToStaticMarkup(el).replace(/<wbr data-ed-link=""\/?>/g, "<wbr data-ed-link>"));
      const vertical = direction === "vertical";
      const [x, y, z] = link(s, s.search(/[A-Za-z0-9~@]/), s.search(/[A-Za-z0-9~@]/) + 9);
      const inline = [x, React.createElement("em", { key: 1 }, y), z];
      for (const [name, el] of [
        ["nodes", React.createElement("p", null, react.renderEditorialNodes(s, { direction }))],
        ["text", React.createElement(react.EditorialText, { vertical }, s)],
        ["lead", React.createElement(react.EditorialLead, { vertical }, s)],
        ["text across a tag", React.createElement(react.EditorialText, { vertical }, ...inline)],
        ["lead across a tag", React.createElement(react.EditorialLead, { vertical }, ...inline)],
      ]) assert.equal(of(el), want, name);
      for (const el of [
        React.createElement(react.EditorialText, { linkBreaks: false }, ...inline),
        React.createElement(react.EditorialLead, { linkBreaks: false }, s),
        React.createElement(react.EditorialHeading, { optical: false }, s),
        React.createElement(react.EditorialText, { as: "h3" }, s),
      ]) assert.ok(!server.renderToStaticMarkup(el).includes("data-ed-link"));
    }
  }
  const h4 = { type: "root", children: [{ type: "element", tagName: "h4", properties: {}, children: [{ type: "text", value: FOLDED[0].replaceAll("¦", "") }] }] };
  rehypeEditorial({})(h4);
  assert.ok(!JSON.stringify(h4).includes("dataEdLink"));
});

test("link folds: a plan breaks at a space or a `/` where that is about as good", () => {
  // Two ways to set the same two lines; the first line is one em shorter without the fold
  const seg = (startEm, endEm, extra = {}) => ({ startPx: startEm * 10, endPx: endEm * 10, coreLen: 9, units: 10, seams: 0, spaces: 0, firstUnit: true, lastUnit: true, ...extra });
  const plan = (free) => solveBreaksWithinAllowance([seg(0, 19.9 - free), seg(19.9 - free, 19.9, { units: 0, linkAfter: true }), seg(19.9, 30)], { targetLines: 2, contentDimPx: 200, fontSizePx: 10, safetyMarginPx: 0, allowanceEm: 0.3 }).breaks;
  assert.deepEqual(plan(1), [0], "a line open by 0.12em is as good");
  assert.deepEqual(plan(2.4), [1], "0.28em is not");
});
