const calls = require('./in-process.cjs')

process.once('disconnect', () => process.exit())
process.once('message', async ({ call, request, memoryMb }) => {
  process.send(await calls[call](request, memoryMb))
})
