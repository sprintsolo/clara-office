import type { Format } from '../contract'
import { EditRefused, refusalOf } from '../editing'
import { recognise } from '../recognise'

const PROGRAM: Readonly<Record<Format, string>> = {
  docx: 'Word',
  xlsx: 'Excel',
  pptx: 'PowerPoint',
}

export async function openSecond<T>(
  given: unknown,
  edit: number,
  format: Format,
  open: (source: Uint8Array) => Promise<T>,
): Promise<T> {
  const source =
    typeof given === 'string' ? Buffer.from(given.replace(/^data:[^,]*,/, ''), 'base64') : given
  const unsupported = (reason: string) =>
    new EditRefused({ status: 'unsupported', edit, reason: `The second file: ${reason}` })
  const found = recognise(source as Uint8Array)
  if ('reason' in found) throw unsupported(found.reason)
  const program = PROGRAM[format]
  if (found.format !== format)
    throw unsupported(`A ${program} file takes only another ${program} file.`)
  try {
    return await open(source as Uint8Array)
  } catch (error) {
    if (error instanceof EditRefused) throw error
    const answer = refusalOf(error, 'open')
    throw new EditRefused(answer.status === 'tooLarge' ? answer : { ...answer, edit })
  }
}
