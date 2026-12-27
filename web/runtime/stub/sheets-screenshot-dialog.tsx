import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../../apps/sheets/src/renderer/i18n/locale'
import { useModalDialog } from '../../../apps/sheets/src/renderer/modal-dialog'
import { captureDisplayFrame } from '../display-capture'

export function ScreenshotDialog({
  onInsert,
  onClose,
}: {
  readonly onInsert: (dataUrl: string, width: number, height: number) => void
  readonly onClose: () => void
}): React.JSX.Element | null {
  const { t } = useI18n()
  const modal = useModalDialog(onClose)
  const [error, setError] = useState<'denied' | 'failed' | null>(null)
  const startedRef = useRef(false)
  const insertRef = useRef(onInsert)
  const closeRef = useRef(onClose)
  insertRef.current = onInsert
  closeRef.current = onClose

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    let active = true
    void captureDisplayFrame().then((result) => {
      if (!active) return
      if (result.status === 'ok') {
        insertRef.current(`data:image/png;base64,${result.base64}`, result.width, result.height)
        closeRef.current()
      } else if (result.status === 'canceled') {
        closeRef.current()
      } else {
        setError(result.status)
      }
    })
    return () => {
      active = false
    }
  }, [])

  if (!error) return null

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="format-cells-dialog screenshot-dialog"
        role="dialog"
        {...modal}
        aria-label={t('dlgScreenshotTitle')}
        onClick={(event) => event.stopPropagation()}
      >
        <header>{t('dlgScreenshotTitle')}</header>
        <section className="dialog-body">
          <p className="dialog-note" role="alert">
            {t(error === 'denied' ? 'dlgScreenshotDenied' : 'dlgScreenshotFailed')}
          </p>
        </section>
        <div className="dialog-actions">
          <button className="secondary" onClick={onClose}>
            {t('dlgClose')}
          </button>
        </div>
      </div>
    </div>
  )
}
