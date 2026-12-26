import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { strToU8, zipSync } from 'fflate'
import { repository } from '../sides.ts'

export interface ParityFixtures {
  dir: string
  mainDocx: string
  reviewedDocx: string
  snippetDocx: string
  sampleDotx: string
  concordanceDocx: string
  samplePng: string
  recipientsCsv: string
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const WML_NS = `xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${WP}" xmlns:a="${A}" xmlns:pic="${PIC}" xmlns:wps="${WPS}" xmlns:mc="${MC}"`

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of bytes) {
    c ^= byte
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(strToU8(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function makeSamplePng(): Buffer {
  const width = 32
  const height = 32
  const raw = new Uint8Array(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3)
    raw[row] = 0
    for (let x = 0; x < width; x++) {
      const inside = x >= 6 && x < 26 && y >= 6 && y < 26
      const px = row + 1 + x * 3
      raw[px] = inside ? 40 : 255
      raw[px + 1] = inside ? 110 : 255
      raw[px + 2] = inside ? 210 : 255
    }
  }
  const compressed = deflateSync(raw)
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, width)
  v.setUint32(4, height)
  ihdr[8] = 8
  ihdr[9] = 2
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', new Uint8Array(0)),
  ])
}

function makeSimpleDocx(
  paragraphsXml: string,
  extraParts: Record<string, Uint8Array> = {},
  extraRels = '',
  extraContentTypes = '',
  isTemplate = false,
): Uint8Array {
  const mainType = isTemplate
    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml'
    : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Default Extension="png" ContentType="image/png"/>` +
        `<Override PartName="/word/document.xml" ContentType="${mainType}"/>` +
        `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
        `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
        `<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        `${extraContentTypes}</Types>`,
    ),
    '_rels/.rels': strToU8(
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `</Relationships>`,
    ),
    'docProps/core.xml': strToU8(
      `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
        `<dc:title>Parity Sample</dc:title><dc:creator>Tester</dc:creator></cp:coreProperties>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>` +
        `<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>` +
        `${extraRels}</Relationships>`,
    ),
    'word/settings.xml': strToU8(
      `${XML}<w:settings xmlns:w="${W}"><w:defaultTabStop w:val="720"/></w:settings>`,
    ),
    'word/styles.xml': strToU8(
      `${XML}<w:styles xmlns:w="${W}">` +
        `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>` +
        `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
        `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>` +
        `<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>` +
        `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>` +
        `<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/>` +
        `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>` +
        `</w:tblBorders></w:tblPr></w:style></w:styles>`,
    ),
    'word/numbering.xml': strToU8(
      `${XML}<w:numbering xmlns:w="${W}">` +
        `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>` +
        `<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>` +
        `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>` +
        `<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
    ),
    'word/document.xml': strToU8(
      `${XML}<w:document ${WML_NS}><w:body>${paragraphsXml}` +
        `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>` +
        `</w:body></w:document>`,
    ),
    ...extraParts,
  }
  return zipSync(files, { level: 0 })
}

function makeRichMainDocx(pngBytes: Buffer): Uint8Array {
  const inlineImg =
    `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="914400" cy="914400"/><wp:docPr id="10" name="InlinePic" descr="Sample picture"/>` +
    `<a:graphic><a:graphicData uri="${PIC}"><pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="10" name="image1.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rIdImg1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`

  const floatImg =
    `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>914400</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="914400" cy="914400"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="11" name="FloatPic" descr="Floating picture"/>` +
    `<a:graphic><a:graphicData uri="${PIC}"><pic:pic>` +
    `<pic:nvPicPr><pic:cNvPr id="11" name="image2.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rIdImg1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r><w:r><w:t>Floating anchor paragraph.</w:t></w:r></w:p>`

  const textbox = (id: number, name: string, offsetX: number, label: string) =>
    `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${251659000 + id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${offsetX}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="1371600" cy="685800"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="${id}" name="${name}"/>` +
    `<a:graphic><a:graphicData uri="${WPS}"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1371600" cy="685800"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="E8F0FE"/></a:solidFill></wps:spPr>` +
    `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${label}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` +
    `<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"/></wps:wsp></a:graphicData></a:graphic>` +
    `</wp:anchor></w:drawing></w:r>`

  const fieldXml = (instr: string, shown: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`

  const body = [
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="0" w:name="bm1"/><w:r><w:t>Alpha Heading</w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>`,
    `<w:p><w:r><w:t xml:space="preserve">Hello world </w:t></w:r><w:r><w:t>mispelled</w:t></w:r><w:r><w:t xml:space="preserve"> quick brown fox jumps over the lazy dog.</w:t></w:r></w:p>`,
    `<w:p><w:r><w:t>Bravo quick second paragraph for sorting and editing.</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Beta Subheading</w:t></w:r></w:p>`,
    `<w:p><w:r><w:t xml:space="preserve">Visit </w:t></w:r><w:hyperlink r:id="rIdLink1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr><w:t>Example Link</w:t></w:r></w:hyperlink><w:r><w:t xml:space="preserve"> and date </w:t></w:r>${fieldXml('DATE \\@ "yyyy-MM-dd"', '2026-01-02')}<w:r><w:t>.</w:t></w:r></w:p>`,
    `<w:p><w:r><w:t>Note reference paragraph</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:t> and endnote</w:t></w:r><w:r><w:endnoteReference w:id="1"/></w:r><w:r><w:t>.</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet item one</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet item two</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Numbered item one</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Numbered item two</w:t></w:r></w:p>`,
    `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="7200" w:type="dxa"/></w:tblPr>` +
      `<w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="3000"/><w:gridCol w:w="2400"/></w:tblGrid>` +
      `<w:tr><w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Count</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Note</w:t></w:r></w:p></w:tc></w:tr>` +
      `<w:tr><w:tc><w:p><w:r><w:t>Apples</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>10</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Fresh</w:t></w:r></w:p></w:tc></w:tr>` +
      `<w:tr><w:tc><w:p><w:r><w:t>Pears</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>20</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t></w:t></w:r></w:p></w:tc></w:tr>` +
      `<w:tr><w:tc><w:p><w:r><w:t>Total</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t></w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t></w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
    inlineImg,
    floatImg,
    `<w:p>${textbox(20, 'BoxOne', 0, 'Box One')}${textbox(21, 'BoxTwo', 1800000, 'Box Two')}<w:r><w:t>Shapes anchor.</w:t></w:r></w:p>`,
    `<w:p><w:r><w:t>Figure </w:t></w:r>${fieldXml('SEQ Figure \\* ARABIC', '1')}<w:r><w:t>: Sample caption</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdHdr1"/><w:footerReference w:type="default" r:id="rIdFtr1"/>` +
      `<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr>` +
      `<w:r><w:t>End of first section.</w:t></w:r></w:p>`,
    `<w:p><w:r><w:t>Second section body text.</w:t></w:r></w:p>`,
  ].join('')

  const extraParts: Record<string, Uint8Array> = {
    'word/media/image1.png': new Uint8Array(pngBytes),
    'word/header1.xml': strToU8(
      `${XML}<w:hdr xmlns:w="${W}"><w:p><w:r><w:t>Sample Header</w:t></w:r></w:p></w:hdr>`,
    ),
    'word/footer1.xml': strToU8(
      `${XML}<w:ftr xmlns:w="${W}"><w:p><w:r><w:t>Sample Footer</w:t></w:r></w:p></w:ftr>`,
    ),
    'word/footnotes.xml': strToU8(
      `${XML}<w:footnotes xmlns:w="${W}">` +
        `<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>` +
        `<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>` +
        `<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t> First footnote body.</w:t></w:r></w:p></w:footnote></w:footnotes>`,
    ),
    'word/endnotes.xml': strToU8(
      `${XML}<w:endnotes xmlns:w="${W}">` +
        `<w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote>` +
        `<w:endnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:endnote>` +
        `<w:endnote w:id="1"><w:p><w:r><w:endnoteRef/></w:r><w:r><w:t> First endnote body.</w:t></w:r></w:p></w:endnote></w:endnotes>`,
    ),
  }

  const extraRels =
    `<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>` +
    `<Relationship Id="rIdLink1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com" TargetMode="External"/>` +
    `<Relationship Id="rIdHdr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>` +
    `<Relationship Id="rIdFtr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>` +
    `<Relationship Id="rIdFn" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>` +
    `<Relationship Id="rIdEn" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes" Target="endnotes.xml"/>`

  const extraContentTypes =
    `<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>` +
    `<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>` +
    `<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>` +
    `<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>`

  return makeSimpleDocx(body, extraParts, extraRels, extraContentTypes)
}

