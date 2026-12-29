# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==11.3.0"]
# ///
"""Makes the Word samples: `uv run make_docx.py`. Every name and number in them is invented."""
import io
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

here = Path(__file__).parent

XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
OOXML = "http://schemas.openxmlformats.org"
OFFICE = f"{OOXML}/officeDocument/2006"
MICROSOFT = "http://schemas.microsoft.com/office"
NS = " ".join(f'xmlns:{prefix}="{uri}"' for prefix, uri in {
    "w": f"{OOXML}/wordprocessingml/2006/main",
    "r": f"{OFFICE}/relationships",
    "wp": f"{OOXML}/drawingml/2006/wordprocessingDrawing",
    "a": f"{OOXML}/drawingml/2006/main",
    "pic": f"{OOXML}/drawingml/2006/picture",
    "mc": f"{OOXML}/markup-compatibility/2006",
    "wps": f"{MICROSOFT}/word/2010/wordprocessingShape",
    "w14": f"{MICROSOFT}/word/2010/wordml",
    "w15": f"{MICROSOFT}/word/2012/wordml",
    "v": "urn:schemas-microsoft-com:vml",
    "o": "urn:schemas-microsoft-com:office:office",
}.items()) + ' mc:Ignorable="w14 w15"'
WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml"
FONT = '<w:rFonts w:ascii="맑은 고딕" w:eastAsia="맑은 고딕" w:hAnsi="맑은 고딕" w:cs="Times New Roman"/>'
MM = 36000


def run(text, props=""):
    return f'<w:r>{f"<w:rPr>{props}</w:rPr>" if props else ""}<w:t xml:space="preserve">{text}</w:t></w:r>'


def para(*content, style="", props=""):
    props = (f'<w:pStyle w:val="{style}"/>' if style else "") + props
    runs = "".join(c if c.startswith("<") else run(c) for c in content)
    return f'<w:p>{f"<w:pPr>{props}</w:pPr>" if props else ""}{runs}</w:p>'


def heading(text, level=1):
    return para(text, style=f"Heading{level}")


def field(code, shown):
    def mark(kind):
        return f'<w:r><w:fldChar w:fldCharType="{kind}"/></w:r>'
    return (f'{mark("begin")}<w:r><w:instrText xml:space="preserve"> {code} </w:instrText></w:r>'
            f'{mark("separate")}{run(shown)}{mark("end")}')


def table(rows, widths):
    def cell(text, width, head):
        shade = '<w:shd w:val="clear" w:color="auto" w:fill="DCE6F1"/>' if head else ""
        words = run(text, "<w:b/><w:bCs/>") if head else run(text)
        body = para(words, props='<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>')
        return (f'<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/>{shade}<w:vAlign w:val="center"/></w:tcPr>'
                f'{body}</w:tc>')

    def line(cells, head):
        props = f'<w:trPr><w:cantSplit/>{"<w:tblHeader/>" if head else ""}</w:trPr>'
        return f'<w:tr>{props}{"".join(cell(t, w, head) for t, w in zip(cells, widths, strict=True))}</w:tr>'
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in widths)
    return (f'<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="{sum(widths)}" w:type="dxa"/>'
            f'<w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1"'
            f' w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>'
            f'{"".join(line(cells, i == 0) for i, cells in enumerate(rows))}</w:tbl>')


def uncompressed_bars(heights, color, size=(240, 144)):
    image = Image.new("RGB", size, "#f4f6f9")
    draw = ImageDraw.Draw(image)
    step = (size[0] - 20) // len(heights)
    for i, height in enumerate(heights):
        left = 14 + i * step
        draw.rectangle((left, size[1] - 12 - height, left + step - 10, size[1] - 12), fill=color)
    draw.line((8, size[1] - 11, size[0] - 8, size[1] - 11), fill="#404040", width=2)
    data = io.BytesIO()
    image.save(data, "PNG", compress_level=0)
    return data.getvalue()


def picture(number, alt, width_mm=80):
    extent = f'cx="{width_mm * MM}" cy="{width_mm * MM * 3 // 5}"'
    drawing = (
        f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent {extent}/>'
        f'<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="{number}" name="그림 {number}" descr="{alt}"/>'
        f'<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
        f'<a:graphic><a:graphicData uri="{OOXML}/drawingml/2006/picture"><pic:pic>'
        f'<pic:nvPicPr><pic:cNvPr id="{number}" name="image{number}.png"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="rIdImage{number}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
        f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext {extent}/></a:xfrm>'
        f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
        f'</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')
    return para(drawing, props='<w:keepNext/><w:jc w:val="center"/>')


