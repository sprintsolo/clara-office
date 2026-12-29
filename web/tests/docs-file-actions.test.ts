import { beforeEach, expect, test, vi } from 'vitest'

const order: string[] = []
const originalSave = vi.fn<(...args: unknown[]) => Promise<boolean>>()
const originalLoadFile = vi.fn<(...args: unknown[]) => Promise<string>>()
const originalNewFile = vi.fn<(...args: unknown[]) => Promise<void>>()
const baseInvoke = vi.fn<(channel: string, ...args: unknown[]) => Promise<unknown>>()

vi.mock('../runtime/electron-renderer', () => ({
  ipcRenderer: {
    invoke: (...args: [string, ...unknown[]]) => baseInvoke(...args),
  },
}))
vi.mock('../../apps/docs/src/renderer/file-actions', () => ({
  save: (...args: unknown[]) => originalSave(...args),
  loadFile: (...args: unknown[]) => originalLoadFile(...args),
  newFile: (...args: unknown[]) => originalNewFile(...args),
  printDoc: vi.fn(),
  exportPdf: vi.fn(),
}))
vi.mock('../../apps/docs/src/renderer/doc-dirty', () => ({
  isDocDirty: () => true,
}))
vi.mock('../apps/docs-refusals-to-agents', () => ({
  USER_IS_TYPING: 'typing',
  wouldInterruptTheUser: () => false,
}))

vi.stubGlobal('self', { name: 'other en' })
const { ipcRenderer } = await import('../runtime/electron-renderer')
const { loadFile, newFile, save } = await import('../runtime/stub/docs-file-actions')

type SaveArgs = Parameters<typeof save>
type Ctx = SaveArgs[0]

const makeCtx = (): Ctx =>
  ({
    editor: null,
    dirtyRef: { current: true },
    saveIncompleteRef: { current: false },
    setDoc: vi.fn(),
    setStatus: vi.fn(),
  }) as unknown as Ctx

beforeEach(() => {
  order.length = 0
  originalSave.mockReset()
  originalLoadFile.mockReset()
  originalNewFile.mockReset()
  baseInvoke.mockReset()
})

test('repeated saves and password updates stay serialized and recover after failures', async () => {
  let resolveWrite!: () => void
  let resolveReparse!: (ok: boolean) => void
  originalSave.mockImplementationOnce(async () => {
    order.push('save1:start')
    await ipcRenderer.invoke('docs:save', '/work/a.docx', new ArrayBuffer(0))
    order.push('save1:written')
    return new Promise<boolean>((resolve) => {
      resolveReparse = resolve
    })
  })
  baseInvoke.mockImplementation(async (channel) => {
    order.push(`ipc:${channel}`)
    if (channel === 'docs:save') {
      await new Promise<void>((resolve) => {
        resolveWrite = resolve
      })
    }
    return { ok: true }
  })

  const first = save(makeCtx(), false)
  const password = ipcRenderer.invoke('docs:set-password', '/work/a.docx', 'secret')
  const second = save(makeCtx(), false)
  originalSave.mockImplementationOnce(async () => {
    order.push('save2:fail')
    throw new Error('disk full')
  })

  await vi.waitFor(() => expect(resolveWrite).toBeDefined())
  resolveWrite()
  await vi.waitFor(() => expect(order).toContain('save1:written'))
  expect(order).not.toContain('ipc:docs:set-password')

  resolveReparse(true)
  await expect(first).resolves.toBe(true)
  await expect(password).resolves.toEqual({ ok: true })
  await expect(second).rejects.toThrow('disk full')
  expect(order).toEqual([
    'save1:start',
    'ipc:docs:save',
    'save1:written',
    'ipc:docs:set-password',
    'save2:fail',
  ])

  originalSave.mockResolvedValueOnce(true)
  originalNewFile.mockImplementationOnce(async () => {
    order.push('newFile')
  })
  originalLoadFile.mockImplementationOnce(async () => {
    order.push('loadFile')
    return 'ok'
  })

  await expect(save(makeCtx(), false)).resolves.toBe(true)
  await newFile(makeCtx())
  await expect(loadFile(makeCtx(), {} as Parameters<typeof loadFile>[1])).resolves.toBe('ok')
  expect(order.slice(-6)).toEqual([
    'ipc:docs:take-turn',
    'newFile',
    'ipc:docs:give-turn-back',
    'ipc:docs:take-turn',
    'loadFile',
    'ipc:docs:give-turn-back',
  ])
})

