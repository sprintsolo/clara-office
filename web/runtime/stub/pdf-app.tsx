import { useEffect, useRef, useState } from 'react'
import OriginalApp from '../../../apps/pdf/src/renderer/App'
import { PasswordDialog } from '../../../apps/pdf/src/renderer/PasswordDialog'
import { answerNextQuestionWith } from '../../apps/pdf-owner-password'
import { ipcRenderer } from '../electron-renderer'
import { basename } from '../node/path'
import {
  ASK_FOR_OWNER_PASSWORD,
  IS_PASSWORD_OF_OWNER,
  MAY_OPEN_AGAIN,
  SHOW_ANOTHER_PDF,
} from '../pdf-channels'

interface QuestionProps {
  path: string
  onOwner(password: string): void
  onClose(): void
}

function OwnerPasswordQuestion({ path, onOwner, onClose }: QuestionProps) {
  const [password, setPassword] = useState('')
  const [isWrong, setWrong] = useState(false)
  const isClosed = useRef(false)
  useEffect(() => () => void (isClosed.current = true), [])
  return (
    <PasswordDialog
      fileName={basename(path)}
      value={password}
      wrong={isWrong}
      onChange={(next) => {
        setPassword(next)
        setWrong(false)
      }}
      onSubmit={async () => {
        const isOfOwner = await ipcRenderer.invoke(IS_PASSWORD_OF_OWNER, password)
        if (isClosed.current) return
        if (isOfOwner) return onOwner(password)
        setPassword('')
        setWrong(true)
      }}
      onCancel={onClose}
    />
  )
}

/** GenOffice opens each PDF in a tab of its own. */
export default function App() {
  const [turn, setTurn] = useState(0)
  const [locked, setLocked] = useState<string | null>(null)
  const startOver = () => {
    setLocked(null)
    setTurn((present) => present + 1)
  }
  useEffect(() => {
    const ask = (_event: unknown, path: string) => setLocked(path)
    ipcRenderer.on(SHOW_ANOTHER_PDF, startOver)
    ipcRenderer.on(ASK_FOR_OWNER_PASSWORD, ask)
    return () => {
      ipcRenderer.removeListener(SHOW_ANOTHER_PDF, startOver)
      ipcRenderer.removeListener(ASK_FOR_OWNER_PASSWORD, ask)
    }
  }, [])
  return (
    <>
      <OriginalApp key={turn} />
      {locked !== null && (
        <OwnerPasswordQuestion
          path={locked}
          onOwner={async (password) => {
            setLocked(null)
            if (!(await ipcRenderer.invoke(MAY_OPEN_AGAIN))) return
            answerNextQuestionWith(password)
            startOver()
          }}
          onClose={() => setLocked(null)}
        />
      )}
    </>
  )
}
