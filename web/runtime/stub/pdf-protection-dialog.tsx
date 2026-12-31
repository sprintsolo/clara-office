import { useEffect, useState, useSyncExternalStore, type ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/ProtectionDialog'
import { isFileChanging, onFileChanging } from '../../apps/pdf-file-changes'
import { noteProtection } from '../../apps/pdf-editor-for-agent'
import { isKeptWhole } from '../../pdf/password-length'
import { ipcRenderer } from '../electron-renderer'
import { PASSWORD_IS_TOO_LONG } from '../pdf-channels'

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
      onApply={(protection) =>
        isKeptWhole(protection.userPassword) && isKeptWhole(protection.ownerPassword)
          ? changeOnceFileRests(({ onApply }) => {
              onApply(protection)
              noteProtection(true)
            })
          : ipcRenderer.send(PASSWORD_IS_TOO_LONG)
      }
      onRemove={() =>
        changeOnceFileRests(({ onRemove }) => {
          onRemove()
          noteProtection(false)
        })
      }
    />
  )
}
