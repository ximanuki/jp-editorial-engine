import test from "node:test";
import assert from "node:assert/strict";
import { formatEditorialHtml, formatEditorialLeadHtml } from "../web/editorial.mjs";
import { GLUE_MAX_GRAPHEMES } from "../web/core/break-levels.mjs";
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

const boxes = (html) => {
  // The text of every nowrap box, nested ones too
  const out = [];
  const open = [];
  for (const part of html.split(/(<[^>]+>)/)) {
    if (/^<span/.test(part)) open.push(/ed-nowrap/.test(part) ? "" : null);
    else if (part === "</span>") {
      const box = open.pop();
      if (box !== null) out.push(box);
    } else if (!part.startsWith("<")) for (let i = 0; i < open.length; i++) if (open[i] !== null) open[i] += part;
  }
  return out;
};

const TEXTS = [
  "お問い合わせは info@example-factory.jp へ、お名前を書いてお送りください。",
  "受付番号は KQ7-2031-MT-0088 です。",
  "お申し込みは front-desk@studio.example まで。",
  "交通は www.my-hall.or.jp の「アクセス」で。",
  "申込書は「https://files.example.net/entry-2031.docx」から受け取れます。",
  "申込書は「entry-2031.docx」から、「Node.js」は良い。",
  "更新するときは --save-dev と -d を付けます。",
  "作者の Antoine de Saint-Exupéry は、2024-Report final版を書いた。",
  "68％は「また来たい」と答え、「The Elements of Style」は50%OFFの棚にある。",
  "10:30〜18:00の間、2026-12-25に30-40代の人が「問い合わせ」をした。",
  "コードは my_file-v2.csvを、C++-basedの型番 AX-200HEPA-W で。",
  "机には MacBook Air 2台とWindows Server 2025 Standard 3本、Adobe Creative Cloud All Apps 15台。",
  "お問い合わせは customer-support@my-company.co.jp または info@sub-domain.example.org まで。",
  "使うのは --save-dev と -d と --prefer-offline を。",
  "iPhone15台と iPhone 15台、USB 3.2 Gen 2対応の Web Summit 2027年版。",
];

test("held ranges: a line may break at every space, whatever hyphen or bracket the phrase holds", () => {
  for (const direction of ["horizontal", "vertical"]) {
    for (const s of TEXTS) {
      for (const [name, html] of [["body", formatEditorialHtml(s, { direction })], ["lead", formatEditorialLeadHtml(s, { direction })]]) {
        for (const box of boxes(html)) assert.ok(!/[^\S\u00a0]/.test(box), `${name} ${direction}: a box holds the space in 「${box}」`);
      }
    }
  }
});

test("held ranges: only what a hyphen joins is held, inside the span of its word", () => {
  const has = (s, ...parts) => {
    const html = formatEditorialHtml(s, { linkBreaks: false });
    for (const p of parts) assert.ok(html.includes(p), `${p}\n${html}`);
    assert.equal(html.replace(/<[^>]+>/g, ""), s);
  };
  const box = '<span class="ed-nowrap" data-ed-glue>';
  // The box ends after the full stop: WebKit does not kern `y.` across the edge of a box
  has("info@example-factory.jp へ、", `<span class="ed-latin">${box}example-factory.</span>jp</span>`);
  has("交通は www.my-hall.or.jp の", `<span class="ed-latin">www.${box}my-hall.</span>or.jp</span>`);
  has("受付番号は KQ7-2031-MT-0088 です。", `は ${box}<span class="ed-caps">KQ7-2031-MT-0088</span></span> です`);
  has("申込書は「entry-2031.docx」から", `「<span class="ed-latin">${box}entry-2031.</span>docx</span>」`);
  has("使うのは「Node.js」と言った。", `<span class="ed-latin">Node.js</span><span class="ed-nowrap" data-ed-glue data-ed-split>」<wbr data-ed-soft>と</span>`);
});

