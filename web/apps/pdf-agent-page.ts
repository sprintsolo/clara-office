import { MARKUP_COLORS } from '../../apps/pdf/src/renderer/annotations'
import { createPdfSkill } from '../../apps/pdf/src/renderer/ai/pdf-skill'
import {
  executePdfTool,
  type FileOpConfirm,
  type PdfAiDeps,
} from '../../apps/pdf/src/renderer/ai/tools'
import { t } from '../../apps/pdf/src/renderer/i18n/locale'
import { showMessage } from '../runtime/dialog'
import { inChosenLanguage, onMac } from '../runtime/language'
import { pdfTools, withNamesOfThisList } from './agent-tools/pdf'
import { PDF_COMMANDS_THAT_READ } from './agent-tools/pdf-reading'
import { runTool } from './agent-tools/tool'
import { withFieldsNotSaved, withPagesNotSaved } from './pdf-agent-not-saved'
import { afterEarlierChanges, hearingOfSave } from './pdf-agent-saves'
import { NOT_CHANGEABLE, TOLD_FOR_A_DESKTOP } from './pdf-agent-answers'
import { noteChange, undoLatestChange, type Done } from './pdf-agent-changes'
import {
  commentsAreCounted,
  isLockedOnceSaved,
  present,
  untilDrawn,
  untilFileRests,
  untilOpen,
} from './pdf-editor-for-agent'
import { presentSaving, savePdf } from './pdf-hand-over'
import { bringLettersFor } from './pdf-letters-on-pictures'
import { isSettingUpField, isTextOpen } from './pdf-typing'

type Input = Record<string, unknown>

const USER_IS_TYPING =
  'the user is typing in a comment or a line of text, and this command could lose what they type. ' +
  'Read the PDF again and retry in a moment.'
const PICTURE_NOT_READ =
  'the picture could not be read; pass a png, jpg or gif picture as a base64 data:image/ address. ' +
  'The page loads no picture from another site.'
const NOT_WHILE_LOCKED =
  'the editor cannot do this yet with a PDF that is protected with a password. Nothing was changed'
const MARKED_FOR_REDACTION =
  'the PDF has marks for redaction, and its pages can be changed as a whole only without them. ' +
  'The user applies or removes the marks, and undo_pdf takes back yours. Nothing was changed.'
const USER_ADDS_A_FIELD =
  'the user is setting up a form field, which would be lost. Retry in a moment.'
const MARKS_ARE_LEFT =
  'the marks for redaction are not in the file. They wait until the user applies or removes them.'
const NO_LETTERS =
  'the Korean letters could not be downloaded. Nothing was changed. Retry in a moment.'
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
/** GenOffice reads the file without its password for these. */
const TAKES_NO_LOCKED_PDFS = ['set_page_size', 'crop_pages', 'replace_pages', 'split_pdf']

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
  if (response === 1 && present().api.readOnly()) throw new Error(NOT_CHANGEABLE)
  return response === 1
}

const DRAWS_ITS_TEXT = ['set_watermark', 'set_header_footer']
const READS_PAGES = ['read_pages', 'search_text', 'list_form_fields']

const PICTURE = /^data:(image\/(?:png|jpe?g|gif));base64,/i
/** GenOffice's tools take the address of a picture on the web, which a page cannot fetch. */
const ADDRESS_THAT_TOOLS_TAKE = 'https://picture.invalid/'
window.pdfApi.fetchImage = async (picture) => {
  const [start, mime] = PICTURE.exec(picture) ?? []
  return start && mime ? { mime, base64: picture.slice(start.length) } : null
}

/** GenOffice takes the page that is left out of the window, with the caret in a form field and the selection. */
const isUserAtWork = (): boolean =>
  document.activeElement?.matches('.pdf-scroll :is(input, textarea, select)') === true ||
  Boolean(present().api.selection()?.text)