def text_box(number, lines, width_mm=62, height_mm=30):
    story = "".join(para(t, props='<w:spacing w:after="60" w:line="240" w:lineRule="auto"/>') for t in lines)
    story = f"<w:txbxContent>{story}</w:txbxContent>"
    extent = f'cx="{width_mm * MM}" cy="{height_mm * MM}"'
    points = f"width:{width_mm * 72 / 25.4:.2f}pt;height:{height_mm * 72 / 25.4:.2f}pt"
    return (
        f'<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>'
        f'<wp:anchor distT="45720" distB="45720" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264"'
        f' behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
        f'<wp:positionH relativeFrom="margin"><wp:align>right</wp:align></wp:positionH>'
        f'<wp:positionV relativeFrom="paragraph"><wp:posOffset>45720</wp:posOffset></wp:positionV>'
        f'<wp:extent {extent}/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/>'
        f'<wp:docPr id="{number}" name="Text Box {number}"/><wp:cNvGraphicFramePr/>'
        f'<a:graphic><a:graphicData uri="{MICROSOFT}/word/2010/wordprocessingShape"><wps:wsp>'
        f'<wps:cNvSpPr txBox="1"/><wps:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/><a:ext {extent}/></a:xfrm>'
        f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFF8E1"/></a:solidFill>'
        f'<a:ln w="9525"><a:solidFill><a:srgbClr val="B08900"/></a:solidFill><a:miter lim="800000"/></a:ln></wps:spPr>'
        f'<wps:txbx>{story}</wps:txbx><wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720"'
        f' rIns="91440" bIns="45720" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr>'
        f'</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>'
        f'<mc:Fallback><w:pict><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202"'
        f' path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/>'
        f'<v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>'
        f'<v:shape id="Text Box {number}" o:spid="_x0000_s1026" type="#_x0000_t202" style="position:absolute;'
        f'margin-left:0;margin-top:3.6pt;{points};z-index:251659264;visibility:visible;mso-wrap-style:square;'
        f'mso-position-horizontal:right;mso-position-horizontal-relative:margin;'
        f'mso-position-vertical:absolute;mso-position-vertical-relative:text;v-text-anchor:top"'
        f' fillcolor="#fff8e1" strokecolor="#b08900"><v:textbox>{story}</v:textbox>'
        f'<w10:wrap xmlns:w10="urn:schemas-microsoft-com:office:word" type="topAndBottom" anchorx="margin"/>'
        f'</v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>')


def style(kind, id, name, props, default=False):
    flag = ' w:default="1"' if default else ""
    return (f'<w:style w:type="{kind}"{flag} w:styleId="{id}">'
            f'<w:name w:val="{name}"/>{props}</w:style>')


def heading_style(level, size, before):
    return style("paragraph", f"Heading{level}", f"heading {level}",
                 f'<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>'
                 f'<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="{before}" w:after="80"/>'
                 f'<w:jc w:val="left"/><w:outlineLvl w:val="{level - 1}"/></w:pPr>'
                 f'<w:rPr><w:b/><w:bCs/><w:color w:val="1F3864"/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/></w:rPr>')


def small_text_style(id, name, props=""):
    return style("paragraph", id, name, f'<w:basedOn w:val="Normal"/><w:uiPriority w:val="99"/><w:pPr>{props}'
                 f'<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>'
                 f'<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>')


TABS = '<w:tabs><w:tab w:val="center" w:pos="4513"/><w:tab w:val="right" w:pos="9026"/></w:tabs>'
CELL_EDGES = "".join(f'<w:{edge} w:w="{width}" w:type="dxa"/>'
                     for edge, width in (("top", 0), ("left", 108), ("bottom", 0), ("right", 108)))
BORDERS = "".join(f'<w:{edge} w:val="single" w:sz="4" w:space="0" w:color="808080"/>'
                  for edge in ("top", "left", "bottom", "right", "insideH", "insideV"))
