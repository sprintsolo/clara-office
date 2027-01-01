import '../runtime/site-request'
import '../runtime/globals'
import { configuredDefaultSaveDir } from '@genoffice/electron-utils'
import { configurePdfRuntime, pdfIsDirty } from '../../apps/pdf/src/main/pdf-main'
import { changePropertiesInXmpToo } from '../pdf/properties-in-xmp'
import { app, ipcMain, shell } from '../runtime/electron-main'
import { serve } from '../runtime/host'
import { MAY_RECOGNIZE } from '../runtime/pdf-channels'
import { commandsThatRead, runAgentCommand } from './pdf-agent'
import { compareWithLockedPdfs } from './pdf-compare'
import { fetchPdfiumWhenContentIsEdited } from './pdf-content-edits'
import { findShownPdfByFormerNames, moveShownPdf, newPdf, shownPdf, showPdf } from './pdf-document'
import { isAheadOfApplication, keepUntilSaved } from './pdf-kept-writes'
import './pdf-letters'
import { readUnlockedCopies, followLockChecks } from './pdf-lock'
import { drawPdfMenu } from './pdf-menu'
import { openDroppedPdfs } from './pdf-open'
import { onLockChange } from './pdf-password'
import { drawFieldsWithOwnFonts, writeTextWithOwnFonts } from './pdf-own-fonts'
import { handOverPicturesTogether } from './pdf-pictures'
import { noteEditsBeforeReadOnly, refuseChangesWhileReadOnly } from './pdf-read-only'
import {
  keepNameWhilePagesChange,
  exportBesideTheDocument,
  isHandedOverAtOnce,
  saveCopiesUnderTheirName,
} from './pdf-save'
import { isSignedCopy, signWithCertificateFiles } from './pdf-sign'
import { makeLockedAndSignedPdfsSmaller } from './pdf-smaller'
import { tellWhatPageEditsLeaveOut } from './pdf-tell-left-out'

const folderOfNewFiles = configuredDefaultSaveDir(app)
shell.showItemInFolder = () => {}
ipcMain.handle(MAY_RECOGNIZE, async () =>
  (await import('../ocr/may-recognize')).mayRecognize('cancel'),
)
configurePdfRuntime({ preloadPath: '', openGeneratedPath: () => true })
drawFieldsWithOwnFonts()
changePropertiesInXmpToo()

serve({
  isDocument: (path) => isHandedOverAtOnce(path) || path === shownPdf().path || isSignedCopy(path),
  keepUntilSaved: (path, copyBytes) => !isHandedOverAtOnce(path) && keepUntilSaved(path, copyBytes),
  async open(path) {
    const view = showPdf(path ?? (await newPdf()))
    saveCopiesUnderTheirName()
    makeLockedAndSignedPdfsSmaller()
    tellWhatPageEditsLeaveOut()
    exportBesideTheDocument()
    handOverPicturesTogether()
    compareWithLockedPdfs()
    followLockChecks()
    onLockChange(() => {
      noteEditsBeforeReadOnly()
      drawPdfMenu()
    })
    readUnlockedCopies()
    writeTextWithOwnFonts()
    signWithCertificateFiles()
    fetchPdfiumWhenContentIsEdited()
    findShownPdfByFormerNames()
    keepNameWhilePagesChange()
    openDroppedPdfs()
    refuseChangesWhileReadOnly()
    drawPdfMenu()
    return view
  },
  isOpenDocumentOutsideWork: (_id, path) => path.startsWith(`${folderOfNewFiles}/`),
  hasUnsavedEdits: (id) => pdfIsDirty(id) || isAheadOfApplication(),
  drawMenu: drawPdfMenu,
  commandsThatRead,
  runAgentCommand,
  setViewing: async () => noteEditsBeforeReadOnly(),
  rename(_id, _from, to) {
    moveShownPdf(to(shownPdf().path).replace(/\.pdf(?=\.pdf$)/i, ''))
    return shownPdf().path
  },
})
