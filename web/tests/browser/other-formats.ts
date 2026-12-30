import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'

export const fromRepository = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url))
export const legacyDeck = () =>
  fromRepository('packages/file-parse/tests/fixtures/legacy-sample.ppt')

export const PPT_WORDS = 'Legacy PPT title'
export const ODP_WORDS = '오픈도큐먼트로 쓴 발표'
export function openDocumentDeck(kind: 'presentation' | 'presentation-template'): Buffer {
  const names = [
    ['office', 'office'],
    ['text', 'text'],
    ['style', 'style'],
    ['draw', 'drawing'],
    ['fo', 'xsl-fo-compatible'],
    ['svg', 'svg-compatible'],
  ]
    .map(([prefix, name]) => `xmlns:${prefix}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
    .join(' ')
  const frame = `<draw:frame svg:x="2cm" svg:y="2cm" svg:width="20cm" svg:height="3cm"><draw:text-box><text:p>${ODP_WORDS}</text:p></draw:text-box></draw:frame>`
  const content = `<office:document-content ${names} office:version="1.3"><office:body><office:presentation><draw:page draw:name="p">${frame}</draw:page></office:presentation></office:body></office:document-content>`
  const styles = `<office:document-styles ${names} office:version="1.3"><office:automatic-styles><style:page-layout style:name="P"><style:page-layout-properties fo:page-width="25.4cm" fo:page-height="19.05cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="M" style:page-layout-name="P"/></office:master-styles></office:document-styles>`
  return Buffer.from(
    zipSync({
      mimetype: [strToU8(`application/vnd.oasis.opendocument.${kind}`), { level: 0 }],
      'content.xml': strToU8(content),
      'styles.xml': strToU8(styles),
    }),
  )
}
