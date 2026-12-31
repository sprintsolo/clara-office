import { NotStarted, openOffice } from './browser'
import type { RenderAnswer } from './contract'
import { draw, type DrawRequest } from './draw'

export type FromChild = { answer: RenderAnswer } | { notStarted: string }

const send = (message: FromChild) => process.send!(message)

process.once('message', async (message) => {
  const { chromium, ...request } = message as DrawRequest & { chromium: string }
  try {
    send({ answer: await draw(request, (onCrash) => openOffice(chromium, onCrash)) })
  } catch (error) {
    if (!(error instanceof NotStarted)) throw error
    send({ notStarted: error.message })
  }
})
