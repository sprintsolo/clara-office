import { MARKUP_COLORS } from '../../apps/pdf/src/renderer/annotations'
import { createPdfSkill } from '../../apps/pdf/src/renderer/ai/pdf-skill'
import {
  executePdfTool,
  type FileOpConfirm,
  type PdfAiDeps,
} from '../../apps/pdf/src/renderer/ai/tools'
import { t } from '../../apps/pdf/src/renderer/i18n/locale'
import type { SavePdfResult } from '../../apps/pdf/src/shared/ipc'
import { showMessage } from '../runtime/dialog'
import { inChosenLanguage, onMac } from '../runtime/language'
import { pdfTools, withNamesOfThisList } from './agent-tools/pdf'
import { PDF_COMMANDS_THAT_READ } from './agent-tools/pdf-reading'
import { runTool } from './agent-tools/tool'
import { noteChange, undoLatestChange } from './pdf-agent-changes'
import { present, untilDrawn, untilOpen, untilRibbonShows } from './pdf-editor-for-agent'
import { presentSaving, savePdf } from './pdf-hand-over'
import { isTextUnfinished } from './pdf-typing'

type Input = Record<string, unknown>

const USER_IS_TYPING =
  'the user is typing in a comment or a line of text, and this command could lose what they type. ' +
  'Read the PDF again and retry in a moment.'
const STILL_SAVING = 'the PDF is still being saved. Retry in a moment.'
const PICTURE_NOT_READ =
  'the picture could not be read; pass a png, jpg or gif picture as a base64 data:image/ address. ' +
  'The page loads no picture from another site.'
const NOT_CHANGEABLE =
  'the PDF cannot be changed: it is open for viewing only, or its password does not allow changes'
const NOT_SAVED = 'the PDF was not saved: the editor asks the user for something first'

const texts = inChosenLanguage({
  en: {
    asked: 'An agent asks for this.',
    earlier: 'Changes made before it can then no longer be undone.',
    newFile: 'The result is a new file. This document keeps all its pages.',
    pickFile: 'You choose the PDF with the new pages next.',
  },
  ko: {
    asked: '에이전트가 요청한 작업입니다.',
    earlier: '실행하면 그 전에 바꾼 내용은 더 이상 되돌릴 수 없습니다.',
    newFile: '결과는 새 파일로 나옵니다. 이 문서의 페이지는 그대로 있습니다.',
    pickFile: '이어서 새 페이지가 든 PDF를 고릅니다.',
  },
})
const MAKES_A_NEW_FILE = ['extract_pages', 'split_pdf', 'split_pages', 'merge_pages']
const ASKS_THE_USER = [...MAKES_A_NEW_FILE, 'set_page_size', 'crop_pages', 'replace_pages']

async function askUser(name: string, { summary }: FileOpConfirm): Promise<boolean> {
  const detail = [
    texts.asked,
    ...(MAKES_A_NEW_FILE.includes(name) ? [texts.newFile] : []),
    ...(name === 'replace_pages' ? [texts.pickFile] : []),
    texts.earlier,
  ].join(' ')
  const buttons = [t('cancel'), t('aiFileOpConfirm')]
  const { response } = await showMessage({
    message: summary,
    detail,
    buttons,
    defaultId: 1,
    cancelId: 0,
  })
  return response === 1
}

const PICTURE = /^data:(image\/(?:png|jpe?g|gif));base64,/i
/** GenOffice's tools take the address of a picture on the web, which a page cannot fetch. */
const ADDRESS_THAT_TOOLS_TAKE = 'https://picture.invalid/'
window.pdfApi.fetchImage = async (picture) => {
  const [start, mime] = PICTURE.exec(picture) ?? []
  return start && mime ? { mime, base64: picture.slice(start.length) } : null
}

type Markup = Parameters<PdfAiDeps['addMarkup']>
function depsFor(name: string, input: Input): { deps: PdfAiDeps; markups: Markup[] } {
  const markups: Markup[] = []
  const own: Partial<PdfAiDeps> = {
    confirmFileOp: (request) => askUser(name, request),
    async fetchImage() {
      const picture = await present().api.fetchImage(String(input.url))
      if (!picture) throw new Error(PICTURE_NOT_READ)
      return picture
    },
    addMarkup: (...markup) => void markups.push(markup),
  }
  const deps = new Proxy({} as PdfAiDeps, {
    get: (_, key) => Reflect.get(own, key) ?? Reflect.get(present().api, key),
  })
  return { deps, markups }
}

/** GenOffice makes each hit of one command a step of its own in Undo. */
function markTogether(markups: readonly Markup[]): void {
  if (markups.length === 0) return
  const { api, ribbon } = present()
  const { failures } = api.applyOps(
    markups.map(([type, pageIndex, rects, color]) => ({
      op: 'addMarkup',
      markup: {
        pageIndex,
        type,
        color: color ?? (type === 'highlight' ? ribbon.highlightColor : MARKUP_COLORS[type]),
        quads: rects.map(([left, bottom, right, top]) => [
          left,
          top,
          right,
          top,
          left,
          bottom,
          right,
          bottom,
        ]),
      },
    })),
  )
  if (failures[0]) throw new Error(failures[0].error)
}

