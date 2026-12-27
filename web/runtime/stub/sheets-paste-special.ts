import { ISheetClipboardService } from '@univerjs/sheets-ui'
import * as original from '../../../apps/sheets/src/renderer/paste-special'
import { lookAtClipboard } from '../../apps/sheets-clipboard'
import { readClipboard } from '../clipboard'

export * from '../../../apps/sheets/src/renderer/paste-special'

type Runtime = Parameters<typeof original.readPasteSpecialSource>[0]
const isCopyOfThisWorkbook = (runtime: Runtime, html: string): boolean => {
  const { _copyContentCache: copies } = runtime.univer
    .__getInjector()
    .get(ISheetClipboardService) as unknown as {
    _copyContentCache?: { get(id: string): unknown }
  }
  const id = /data-copy-id="([^\s"]+)"/.exec(html)?.[1]
  return id !== undefined && Boolean(copies?.get(id))
}

/** GenOffice offers its own last copy when the clipboard holds no text or cannot be read. Something newer may be there. */
export const readPasteSpecialSource: typeof original.readPasteSpecialSource = async (runtime) => {
  const contents = await readClipboard()
  if (!contents?.text.trim() && !isCopyOfThisWorkbook(runtime, contents?.html ?? ''))
    return { kind: 'none' }
  return lookAtClipboard(() => original.readPasteSpecialSource(runtime))
}

/** The engine fails on a paste without parameters, which is how the dialog runs "All". */
export const applyPasteSpecial: typeof original.applyPasteSpecial = (runtime, source, options) => {
  const univerAPI = Object.create(runtime.univerAPI, {
    executeCommand: {
      value: (id: string, params: object = {}) => runtime.univerAPI.executeCommand(id, params),
    },
  }) as typeof runtime.univerAPI
  return original.applyPasteSpecial({ ...runtime, univerAPI }, source, options)
}
