/** The worker side of the page connection: what the desktop shell does around an editor tab. */
import { defaultAiSettings } from '@genoffice/ai-provider'
import { setUiLang, normalizeLang } from '@genoffice/i18n'
import {
  app,
  answered,
  eventFrom,
  invoke,
  ipcMain,
  post,
  readScheme,
  type WebContents,
} from './electron-main'
import { makeDirs, onFileWritten } from './fs-tree'
import { placeFile, readFileSync } from './node/fs'
import type { ToWorker } from './protocol'

/** Worker-only; TypeScript's DOM and worker libraries cannot be loaded together. */
declare class FileReaderSync {
  readAsArrayBuffer(blob: Blob): ArrayBuffer
}

const WORK = '/work'

// The editors ask for these even with the AI off; the desktop shell answers them.
ipcMain.handle('ai:get-settings', () => defaultAiSettings())

export function serve(open: (path: string | null) => WebContents): void {
  let sender: WebContents | null = null
  onFileWritten((path) => {
    if (!sender || !path.startsWith(`${WORK}/`) || path.endsWith('.tmp')) return
    post({
      type: 'saved',
      name: path.slice(path.lastIndexOf('/') + 1),
      bytes: readFileSync(path) as Uint8Array,
    })
  })
  const onMessage = async (message: ToWorker): Promise<void> => {
    switch (message.type) {
      case 'open': {
        app.language = message.language
        setUiLang(normalizeLang(message.language))
        const path = message.bytes ? `${WORK}/${message.name}` : null
        if (path && message.bytes) placeFile(path, message.bytes)
        sender = open(path)
        return post({ type: 'opened' })
      }
      case 'invoke':
        try {
          return post({
            type: 'result',
            id: message.id,
            value: await invoke(sender!, message.channel, message.args),
          })
        } catch (error) {
          return post({ type: 'result', id: message.id, error: String(error) })
        }
      case 'send':
        return void ipcMain.emit(message.channel, eventFrom(sender!), ...message.args)
      case 'file':
        makeDirs(message.path.slice(0, message.path.lastIndexOf('/')))
        return placeFile(message.path, new FileReaderSync().readAsArrayBuffer(message.file))
      case 'media': {
        const media = await readScheme(message.url)
        return post({
          type: 'media',
          id: message.id,
          body: media?.body ?? null,
          mime: media?.mime ?? '',
        })
      }
      case 'answer':
        return answered(message.id, message.value)
    }
  }
  self.addEventListener('message', (event: MessageEvent<ToWorker>) => {
    onMessage(event.data).catch((error: unknown) => {
      console.error(error)
      post({ type: 'failed', message: String(error) })
    })
  })
  post({ type: 'ready' })
}
