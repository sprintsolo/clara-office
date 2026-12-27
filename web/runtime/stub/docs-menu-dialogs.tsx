import { useEffect, useRef, useState, type ComponentProps } from 'react'
import * as original from '../../../apps/docs/src/renderer/components/MenuDialogs'
import { unreadableFormatsOf } from '../docs-unreadable-formats'
import { unreadableFormatMessage } from '../image-format'
import { language } from '../language'

export * from '../../../apps/docs/src/renderer/components/MenuDialogs'

export function ReduceFileSizeDialog(props: ComponentProps<typeof original.ReduceFileSizeDialog>) {
  const [unreadable, setUnreadable] = useState<{ run: number; formats: string[] }>({
    run: 0,
    formats: [],
  })
  const runRef = useRef(0)

  useEffect(() => {
    const container = document.querySelector('.reduce-size-dialog .reduce-size-result')
    if (!container) return
    container.querySelector('.reduce-size-unreadable')?.remove()
    if (unreadable.formats.length === 0) return
    const note = document.createElement('div')
    note.className = 'reduce-size-unreadable'
    note.textContent = unreadableFormatMessage(unreadable.formats, language).detail
    container.append(note)
    return () => {
      note.remove()
    }
  }, [unreadable])

  return (
    <original.ReduceFileSizeDialog
      {...props}
      onReduce={async (ppi, deleteCropped, selectedOnly) => {
        const run = ++runRef.current
        setUnreadable({ run, formats: [] })
        const result = await props.onReduce(ppi, deleteCropped, selectedOnly)
        if ('outcome' in result) {
          const formats = unreadableFormatsOf(result.outcome)
          queueMicrotask(() => {
            if (runRef.current === run) setUnreadable({ run, formats })
          })
        }
        return result
      }}
    />
  )
}
