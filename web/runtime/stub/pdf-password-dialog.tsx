import { useEffect, useState, type ComponentProps } from 'react'
import * as original from '../../../apps/pdf/src/renderer/PasswordDialog'
import { takeAnswer } from '../../apps/pdf-owner-password'

type Props = ComponentProps<typeof original.PasswordDialog>

function Answer({ password, value, onChange, onSubmit }: Props & { password: string }) {
  useEffect(() => {
    if (value === password) onSubmit()
    else onChange(password)
  })
  return null
}

export function PasswordDialog(props: Props) {
  const [password] = useState(takeAnswer)
  return password === null ? (
    <original.PasswordDialog {...props} />
  ) : (
    <Answer {...props} password={password} />
  )
}
