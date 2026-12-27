import { t } from '../../../apps/sheets/src/renderer/i18n/locale'
import * as original from '../../../apps/sheets/src/renderer/visual-arrange-actions'
import { workbookMediaDataUrl } from '../../../apps/sheets/src/renderer/workbook-media'
import { selectedVisualIds } from '../../../apps/sheets/src/renderer/WorkbookVisuals'
import { OBJECT_MARK, pasteIntoSheet, rememberCopiedObject } from '../../apps/sheets-clipboard'
import { asPng, blobOfDataUrl, completeLater, copyHtml, say } from '../clipboard'

export * from '../../../apps/sheets/src/renderer/visual-arrange-actions'

type Context = original.VisualArrangeContext
type Visual = NonNullable<ReturnType<typeof original.liveVisual>>

async function shownPicture(sessionId: string, visual: Visual): Promise<Blob | null> {
  if (visual.kind !== 'image') return null
  const whole =
    visual.mediaDataUrl ??
    (await workbookMediaDataUrl(
      await window.desktopApi.readWorkbookMedia({ sessionId, visualId: visual.id }),
    ))
  if (!whole) return null
  return asPng(blobOfDataUrl(visual.crop ? await original.cropDataUrl(whole, visual.crop) : whole))
}

/** GenOffice keeps a copied picture or shape to itself, and the next paste would bring what was copied before it. */
async function putOnClipboard(ctx: Context, sessionId: string, visual: Visual): Promise<boolean> {
  const mark = crypto.randomUUID()
  const html = `<span ${OBJECT_MARK}="${mark}"></span>`
  rememberCopiedObject({
    mark,
    tryPaste() {
      if (ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.isCellEditing()) return false
      return original.handleVisualCommand(ctx, 'visual:paste')
    },
  })
  if (!(await copyHtml(html))) {
    say('notCopied')
    return false
  }
  const write = completeLater(mark)
  void shownPicture(sessionId, visual)
    .then((png) => png && write({ html, png }))
    .catch(() => null)
  return true
}

export const handleVisualCommand: typeof original.handleVisualCommand = (
  ctx,
  command,
  targetId,
) => {
  if (command === 'visual:paste') {
    void pasteIntoSheet()
    return true
  }
  const state = ctx.lazyWorkbookRef.current
  const id = targetId ?? selectedVisualIds().at(-1)
  const visual = state && id ? original.liveVisual(state, id) : null
  if (!visual || (command !== 'visual:copy' && command !== 'visual:cut'))
    return original.handleVisualCommand(ctx, command, targetId)
  const copy = () => putOnClipboard(ctx, state!.file.sessionId, visual)
  const told: Context = {
    ...ctx,
    setMessage(message) {
      if (message === t('appVisualCopied')) void copy()
      ctx.setMessage(message)
    },
    shapeEditRef: {
      current(...edit) {
        void copy().then((isCopied) => isCopied && ctx.shapeEditRef.current(...edit))
      },
    },
  }
  return original.handleVisualCommand(told, command, targetId)
}
