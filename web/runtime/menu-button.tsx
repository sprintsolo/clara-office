import { useEffect } from 'react'
import { language } from './language'
import { openApplicationMenuOnF10, toggleApplicationMenu } from './menu'
import './menu-button.css'

const label = language.startsWith('ko') ? '메뉴' : 'Menu'

export function ApplicationMenuButton() {
  useEffect(() => {
    window.addEventListener('keydown', openApplicationMenuOnF10)
    return () => window.removeEventListener('keydown', openApplicationMenuOnF10)
  }, [])
  return (
    <button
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
}
