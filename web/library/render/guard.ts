import { rmSync } from 'node:fs'
import { Family } from './processes'

const temporary = process.argv[2]!

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {})

process.stdin.resume().once('close', async () => {
  await new Family(temporary).end({ except: process.pid })
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5 })
})
