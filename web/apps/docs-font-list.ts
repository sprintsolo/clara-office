type LocalFonts = readonly { family: string }[]
const page = window as { queryLocalFonts?: () => Promise<LocalFonts> }
const query = page.queryLocalFonts

/** Chrome answers a refusal with an empty list. GenOffice keeps a list, and asks again after an error. */
if (query)
  page.queryLocalFonts = async () => {
    const fonts = await query.call(window)
    if (fonts.length === 0) throw new DOMException('no permission', 'NotAllowedError')
    return fonts
  }
