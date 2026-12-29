import type { Plugin } from 'vite'

const CONTENT_EDITABLE = '"true" === elem.contentEditable'
const SKIP_PROSEMIRROR =
  '("true" === elem.contentEditable && !elem.classList?.contains("ProseMirror"))'

const REACT_DOM_CLIENT = /\/react-dom\/cjs\/react-dom-client\.(?:production|development)\.js$/

export function skipProseMirrorSelectionIn(code: string): string {
  if (code.split(CONTENT_EDITABLE).length !== 2) {
    throw new Error(`react-dom-client no longer checks ${CONTENT_EDITABLE} once`)
  }
  return code.replace(CONTENT_EDITABLE, () => SKIP_PROSEMIRROR)
}

/**
 * React snapshots every focused contentEditable element's text offset before each commit.
 * ProseMirror owns its own DOM and selection, so walking a 100+ page document on every
 * React render only discards the result afterward.
 */
export function skipProseMirrorSelection(): Plugin {
  let applied = false
  return {
    name: 'skip-prosemirror-selection',
    enforce: 'pre',
    transform(code, id) {
      if (!REACT_DOM_CLIENT.test(id)) return null
      applied = true
      return { code: skipProseMirrorSelectionIn(code), map: null }
    },
    renderStart() {
      if (!applied) this.error('react-dom-client was not transformed to skip ProseMirror selection')
    },
  }
}
