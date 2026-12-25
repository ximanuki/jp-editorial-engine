// Type-level regression, compiled by the "Check TypeScript declarations" CI step together with web/*.d.ts.
// Every option the engine documents must be accepted by its public signature.
import { formatEditorialHtml, type EditorialOptions } from "../../web/editorial.js";
import rehypeEditorial from "../../web/rehype-editorial.js";
import { EditorialText, EditorialLead, EditorialHeading } from "../../web/react.js";

const body: EditorialOptions = { joiner: "span", punctTrim: false, autospace: false, linkBreaks: false };
export const html: string = formatEditorialHtml("<p>価格は12円</p>", { autospace: false });
export const all: string = formatEditorialHtml("<p>価格は12円</p>", body);

// @ts-expect-error autospace is a boolean
export const wrong: EditorialOptions = { autospace: "off" };

rehypeEditorial({ joiner: "wj", punctTrim: false, autospace: false, linkBreaks: false, breakLevel: "auto" });
export const elements = [
  EditorialText({ joiner: "wj", punctTrim: false, autospace: false, linkBreaks: false, breakLevel: "auto", children: "本文" }),
  EditorialLead({ joiner: "wj", punctTrim: false, autospace: false, linkBreaks: false, children: "リード" }),
  EditorialHeading({ optical: false, joiner: "wj", punctTrim: false, autospace: false, children: "見出し" }),
];