const NOTHING = {} as Parameters<typeof loadFile>[1]

test('a file that does not load, and one that throws, give the turn back', async () => {
  baseInvoke.mockImplementation(async (channel) => void order.push(channel))
  originalLoadFile.mockResolvedValueOnce('password')
  await loadFile(makeCtx(), NOTHING)
  originalLoadFile.mockRejectedValueOnce(new Error('damaged'))
  await expect(loadFile(makeCtx(), NOTHING)).rejects.toThrow('damaged')
  const turn = ['docs:take-turn', 'docs:give-turn-back']
  expect(order).toEqual([...turn, ...turn])
})

test('a load that overtakes another shares its turn, which ends with the last', async () => {
  baseInvoke.mockImplementation(async (channel) => void order.push(channel))
  let endFirst!: (outcome: string) => void
  const slow = new Promise<string>((resolve) => (endFirst = resolve))
  originalLoadFile.mockReturnValueOnce(slow).mockResolvedValueOnce('ok')
  const first = loadFile(makeCtx(), NOTHING)
  await expect(loadFile(makeCtx(), NOTHING)).resolves.toBe('ok')
  expect(order).toEqual(['docs:take-turn'])
  endFirst('superseded')
  await first
  expect(order).toEqual(['docs:take-turn', 'docs:give-turn-back'])
})

test('guarded save context preserves ref identity across settleFontSettings calls', async () => {
  const dirtyRef = { current: true }
  const saveIncompleteRef = { current: false }
  const fontSettingsVersionRef = { current: 3 }
  let pageColor: string | null = null
  const base = (): Ctx =>
    ({
      editor: null,
      dirtyRef,
      saveIncompleteRef,
      fontSettingsVersionRef,
      pageColor,
      setDoc: vi.fn(),
      setStatus: vi.fn(),
      settleFontSettings: async () => base(),
    }) as unknown as Ctx

  baseInvoke.mockImplementationOnce(async () => {
    pageColor = '#ff0000'
    return { ok: true }
  })
  originalSave.mockImplementationOnce(async (rawCtx) => {
    const guarded = rawCtx as Ctx
    const before = await guarded.settleFontSettings!()
    const beforeAgain = await guarded.settleFontSettings!()
    expect(before.dirtyRef).toBe(beforeAgain.dirtyRef)
    expect(before.saveIncompleteRef).toBe(beforeAgain.saveIncompleteRef)
    expect(before.fontSettingsVersionRef).toBe(beforeAgain.fontSettingsVersionRef)
    const startVersion = before.fontSettingsVersionRef?.current
    expect(startVersion).toBe(3)
    await ipcRenderer.invoke('docs:save', '/work/a.docx', new ArrayBuffer(0))
    const after = await guarded.settleFontSettings!()
    expect(after.fontSettingsVersionRef).toBe(before.fontSettingsVersionRef)
    expect(after.fontSettingsVersionRef?.current).toBe(4)
    return true
  })

  await expect(save(base(), false)).resolves.toBe(true)

  let finishStale!: () => void
  const staleDirty = { current: true }
  originalSave.mockImplementationOnce(async (rawCtx) => {
    const guarded = rawCtx as Ctx
    await new Promise<void>((resolve) => {
      finishStale = resolve
    })
    guarded.dirtyRef.current = false
    return true
  })
  originalLoadFile.mockResolvedValueOnce('ok')
  const staleCtx = {
    editor: null,
    dirtyRef: staleDirty,
    saveIncompleteRef: { current: false },
    setDoc: vi.fn(),
    setStatus: vi.fn(),
  } as unknown as Ctx
  const staleSave = save(staleCtx, false)
  await vi.waitFor(() => expect(finishStale).toBeDefined())
  baseInvoke.mockResolvedValueOnce({ ok: true })
  await ipcRenderer.invoke('docs:save', '/work/a.docx', new ArrayBuffer(0))
  await expect(loadFile(makeCtx(), {} as Parameters<typeof loadFile>[1])).resolves.toBe('ok')
  finishStale()
  await expect(staleSave).resolves.toBe(true)
  expect(staleDirty.current).toBe(true)
})