STYLES = "".join([
    f'<w:docDefaults><w:rPrDefault><w:rPr>{FONT}<w:kern w:val="2"/><w:sz w:val="20"/><w:szCs w:val="22"/>'
    f'<w:lang w:val="en-US" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'
    f'<w:spacing w:after="160" w:line="259" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:pPrDefault></w:docDefaults>',
    style("paragraph", "Normal", "Normal", '<w:qFormat/><w:pPr><w:widowControl w:val="0"/><w:wordWrap w:val="0"/>'
          '<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/></w:pPr>', default=True),
    style("character", "DefaultParagraphFont", "Default Paragraph Font",
          '<w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/>', default=True),
    style("table", "TableNormal", "Normal Table", '<w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>'
          f'<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar>{CELL_EDGES}</w:tblCellMar></w:tblPr>', default=True),
    style("paragraph", "Title", "Title", '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/>'
          '<w:qFormat/><w:pPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr>'
          '<w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>'),
    heading_style(1, 28, 360),
    heading_style(2, 24, 240),
    style("paragraph", "Caption", "caption", '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="35"/>'
          '<w:qFormat/><w:pPr><w:spacing w:before="60" w:after="200"/><w:jc w:val="center"/></w:pPr>'
          '<w:rPr><w:b/><w:bCs/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>'),
    style("table", "TableGrid", "Table Grid", '<w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/>'
          f'<w:tblPr><w:tblBorders>{BORDERS}</w:tblBorders></w:tblPr>'),
    small_text_style("Header", "header", TABS),
    small_text_style("Footer", "footer", TABS),
    small_text_style("FootnoteText", "footnote text"),
    small_text_style("CommentText", "annotation text"),
    style("character", "FootnoteReference", "footnote reference",
          '<w:uiPriority w:val="99"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr>'),
    style("character", "CommentReference", "annotation reference",
          '<w:uiPriority w:val="99"/><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>'),
])

COLORS = {"dk1": "000000", "lt1": "FFFFFF", "dk2": "44546A", "lt2": "E7E6E6", "accent1": "4472C4", "accent2": "ED7D31",
          "accent3": "A5A5A5", "accent4": "FFC000", "accent5": "5B9BD5", "accent6": "70AD47", "hlink": "0563C1",
          "folHlink": "954F72"}
FACES = '<a:latin typeface="맑은 고딕"/><a:ea typeface="맑은 고딕"/><a:cs typeface=""/>'
FILL = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
THEME = (
    f'{XML}<a:theme xmlns:a="{OOXML}/drawingml/2006/main" name="Office 테마"><a:themeElements><a:clrScheme name="Office">'
    + "".join(f'<a:{name}><a:srgbClr val="{value}"/></a:{name}>' for name, value in COLORS.items())
    + f'</a:clrScheme><a:fontScheme name="Office"><a:majorFont>{FACES}</a:majorFont><a:minorFont>{FACES}</a:minorFont>'
    f'</a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>{FILL * 3}</a:fillStyleLst><a:lnStyleLst>'
    + "".join(f'<a:ln w="{width}">{FILL}</a:ln>' for width in (6350, 12700, 19050))
    + f'</a:lnStyleLst><a:effectStyleLst>{"<a:effectStyle><a:effectLst/></a:effectStyle>" * 3}</a:effectStyleLst>'
    f'<a:bgFillStyleLst>{FILL * 3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>')

COLOR_MAP = ('w:bg1="light1" w:t1="dark1" w:bg2="light2" w:t2="dark2" w:accent1="accent1" w:accent2="accent2"'
             ' w:accent3="accent3" w:accent4="accent4" w:accent5="accent5" w:accent6="accent6"'
             ' w:hyperlink="hyperlink" w:followedHyperlink="followedHyperlink"')


def settings(notes):
    separators = '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' if notes else ""
    options = {"compatibilityMode": 15, "overrideTableStyleFontSizeAndJustification": 1,
               "enableOpenTypeFeatures": 1, "doNotFlipMirrorIndents": 1, "differentiateMultirowTableHeaders": 1}
    compat = "".join(f'<w:compatSetting w:name="{name}" w:uri="{MICROSOFT}/word" w:val="{value}"/>'
                     for name, value in options.items())
    return (f'<w:zoom w:percent="100"/><w:bordersDoNotSurroundHeader/><w:bordersDoNotSurroundFooter/>'
            f'<w:defaultTabStop w:val="800"/><w:characterSpacingControl w:val="doNotCompress"/>{separators}'
            f'<w:compat><w:spaceForUL/><w:balanceSingleByteDoubleByteWidth/><w:doNotLeaveBackslashAlone/><w:ulTrailSpace/>'
            f'<w:doNotExpandShiftReturn/><w:adjustLineHeightInTable/><w:useFELayout/>{compat}</w:compat>'
            f'<w:themeFontLang w:val="en-US" w:eastAsia="ko-KR"/><w:clrSchemeMapping {COLOR_MAP}/>'
            f'<w:decimalSymbol w:val="."/><w:listSeparator w:val=","/>')


def part(root, content):
    return f"{XML}<{root} {NS}>{content}</{root}>"


