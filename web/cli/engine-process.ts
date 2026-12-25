import * as childProcess from 'node:child_process'

export const spawn = (script: string, _args: string[], options: childProcess.SpawnOptions) =>
  childProcess.spawn(process.execPath, [script], options)
