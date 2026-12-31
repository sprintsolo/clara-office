import { t } from '../../apps/pdf/src/renderer/i18n/locale'
import type { SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import { lettersDrawnFor } from '../pdf/drawn-letters'

const isBeyondLatin = (text: string) => /[^\0-\xff]/.test(text)

function* textsOfFields({ formValues, formFields = [] }: SavePdfRequest) {
  for (const { name, value = '' } of formValues) yield { name, text: value }
  for (const { name, value = '', options = [] } of formFields)
    for (const text of [value, ...options]) yield { name, text }
}

export function refuseFieldsWithoutFont(): void {
  const { save, canDrawText } = window.pdfApi
  const isDrawable = (text: string) => canDrawText(text.replace(/\s+/g, ' '))

  async function firstRefused(request: SavePdfRequest): Promise<string | null> {
    for (const { name, text: typed } of textsOfFields(request)) {
      const text = lettersDrawnFor(typed)
      if (!isBeyondLatin(text) || (await isDrawable(text))) continue
      const letters = [...new Set(text)].filter(isBeyondLatin)
      const drawable = await Promise.all(letters.map(isDrawable))
      const refused = letters.filter((_, index) => !drawable[index]).join(' ')
      return `${name}: ${refused || text}`
    }
    return null
  }

  window.pdfApi.save = async (request) => {
    try {
      const refused = await firstRefused(request)
      if (refused) return { ok: false, error: `${t('textNoFontErr')} ${refused}` }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
    return save(request)
  }
}
