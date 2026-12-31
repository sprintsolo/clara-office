import '../runtime/site-request'
import '../runtime/globals'
import { configuredDefaultSaveDir } from '@genoffice/electron-utils'
import { configurePdfRuntime, pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { app, shell } from '../runtime/electron-main'
import { isSaving, serve } from '../runtime/host'
import { fetchPdfiumWhenContentIsEdited } from './pdf-content-edits'
import { findShownPdfByFormerNames, moveShownPdf, newPdf, shownPdf, showPdf } from './pdf-document'
import { readUnlockedCopies, rememberPassword } from './pdf-lock'
import { drawPdfMenu } from './pdf-menu'
import { openDroppedPdfs } from './pdf-open'
import { keepEarlierEdits, refuseChangesWhileReadOnly } from './pdf-read-only'
import { saveCopiesUnderTheirName } from './pdf-save'
import { isSignedCopy, signWithCertificateFiles } from './pdf-sign'

const folderOfNewFiles = configuredDefaultSaveDir(app)
shell.showItemInFolder = () => {}
configurePdfRuntime({ preloadPath: '', openGeneratedPath: () => true })

serve({
  isDocument: (path) => isSaving() || path === shownPdf().path || isSignedCopy(path),
  async open(path) {
    const view = showPdf(path ?? (await newPdf()))
    saveCopiesUnderTheirName()
    rememberPassword(drawPdfMenu)
    readUnlockedCopies()
    signWithCertificateFiles()
    fetchPdfiumWhenContentIsEdited()
    findShownPdfByFormerNames()
    openDroppedPdfs()
    refuseChangesWhileReadOnly()
    drawPdfMenu()
    return view
  },
  isOpenDocumentOutsideWork: (_id, path) => path.startsWith(`${folderOfNewFiles}/`),
  hasUnsavedEdits: pdfIsDirty,
  drawMenu: drawPdfMenu,
  setViewing: keepEarlierEdits,
  rename(_id, _from, to) {
    moveShownPdf(to(shownPdf().path).replace(/\.pdf(?=\.pdf$)/i, ''))
    return shownPdf().path
  },
})
