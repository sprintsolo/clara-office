import { useEffect, useMemo, type ComponentProps } from 'react'
import { Ribbon as GenOfficeRibbon } from '../../../apps/docs/src/renderer/components/Ribbon'
import { openApplicationMenuOnF10, toggleApplicationMenu } from '../menu'
import './docs-ribbon.css'

export * from '../../../apps/docs/src/renderer/components/Ribbon'

function ApplicationMenuButton() {
  useEffect(() => {
    window.addEventListener('keydown', openApplicationMenuOnF10)
    return () => window.removeEventListener('keydown', openApplicationMenuOnF10)
  }, [])
  const label = document.documentElement.lang.startsWith('ko') ? '메뉴' : 'Menu'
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
      <svg width="30" height="28" viewBox="-10.5 -9 45 42" fill="none" aria-hidden="true">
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

export function Ribbon(props: ComponentProps<typeof GenOfficeRibbon>) {
  const quickActions = useMemo(
    () => (
      <>
        <ApplicationMenuButton />
        {props.quickActions}
      </>
    ),
    [props.quickActions],
  )
  return <GenOfficeRibbon {...props} quickActions={quickActions} />
}
