export const printAndWait = (view: Window): Promise<void> =>
  new Promise((resolve) => {
    view.addEventListener('afterprint', () => resolve(), { once: true })
    view.print()
  })

/** Chromium leaves a picture inside an SVG out of the print when it was not decoded before. */
async function decodePicturesOfVectorPages(pages: Document): Promise<void> {
  for (const { href } of pages.querySelectorAll<SVGImageElement>('svg image'))
    await Object.assign(new Image(), { src: href.baseVal })
      .decode()
      .catch(() => {})
}

/** The browser offers the title of the page, not of the frame, as the name of a PDF file. */
async function printUnderName(view: Window, name: string): Promise<void> {
  const title = document.title
  document.title = name
  try {
    await printAndWait(view)
  } finally {
    document.title = title
  }
}

export async function printDocument(html: string, name: string): Promise<void> {
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-same-origin', 'allow-modals')
  frame.style.cssText = 'position: fixed; width: 0; height: 0; border: 0; visibility: hidden'
  frame.srcdoc = html
  try {
    await new Promise((resolve) => {
      frame.addEventListener('load', resolve, { once: true })
      document.body.append(frame)
    })
    const pages = frame.contentDocument!
    pages.documentElement.style.setProperty('print-color-adjust', 'exact')
    await pages.fonts.ready
    await decodePicturesOfVectorPages(pages)
    await printUnderName(frame.contentWindow!, name)
  } finally {
    frame.remove()
  }
}
