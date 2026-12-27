import { expect, test } from 'vitest'
import { parseSlide, patchTextElementXml, type TextElement } from '@genoffice/pptx-engine'

const slideWith = (run: string) =>
  '<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/><p:sp>' +
  '<p:nvSpPr><p:cNvPr id="2" name="s"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>' +
  `<a:lstStyle/><a:p><a:r>${run}</a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
const textIn = (slideXml: string) =>
  parseSlide({ path: 'ppt/slides/slide1.xml', slideXml, ctx: {} }).elements[0] as TextElement

for (const [kind, properties] of [
  ['without properties', ''],
  ['with properties', '<a:rPr lang="en-US"/>'],
]) {
  test(`words hidden from AI are marked in the file on a run ${kind}`, () => {
    const element = textIn(slideWith(`${properties}<a:t>secret</a:t>`))
    const run = element.text!.paragraphs[0]!.runs[0]!
    Object.assign(run, { redact: 'phone', underline: true })
    const saved = patchTextElementXml(element, element.anchor.originalXml)
    expect(saved).toContain('<a:t>secret</a:t>')
    const reopened = textIn(slideWith(/<a:r>(.*)<\/a:r>/s.exec(saved)![1]!))
    expect(reopened.text!.paragraphs[0]!.runs[0]!.redact).toBe('phone')
  })
}
