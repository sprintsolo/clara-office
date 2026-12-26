import type { ComponentProps } from 'react'
import * as original from '../../../apps/docs/src/renderer/components/Ribbon'

export const Ribbon = (props: ComponentProps<typeof original.Ribbon>) => (
  <original.Ribbon {...props} showZotero={false} />
)
