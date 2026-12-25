import { expect, test } from 'vitest'
import type { ToPage, ToWorker } from '../runtime/protocol'

const posted: ToPage[] = []
const listeners: Array<(event: MessageEvent<ToWorker>) => void> = []
Object.assign(globalThis, {
  self: {
    postMessage: (message: ToPage) => void posted.push(message),
    addEventListener: (_type: string, fn: (event: MessageEvent<ToWorker>) => void) =>
      void listeners.push(fn),
  },
})

const { app, invoke, WebContents } = await import('../runtime/electron-main')
const { makeDirs } = await import('../runtime/fs-tree')
const { placeFile, unlinkSync } = await import('../runtime/node/fs')
const { serve } = await import('../runtime/host')

const sender = new WebContents()
serve({ open: async () => sender })

const send = async (data: ToWorker) => {
  for (const listener of listeners) listener({ data } as MessageEvent<ToWorker>)
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test('app:get-auto-save-default reads userData/app-settings.json and defaults to off', async () => {
  const path = `${app.getPath('userData')}/app-settings.json`
  makeDirs(app.getPath('userData'))
  try {
    unlinkSync(path)
  } catch {
    /* absent */
  }
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toEqual({ on: false, updatedAt: 0 })

  placeFile(path, JSON.stringify({ autoSaveDefault: true, autoSaveDefaultUpdatedAt: 12345 }))
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toEqual({
    on: true,
    updatedAt: 12345,
  })

  placeFile(path, 'not json')
  expect(await invoke(sender, 'app:get-auto-save-default', [])).toEqual({ on: false, updatedAt: 0 })
})

test('open sets app.getSystemLocale independently from the UI language', async () => {
  await send({ type: 'open', name: '', bytes: null, language: 'en', systemLocale: 'pt-BR' })
  expect(app.getLocale()).toBe('en')
  expect(app.getSystemLocale()).toBe('pt-BR')

  await send({ type: 'open', name: '', bytes: null, language: 'ko' })
  expect(app.getLocale()).toBe('ko')
  expect(app.getSystemLocale()).toBe('ko')
})