test("held ranges: a word of Latin letters stays one span, so it is shaped as one run", () => {
  const cases = {
    "お問い合わせは info@example-factory.jp へ、": ["info", "example-factory.jp"],
    "交通は www.my-hall.or.jp の「アクセス」で。": ["www.my-hall.or.jp"],
    "申込書は「entry-2031.docx」から": ["entry-2031.docx"],
    "コードは my_file-v2.csvを、": ["my_file-v2.csv"],
    "作者は Mary Example-Smith です。": ["Mary", "Example-Smith"],
    "棚の「The Elements of Style」は": ["The Elements of Style"],
  };
  for (const [s, want] of Object.entries(cases)) {
    for (const html of [formatEditorialHtml(s), formatEditorialLeadHtml(s)].map((h) => h.replaceAll("<wbr data-ed-link>", ""))) {
      const spans = Array.from(html.matchAll(/<span class="ed-latin[^>]*>((?:[^<]|<span class="ed-nowrap" data-ed-glue>[^<]*<\/span>)*)<\/span>/g), (m) => m[1].replace(/<[^>]+>/g, ""));
      assert.equal(spans.join(" "), want.join(" "), html);
    }
  }
});

test("held ranges: a figure keeps its counter and the word before it, not the whole phrase, and looks as it did", () => {
  const of = (s, direction) => formatEditorialHtml(s, { direction, autospace: false });
  const kept = '<span class="ed-nowrap" data-ed-keep>';
  for (const direction of ["horizontal", "vertical"]) {
    assert.ok(of("机には MacBook Air 2台がある。", direction).includes(`<span class="ed-latin">MacBook </span>${kept}<span class="ed-latin">Air\u00a02</span>台</span>`));
    assert.ok(of("これは iPhone15台です。", direction).includes(`${kept}<span class="ed-latin">iPhone15</span>台</span>`));
  }
});

test("held ranges: the limit counts for each box, not for the phrase it is in", () => {
  for (const direction of ["horizontal", "vertical"]) {
    for (const format of [formatEditorialHtml, formatEditorialLeadHtml]) {
      const of = (s) => boxes(format(s, { direction, linkBreaks: false }));
      assert.deepEqual(of("customer-support@my-company.co.jp または info@sub-domain.example.org まで"), ["customer-support", "my-company.", "sub-domain."]);
      assert.deepEqual(of("--save-dev と -d と --prefer-offline を"), ["--save-dev", "-d", "--prefer-offline"]);
      assert.deepEqual(of("合計は 123,456,789,012,345,678,901,234件です。"), []);
    }
  }
  // …but a word the caller asked for stays whole
  const word = "東京都立みどりの丘総合文化芸術会館附属図書資料室別館";
  assert.deepEqual(boxes(formatEditorialHtml(`場所は${word}です。`, { protect: [word] })), [word]);
});

test("held ranges: nothing longer than a narrow column is held", () => {
  for (const s of ["番号は 1234567890123-20270115-000042 です。", "1234567890123-20270115-000042", "控えは「1234567890123-20270115-000042」に。", `型番${"AB12-".repeat(8)}Z を選ぶ。`]) {
    const v = { direction: "vertical" };
    for (const html of [formatEditorialHtml(s), formatEditorialLeadHtml(s), formatEditorialHtml(s, v), formatEditorialLeadHtml(s, v)]) {
      for (const box of boxes(html)) assert.ok(Array.from(box).length <= GLUE_MAX_GRAPHEMES, box);
    }
  }
});

test("held ranges: HTML, React and rehype hold the same, and a second pass changes nothing", () => {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const toHtml = (node) => {
    if (node.type === "text") return esc(node.value);
    const inner = (node.children || []).map(toHtml).join("");
    if (node.type === "root") return inner;
    const attrs = Object.entries(node.properties || {}).map(([k, v]) => {
      const name = k === "className" ? "class" : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      return v === "" ? ` ${name}` : ` ${name}="${Array.isArray(v) ? v.join(" ") : v}"`;
    });
    return node.tagName === "wbr" ? `<wbr${attrs.join("")}>` : `<${node.tagName}${attrs.join("")}>${inner}</${node.tagName}>`;
  };
  for (const direction of ["horizontal", "vertical"]) {
    for (const waoIsolate of [true, false]) {
      for (const s of TEXTS) {
        const html = formatEditorialHtml(`<p>${s}</p>`, { direction, waoIsolate });
        assert.equal(formatEditorialHtml(html, { direction, waoIsolate }), html);
        const tree = { type: "root", children: [{ type: "element", tagName: "p", properties: {}, children: [{ type: "text", value: s }] }] };
        rehypeEditorial({ addClasses: false, direction, waoIsolate })(tree);
        assert.equal(toHtml(tree), html);
        if (!server) continue;
        const clean = (h) => h.replace(/=""/g, "").replace(/<wbr([^>]*)\/>/g, "<wbr$1>").replace(/^<[^>]+>|<\/[^>]+>$/g, "");
        const got = server.renderToStaticMarkup(React.createElement("p", null, react.renderEditorialNodes(s, { direction, waoIsolate })));
        // (React puts the words of a Latin phrase in one span each)
        if (!/[a-z] [A-Z a-z]/.test(s)) assert.equal(clean(got), clean(html));
        const lead = server.renderToStaticMarkup(React.createElement(react.EditorialLead, { direction, waoIsolate }, s));
        assert.deepEqual(boxes(lead), boxes(formatEditorialLeadHtml(s, { direction })), s);
      }
    }
  }
});
