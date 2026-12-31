import type { ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/ProtectionDialog'
import { isKeptWhole } from '../../pdf/password-length'
import { ipcRenderer } from '../electron-renderer'
import { PASSWORD_IS_TOO_LONG } from '../pdf-channels'

export const ProtectionDialog = (props: ComponentProps<typeof original.ProtectionDialog>) => (
  <original.ProtectionDialog
    {...props}
    onApply={(protection) =>
      isKeptWhole(protection.userPassword) && isKeptWhole(protection.ownerPassword)
        ? props.onApply(protection)
        : ipcRenderer.send(PASSWORD_IS_TOO_LONG)
    }
  />
)
