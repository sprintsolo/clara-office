import { safeExternalUrl } from '@genoffice/electron-utils/safe-external-url'

export const openBrowserTab = window.open.bind(window)

const linkOf = ({ target }: Event) =>
  target instanceof Element ? target.closest<HTMLElement>('a[href]') : null

export function openOnlyWebAndMailLinks(): void {
  window.open = (address) => {
    const link = safeExternalUrl(address, { allowedProtocols: ['http:', 'https:', 'mailto:'] })
    if (link) openBrowserTab(new URL(link).href, '_blank', 'noopener,noreferrer')
    return null
  }
  window.addEventListener(
    'click',
    (event) => {
      if (linkOf(event)) event.preventDefault()
    },
    { capture: true },
  )
  window.addEventListener('auxclick', (event) => {
    const link = linkOf(event)
    if (!link || event.button !== 1) return
    event.preventDefault()
    if (!link.isContentEditable) window.open(link.getAttribute('href')!)
  })
}
