import { expect, type Page } from '@playwright/test'

type Wanted = Record<string, string | null>
interface Hold {
  wanted: Wanted
  isOver: boolean
  send: (() => void) | null
}
declare global {
  interface Window {
    heldBack: { posted: unknown[]; holds: Hold[] }
  }
}

export const AN_ANSWER: Wanted = { type: 'answer' }
export const A_FILE_TO_PARSE: Wanted = { type: null }
export const aCall = (channel: string): Wanted => ({ type: 'invoke', channel })

const holdAt = (page: Page, at: number) => ({
  untilHeld: () =>
    expect
      .poll(() => page.evaluate((at) => window.heldBack.holds[at]!.send !== null, at), {
        timeout: 30_000,
      })
      .toBe(true),
  letGo: () =>
    page.evaluate((at) => {
      const hold = window.heldBack.holds[at]!
      hold.isOver = true
      hold.send?.()
    }, at),
})

export async function letTestsHoldMessages(page: Page, ...heldFromTheStart: [Wanted] | []) {
  await page.addInitScript((heldFromTheStart) => {
    const { postMessage } = Worker.prototype
    const posted: unknown[] = []
    const holds: Hold[] = heldFromTheStart.map((wanted) => ({ wanted, isOver: false, send: null }))
    window.heldBack = { posted, holds }
    Worker.prototype.postMessage = function (this: Worker, message, ...rest: never[]) {
      const said = message as Record<string, unknown>
      posted.push(said.channel)
      const send = () => postMessage.call(this, message, ...rest)
      const hold = holds.find(
        ({ wanted, isOver, send }) =>
          !isOver &&
          !send &&
          Object.entries(wanted).every(([name, value]) => (said[name] ?? null) === value),
      )
      if (hold) hold.send = send
      else send()
    } as typeof postMessage
  }, heldFromTheStart)
  return holdAt(page, 0)
}

export async function holdNext(page: Page, wanted: Wanted) {
  const at = await page.evaluate(
    (wanted) => window.heldBack.holds.push({ wanted, isOver: false, send: null }) - 1,
    wanted,
  )
  return holdAt(page, at)
}

export const hasPosted = (page: Page, channel: string) =>
  page.evaluate((channel) => window.heldBack.posted.includes(channel), channel)