def footnotes(notes):
    def line(id, kind, mark):
        spacing = '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>'
        return f'<w:footnote w:type="{kind}" w:id="{id}">{para(f"<w:r><w:{mark}/></w:r>", props=spacing)}</w:footnote>'
    mark = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>'
    return line(-1, "separator", "separator") + line(0, "continuationSeparator", "continuationSeparator") + "".join(
        f'<w:footnote w:id="{i}">{para(mark, " " + text, style="FootnoteText")}</w:footnote>'
        for i, text in enumerate(notes, 1))


def note(id):
    return f'<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="{id}"/></w:r>'


def save(name, title, author, body, *, footer, header="", notes=(), pictures=(), parts=()):
    word = [
        ("styles.xml", part("w:styles", STYLES), f"{WORD_TYPE}.styles+xml", f"{OFFICE}/relationships/styles"),
        ("settings.xml", part("w:settings", settings(notes)), f"{WORD_TYPE}.settings+xml", f"{OFFICE}/relationships/settings"),
        ("theme/theme1.xml", THEME, "application/vnd.openxmlformats-officedocument.theme+xml", f"{OFFICE}/relationships/theme"),
        ("footer1.xml", part("w:ftr", footer), f"{WORD_TYPE}.footer+xml", f"{OFFICE}/relationships/footer"),
    ]
    if header:
        word.append(("header1.xml", part("w:hdr", header), f"{WORD_TYPE}.header+xml", f"{OFFICE}/relationships/header"))
    if notes:
        word.append(("footnotes.xml", part("w:footnotes", footnotes(notes)), f"{WORD_TYPE}.footnotes+xml",
                     f"{OFFICE}/relationships/footnotes"))
    word += parts
    ids = {file: f"rId{i}" for i, (file, *_) in enumerate(word, 1)}
    links = [(ids[file], kind, file) for file, _, _, kind in word]
    links += [(f"rIdImage{i}", f"{OFFICE}/relationships/image", f"media/image{i}.png") for i in range(1, len(pictures) + 1)]
    section = "".join(f'<w:{kind}Reference w:type="default" r:id="{ids[f"{kind}1.xml"]}"/>'
                      for kind in ("header", "footer") if f"{kind}1.xml" in ids)
    section += ('<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1440" w:bottom="1440" w:left="1440"'
                ' w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425"/><w:docGrid w:linePitch="360"/>')
    core_type = "application/vnd.openxmlformats-package.core-properties+xml"
    app_type = "application/vnd.openxmlformats-officedocument.extended-properties+xml"
    types = [("/word/document.xml", f"{WORD_TYPE}.document.main+xml"), ("/docProps/core.xml", core_type),
             ("/docProps/app.xml", app_type)] + [(f"/word/{file}", kind) for file, _, kind, _ in word]

    def relationships(items):
        return (f'{XML}<Relationships xmlns="{OOXML}/package/2006/relationships">'
                + "".join(f'<Relationship Id="{id}" Type="{kind}" Target="{to}"/>' for id, kind, to in items)
                + "</Relationships>")
    entries = {
        "[Content_Types].xml": f'{XML}<Types xmlns="{OOXML}/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
        + "".join(f'<Override PartName="{at}" ContentType="{kind}"/>' for at, kind in types) + "</Types>",
        "_rels/.rels": relationships([
            ("rId1", f"{OFFICE}/relationships/officeDocument", "word/document.xml"),
            ("rId2", f"{OOXML}/package/2006/relationships/metadata/core-properties", "docProps/core.xml"),
            ("rId3", f"{OFFICE}/relationships/extended-properties", "docProps/app.xml")]),
        "word/document.xml": part("w:document", f"<w:body>{body}<w:sectPr>{section}</w:sectPr></w:body>"),
        "word/_rels/document.xml.rels": relationships(links),
        **{f"word/{file}": xml for file, xml, _, _ in word},
        **{f"word/media/image{i}.png": data for i, data in enumerate(pictures, 1)},
        "docProps/core.xml": f'{XML}<cp:coreProperties xmlns:cp="{OOXML}/package/2006/metadata/core-properties"'
        ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
        ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{title}</dc:title><dc:creator>{author}</dc:creator><cp:lastModifiedBy>{author}</cp:lastModifiedBy>"
        "<cp:revision>1</cp:revision>"
        + "".join(f'<dcterms:{when} xsi:type="dcterms:W3CDTF">2026-03-02T09:00:00Z</dcterms:{when}>'
                  for when in ("created", "modified")) + "</cp:coreProperties>",
        "docProps/app.xml": f'{XML}<Properties xmlns="{OFFICE}/extended-properties">'
        "<Application>Microsoft Office Word</Application><AppVersion>16.0000</AppVersion></Properties>",
    }
    with zipfile.ZipFile(here / name, "w") as package:
        for path, data in entries.items():
            entry = zipfile.ZipInfo(path, (1980, 1, 1, 0, 0, 0))
            entry.compress_type, entry.create_system = zipfile.ZIP_DEFLATED, 0
            package.writestr(entry, data, compresslevel=9)


