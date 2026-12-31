import { flushSync } from 'react-dom'
import { refuseFieldsWithoutFont } from './pdf-letters-without-font'
import { answerWhetherPdfCanBeRead } from './pdf-readable'
import { tellWorkerOfUnfinishedText } from './pdf-typing'

/** GenOffice keeps the name in React state, where a save right after a rename would still find the old one. */
const { onFileRenamed } = window.pdfApi
window.pdfApi.onFileRenamed = (handler) => onFileRenamed((path) => flushSync(() => handler(path)))

answerWhetherPdfCanBeRead()
tellWorkerOfUnfinishedText()
refuseFieldsWithoutFont()
await import('../../apps/pdf/src/renderer/main')
