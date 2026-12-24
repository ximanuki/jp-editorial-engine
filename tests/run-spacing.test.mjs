import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { formatEditorialHtml } from "../web/editorial.mjs";
import rehypeEditorial from "../web/rehype-editorial.mjs";

let React = null;
let server = null;
try {
  React = (await import("react")).default;
  server = await import("react-dom/server");
} catch {
  // react is an optional peer dependency
}

const FIX = JSON.parse(fs.readFileSync(new URL("./fixtures/kinsoku-cases.json", import.meta.url), "utf8"));
const count = (s, re) => (s.match(re) || []).length;

const text = (value) => ({ type: "text", value });
const el = (tagName, children, properties = {}) => ({ type: "element", tagName, properties, children });
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Minimal hast-util-to-html, in the attribute order and spelling the engine's own HTML uses. */
function toHtml(node) {
  if (node.type === "text") return escape(node.value);
  const inner = (node.children || []).map(toHtml).join("");
  if (node.type === "root") return inner;
  const attrs = Object.entries(node.properties || {})
    .map(([k, v]) => {
      const name = k === "className" ? "class" : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      return v === "" ? ` ${name}` : ` ${name}="${Array.isArray(v) ? v.join(" ") : v}"`;
    })
    .join("");
  return node.tagName === "wbr" ? `<wbr${attrs}>` : `<${node.tagName}${attrs}>${inner}</${node.tagName}>`;
}
const viaRehype = (tree, options = {}) => {
  rehypeEditorial({ addClasses: false, ...options })(tree);
  return toHtml(tree);
};
/** The marks alone, in reading order: comparable between renderers that place their `<wbr>` differently. */
const marks = (html) =>
  [...html.matchAll(/<span class="([^"]*\b(?:ed-pt|ed-as-[se])\b[^"]*)"[^>]*>([^<]*)/g)].map((m) => `${m[1]}:${m[2]}`);

test("run spacing: rehype gives the same marks as formatEditorialHtml, option by option", () => {
  const samples = [
    ...FIX.segments.map((c) => c.text),
    "「ここ」「そこ」は12,800円でClaude Codeを使う。",
    "言った。「待って」と、（「注」）AIの第7章。",
  ];
  for (const s of samples) {
    for (const options of [{}, { punctTrim: false }, { autospace: false }, { joiner: "wj" }, { direction: "vertical" }]) {
      const got = viaRehype({ type: "root", children: [el("p", [text(s)])] }, options);
      assert.equal(got, formatEditorialHtml(`<p>${escape(s)}</p>`, options), JSON.stringify(options));
    }
  }
});

test("run spacing: rehype marks run through inline elements and stop at code, like formatEditorialHtml", () => {
  const cases = [
    [[text("前は「"), el("strong", [text("ここ」")]), text("「そこ」で"), el("a", [text("12")], { href: "x" }), text("円")],
      '前は「<strong>ここ」</strong>「そこ」で<a href="x">12</a>円'],
    [[el("strong", [text("「強調"), el("code", [text("a b")]), text("」。")]), text("後の（「注」）")],
      "<strong>「強調<code>a b</code>」。</strong>後の（「注」）"],
    [[text("読む"), el("ruby", [text("本"), el("rt", [text("ほん")])]), text("は3冊。")], "読む<ruby>本<rt>ほん</rt></ruby>は3冊。"],
  ];
  for (const [children, html] of cases) {
    const got = viaRehype({ type: "root", children: [el("p", children)] });
    assert.deepEqual(marks(got), marks(formatEditorialHtml(`<p>${html}</p>`)), got);
    assert.ok(marks(got).length, got);
  }
});

test("run spacing: rehype marks list items, cells and h4 once, and a second pass adds nothing", () => {
  const li = el("li", [el("p", [text("「甲」「乙」は12円")])]);
  const tree = { type: "root", children: [el("ul", [li]), el("h4", [text("第7章「始」「終」")])] };
  rehypeEditorial({})(tree);
  const once = toHtml(tree);
  assert.equal(count(once, /data-ed-pt/g), 3, once);
  assert.ok(!/data-ed-(?:pt|as)>(?:<span[^>]*data-ed-(?:pt|as))/.test(once), once);
  rehypeEditorial({})(tree);
  assert.equal(count(toHtml(tree), /data-ed-(?:pt|as)/g), count(once, /data-ed-(?:pt|as)/g));
});

