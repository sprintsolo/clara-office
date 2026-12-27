import type { ChildWindowCallbacks } from '../runtime/child-windows'
import { ipcRenderer } from '../runtime/electron-renderer'
import { language } from '../runtime/language'
import './slides-present.css'

const LABELS = {
  en: {
    blocked: 'The browser blocked the audience window. Allow pop-ups to open it, or continue here.',
    closed: 'The audience window was closed. Reopen it, or continue here.',
    open: 'Open Audience Window',
    reopen: 'Reopen Audience Window',
  },
  ko: {
    blocked: '브라우저가 청중 창을 막았습니다. 팝업을 허용한 뒤 다시 열거나 여기서 계속하세요.',
    closed: '청중 창이 닫혔습니다. 다시 열거나 여기서 계속하세요.',
    open: '청중 창 열기',
    reopen: '청중 창 다시 열기',
  },
}
const labels = LABELS[language.startsWith('ko') ? 'ko' : 'en']

type AudienceNotice = 'none' | 'blocked' | 'closed'

let wantFullscreen = false
let exitingFullscreen = false
let audienceNotice: AudienceNotice = 'none'
let observer: MutationObserver | null = null
let pendingAudienceOpen: Promise<void> | null = null
let finishAudienceOpen: (() => void) | null = null
let audienceOpenTimer: ReturnType<typeof setTimeout> | null = null

function settleAudienceOpen(): void {
  if (audienceOpenTimer !== null) {
    clearTimeout(audienceOpenTimer)
    audienceOpenTimer = null
  }
  const done = finishAudienceOpen
  finishAudienceOpen = null
  pendingAudienceOpen = null
  done?.()
}

function beginAudienceOpen(): void {
  settleAudienceOpen()
  pendingAudienceOpen = new Promise<void>((resolve) => {
    finishAudienceOpen = resolve
  })
  audienceOpenTimer = setTimeout(settleAudienceOpen, 300)
}

function requestPageFullscreen(): Promise<void> {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) {
    return Promise.resolve()
  }
  return document.documentElement.requestFullscreen().catch(() => {})
}

function syncNotice(): void {
  const topBar = document.querySelector<HTMLElement>('.presenter .pv-top')
  if (!topBar) {
    if (audienceNotice !== 'none' && !document.querySelector('.presenter')) {
      audienceNotice = 'none'
    }
    return
  }
  const existing = topBar.querySelector<HTMLElement>('.co-audience-notice')
  if (audienceNotice === 'none') {
    existing?.remove()
    return
  }
  if (existing && existing.dataset.state === audienceNotice) return
  const notice = existing ?? document.createElement('div')
  notice.className = 'co-audience-notice'
  notice.setAttribute('role', 'status')
  notice.setAttribute('aria-live', 'polite')
  notice.dataset.state = audienceNotice

  let text = notice.querySelector<HTMLSpanElement>('span')
  let button = notice.querySelector<HTMLButtonElement>('button')
  if (!text || !button) {
    notice.replaceChildren()
    text = document.createElement('span')
    button = document.createElement('button')
    button.type = 'button'
    button.className = 'co-audience-reopen'
    button.addEventListener('click', () => {
      if (button!.disabled) return
      button!.disabled = true
      const api = (window as unknown as { slidesApi?: { presenterStart(): Promise<unknown> } })
        .slidesApi
      void api?.presenterStart().finally(() => {
        button!.disabled = false
      })
    })
    notice.append(text, button)
  }
  const nextText = audienceNotice === 'blocked' ? labels.blocked : labels.closed
  const nextButton = audienceNotice === 'blocked' ? labels.open : labels.reopen
  if (text.textContent !== nextText) text.textContent = nextText
  if (button.textContent !== nextButton) button.textContent = nextButton
  if (!notice.parentElement) topBar.append(notice)
}

function setAudienceNotice(next: AudienceNotice): void {
  audienceNotice = next
  syncNotice()
  if (next !== 'none' && !observer) {
    const root = document.getElementById('root') ?? document.body
    observer = new MutationObserver(() => {
      syncNotice()
      if (audienceNotice === 'none' && observer) {
        observer.disconnect()
        observer = null
      }
    })
    observer.observe(root, { childList: true, subtree: true })
  } else if (next === 'none' && observer) {
    observer.disconnect()
    observer = null
  }
}

export function installSlidesPresentation(): ChildWindowCallbacks {
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      const wasExiting = exitingFullscreen
      exitingFullscreen = false
      if (wasExiting && wantFullscreen) void requestPageFullscreen()
    }
  })

  ipcRenderer.prepareBeforeSending('slides:presenter-start', () => {
    beginAudienceOpen()
    return Promise.resolve()
  })

  ipcRenderer.answerInPage('slides:show-fullscreen', async (on: boolean) => {
    if (on) {
      if (pendingAudienceOpen) await pendingAudienceOpen
      wantFullscreen = true
      if (!document.fullscreenElement) await requestPageFullscreen()
      return
    }
    wantFullscreen = false
    settleAudienceOpen()
    if (document.fullscreenElement && document.exitFullscreen) {
      exitingFullscreen = true
      await document.exitFullscreen().catch(() => {
        exitingFullscreen = false
      })
    }
  })

  return {
    onOpened() {
      settleAudienceOpen()
      setAudienceNotice('none')
    },
    onBlocked() {
      settleAudienceOpen()
      setAudienceNotice('blocked')
    },
    onClosed() {
      setAudienceNotice('closed')
    },
  }
}
