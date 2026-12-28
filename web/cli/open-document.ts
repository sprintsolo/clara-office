import type { WebSocket } from 'ws'
import type { EditorName } from '../embed/embed'
import {
  parseAnswer,
  parseDescription,
  type Answer,
  type Description,
  type Request,
} from '../runtime/agent-protocol'

const TIME_TO_DESCRIBE = 3_000
const WENT_AWAY =
  'The connection to the document ended: the user switched it off, closed the page or opened another document there. ' +
  'The change may or may not have been made.'

export interface OpenDocument {
  run(name: string, input: unknown): Promise<unknown>
  describe(): Promise<Description>
  editor(): Promise<EditorName>
  hangUp(): void
}

export function documentBehind(socket: WebSocket): OpenDocument {
  const waiting = new Map<number, (answer: Answer) => void>()
  let lastId = 0
  let known: EditorName | undefined

  socket.on('message', (data) => {
    const answer = parseAnswer(data.toString())
    if (!answer) return
    waiting.get(answer.id)?.(answer)
    waiting.delete(answer.id)
  })
  socket.on('close', () => {
    for (const [id, take] of waiting) take({ type: 'answer', id, error: WENT_AWAY })
    waiting.clear()
  })

  async function ask(requestWith: (id: number) => Request): Promise<unknown> {
    const id = ++lastId
    const answer = await new Promise<Answer>((resolve) => {
      if (socket.readyState !== socket.OPEN)
        return resolve({ type: 'answer', id, error: WENT_AWAY })
      waiting.set(id, resolve)
      socket.send(JSON.stringify(requestWith(id)))
    })
    if ('error' in answer) throw new Error(answer.error)
    return answer.value
  }
  async function describe(): Promise<Description> {
    let tooLate: NodeJS.Timeout | undefined
    const isLate = new Promise<never>((_resolve, reject) => {
      tooLate = setTimeout(
        () => reject(new Error('The page does not answer now. It may show a print dialog.')),
        TIME_TO_DESCRIBE,
      )
    })
    const description = parseDescription(
      await Promise.race([ask((id) => ({ type: 'describe', id })), isLate]).finally(() =>
        clearTimeout(tooLate),
      ),
    )
    if (!description) throw new Error('The page did not say what it shows.')
    known = description.editor
    return description
  }
  return {
    run: (name, input) => ask((id) => ({ type: 'command', id, name, input })),
    describe,
    editor: async () => known ?? (await describe()).editor,
    hangUp: () => socket.terminate(),
  }
}
