import { invoke, ipcMain, moveToPageAndStore, post } from '../runtime/electron-main'
import { readFileSync } from '../runtime/node/fs'
import { basename } from '../runtime/node/path'
import { HAND_OVER, IS_AHEAD_OF_APPLICATION } from '../runtime/pdf-channels'
import { shownPdf, type PdfView } from './pdf-document'

/** GenOffice writes some edits at once. They stay on the in-memory disk until somebody saves. */
interface Kept {
  view: PdfView
  ofApplication: Buffer
  isAhead: boolean
}
let kept: Kept | null = null

export type HandedOver = { ok: true } | { ok: false; error: string }

const read = (path: string) => readFileSync(path) as Buffer
const keptOfShown = () => (kept?.view === shownPdf().view ? kept : null)
export const isAheadOfApplication = (): boolean => keptOfShown()?.isAhead ?? false

function keep(change: Kept | null): void {
  kept = change
  post({ type: 'event', channel: IS_AHEAD_OF_APPLICATION, args: [isAheadOfApplication()] })
}
export const applicationHasShownPdf = (): void => keep(null)

export function keepUntilSaved(path: string, copyBytes: () => Uint8Array<ArrayBuffer>): void {
  const { view } = shownPdf()
  const ofApplication = keptOfShown()?.ofApplication ?? read(path)
  keep({ view, ofApplication, isAhead: !ofApplication.equals(Buffer.from(copyBytes().buffer)) })
}

ipcMain.handle(HAND_OVER, async (): Promise<HandedOver> => {
  if (!isAheadOfApplication()) return { ok: true }
  const { view, path } = shownPdf()
  const bytes = read(path)
  try {
    const name = basename(path)
    await moveToPageAndStore({ kind: 'document', name, bytes: new Uint8Array(bytes) })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  if (view !== shownPdf().view) return { ok: true }
  const isAhead = !bytes.equals(read(shownPdf().path))
  keep(isAhead ? { view, ofApplication: bytes, isAhead } : null)
  return { ok: true }
})
export const handOverShownPdf = async (): Promise<boolean> =>
  ((await invoke(shownPdf().view, HAND_OVER, [])) as HandedOver).ok
