# -*- coding: utf-8 -*-
"""build_pdf.py --vertical: h1–h3 are set vertically too, like the body text under them."""
import os
import re
import shutil
import sys
import tempfile
import types
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from scripts import build_pdf  # noqa: E402
from scripts.fitting_helpers import apply_optical_headings_html  # noqa: E402

HEADING = "<h1>2026年12月4日のAIと120部!?</h1>"


def boxes(html, cls):
    return re.findall(r'<span class="%s(?: ed-vnum)?"[^>]*>([^<]*)</span>' % cls, html)


class VerticalHeadings(unittest.TestCase):
    def check(self, engine):
        html = apply_optical_headings_html(HEADING, engine=engine, direction="vertical")
        self.assertEqual(boxes(html, "ed-tcy"), ["12", "4", "AI", "!?"], html)
        self.assertEqual(boxes(html, "ed-latin"), ["2026", "120"], html)
        self.assertEqual(re.sub(r"<[^>]+>", "", html), re.sub(r"<[^>]+>", "", HEADING))
        horizontal = apply_optical_headings_html(HEADING, engine=engine)
        self.assertEqual(boxes(horizontal, "ed-tcy"), [], "horizontal headings stay as they are")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_web_engine(self):
        self.check("js")

    def test_python_fallback(self):
        # The fallback needs only word boundaries from Janome, which CI does not install.
        fake = types.SimpleNamespace(segment_japanese_words=lambda text, extra_protected=(): [text])
        with mock.patch.dict(sys.modules, {"scripts.word_segmenter": fake}):
            self.check("python")

    def test_build_pdf_passes_the_direction_to_headings(self):
        class Stop(Exception):
            pass

        for flags, want in (([], "horizontal"), (["--vertical"], "vertical")):
            with tempfile.TemporaryDirectory() as tmp:
                md = os.path.join(tmp, "a.md")
                with open(md, "w", encoding="utf-8") as f:
                    f.write("# 第12章\n")
                headings = mock.Mock(side_effect=Stop)
                with mock.patch.object(sys, "argv", ["build_pdf.py", md, *flags]), mock.patch.object(
                    build_pdf.shutil, "which", return_value="pandoc"
                ), mock.patch.object(
                    build_pdf.subprocess, "run", return_value=types.SimpleNamespace(stdout="<h1>第12章</h1>")
                ), mock.patch.object(build_pdf, "apply_optical_headings_html", headings):
                    with self.assertRaises(Stop):
                        build_pdf.main()
                self.assertEqual(headings.call_args.kwargs.get("direction"), want)


if __name__ == "__main__":
    unittest.main()
