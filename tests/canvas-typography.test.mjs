import test from "node:test";
import assert from "node:assert/strict";
import { measureOpticalLineGeometry } from "../web/optical-kerning.mjs";

/**
 * A page whose `<canvas>` takes its font features the way Safari does: a change of `canvas.style` counts once the style
 * has been resolved (`getComputedStyle`), it is read when `ctx.font` is assigned, and an assignment of the font already
 * set does nothing. Every glyph is a full em wide, half an em with `"palt" 1`.
 */
function safariLikePage() {
  const resolved = new Map();
  const makeCanvas = () => {
    const style = { fontFeatureSettings: "normal", fontVariationSettings: "normal" };
    const canvas = { style, isConnected: false, setAttribute() {} };
    let font = "10px sans-serif";
    let features = "normal";
    const ctx = {
      get font() {
        return font;
      },
      set font(value) {
        if (value === font) return;
        font = value;
        features = resolved.get(canvas)?.fontFeatureSettings ?? "normal";
      },
      clearRect() {},
      fillText() {},
      measureText: () => ({ width: parseFloat(font.match(/([\d.]+)px/)[1]) * (/"palt" 1/.test(features) ? 0.5 : 1) }),
      // A block of ink on the ideographic face
      getImageData(x0, y0, w, h) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 60; y < 150; y++) for (let x = 60; x < 100; x++) data[((y - y0) * w + (x - x0)) * 4 + 3] = 255;
        return { data };
      },
    };
    canvas.getContext = () => ctx;
    return canvas;
  };
  const body = { appendChild: (el) => (el.isConnected = true) };
  return {
    document: { body, documentElement: body, createElement: makeCanvas },
    getComputedStyle(el) {
      resolved.set(el, { ...el.style });
      return resolved.get(el);
    },
  };
}

test("heading glyphs are measured with their own font features where the canvas style is read late (Safari)", () => {
  const page = safariLikePage();
  const saved = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  Object.assign(globalThis, page);
  try {
    // Japanese glyphs ask for `palt`, Latin ones do not; the same font family for both, so that `ctx.font` is the same
    // string from one glyph to the next
    const geo = measureOpticalLineGeometry("国、A。B東「C」", { fontFamily: "Test Mincho", paltActive: true });
    const widths = Object.fromEntries(geo.units.map((u, i) => [u, geo.profiles[i].trail.adv]));
    assert.deepEqual(widths, { 国: 0.5, "、": 0.5, A: 1, "。": 0.5, B: 1, 東: 0.5, "「": 0.5, C: 1, "」": 0.5 });
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  }
});
