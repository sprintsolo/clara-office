/** Chrome answers a refusal with an empty list. */
type LocalFonts = readonly { family: string }[]
const browser = window as { queryLocalFonts?: () => Promise<LocalFonts> }
const query = browser.queryLocalFonts

if (query)
  browser.queryLocalFonts = async () => {
    const fonts = await query.call(window)
    const refused = fonts.length === 0
    if (refused) throw new DOMException('no permission', 'NotAllowedError')
    return fonts
  }
