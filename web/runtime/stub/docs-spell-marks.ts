import { Plugin } from '@tiptap/pm/state'
import * as original from '../../../apps/docs/src/renderer/editor/spell-marks'

export * from '../../../apps/docs/src/renderer/editor/spell-marks'

const SCROLL_DEBOUNCE_MS = 250

const isCaptureOption = (options?: boolean | AddEventListenerOptions): boolean =>
  options === true || (typeof options === 'object' && options !== null && options.capture === true)

function withDocumentMethod<K extends 'addEventListener' | 'removeEventListener', T>(
  name: K,
  replacement: (originalMethod: Document[K]) => Document[K],
  run: () => T,
): T {
  const hadOwn = Object.prototype.hasOwnProperty.call(document, name)
  const originalMethod = document[name]
  document[name] = replacement(originalMethod)
  try {
    return run()
  } finally {
    if (hadOwn) document[name] = originalMethod
    else delete (document as Partial<Document>)[name]
  }
}

export const SpellMarksExtension = original.SpellMarksExtension.extend({
  addProseMirrorPlugins() {
    const plugins = this.parent?.() ?? []
    return plugins.map((plugin) => {
      const originalView = plugin.spec.view
      if (!originalView) return plugin
      return new Plugin({
        ...plugin.spec,
        view(editorView) {
          const listeners = new Map<
            EventListenerOrEventListenerObject,
            { wrapped: EventListener; clear(): void }
          >()
          const inner = withDocumentMethod(
            'addEventListener',
            (originalAdd) =>
              function (
                this: Document,
                type: string,
                listener: EventListenerOrEventListenerObject | null,
                options?: boolean | AddEventListenerOptions,
              ) {
                if (type === 'scroll' && isCaptureOption(options) && listener) {
                  let timer: ReturnType<typeof setTimeout> | null = null
                  const clear = () => {
                    if (timer !== null) {
                      clearTimeout(timer)
                      timer = null
                    }
                  }
                  const wrapped: EventListener = (event) => {
                    const { target } = event
                    if (
                      target !== document &&
                      !(target instanceof Node && target.contains(editorView.dom))
                    ) {
                      return
                    }
                    clear()
                    timer = setTimeout(() => {
                      timer = null
                      if (typeof listener === 'function') listener.call(this, event)
                      else listener.handleEvent(event)
                    }, SCROLL_DEBOUNCE_MS)
                  }
                  listeners.set(listener, { wrapped, clear })
                  return originalAdd.call(this, type, wrapped, options)
                }
                if (!listener) return
                return originalAdd.call(this, type, listener, options)
              } as typeof document.addEventListener,
            () => originalView(editorView),
          )
          return {
            update: inner.update?.bind(inner),
            destroy() {
              for (const entry of listeners.values()) entry.clear()
              try {
                withDocumentMethod(
                  'removeEventListener',
                  (originalRemove) =>
                    function (
                      this: Document,
                      type: string,
                      listener: EventListenerOrEventListenerObject | null,
                      options?: boolean | EventListenerOptions,
                    ) {
                      const entry = listener ? listeners.get(listener) : undefined
                      if (type === 'scroll' && entry) {
                        entry.clear()
                        listeners.delete(listener!)
                        return originalRemove.call(this, type, entry.wrapped, options)
                      }
                      if (!listener) return
                      return originalRemove.call(this, type, listener, options)
                    } as typeof document.removeEventListener,
                  () => inner.destroy?.(),
                )
              } finally {
                listeners.clear()
              }
            },
          }
        },
      })
    })
  },
})
