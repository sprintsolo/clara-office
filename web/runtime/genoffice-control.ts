/** What GenOffice's page answers when its command line asks an open document what is selected or to go to a place. */
type Reply =
  | { status: 'ok'; result: Record<string, unknown> }
  | { status: 'not_ready' }
  | { status: 'error'; error: { message: string } }
interface GenOfficeWindow {
  __genofficeControl?(request: { cmd: string; target?: unknown }): Reply | Promise<Reply>
}

const WAIT_MS = 5_000
const POLL_MS = 50

async function control(request: { cmd: string; target?: unknown }) {
  const start = performance.now()
  while (performance.now() - start < WAIT_MS) {
    const reply = await (window as GenOfficeWindow).__genofficeControl?.(request)
    if (reply?.status === 'ok') return reply.result
    if (reply?.status === 'error') throw new Error(reply.error.message)
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  throw new Error('the editor is not ready: retry in a moment')
}
export const selection = () => control({ cmd: 'selection' })
export const goTo = (target: unknown) => control({ cmd: 'goto', target })
