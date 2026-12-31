import {
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from 'react'
import type { AutoSaveDefault, AutoSaveDefaultApi } from '@genoffice/ui'
import * as original from '../../../apps/pdf/src/renderer/ribbon/PdfRibbon'
import { useAutosave } from '../../../apps/pdf/src/renderer/useAutosave'
import {
  isSavingAs,
  onSavingChange,
  presentSaving,
  savePdf,
  writePendingWith,
} from '../../apps/pdf-hand-over'
import { finishTyping, isTextUnfinished } from '../../apps/pdf-typing'
import { ipcRenderer } from '../electron-renderer'
import { MAY_EXPORT_PICTURES } from '../pdf-channels'
import { useAutoSavePref } from './auto-save'

type Host = ComponentProps<typeof original.PdfRibbon>['h']

const autoSaveOfApplication: AutoSaveDefaultApi = {
  getAutoSaveDefault: () =>
    ipcRenderer.invoke('app:get-auto-save-default') as Promise<AutoSaveDefault>,
  onAutoSaveDefaultChanged(handler) {
    const listener = (_event: unknown, value: AutoSaveDefault) => handler(value)
    ipcRenderer.on('app:auto-save-default-changed', listener)
    return () => void ipcRenderer.removeListener('app:auto-save-default-changed', listener)
  },
}
function useAutoSave(isUnsaved: boolean, isSaving: boolean): void {
  const [isOn] = useAutoSavePref('aipdf.autoSave', autoSaveOfApplication)
  useAutosave(
    () => isOn && isUnsaved && !isSaving && !isSavingAs() && !isTextUnfinished(),
    () => void savePdf(true),
  )
}

function Notice({ t, text, onRead }: { t: Host['t']; text: string; onRead(): void }) {
  return (
    <div className="pdf-toast pdf-toast-notice" role="status">
      <span>{text}</span>
      <button type="button" onClick={onRead}>
        {t('ok')}
      </button>
    </div>
  )
}

function SaveFailure({ t, reason }: { t: Host['t']; reason: string }) {
  const [isRead, setRead] = useState(false)
  if (isRead) return null
  return <Notice t={t} text={`${t('saveFailed')}: ${reason}`} onRead={() => setRead(true)} />
}

interface NewFile {
  make(h: Host): unknown
  isWritten: boolean
}

/** GenOffice makes a smaller copy of the file as it is, and pictures of the pages from before it was written. */
function useFileWithEdits(h: Host, refuse: () => void) {
  const [file, setFile] = useState<NewFile | null>(null)
  useEffect(() => {
    if (!file) return
    setFile(null)
    if (h.redactions.length > 0) refuse()
    else if (file.isWritten || !h.dirty) file.make(h)
    else
      void h.save(false, true).then((isWritten) => {
        if (isWritten) setFile({ ...file, isWritten })
      })
  }, [file, h, refuse])
  return async (make: NewFile['make']) => {
    await finishTyping()
    setFile({ make, isWritten: false })
  }
}

const NOTHING_TO_CHANGE = {
  undoStack: [],
  redoStack: [],
  written: { undo: 0, redo: 0 },
  redactions: [],
}

/** GenOffice counts an edit as saved when it is in the file on the in-memory disk. */
export function PdfRibbon({ h }: { h: Host }) {
  const { isAheadOfApplication, state, error } = useSyncExternalStore(onSavingChange, presentSaving)
  useLayoutEffect(() => writePendingWith(h.save, h.saveState === 'saving'))
  const dirty = h.dirty || isAheadOfApplication
  const isOfEditor = state === 'idle' || h.saveState === 'saving' || h.saveState === 'error'
  const latest = isOfEditor ? h.saveState : state
  const saveState = latest === 'saved' && dirty ? 'idle' : latest
  const isRefused = latest === 'error' && !isOfEditor
  useAutoSave(dirty, saveState === 'saving')
  const [isMarked, setMarked] = useState(false)
  const makeFileWithEdits = useFileWithEdits(h, () => setMarked(true))
  return (
    <>
      <original.PdfRibbon
        h={{
          ...h,
          ...(h.readOnly && NOTHING_TO_CHANGE),
          ...(isRefused && { saveError: error }),
          dirty,
          saveState,
          async save() {
            await savePdf()
            return true
          },
          exportImages: (allPages, format) =>
            makeFileWithEdits(async (written) => {
              const goOn = h.t(format === 'jpg' ? 'exportImagesJpg' : 'exportImages')
              if (await ipcRenderer.invoke(MAY_EXPORT_PICTURES, goOn))
                await written.exportImages(allPages, format)
            }),
          reduceFileSize: () => makeFileWithEdits((written) => written.reduceFileSize()),
          openMergePagesDlg: () => void finishTyping().then(h.openMergePagesDlg),
          setSplitPagesDlg: (isOpen) => void finishTyping().then(() => h.setSplitPagesDlg(isOpen)),
        }}
      />
      {isRefused && <SaveFailure t={h.t} reason={error} />}
      {isMarked && (
        <Notice t={h.t} text={h.t('redactStructureBlocked')} onRead={() => setMarked(false)} />
      )}
    </>
  )
}
