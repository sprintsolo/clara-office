# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.61.1"]
# ///
"""Builds Clara Sans KR, the font that the PDF editor puts Korean text into a file with."""
import gzip
import hashlib
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

from fontTools import subset
from fontTools.merge import Merger
from fontTools.merge import Options as MergeOptions
from fontTools.misc.timeTools import timestampFromString
from fontTools.ttLib import TTFont
from fontTools.ttLib.scaleUpem import scale_upem
from fontTools.varLib.instancer import instantiateVariableFont

GOOGLE_FONTS = "https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl"
LETTERS = (
    "notosanskr/NotoSansKR%5Bwght%5D.ttf",
    "194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252",
)
SYMBOLS = [
    ("gothica1/GothicA1-Regular.ttf", "211151bea98098c579610ab1114bb1bfe909057207db561f357b896d076c21ac"),
    ("notosanssymbols2/NotoSansSymbols2-Regular.ttf", "7d5fb73b7ca67a6798101741f5d280a3d016a56a197afcd4199dbb57b4b82a21"),
]
COPYRIGHTS = [
    "Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'.",
    "Copyright (c) HanYang I&C Co.,Ltd. All rights reserved.",
    "Copyright 2022 The Noto Project Authors (https://github.com/notofonts/symbols).",
    "Reduced to fewer characters, joined and renamed by clara-office.",
]
OUTPUT = Path(__file__).parents[1] / "pdf/ClaraSansKR-Regular.ttf.gz"
FAMILY = "Clara Sans KR"
DAY_OF_SOURCES = timestampFromString("Sat Dec 26 00:00:00 2026")
REGULAR = 400


def characters_of_ks_x_1001(first_row: int, last_row: int) -> set[int]:
    characters = set()
    for row in range(first_row, last_row + 1):
        for cell in range(1, 95):
            try:
                characters.add(ord(bytes((0xA0 + row, 0xA0 + cell)).decode("euc_kr")))
            except UnicodeDecodeError:
                pass
    return characters


SYMBOLS_OF_KS = characters_of_ks_x_1001(1, 12)
HANJA_OF_KS = characters_of_ks_x_1001(42, 93)
MORE_SYMBOLS = set(map(ord, "€®₩￦✓✔✕✗✘☑☐☒❶❷❿➀➊⓪⑯⑰⑱⑲⑳㊞㊙㈎㉑㊱㊿❖➔➜▶◀►◄•‣₂₃⁴ⁿ∙⋅ℓ㎾㎿㈔㈜㉿"))


def is_han(character: int) -> bool:
    return (
        0x2E80 <= character <= 0x2FDF
        or 0x3400 <= character <= 0x4DBF
        or 0x4E00 <= character <= 0x9FFF
        or 0xF900 <= character <= 0xFAFF
        or character >= 0x20000
    )


def is_left_out(character: int) -> bool:
    is_part_of_old_hangul = (
        0x1100 <= character <= 0x11FF or 0xA960 <= character <= 0xA97F or 0xD7B0 <= character <= 0xD7FF
    )
    is_variation_selector = 0xFE00 <= character <= 0xFE0F
    is_rare_han = is_han(character) and character not in HANJA_OF_KS
    return is_part_of_old_hangul or is_variation_selector or is_rare_han


def download(source: tuple[str, str]) -> TTFont:
    path, expected = source
    with urlopen(f"{GOOGLE_FONTS}/{path}") as response:
        data = response.read()
    actual = hashlib.sha256(data).hexdigest()
    if actual != expected:
        raise SystemExit(f"{path} has the SHA-256 {actual}, not {expected}")
    return TTFont(BytesIO(data), recalcTimestamp=False)


def reduce(font: TTFont, characters: set[int]) -> None:
    options = subset.Options()
    options.layout_features = []
    options.hinting = False
    options.glyph_names = False
    options.notdef_outline = True
    options.drop_tables += ["GSUB", "GPOS", "GDEF", "BASE", "vhea", "vmtx", "VORG", "DSIG", "STAT", "meta"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=characters)
    subsetter.subset(font)


def saved(font: TTFont) -> BytesIO:
    data = BytesIO()
    font.save(data)
    data.seek(0)
    return data


letters = download(LETTERS)
characters = {character for character in letters.getBestCmap() if not is_left_out(character)}
reduce(letters, characters)
letters = instantiateVariableFont(letters, {"wght": REGULAR})

parts = [saved(letters)]
for source in SYMBOLS:
    symbols = download(source)
    absent = ((SYMBOLS_OF_KS | MORE_SYMBOLS) - characters) & set(symbols.getBestCmap())
    reduce(symbols, absent)
    scale_upem(symbols, letters["head"].unitsPerEm)
    parts.append(saved(symbols))
    characters |= absent

font = Merger(MergeOptions(drop_tables=["fpgm", "prep", "cvt ", "gasp"])).merge(parts)
font.recalcTimestamp = False
font["head"].created = font["head"].modified = DAY_OF_SOURCES
for table in ["hhea", "OS/2"]:
    font[table] = letters[table]
font["OS/2"].recalcUnicodeRanges(font)
font["name"].names = []
for name_id, text in {
    0: "\n".join(COPYRIGHTS),
    1: FAMILY,
    2: "Regular",
    3: "ClaraSansKR-Regular;1.0",
    4: FAMILY,
    5: "Version 1.0",
    6: "ClaraSansKR-Regular",
    13: "This Font Software is licensed under the SIL Open Font License, Version 1.1.",
    14: "https://openfontlicense.org",
}.items():
    font["name"].setName(text, name_id, 3, 1, 0x409)

OUTPUT.parent.mkdir(exist_ok=True)
OUTPUT.write_bytes(gzip.compress(saved(font).getvalue(), 9, mtime=0))
absent = (SYMBOLS_OF_KS | MORE_SYMBOLS | HANJA_OF_KS) - set(font.getBestCmap())
print(f"{len(characters)} characters, {OUTPUT.stat().st_size} bytes, without {''.join(map(chr, sorted(absent)))}")