def page_footer(pages):
    return para(run("- "), field("PAGE", "1"), run(" / "), field("NUMPAGES", str(pages)), run(" -"),
                style="Footer", props='<w:jc w:val="center"/>')


def make_report():
    shops = [
        ["지점", "입고 건수", "평균 처리 시간", "오배송률", "담당"],
        ["동부센터", "12,480건", "38분", "0.42%", "윤가온"],
        ["서부센터", "9,615건", "44분", "0.61%", "차도윤"],
        ["남부센터", "7,302건", "51분", "0.88%", "표하람"],
        ["북부센터", "5,947건", "47분", "0.73%", "국시현"],
        ["합계", "35,344건", "44분", "0.62%", "물류기획팀"],
    ]
    plan = [
        ["단계", "기간", "할 일", "예산"],
        ["1단계", "7월 ~ 8월", "동부센터에 자동 분류기 두 대를 시험 설치", "1억 2,000만 원"],
        ["2단계", "9월 ~ 10월", "서부센터와 남부센터의 적재 구역을 다시 배치", "8,400만 원"],
        ["3단계", "11월", "네 센터의 재고 화면을 하나로 통합", "5,600만 원"],
        ["4단계", "12월", "효과를 재고 다음 해 계획에 반영", "900만 원"],
    ]
    body = [
        para("2026년 상반기 물류 운영 보고서", style="Title"),
        para("새들녘유통 물류기획팀 · 작성 윤가온 · 2026년 7월 6일", props='<w:jc w:val="center"/>'),
        heading("1. 요약"),
        para("상반기에는 네 개 물류센터에서 모두 35,344건의 입고를 처리했고, 이는 지난해 같은 기간보다 11.8% 늘어난 물량이다."),
        para("물량이 늘었는데도 평균 처리 시간은 50분에서 44분으로 줄었다. 동부센터가 3월부터 시작한 구역별 선입고 방식이 가장 크게 이바지했다."),
        para("오배송률은 0.62%로 목표인 0.50%에 미치지 못했다.", note(1), " 남부센터의 오배송이 전체의 30%에 가까우므로 하반기에는 이곳을 먼저 고친다."),
        heading("2. 센터별 실적"),
        heading("2.1 입고와 처리 시간", 2),
        para(text_box(10, ["핵심 지표 한눈에 보기", "처리 시간 44분, 지난해보다 6분 단축", "오배송률 0.62%, 목표까지 0.12%p"])),
        para("동부센터는 입고 건수와 처리 시간 모두에서 가장 좋은 결과를 냈다. 오전에 들어오는 물량을 품목군마다 다른 문으로 나누어 받으면서 하역장 앞에서 기다리는 시간이 하루 평균 70분 줄었다."),
        para("서부센터는 4월에 지게차 두 대를 바꾸느라 열흘 동안 처리량이 떨어졌지만, 5월부터 평소 수준을 되찾았다. 새 장비는 충전 시간이 짧아 야간 작업에도 쓸 수 있다."),
        heading("2.2 월별 물량", 2),
        para("월별로는 5월 물량이 가장 많았다. 봄맞이 행사와 연휴 전 주문이 겹치면서 하루 입고가 처음으로 400건을 넘은 날이 엿새였다."),
        picture(1, "1월부터 6월까지의 월별 입고 건수 막대그래프"),
        para("그림 1. 월별 입고 건수", style="Caption"),
        para("6월에는 물량이 조금 줄었지만 1월보다는 여전히 많다. 하반기에도 이 흐름이 이어진다고 보고 인력 계획을 세웠다."),
        heading("2.3 센터별 비교", 2),
        para("아래 표는 센터마다 상반기 입고 건수와 평균 처리 시간, 오배송률을 정리한 것이다."),
        para("표 1. 센터별 상반기 실적", style="Caption", props="<w:keepNext/>"),
        table(shops, [1700, 1900, 1900, 1700, 1826]),
        para("표에서 보듯 처리 시간이 긴 센터일수록 오배송률도 높다. 서두르다 생긴 실수보다 물건을 찾아 헤매는 시간이 문제라는 뜻이다.", props='<w:spacing w:before="200"/>'),
        heading("3. 문제와 원인"),
        heading("3.1 남부센터 오배송", 2),
        para("남부센터에서 생긴 오배송 64건을 하나씩 살펴본 결과, 41건은 비슷한 포장의 상품을 같은 선반에 둔 것이 원인이었다."),
        para("나머지 23건은 송장을 손으로 옮겨 적는 과정에서 생겼다.", note(2), " 이 작업은 다른 센터에서는 이미 없앤 절차다."),
        picture(2, "네 센터의 오배송률을 비교한 막대그래프"),
        para("그림 2. 센터별 오배송률", style="Caption"),
        heading("3.2 재고 화면이 서로 다름", 2),
        para("센터마다 재고를 보는 화면이 달라서 한 센터의 담당자가 다른 센터를 도우러 가면 화면부터 새로 익혀야 한다. 5월에 북부센터를 지원한 직원 여덟 명은 첫날 처리량이 평소의 절반에 그쳤다."),
        para("화면이 다르면 숫자를 세는 기준도 달라진다. 동부센터는 검수를 마친 때를, 남부센터는 하역을 마친 때를 입고 시각으로 적고 있어 본사에서 두 센터를 바로 견주기 어렵다."),
        heading("4. 하반기 계획"),
        para("하반기에는 네 단계로 나누어 개선을 진행한다. 각 단계가 끝날 때마다 결과를 재고, 기대에 못 미치면 다음 단계를 늦춘다."),
        para("표 2. 하반기 단계별 계획", style="Caption", props="<w:keepNext/>"),
        table(plan, [1100, 1600, 4326, 2000]),
        para("전체 예산은 2억 6,900만 원이며 이 가운데 자동 분류기 임차료가 절반에 가깝다. 시험 설치 결과가 나쁘면 두 달 안에 위약금 없이 돌려줄 수 있다.", props='<w:spacing w:before="200"/>'),
        heading("4.1 기대 효과", 2),
        para("계획대로 진행되면 연말까지 평균 처리 시간은 35분, 오배송률은 0.40%까지 내려갈 것으로 본다."),
        picture(3, "올해 1분기부터 4분기까지의 평균 처리 시간 막대그래프"),
        para("그림 3. 분기별 평균 처리 시간 전망", style="Caption"),
        para("야간 작업을 줄이는 효과도 있다. 낮 동안 처리를 마치면 밤 근무 인원을 지금의 열여섯 명에서 아홉 명으로 줄이고, 나머지는 낮 검수에 배치한다."),
        heading("5. 결정이 필요한 일"),
        para("자동 분류기 임차 계약은 7월 17일까지 결재가 나야 8월 첫 주에 설치할 수 있다."),
        para("남부센터 선반 재배치는 영업을 쉬는 일요일에 하므로, 휴일 근무 수당 640만 원의 사용 승인을 함께 요청한다."),
        para("이 보고서에 대한 의견은 7월 10일까지 물류기획팀 윤가온에게 알려 주기 바란다."),
    ]
    save("report.docx", "2026년 상반기 물류 운영 보고서", "윤가온", "".join(body),
         header=para("새들녘유통 물류기획팀 | 상반기 물류 운영 보고서", style="Header"), footer=page_footer(4),
         notes=["오배송률은 잘못 배송한 건수를 전체 출고 건수로 나눈 값이며, 고객이 주소를 잘못 적은 경우는 뺐다.",
                "송장을 옮겨 적는 절차는 2019년에 전산 장애를 대비해 만든 것으로, 지금은 쓸 까닭이 없다."],
         pictures=[uncompressed_bars([64, 58, 77, 92, 118, 101], "#2f6fdb"), uncompressed_bars([42, 61, 88, 73], "#c2553d"),
                   uncompressed_bars([98, 86, 78, 70], "#3f8f5b")])


