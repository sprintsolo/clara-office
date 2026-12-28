import {
  connectAgent,
  connectionState,
  endConnection,
  onConnectionChange,
  type Outcome,
} from './agent-connection'
import './agent-dialog.css'
import { parseCode, type ConnectionCode } from './agent-protocol'
import { element } from './dialog'
import { inChosenLanguage } from './language'

const LABELS = {
  en: {
    title: 'Connect an agent',
    about:
      'An agent such as Claude Code on this computer can then work on the document in this tab while you look on: read it, change it, take its own change back, see what you have selected, show you a place, and save.',
    honest:
      'This page and the agent talk only inside this computer. What the agent reads, it may send to the service it uses, such as Anthropic for Claude Code.',
    setUp: 'Once: install the clara-office command and add it to Claude Code in a terminal.',
    ask: 'Ask Claude Code for a connection code.',
    paste: 'Paste the code here.',
    code: 'Connection code',
    notACode: 'This is not a whole connection code. It looks like 50123-abcd-efgh-jkmn-pqrs-tvwx.',
    cancel: 'Cancel',
    connect: 'Connect',
    connecting: 'Connecting…',
    question:
      'The browser may ask now whether this site may “Access other apps and services on this device”. That is this connection. Allow connects the agent. Block sends nothing.',
    connected: 'An agent is connected',
    can: 'It can read and change the document in this tab, take its own changes back, see what you have selected, show you a place, and save. You can undo what it does.',
    ends: 'The connection ends when you switch it off, close this tab or open another document in it.',
    close: 'Close',
    switchOff: 'Switch Off',
    blocked:
      'The browser does not let this site reach programs on this computer. To allow it, open the site settings to the left of the address, allow “Apps on device”, and connect again.',
    'no-agent':
      'No agent took this code. It may have been used already or be older than ten minutes, Claude Code may have been closed, the code may be for another site, or the browser was not allowed to connect. Ask for a new code.',
    'other-version':
      'The clara-office command on this computer has another version than this page. Install the version that belongs to this page.',
    'document-replaced': 'Another document was opened in this tab, so nothing was connected.',
  },
  ko: {
    title: '에이전트 연결',
    about:
      '이 컴퓨터의 Claude Code 같은 에이전트가 이 탭의 문서에서 함께 일합니다. 문서를 읽고, 고치고, 자기가 고친 것을 되돌리고, 선택한 부분을 알고, 위치를 보여 주고, 저장할 수 있습니다.',
    honest:
      '이 페이지와 에이전트는 이 컴퓨터 안에서만 통신합니다. 에이전트가 읽은 내용은 에이전트가 쓰는 서비스로 보내질 수 있습니다. Claude Code라면 Anthropic입니다.',
    setUp: '처음 한 번: clara-office 명령을 설치하고 터미널에서 Claude Code에 추가하세요.',
    ask: 'Claude Code에 연결 코드를 달라고 하세요.',
    paste: '코드를 여기에 붙여 넣으세요.',
    code: '연결 코드',
    notACode: '연결 코드 전체가 아닙니다. 50123-abcd-efgh-jkmn-pqrs-tvwx 와 같은 모양입니다.',
    cancel: '취소',
    connect: '연결',
    connecting: '연결하는 중…',
    question:
      '이 사이트가 ‘이 기기의 다른 앱 및 서비스에 액세스’해도 되는지 브라우저가 지금 물을 수 있습니다. 바로 이 연결입니다. 허용하면 에이전트가 연결되고, 차단하면 아무것도 보내지 않습니다.',
    connected: '에이전트가 연결되어 있습니다',
    can: '이 탭의 문서를 읽고, 고치고, 자기가 고친 것을 되돌리고, 선택한 부분을 알고, 위치를 보여 주고, 저장할 수 있습니다. 에이전트가 고친 것은 직접 실행 취소할 수 있습니다.',
    ends: '연결을 끄거나, 이 탭을 닫거나, 이 탭에서 다른 문서를 열면 연결이 끝납니다.',
    close: '닫기',
    switchOff: '연결 끄기',
    blocked:
      '브라우저가 이 사이트에서 이 컴퓨터의 프로그램에 연결하지 못하게 합니다. 허용하려면 주소 왼쪽의 사이트 설정에서 ‘기기에 있는 앱’을 허용하고 다시 연결하세요.',
    'no-agent':
      '이 코드를 받은 에이전트가 없습니다. 이미 쓴 코드이거나, 10분이 지났거나, Claude Code가 닫혔거나, 다른 사이트의 코드이거나, 브라우저가 연결을 허용받지 못했을 수 있습니다. 새 코드를 달라고 하세요.',
    'other-version':
      '이 컴퓨터의 clara-office 명령이 이 페이지와 버전이 다릅니다. 이 페이지에 맞는 버전을 설치하세요.',
    'document-replaced': '이 탭에서 다른 문서를 열어 연결하지 않았습니다.',
  },
}
const labels = inChosenLanguage(LABELS)

