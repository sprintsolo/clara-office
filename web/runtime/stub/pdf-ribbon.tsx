import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type PropsWithChildren,
} from 'react'
import type { AutoSaveDefault, AutoSaveDefaultApi } from '@genoffice/ui'
import * as original from '../../../apps/pdf/src/renderer/ribbon/PdfRibbon'
import { useI18n } from '../../../apps/pdf/src/renderer/i18n/locale'
import { useAutosave } from '../../../apps/pdf/src/renderer/useAutosave'
import {
  isSavingAs,
  onSavingChange,
  presentSaving,
  savePdf,
  writePendingWith,
} from '../../apps/pdf-hand-over'
import { ConversionProgress } from '../../apps/pdf-conversion-progress'
import { hasPagesNotSaved, onPanelShown, showRibbon } from '../../apps/pdf-editor-for-agent'
import {
  forgetPartsLeftOut,
  onPartsLeftOut,
  partsLeftOut,
  sentenceOf,
} from '../../apps/pdf-left-out'
import { PAGE_EDIT_LABELS } from '../../apps/pdf-page-edit-labels'
import type { MayExportPictures } from '../../apps/pdf-pictures'
import {
  isProtectionChanged,
  noteProtectionChange,
  onProtectionChange,
} from '../../apps/pdf-protection-change'
import {
  forgetRedactionReport,
  onRedactionReport,
  redactionReport,
  sentencesOf,
} from '../../apps/pdf-redaction-report'
import { finishTyping, isTextUnfinished } from '../../apps/pdf-typing'
import { goOnWith } from '../../ocr/interrupted-pass'
import { hasUnsavedWords } from '../../ocr/recognized-words'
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

function NoticesBelowThoseOfGenOffice({ children }: PropsWithChildren) {
  const notices = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const { style } = document.documentElement
    const observer = new ResizeObserver(([entry]) =>
      style.setProperty('--pdf-notices-height', `${entry!.contentRect.height}px`),
    )
    observer.observe(notices.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="pdf-notices" ref={notices}>
      {children}
    </div>
  )
}

function SaveFailure({ t, reason }: { t: Host['t']; reason: string }) {
  const [isRead, setRead] = useState(false)
  if (isRead) return null
  return <Notice t={t} text={`${t('saveFailed')}: ${reason}`} onRead={() => setRead(true)} />
}

function PartsLeftOut({ t }: { t: Host['t'] }) {
  const { lang } = useI18n()
  const parts = useSyncExternalStore(onPartsLeftOut, partsLeftOut)
  if (!parts.length) return null
  return <Notice t={t} text={sentenceOf(parts, lang)} onRead={forgetPartsLeftOut} />
}

function StillThere({ t }: { t: Host['t'] }) {
  const { lang } = useI18n()
  const report = useSyncExternalStore(onRedactionReport, redactionReport)
  const sentences = report ? sentencesOf(report, lang) : []
  if (!sentences.length) return null
  return <Notice t={t} text={sentences.join('\n')} onRead={forgetRedactionReport} />
}

function SignatureWillGo({ t, withPages }: { t: Host['t']; withPages: boolean }) {
  const { lang } = useI18n()
  const [isRead, setRead] = useState(false)
  if (isRead) return null
  const { signatureWillGo, signatureWillGoWithSave } = PAGE_EDIT_LABELS[lang]
  const text = withPages ? signatureWillGo : signatureWillGoWithSave
  return <Notice t={t} text={text} onRead={() => setRead(true)} />
}

/** A PDF with a password is written anew with each save, and so is one that gets or loses its password. */
function useIsWrittenAnew({ doc, dirty }: Host): boolean {
  const isChanged = useSyncExternalStore(onProtectionChange, isProtectionChanged)
  const [locked, setLocked] = useState<Host['doc']>(null)
  useEffect(() => {
    noteProtectionChange(false)
    void doc?.getMetadata().then(
      ({ info }) => {
        if ((info as { EncryptFilterName?: string | null }).EncryptFilterName) setLocked(doc)
      },
      () => {},
    )
  }, [doc])
  return isChanged || (dirty && doc !== null && doc === locked)
}

