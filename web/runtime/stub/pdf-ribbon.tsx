import { useLayoutEffect, useState, useSyncExternalStore, type ComponentProps } from 'react'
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
import { ConversionProgress } from '../../apps/pdf-conversion-progress'
import { isTextUnfinished } from '../../apps/pdf-typing'
import { ipcRenderer } from '../electron-renderer'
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

function SaveFailure({ t, reason }: { t: Host['t']; reason: string }) {
  const [isRead, setRead] = useState(false)
  if (isRead) return null
  return (
    <div className="pdf-toast pdf-toast-notice" role="status">
      <span>{`${t('saveFailed')}: ${reason}`}</span>
      <button type="button" onClick={() => setRead(true)}>
        {t('ok')}
      </button>
    </div>
  )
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
        }}
      />
      {isRefused && <SaveFailure t={h.t} reason={error} />}
      <ConversionProgress text={h.t('exporting')} />
    </>
  )
}
