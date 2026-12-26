import * as original from '../../../apps/sheets/src/main/temp-files'
import { untilCallsInProgressEnd } from '../electron-main'
import { rmSync } from '../node/fs'

export * from '../../../apps/sheets/src/main/temp-files'

/**
 * GenOffice looks for a snapshot in the folder above the one it was put in, and so leaves it to the next start of the
 * application. Here each session that ends would leave a whole workbook in memory. A save that began before the session
 * ended still reads the snapshot.
 */
export const cleanupSessionResources: typeof original.cleanupSessionResources = async (session) => {
  await original.cleanupSessionResources(session)
  void untilCallsInProgressEnd().then(() => rmSync(session.snapshotPath, { force: true }))
}
