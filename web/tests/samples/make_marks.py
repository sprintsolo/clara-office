# /// script
# requires-python = ">=3.11"
# dependencies = ["openpyxl==3.1.5"]
# ///
"""Makes marks.xlsx, a workbook with data bars, icons and sparklines: `uv run make_marks.py`.

GenOffice takes the ends of a data bar from the results that are saved with the formulas, and
openpyxl saves none, so they are put in here.
"""
import io
import re
import zipfile
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.formatting.rule import DataBarRule, IconSetRule
from openpyxl.styles import Alignment, Font
from openpyxl.worksheet.pagebreak import Break
from openpyxl.worksheet.properties import PageSetupProperties

NAMESPACES = (
    'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" '
    'xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"'
)
LAST = 40


def newer_bar(identifier: str, cells: str, gradient: int) -> str:
    return (
        f'<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">'
        f'<x14:cfRule type="dataBar" id="{{{identifier}}}">'
        f'<x14:dataBar minLength="0" maxLength="100" gradient="{gradient}">'
        '<x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/>'
        '<x14:negativeFillColor rgb="FFFF0000"/><x14:axisColor rgb="FF000000"/>'
        f"</x14:dataBar></x14:cfRule><xm:sqref>{cells}</xm:sqref></x14:conditionalFormatting>"
    )


def sparklines(kind: str, sheet: str, column: str, rows: range) -> str:
    cells = "".join(
        f"<x14:sparkline><xm:f>{sheet}!J{row}:O{row}</xm:f><xm:sqref>{column}{row}</xm:sqref></x14:sparkline>"
        for row in rows
    )
    of_kind = f' type="{kind}"' if kind != "line" else ""
    return (
        f'<x14:sparklineGroup{of_kind} negative="1"><x14:colorSeries rgb="FF1F4E78"/>'
        f'<x14:colorNegative rgb="FFC00000"/><x14:sparklines>{cells}</x14:sparklines></x14:sparklineGroup>'
    )


def extensions(bars: list[tuple[str, str, int]], lines: str) -> str:
    return (
        f"<extLst><ext {NAMESPACES} uri=\"{{78C0D931-6437-407d-A8EE-F0AAD7539E65}}\"><x14:conditionalFormattings>"
        + "".join(newer_bar(*bar) for bar in bars)
        + f"</x14:conditionalFormattings></ext><ext {NAMESPACES} uri=\"{{05C60535-1F16-4fd2-B633-F4F36F0B64E0}}\">"
        f"<x14:sparklineGroups>{lines}</x14:sparklineGroups></ext></extLst>"
    )


def link_newer_bar(xml: str, identifier: str) -> str:
    link = (
        '</dataBar><extLst><ext xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" '
        'uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}">'
        f"<x14:id>{{{identifier}}}</x14:id></ext></extLst>"
    )
    head, found, rest = xml.partition("</dataBar></cfRule>")
    assert found
    return head + link + "</cfRule>" + rest


def with_results(xml: str, results: dict[str, float]) -> str:
    return re.sub(
        r'(<c r="(\w+)"[^>]*><f>[^<]*</f>)(?:<v></v>|<v\s*/>)',
        lambda cell: f"{cell[1]}<v>{results[cell[2]]:g}</v>",
        xml,
    )


book = Workbook()
marks = book.active
marks.title = "Marks"
marks.append(["Shop", "Change", "Stock", "Score", "Trend", "Line", "Column", "Win or loss", "Unused",
              "Jan", "Feb", "Mar", "Apr", "May", "Jun"])
results = {}
for row in range(2, LAST + 1):
    months = [((row * 7 + month * month * 5 + month * 3) % 23) - 9 for month in range(6)]
    stock = 0 if row in (20, 21, 22) else (row * 37) % 100
    results |= {f"B{row}": sum(months), f"D{row}": stock / 10, f"E{row}": months[5] - months[0]}
    marks.append([f"Shop {row - 1}", f"=SUM(J{row}:O{row})", (row * 37) % 100, f"=C{row}/10", f"=O{row}-J{row}",
                  None, None, None, None, *months])
for cell in marks[1]:
    cell.font = Font(bold=True)
marks.conditional_formatting.add(f"B2:B{LAST}", DataBarRule("min", end_type="max", color="FF63C384"))
marks.conditional_formatting.add(f"C2:C{LAST}", DataBarRule("num", 0, "num", 100, color="FF5B9BD5"))
marks.conditional_formatting.add(f"D2:D{LAST}", IconSetRule("3TrafficLights1", "percent", [0, 33, 67]))
marks.conditional_formatting.add(f"E2:E{LAST}", IconSetRule("3Arrows", "num", [-100, 0, 1], showValue=False))
for cells in ("B8:B9", "C19:C22", "D8:D9"):
    marks.merge_cells(cells)
    marks[cells.split(":")[0]].alignment = Alignment(vertical="center")
for column in "DEFGH":
    marks.column_dimensions[column].width = 14
marks.column_dimensions["I"].hidden = True
marks["I2"] = "in a hidden column"
marks.row_dimensions[5].hidden = True
marks["A3"].comment = Comment("Counted again in June", "Kim")
marks.print_title_rows = "1:1"
marks.row_breaks.append(Break(id=20))
marks.page_setup.scale = 60

wide = book.create_sheet("Wide")
wide.append(["Change", "Score", "Line"])
wide_results = {}
for row in range(2, 7):
    wide.append([f"=Marks!B{row}*3", f"=Marks!D{row}", None])
    wide.row_dimensions[row].height = 40
    wide_results |= {f"A{row}": results[f"B{row}"] * 3, f"B{row}": results[f"D{row}"]}
for column in "ABC":
    wide.column_dimensions[column].width = 70
wide.conditional_formatting.add("A2:A6", DataBarRule("min", end_type="max", color="FFFFB628"))
wide.conditional_formatting.add("B2:B6", IconSetRule("5Rating", "percent", [0, 20, 40, 60, 80]))
wide.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
wide.page_setup.fitToHeight = 1

hidden = book.create_sheet("Not shown")
hidden.append([1, 2, 3])
hidden.sheet_state = "hidden"

data = io.BytesIO()
book.save(data)

BAR = "00000000-0001-4000-8000-00000000000{}"
rows = range(2, LAST + 1)
lines = "".join(sparklines(kind, "Marks", column, rows) for kind, column in
                (("line", "F"), ("column", "G"), ("stacked", "H")))
with zipfile.ZipFile(data) as made, zipfile.ZipFile(
    Path(__file__).parent / "marks.xlsx", "w", zipfile.ZIP_DEFLATED
) as out:
    for item in made.infolist():
        body = made.read(item)
        if item.filename == "xl/worksheets/sheet1.xml":
            xml = link_newer_bar(link_newer_bar(with_results(body.decode(), results), BAR.format(1)), BAR.format(2))
            bars = [(BAR.format(1), f"B2:B{LAST}", 1), (BAR.format(2), f"C2:C{LAST}", 0)]
            body = xml.replace("</worksheet>", extensions(bars, lines) + "</worksheet>").encode()
        if item.filename == "xl/worksheets/sheet2.xml":
            xml = link_newer_bar(with_results(body.decode(), wide_results), BAR.format(3))
            group = sparklines("line", "Marks", "C", range(2, 7))
            body = xml.replace("</worksheet>", extensions([(BAR.format(3), "A2:A6", 0)], group) + "</worksheet>").encode()
        out.writestr(item, body)
