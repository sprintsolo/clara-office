import { readFileSync } from 'node:fs'
import { hbSubsetWasmPath } from '../../../../apps/pdf/src/main/wasm-path'

type HarfBuzz = {
  memory: WebAssembly.Memory
  malloc(size: number): number
  free(pointer: number): void
  hb_blob_create(data: number, length: number, mode: number, user: number, destroy: number): number
  hb_blob_destroy(blob: number): void
  hb_blob_get_data(blob: number, length: number): number
  hb_blob_get_length(blob: number): number
  hb_face_create(blob: number, index: number): number
  hb_face_destroy(face: number): void
  hb_face_reference_blob(face: number): number
  hb_set_add(set: number, value: number): void
  hb_subset_input_create_or_fail(): number
  hb_subset_input_destroy(input: number): void
  hb_subset_input_glyph_set(input: number): number
  hb_subset_input_set_flags(input: number, flags: number): void
  hb_subset_or_fail(face: number, input: number): number
}

const HB_MEMORY_MODE_WRITABLE = 2
const HB_SUBSET_FLAGS_RETAIN_GIDS = 0x2
const HB_SUBSET_FLAGS_NOTDEF_OUTLINE = 0x40

let loading: Promise<HarfBuzz> | undefined
const loadHarfBuzz = () =>
  (loading ??= WebAssembly.instantiate(readFileSync(hbSubsetWasmPath())).then(
    ({ instance }) => instance.exports as unknown as HarfBuzz,
  ))

export async function withGlyphs(
  font: Buffer,
  glyphs: Iterable<number>,
): Promise<Buffer | undefined> {
  const harfbuzz = await loadHarfBuzz()
  const data = harfbuzz.malloc(font.length)
  new Uint8Array(harfbuzz.memory.buffer).set(font, data)
  const blob = harfbuzz.hb_blob_create(data, font.length, HB_MEMORY_MODE_WRITABLE, 0, 0)
  const face = harfbuzz.hb_face_create(blob, 0)
  const input = harfbuzz.hb_subset_input_create_or_fail()
  const kept = harfbuzz.hb_subset_input_glyph_set(input)
  for (const glyph of glyphs) harfbuzz.hb_set_add(kept, glyph)
  harfbuzz.hb_subset_input_set_flags(
    input,
    HB_SUBSET_FLAGS_RETAIN_GIDS | HB_SUBSET_FLAGS_NOTDEF_OUTLINE,
  )
  const subset = harfbuzz.hb_subset_or_fail(face, input)
  const result = subset ? harfbuzz.hb_face_reference_blob(subset) : 0
  try {
    if (!result) return undefined
    const start = harfbuzz.hb_blob_get_data(result, 0)
    const length = harfbuzz.hb_blob_get_length(result)
    return Buffer.from(new Uint8Array(harfbuzz.memory.buffer).slice(start, start + length))
  } finally {
    if (result) harfbuzz.hb_blob_destroy(result)
    if (subset) harfbuzz.hb_face_destroy(subset)
    harfbuzz.hb_subset_input_destroy(input)
    harfbuzz.hb_face_destroy(face)
    harfbuzz.hb_blob_destroy(blob)
    harfbuzz.free(data)
  }
}
