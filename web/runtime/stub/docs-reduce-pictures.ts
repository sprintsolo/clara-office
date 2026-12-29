import {
  planMediaReduction,
  rasterInfo,
  tiffToDataUrlAsync,
  type MediaReductionTarget,
} from '@genoffice/docx-engine'
import { unzipSync } from 'fflate'
import * as original from '../../../apps/docs/src/renderer/reduce-pictures'
import { recordUnreadableFormats } from '../docs-unreadable-formats'
import { identifyImageFormat, uniqueFormats } from '../image-format'

export * from '../../../apps/docs/src/renderer/reduce-pictures'

async function targetBytes(target: MediaReductionTarget): Promise<Uint8Array | null> {
  if (target.data) return target.data
  if (!target.lazyUrl) return null
  try {
    const res = await fetch(target.lazyUrl)
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}

async function canBrowserDecode(data: Uint8Array, mime: string): Promise<boolean> {
  if (typeof createImageBitmap !== 'function') return true
  try {
    const bitmap = await createImageBitmap(new Blob([data as BlobPart], { type: mime }))
    bitmap.close()
    return true
  } catch {
    return false
  }
}

function dataUrlBytes(url: string): Uint8Array | null {
  const match = /^data:[^;,]*;base64,(.*)$/s.exec(url)
  if (!match) return null
  try {
    return Uint8Array.from(atob(match[1]!), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i])

function matchesSelection(target: MediaReductionTarget, only: readonly string[]): boolean {
  if (target.lazyUrl) return only.includes(target.lazyUrl)
  if (!target.data) return false
  for (const url of only) {
    const bytes = dataUrlBytes(url)
    if (bytes && sameBytes(bytes, target.data)) return true
  }
  return false
}

async function detectUnreadableFormats(
  docx: Uint8Array,
  options: original.ReduceOptions,
  reducedDocx: Uint8Array | null,
): Promise<string[]> {
  const plan = await planMediaReduction(docx, options.ppi, {
    deleteCropped: options.deleteCropped,
  })
  const formats: string[] = []
  let entries: Record<string, Uint8Array> | null = null
  const partOf = (path: string): Uint8Array | null => {
    if (!entries) {
      try {
        entries = unzipSync(docx)
      } catch {
        entries = {}
      }
    }
    return entries[path] ?? null
  }
  let reducedEntries: Record<string, Uint8Array> | null = null
  const wasReplaced = (path: string, originalBytes: Uint8Array): boolean => {
    if (!reducedDocx) return false
    if (!reducedEntries) {
      try {
        reducedEntries = unzipSync(reducedDocx)
      } catch {
        reducedEntries = {}
      }
    }
    const after = reducedEntries[path]
    return !after || !sameBytes(after, originalBytes)
  }

  if (!options.only) {
    for (const kept of plan.kept) {
      if (kept.reason !== 'format') continue
      formats.push(identifyImageFormat(partOf(kept.partPath), kept.partPath))
    }
  }

  for (const target of plan.targets) {
    if (options.only && !matchesSelection(target, options.only)) continue
    const data = await targetBytes(target)
    if (!data) {
      formats.push(identifyImageFormat(null, target.partPath))
      continue
    }
    if (wasReplaced(target.partPath, data)) continue
    const read = rasterInfo(data)
    if (!read || read.mime !== target.mime) {
      formats.push(identifyImageFormat(data, target.partPath))
      continue
    }
    if (!read.resamplable) continue
    if (read.mime === 'image/tiff') {
      const decoded = await tiffToDataUrlAsync(data).catch(() => null)
      if (!decoded) formats.push('TIFF')
      continue
    }
    if (!(await canBrowserDecode(data, read.mime))) {
      formats.push(identifyImageFormat(data, target.partPath))
    }
  }

  return uniqueFormats(formats)
}

export const reducePictures: typeof original.reducePictures = async (docx, options) => {
  const result = await original.reducePictures(docx, options)
  const unreadable = await detectUnreadableFormats(docx, options, result.bytes).catch(() => [])
  recordUnreadableFormats(result.outcome, unreadable)
  return result
}
