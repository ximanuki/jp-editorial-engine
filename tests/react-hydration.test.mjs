import test from "node:test";
import assert from "node:assert/strict";

let React = null;
let server = null;
try {
  React = (await import("react")).default;
  server = await import("react-dom/server");
} catch {
  // react is an optional peer dependency
}

test("React: plain-text children render engine HTML once with suppressHydrationWarning", { skip: !React }, async () => {
  const { EditorialText, EditorialLead, EditorialHeading } = await import("../web/react.mjs");
  const { formatEditorialHtml, formatOpticalHeadingHtml } = await import("../web/editorial.mjs");
  const text = "受付は10:30〜18:00で、「ここ」は68％でした。";
  const el = EditorialText({ children: text });
  assert.equal(el.props.suppressHydrationWarning, true);
  assert.equal(el.props.dangerouslySetInnerHTML.__html, formatEditorialHtml(text));
  const html = server.renderToStaticMarkup(React.createElement(EditorialText, null, text));
  assert.ok(!html.includes("\u2060"));
  assert.ok(!/ joiner=| htmlMode=/i.test(html), html);
  const head = EditorialHeading({ children: "和文組版の基準" });
  assert.equal(head.props.dangerouslySetInnerHTML.__html, formatOpticalHeadingHtml("和文組版の基準", { fontSizePx: 32, fontWeight: 600, minTailChars: 5, tone: "neutral" }));
  assert.ok(EditorialLead({ children: "詳細は「ここ」" }).props.suppressHydrationWarning);
  // Element children keep element rendering
  const mixed = EditorialText({ children: ["前", React.createElement("strong", { key: 1 }, "強調"), "後"] });
  assert.equal(mixed.props.dangerouslySetInnerHTML, undefined);
  assert.equal(EditorialText({ children: text, htmlMode: false }).props.dangerouslySetInnerHTML, undefined);
});
