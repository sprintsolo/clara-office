import { useEffect, useState, type ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/ProtectionDialog'
import { isWriting } from '../../apps/pdf-hand-over'
import { isKeptWhole } from '../../pdf/password-length'
import { ipcRenderer } from '../electron-renderer'
import { PASSWORD_IS_TOO_LONG } from '../pdf-channels'

type Props = ComponentProps<typeof original.ProtectionDialog>
interface Change {
  make(dialog: Props): void
  isNext: boolean
}

/** When a save ends, GenOffice takes a change of the protection for saved, and starts the save that waited in that same render. */
function useChangeBetweenSaves(dialog: Props) {
  const [change, setChange] = useState<Change | null>(null)
  useEffect(() => {
    if (!change) return
    const isNext = !isWriting()
    if (isNext && change.isNext) {
      setChange(null)
      change.make(dialog)
    } else if (isNext !== change.isNext) setChange({ ...change, isNext })
  }, [change, dialog])
  return (make: Change['make']) => setChange({ make, isNext: false })
}

export function ProtectionDialog(props: Props) {
  const changeBetweenSaves = useChangeBetweenSaves(props)
  return (
    <original.ProtectionDialog
      {...props}
      onApply={(protection) =>
        isKeptWhole(protection.userPassword) && isKeptWhole(protection.ownerPassword)
          ? changeBetweenSaves(({ onApply }) => onApply(protection))
          : ipcRenderer.send(PASSWORD_IS_TOO_LONG)
      }
      onRemove={() => changeBetweenSaves(({ onRemove }) => onRemove())}
    />
  )
}
