import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import * as original from '../../packages/docx-engine/src/xml-namespaces'
import { bindUnboundPrefixes } from '../runtime/stub/docx-xml-namespaces'

const repo = resolve(import.meta.dirname, '../..')
const SAMPLES = new URL('./samples/', import.meta.url)

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"'
const DECL = '<?xml version="1.0" encoding="UTF-8"?>'

describe('docx-xml-namespaces', () => {
  test('fast-path prefix list matches KNOWN_NAMESPACES in packages/docx-engine/src/xml-namespaces.ts', () => {
    const upstreamSource = readFileSync(
      resolve(repo, 'packages/docx-engine/src/xml-namespaces.ts'),
      'utf8',
    )
    const stubSource = readFileSync(
      resolve(repo, 'web/runtime/stub/docx-xml-namespaces.ts'),
      'utf8',
    )
    const upstreamBlock = /const KNOWN_NAMESPACES[^=]*=\s*\{([\s\S]*?)\n\}/.exec(
      upstreamSource,
    )?.[1]
    const stubBlock = /const KNOWN_PREFIXES\s*=\s*\[([\s\S]*?)\]/.exec(stubSource)?.[1]
    expect(upstreamBlock).toBeDefined()
    expect(stubBlock).toBeDefined()

    const upstreamKeys = [...upstreamBlock!.matchAll(/^\s*([A-Za-z_][\w.-]*)\s*:/gm)].map(
      (m) => m[1]!,
    )
    const stubKeys = [...stubBlock!.matchAll(/'([^']+)'/g)].map((m) => m[1]!)
    expect(stubKeys).toEqual(upstreamKeys)
  })

  test('matches upstream bindUnboundPrefixes on real Word samples', () => {
    for (const sample of ['reviewed.docx', 'long-text.docx', 'long.docx']) {
      const parts = unzipSync(new Uint8Array(readFileSync(new URL(sample, SAMPLES))))
      const xml = new TextDecoder().decode(parts['word/document.xml']!)
      expect(bindUnboundPrefixes(xml), sample).toBe(original.bindUnboundPrefixes(xml))
    }
  })

  test('matches upstream across unbound prefixes, scopes, comments, donors, and MC lists', () => {
    const chart =
      '<w:drawing><wp:inline><wp:extent cx="1" cy="1"/>' +
      `<a:graphic ${A}><a:graphicData uri="x"><c:chart ${C} r:id="rId1"/></a:graphicData></a:graphic>` +
      '</wp:inline></w:drawing>'
    const cases: Array<[string, Record<string, string>?]> = [
      [`${DECL}<w:document ${W}><w:body><w:p><w:r>${chart}</w:r></w:p></w:body></w:document>`],
      [
        `${DECL}<w:document ${W} xmlns:wp="urn:wp" xmlns:r="urn:r"><w:body><w:p><w:r>${chart}</w:r></w:p></w:body></w:document>`,
      ],
      [`${DECL}<w:document ${W}><w:body><a:graphic ${A}/><a:blip/></w:body></w:document>`],
      [
        `${DECL}<w:document ${W}><w:body><!-- <wp:inline/> --><w:t><![CDATA[<wp:inline>]]></w:t></w:body></w:document>`,
      ],
      [
        `${DECL}<w:hdr ${W} ${MC} mc:Ignorable="w14"><mc:AlternateContent><mc:Choice Requires="wps"/></mc:AlternateContent></w:hdr>`,
      ],
      [`${DECL}<w:hdr ${W} ${MC} xmlns:w14="urn:w14" mc:Ignorable="w14"><w:p/></w:hdr>`],
      [`${DECL}<w:hdr ${W} ${MC} mc:Ignorable="w14"><w:p/></w:hdr>`],
      [`${DECL}<w:hdr ${W} ${MC}><w:p mc:MustUnderstand="w15"/></w:hdr>`],
      [`${DECL}<w:hdr ${W}><w:p vendor:id="1"/></w:hdr>`, { vendor: 'urn:example:vendor' }],
      [`${DECL}<w:hdr ${W}><w:p vendor.1:id="1"/></w:hdr>`, { 'vendor.1': 'urn:example:vendor1' }],
      [`<w:document ${W}/>`],
      ['not xml'],
    ]
    for (const [xml, donors] of cases) {
      expect(bindUnboundPrefixes(xml, donors)).toBe(original.bindUnboundPrefixes(xml, donors))
    }
  })
})
