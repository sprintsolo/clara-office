import type { ScanResult, ScanTask } from '../../../apps/slides/src/main/font-scan'
import { putFilesInto } from '../../apps/slides-fonts'

export const scanFontDirs = (tasks: ScanTask[]): (ScanResult | undefined)[] =>
  tasks.map((task, i) =>
    i === 0 && task.kind === 'flat' ? { kind: 'flat', files: putFilesInto(task.dir) } : undefined,
  )
