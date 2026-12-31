import { useEffect, useRef, useState } from 'react'
import OriginalApp from '../../../apps/pdf/src/renderer/App'
import { PasswordDialog } from '../../../apps/pdf/src/renderer/PasswordDialog'
import { answerNextQuestionWith } from '../../apps/pdf-owner-password'
import { ipcRenderer } from '../electron-renderer'
import { basename } from '../node/path'
import {
  ASK_FOR_OWNER_PASSWORD,
  ASK_FOR_PASSWORD_OF_COMPARED,
  GIVE_UP_COMPARING,
  IS_PASSWORD_OF_COMPARED,
  IS_PASSWORD_OF_OWNER,
  MAY_OPEN_AGAIN,
  SHOW_ANOTHER_PDF,
} from '../pdf-channels'

interface QuestionProps {
  path: string
  isRight(password: string): Promise<boolean>
  onRight(password: string): void
  onClose(): void
}

function PasswordQuestion({ path, isRight, onRight, onClose }: QuestionProps) {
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
        const isAccepted = await isRight(password)
        if (isClosed.current) return
        if (isAccepted) return onRight(password)
        setPassword('')
        setWrong(true)
      }}
      onCancel={onClose}
    />
  )
}

const askWorker = (channel: string) => (password: string) =>
  ipcRenderer.invoke(channel, password) as Promise<boolean>

/** GenOffice opens each PDF in a tab of its own. */
export default function App() {
  const [turn, setTurn] = useState(0)
  const [locked, setLocked] = useState<string | null>(null)
  const [compared, setCompared] = useState<string | null>(null)
  const startOver = () => {
    setLocked(null)
    setCompared(null)
    ipcRenderer.send(GIVE_UP_COMPARING)
    setTurn((present) => present + 1)
  }
  useEffect(() => {
    const ask = (_event: unknown, path: string) => setLocked(path)
    const askOfCompared = (_event: unknown, path: string) => setCompared(path)
    ipcRenderer.on(SHOW_ANOTHER_PDF, startOver)
    ipcRenderer.on(ASK_FOR_OWNER_PASSWORD, ask)
    ipcRenderer.on(ASK_FOR_PASSWORD_OF_COMPARED, askOfCompared)
    return () => {
      ipcRenderer.removeListener(SHOW_ANOTHER_PDF, startOver)
      ipcRenderer.removeListener(ASK_FOR_OWNER_PASSWORD, ask)
      ipcRenderer.removeListener(ASK_FOR_PASSWORD_OF_COMPARED, askOfCompared)
    }
  }, [])
  return (
    <>
      <OriginalApp key={turn} />
      {locked !== null && (
        <PasswordQuestion
          path={locked}
          isRight={askWorker(IS_PASSWORD_OF_OWNER)}
          onRight={async (password) => {
            setLocked(null)
            if (!(await ipcRenderer.invoke(MAY_OPEN_AGAIN))) return
            answerNextQuestionWith(password)
            startOver()
          }}
          onClose={() => setLocked(null)}
        />
      )}
      {compared !== null && (
        <PasswordQuestion
          path={compared}
          isRight={askWorker(IS_PASSWORD_OF_COMPARED)}
          onRight={() => setCompared(null)}
          onClose={() => {
            setCompared(null)
            ipcRenderer.send(GIVE_UP_COMPARING)
          }}
        />
      )}
    </>
  )
}
