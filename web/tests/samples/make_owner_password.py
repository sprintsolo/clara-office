# /// script
# requires-python = ">=3.12"
# dependencies = ["pikepdf==10.21.0"]
# ///
"""Writes owner-password.pdf: guide.pdf, which everybody may open and only its owner may change."""

from pathlib import Path

import pikepdf

here = Path(__file__).parent
with pikepdf.open(here / "guide.pdf") as pdf:
    pdf.save(
        here / "owner-password.pdf",
        encryption=pikepdf.Encryption(owner="owner", user="", R=6),
        deterministic_id=False,
    )