HAN, OH = "한서윤", "오태민"


def make_reviewed():
    ids = iter(range(100, 200))

    def change(tag, who, content=""):
        day = 9 if who == HAN else 10
        attributes = f'w:id="{next(ids)}" w:author="{who}" w:date="2026-03-{day:02}T10:30:00Z"'
        return f"<w:{tag} {attributes}>{content}</w:{tag}>" if content else f"<w:{tag} {attributes}/>"

    def insert(who, text):
        return change("ins", who, run(text))

    def delete(who, text):
        return change("del", who, run(text).replace("w:t>", "w:delText>").replace("<w:t ", "<w:delText "))

    def commented(text, *numbers):
        def each(form):
            return "".join(form.format(n) for n in numbers)
        reference = '<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="{}"/></w:r>'
        return (each('<w:commentRangeStart w:id="{}"/>') + run(text) + each('<w:commentRangeEnd w:id="{}"/>')
                + each(reference))
    bold = f"<w:b/><w:bCs/>{change('rPrChange', OH, '<w:rPr/>')}"
    body = [
        para("창고 이용 계약서", style="Title"),
        para("새들녘유통(이하 “갑”)과 물결창고(이하 “을”)는 창고 이용에 관하여 다음과 같이 계약을 맺는다."),
        heading("제1조 (목적)"),
        para("이 계약은 갑이 을의 창고를 이용하는 데 필요한 사항을 정하는 것을 목적으로 한다."),
        heading("제2조 (이용 기간)"),
        para("이용 기간은 2026년 4월 1일부터 ", delete(HAN, "6개월"), insert(HAN, "1년"), "으로 한다. ",
             insert(HAN, "기간이 끝나기 한 달 전까지 서로 알리지 않으면 같은 조건으로 한 번 연장한다.")),
        heading("제3조 (이용료)"),
        para("갑은 매달 ", commented("이용료 320만 원", 0, 1), "을 다음 달 ", delete(OH, "5일"), insert(OH, "10일"), "까지 을에게 낸다."),
        para(run("이용료를 늦게 내면 하루에 0.02%의 지연 이자를 더한다.", bold)),
        heading("제4조 (보관 책임)"),
        para("을은 보관 중인 물건을 ", commented("선량한 관리자의 주의", 2), "로 관리하고, 을의 잘못으로 생긴 손해를 배상한다."),
        para(insert(OH, "을은 보관 중인 물건에 대하여 화재 보험에 가입하고 증권 사본을 갑에게 준다."),
             props=f"<w:rPr>{change('ins', OH)}</w:rPr>"),
        para(delete(HAN, "갑은 언제든지 예고 없이 창고에 들어갈 수 있다."), props=f"<w:rPr>{change('del', HAN)}</w:rPr>"),
        heading("제5조 (계약의 끝)"),
        para("어느 한쪽이 계약을 어기고 14일 안에 바로잡지 않으면 상대방은 계약을 끝낼 수 있다."),
        para("이 계약을 증명하기 위하여 계약서 두 통을 만들어 갑과 을이 한 통씩 보관한다."),
        table([["구분", "갑", "을"], ["상호", "새들녘유통", "물결창고"], ["대표", "한서윤", "오태민"]], [1826, 3600, 3600]),
        para("2026년 3월 16일", props='<w:spacing w:before="200"/><w:jc w:val="center"/>'),
    ]
    remarks = [
        (HAN, "한", "2026-03-09T10:42:00Z", "이용료에 부가가치세가 들어 있는지 분명히 적어 주세요."),
        (OH, "오", "2026-03-10T11:05:00Z", "부가가치세는 따로입니다. 다음 판에 문구를 넣겠습니다."),
        (OH, "오", "2026-03-10T11:20:00Z", "보관 온도 기준도 이 조항에 함께 적으면 좋겠습니다."),
    ]
    mark = '<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:annotationRef/></w:r>'
    comments = "".join(
        f'<w:comment w:id="{i}" w:author="{who}" w:date="{when}" w:initials="{short}">'
        + para(mark, text, style="CommentText").replace("<w:p>", f'<w:p w14:paraId="1A00000{i}" w14:textId="77777777">')
        + "</w:comment>" for i, (who, short, when, text) in enumerate(remarks))
    threads = "".join(f'<w15:commentEx w15:paraId="1A00000{i}"{parent} w15:done="0"/>'
                      for i, parent in enumerate(["", ' w15:paraIdParent="1A000000"', ""]))
    people = "".join(f'<w15:person w15:author="{who}"><w15:presenceInfo w15:providerId="None" w15:userId="{who}"/></w15:person>'
                     for who in (HAN, OH))
    save("reviewed.docx", "창고 이용 계약서", HAN, "".join(body), footer=page_footer(1), parts=[
        ("comments.xml", part("w:comments", comments), f"{WORD_TYPE}.comments+xml", f"{OFFICE}/relationships/comments"),
        ("commentsExtended.xml", part("w15:commentsEx", threads), f"{WORD_TYPE}.commentsExtended+xml",
         f"{MICROSOFT}/2011/relationships/commentsExtended"),
        ("people.xml", part("w15:people", people), f"{WORD_TYPE}.people+xml", f"{MICROSOFT}/2011/relationships/people"),
    ])


