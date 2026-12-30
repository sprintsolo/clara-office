const OLDEST = 26

if (Number.parseInt(process.versions.node) < OLDEST)
  throw new Error(
    `clara-office-render needs Node.js ${OLDEST} or later, and this is ${process.version}. Node.js 26 is the first long-term version that can keep a process off the network.`,
  )

export {}
