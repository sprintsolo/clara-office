# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.61.1", "brotli==1.2.0"]
# ///
from pathlib import Path

from fontTools import subset

repo = Path(__file__).parents[2]
for style in ["Sans", "Serif"]:
    subset.main([
        str(repo / f"apps/docs/src/renderer/fonts/Noto{style}CJKsc-Regular-subset.woff2"),
        "--unicodes=U+0-4DFF,U+A000-10FFFF",
        "--layout-features=*",
        "--flavor=woff2",
        f"--output-file={repo / f'web/apps/fonts/Noto{style}CJKsc-without-Han.woff2'}",
    ])
