import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { repository } from '../../sides.ts'

export interface SlidesParityFixtures {
  dir: string
  mainPptx: string
  surgicalPptx: string
  reuseSourcePptx: string
  outlineTxt: string
  samplePng: string
  sampleWav: string
  sampleMp4: string
  sampleGlb: string
  sampleObjectTxt: string
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 4, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crcBuf])
}

function createLargeCompressiblePng(width = 1280, height = 800): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const stride = 1 + width * 3
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const off = y * stride
    raw[off] = 0
    for (let x = 0; x < width; x++) {
      const p = off + 1 + x * 3
      raw[p] = (x * 7 + y * 3) & 255
      raw[p + 1] = (x * 3 + y * 5) & 255
      raw[p + 2] = ((x ^ y) * 11) & 255
    }
  }
  const idat = deflateSync(raw, { level: 1 })
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

function createMinimalWav(): Buffer {
  const sampleRate = 8000
  const numSamples = 1600
  const dataSize = numSamples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 6000)
    buf.writeInt16LE(sample, 44 + i * 2)
  }
  return buf
}

function createMinimalGlb(): Buffer {
  const corners = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
  const scene = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: corners.length }],
    bufferViews: [{ buffer: 0, byteLength: corners.length }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
  })
  const json = Buffer.from(scene.padEnd(Math.ceil(scene.length / 4) * 4))
  const u32 = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer)
  const chunk = (kind: string, data: Buffer) =>
    Buffer.concat([u32(data.length), Buffer.from(kind), data])
  const chunks = Buffer.concat([chunk('JSON', json), chunk('BIN\0', corners)])
  return Buffer.concat([Buffer.from('glTF'), u32(2, 12 + chunks.length), chunks])
}

const NOTES_MASTER_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="4343400"/><a:ext cx="5486400" cy="4114800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
</p:notesMaster>`

const NOTES_MASTER_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`

const NOTES_SLIDE1_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US"/><a:t>Initial speaker notes for slide one.</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:notes>`

