# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.61.1"]
# ///
"""Draws a font that has every character and is wider and higher than any other font."""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

EM = 1000
WIDTH = 3200
MANY_CHARACTERS_TO_ONE_GLYPH = 13

font = FontBuilder(EM, isTTF=False)
font.updateHead(created=0, modified=0)
font.font.recalcTimestamp = False
font.setupGlyphOrder([".notdef", "mark"])
cmap = CmapSubtable.newSubtable(MANY_CHARACTERS_TO_ONE_GLYPH)
cmap.platformID, cmap.platEncID, cmap.language = 3, 10, 0
cmap.cmap = dict.fromkeys(range(0x20, 0x110000), "mark")
font.setupCharacterMap({0x20: "mark"})
font.font["cmap"].tables = [cmap]
blank = T2CharStringPen(WIDTH, None).getCharString()
font.setupCFF("MissingMarker", {}, {".notdef": blank, "mark": blank}, {})
font.setupHorizontalMetrics({".notdef": (WIDTH, 0), "mark": (WIDTH, 0)})
font.setupHorizontalHeader(ascent=10 * EM, descent=-EM)
font.setupNameTable({"familyName": "Missing Marker", "styleName": "Regular"})
font.setupOS2()
font.setupPost()
font.save(Path(__file__).parents[1] / "apps/missing-marker.otf")
