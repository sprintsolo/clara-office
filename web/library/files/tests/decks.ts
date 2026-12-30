import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect } from 'vitest'

export const words = (text: string, more: object = {}) => [{ runs: [{ text, ...more }] }]

type Change = (xml: string) => string

export function withPart(file: Uint8Array, name: string, change?: Change): Uint8Array {
  const { [name]: part, ...parts } = unzipSync(file)
  const [before, after] = [strFromU8(part!), change?.(strFromU8(part!))]
  expect(after).not.toBe(before)
  return zipSync({ ...parts, ...(after !== undefined && { [name]: strToU8(after) }) })
}

export const FIRST_SLIDE = 'ppt/slides/slide1.xml'
const IMAGE = 'rIdImage'

export function withObjects(file: Uint8Array, ...objects: string[]): Uint8Array {
  const type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
  const link = `<Relationship Id="${IMAGE}" Type="${type}" Target="../media/image1.png"/>`
  const linked = withPart(file, 'ppt/slides/_rels/slide1.xml.rels', (xml) =>
    xml.replace('</Relationships>', `${link}</Relationships>`),
  )
  return withPart(linked, FIRST_SLIDE, (xml) =>
    xml.replace('</p:spTree>', `${objects.join('')}</p:spTree>`),
  )
}

const frame = (name: 'a' | 'p', more = '') =>
  `<${name}:xfrm><a:off x="914400" y="914400"/><a:ext cx="914400" cy="914400"/>${more}</${name}:xfrm>`
const RECT = `<p:spPr>${frame('a')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`
const creationIdXml = (id: string) =>
  '<a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId ' +
  `xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="${id}"/></a:ext></a:extLst>`

export const paragraphXml = (text: string, format = '') =>
  `<a:p>${format}<a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p>`
export const bulletXml = `<a:pPr><a:buBlip><a:blip r:embed="${IMAGE}"/></a:buBlip></a:pPr>`

export const shapeXml = (id: number, paragraphs: string, creationId?: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="S">${creationId ? creationIdXml(creationId) : ''}</p:cNvPr>` +
  `<p:cNvSpPr/><p:nvPr/></p:nvSpPr>${RECT}<p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`

export const pictureXml = (id: number) =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="P"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
  `<p:blipFill><a:blip r:embed="${IMAGE}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>${RECT}</p:pic>`

export const groupXml = (id: number, ...members: string[]) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>` +
  frame('a', '<a:chOff x="914400" y="914400"/><a:chExt cx="914400" cy="914400"/>') +
  `</p:grpSpPr>${members.join('')}</p:grpSp>`

export const tableXml = (id: number, ...cells: string[]) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="T"/><p:cNvGraphicFramePr/><p:nvPr/>` +
  `</p:nvGraphicFramePr>${frame('p')}<a:graphic>` +
  '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>' +
  `<a:tblGrid><a:gridCol w="914400"/></a:tblGrid>` +
  cells.map((cell) => `<a:tr h="370840">${cell}</a:tr>`).join('') +
  '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
export const cellXml = (text: string, picture = false) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphXml(text)}</a:txBody><a:tcPr>` +
  (picture
    ? `<a:blipFill><a:blip r:embed="${IMAGE}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`
    : '') +
  '</a:tcPr></a:tc>'

export function withWorkbook(file: Uint8Array, what: 'a second sheet' | 'a formula'): Uint8Array {
  const name = 'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx'
  const parts = unzipSync(file)
  const first = 'xl/worksheets/sheet1.xml'
  const book = parts[name]!
  const changed =
    what === 'a formula'
      ? withPart(book, first, (xml) => xml.replace(/(<c r="B2"[^>]*>)<v>/, '$1<f>A1*2</f><v>'))
      : zipSync({ ...unzipSync(book), 'xl/worksheets/sheet2.xml': unzipSync(book)[first]! })
  return zipSync({ ...parts, [name]: changed })
}

export function fontWith(letters: string): Buffer {
  const codes = [...new Set(letters)].map((letter) => letter.codePointAt(0)!).sort((a, b) => a - b)
  const [head, table, groups] = [28, 12, 16]
  const file = Buffer.alloc(head + table + groups * (codes.length + 1))
  file.writeUInt32BE(0x00010000, 0)
  file.writeUInt16BE(1, 4)
  file.write('cmap', 12)
  file.writeUInt32BE(head, 20)
  file.writeUInt32BE(file.length - head, 24)
  file.writeUInt16BE(1, head + 2)
  file.writeUInt16BE(3, head + 4)
  file.writeUInt16BE(10, head + 6)
  file.writeUInt32BE(table, head + 8)
  const map = head + table
  file.writeUInt16BE(12, map)
  file.writeUInt32BE(file.length - map, map + 4)
  file.writeUInt32BE(codes.length, map + 12)
  codes.forEach((code, index) => {
    const at = map + 16 + index * 12
    file.writeUInt32BE(code, at)
    file.writeUInt32BE(code, at + 4)
    file.writeUInt32BE(index + 1, at + 8)
  })
  return file
}
