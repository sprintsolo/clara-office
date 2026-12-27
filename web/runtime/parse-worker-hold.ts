let holds = 0
const idleSchedulers = new Set<() => void>()

export function isParseWorkerHeld(): boolean {
  return holds > 0
}

export function registerParseWorkerIdle(schedule: () => void): () => void {
  idleSchedulers.add(schedule)
  return () => {
    idleSchedulers.delete(schedule)
  }
}

export function holdParseWorker(): () => void {
  holds++
  let released = false
  return () => {
    if (released) return
    released = true
    holds = Math.max(0, holds - 1)
    if (holds === 0) {
      for (const schedule of idleSchedulers) schedule()
    }
  }
}
