# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.61.1", "brotli==1.2.0"]
# ///
"""PDFium reads no WOFF2, so the library has the Korean font of the Word editor as TrueType."""
import gzip
from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont

repo = Path(__file__).parents[2]
font = TTFont(repo / "apps/docs/src/renderer/fonts/GenOfficeSansKR-Regular-subset.woff2", recalcTimestamp=False)
font.flavor = None
truetype = BytesIO()
font.save(truetype)
(repo / "web/library/pdf/korean-font.ttf.gz").write_bytes(gzip.compress(truetype.getvalue(), 9, mtime=0))
