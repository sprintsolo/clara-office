import { flushSync } from 'react-dom'
import { answerWhetherPdfCanBeRead } from './pdf-readable'
import { tellWorkerOfUnfinishedText } from './pdf-typing'

/** The worker names the file anew and asks for a save right after that. The save has to know the name. */
const { onFileRenamed } = window.pdfApi
window.pdfApi.onFileRenamed = (handler) => onFileRenamed((path) => flushSync(() => handler(path)))

answerWhetherPdfCanBeRead()
tellWorkerOfUnfinishedText()
await import('../../apps/pdf/src/renderer/main')
