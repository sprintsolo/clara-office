import { ipcMain } from '../runtime/electron-main'
import { LETTERS_OF_PAGES } from '../runtime/pdf-channels'
import { fetchWasm } from '../runtime/pdf-wasm'
import { readShownPdf } from './pdf-lock'

ipcMain.handle(LETTERS_OF_PAGES, async (_event, from, to) => {
  const [{ lettersOfPages }, bytes] = await Promise.all([
    import('../pdf/redact/letters'),
    readShownPdf(),
    fetchWasm(),
  ])
  return lettersOfPages(bytes, from as number, to as number)
})
