import { showMessage } from '../runtime/dialog'
import { inChosenLanguage } from '../runtime/language'

const labels = inChosenLanguage({
  en: {
    notKept: 'The signature was not kept for the next time',
    notRemoved: 'The signature could not be removed',
  },
  ko: {
    notKept: '서명을 다음에 쓰도록 남기지 못했습니다',
    notRemoved: '서명을 지우지 못했습니다',
  },
})

/** GenOffice says nothing when one of these fails. In a browser that keeps nothing they always do. */
export function tellWhenSignaturesAreNotKept(): void {
  const { addSavedSignature, removeSavedSignature } = window.pdfApi
  const orTell =
    <Given, Result>(message: string, change: (given: Given) => Promise<Result>) =>
    (given: Given) =>
      change(given).catch(async (error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error)
        await showMessage({ message, detail })
        throw error
      })
  window.pdfApi.addSavedSignature = orTell(labels.notKept, addSavedSignature)
  window.pdfApi.removeSavedSignature = orTell(labels.notRemoved, removeSavedSignature)
}
