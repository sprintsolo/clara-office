import { runCli as run, type RunOptions } from '../../packages/cli/src/cli'
import { registry } from './commands'

export const runCli = (argv: readonly string[], options?: RunOptions) =>
  run(argv, { registry, ...options })
