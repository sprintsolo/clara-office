import { OPENABLE_DECK_EXTENSIONS } from '../../apps/slides/src/shared/deck-open-formats'
import { installCarlitoFonts } from '../runtime/carlito-fonts'
import { isChildWindow } from '../runtime/child-windows'
import { installDomSpelling } from '../runtime/dom-spell'
import { ipcRenderer, setSpellBackend } from '../runtime/electron-renderer'
import { workerName } from '../runtime/language'
import { runApplicationMenuFromUnusedKeys } from '../runtime/menu-keys'
import { startPage } from '../runtime/page'
import { getWordSuggestions, isWordMisspelled } from '../runtime/spell'
import { isPainted, startOfficeSpellingAfterFirstPaint } from './office-spelling'
import { refusalsIn } from './refusals'
import { answersToAgent } from './slides-agent-page'
import './slides-viewing.css'
import { connectSlidesClipboard } from './slides-clipboard'
import { enableSlidesImeInput } from './slides-ime'
import './slides-local-fonts'
import { DECK_REPLACED } from './slides-page-channels'
import { installSlidesPresentation } from './slides-present'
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

const childWindows = isChildWindow() ? undefined : installSlidesPresentation()

if (!isChildWindow()) {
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

  connectSlidesClipboard()
  ipcRenderer.answerInPage('slides:set-spell-languages', async () => {})
  setSpellBackend({ isWordMisspelled, getWordSuggestions })
  const domSpelling = installDomSpelling()
  startOfficeSpellingAfterFirstPaint({
    isReady: () =>
      isPainted('.stage-wrap canvas') && document.querySelectorAll('.thumb').length > 0,
    onLanguageReady: () => domSpelling.refresh(),
    onDictionaryChange: () => domSpelling.refresh(),
  })
  ipcRenderer.prepareBeforeSending('slides:new-from-template', finishTyping)
  ipcRenderer.on(DECK_REPLACED, () =>
    document.querySelector<HTMLElement>('.master-close-btn')?.click(),
  )
  enableSlidesImeInput()
  runApplicationMenuFromUnusedKeys()
}

void startPage({
  editor: 'powerpoint',
  worker: () =>
    new Worker(new URL('./slides.worker.ts', import.meta.url), {
      type: 'module',
      name: workerName,
    }),
  preload: () => import('../../apps/slides/src/preload/index'),
  renderer: async () => {
    await installCarlitoFonts(
      (names) =>
        ipcRenderer.invoke('clara:carlito-fonts', names) as Promise<Record<
          string,
          Uint8Array
        > | null>,
    )
    return import('./slides-renderer')
  },
  mediaScheme: 'genoffice-slide-media:',
  isEdited: isTextUnfinished,
  finishTyping,
  answersToAgent: () => answersToAgent,
  openableExtensions: OPENABLE_DECK_EXTENSIONS,
  refusals: refusalsIn('PowerPoint'),
  showsGivenOrEmptyDocument: () => document.querySelector('.stage-wrap canvas') !== null,
  childWindows,
})
