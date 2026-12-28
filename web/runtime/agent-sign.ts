import { connectionState, onConnectionChange } from './agent-connection'
import { showAgentDialog } from './agent-dialog'
import './agent-sign.css'
import { element } from './dialog'
import { inChosenLanguage } from './language'

const labels = inChosenLanguage({
  en: { connected: 'Agent connected' },
  ko: { connected: '에이전트 연결됨' },
})
export const agentConnectedLabel = () => labels.connected

const CHECK_MS = 250
const HIGHEST_PX = 48
const STEP_PX = 44
const CLEARANCE_PX = 6
const CONTROLS = 'button, a, input, select, textarea, [role=button]'

function isRibbonButtonSeen(): boolean {
  const button = document.querySelector('#root [data-agent-connected] > button')
  if (!button) return false
  const { left, top, width, height } = button.getBoundingClientRect()
  return button.contains(document.elementFromPoint(left + width / 2, top + height / 2))
}

function isOnControl(sign: HTMLElement): boolean {
  const { left, right, top, bottom } = sign.getBoundingClientRect()
  for (let x = left - CLEARANCE_PX; x <= right + CLEARANCE_PX; x += CLEARANCE_PX)
    for (let y = top - CLEARANCE_PX; y <= bottom + CLEARANCE_PX; y += CLEARANCE_PX) {
      const beneath = document.elementsFromPoint(x, y).find((each) => !sign.contains(each))
      if (beneath?.closest(CONTROLS)) return true
    }
  return false
}
function moveOffControls(sign: HTMLElement): void {
  sign.style.top = `${HIGHEST_PX}px`
  while (isOnControl(sign) && sign.offsetTop < innerHeight / 2)
    sign.style.top = `${sign.offsetTop + STEP_PX}px`
}

export function showSignWhileRibbonButtonIsHidden(): void {
  const button = element('button', {
    type: 'button',
    ariaHasPopup: 'dialog',
    onmousedown: (event) => event.preventDefault(),
    onclick: showAgentDialog,
  })
  const sign = element('span', { className: 'co-agent-sign' }, button)
  sign.dataset.agentConnected = ''

  function check(): void {
    if (connectionState() !== 'on') return
    if (document.querySelector('dialog:modal')) return
    if (isRibbonButtonSeen()) return sign.remove()
    button.textContent = agentConnectedLabel()
    if (!sign.isConnected) document.body.append(sign)
    moveOffControls(sign)
  }
  let checks: ReturnType<typeof setInterval> | undefined
  onConnectionChange(() => {
    clearInterval(checks)
    if (connectionState() !== 'on') return sign.remove()
    checks = setInterval(check, CHECK_MS)
    requestAnimationFrame(check)
  })
}
