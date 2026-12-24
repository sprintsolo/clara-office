# /// script
# requires-python = ">=3.11"
# dependencies = ["openpyxl==3.1.5", "python-pptx==1.0.2", "pillow==11.3.0"]
# ///
"""Makes the sample documents: `uv run make.py`. Every name and number in them is invented."""
import io
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.formatting.rule import CellIsRule, DataBarRule
from openpyxl.styles import Font, PatternFill
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches

here = Path(__file__).parent

book = Workbook()
sales = book.active
sales.title = "매출"
sales.append(["월", "지점", "매출", "원가", "이익", "이익률"])
rows = [(f"{m}월", shop, 4200 + m * 310 + k * 900, 2900 + m * 140 + k * 700)
        for m in range(1, 13) for k, shop in enumerate(["동부", "서부", "남부"])]
for i, (month, shop, amount, cost) in enumerate(rows, 2):
    sales.append([month, shop, amount * 1000, cost * 1000, f"=C{i}-D{i}", f"=E{i}/C{i}"])
last = sales.max_row
for cell in sales[1]:
    cell.font, cell.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F4E78")
for row in sales.iter_rows(min_row=2, max_row=last, min_col=3):
    for cell in row[:3]:
        cell.number_format = "#,##0"
    row[3].number_format = "0.0%"
sales.freeze_panes = "C2"
sales.auto_filter.ref = f"A1:F{last}"
low = PatternFill("solid", bgColor="F8CBAD")
sales.conditional_formatting.add(f"F2:F{last}", CellIsRule(operator="lessThan", formula=["0.3"], fill=low))
sales.conditional_formatting.add(f"C2:C{last}", DataBarRule(start_type="min", end_type="max", color="5B9BD5"))
total = book.create_sheet("요약")
total.append(["지점", "매출 합계"])
for i, shop in enumerate(["동부", "서부", "남부"], 2):
    total.append([shop, f"=SUMIF(매출!B:B,A{i},매출!C:C)"])
chart = BarChart()
chart.title = "지점별 매출"
chart.add_data(Reference(total, min_col=2, min_row=1, max_row=4), titles_from_data=True)
chart.set_categories(Reference(total, min_col=1, min_row=2, max_row=4))
total.add_chart(chart, "D2")
book.save(here / "sales.xlsx")

deck = Presentation()
slide = deck.slides.add_slide(deck.slide_layouts[0])
slide.shapes.title.text = "사업 계획"
slide.placeholders[1].text = "기획팀"
slide = deck.slides.add_slide(deck.slide_layouts[1])
slide.shapes.title.text = "올해 할 일"
slide.placeholders[1].text_frame.text = "재고 관리를 새로 만든다"
picture = Image.new("RGB", (320, 180), "#2f6fdb")
ImageDraw.Draw(picture).ellipse((85, 15, 235, 165), fill="#ffd34d")
data = io.BytesIO()
picture.save(data, "PNG")
data.seek(0)
slide.shapes.add_picture(data, Inches(5.5), Inches(4), Inches(3))
slide = deck.slides.add_slide(deck.slide_layouts[5])
slide.shapes.title.text = "분기 목표"
values = CategoryChartData()
values.categories = ["1분기", "2분기", "3분기", "4분기"]
values.add_series("목표", (14.0, 15.5, 16.2, 18.4))
slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(1.6), Inches(6), Inches(5), values)
deck.save(here / "plan.pptx")
