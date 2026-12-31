const WRITTEN_AT_ONCE = [
  'snapshotFile',
  'setPageSize',
  'cropPages',
  'replacePages',
  'insertPdf',
  'restoreFile',
  'signWithCertificate',
] as const

const running = { saves: 0, requests: 0, loads: 0 }
const listeners = new Set<() => void>()
function count(kind: keyof typeof running, value: number): void {
  running[kind] = value
  listeners.forEach((listener) => listener())
}

export const isFileChanging = (): boolean => Object.values(running).some((value) => value > 0)
export function onFileChanging(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const noteSave = (isRunning: boolean): void => count('saves', Number(isRunning))
export const loadsInFlight = {
  get current() {
    return running.loads
  },
  set current(value: number) {
    count('loads', value)
  },
}
export function followChangesOfFile(): void {
  for (const name of WRITTEN_AT_ONCE) {
    const request = window.pdfApi[name] as (...args: unknown[]) => Promise<unknown>
    const counted = async (...args: unknown[]) => {
      count('requests', running.requests + 1)
      try {
        return await request(...args)
      } finally {
        count('requests', running.requests - 1)
      }
    }
    Object.assign(window.pdfApi, { [name]: counted })
  }
}