const NOTES_SLIDE1_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide1.xml"/>
</Relationships>`

const SLIDE1_SHAPES_XML = `
      <p:sp>
        <p:nvSpPr><p:cNvPr id="10" name="Shape Alpha"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="914400" y="4572000"/><a:ext cx="2286000" cy="1143000"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="4472C4"/></a:solidFill>
          <a:ln w="12700"><a:solidFill><a:srgbClr val="2F5597"/></a:solidFill></a:ln>
        </p:spPr>
        <p:txBody>
          <a:bodyPr anchor="ctr"/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>Alpha Shape</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="11" name="Shape Beta"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="3657600" y="4572000"/><a:ext cx="2286000" cy="1143000"/></a:xfrm>
          <a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="ED7D31"/></a:solidFill>
          <a:ln w="12700"><a:solidFill><a:srgbClr val="C55A11"/></a:solidFill></a:ln>
        </p:spPr>
        <p:txBody>
          <a:bodyPr anchor="ctr"/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>Beta Shape</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="12" name="Shape Gamma"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="6400800" y="4572000"/><a:ext cx="2286000" cy="1143000"/></a:xfrm>
          <a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="70AD47"/></a:solidFill>
          <a:ln w="12700"><a:solidFill><a:srgbClr val="548235"/></a:solidFill></a:ln>
        </p:spPr>
        <p:txBody>
          <a:bodyPr anchor="ctr"/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="1800"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>Gamma Shape</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:grpSp>
        <p:nvGrpSpPr><p:cNvPr id="13" name="Sample Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
        <p:grpSpPr>
          <a:xfrm>
            <a:off x="9144000" y="4572000"/><a:ext cx="2286000" cy="1143000"/>
            <a:chOff x="9144000" y="4572000"/><a:chExt cx="2286000" cy="1143000"/>
          </a:xfrm>
        </p:grpSpPr>
        <p:sp>
          <p:nvSpPr><p:cNvPr id="14" name="Group Member 1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
          <p:spPr>
            <a:xfrm><a:off x="9144000" y="4572000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm>
            <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
            <a:solidFill><a:srgbClr val="5B9BD5"/></a:solidFill>
          </p:spPr>
          <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>G1</a:t></a:r></a:p></p:txBody>
        </p:sp>
        <p:sp>
          <p:nvSpPr><p:cNvPr id="15" name="Group Member 2"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
          <p:spPr>
            <a:xfrm><a:off x="10300000" y="4572000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm>
            <a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>
            <a:solidFill><a:srgbClr val="FFC000"/></a:solidFill>
          </p:spPr>
          <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>G2</a:t></a:r></a:p></p:txBody>
        </p:sp>
      </p:grpSp>`

const SLIDE1_TIMING_XML = `
  <p:timing>
    <p:tnLst>
      <p:par>
        <p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">
          <p:childTnLst>
            <p:seq concurrent="1" nextAc="seek">
              <p:cTn id="2" dur="indefinite" nodeType="mainSeq">
                <p:childTnLst>
                  <p:par>
                    <p:cTn id="3" fill="hold">
                      <p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>
                      <p:childTnLst>
                        <p:par>
                          <p:cTn id="4" fill="hold">
                            <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                            <p:childTnLst>
                              <p:par>
                                <p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect">
                                  <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                                  <p:childTnLst>
                                    <p:set>
                                      <p:cBhvr>
                                        <p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>
                                        <p:tgtEl><p:spTgt spid="2"/></p:tgtEl>
                                        <p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>
                                      </p:cBhvr>
                                      <p:to><p:strVal val="visible"/></p:to>
                                    </p:set>
                                    <p:animEffect transition="in" filter="fade">
                                      <p:cBhvr>
                                        <p:cTn id="7" dur="500"/>
                                        <p:tgtEl><p:spTgt spid="2"/></p:tgtEl>
                                      </p:cBhvr>
                                    </p:animEffect>
                                  </p:childTnLst>
                                </p:cTn>
                              </p:par>
                            </p:childTnLst>
                          </p:cTn>
                        </p:par>
                      </p:childTnLst>
                    </p:cTn>
                  </p:par>
                </p:childTnLst>
              </p:cTn>
              <p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>
              <p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>
            </p:seq>
          </p:childTnLst>
        </p:cTn>
      </p:par>
    </p:tnLst>
  </p:timing>`

const SLIDE2_TABLE_XML = `
      <p:graphicFrame>
        <p:nvGraphicFramePr>
          <p:cNvPr id="20" name="Metrics Table"/>
          <p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>
          <p:nvPr/>
        </p:nvGraphicFramePr>
        <p:xfrm><a:off x="609600" y="3400000"/><a:ext cx="5486400" cy="2400000"/></p:xfrm>
        <a:graphic>
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
            <a:tbl>
              <a:tblPr firstRow="1" bandRow="1"/>
              <a:tblGrid>
                <a:gridCol w="1828800"/>
                <a:gridCol w="1828800"/>
                <a:gridCol w="1828800"/>
              </a:tblGrid>
              <a:tr h="800000">
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400" b="1"/><a:t>Metric</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400" b="1"/><a:t>Q1</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400" b="1"/><a:t>Q2</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
              </a:tr>
              <a:tr h="800000">
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>Users</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>120</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>180</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
              </a:tr>
              <a:tr h="800000">
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>Revenue</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>450</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1400"/><a:t>620</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>
              </a:tr>
            </a:tbl>
          </a:graphicData>
        </a:graphic>
      </p:graphicFrame>`

function replaceTextRuns(xml: string, replacements: readonly string[]): string {
  let index = 0
  const result = xml.replace(/<a:t>[^<]*<\/a:t>/g, (match) => {
    if (index >= replacements.length) return match
    return `<a:t>${replacements[index++]}</a:t>`
  })
  if (index !== replacements.length) {
    throw new Error(`Expected ${replacements.length} text runs in slide XML, replaced ${index}`)
  }
  return result
}

function buildRichDeckBytes(planBytes: Uint8Array): Buffer {
  const files = unzipSync(planBytes)

  let slide1 = replaceTextRuns(strFromU8(files['ppt/slides/slide1.xml']!), [
    'Quarterly Strategy',
    'Product Operations Team',
  ])
  slide1 = slide1.replace('</p:spTree>', `${SLIDE1_SHAPES_XML}\n    </p:spTree>`)
  slide1 = slide1.replace('</p:sld>', `${SLIDE1_TIMING_XML}\n</p:sld>`)
  files['ppt/slides/slide1.xml'] = strToU8(slide1)

  let slide1Rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']!)
  if (!slide1Rels.includes('notesSlide1.xml')) {
    slide1Rels = slide1Rels.replace(
      '</Relationships>',
      '  <Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>\n</Relationships>',
    )
    files['ppt/slides/_rels/slide1.xml.rels'] = strToU8(slide1Rels)
  }

  let slide2 = replaceTextRuns(strFromU8(files['ppt/slides/slide2.xml']!), [
    'Annual Priorities',
    'Rebuild inventory tracking system',
  ])
  slide2 = slide2.replace('</p:spTree>', `${SLIDE2_TABLE_XML}\n    </p:spTree>`)
  slide2 = slide2.replace(
    '</p:sld>',
    '  <p:transition spd="med"><p:fade/></p:transition>\n</p:sld>',
  )
  files['ppt/slides/slide2.xml'] = strToU8(slide2)

  const slide3 = replaceTextRuns(strFromU8(files['ppt/slides/slide3.xml']!), [
    'Quarterly Goals',
  ]).replace('name="Chart 2"/>', 'name="Chart 2" descr="aislides-chart"/>')
  files['ppt/slides/slide3.xml'] = strToU8(slide3)

  files['ppt/notesMasters/notesMaster1.xml'] = strToU8(NOTES_MASTER_XML)
  files['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = strToU8(NOTES_MASTER_RELS)
  files['ppt/notesSlides/notesSlide1.xml'] = strToU8(NOTES_SLIDE1_XML)
  files['ppt/notesSlides/_rels/notesSlide1.xml.rels'] = strToU8(NOTES_SLIDE1_RELS)

  let presXml = strFromU8(files['ppt/presentation.xml']!)
  if (!presXml.includes('notesMasterIdLst')) {
    presXml = presXml.replace(
      '</p:sldMasterIdLst>',
      '</p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId91"/></p:notesMasterIdLst>',
    )
    files['ppt/presentation.xml'] = strToU8(presXml)
  }
  let presRels = strFromU8(files['ppt/_rels/presentation.xml.rels']!)
  if (!presRels.includes('notesMaster1.xml')) {
    presRels = presRels.replace(
      '</Relationships>',
      '  <Relationship Id="rId91" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>\n</Relationships>',
    )
    files['ppt/_rels/presentation.xml.rels'] = strToU8(presRels)
  }

  let contentTypes = strFromU8(files['[Content_Types].xml']!)
  if (!contentTypes.includes('/ppt/notesMasters/notesMaster1.xml')) {
    contentTypes = contentTypes.replace(
      '</Types>',
      '  <Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>\n' +
        '  <Override PartName="/ppt/notesSlides/notesSlide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>\n' +
        '  <Override PartName="/customXml/item1.xml" ContentType="application/xml"/>\n' +
        '</Types>',
    )
    files['[Content_Types].xml'] = strToU8(contentTypes)
  }
  files['customXml/item1.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8"?><claraSentinel version="1">keep-untouched</claraSentinel>',
  )
  files['ppt/media/image1.png'] = new Uint8Array(createLargeCompressiblePng())

  return Buffer.from(zipSync(files, { level: 0 }))
}

function buildReuseDeckBytes(planBytes: Uint8Array): Buffer {
  const files = unzipSync(planBytes)
  const slide1 = replaceTextRuns(strFromU8(files['ppt/slides/slide1.xml']!), [
    'Imported Deck Slide',
    'Reusable Source',
  ])
  files['ppt/slides/slide1.xml'] = strToU8(slide1)
  return Buffer.from(zipSync(files, { level: 0 }))
}

export function createSlidesFixtures(dir: string): SlidesParityFixtures {
  mkdirSync(dir, { recursive: true })
  const planPath = join(repository, 'web/tests/samples/plan.pptx')
  const planBytes = readFileSync(planPath)
  const planFiles = unzipSync(planBytes)

  const richBytes = buildRichDeckBytes(planBytes)
  const mainPptx = join(dir, 'main.pptx')
  const surgicalPptx = join(dir, 'surgical.pptx')
  const reuseSourcePptx = join(dir, 'reuse-source.pptx')
  writeFileSync(mainPptx, richBytes)
  writeFileSync(surgicalPptx, richBytes)
  writeFileSync(reuseSourcePptx, buildReuseDeckBytes(planBytes))

  const outlineTxt = join(dir, 'outline.txt')
  writeFileSync(
    outlineTxt,
    'Outline Slide One\n\tFirst bullet point\n\tSecond bullet point\nOutline Slide Two\n\tClosing point\n',
    'utf8',
  )

  const samplePng = join(dir, 'sample.png')
  writeFileSync(samplePng, Buffer.from(planFiles['ppt/media/image1.png']!))

  const sampleWav = join(dir, 'sample.wav')
  writeFileSync(sampleWav, createMinimalWav())

  const sampleMp4 = join(dir, 'sample.mp4')
  copyFileSync(join(repository, 'e2e/assets/click-sequence-video.mp4'), sampleMp4)

  const sampleGlb = join(dir, 'sample.glb')
  writeFileSync(sampleGlb, createMinimalGlb())

  const sampleObjectTxt = join(dir, 'sample-object.txt')
  writeFileSync(sampleObjectTxt, 'Embedded text document content.\n', 'utf8')

  return {
    dir,
    mainPptx,
    surgicalPptx,
    reuseSourcePptx,
    outlineTxt,
    samplePng,
    sampleWav,
    sampleMp4,
    sampleGlb,
    sampleObjectTxt,
  }
}
