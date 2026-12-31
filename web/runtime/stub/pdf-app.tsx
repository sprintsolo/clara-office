import { useEffect, useState } from 'react'
import OriginalApp from '../../../apps/pdf/src/renderer/App'
import { ipcRenderer } from '../electron-renderer'
import { SHOW_ANOTHER_PDF } from '../pdf-channels'

/** GenOffice opens each PDF in a tab of its own. Here the editor starts over and asks for the document again. */
export default function App() {
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const startOver = () => setTurn((present) => present + 1)
    ipcRenderer.on(SHOW_ANOTHER_PDF, startOver)
    return () => void ipcRenderer.removeListener(SHOW_ANOTHER_PDF, startOver)
  }, [])
  return <OriginalApp key={turn} />
}
