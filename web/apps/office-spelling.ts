import enAffUrl from 'spelling:en.aff'
import enDicUrl from 'spelling:en.dic'
import koAffUrl from 'spelling:ko.aff'
import koDicUrl from 'spelling:ko.dic'
import hunspellWasmUrl from 'hunspell-wasm/wasm/hunspell.wasm?url'
import { inChosenLanguage } from '../runtime/language'
import { startSpelling } from '../runtime/spell'

const labels = inChosenLanguage({
  en: {
    failed: 'Spelling cannot be checked because the dictionary could not be loaded.',
    close: 'Close',
  },
  ko: { failed: '사전을 불러오지 못해 맞춤법을 검사할 수 없습니다.', close: '닫기' },
})

export function showSpellingUnavailableNotice(): void {
  if (document.querySelector('.clara-spell-unavailable')) return
  const banner = document.createElement('div')
  banner.className = 'clara-spell-unavailable'
  banner.setAttribute('role', 'status')
  Object.assign(banner.style, {
    position: 'fixed',
    right: '16px',
    bottom: '34px',
    zIndex: '900',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '6px',
    background: '#2b2b2b',
    color: '#fff',
    fontSize: '12px',
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.2)',
  })
  const text = document.createElement('span')
  text.textContent = labels.failed
  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.textContent = '×'
  dismiss.setAttribute('aria-label', labels.close)
  Object.assign(dismiss.style, {
    border: 'none',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    fontSize: '14px',
    lineHeight: '1',
    padding: '0 2px',
  })
  dismiss.addEventListener('click', () => banner.remove())
  banner.append(text, dismiss)
  document.body.append(banner)
}

export interface OfficeSpellingOptions {
  isReady: () => boolean
  onLanguageReady?: () => void
  onDictionaryChange?: () => void
  onFailed?: (error: string) => void
}

const addressOf = (url: string): string => new URL(url, location.href).href

let started = false
let startNow: (() => void) | null = null

export function ensureOfficeSpellingStarted(): void {
  startNow?.()
}

export function isPainted(selector: string): boolean {
  for (const el of document.querySelectorAll(selector)) {
    const rect = el.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return true
  }
  return false
}

export function startOfficeSpellingAfterFirstPaint(options: OfficeSpellingOptions): void {
  let frame = 0

  const stopWaiting = () => {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }

  const begin = () => {
    if (started) return
    started = true
    stopWaiting()
    startSpelling(
      {
        wasm: addressOf(hunspellWasmUrl),
        dictionaries: {
          'en-US': { affUrl: addressOf(enAffUrl), dicUrl: addressOf(enDicUrl) },
          ko: { affUrl: addressOf(koAffUrl), dicUrl: addressOf(koDicUrl) },
        },
      },
      {
        onLanguageReady: options.onLanguageReady,
        onDictionaryChange: options.onDictionaryChange,
        onFailed: (error) => {
          showSpellingUnavailableNotice()
          options.onFailed?.(error)
        },
      },
    )
  }

  startNow = begin

  const check = () => {
    if (started) return
    if (!options.isReady()) {
      frame = requestAnimationFrame(check)
      return
    }
    stopWaiting()
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(begin)
    })
  }

  frame = requestAnimationFrame(check)
}