export function createFixtures(dir: string): ParityFixtures {
  mkdirSync(dir, { recursive: true })
  const pngBytes = makeSamplePng()
  const samplePng = join(dir, 'sample.png')
  writeFileSync(samplePng, pngBytes)

  const mainDocx = join(dir, 'parity-main.docx')
  writeFileSync(mainDocx, makeRichMainDocx(pngBytes))

  const reviewedDocx = join(dir, 'parity-reviewed.docx')
  copyFileSync(join(repository, 'web/tests/samples/reviewed.docx'), reviewedDocx)

  const sampleThemeXml = strToU8(
    `${XML}<a:theme xmlns:a="${A}" name="ParityTheme"><a:themeElements>` +
      `<a:clrScheme name="ParityColors">` +
      `<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>` +
      `<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>` +
      `<a:dk2><a:srgbClr val="1F3864"/></a:dk2>` +
      `<a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>` +
      `<a:accent1><a:srgbClr val="2E75B6"/></a:accent1>` +
      `<a:accent2><a:srgbClr val="C55A11"/></a:accent2>` +
      `<a:accent3><a:srgbClr val="70AD47"/></a:accent3>` +
      `<a:accent4><a:srgbClr val="FFC000"/></a:accent4>` +
      `<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5>` +
      `<a:accent6><a:srgbClr val="7030A0"/></a:accent6>` +
      `<a:hlink><a:srgbClr val="0563C1"/></a:hlink>` +
      `<a:folHlink><a:srgbClr val="954F72"/></a:folHlink>` +
      `</a:clrScheme>` +
      `<a:fontScheme name="ParityFonts">` +
      `<a:majorFont><a:latin typeface="Georgia"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>` +
      `<a:minorFont><a:latin typeface="Verdana"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>` +
      `</a:fontScheme>` +
      `<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>` +
      `<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>` +
      `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
      `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>` +
      `</a:themeElements></a:theme>`,
  )

  const snippetDocx = join(dir, 'snippet.docx')
  writeFileSync(
    snippetDocx,
    makeSimpleDocx(
      `<w:p><w:r><w:t>Inserted snippet paragraph from external file.</w:t></w:r></w:p>`,
      { 'word/theme/theme1.xml': sampleThemeXml },
      `<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`,
      `<Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>`,
    ),
  )

  const sampleDotx = join(dir, 'sample.dotx')
  writeFileSync(
    sampleDotx,
    makeSimpleDocx(
      `<w:p><w:r><w:t>Template starter paragraph.</w:t></w:r></w:p>`,
      {},
      '',
      '',
      true,
    ),
  )

  const concordanceDocx = join(dir, 'concordance.docx')
  writeFileSync(
    concordanceDocx,
    makeSimpleDocx(
      `<w:tbl><w:tblGrid><w:gridCol w:w="3600"/><w:gridCol w:w="3600"/></w:tblGrid>` +
        `<w:tr><w:tc><w:p><w:r><w:t>quick</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Quick Entry</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
    ),
  )

  const recipientsCsv = join(dir, 'recipients.csv')
  writeFileSync(recipientsCsv, 'Name,City\nAlice,Seoul\nBob,Busan\n')

  return {
    dir,
    mainDocx,
    reviewedDocx,
    snippetDocx,
    sampleDotx,
    concordanceDocx,
    samplePng,
    recipientsCsv,
  }
}