TOPICS = ["입고", "검수", "적재", "재고 조사", "포장", "출고", "배송", "반품", "장비 점검", "안전 관리"]
PLACES = ["동부센터", "서부센터", "남부센터", "북부센터", "본사 상황실", "하역장", "냉장 구역"]
SENTENCES = [
    "{place}에서는 {topic} 작업을 시작하기 전에 담당자가 그날의 계획표를 확인하고 필요한 장비를 준비한다.",
    "계획과 다른 점이 있으면 작업을 멈추고 조장에게 알린 뒤 지시를 받는다.",
    "{topic} 기록은 작업을 마친 뒤 30분 안에 전산에 올리고, 종이 기록은 석 달 동안 보관한다.",
    "수량이 맞지 않을 때에는 두 사람이 따로 다시 세어 결과를 견준다.",
    "{place}의 온도와 습도는 두 시간마다 재며, 기준을 벗어나면 바로 관리자에게 전화한다.",
    "처음 맡은 사람은 사흘 동안 경험이 많은 동료와 함께 {topic} 업무를 익힌다.",
    "급한 주문이 들어와도 정해진 순서를 건너뛰지 않으며, 순서를 바꾸려면 책임자의 승인을 받는다.",
    "통로에는 물건을 쌓아 두지 않고, 바닥에 물기가 있으면 먼저 닦은 다음 움직인다.",
    "한 주의 {topic} 결과는 금요일 오후에 모아 {place} 게시판과 공용 문서함에 올린다.",
    "같은 문제가 두 번 생기면 원인을 찾아 절차를 고치고, 고친 내용을 모두에게 알린다.",
    "장비에서 평소와 다른 소리가 나면 전원을 끄고 점검표에 시각과 증상을 적는다.",
]
CHAPTERS, SECTIONS, PARAGRAPHS = 42, 3, 5


