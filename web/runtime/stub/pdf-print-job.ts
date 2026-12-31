import * as original from '../../../apps/pdf/src/renderer/usePrintJob'
import { ipcRenderer } from '../electron-renderer'
import { MAY_PRINT } from '../pdf-channels'

export * from '../../../apps/pdf/src/renderer/usePrintJob'

export const usePrintJob: typeof original.usePrintJob = (document) => {
  const job = original.usePrintJob(document)
  return {
    ...job,
    async openPrintDlg() {
      if (await ipcRenderer.invoke(MAY_PRINT)) job.openPrintDlg()
    },
  }
}
