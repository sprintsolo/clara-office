import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const POST_MESSAGE_CHECK = 'if(r.postMessage&&!r.importScripts)'
const DISABLE_POST_MESSAGE = 'if(!1&&r.postMessage&&!r.importScripts)'

export function jszipMessageChannelIn(code: string): string {
  if (code.split(POST_MESSAGE_CHECK).length !== 2) {
    throw new Error('jszip.min.js no longer checks postMessage before MessageChannel')
  }
  return code.replace(POST_MESSAGE_CHECK, () => DISABLE_POST_MESSAGE)
}

/**
 * JSZip's bundled setimmediate polyfill prefers window.postMessage over MessageChannel.
 * Skipping the postMessage branch avoids global window message broadcasts during long sessions.
 */
export function jszipMessageChannel(repo: string): Plugin {
  const target = resolve(repo, 'node_modules/jszip/dist/jszip.min.js')
  let applied = false
  return {
    name: 'jszip-message-channel',
    enforce: 'pre',
    transform(code, id) {
      if (id !== target) return null
      applied = true
      return { code: jszipMessageChannelIn(code), map: null }
    },
    renderStart() {
      if (!applied) this.error('jszip.min.js was not transformed to use MessageChannel')
    },
  }
}
