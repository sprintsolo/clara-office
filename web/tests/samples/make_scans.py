# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==12.0.0"]
# ///
"""Makes ocr/*.png, pages as a scanner would give them, and ocr/words.tsv with the page, line, text and box of each word."""
import gzip
import math
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
FONT = gzip.decompress((HERE / "../../pdf/ClaraSansKR-Regular.ttf.gz").read_bytes())
PAPER = 250
INK = 25
A4 = (595, 842)

NOTICE = [
    "회원 여러분께 드리는 2026년 하반기 시설 이용 안내입니다. 새로 고친 규칙은 10월 5일부터 적용하며, 그 전에 예약한 분은 이전 요금을 그대로 냅니다.",
    "The reading room opens at 09:30 and closes at 21:00 on weekdays. Please return borrowed books within 14 days, or renew them online before the due date.",
    "1. 수영장은 매월 첫째 월요일에 쉽니다. 물을 갈고 바닥을 닦는 데 하루가 걸리기 때문입니다.",
    "2. 강당을 빌리려면 사용일 7일 전까지 신청서와 함께 보증금 150,000원을 내야 합니다.",
    "3. 주차장은 두 시간까지 무료이고, 그 뒤로는 30분마다 1,000원씩 더 받습니다. (장애인 차량은 50% 할인)",
    "문의는 안내 창구나 전화 031-555-0142, 전자우편 help@example.org 로 해 주십시오. 답은 이틀 안에 드립니다.",
    "Lockers are free for members. Bring your own padlock and take everything home at night, because the staff empties every locker at 22:00.",
    "작은 도서관의 새 책 48권은 다음 주 화요일부터 빌릴 수 있습니다. 한 사람이 한 번에 다섯 권까지 가져갈 수 있고, 어린이는 부모와 같이 와야 합니다.",
]
LEFT_COLUMN = [
    "바람이 많이 부는 섬에서는 집을 낮게 짓는다. 돌로 담을 쌓고 지붕은 굵은 줄로 단단히 묶어 둔다.",
    "마을 사람들은 겨울이 오기 전에 줄을 새로 꼬아 헌 줄과 바꾼다. 이 일은 하루에 끝나지 않는다.",
    "담에는 구멍이 많아서 바람이 그 사이로 빠져나간다. 그래서 큰 바람에도 쉽게 무너지지 않는다.",
]
RIGHT_COLUMN = [
    "A small harbour lies on the south side of the island. Twelve boats leave before sunrise and come back at noon.",
    "The market sells fish, salt and dried seaweed. Visitors can taste 5 kinds of soup for 8,000 won.",
    "In spring the fields turn yellow, and the path along the coast is 26.4 km long from end to end.",
]
TABLE = [
    ["번호", "품목", "수량", "금액"],
    ["1", "사무용 의자", "24", "1,234,000"],
    ["2", "회의 탁자", "6", "2,790,000"],
    ["3", "책꽂이 선반", "118", "3,540,600"],
    ["4", "LED 조명 기구", "75", "987,500"],
    ["5", "창문 가림막", "32", "1,408,000"],
    ["6", "휴대용 확성기", "9", "513,900"],
    ["7", "이동식 칠판", "11", "671,000"],
    ["8", "안내 표지판", "40", "260,800"],
    ["9", "합계 금액", "315", "11,405,800"],
]
SMALL_PRINT = [
    "제1조(목적) 이 약관은 회사가 제공하는 보관 서비스를 이용할 때 회사와 고객의 권리와 의무를 정하는 것을 목적으로 한다.",
    "제2조(보관 기간) 보관 기간은 계약일부터 90일이며, 만료 5일 전까지 알리지 않으면 같은 조건으로 30일씩 늘어난다.",
    "제3조(요금) 요금은 상자 1개에 월 4,900원이고 부가가치세 10%는 따로 받는다. 늦게 내면 연 6.5%의 이자를 더한다.",
    "Article 4 (Liability) The company pays for loss or damage up to 300,000 won per box, except when the customer hid the contents.",
]


def inked(word: str, font: ImageFont.FreeTypeFont, x: float, y: float) -> list[float]:
    letters, (left, top) = font.getmask2(word, "L", anchor="ls")
    ink = letters.getbbox()
    return [x + left + ink[0], y + top + ink[1], x + left + ink[2], y + top + ink[3]]


