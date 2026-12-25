# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.61.1", "brotli==1.2.0"]
# ///
"""Makes the fonts in web/apps/fonts: `uv run web/scripts/chinese-font-parts.py`."""
from pathlib import Path

from fontTools import subset

repo = Path(__file__).parents[2]
SPACE = "U+0020"
QUOTES = "U+2018,U+2019,U+201C,U+201D"
for source, characters, part in [
    ("NotoSansCJKsc", SPACE, "noto-sans-cjk-blank"),
    ("NotoSerifCJKsc", SPACE, "noto-serif-cjk-blank"),
    ("NotoSerifCJKsc", f"{SPACE},{QUOTES}", "noto-serif-cjk-quotes"),
]:
    subset.main([
        str(repo / f"apps/docs/src/renderer/fonts/{source}-Regular-subset.woff2"),
        f"--unicodes={characters}",
        "--layout-features=*",
        "--flavor=woff2",
        f"--output-file={repo / f'web/apps/fonts/{part}.woff2'}",
    ])