def make_long():
    body, pictures = [para("물류센터 업무 편람", style="Title")], []
    number = 0
    for chapter in range(1, CHAPTERS + 1):
        volume, index = divmod(chapter - 1, len(TOPICS))
        topic = TOPICS[index]
        body.append(heading(f"제{chapter}장 {topic} 업무 {volume + 1}"))
        for section in range(1, SECTIONS + 1):
            place = PLACES[(chapter + section) % len(PLACES)]
            body.append(heading(f"{chapter}.{section} {place}의 {topic}", 2))
            for _ in range(PARAGRAPHS):
                number += 1
                picked = [SENTENCES[(number * 3 + k * (number % 5 + 1)) % len(SENTENCES)] for k in range(4 + number % 3)]
                body.append(para(f"문단 {number:04}. " + " ".join(picked).format(place=place, topic=topic)))
            if section == 1:
                body.append(para(f"표 {chapter}. {topic} 점검 항목", style="Caption", props="<w:keepNext/>"))
                rows = [[f"{chapter}-{row}", f"{PLACES[(chapter + row) % len(PLACES)]} {topic} 상태",
                         f"{(chapter * 7 + row * 13) % 90 + 10}건", "매일" if row % 2 else "매주"] for row in range(1, 7)]
                body += [table([["번호", "점검 항목", "기준 건수", "주기"], *rows], [1300, 4326, 1800, 1600])]
            if section == 2 and chapter % 2 == 0:
                shown = chapter // 2
                heights = [(shown * 17 + k * 29) % 95 + 20 for k in range(6)]
                pictures.append(uncompressed_bars(heights, ["#2f6fdb", "#c2553d", "#3f8f5b", "#8a5fbf"][shown % 4]))
                body += [picture(shown, f"{topic} 건수를 나타낸 막대그래프 {shown}"),
                         para(f"그림 {shown}. {topic} 건수 추이", style="Caption")]
    body.append(para("편람의 마지막 문단이다. 여기까지 읽었다면 모든 업무 절차를 확인한 것이다."))
    save("long.docx", "물류센터 업무 편람", "윤가온", "".join(body), footer=page_footer(120), pictures=pictures)


def make_long_text():
    body = [para("물류센터 근무 수칙", style="Title")]
    for chapter in range(1, 114):
        topic, place = TOPICS[chapter % len(TOPICS)], PLACES[chapter % len(PLACES)]
        body.append(heading(f"제{chapter}조 ({topic})"))
        for number in range(1, 7):
            picked = [SENTENCES[(chapter * 5 + number * 3 + k) % len(SENTENCES)] for k in range(5)]
            body.append(para(f"{number}. " + " ".join(picked).format(place=place, topic=topic)))
    save("long-text.docx", "물류센터 근무 수칙", "윤가온", "".join(body), footer=page_footer(113))


make_report()
make_reviewed()
make_long()
make_long_text()
