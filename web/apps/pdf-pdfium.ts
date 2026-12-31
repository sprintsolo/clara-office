import { fetchWasm } from '../runtime/pdf-wasm'

export async function loadPdfium() {
  await fetchWasm()
  return (await import('../../apps/pdf/src/main/text-edit')).loadPdfium()
}
