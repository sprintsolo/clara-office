import '../runtime/site-request'
import '../runtime/globals'
import { configuredDefaultSaveDir } from '@genoffice/electron-utils'
import { configurePdfRuntime, pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { app, shell } from '../runtime/electron-main'
import { serve } from '../runtime/host'
import { fetchPdfiumWhenContentIsEdited } from './pdf-content-edits'
import { findShownPdfByFormerNames, moveShownPdf, newPdf, shownPdf, showPdf } from './pdf-document'
import { isAheadOfApplication, keepUntilSaved } from './pdf-kept-writes'
import { drawPdfMenu } from './pdf-menu'
import { openDroppedPdfs } from './pdf-open'
import { keepEarlierEdits, refuseChangesWhileReadOnly } from './pdf-read-only'
import { isHandedOverAtOnce, saveCopiesUnderTheirName } from './pdf-save'

const folderOfNewFiles = configuredDefaultSaveDir(app)
shell.showItemInFolder = () => {}
configurePdfRuntime({ preloadPath: '', openGeneratedPath: () => true })

serve({
  isDocument: (path) => isHandedOverAtOnce(path) || path === shownPdf().path,
  keepsUntilSaved(path, copyBytes) {
    if (isHandedOverAtOnce(path) || path !== shownPdf().path) return false
    keepUntilSaved(path, copyBytes)
    return true
  },
  async open(path) {
    const view = showPdf(path ?? (await newPdf()))
    saveCopiesUnderTheirName()
    fetchPdfiumWhenContentIsEdited()
    findShownPdfByFormerNames()
    openDroppedPdfs()
    refuseChangesWhileReadOnly()
    drawPdfMenu()
    return view
  },
  isOpenDocumentOutsideWork: (_id, path) => path.startsWith(`${folderOfNewFiles}/`),
  hasUnsavedEdits: (id) => pdfIsDirty(id) || isAheadOfApplication(),
  drawMenu: drawPdfMenu,
  setViewing: keepEarlierEdits,
  rename(_id, _from, to) {
    moveShownPdf(to(shownPdf().path).replace(/\.pdf(?=\.pdf$)/i, ''))
    return shownPdf().path
  },
})
