import '../runtime/globals'
import { configuredDefaultSaveDir } from '@genoffice/electron-utils'
import { configurePdfRuntime, pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { app, shell } from '../runtime/electron-main'
import { serve } from '../runtime/host'
import { fetchPdfiumWhenContentIsEdited } from './pdf-content-edits'
import { findShownPdfByFormerNames, moveShownPdf, newPdf, shownPdf, showPdf } from './pdf-document'
import { drawPdfMenu } from './pdf-menu'
import { openDroppedPdfs } from './pdf-open'
import { drawFieldsWithOwnFonts, writeTextWithOwnFonts } from './pdf-own-fonts'
import { saveCopiesUnderTheirName } from './pdf-save'

const folderOfNewFiles = configuredDefaultSaveDir(app)
shell.showItemInFolder = () => {}
configurePdfRuntime({ preloadPath: '', openGeneratedPath: () => true })
drawFieldsWithOwnFonts()

serve({
  documentNames: /\.pdf$/i,
  isDocument: (path) => path === shownPdf().path,
  async open(path) {
    const view = showPdf(path ?? (await newPdf()))
    saveCopiesUnderTheirName()
    writeTextWithOwnFonts()
    fetchPdfiumWhenContentIsEdited()
    findShownPdfByFormerNames()
    openDroppedPdfs()
    drawPdfMenu()
    return view
  },
  isOpenDocumentOutsideWork: (_id, path) => path.startsWith(`${folderOfNewFiles}/`),
  hasUnsavedEdits: pdfIsDirty,
  drawMenu: drawPdfMenu,
  rename(_id, _from, to) {
    moveShownPdf(to(shownPdf().path))
    return shownPdf().path
  },
})