const paragraph = (textContent: string) => element('p', { textContent })
const button = (textContent: string, onclick: () => void, className = '') =>
  element('button', { type: 'button', textContent, className, onclick })

async function doesBrowserBlock(): Promise<boolean> {
  try {
    const name = 'loopback-network' as PermissionName
    return (await navigator.permissions.query({ name })).state === 'denied'
  } catch {
    return false
  }
}
const whyNot = async (outcome: Exclude<Outcome, 'connected' | 'canceled'>): Promise<string> =>
  labels[outcome === 'no-agent' && (await doesBrowserBlock()) ? 'blocked' : outcome]

const HEADING = 'co-agent-heading'
const heading = (textContent: string) => element('h2', { id: HEADING, textContent })

let shown: HTMLDialogElement | null = null

export function keepKeysOfDialogFromEditorLoadedLater(): void {
  for (const type of ['keydown', 'keypress', 'keyup'] as const)
    window.addEventListener(
      type,
      (event) => {
        if (shown) event.stopImmediatePropagation()
      },
      { capture: true },
    )
}

export function showAgentDialog(): void {
  if (shown) return
  const form = element('form', { method: 'dialog' })
  const dialog = element('dialog', { className: 'co-dialog co-agent' }, form)
  dialog.setAttribute('aria-labelledby', HEADING)
  const close = () => dialog.close()

  function askForCode(code = '', problem = ''): void {
    const input = element('input', {
      type: 'text',
      dir: 'ltr',
      value: code,
      autocomplete: 'off',
      spellcheck: false,
      ariaLabel: labels.code,
    })
    const alert = element('p', { className: 'co-agent-problem', role: 'alert' })
    const command = element('code', {
      dir: 'ltr',
      textContent: `claude mcp add open-documents -- clara-office connect ${location.origin}`,
    })
    form.replaceChildren(
      heading(labels.title),
      paragraph(labels.about),
      paragraph(labels.honest),
      element(
        'ol',
        {},
        element('li', { textContent: labels.setUp }, command),
        element('li', { textContent: labels.ask }),
        element('li', { textContent: labels.paste }, input),
      ),
      alert,
      element(
        'footer',
        {},
        button(labels.cancel, close),
        element('button', { type: 'submit', textContent: labels.connect, className: 'primary' }),
      ),
    )
    form.onsubmit = (event) => {
      event.preventDefault()
      const given = parseCode(input.value)
      if (given) void dial(given, input.value)
      else alert.textContent = labels.notACode
    }
    input.focus()
    alert.textContent = problem
  }

  async function dial(code: ConnectionCode, typed: string): Promise<void> {
    form.onsubmit = (event) => event.preventDefault()
    const cancel = button(labels.cancel, close)
    form.replaceChildren(
      heading(labels.connecting),
      paragraph(labels.question),
      element('footer', {}, cancel),
    )
    cancel.focus()
    const outcome = await connectAgent(code)
    if (outcome === 'connected' || outcome === 'canceled') close()
    else askForCode(typed, await whyNot(outcome))
  }

  function showConnected(): void {
    const closing = button(labels.close, close, 'primary')
    form.replaceChildren(
      heading(labels.connected),
      paragraph(labels.can),
      paragraph(labels.honest),
      paragraph(labels.ends),
      element(
        'footer',
        {},
        button(labels.switchOff, () => endConnection()),
        closing,
      ),
    )
    closing.focus()
  }

  dialog.addEventListener('close', () => {
    stopListening()
    shown = null
    dialog.remove()
    if (connectionState() === 'connecting') endConnection()
  })
  shown = dialog
  document.body.append(dialog)
  dialog.showModal()
  const isOn = connectionState() === 'on'
  const stopListening = onConnectionChange(() => {
    if (isOn) close()
  })
  if (isOn) showConnected()
  else askForCode()
}
