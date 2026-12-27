import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../../apps/slides/src/renderer/i18n/locale'
import { useModalDialog } from '../../../apps/slides/src/renderer/components/modal-dialog'
import {
  clipPixels,
  type Screenshot,
} from '../../../apps/slides/src/renderer/components/ScreenshotDialog'
import { captureDisplayFrame } from '../display-capture'

export { clipPixels, type Screenshot }

export function ScreenshotDialog({
  onInsert,
  onClose,
}: {
  onInsert: (shot: Screenshot) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { titleId, dialogProps } = useModalDialog(onClose)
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
        insertRef.current({
          base64: result.base64,
          width: result.width,
          height: result.height,
        })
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
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal screenshot-dlg" {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>{t('ribbonScreenshot')}</h2>
        <p className="dlg-note" role="alert">
          {t(error === 'denied' ? 'ribbonScreenshotDenied' : 'ribbonScreenshotFailed')}
        </p>
        <div className="modal-actions">
          <button onClick={onClose}>{t('ribbonCancel')}</button>
        </div>
      </div>
    </div>
  )
}
