import { useEffect, useState } from 'react'
import OriginalApp from '../../../apps/pdf/src/renderer/App'
import { PasswordDialog } from '../../../apps/pdf/src/renderer/PasswordDialog'
import { answerNextQuestionWith } from '../../apps/pdf-owner-password'
import { ipcRenderer } from '../electron-renderer'
import { basename } from '../node/path'
import { ASK_FOR_OWNER_PASSWORD, SHOW_ANOTHER_PDF } from '../pdf-channels'

interface QuestionProps {
  path: string
  onOwner(password: string): void
  onClose(): void
}

function OwnerPasswordQuestion({ path, onOwner, onClose }: QuestionProps) {
  const [password, setPassword] = useState('')
  const [isWrong, setWrong] = useState(false)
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
        const lock = await window.pdfApi.checkPdfPassword(path, password)
        if (lock.ok && lock.unlockedAs === 'owner') return onOwner(password)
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
          onOwner={(password) => {
            answerNextQuestionWith(password)
            startOver()
          }}
          onClose={() => setLocked(null)}
        />
      )}
    </>
  )
}
