import { dialogTitle } from '@genoffice/ui'
import { t } from '../../apps/pdf/src/renderer/i18n/locale'
import { showMessage } from '../runtime/dialog'
import { inChosenLanguage } from '../runtime/language'
import koreanUrl from '../pdf/ClaraSansKR-Regular.ttf.gz?url'

const labels = inChosenLanguage({
  en: { failed: 'The Korean letters could not be downloaded', detail: 'Try again.' },
  ko: { failed: '한글 글꼴을 내려받지 못했습니다', detail: '다시 시도하세요.' },
})

const FONT = 'Clara Sans KR'
const WITHOUT_LATIN =
  'U+1100-11FF, U+203B, U+20A9, U+2100-9FFF, U+A960-A97F, U+AC00-D7FF, U+F900-FAFF, U+FF00-FFEF'
const KOREAN =
  /[\p{Script=Hangul}\p{Script=Han}₩※\u2460-\u24FF\u3000-\u303F\u3200-\u33FF\uFF00-\uFFEF]/u
const FIELDS = 'input:not([type=file]), textarea'
const DRAWN_AS_PICTURES = ':is(.pdf-stamp-dialog, .pdf-sign-dialog, .pdf-static-text-dialog)'

async function fetchLetters(): Promise<void> {
  const response = await fetch(koreanUrl)
  if (!response.ok) throw new Error(`${koreanUrl}: HTTP ${response.status}`)
  const file = await response.blob()
  const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  // A server may send a `.gz` file with `Content-Encoding: gzip`, and the browser then unpacks it.
  const isPacked = first === 0x1f && second === 0x8b
  const font = isPacked ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file.stream()
  const face = new FontFace(FONT, await new Response(font).arrayBuffer(), {
    unicodeRange: WITHOUT_LATIN,
  })
  document.fonts.add(await face.load())
}

let letters: Promise<void> | null = null
let areLettersHere = false
function bringLetters(): Promise<void> {
  letters ??= fetchLetters().then(
    () => void (areLettersHere = true),
    (error: unknown) => {
      letters = null
      throw error
    },
  )
  return letters
}

export const bringLettersFor = async (words: string): Promise<void> =>
  KOREAN.test(words) ? bringLetters() : undefined

/** GenOffice has one dialog for the text that it draws on a form and the text that it saves with a font. */
const isSavedWithFont = (dialog: Element) =>
  (['insertTextTitle', 'editInsertedText'] as const).some(
    (title) => dialog.getAttribute('aria-label') === dialogTitle(t(title)),
  )
function isWithKorean(button: HTMLButtonElement): boolean {
  const dialog = button.closest(DRAWN_AS_PICTURES)
  if (!dialog || isSavedWithFont(dialog)) return false
  return [...dialog.querySelectorAll<HTMLInputElement>(FIELDS)].some(({ value }) =>
    KOREAN.test(value),
  )
}

const waiting = new WeakSet<HTMLButtonElement>()
async function pressWithLetters(button: HTMLButtonElement): Promise<void> {
  if (waiting.has(button)) return
  waiting.add(button)
  try {
    await bringLetters()
  } catch (error) {
    if (!button.isConnected) return
    await showMessage({ message: labels.failed, detail: `${labels.detail} (${String(error)})` })
    return
  } finally {
    waiting.delete(button)
  }
  if (isWithKorean(button)) button.click()
}

/** GenOffice draws headers, watermarks and typed signatures as pictures, and a canvas does not wait for a font. */
export function drawKoreanLettersOnPictures(): void {
  window.addEventListener('input', ({ target }) => {
    if (!(target instanceof Element && target.matches(FIELDS))) return
    const dialog = target.closest(DRAWN_AS_PICTURES)
    if (!dialog || isSavedWithFont(dialog)) return
    if (KOREAN.test((target as HTMLInputElement).value)) bringLetters().catch(() => {})
  })
  window.addEventListener(
    'click',
    (event) => {
      if (areLettersHere || !(event.target instanceof Element)) return
      const button = event.target.closest<HTMLButtonElement>('.modal-actions .btn-primary')
      if (!button || !isWithKorean(button)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      void pressWithLetters(button)
    },
    { capture: true },
  )
}
