"""Builds the two test fonts `box-latin.ttf` and `box-han.ttf` (run by hand: `python make_box_fonts.py`; needs fonttools).

They stand for a Japanese web font served in slices, as Google Fonts serves them: the Latin letters and figures in one
file, the ideographs in another that has no `x`. Every glyph is a plain box, so the middle of its ink is known. The
figures are 0.6em wide, so two of them do not fit in one em, and the font has half-width forms (`hwid`) like most
Japanese fonts.
"""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

HERE = Path(__file__).resolve().parent
DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]


def box(x0, y0, x1, y1):
    pen = TTGlyphPen(None)
    pen.moveTo((x0, y0))
    pen.lineTo((x0, y1))
    pen.lineTo((x1, y1))
    pen.lineTo((x1, y0))
    pen.closePath()
    return pen.glyph()


def build(name, glyphs, cmap, features=""):
    """glyphs: name -> (advance, box or None)"""
    order = [".notdef", *glyphs]
    outlines = {".notdef": TTGlyphPen(None).glyph()}
    metrics = {".notdef": (500, 0)}
    vertical = {".notdef": (1000, 880)}
    for g, (advance, b) in glyphs.items():
        outlines[g] = box(*b) if b else TTGlyphPen(None).glyph()
        metrics[g] = (advance, b[0] if b else 0)
        vertical[g] = (1000, 880 - b[3] if b else 880)
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(outlines)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=1160, descent=-288)
    fb.setupVerticalMetrics(vertical)
    fb.setupVerticalHeader(ascent=500, descent=-500)
    fb.setupNameTable({"familyName": name, "styleName": "Regular"})
    fb.setupOS2(version=4, sTypoAscender=880, sTypoDescender=-120, usWinAscent=1160, usWinDescent=288, sxHeight=480, sCapHeight=730)
    fb.setupPost()
    if features:
        fb.addOpenTypeFeatures(features)
    fb.font["head"].created = fb.font["head"].modified = 0
    fb.font.recalcTimestamp = False
    fb.save(HERE / f"{name}.ttf")


latin = {"space": (300, None), "colon": (300, (100, 100, 200, 630)), "x": (500, (40, 0, 460, 480)), "m": (800, (60, 0, 740, 480)), "i": (260, (60, 0, 200, 700)), "W": (980, (20, 0, 960, 730))}
latin |= {d: (600, (60, 0, 540, 730)) for d in DIGITS}
latin |= {f"{d}.hwid": (500, (40, 0, 460, 730)) for d in DIGITS}
latin |= {f"{d}.fwid": (1000, (260, 0, 740, 730)) for d in DIGITS}
classes = {k: " ".join(f"{d}{k}" for d in DIGITS) for k in ("", ".hwid", ".fwid")}
build(
    "box-latin",
    latin,
    {0x20: "space", 0x3A: "colon", 0x78: "x", 0x6D: "m", 0x69: "i", 0x57: "W", **{0x30 + i: d for i, d in enumerate(DIGITS)}},
    f"feature hwid {{ sub [{classes['']}] by [{classes['.hwid']}]; }} hwid;\nfeature fwid {{ sub [{classes['']}] by [{classes['.fwid']}]; }} fwid;",
)
build("box-han", {"uni56FD": (1000, (60, -60, 940, 820))}, {0x56FD: "uni56FD"})
