import type { Editor } from '@tiptap/react'
import { asStepOfAgent } from '../../apps/docs-agent-undo'
import {
  BLOCKS_MAY_BE_RENUMBERED,
  HIDDEN_TEXT_WOULD_BE_COPIED,
  HIDDEN_TEXT_WOULD_BE_LOST,
  HIDDEN_TEXT_WOULD_BE_SEARCHED,
  NOT_READ_YET,
  USER_IS_TYPING,
  wouldLoseTypedText,
} from '../../apps/docs-refusals-to-agents'
import { modelTextOf, redactionCount } from '../../../apps/docs/src/renderer/ai/redact-view'
import * as original from '../../../apps/docs/src/renderer/ai/tools'

export * from '../../../apps/docs/src/renderer/ai/tools'

type Call = Parameters<typeof original.executeTool>[1]

const REWRITES = ['replace_blocks', 'apply_ops']
const READS = ['get_document_context', 'read_blocks']
const OPS_THAT_COULD_SHOW_HIDDEN_TEXT = [
  'insertToc',
  'insertField',
  'insertBookmark',
  'updateFields',
]
const OPS_THAT_KEEP_THE_WORDS = [
  'applyStyle',
  'clearList',
  'insertTableColumn',
  'insertTableRow',
  'moveBlocks',
  'setFont',
  'setHeadingLevel',
  'setImageProperties',
  'setList',
  'setOutlineLevel',
  'setParagraphAttrs',
  'setParagraphFormat',
  'setTableCellFormat',
  'setTableStyle',
  'stepHangingIndent',
  'stepIndent',
]
const LONGEST_PREVIEW = 60

interface Op {
  op?: string
  find?: unknown
  text?: unknown
  target?: { blockIndexes?: unknown; containsText?: unknown }
}
const tellsAGuessFromAMiss = ({ find, text, target }: Op) =>
  find !== undefined || text !== undefined || target?.containsText !== undefined

type Block = Editor['state']['doc']
const isMarked = (block: Block): boolean => redactionCount(block.toJSON()) > 0
/** GenOffice marks no words in a text box, a field or a formula, also when the user hides all that is around it. */
const cannotBeMarked = ({ type, attrs }: Block): boolean =>
  type.name === 'docProtected' && Boolean(attrs.previewText || attrs.formulaDisplay)
const mayHide = (block: Block): boolean => isMarked(block) || cannotBeMarked(block)

const read = new WeakSet<Editor>()

function whyOpsAreRefused(ops: readonly Op[], blocks: readonly Block[]): string | undefined {
  if (!blocks.some(isMarked)) return undefined
  const mayReachHiddenText = ({ target }: Op) => {
    const named = target?.blockIndexes
    return (
      Array.isArray(named) ? blocks.filter((_block, index) => named.includes(index)) : blocks
    ).some(mayHide)
  }
  for (const op of ops) {
    if (OPS_THAT_COULD_SHOW_HIDDEN_TEXT.includes(op.op ?? '')) return HIDDEN_TEXT_WOULD_BE_COPIED
    const search = tellsAGuessFromAMiss(op)
    if (!search && OPS_THAT_KEEP_THE_WORDS.includes(op.op ?? '')) continue
    if (ops.length > 1) return BLOCKS_MAY_BE_RENUMBERED
    if (mayReachHiddenText(op))
      return search ? HIDDEN_TEXT_WOULD_BE_SEARCHED : HIDDEN_TEXT_WOULD_BE_LOST
  }
  return undefined
}

function whyRefused(editor: Editor, { name, input }: Call): string | undefined {
  if (!REWRITES.includes(name)) return undefined
  const blocks = editor.state.doc.children
  const ops = (Array.isArray(input.ops) ? (input.ops as (Op | null)[]) : []).filter((op) => !!op)
  const reason = whyOpsAreRefused(ops, blocks)
  if (reason) return reason
  if (input.dryRun === true) return undefined
  if (wouldLoseTypedText(editor)) return USER_IS_TYPING
  if (!read.has(editor)) return NOT_READ_YET
  const { startBlockIndex, endBlockIndex } = input
  const replaced = blocks.slice(Number(startBlockIndex), Number(endBlockIndex) + 1)
  return name === 'replace_blocks' && blocks.some(isMarked) && replaced.some(mayHide)
    ? HIDDEN_TEXT_WOULD_BE_LOST
    : undefined
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const MAY_BE_HIDDEN = '(not shown, because the user hides text in this document)'

/** GenOffice lists a paragraph whose deletion is tracked with all of its text, the hidden one too. */
const hideInList = (list: string, { state }: Editor): string =>
  list.replace(
    /^(\d+)(\|[^|]*\|)(\[tracked deletion\] )?.*$/gm,
    (line, index, start, deleted = '') => {
      const block = state.doc.child(Number(index))
      if (cannotBeMarked(block)) return index + start + deleted + MAY_BE_HIDDEN
      const shown = oneLine(modelTextOf(block.toJSON()))
      return !deleted || shown === oneLine(block.textContent)
        ? line
        : index + start + deleted + shown.slice(0, LONGEST_PREVIEW)
    },
  )
const hideInHtml = (html: string): string =>
  html
    .replace(/^(<p>\[Protected content: .*?) — visible text: ".*(, kept as is\]<\/p>)$/gm, '$1$2')
    .replace(/^<p>\[Protected formula: .*\]<\/p>$/gm, '<p>[Protected formula, kept as is]</p>')
    .replace(/^<formula>[^<]*<\/formula>$/gm, '<p>[Protected formula, kept as is]</p>')

export const executeTool: typeof original.executeTool = async (editor, call, ...rest) => {
  const reason = whyRefused(editor, call)
  if (reason) return { output: reason, isError: true, mutated: false, summary: '' }
  const execute = () => original.executeTool(editor, call, ...rest)
  const execution = await (READS.includes(call.name) ? execute() : asStepOfAgent(editor, execute))
  if (READS.includes(call.name) && !execution.isError) read.add(editor)
  if (!READS.includes(call.name) || !editor.state.doc.children.some(isMarked)) return execution
  const { output } = execution
  return {
    ...execution,
    output: call.name === 'read_blocks' ? hideInHtml(output) : hideInList(output, editor),
  }
}
