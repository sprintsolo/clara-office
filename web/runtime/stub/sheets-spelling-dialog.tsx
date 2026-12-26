import { useEffect, useSyncExternalStore, type ComponentProps } from 'react'
import * as original from '../../../apps/sheets/src/renderer/SpellingDialog'
import { useI18n } from '../../../apps/sheets/src/renderer/i18n/locale'
import { ensureOfficeSpellingStarted } from '../../apps/office-spelling'
import { getSpellState, subscribeSpellState } from '../spell'

const COPY = {
  en: {
    loading: 'Loading spelling dictionary…',
    failed: 'Spelling cannot be checked because the dictionary could not be loaded.',
  },
  ko: {
    loading: '맞춤법 사전을 불러오는 중입니다…',
    failed: '사전을 불러오지 못해 맞춤법을 검사할 수 없습니다.',
  },
}

export function SpellingDialog(props: ComponentProps<typeof original.SpellingDialog>) {
  const spell = useSyncExternalStore(subscribeSpellState, getSpellState)
  const { t, lang } = useI18n()

  useEffect(() => {
    if (spell.status === 'idle') ensureOfficeSpellingStarted()
  }, [spell.status])

  if (spell.status === 'ready') return <original.SpellingDialog {...props} />

  const copy = COPY[lang.startsWith('ko') ? 'ko' : 'en']
  const failed = spell.status === 'failed'

  return (
    <div
      className="find-replace-panel"
      role="dialog"
      aria-label={t('appSpellTitle')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          props.onClose()
        }
      }}
    >
      <header>
        {t('appSpellTitle')}
        <button
          type="button"
          className="fr-close"
          aria-label={t('dlgClose')}
          onClick={props.onClose}
        >
          ×
        </button>
      </header>
      {failed ? (
        <div className="fr-status spelling-error" role="alert">
          {copy.failed}
        </div>
      ) : (
        <div className="fr-status spelling-loading" role="status" aria-busy="true">
          {copy.loading}
        </div>
      )}
      <div className="dialog-actions fr-actions">
        <button type="button" onClick={props.onClose}>
          {t('dlgClose')}
        </button>
      </div>
    </div>
  )
}