type Markup = Parameters<PdfAiDeps['addMarkup']>
function depsFor(name: string, input: Input) {
  const markups: Markup[] = []
  const marked: Done['marked'] = []
  const own: Partial<PdfAiDeps> = {
    confirmFileOp: (request) => askUser(name, request),
    async fetchImage() {
      const picture = await present().api.fetchImage(String(input.url))
      if (!picture) throw new Error(PICTURE_NOT_READ)
      return picture
    },
    ...(name !== 'goto_page' && {
      gotoPage: (page: number) => isUserAtWork() || present().api.gotoPage(page),
    }),
    addMarkup: (...markup) => void markups.push(markup),
    addRedactions(marks) {
      const { api } = present()
      if (api.readOnly()) throw new Error(NOT_CHANGEABLE)
      api.addRedactions(marks)
      marked.push(...marks.map(({ rect }) => rect))
    },
  }
  const deps = new Proxy({} as PdfAiDeps, {
    get: (_, key) => Reflect.get(own, key) ?? Reflect.get(present().api, key),
  })
  return { deps, markups, marked }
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

function assertNothingIsTyped(): void {
  if (isTextOpen()) throw new Error(USER_IS_TYPING)
}

function assertNoFieldIsSetUp(): void {
  if (isSettingUpField()) throw new Error(USER_ADDS_A_FIELD)
}

async function assertCanBeDone(name: string): Promise<void> {
  assertNoFieldIsSetUp()
  if (present().ribbon.redactions.length > 0) throw new Error(MARKED_FOR_REDACTION)
  if (TAKES_NO_LOCKED_PDFS.includes(name) && (await isLockedOnceSaved()))
    throw new Error(NOT_WHILE_LOCKED)
}

async function bringLettersToDraw(input: Input): Promise<void> {
  try {
    await bringLettersFor(Object.values(input).join())
  } catch (error) {
    throw new Error(`${NO_LETTERS} (${String(error)})`, { cause: error })
  }
  await untilFileRests()
}

async function runToolOfGenOffice(name: string, input: Input): Promise<unknown> {
  if (DRAWS_ITS_TEXT.includes(name)) await bringLettersToDraw(input)
  const isReading = PDF_COMMANDS_THAT_READ.includes(name) && input.mark !== true
  if (!isReading || name === 'goto_page') assertNothingIsTyped()
  const asksTheUser = ASKS_THE_USER.includes(name)
  if (asksTheUser) await assertCanBeDone(name)
  const run = async (): Promise<Done> => {
    const { deps, markups, marked } = depsFor(name, input)
    const given = 'url' in input ? { ...input, url: ADDRESS_THAT_TOOLS_TAKE } : input
    const result = await executePdfTool(deps, { id: name, name, input: given })
    const wasRefused = asksTheUser && !result.mutated
    const reason = READS_PAGES.includes(name) ? withPagesNotSaved(result.output) : result.output
    if (result.isError || wasRefused) throw new Error(toldForAPage(reason))
    markTogether(markups)
    const isChange = result.mutated === true && !MAKES_A_NEW_FILE.includes(name)
    return { output: result.output, isChange, marked }
  }
  if (!isReading)
    return {
      output: toldForAPage(await noteChange(asksTheUser ? () => afterEarlierChanges(run) : run)),
    }
  const { output: read } = await run()
  const output = name === 'list_form_fields' ? withFieldsNotSaved(read) : read
  return { output: READS_PAGES.includes(name) ? withPagesNotSaved(output) : output }
}

async function overview(): Promise<unknown> {
  await commentsAreCounted()
  const { api } = present()
  const order = api.pageOrder().map((page) => page + 1)
  const isMoved = order.length !== api.pageCount() || order.some((page, i) => page !== i + 1)
  const told = [toldForAPage(String(createPdfSkill(depsFor('', {}).deps).buildContext?.()))]
  if (isMoved) told.push(`Pages in their present order, by original number: ${order.join(', ')}.`)
  return { output: withPagesNotSaved(told.join('\n')) }
}

async function selection(): Promise<unknown> {
  const { api } = present()
  const selected = api.selection()
  if (!selected?.text) return { page: api.currentPage() }
  const { page, lastPage, text } = selected
  return { page, ...(lastPage > page && { lastPage }), text }
}

async function undo(): Promise<unknown> {
  assertNothingIsTyped()
  await undoLatestChange()
  return { undone: true }
}

async function save(): Promise<unknown> {
  assertNothingIsTyped()
  assertNoFieldIsSetUp()
  const { value: isSaved, error, leftOut } = await hearingOfSave(savePdf)
  await untilDrawn()
  if (error) throw new Error(error)
  if (!isSaved) throw new Error(presentSaving().error || NOT_SAVED)
  const { api, ribbon } = present()
  const note = ribbon.redactions.length > 0 ? MARKS_ARE_LEFT : ''
  if (leftOut)
    throw new Error(`the PDF was saved, but without these changes: ${leftOut}. ${note}`.trimEnd())
  return { ok: true, path: api.fileName(), ...(note && { note }) }
}

const tools = pdfTools({ runTool: runToolOfGenOffice, overview, selection, undo, save })

export async function runInEditor(command: unknown): Promise<unknown> {
  const { name, input } = command as { name: string; input: unknown }
  await untilOpen()
  await untilFileRests()
  return runTool(tools, name, input)
}
