/** Stands in for `node:child_process` in GenOffice's engine client: the engine is a script for Node. */
import * as childProcess from 'node:child_process'

export const spawn = (script: string, _args: string[], options: childProcess.SpawnOptions) =>
  childProcess.spawn(
    process.execPath,
    // Node calls its WASI module experimental in a warning, which would end up in crash reports.
    ['--disable-warning=ExperimentalWarning', script],
    options,
  )
