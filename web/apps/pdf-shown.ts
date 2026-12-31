import { strings } from '../../apps/pdf/src/renderer/i18n/strings'

const inEveryLanguage = (key: 'loadError' | 'noFile') =>
  Object.values(strings).map((texts) => texts[key])
const FAILURES = inEveryLanguage('loadError')
const NOTHING = inEveryLanguage('noFile')

/** GenOffice tells nobody how opening a document went. It shows the document, or a sentence in its place. */
export function whatPdfShows(): 'document' | 'failure' | 'nothing' | undefined {
  if (document.querySelector('.pdf-page-content, .pdf-page-broken')) return 'document'
  const sentence = document.querySelector('.pdf-placeholder')?.textContent
  if (!sentence) return undefined
  if (FAILURES.some((failure) => sentence.startsWith(failure))) return 'failure'
  return NOTHING.includes(sentence) ? 'nothing' : undefined
}
