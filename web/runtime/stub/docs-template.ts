import * as original from '@genoffice/docx-engine'
import { inPlainWords } from '../../apps/docs-refusals'

export * from '@genoffice/docx-engine'

export const templateAsDocx: typeof original.templateAsDocx = async (bytes) => {
  try {
    return await original.templateAsDocx(bytes)
  } catch (error) {
    throw inPlainWords(error)
  }
}
