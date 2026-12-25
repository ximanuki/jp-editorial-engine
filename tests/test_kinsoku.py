# -*- coding: utf-8 -*-
"""Python side of the shared kinsoku fixture: python3 -m unittest discover -s tests -p 'test_*.py'"""
import json
import os
import shutil
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from scripts.kinsoku import check_break, merge_kinsoku_tokens, find_kinsoku_violations  # noqa: E402

with open(os.path.join(ROOT, "tests", "fixtures", "kinsoku-cases.json"), encoding="utf-8") as f:
    FIX = json.load(f)


class KinsokuRules(unittest.TestCase):
    def test_shared_break_fixture(self):
        for c in FIX["breaks"]:
            r = check_break(c["before"], c["after"])
            self.assertEqual(r["allowed"], c["allowed"], f'{c["before"]} | {c["after"]}')
            if "rule" in c:
                self.assertEqual(r["rule"], c["rule"], f'{c["before"]} | {c["after"]}')

    def test_merge_is_idempotent(self):
        once = merge_kinsoku_tokens(["言った", "—", "—", "「待って", "…", "…」。", " ", "Next"])
        self.assertEqual(once, ["言った", "——", "「待って", "……」。", " ", "Next"])
        self.assertEqual(merge_kinsoku_tokens(once), once)

    def test_shared_line_fixture(self):
        for c in FIX["lines"]:
            self.assertEqual([v["rule"] for v in find_kinsoku_violations(c["lines"])], c["rules"], c["lines"])

    def test_violations(self):
        self.assertEqual([v["rule"] for v in find_kinsoku_violations(["気温は25", "℃でした"])], ["line-start"])
        self.assertEqual(find_kinsoku_violations(["価格は12 ", "800円"]), [])


@unittest.skipUnless(shutil.which("node"), "node not installed")
class SharedSegmenter(unittest.TestCase):
    """The PDF pipeline segments with the same JS engine as the web (scripts/segment_html.mjs)."""

    def test_pdf_segmentation_uses_the_web_engine(self):
        from scripts.word_segmenter import segment_html_for_typesetting

        for c in FIX["segments"]:
            html = segment_html_for_typesetting(f"<p>{c['text']}</p>")
            parts = [p for p in __import__("re").sub(r"<(?!wbr)[^>]+>", "", html).split("<wbr>")]
            self.assertEqual("".join(parts).replace("<p>", "").replace("</p>", ""), c["text"].replace("<", "&lt;"))
            for g in c["glued"]:
                self.assertTrue(any(g in p for p in parts), f"{g} split in {parts}")
            for a, b in zip(parts, parts[1:]):
                self.assertTrue(check_break(a, b)["allowed"], f"<wbr> at {a} | {b}")
            self.assertNotIn("\u2060", html)


if __name__ == "__main__":
    unittest.main()


class PdfGridCheck(unittest.TestCase):
    def test_grid_drift(self):
        from scripts.audit_typesetting import find_grid_drift

        L = 15.6
        on_grid = [100 + i * L for i in range(6)]
        self.assertEqual(find_grid_drift(on_grid, L), [])
        drifted = on_grid[:3] + [y + 7.2 for y in on_grid[3:]]  # a 7.2pt paragraph gap after line 3
        self.assertEqual([i for i, _ in find_grid_drift(drifted, L)], [3, 4, 5])
        self.assertEqual(find_grid_drift(drifted, 0), [])
