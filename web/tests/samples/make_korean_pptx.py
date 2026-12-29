# /// script
# requires-python = ">=3.11"
# dependencies = ["python-pptx==1.0.2"]
# ///
"""Makes korean.pptx: `uv run make_korean_pptx.py`. A slide for each font, with a box for each way of fitting text."""
from pathlib import Path

from lxml import etree
from pptx import Presentation
from pptx.oxml.ns import qn
from pptx.util import Emu, Pt

FONTS = ["맑은 고딕", "Apple SD Gothic Neo", "AppleMyungjo", "나눔고딕", "없는 글꼴", "Calibri", "Arial"]
KOREAN = "매장마다 재고를 새로 세고 창고를 정리한다. 올해 안에 모든 지점의 기록을 하나로 모은다."
MIXED = "2026년 매출은 12.5% 증가한 1,234억 원, Quarterly Revenue AVG 기준 최고 실적(YoY)이다."


def write(paragraph, text, font, size):
    run = paragraph.add_run()
    run.text, run.font.size = text, Pt(size)
    properties = run._r.get_or_add_rPr()
    properties.set("lang", "ko-KR")
    for script in ("latin", "ea"):
        etree.SubElement(properties, qn(f"a:{script}")).set("typeface", font)


def box(slide, name, left, top, width, height, text, font, size, fit, direction="horz"):
    shape = slide.shapes.add_textbox(*map(Emu, (left, top, width, height)))
    shape.name = name
    body = shape.text_frame._txBody.find(qn("a:bodyPr"))
    for child in list(body):
        body.remove(child)
    body.set("wrap", "square")
    body.set("vert", direction)
    etree.SubElement(body, qn(f"a:{fit}"))
    write(shape.text_frame.paragraphs[0], text, font, size)


deck = Presentation()
deck.slide_width, deck.slide_height = Emu(12192000), Emu(6858000)
for font in FONTS:
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    wide, tall = (3600000, 900000), (900000, 2300000)
    box(slide, "grows", 300000, 300000, *wide, KOREAN, font, 20, "spAutoFit")
    box(slide, "grows, mixed", 4200000, 300000, *wide, MIXED, font, 20, "spAutoFit")
    box(slide, "shrinks", 300000, 2300000, *wide, KOREAN, font, 24, "normAutofit")
    box(slide, "shrinks, mixed", 4200000, 2300000, *wide, MIXED, font, 24, "normAutofit")
    box(slide, "grows, vertical", 8400000, 300000, *tall, KOREAN, font, 18, "spAutoFit", "eaVert")
    box(slide, "shrinks, turned", 10000000, 300000, *tall, MIXED, font, 18, "normAutofit", "vert")
    table = slide.shapes.add_table(1, 2, *map(Emu, (300000, 4300000, 6000000, 400000))).table
    for cell, text in zip(table.iter_cells(), (KOREAN, MIXED)):
        write(cell.text_frame.paragraphs[0], text, font, 16)
deck.save(Path(__file__).parent / "korean.pptx")
