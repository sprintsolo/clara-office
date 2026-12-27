import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { strToU8, zipSync } from 'fflate'

export interface SheetsParityFixtures {
  dir: string
  mainXlsx: string
  surgicalXlsx: string
  mergeSourceXlsx: string
  importCsv: string
  samplePng: string
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing'
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const NS_TC = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments'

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

export function makeSamplePng(): Buffer {
  const width = 32
  const height = 32
  const raw = new Uint8Array(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3)
    raw[row] = 0
    for (let x = 0; x < width; x++) {
      const inside = x >= 5 && x < 27 && y >= 5 && y < 27
      const px = row + 1 + x * 3
      raw[px] = inside ? 33 : 245
      raw[px + 1] = inside ? 115 : 247
      raw[px + 2] = inside ? 70 : 250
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

const STYLES_XML =
  `${XML}<styleSheet xmlns="${NS_MAIN}">` +
  `<numFmts count="1"><numFmt numFmtId="164" formatCode="$#,##0.00"/></numFmts>` +
  `<fonts count="2">` +
  `<font><sz val="11"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="11"/><color rgb="FF1F4E79"/><name val="Calibri"/></font>` +
  `</fonts>` +
  `<fills count="3">` +
  `<fill><patternFill patternType="none"/></fill>` +
  `<fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/></patternFill></fill>` +
  `</fills>` +
  `<borders count="2">` +
  `<border><left/><right/><top/><bottom/><diagonal/></border>` +
  `<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>` +
  `</borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="3">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `</cellXfs>` +
  `</styleSheet>`

const THEME_XML =
  `${XML}<a:theme xmlns:a="${NS_A}" name="Office Theme">` +
  `<a:themeElements>` +
  `<a:clrScheme name="Office">` +
  `<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>` +
  `<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>` +
  `<a:dk2><a:srgbClr val="44546A"/></a:dk2>` +
  `<a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>` +
  `<a:accent1><a:srgbClr val="4472C4"/></a:accent1>` +
  `<a:accent2><a:srgbClr val="ED7D31"/></a:accent2>` +
  `<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>` +
  `<a:accent4><a:srgbClr val="FFC000"/></a:accent4>` +
  `<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5>` +
  `<a:accent6><a:srgbClr val="70AD47"/></a:accent6>` +
  `<a:hlink><a:srgbClr val="0563C1"/></a:hlink>` +
  `<a:folHlink><a:srgbClr val="954F72"/></a:folHlink>` +
  `</a:clrScheme>` +
  `<a:fontScheme name="Office">` +
  `<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>` +
  `<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>` +
  `</a:fontScheme>` +
  `<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>` +
  `</a:themeElements></a:theme>`

const CHART_XML =
  `${XML}<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_REL}">` +
  `<c:chart>` +
  `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Regional Sales</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` +
  `<c:plotArea>` +
  `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
  `<c:ser><c:idx val="0"/><c:order val="0"/>` +
  `<c:tx><c:strRef><c:f>Data!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Sales</c:v></c:pt></c:strCache></c:strRef></c:tx>` +
  `<c:cat><c:strRef><c:f>Data!$A$2:$A$5</c:f><c:strCache><c:ptCount val="4"/><c:pt idx="0"><c:v>East</c:v></c:pt><c:pt idx="1"><c:v>West</c:v></c:pt><c:pt idx="2"><c:v>South</c:v></c:pt><c:pt idx="3"><c:v>East</c:v></c:pt></c:strCache></c:strRef></c:cat>` +
  `<c:val><c:numRef><c:f>Data!$B$2:$B$5</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="4"/><c:pt idx="0"><c:v>100</c:v></c:pt><c:pt idx="1"><c:v>250</c:v></c:pt><c:pt idx="2"><c:v>150</c:v></c:pt><c:pt idx="3"><c:v>100</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>` +
  `<c:axId val="10"/><c:axId val="100"/></c:barChart>` +
  `<c:catAx><c:axId val="10"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="b"/><c:crossAx val="100"/></c:catAx>` +
  `<c:valAx><c:axId val="100"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="l"/><c:majorGridlines/><c:crossAx val="10"/></c:valAx>` +
  `</c:plotArea><c:legend><c:legendPos val="r"/></c:legend><c:plotVisOnly val="1"/>` +
  `</c:chart></c:chartSpace>`

const DRAWING_SUMMARY_XML =
  `${XML}<xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_A}" xmlns:r="${NS_REL}" xmlns:c="${NS_C}">` +
  `<xdr:twoCellAnchor>` +
  `<xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>6</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
  `<xdr:to><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>16</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
  `<xdr:graphicFrame macro="">` +
  `<xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
  `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic>` +
  `</xdr:graphicFrame><xdr:clientData/>` +
  `</xdr:twoCellAnchor>` +
  `<xdr:twoCellAnchor>` +
  `<xdr:from><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
  `<xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>5</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
  `<xdr:pic>` +
  `<xdr:nvPicPr><xdr:cNvPr id="3" name="Picture 1" descr="Parity Picture"/><xdr:cNvPicPr/></xdr:nvPicPr>` +
  `<xdr:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
  `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1200000" cy="1200000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>` +
  `</xdr:pic><xdr:clientData/>` +
  `</xdr:twoCellAnchor>` +
  `<xdr:twoCellAnchor>` +
  `<xdr:from><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>7</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
  `<xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>10</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
  `<xdr:sp macro="" textlink="">` +
  `<xdr:nvSpPr><xdr:cNvPr id="4" name="Shape 1"/><xdr:cNvSpPr/></xdr:nvSpPr>` +
  `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1200000" cy="800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="2F528F"/></a:solidFill></a:ln></xdr:spPr>` +
  `<xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Box One</a:t></a:r></a:p></xdr:txBody>` +
  `</xdr:sp><xdr:clientData/>` +
  `</xdr:twoCellAnchor>` +
  `<xdr:twoCellAnchor>` +
  `<xdr:from><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>11</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
  `<xdr:to><xdr:col>10</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>14</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
  `<xdr:sp macro="" textlink="">` +
  `<xdr:nvSpPr><xdr:cNvPr id="5" name="Shape 2"/><xdr:cNvSpPr/></xdr:nvSpPr>` +
  `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1200000" cy="800000"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="ED7D31"/></a:solidFill></xdr:spPr>` +
  `<xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Box Two</a:t></a:r></a:p></xdr:txBody>` +
  `</xdr:sp><xdr:clientData/>` +
  `</xdr:twoCellAnchor>` +
  `<xdr:twoCellAnchor>` +
  `<xdr:from><xdr:col>11</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>15</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
  `<xdr:to><xdr:col>13</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>18</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
  `<xdr:sp macro="" textlink="">` +
  `<xdr:nvSpPr><xdr:cNvPr id="6" name="Shape 3"/><xdr:cNvSpPr/></xdr:nvSpPr>` +
  `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1200000" cy="800000"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="70AD47"/></a:solidFill></xdr:spPr>` +
  `<xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Box Three</a:t></a:r></a:p></xdr:txBody>` +
  `</xdr:sp><xdr:clientData/>` +
  `</xdr:twoCellAnchor>` +
  `</xdr:wsDr>`

const TABLE_XML =
  `${XML}<table xmlns="${NS_MAIN}" id="1" name="SalesTable" displayName="SalesTable" ref="A1:D5" totalsRowShown="0">` +
  `<autoFilter ref="A1:D5"/>` +
  `<tableColumns count="4">` +
  `<tableColumn id="1" name="Region"/>` +
  `<tableColumn id="2" name="Sales"/>` +
  `<tableColumn id="3" name="Units"/>` +
  `<tableColumn id="4" name="Total"/>` +
  `</tableColumns>` +
  `<tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>` +
  `</table>`

const PIVOT_TABLE_XML =
  `${XML}<pivotTableDefinition xmlns="${NS_MAIN}" name="PivotTable1" cacheId="1" dataCaption="Values">` +
  `<location ref="A3:B7" firstHeaderRow="1" firstDataRow="1" firstDataCol="1" rowPageCount="1" colPageCount="1"/>` +
  `<pivotFields count="5">` +
  `<pivotField axis="axisRow" showAll="0"><items count="4"><item x="0"/><item x="1"/><item x="2"/><item t="default"/></items></pivotField>` +
  `<pivotField dataField="1" showAll="0"/>` +
  `<pivotField showAll="0"/>` +
  `<pivotField showAll="0"/>` +
  `<pivotField axis="axisPage" showAll="0"><items count="4"><item x="0"/><item x="1"/><item x="2"/><item t="default"/></items></pivotField>` +
  `</pivotFields>` +
  `<rowFields count="1"><field x="0"/></rowFields>` +
  `<rowItems count="4"><i><x/></i><i><x v="1"/></i><i><x v="2"/></i><i t="grand"><x/></i></rowItems>` +
  `<pageFields count="1"><pageField fld="4" hier="-1"/></pageFields>` +
  `<colItems count="1"><i/></colItems>` +
  `<dataFields count="1"><dataField name="Sum of Sales" fld="1"/></dataFields>` +
  `</pivotTableDefinition>`

const PIVOT_CACHE_DEF_XML =
  `${XML}<pivotCacheDefinition xmlns="${NS_MAIN}" xmlns:r="${NS_REL}" r:id="rId1" recordCount="4">` +
  `<cacheSource type="worksheet"><worksheetSource ref="A1:E5" sheet="Data"/></cacheSource>` +
  `<cacheFields count="5">` +
  `<cacheField name="Region" numFmtId="0"><sharedItems count="3"><s v="East"/><s v="West"/><s v="South"/></sharedItems></cacheField>` +
  `<cacheField name="Sales" numFmtId="0"><sharedItems/></cacheField>` +
  `<cacheField name="Units" numFmtId="0"><sharedItems/></cacheField>` +
  `<cacheField name="Total" numFmtId="0"><sharedItems/></cacheField>` +
  `<cacheField name="Date" numFmtId="14"><sharedItems count="3"><s v="2026-01-01"/><s v="2026-02-01"/><s v="2026-03-01"/></sharedItems></cacheField>` +
  `</cacheFields>` +
  `</pivotCacheDefinition>`

const PIVOT_CACHE_RELS_XML =
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="${NS_REL}/pivotCacheRecords" Target="pivotCacheRecords1.xml"/>` +
  `</Relationships>`

const PIVOT_CACHE_RECORDS_XML =
  `${XML}<pivotCacheRecords xmlns="${NS_MAIN}" xmlns:r="${NS_REL}" count="4">` +
  `<r><x v="0"/><n v="100"/><n v="10"/><n v="1000"/><x v="0"/></r>` +
  `<r><x v="1"/><n v="250"/><n v="5"/><n v="1250"/><x v="1"/></r>` +
  `<r><x v="2"/><n v="150"/><n v="8"/><n v="1200"/><x v="2"/></r>` +
  `<r><x v="0"/><n v="100"/><n v="10"/><n v="1000"/><x v="0"/></r>` +
  `</pivotCacheRecords>`

const CONNECTIONS_XML =
  `${XML}<connections xmlns="${NS_MAIN}">` +
  `<connection id="1" name="WebRates" type="4" refreshedVersion="8" background="1">` +
  `<webPr url="https://example.com/rates.csv"/>` +
  `</connection>` +
  `</connections>`

const LEGACY_COMMENTS_XML =
  `${XML}<comments xmlns="${NS_MAIN}">` +
  `<authors><author>Tester</author></authors>` +
  `<commentList>` +
  `<comment ref="B2" authorId="0"><text><t>Initial legacy note</t></text></comment>` +
  `<comment ref="B4" authorId="0"><text><t>Second legacy note</t></text></comment>` +
  `<comment ref="C2" authorId="0"><text><t>Check Q1 units</t></text></comment>` +
  `<comment ref="C3" authorId="0"><text><t>Resolved thread</t></text></comment>` +
  `</commentList></comments>`

const LEGACY_VML_XML =
  `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
  `<v:shape id="_x0000_s1025" type="#_x0000_t202" style="position:absolute;visibility:hidden">` +
  `<x:ClientData ObjectType="Note"><x:Row>1</x:Row><x:Column>1</x:Column></x:ClientData>` +
  `</v:shape></xml>`

const PERSONS_XML =
  `${XML}<personList xmlns="${NS_TC}">` +
  `<person displayName="Tester" id="{11111111-1111-1111-1111-111111111111}" userId="tester" providerId="None"/>` +
  `</personList>`

const THREADED_COMMENTS_XML =
  `${XML}<ThreadedComments xmlns="${NS_TC}">` +
  `<threadedComment ref="C2" dT="2026-01-01T00:00:00.00" personId="{11111111-1111-1111-1111-111111111111}" id="{22222222-2222-2222-2222-222222222222}">` +
  `<text>Check Q1 units</text></threadedComment>` +
  `<threadedComment ref="C3" dT="2026-01-02T00:00:00.00" personId="{11111111-1111-1111-1111-111111111111}" id="{33333333-3333-3333-3333-333333333333}" done="1">` +
  `<text>Resolved thread</text></threadedComment>` +
  `</ThreadedComments>`

function buildRichWorkbook(pngBytes: Buffer): Uint8Array {
  const sheet1Xml =
    `${XML}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheetData>` +
    `<row r="1">` +
    `<c r="A1" t="inlineStr" s="1"><is><t>Region</t></is></c>` +
    `<c r="B1" t="inlineStr" s="1"><is><t>Sales</t></is></c>` +
    `<c r="C1" t="inlineStr" s="1"><is><t>Units</t></is></c>` +
    `<c r="D1" t="inlineStr" s="1"><is><t>Total</t></is></c>` +
    `<c r="E1" t="inlineStr" s="1"><is><t>Date</t></is></c>` +
    `<c r="F1" t="inlineStr" s="1"><is><t>Notes</t></is></c>` +
    `</row>` +
    `<row r="2">` +
    `<c r="A2" t="inlineStr"><is><t>East</t></is></c>` +
    `<c r="B2" s="2"><v>100</v></c>` +
    `<c r="C2"><v>10</v></c>` +
    `<c r="D2"><f>B2*C2</f><v>1000</v></c>` +
    `<c r="E2"><v>46023</v></c>` +
    `<c r="F2" t="inlineStr"><is><t>mispelled word</t></is></c>` +
    `<c r="G2"><f>10+20</f><v>30</v></c>` +
    `</row>` +
    `<row r="3">` +
    `<c r="A3" t="inlineStr"><is><t>West</t></is></c>` +
    `<c r="B3" s="2"><v>250</v></c>` +
    `<c r="C3"><v>5</v></c>` +
    `<c r="D3"><f>B3*C3</f><v>1250</v></c>` +
    `<c r="E3"><v>46054</v></c>` +
    `<c r="F3" t="inlineStr"><is><t>alpha,beta,gamma</t></is></c>` +
    `</row>` +
    `<row r="4">` +
    `<c r="A4" t="inlineStr"><is><t>South</t></is></c>` +
    `<c r="B4" s="2"><v>150</v></c>` +
    `<c r="C4"><v>8</v></c>` +
    `<c r="D4"><f>B4*C4</f><v>1200</v></c>` +
    `<c r="E4"><v>46082</v></c>` +
    `<c r="F4" t="inlineStr"><is><t>Example Link</t></is></c>` +
    `</row>` +
    `<row r="5">` +
    `<c r="A5" t="inlineStr"><is><t>East</t></is></c>` +
    `<c r="B5" s="2"><v>100</v></c>` +
    `<c r="C5"><v>10</v></c>` +
    `<c r="D5"><f>B5*C5</f><v>1000</v></c>` +
    `<c r="E5"><v>46113</v></c>` +
    `<c r="F5" t="inlineStr"><is><t>East</t></is></c>` +
    `</row>` +
    `<row r="7">` +
    `<c r="A7" t="inlineStr"><is><t>Total</t></is></c>` +
    `<c r="B7"><f>SUM(B2:B5)</f><v>600</v></c>` +
    `<c r="C7"><f>SUM(C2:C5)</f><v>33</v></c>` +
    `<c r="D7"><f>SUM(D2:D5)</f><v>4450</v></c>` +
    `<c r="E7"><f>1/0</f><v>#DIV/0!</v></c>` +
    `</row>` +
    `<row r="8">` +
    `<c r="A8" t="inlineStr"><is><t>Merged Header</t></is></c>` +
    `<c r="C8" t="inlineStr"><is><t>John</t></is></c>` +
    `<c r="D8" t="inlineStr"><is><t>Doe</t></is></c>` +
    `<c r="E8" t="inlineStr"><is><t>John Doe</t></is></c>` +
    `</row>` +
    `<row r="9">` +
    `<c r="C9" t="inlineStr"><is><t>Jane</t></is></c>` +
    `<c r="D9" t="inlineStr"><is><t>Smith</t></is></c>` +
    `</row>` +
    `<row r="10">` +
    `<c r="C10" t="inlineStr"><is><t>Bob</t></is></c>` +
    `<c r="D10" t="inlineStr"><is><t>Lee</t></is></c>` +
    `</row>` +
    `<row r="12">` +
    `<c r="A12" t="inlineStr"><is><t>DupKey</t></is></c>` +
    `<c r="B12" t="inlineStr"><is><t>DupVal</t></is></c>` +
    `<c r="I12"><f>B2*C2</f><v>1000</v></c>` +
    `</row>` +
    `<row r="13">` +
    `<c r="A13" t="inlineStr"><is><t>Alpha</t></is></c>` +
    `<c r="B13"><v>1</v></c>` +
    `<c r="H13"><v>20</v></c>` +
    `</row>` +
    `<row r="14">` +
    `<c r="A14" t="inlineStr"><is><t>Alpha</t></is></c>` +
    `<c r="B14"><v>1</v></c>` +
    `<c r="H14"><v>30</v></c>` +
    `</row>` +
    `<row r="15">` +
    `<c r="A15" t="inlineStr"><is><t>Beta</t></is></c>` +
    `<c r="B15"><v>2</v></c>` +
    `</row>` +
    `</sheetData>` +
    `<mergeCells count="1"><mergeCell ref="A8:B8"/></mergeCells>` +
    `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showDropDown="0" sqref="F5"><formula1>"East,West,South"</formula1></dataValidation></dataValidations>` +
    `<hyperlinks><hyperlink ref="F4" location="Summary!A1" display="Example Link"/></hyperlinks>` +
    `<legacyDrawing r:id="rId3"/>` +
    `<tableParts count="1"><tablePart r:id="rId1"/></tableParts>` +
    `</worksheet>`

  const sheet1Rels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/table" Target="../tables/table1.xml"/>` +
    `<Relationship Id="rId2" Type="${NS_REL}/comments" Target="../comments1.xml"/>` +
    `<Relationship Id="rId3" Type="${NS_REL}/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/>` +
    `<Relationship Id="rId4" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/>` +
    `</Relationships>`

  const sheet2Xml =
    `${XML}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheetData>` +
    `<row r="1"><c r="A1" t="inlineStr" s="1"><is><t>Metric</t></is></c><c r="B1" t="inlineStr" s="1"><is><t>Value</t></is></c></row>` +
    `<row r="2"><c r="A2" t="inlineStr"><is><t>Grand Sales</t></is></c><c r="B2"><f>Data!B7</f><v>600</v></c></row>` +
    `<row r="3"><c r="A3" t="inlineStr"><is><t>Grand Total</t></is></c><c r="B3"><f>Data!D7</f><v>4450</v></c></row>` +
    `<row r="4"><c r="A4" t="inlineStr"><is><t>Taxed</t></is></c><c r="B4"><f>B2*TaxRate</f><v>60</v></c></row>` +
    `</sheetData>` +
    `<drawing r:id="rId1"/>` +
    `</worksheet>`

  const sheet2Rels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/drawing" Target="../drawings/drawing1.xml"/>` +
    `</Relationships>`

  const drawing1Rels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/chart" Target="../charts/chart1.xml"/>` +
    `<Relationship Id="rId2" Type="${NS_REL}/image" Target="../media/image1.png"/>` +
    `</Relationships>`

  const sheet3Xml =
    `${XML}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheetData>` +
    `<row r="1"><c r="A1" t="inlineStr"><is><t>Date</t></is></c><c r="B1" t="inlineStr"><is><t>(All)</t></is></c></row>` +
    `<row r="3"><c r="A3" t="inlineStr" s="1"><is><t>Row Labels</t></is></c><c r="B3" t="inlineStr" s="1"><is><t>Sum of Sales</t></is></c></row>` +
    `<row r="4"><c r="A4" t="inlineStr"><is><t>East</t></is></c><c r="B4"><v>200</v></c></row>` +
    `<row r="5"><c r="A5" t="inlineStr"><is><t>West</t></is></c><c r="B5"><v>250</v></c></row>` +
    `<row r="6"><c r="A6" t="inlineStr"><is><t>South</t></is></c><c r="B6"><v>150</v></c></row>` +
    `<row r="7"><c r="A7" t="inlineStr" s="1"><is><t>Grand Total</t></is></c><c r="B7"><v>600</v></c></row>` +
    `</sheetData>` +
    `</worksheet>`

  const sheet3Rels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/pivotTable" Target="../pivotTables/pivotTable1.xml"/>` +
    `</Relationships>`

  const pivotTableRels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/pivotCacheDefinition" Target="../pivotCache/pivotCacheDefinition1.xml"/>` +
    `</Relationships>`

  const sheet4Xml =
    `${XML}<worksheet xmlns="${NS_MAIN}">` +
    `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Hidden Marker</t></is></c></row></sheetData>` +
    `</worksheet>`

  const workbookXml =
    `${XML}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<bookViews><workbookView activeTab="0"/></bookViews>` +
    `<sheets>` +
    `<sheet name="Data" sheetId="1" r:id="rId1"/>` +
    `<sheet name="Summary" sheetId="2" r:id="rId2"/>` +
    `<sheet name="Pivot" sheetId="3" r:id="rId3"/>` +
    `<sheet name="HiddenSheet" sheetId="4" state="hidden" r:id="rId4"/>` +
    `</sheets>` +
    `<definedNames>` +
    `<definedName name="SalesTotal">Data!$B$2:$B$5</definedName>` +
    `<definedName name="TaxRate">0.1</definedName>` +
    `</definedNames>` +
    `<pivotCaches><pivotCache cacheId="1" r:id="rId7"/></pivotCaches>` +
    `<calcPr calcId="191029" fullCalcOnLoad="1"/>` +
    `</workbook>`

  const workbookRels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="${NS_REL}/worksheet" Target="worksheets/sheet2.xml"/>` +
    `<Relationship Id="rId3" Type="${NS_REL}/worksheet" Target="worksheets/sheet3.xml"/>` +
    `<Relationship Id="rId4" Type="${NS_REL}/worksheet" Target="worksheets/sheet4.xml"/>` +
    `<Relationship Id="rId5" Type="${NS_REL}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId6" Type="${NS_REL}/theme" Target="theme/theme1.xml"/>` +
    `<Relationship Id="rId7" Type="${NS_REL}/pivotCacheDefinition" Target="pivotCache/pivotCacheDefinition1.xml"/>` +
    `<Relationship Id="rId8" Type="http://schemas.microsoft.com/office/2017/10/relationships/person" Target="persons/person.xml"/>` +
    `<Relationship Id="rId9" Type="${NS_REL}/connections" Target="connections.xml"/>` +
    `</Relationships>`

  const contentTypes =
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="png" ContentType="image/png"/>` +
    `<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
    `<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>` +
    `<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` +
    `<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>` +
    `<Override PartName="/xl/pivotTables/pivotTable1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml"/>` +
    `<Override PartName="/xl/pivotCache/pivotCacheDefinition1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml"/>` +
    `<Override PartName="/xl/pivotCache/pivotCacheRecords1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheRecords+xml"/>` +
    `<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>` +
    `<Override PartName="/xl/threadedComments/threadedComment1.xml" ContentType="application/vnd.ms-excel.threadedcomments+xml"/>` +
    `<Override PartName="/xl/persons/person.xml" ContentType="application/vnd.ms-excel.person+xml"/>` +
    `<Override PartName="/xl/connections.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.connections+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `</Types>`

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `</Relationships>`,
    ),
    'docProps/core.xml': strToU8(
      `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
        `<dc:title>Excel Parity Fixture</dc:title><dc:creator>Tester</dc:creator></cp:coreProperties>`,
    ),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
    'xl/styles.xml': strToU8(STYLES_XML),
    'xl/theme/theme1.xml': strToU8(THEME_XML),
    'xl/worksheets/sheet1.xml': strToU8(sheet1Xml),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(sheet1Rels),
    'xl/worksheets/sheet2.xml': strToU8(sheet2Xml),
    'xl/worksheets/_rels/sheet2.xml.rels': strToU8(sheet2Rels),
    'xl/worksheets/sheet3.xml': strToU8(sheet3Xml),
    'xl/worksheets/_rels/sheet3.xml.rels': strToU8(sheet3Rels),
    'xl/worksheets/sheet4.xml': strToU8(sheet4Xml),
    'xl/tables/table1.xml': strToU8(TABLE_XML),
    'xl/drawings/drawing1.xml': strToU8(DRAWING_SUMMARY_XML),
    'xl/drawings/_rels/drawing1.xml.rels': strToU8(drawing1Rels),
    'xl/charts/chart1.xml': strToU8(CHART_XML),
    'xl/media/image1.png': pngBytes,
    'xl/pivotTables/pivotTable1.xml': strToU8(PIVOT_TABLE_XML),
    'xl/pivotTables/_rels/pivotTable1.xml.rels': strToU8(pivotTableRels),
    'xl/pivotCache/pivotCacheDefinition1.xml': strToU8(PIVOT_CACHE_DEF_XML),
    'xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels': strToU8(PIVOT_CACHE_RELS_XML),
    'xl/pivotCache/pivotCacheRecords1.xml': strToU8(PIVOT_CACHE_RECORDS_XML),
    'xl/comments1.xml': strToU8(LEGACY_COMMENTS_XML),
    'xl/drawings/vmlDrawing1.vml': strToU8(LEGACY_VML_XML),
    'xl/persons/person.xml': strToU8(PERSONS_XML),
    'xl/threadedComments/threadedComment1.xml': strToU8(THREADED_COMMENTS_XML),
    'xl/connections.xml': strToU8(CONNECTIONS_XML),
    'customXml/item1.xml': strToU8('<parity-sentinel intact="true"/>'),
  }

  return zipSync(files, { level: 0 })
}

function buildMergeSourceWorkbook(): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `</Types>`,
    ),
    '_rels/.rels': strToU8(
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `${XML}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
        `<sheets><sheet name="Imported" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${NS_REL}/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    ),
    'xl/styles.xml': strToU8(STYLES_XML),
    'xl/worksheets/sheet1.xml': strToU8(
      `${XML}<worksheet xmlns="${NS_MAIN}"><sheetData>` +
        `<row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Cost</t></is></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>Widget</t></is></c><c r="B2"><v>42</v></c></row>` +
        `</sheetData></worksheet>`,
    ),
  }
  return zipSync(files, { level: 0 })
}

export function createSheetsFixtures(dir: string): SheetsParityFixtures {
  mkdirSync(dir, { recursive: true })
  const pngBytes = makeSamplePng()
  const samplePng = join(dir, 'sample.png')
  writeFileSync(samplePng, pngBytes)

  const richBytes = buildRichWorkbook(pngBytes)
  const mainXlsx = join(dir, 'main.xlsx')
  const surgicalXlsx = join(dir, 'surgical.xlsx')
  writeFileSync(mainXlsx, richBytes)
  writeFileSync(surgicalXlsx, richBytes)

  const mergeSourceXlsx = join(dir, 'merge-source.xlsx')
  writeFileSync(mergeSourceXlsx, buildMergeSourceWorkbook())

  const importCsv = join(dir, 'import.csv')
  writeFileSync(importCsv, 'City,Population\nSeoul,9500000\nBusan,3300000\n')

  return {
    dir,
    mainXlsx,
    surgicalXlsx,
    mergeSourceXlsx,
    importCsv,
    samplePng,
  }
}