test("run spacing: React options never reach the DOM and take effect", { skip: !React }, async () => {
  const { EditorialText, EditorialLead, EditorialHeading } = await import("../web/react.mjs");
  const h = React.createElement;
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  try {
    const options = { joiner: "wj", punctTrim: false, autospace: false };
    for (const C of [EditorialText, EditorialLead, EditorialHeading]) {
      for (const kids of [["「ここ」「そこ」は12円"], ["「ここ」は", h("strong", { key: 1 }, "「そこ」"), "と12円"]]) {
        for (const extra of [{}, { optical: false }]) {
          if (extra.optical === false && C !== EditorialHeading) continue;
          const html = server.renderToStaticMarkup(h(C, { ...options, ...extra }, ...kids));
          assert.ok(!/ (?:joiner|puncttrim|autospace)=/i.test(html), html);
          assert.equal(marks(html).length, 0, html);
        }
      }
    }
    const s = "「ここ」「そこ」は12円";
    assert.equal(
      EditorialText({ ...options, children: s }).props.dangerouslySetInnerHTML.__html,
      formatEditorialHtml(s, options)
    );
    assert.ok(server.renderToStaticMarkup(h(EditorialLead, { joiner: "wj" }, "詳細は「ここ」を見る")).includes("\u2060"));
  } finally {
    console.error = original;
  }
  assert.deepEqual(errors, [], "React must not warn about unknown props or missing keys");
});

test("run spacing: React paragraphs that hold elements get the same marks as the HTML", { skip: !React }, async () => {
  const { EditorialText, EditorialHeading, renderEditorialNodes } = await import("../web/react.mjs");
  const h = React.createElement;
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  const Link = ({ href, children }) => h("a", { href }, children);
  try {
    const render = (C, props, ...kids) => server.renderToStaticMarkup(h(C, props, ...kids));
    const mixed = render(EditorialText, null, "「ここ」「そこ」は12,800円で", h("strong", null, "重要"), "です。");
    assert.deepEqual(marks(mixed), marks(formatEditorialHtml("「ここ」「そこ」は12,800円で<strong>重要</strong>です。")), mixed);
    assert.deepEqual(marks(mixed), ["ed-pt:「", "ed-pt ed-pt-w:」", "ed-as-e:は", "ed-num ed-as-e:12,800"]);
    // Across the element boundary, through a component, and never into code
    const across = render(EditorialText, null, "前「", h("strong", null, "ここ」"), "「そこ」と", h(Link, { href: "x" }, "AI"), "の", h("code", null, "「a」「b」"));
    assert.deepEqual(marks(across), ["ed-pt:」", "ed-caps ed-as-s ed-as-e:AI"], across);
    assert.ok(across.includes("<code>「a」「b」</code>"), across);
    // An author's `.ed-latin` is not given the space twice
    const nested = render(EditorialText, null, "前は", h("span", { className: "ed-latin" }, "GitHub"), "と");
    assert.equal(count(nested, /ed-as-e/g), 1, nested);
    // Blocks inside the host are separate runs
    const list = render(EditorialText, { as: "ul" }, h("li", null, "終わり」"), h("li", null, "「始め"));
    assert.deepEqual(marks(list), ["ed-pt:「"], list);
    assert.deepEqual(marks(render(EditorialText, { vertical: true }, "縦の", h("b", null, "12月"))), []);
    assert.equal(marks(render(EditorialHeading, { optical: false }, "第7章", h("em", null, "「始」「終」"))).length, 2);
    for (const options of [{}, { punctTrim: false }, { autospace: false }]) {
      const nodes = renderEditorialNodes("は12円、「甲」「乙」", options);
      assert.deepEqual(marks(server.renderToStaticMarkup(h("p", null, nodes))), marks(formatEditorialHtml("は12円、「甲」「乙」", options)));
    }
  } finally {
    console.error = original;
  }
  assert.deepEqual(errors, [], "no key or attribute warnings");
});
