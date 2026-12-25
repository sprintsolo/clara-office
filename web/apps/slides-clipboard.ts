/** Electron's cut, copy and paste for the text that is being edited. */
import { showMessage } from '../runtime/dialog'
import { language, onMac } from '../runtime/language'

const PASTE_KEY = onMac ? '⌘V' : 'Ctrl+V'
const REFUSED = language.startsWith('ko')
  ? {
      message: '클립보드를 읽지 못했습니다',
      detail: `브라우저가 허용하지 않았습니다. ${PASTE_KEY}로 붙여 넣으세요.`,
      buttons: ['확인'],
    }
  : {
      message: 'The clipboard could not be read',
      detail: `The browser did not allow it. Paste with ${PASTE_KEY}.`,
    }

async function readClipboard(formats: string[]): Promise<DataTransfer> {
  const data = new DataTransfer()
  for (const item of await navigator.clipboard.read())
    for (const format of formats)
      if (item.types.includes(format))
        data.setData(format, await (await item.getType(format)).text())
  return data
}

async function paste(formats: string[]): Promise<void> {
  const target = document.activeElement
  let clipboardData: DataTransfer
  try {
    clipboardData = await readClipboard(formats)
  } catch {
    await showMessage(REFUSED)
    return
  }
  const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
  if (target?.dispatchEvent(event))
    document.execCommand('insertText', false, clipboardData.getData('text/plain'))
}

export async function useClipboard(operation?: string): Promise<void> {
  if (operation === 'paste') await paste(['text/html', 'text/plain'])
  else if (operation === 'pasteAndMatchStyle') await paste(['text/plain'])
  else document.execCommand(operation!)
}
