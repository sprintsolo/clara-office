import { ipcRenderer } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import { runClipboardOperation } from './slides-clipboard'
import { enableSlidesImeInput } from './slides-ime'
import './slides-local-fonts'
import './slides-print'
import { finishTyping, isTextUnfinished } from './slides-typing'

// Chrome 159 defines `HTMLCanvasElement.prototype.content` as a string enum; TransitionCanvas
// attaches an offscreen HTMLCanvasElement to `shot.content` for dynamic-content transitions.
const canvasContent = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'content')
if (canvasContent?.configurable) {
  const attached = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()
  Object.defineProperty(HTMLCanvasElement.prototype, 'content', {
    configurable: true,
    enumerable: canvasContent.enumerable,
    get() {
      return attached.get(this) ?? canvasContent.get?.call(this)
    },
    set(value: unknown) {
      if (value instanceof HTMLCanvasElement) attached.set(this, value)
      else {
        attached.delete(this)
        canvasContent.set?.call(this, value)
      }
    },
  })
}

// Konva fires synthetic `dblclick` on any button's `mouseup` within its double-click window; a
// right-click immediately after closing the picture viewer would otherwise reopen it on top of
// the context menu.
window.addEventListener(
  'mouseup',
  (event) => {
    if (event.button !== 0 && (event.target as Element | null)?.closest('.konvajs-content'))
      event.stopPropagation()
  },
  true,
)

ipcRenderer.answerInPage('slides:native-clipboard', runClipboardOperation)
for (const channel of ['slides:open', 'slides:open-path', 'slides:new-from-template'])
  ipcRenderer.prepareBeforeSending(channel, finishTyping)
enableSlidesImeInput()
runApplicationMenuFromUnusedKeys()

void startPage({
  worker: new Worker(new URL('./slides.worker.ts', import.meta.url), {
    type: 'module',
    name: workerName,
  }),
  preload: () => import('../../apps/slides/src/preload/index'),
  renderer: () => import('./slides-renderer'),
  mediaScheme: 'genoffice-slide-media:',
  editsUnknownToWorker: isTextUnfinished,
})
