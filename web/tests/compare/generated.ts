import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { PNG } from 'pngjs'
import { repository } from './sides.ts'

const VERSION = 7
const GENERATED_DIR = join(repository, 'web/test-results/compare/generated')

const M_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const P_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types'
const SML = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const columnLetter = (index: number) => String.fromCharCode(65 + index)

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="${M_NS}">` +
  `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`

function buildWorkbook(rows: number, cols: number, withFormulas: boolean): Uint8Array {
  const rand = mulberry32(withFormulas ? 43 : 7)
  const words = [
    '서울 영업소',
    '서울 지점',
    '부산 영업소',
    '부산 지점',
    '대전 물류',
    '광주 지점',
    '인천 본사',
    '대구 지점',
  ]
  const sst =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<sst xmlns="${M_NS}" count="${rows}" uniqueCount="${words.length}">` +
    words.map((word) => `<si><t>${word}</t></si>`).join('') +
    `</sst>`

  const chunks: string[] = [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${M_NS}"><sheetData>`,
  ]
  const lastInputCol = columnLetter(withFormulas ? cols - 2 : cols - 1)
  const formulaCol = columnLetter(cols - 1)
  for (let r = 1; r <= rows; r++) {
    const cells: string[] = [`<c r="A${r}" t="s"><v>${Math.floor(rand() * words.length)}</v></c>`]
    const numberCount = withFormulas ? cols - 2 : cols - 1
    for (let i = 0; i < numberCount; i++) {
      const value = Math.floor(rand() * 1_000_000)
      cells.push(`<c r="${columnLetter(i + 1)}${r}" s="1"><v>${value}</v></c>`)
    }
    if (withFormulas)
      cells.push(`<c r="${formulaCol}${r}" s="1"><f>SUM(B${r}:${lastInputCol}${r})</f></c>`)
    chunks.push(`<row r="${r}">${cells.join('')}</row>`)
  }
  chunks.push('</sheetData></worksheet>')

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="${CT_NS}">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="${SML}.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${SML}.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="${SML}.styles+xml"/>` +
    `<Override PartName="/xl/sharedStrings.xml" ContentType="${SML}.sharedStrings+xml"/>` +
    `</Types>`

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="${P_NS}">` +
    `<Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="${M_NS}" xmlns:r="${R_NS}">` +
    `<sheets><sheet name="자료" sheetId="1" r:id="rId1"/></sheets>` +
    `</workbook>`

  const workbookRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="${P_NS}">` +
    `<Relationship Id="rId1" Type="${R_NS}/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="${R_NS}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId3" Type="${R_NS}/sharedStrings" Target="sharedStrings.xml"/>` +
    `</Relationships>`

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(rootRels),
      'xl/workbook.xml': strToU8(workbookXml),
      'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
      'xl/styles.xml': strToU8(STYLES_XML),
      'xl/sharedStrings.xml': strToU8(sst),
      'xl/worksheets/sheet1.xml': strToU8(chunks.join('')),
    },
    { level: 6 },
  )
}

function makeNoisyPhoto(seed: number): Uint8Array {
  const rand = mulberry32(seed)
  const width = 960
  const height = 540
  const png = new PNG({ width, height, colorType: 2, inputHasAlpha: false })
  const noiseRows = 52
  const rBase = (seed * 37) & 255
  const gBase = (seed * 73) & 255
  const bBase = (seed * 113) & 255
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4
      if (y < noiseRows) {
        png.data[idx] = Math.floor(rand() * 256)
        png.data[idx + 1] = Math.floor(rand() * 256)
        png.data[idx + 2] = Math.floor(rand() * 256)
      } else {
        png.data[idx] = rBase
        png.data[idx + 1] = gBase
        png.data[idx + 2] = bBase
      }
      png.data[idx + 3] = 255
    }
  }
  return new Uint8Array(PNG.sync.write(png, { deflateLevel: 3, filterType: 0 }))
}

