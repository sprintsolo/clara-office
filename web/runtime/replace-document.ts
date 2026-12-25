/** GenOffice opens a file over the open document and keeps a recovery copy. A page has none, so it asks first. */
import { dialog, wrapHandler, type WebContents } from './electron-main'

const { showOpenDialog } = dialog
const NOTHING_PICKED = { canceled: true, filePaths: [] }

/**
 * `mayReplace` is asked after the file was picked, or at once where the arguments name the file already. A browser opens
 * its file dialog only soon after a click, which a save in between could outlast.
 */
export function askBeforeReplacing(
  channel: string,
  mayReplace: (view: WebContents) => Promise<boolean>,
  namesFile: (args: unknown[]) => boolean = () => false,
): void {
  wrapHandler(channel, (handler) => async (event, ...args) => {
    const { sender } = event as { sender: WebContents }
    if (namesFile(args)) return (await mayReplace(sender)) ? handler(event, ...args) : null
    const pickAndAsk: typeof showOpenDialog = async (...options) => {
      dialog.showOpenDialog = showOpenDialog
      const picked = await showOpenDialog(...options)
      return picked.canceled || (await mayReplace(sender)) ? picked : NOTHING_PICKED
    }
    dialog.showOpenDialog = pickAndAsk
    try {
      return await handler(event, ...args)
    } finally {
      if (dialog.showOpenDialog === pickAndAsk) dialog.showOpenDialog = showOpenDialog
    }
  })
}
