import '../runtime/globals'
import { configuredDefaultSaveDir } from '@genoffice/electron-utils'
import { configurePdfRuntime, pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { app, shell } from '../runtime/electron-main'
import { serve } from '../runtime/host'
import { fetchPdfiumWhenContentIsEdited } from './pdf-content-edits'
import { moveShownPdf, newPdf, shownPdf, showPdf } from './pdf-document'
import { drawPdfMenu } from './pdf-menu'
import { openDroppedPdfs } from './pdf-open'
import { saveCopiesUnderTheirName } from './pdf-save'

const folderOfNewFiles = configuredDefaultSaveDir(app)
/** The files are with the person already, as downloads or in the application. */
shell.showItemInFolder = () => {}
configurePdfRuntime({ preloadPath: '', openGeneratedPath: () => true })

serve({
  documents: /\.pdf$/i,
  async open(path) {
    const view = showPdf(path ?? (await newPdf()))
    fetchPdfiumWhenContentIsEdited()
    saveCopiesUnderTheirName()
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