function buildDeck(slideCount: number, photosPerSlide: number): Uint8Array {
  const base = unzipSync(readFileSync(join(repository, 'web/tests/samples/plan.pptx')))
  const files: Record<string, Uint8Array> = {}
  for (const [name, bytes] of Object.entries(base)) {
    if (
      /^ppt\/slides\//.test(name) ||
      /^ppt\/charts\//.test(name) ||
      /^ppt\/embeddings\//.test(name) ||
      /^ppt\/media\//.test(name)
    )
      continue
    files[name] = bytes
  }
  const templateSlide = strFromU8(base['ppt/slides/slide1.xml']!)
  const templateRels = strFromU8(base['ppt/slides/_rels/slide1.xml.rels']!)
  const slideIds: string[] = []
  const presRels: string[] = []
  const contentOverrides: string[] = []

  const existingPresRels = strFromU8(base['ppt/_rels/presentation.xml.rels']!)
  const keptPresRels = existingPresRels
    .replace(/<Relationship[^>]+Target="slides\/slide\d+\.xml"[^>]*\/>/g, '')
    .replace('</Relationships>', '')
  let maxRelId = 0
  for (const match of keptPresRels.matchAll(/Id="rId(\d+)"/g))
    maxRelId = Math.max(maxRelId, Number(match[1]))

  let mediaIndex = 0
  for (let i = 1; i <= slideCount; i++) {
    const rId = `rId${++maxRelId}`
    slideIds.push(`<p:sldId id="${255 + i}" r:id="${rId}"/>`)
    presRels.push(`<Relationship Id="${rId}" Type="${R_NS}/slide" Target="slides/slide${i}.xml"/>`)
    contentOverrides.push(
      `<Override PartName="/ppt/slides/slide${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    let slideXml = templateSlide
      .replace('사업 계획', `${i}. 올해 할 일`)
      .replace('기획팀', `지점 ${i} 운영 계획 및 재고 관리`)
    let slideRels = templateRels
    if (photosPerSlide > 0) {
      const picXml: string[] = []
      const picRels: string[] = []
      for (let k = 0; k < photosPerSlide; k++) {
        mediaIndex++
        const picRelId = `rId${10 + k}`
        const mediaName = `image${mediaIndex}.png`
        files[`ppt/media/${mediaName}`] = makeNoisyPhoto(mediaIndex * 97 + i)
        picRels.push(
          `<Relationship Id="${picRelId}" Type="${R_NS}/image" Target="../media/${mediaName}"/>`,
        )
        const left = 600000 + k * 4200000
        picXml.push(
          `<p:pic>` +
            `<p:nvPicPr><p:cNvPr id="${100 + k}" name="Picture ${k + 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
            `<p:blipFill><a:blip r:embed="${picRelId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
            `<p:spPr><a:xfrm><a:off x="${left}" y="3200000"/><a:ext cx="3800000" cy="2137500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
            `</p:pic>`,
        )
      }
      slideXml = slideXml.replace('</p:spTree>', `${picXml.join('')}</p:spTree>`)
      slideRels = slideRels.replace('</Relationships>', `${picRels.join('')}</Relationships>`)
    }
    files[`ppt/slides/slide${i}.xml`] = strToU8(slideXml)
    files[`ppt/slides/_rels/slide${i}.xml.rels`] = strToU8(slideRels)
  }

  const presXml = strFromU8(base['ppt/presentation.xml']!).replace(
    /<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/,
    `<p:sldIdLst>${slideIds.join('')}</p:sldIdLst>`,
  )
  files['ppt/presentation.xml'] = strToU8(presXml)
  files['ppt/_rels/presentation.xml.rels'] = strToU8(
    `${keptPresRels}${presRels.join('')}</Relationships>`,
  )

  let ct = strFromU8(base['[Content_Types].xml']!)
    .replace(/<Override[^>]+PartName="\/ppt\/slides\/slide\d+\.xml"[^>]*\/>/g, '')
    .replace(/<Override[^>]+PartName="\/ppt\/charts\/[^"]*"[^>]*\/>/g, '')
    .replace(/<Default Extension="xlsx"[^>]*\/>/g, '')
  if (photosPerSlide > 0 && !ct.includes('Extension="png"'))
    ct = ct
      .replace('<Types', '<Types')
      .replace('>', '><Default Extension="png" ContentType="image/png"/>')
  files['[Content_Types].xml'] = strToU8(
    ct.replace('</Types>', `${contentOverrides.join('')}</Types>`),
  )

  return zipSync(files, { level: photosPerSlide > 0 ? 0 : 6 })
}

function ensure(name: string, make: () => Uint8Array): string {
  mkdirSync(GENERATED_DIR, { recursive: true })
  const path = join(GENERATED_DIR, name)
  const stamp = join(GENERATED_DIR, `${name}.v${VERSION}`)
  if (
    statSync(path, { throwIfNoEntry: false })?.isFile() &&
    statSync(stamp, { throwIfNoEntry: false })?.isFile()
  )
    return path
  writeFileSync(path, make())
  writeFileSync(stamp, String(VERSION))
  return path
}

export function generatedOfficeSamples(): {
  formula200k: string
  large10mb: string
  slides100: string
  photos60: string
} {
  return {
    formula200k: ensure('cells-200k.xlsx', () => buildWorkbook(10_000, 20, true)),
    large10mb: ensure('cells-10mb.xlsx', () => buildWorkbook(148_000, 10, false)),
    slides100: ensure('slides-100.pptx', () => buildDeck(100, 0)),
    photos60: ensure('pictures-60.pptx', () => buildDeck(30, 2)),
  }
}
