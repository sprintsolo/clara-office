import {
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { connectionState, onConnectionChange } from './agent-connection'
import { showAgentDialog } from './agent-dialog'
import { ipcRenderer } from './electron-renderer'
import { language } from './language'
import { openApplicationMenuOnF10, toggleApplicationMenu } from './menu'
import './menu-button.css'

export function ApplicationMenuButton() {
  const [, drawAgain] = useReducer((times: number) => times + 1, 0)
  useEffect(() => {
    ipcRenderer.on('app:language-changed', drawAgain)
    return () => void ipcRenderer.removeListener('app:language-changed', drawAgain)
  }, [])
  const isKorean = language.startsWith('ko')
  const label = isKorean ? '메뉴' : 'Menu'
  const isAgentConnected = useSyncExternalStore(onConnectionChange, connectionState) === 'on'
  const buttonRef = useRef<HTMLButtonElement>(null)
  const appRef = useRef<HTMLElement | null>(null)
  const [bareMode, setBareMode] = useState<'focus' | 'read' | null>(null)

  useEffect(() => {
    window.addEventListener('keydown', openApplicationMenuOnF10)
    return () => window.removeEventListener('keydown', openApplicationMenuOnF10)
  }, [])

  useEffect(() => {
    const app = buttonRef.current?.closest<HTMLElement>('.app') ?? null
    appRef.current = app
    if (!app) return
    const sync = () => {
      const { classList } = app
      setBareMode(
        classList.contains('focus-mode')
          ? 'focus'
          : classList.contains('read-mode')
            ? 'read'
            : null,
      )
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(app, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const button = (
    <button
      ref={buttonRef}
      type="button"
      className="qa-btn"
      data-application-menu=""
      data-tip={`${label} (F10)`}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={false}
      aria-keyshortcuts="F10"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => void toggleApplicationMenu()}
    >
      {/* It fills the button: GenOffice ends the editing of a text box at a press on an HTML element. */}
      <svg
        style={{ width: 30, height: 28 }}
        viewBox="-10.5 -9 45 42"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M4 7h16M4 12h16M4 17h16"
          stroke="currentColor"
          strokeWidth="1.725"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
  const agentButton = isAgentConnected && (
    <span data-agent-connected="">
      <button
        type="button"
        aria-haspopup="dialog"
        onMouseDown={(event) => event.preventDefault()}
        onClick={showAgentDialog}
      >
        {isKorean ? '에이전트 연결됨' : 'Agent connected'}
      </button>
    </span>
  )
  const outsideRibbon = (node: ReactNode) =>
    appRef.current ? createPortal(node, appRef.current) : node
  return (
    <>
      {bareMode === 'focus' ? outsideRibbon(button) : button}
      {bareMode ? outsideRibbon(agentButton) : agentButton}
    </>
  )
}
