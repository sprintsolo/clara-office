import type { RenderRequest } from './contract'
import { drawPdf } from './pdf'

process.once('disconnect', () => process.exit())
process.once('message', async (request) => {
  process.send!(await drawPdf(request as RenderRequest))
})
