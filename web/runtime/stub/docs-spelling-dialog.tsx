import { useSyncExternalStore, type ComponentProps } from 'react'
import * as original from '../../../apps/docs/src/renderer/components/SpellingDialog'
import {
  useModalHoldsFocus,
  useModalKeys,
} from '../../../apps/docs/src/renderer/components/modal-keys'
import { useI18n } from '../../../apps/docs/src/renderer/i18n/locale'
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
  const keys = useModalKeys(props.onClose)
  useModalHoldsFocus(keys.ref)

  if (spell.status === 'ready') return <original.SpellingDialog {...props} />

  const copy = COPY[lang.startsWith('ko') ? 'ko' : 'en']
  const failed = spell.status === 'failed'

  return (
    <div
      className="modal-backdrop manual-hyphenation-backdrop"
      ref={keys.ref}
      onKeyDown={keys.onKeyDown}
    >
      <form
        className="modal gs-form tco-dialog spelling-dialog"
        role="dialog"
        aria-label={t('appSpellingTitle')}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          props.onClose()
        }}
      >
        <h2>{t('appSpellingTitle')}</h2>
        {failed ? (
          <p className="spelling-error" role="alert">
            {copy.failed}
          </p>
        ) : (
          <p className="spelling-loading" role="status" aria-busy="true">
            {copy.loading}
          </p>
        )}
        <div className="modal-actions">
          {failed ? (
            <button type="submit" className="primary" autoFocus>
              {t('appOk')}
            </button>
          ) : (
            <button type="button" onClick={props.onClose}>
              {t('appClose')}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
