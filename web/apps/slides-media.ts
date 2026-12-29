import { sharedPathGrants } from '@genoffice/electron-utils'
import { listMasterParts, pageMasterPath, parseMasterPart } from '@genoffice/pptx-engine'
import { backgroundTarget, compressTargets } from '../../apps/slides/src/main/picture-compress'
import { sessions } from '../../apps/slides/src/main/session-state'
import type { AddMediaBytesOp, CompressPicturesOp } from '../../apps/slides/src/shared/ipc'
import { app, dialog, nativeImage, wrapHandler, type WebContents } from '../runtime/electron-main'
import {
  identifyImageFormat,
  uniqueFormats,
  unreadableFormatMessage,
} from '../runtime/image-format'
import imageCodecUrl from '../engine/dist/image-codec.wasm?url'
import { loadImageCodec } from '../runtime/image-codec'
import { makeDirs } from '../runtime/fs-tree'
import { placeFile, rmSync } from '../runtime/node/fs'

const COMPRESSIBLE_EXT = new Set(['png', 'jpg', 'jpeg'])
const ensureImageCodec = () => loadImageCodec(imageCodecUrl)

let nextPosterTemp = 0

function collectUnreadableFormats(senderId: number, op: CompressPicturesOp): string[] {
  const session = sessions.get(senderId)
  if (!session) return []
  const me = session.masterEdit
  const { opened } = session
  const partOf = (partPath: string, page: boolean) => {
    const slide = me?.partPath === partPath ? me.slide : parseMasterPart(opened.archive, partPath)
    if (!slide) return []
    const { elements, bodyPrefix, background } = slide
    return [{ part: partPath, slide, elements, ...(page ? { bodyPrefix, background } : {}) }]
  }
  const handout = pageMasterPath(opened.archive, 'handout')
  const parts = op.sourceIds
    ? me
      ? partOf(me.partPath, !me.page)
      : []
    : [
        ...listMasterParts(opened.archive).flatMap((p) => partOf(p.partPath, true)),
        ...(handout ? partOf(handout, false) : []),
      ]
  const pages = [...opened.deck.slides, ...parts]
  const slideIndex = me ? opened.deck.slides.length : op.slideIndex
  const seen = new Set<string>()
  const formats: string[] = []

  const checkMedia = (mediaRef: string) => {
    if (seen.has(mediaRef)) return
    seen.add(mediaRef)
    const bytes = opened.archive.readBytes(mediaRef)
    if (!bytes) return
    const ext = mediaRef.split('.').pop()?.toLowerCase() ?? ''
    if (!COMPRESSIBLE_EXT.has(ext) || nativeImage.createFromBuffer(Buffer.from(bytes)).isEmpty()) {
      formats.push(identifyImageFormat(bytes, mediaRef))
    }
  }

  pages.forEach((page, index) => {
    if (op.sourceIds && index !== slideIndex) return
    const bg = !op.sourceIds ? backgroundTarget(page, opened.deck.size) : null
    for (const target of [...(bg ? [bg] : []), ...compressTargets(page.elements, op.sourceIds)]) {
      const pic = target.el?.type === 'picture' ? target.el : undefined
      const fill = pic
        ? undefined
        : target.el
          ? (target.el as { fill?: typeof page.background }).fill
          : page.background
      const mediaRef = pic ? pic.mediaRef : fill?.type === 'image' ? fill.mediaRef : undefined
      if (mediaRef) checkMedia(mediaRef)
      if (pic?.layerRef) checkMedia(pic.layerRef)
    }
  })

  return uniqueFormats(formats)
}

export function enableSlidesMedia(): void {
  for (const channel of ['slides:save-as-template', 'slides:image-thumbs', 'slides:insert-image']) {
    wrapHandler(channel, (handler) => async (...args) => {
      await ensureImageCodec()
      return handler(...args)
    })
  }

  wrapHandler('slides:compress-pictures', (compress) => async (event, op) => {
    await ensureImageCodec()
    const sender = (event as { sender: WebContents }).sender
    const unreadable = collectUnreadableFormats(sender.id, op as CompressPicturesOp)
    const result = await compress(event, op)
    if (unreadable.length > 0) {
      const { title, detail } = unreadableFormatMessage(unreadable, app.language)
      dialog.showErrorBox(title, detail)
    }
    return result
  })

  // Screen recordings send base64 video bytes without a file path; place them briefly in /tmp so
  // GenOffice's videoPoster path runs and extracts a cover frame for them too.
  wrapHandler('slides:add-media-bytes', (add) => async (event, rawOp) => {
    const op = rawOp as AddMediaBytesOp
    if (op.kind !== 'video' || 'path' in op) return add(event, rawOp)
    const sender = (event as { sender: WebContents }).sender
    const ext = op.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm'
    const tempPath = `/tmp/video-poster-${++nextPosterTemp}.${ext}`
    const bytes = Buffer.from(op.base64, 'base64')
    makeDirs('/tmp')
    placeFile(tempPath, bytes)
    sharedPathGrants().grant(sender.id, [tempPath])
    try {
      const { base64: _dropped, ...rest } = op
      return await add(event, { ...rest, path: tempPath })
    } finally {
      rmSync(tempPath, { force: true })
    }
  })
}
