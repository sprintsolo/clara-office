#!/usr/bin/env node
import './node-globals'
import { EXIT } from '../../packages/cli/src/result'
import { runCli } from './run'

process.once('beforeExit', () => {
  process.stderr.write('clara-office: stopped before the command finished\n')
  process.exit(EXIT.conversion)
})
void runCli(process.argv.slice(2)).then((code) => {
  // stdout is asynchronous on a pipe; exiting before it drains cuts a long answer short.
  process.stdout.write('', () => process.exit(code))
})