const TOLD_FOR_A_DESKTOP: readonly (readonly [RegExp, string])[] = [
  [
    /The file was saved, rewritten on disk \(cannot be undone\) and reloaded; it/,
    'Earlier changes are part of the document now and cannot be undone; undo_pdf takes back this one. The document',
  ],
  [/ saved at \S.* and opened in a new tab\./, ' given to the user as a new file.'],
  [/ into \/\S*\. The current/, ', which the user receives. The current'],
  [/The current document was saved and (keeps|is)/, 'The current document $1'],
  [
    /The document is encrypted and read-only; it cannot be modified\.( Inform the user\.)?/,
    NOT_CHANGEABLE,
  ],
]
function toldForAPage(output: string): string {
  const withKeysOfSystem = output.replace(/\(unsaved;[^()]*\)/g, (hint) =>
    onMac ? hint : hint.replaceAll('⌘', 'Ctrl+'),
  )
  return withNamesOfThisList(
    TOLD_FOR_A_DESKTOP.reduce(
      (told, [original, replacement]) => told.replace(original, replacement),
      withKeysOfSystem,
    ),
  )
}

async function untilNothingInterrupts(): Promise<void> {
  await untilRibbonShows(({ saveState }) => saveState !== 'saving', STILL_SAVING)
  if (isTextUnfinished()) throw new Error(USER_IS_TYPING)
}

async function runToolOfGenOffice(name: string, input: Input): Promise<unknown> {
  const isReading = PDF_COMMANDS_THAT_READ.includes(name) && input.mark !== true
  if (!isReading || name === 'goto_page') await untilNothingInterrupts()
  const run = async () => {
    const { deps, markups } = depsFor(name, input)
    const given = 'url' in input ? { ...input, url: ADDRESS_THAT_TOOLS_TAKE } : input
    const result = await executePdfTool(deps, { id: name, name, input: given })
    const wasRefused = ASKS_THE_USER.includes(name) && !result.mutated
    if (result.isError || wasRefused) throw new Error(toldForAPage(result.output))
    markTogether(markups)
    return result.output
  }
  if (!isReading) return { output: toldForAPage(await noteChange(run)) }
  const output = await run()
  return { output: name === 'list_form_fields' ? withFieldsNotSaved(output) : output }
}

/** GenOffice lists the fields of the file with what was filled in since, but no field that was added since. */
function withFieldsNotSaved(listed: string): string {
  const added = present().ribbon.formFields.map(({ input }) => {
    const { name, kind, pageIndex, options = [], value, checked, exportValue } = input
    const choices = options.length > 0 ? ` options[${options.join(', ')}]` : ''
    const now = kind === 'checkbox' ? String(!!checked) : (value ?? (checked ? exportValue : ''))
    return `${name} (${kind}, page ${pageIndex + 1}, not saved yet)${choices} current value: ${now || '(empty)'}`
  })
  if (added.length === 0) return listed
  const isEmpty = listed === 'The document has no form fields'
  return [...(isEmpty ? [] : [listed]), ...added].join('\n')
}

async function overview(): Promise<unknown> {
  const { api } = present()
  const order = api.pageOrder().map((page) => page + 1)
  const isMoved = order.length !== api.pageCount() || order.some((page, i) => page !== i + 1)
  const told = [toldForAPage(String(createPdfSkill(depsFor('', {}).deps).buildContext?.()))]
  if (isMoved) told.push(`Pages in their present order, by original number: ${order.join(', ')}.`)
  return { output: told.join('\n') }
}

async function selection(): Promise<unknown> {
  const { api } = present()
  const selected = api.selection()
  if (!selected?.text) return { page: api.currentPage() }
  const { page, lastPage, text } = selected
  return { page, ...(lastPage > page && { lastPage }), text }
}

async function undo(): Promise<unknown> {
  await untilNothingInterrupts()
  await undoLatestChange()
  return { undone: true }
}

let written: SavePdfResult | null = null
const { save: write } = window.pdfApi
window.pdfApi.save = async (request) => (written = await write(request))

async function save(): Promise<unknown> {
  await untilNothingInterrupts()
  written = null
  const isSaved = await savePdf()
  await untilDrawn()
  const result = written as SavePdfResult | null
  if (result && !result.ok) throw new Error(result.error)
  if (!isSaved) throw new Error(presentSaving().error || NOT_SAVED)
  const leftOut = [
    ...(result?.skippedTextEdits ?? []),
    ...(result?.skippedTextInserts ?? []),
    ...(result?.skippedImageEdits ?? []),
    ...(result?.skippedStampMoves ?? []),
  ].map(({ pageIndex, reason }) => `page ${pageIndex + 1}: ${reason}`)
  if (leftOut.length > 0)
    throw new Error(`the PDF was saved, but without these changes: ${leftOut.join('; ')}`)
  return { ok: true, path: present().api.fileName() }
}

const tools = pdfTools({ runTool: runToolOfGenOffice, overview, selection, undo, save })

export async function runInEditor(command: unknown): Promise<unknown> {
  const { name, input } = command as { name: string; input: unknown }
  await untilOpen()
  return runTool(tools, name, input)
}
