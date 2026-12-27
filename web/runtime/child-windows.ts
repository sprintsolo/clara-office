/** Opens secondary browser windows and connects them to the opener's worker over a MessageChannel. */
import { language } from './language'
import { openBrowserTab } from './links'
import type { ToWorker } from './protocol'

const WINDOW_PARAM = 'window'
const READY_MESSAGE = 'clara:child-ready'
const PORT_MESSAGE = 'clara:child-port'
const CLOSED_MESSAGE = 'clara:child-closed'
const CONNECT_TIMEOUT_MS = 10_000

export interface ChildWindowCallbacks {
  onOpened?(id: number): void
  onBlocked?(id: number): void
  onClosed?(id: number): void
}

export interface ChildWindowHost {
  open(id: number, url: string, width?: number, height?: number): void
  close(id: number): void
}

interface ScreenDetail {
  availLeft: number
  availTop: number
  availWidth: number
  availHeight: number
}
interface ScreenDetails {
  currentScreen: ScreenDetail
  screens: ScreenDetail[]
}

let cachedScreens: ScreenDetails | null = null
let screensRequested = false

/** Reads external display coordinates only when permission was already granted, never prompting. */
function refreshGrantedScreens(): void {
  if (screensRequested) return
  const win = window as Window & { getScreenDetails?: () => Promise<ScreenDetails> }
  if (typeof win.getScreenDetails !== 'function' || !navigator.permissions?.query) return
  screensRequested = true
  void navigator.permissions
    .query({ name: 'window-management' as PermissionName })
    .then((status) => {
      if (status.state !== 'granted') return
      return win.getScreenDetails!().then((details) => {
        cachedScreens = details
      })
    })
    .catch(() => {})
}

function externalScreenBounds(): ScreenDetail | null {
  if (!cachedScreens) return null
  return cachedScreens.screens.find((s) => s !== cachedScreens!.currentScreen) ?? null
}

function resolveChildUrl(rawUrl: string, token: string): string {
  const parsed = new URL(rawUrl, location.href)
  const appName =
    parsed.protocol === 'genoffice-app:'
      ? `${parsed.hostname}.html`
      : location.pathname.split('/').pop() || 'slides.html'
  const query = new URLSearchParams(parsed.search)
  if (!query.has('lang')) query.set('lang', language)
  query.set(WINDOW_PARAM, token)
  const target = new URL(appName, location.href)
  target.search = query.toString()
  return target.href
}

export function isChildWindow(query = new URLSearchParams(location.search)): boolean {
  return query.has(WINDOW_PARAM)
}

export function createChildWindowHost(
  sendToWorker: (message: ToWorker, transfer?: Transferable[]) => void,
  callbacks: ChildWindowCallbacks = {},
): ChildWindowHost {
  refreshGrantedScreens()

  interface Entry {
    id: number
    token: string
    popup: Window
    port2: MessagePort
    transferred: boolean
    closedByWorker: boolean
    watch: ReturnType<typeof setInterval>
  }

  const byId = new Map<number, Entry>()
  const byToken = new Map<string, Entry>()
  let nextToken = 0

  const cleanup = (entry: Entry): void => {
    clearInterval(entry.watch)
    byId.delete(entry.id)
    byToken.delete(entry.token)
    if (!entry.transferred) entry.port2.close()
  }

  const reportUserClose = (entry: Entry): void => {
    if (entry.closedByWorker || !byId.has(entry.id)) return
    cleanup(entry)
    sendToWorker({ type: 'window-closed', id: entry.id })
    callbacks.onClosed?.(entry.id)
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== location.origin || !event.data || typeof event.data !== 'object') return
    const { type, token } = event.data as { type?: unknown; token?: unknown }
    if (typeof token !== 'string') return
    const entry = byToken.get(token)
    if (!entry || event.source !== entry.popup) return
    if (type === READY_MESSAGE && !entry.transferred) {
      entry.transferred = true
      entry.popup.postMessage({ type: PORT_MESSAGE, token }, location.origin, [entry.port2])
    } else if (type === CLOSED_MESSAGE) {
      reportUserClose(entry)
    }
  })

  const closeAll = (): void => {
    for (const entry of [...byId.values()]) {
      entry.closedByWorker = true
      cleanup(entry)
      try {
        entry.popup.close()
      } catch {
        /* ignore already-closed popup */
      }
    }
  }
  window.addEventListener('pagehide', closeAll)
  window.addEventListener('unload', closeAll)

  return {
    open(id, url, width, height) {
      const token = `${id}-${++nextToken}`
      const external = externalScreenBounds()
      const w = external?.availWidth ?? width ?? Math.min(1280, screen.availWidth)
      const h = external?.availHeight ?? height ?? Math.min(720, screen.availHeight)
      const features = [
        'popup',
        `width=${Math.round(w)}`,
        `height=${Math.round(h)}`,
        ...(external
          ? [`left=${Math.round(external.availLeft)}`, `top=${Math.round(external.availTop)}`]
          : []),
      ].join(',')
      const popup = openBrowserTab(resolveChildUrl(url, token), '_blank', features)
      if (!popup) {
        sendToWorker({ type: 'window-open-result', id, ok: false })
        callbacks.onBlocked?.(id)
        return
      }
      const { port1, port2 } = new MessageChannel()
      const entry: Entry = {
        id,
        token,
        popup,
        port2,
        transferred: false,
        closedByWorker: false,
        watch: setInterval(() => {
          if (popup.closed) reportUserClose(entry)
        }, 250),
      }
      byId.set(id, entry)
      byToken.set(token, entry)
      sendToWorker({ type: 'window-open-result', id, ok: true, port: port1 }, [port1])
      callbacks.onOpened?.(id)
    },
    close(id) {
      const entry = byId.get(id)
      if (!entry) return
      entry.closedByWorker = true
      cleanup(entry)
      try {
        entry.popup.close()
      } catch {
        /* ignore already-closed popup */
      }
    },
  }
}

export function takeChildWindowPort(query: URLSearchParams): Promise<MessagePort | null> {
  const token = query.get(WINDOW_PARAM)
  const opener = window.opener as Window | null
  if (!token || !opener || opener.closed) return Promise.resolve(null)

  const notifyClose = (): void => {
    try {
      if (!opener.closed) opener.postMessage({ type: CLOSED_MESSAGE, token }, location.origin)
    } catch {
      /* opener may be gone */
    }
  }
  window.addEventListener('pagehide', notifyClose)
  window.addEventListener('unload', notifyClose)

  return new Promise((resolve) => {
    const finish = (port: MessagePort | null): void => {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(port)
    }
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== location.origin || event.source !== opener) return
      const data = event.data as { type?: unknown; token?: unknown } | null
      if (data?.type !== PORT_MESSAGE || data.token !== token) return
      finish(event.ports[0] ?? null)
    }
    const timer = setTimeout(() => finish(null), CONNECT_TIMEOUT_MS)
    window.addEventListener('message', onMessage)
    try {
      opener.postMessage({ type: READY_MESSAGE, token }, location.origin)
    } catch {
      finish(null)
    }
  })
}