class Page:
    def __init__(self, dpi: int, height: int = A4[1], font: bytes = FONT):
        self.scale = dpi / 72
        self.size = (round(A4[0] * self.scale), round(height * self.scale))
        self.picture = Image.new("L", self.size, PAPER)
        self.draw = ImageDraw.Draw(self.picture)
        self.font = font
        self.lines = []

    def letters(self, points: float) -> ImageFont.FreeTypeFont:
        return ImageFont.truetype(BytesIO(self.font), points * self.scale)

    def line(self, words: list[str], left: float, baseline: float, points: float, space: float | None = None) -> None:
        font = self.letters(points)
        space = font.getlength(" ") if space is None else space
        x, y = left * self.scale, baseline * self.scale
        written = []
        for word in words:
            self.draw.text((x, y), word, INK, font, anchor="ls")
            written.append({"text": word, "box": inked(word, font, x, y)})
            x += font.getlength(word) + space
        self.lines.append(written)

    def paragraph(self, text: str, left: float, right: float, top: float, points: float, spaced=1.6, even=False) -> float:
        font = self.letters(points)
        space = font.getlength(" ")
        width = (right - left) * self.scale
        rows, row = [], []
        for word in text.split(" "):
            if row and font.getlength(" ".join([*row, word])) > width:
                rows.append(row)
                row = []
            row.append(word)
        for index, row in enumerate([*rows, row]):
            baseline = top + points + index * points * spaced
            if even and index < len(rows) and len(row) > 1:
                free = width - sum(map(font.getlength, row))
                self.line(row, left, baseline, points, free / (len(row) - 1))
            else:
                self.line(row, left, baseline, points, space)
        return top + (len(rows) + 1) * points * spaced

    def turned(self, degrees: float) -> "Page":
        """Turns the page clockwise. A box keeps its size and moves with its middle."""
        self.picture = self.picture.rotate(-degrees, Image.Resampling.BICUBIC, fillcolor=PAPER)
        angle = math.radians(degrees)
        middle_x, middle_y = self.size[0] / 2, self.size[1] / 2
        for word in (word for line in self.lines for word in line):
            left, top, right, bottom = word["box"]
            across, down = (left + right) / 2 - middle_x, (top + bottom) / 2 - middle_y
            x = middle_x + across * math.cos(angle) - down * math.sin(angle)
            y = middle_y + across * math.sin(angle) + down * math.cos(angle)
            half_width, half_height = (right - left) / 2, (bottom - top) / 2
            word["box"] = [x - half_width, y - half_height, x + half_width, y + half_height]
        return self


def notice(dpi=175, points=11, **options) -> Page:
    page = Page(dpi, **options)
    page.line(["시설", "이용", "안내"], 230, 90, 20)
    top = 120
    for text in NOTICE:
        top = page.paragraph(text, 60, 535, top, points) + 6
    return page


def columns(dpi=175, points=10, **options) -> Page:
    page = Page(dpi, height=440, **options)
    page.line("섬 마을 이야기 Island Notes".split(), 180, 60, 18)
    for texts, left, right in ((LEFT_COLUMN, 55, 285), (RIGHT_COLUMN, 310, 540)):
        top = 90
        for text in texts:
            top = page.paragraph(text, left, right, top, points, even=True) + 5
    return page


def table(dpi=175, points=11, rows=TABLE, **options) -> Page:
    page = Page(dpi, height=440, **options)
    page.line("2026년 비품 구입 내역".split(), 60, 60, 15)
    edges = [60, 120, 300, 390, 535]
    top, height = 85, 30
    font = page.letters(points)
    for index in range(len(rows) + 1):
        y = (top + index * height) * page.scale
        page.draw.line([(edges[0] * page.scale, y), (edges[-1] * page.scale, y)], INK, 2)
    for x in edges:
        ends = [(x * page.scale, y * page.scale) for y in (top, top + height * len(rows))]
        page.draw.line(ends, INK, 2)
    for index, row in enumerate(rows):
        for column, text in enumerate(row):
            is_number = index > 0 and column in (2, 3)
            left = edges[column + 1] - 8 - font.getlength(text) / page.scale if is_number else edges[column] + 8
            page.line(text.split(), left, top + index * height + 19, points)
    return page


def small_print(dpi=200, points=8.5, **options) -> Page:
    page = Page(dpi, height=300, **options)
    top = 40
    for text in SMALL_PRINT:
        top = page.paragraph(text, 60, 535, top, points) + 4
    return page


def main() -> None:
    pages = {
        "notice": notice(),
        "columns": columns(),
        "table": table(),
        "table-turned-right": table().turned(1.5),
        "columns-turned-left": columns().turned(-1.5),
        "small-print": small_print(),
    }
    output = HERE / "ocr"
    output.mkdir(exist_ok=True)
    rows = []
    for name, page in pages.items():
        grey_levels = page.picture.point(lambda level: level // 17 * 17).quantize(16, dither=Image.Dither.NONE)
        grey_levels.save(output / f"{name}.png", optimize=True)
        for number, line in enumerate(page.lines):
            for word in line:
                rows.append([name, number, word["text"], *(round(edge, 1) for edge in word["box"])])
    lines = ["\t".join(map(str, row)) + "\n" for row in rows]
    (output / "words.tsv").write_text("".join(lines), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
