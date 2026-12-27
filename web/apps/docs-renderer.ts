import './docs-without-ai'
import './docs-font-aliases'
import './docs-pictures-left-out'
import './docs-without-links-to-files.css'
import '../../apps/docs/src/renderer/main'
import './docs-language'
import './docs-embedded'
import { MENU_COMMAND_HANDLERS } from '../../apps/docs/src/renderer/commands/menu-commands'
import { isPhasedContentPending } from '../../apps/docs/src/renderer/phased-content'
import { getSpellState, whenSpellSettled } from '../runtime/spell'
import { ensureOfficeSpellingStarted } from './office-spelling'

export const RESPELL_COMMAND_PAYLOAD = '\0clara-respell'
export const isStreamingContent = isPhasedContentPending

let lastRespellHandled = false

export const consumeRespellHandled = (): boolean => {
  const handled = lastRespellHandled
  lastRespellHandled = false
  return handled
}

// Away from a Mac, F7 runs the proofreading of the built-in AI.
MENU_COMMAND_HANDLERS['ai-proofread'] = MENU_COMMAND_HANDLERS['tools-spelling']

MENU_COMMAND_HANDLERS['edit-links'] = () => {}

const originalAddWord = MENU_COMMAND_HANDLERS['spell-add-word']
MENU_COMMAND_HANDLERS['spell-add-word'] = (host, payload) => {
  if (payload === RESPELL_COMMAND_PAYLOAD) {
    if (host.hasDoc) {
      host.review.respell()
      lastRespellHandled = true
    }
    return
  }
  originalAddWord(host, payload)
}

const originalSpellNext = MENU_COMMAND_HANDLERS['spell-next']
MENU_COMMAND_HANDLERS['spell-next'] = (host, payload) => {
  ensureOfficeSpellingStarted()
  const { status } = getSpellState()
  if (status === 'ready') return originalSpellNext(host, payload)
  if (status === 'failed') {
    if (host.hasDoc) host.checkSpelling()
    return
  }
  void whenSpellSettled().then((settled) => {
    if (!host.hasDoc) return
    if (settled.status === 'ready') originalSpellNext(host, payload)
    else if (settled.status === 'failed') host.checkSpelling()
  })
}

export { answersToAgent } from './docs-agent-page'
export { isWordDocumentEdited } from './docs-edited'
export { showWordViewing } from './docs-viewing'
