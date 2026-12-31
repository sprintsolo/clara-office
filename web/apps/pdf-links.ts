import { openOnlyWebAndMailLinks } from '../runtime/links'

/** GenOffice leaves a click on a link of a page to the browser, and its desktop decides which addresses open. */
export function openLinksOfPages(): void {
  openOnlyWebAndMailLinks()
  window.addEventListener('click', ({ target }) => {
    const link = target instanceof Element && target.closest<HTMLAnchorElement>('a[target=_blank]')
    if (link) window.open(link.href)
  })
}
