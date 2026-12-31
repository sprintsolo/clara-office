import { imposePrintPdf } from '../../../apps/pdf/src/main/print-imposition'
import * as original from '../../../apps/pdf/src/main/save-pdf'
import { DEFAULT_PRINT_LAYOUT } from '../../../apps/pdf/src/shared/print-layout'
import { lockedAsBefore } from '../../apps/pdf-locked-again'

export * from '../../../apps/pdf/src/main/save-pdf'

export const extractPagesBytes: typeof original.extractPagesBytes = (file, pages) =>
  lockedAsBefore(file, (unlocked) => original.extractPagesBytes(unlocked, pages))

export const splitPagesBytes: typeof original.splitPagesBytes = (file, perPage) =>
  lockedAsBefore(file, (unlocked) => original.splitPagesBytes(unlocked, perPage))

/** Pages that are put on a sheet lose their form fields and comments, unless these are drawn as for printing. */
export const mergePagesBytes: typeof original.mergePagesBytes = (file, options) =>
  lockedAsBefore(file, async (unlocked) =>
    original.mergePagesBytes(
      await imposePrintPdf(unlocked, undefined, DEFAULT_PRINT_LAYOUT),
      options,
    ),
  )