interface NewFile {
  make(h: Host): unknown
  writesLeft: number
}
const MOST_WRITES = 3

function useFileWithEdits(h: Host, refuse: (reason: string) => void) {
  const [file, setFile] = useState<NewFile | null>(null)
  useEffect(() => {
    if (!file) return
    setFile(null)
    if (h.redactions.length > 0) refuse(h.t('redactStructureBlocked'))
    else if (!h.dirty) file.make(h)
    else if (file.writesLeft === 0) refuse(h.t('saveFailed'))
    else
      void h.save(false, true).then((areEditsWritten) => {
        if (areEditsWritten) setFile({ ...file, writesLeft: file.writesLeft - 1 })
      })
  }, [file, h, refuse])
  return async (make: NewFile['make']) => {
    await finishTyping()
    setFile({ make, writesLeft: MOST_WRITES })
  }
}

const askForPictures = (goOn: string) =>
  ipcRenderer.invoke(MAY_EXPORT_PICTURES, goOn) as Promise<MayExportPictures>

const NOTHING_TO_CHANGE = {
  undoStack: [],
  redoStack: [],
  written: { undo: 0, redo: 0 },
  redactions: [],
}

const nothingToWrite = async () => true

/** GenOffice counts an edit as saved when it is in the file on the in-memory disk. */
export function PdfRibbon({ h }: { h: Host }) {
  const { isAheadOfApplication, state, error } = useSyncExternalStore(onSavingChange, presentSaving)
  useLayoutEffect(() => {
    const isSaving = h.saveState === 'saving'
    writePendingWith(h.readOnly && !h.dirty ? nothingToWrite : h.save, isSaving)
    showRibbon(h)
    goOnWith(() => h.startOcrPass(null, 0, Infinity), isSaving)
  })
  const dirty = h.dirty || isAheadOfApplication
  const isOfEditor = state === 'idle' || h.saveState === 'saving' || h.saveState === 'error'
  const latest = isOfEditor ? h.saveState : state
  const saveState = latest === 'saved' && dirty ? 'idle' : latest
  const isRefused = latest === 'error' && !isOfEditor
  useAutoSave(dirty, saveState === 'saving')
  const hasNewPages = useSyncExternalStore(onPanelShown, hasPagesNotSaved)
  const isWrittenAnew = useIsWrittenAnew(h)
  const [refusal, setRefusal] = useState<string | null>(null)
  const makeFileWithEdits = useFileWithEdits(h, setRefusal)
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
          requestRedactionSaveAs() {
            const mustSaveFirst = hasUnsavedWords(h.doc)
            setRefusal(mustSaveFirst ? h.t('redactSaveFirst') : null)
            if (!mustSaveFirst) h.requestRedactionSaveAs()
          },
          exportImages: (allPages, format) =>
            makeFileWithEdits(async (written) => {
              const goOn = h.t(format === 'jpg' ? 'exportImagesJpg' : 'exportImages')
              const { may, error } = await askForPictures(goOn)
              if (may) await written.exportImages(allPages, format)
              else if (error) setRefusal(`${h.t('saveFailed')}: ${error}`)
            }),
          reduceFileSize: () => makeFileWithEdits((written) => written.reduceFileSize()),
          openExtractDlg: () => void finishTyping().then(h.openExtractDlg),
          openMergePagesDlg: () => void finishTyping().then(h.openMergePagesDlg),
          setSplitPagesDlg: (isOpen) => void finishTyping().then(() => h.setSplitPagesDlg(isOpen)),
        }}
      />
      <NoticesBelowThoseOfGenOffice>
        <StillThere t={h.t} />
        <PartsLeftOut t={h.t} />
        {(hasNewPages || isWrittenAnew) && h.digitalSignatures.length > 0 && (
          <SignatureWillGo t={h.t} withPages={hasNewPages} />
        )}
        {isRefused && <SaveFailure t={h.t} reason={error} />}
        {refusal && <Notice t={h.t} text={refusal} onRead={() => setRefusal(null)} />}
      </NoticesBelowThoseOfGenOffice>
      <ConversionProgress t={h.t} />
    </>
  )
}
