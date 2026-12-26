import { safeExternalUrl } from '@genoffice/electron-utils/safe-external-url'

export const openTabOfThisPage = window.open.bind(window)

export function openOnlyWebAndMailLinks(): void {
  window.open = (address) => {
    const link = safeExternalUrl(address, { allowedProtocols: ['http:', 'https:', 'mailto:'] })
    if (link) openTabOfThisPage(link, '_blank', 'noopener,noreferrer')
    return null
  }
  window.addEventListener('auxclick', (event) => {
    const link = event.target instanceof Element && event.target.closest<HTMLElement>('a[href]')
    if (!link || event.button !== 1) return
    event.preventDefault()
    if (!link.isContentEditable) window.open(link.getAttribute('href')!)
  })
}
