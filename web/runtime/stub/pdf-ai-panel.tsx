import { useLayoutEffect, useReducer } from 'react'
import type { PdfAppDeps } from '../../../apps/pdf/src/renderer/ai/tools'
import { showPanel } from '../../apps/pdf-editor-for-agent'

/** GenOffice hands what its tools work on to its panel alone. */
export function AiPanel({ api }: { api: PdfAppDeps }) {
  const [, drawAgain] = useReducer((times: number) => times + 1, 0)
  useLayoutEffect(() => showPanel({ api, drawAgain }))
  return null
}
