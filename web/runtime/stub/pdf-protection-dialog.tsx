import { useEffect, useState, useSyncExternalStore, type ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/ProtectionDialog'
import { isFileChanging, onFileChanging } from '../../apps/pdf-file-changes'
import { noteProtectionChange } from '../../apps/pdf-protection-change'
import { problemWithProtection } from '../../pdf/protection-problem'
import { ipcRenderer } from '../electron-renderer'
import { PROTECTION_IS_REFUSED } from '../pdf-channels'

type Props = ComponentProps<typeof original.ProtectionDialog>
type Change = (dialog: Props) => void

function useChangeOnceFileRests(dialog: Props) {
  const isChanging = useSyncExternalStore(onFileChanging, isFileChanging)
  const [change, setChange] = useState<Change | null>(null)
  useEffect(() => {
    if (!change || isChanging) return
    const next = setTimeout(() => {
      setChange(null)
      change(dialog)
    })
    return () => clearTimeout(next)
  }, [change, isChanging, dialog])
  return (make: Change) => (isFileChanging() ? setChange(() => make) : make(dialog))
}

export function ProtectionDialog(props: Props) {
  const changeOnceFileRests = useChangeOnceFileRests(props)
  return (
    <original.ProtectionDialog
      {...props}
      onApply={(protection) => {
        const problem = problemWithProtection(protection)
        if (problem) ipcRenderer.send(PROTECTION_IS_REFUSED, problem.kind)
        else
          changeOnceFileRests(({ onApply }) => {
            onApply(protection)
            noteProtectionChange('locks')
          })
      }}
      onRemove={() =>
        changeOnceFileRests(({ onRemove }) => {
          onRemove()
          noteProtectionChange('unlocks')
        })
      }
    />
  )
}
