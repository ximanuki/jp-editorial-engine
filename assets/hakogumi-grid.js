/* 行取り for blocks that cannot keep the line grid on their own (tables, code blocks, figures, images).
 *
 * editorial-hakogumi.css keeps text on a 15.6pt grid: paragraphs, lists and headings all take whole lines.
 * A table or a picture has its own height, so everything after it would sit off the grid. This script pads
 * the end of each such block until the block, counted from the top of the text area, ends on a grid line —
 * the CSS-only equivalent of "this table takes N lines" in a book layout.
 *
 * build_pdf.py inlines it before </body>. It runs once at parse time and again when web fonts finish loading,
 * and it resets its own padding first, so running it twice is harmless. Vertical text is left alone.
 */
(function () {
  "use strict";
  var SELECTOR = "table, pre, figure, img, hr, .effect-grid-2x2, .table-note, [data-ed-grid-snap]";

  function pitchPx() {
    var probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;block-size:var(--ed-grid-pitch, 15.6pt)";
    document.body.appendChild(probe);
    var px = probe.getBoundingClientRect().height;
    probe.remove();
    return px > 0 ? px : 20.8;
  }

  function snap() {
    var body = document.body;
    if (!body || getComputedStyle(body).writingMode.indexOf("vertical") === 0) return;
    var pitch = pitchPx();
    // Measure at the printed text width (A4 minus 18mm side margins), not the screen window's width.
    var savedWidth = body.style.inlineSize;
    body.style.inlineSize = "var(--ed-page-text-width, 174mm)";
    var nodes = body.querySelectorAll(SELECTOR);
    var blocks = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      // Only outermost blocks: an image inside a figure or a table inside a table is covered by its parent.
      if (el.parentElement && el.parentElement.closest(SELECTOR)) continue;
      if (getComputedStyle(el).display.indexOf("inline") === 0) continue;
      if (el.hasAttribute("data-ed-grid-pad")) {
        el.style.removeProperty("margin-block-end");
        el.removeAttribute("data-ed-grid-pad");
      }
      blocks.push(el);
    }
    var top = body.getBoundingClientRect().top + parseFloat(getComputedStyle(body).paddingTop || "0");
    for (var j = 0; j < blocks.length; j++) {
      var b = blocks[j];
      var cs = getComputedStyle(b);
      var end = b.getBoundingClientRect().bottom + parseFloat(cs.marginBottom || "0") - top;
      var rest = end % pitch;
      var pad = rest < 0.5 || pitch - rest < 0.5 ? 0 : pitch - rest;
      if (pad > 0) {
        b.style.setProperty("margin-block-end", parseFloat(cs.marginBottom || "0") + pad + "px", "important");
        b.setAttribute("data-ed-grid-pad", pad.toFixed(2));
      }
    }
    body.style.inlineSize = savedWidth;
  }

  snap();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(snap);
  window.addEventListener("load", snap);
})();
