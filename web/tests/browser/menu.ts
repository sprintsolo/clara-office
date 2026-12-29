import { expect, test, type BrowserContext, type Page } from '@playwright/test'

export const button = (page: Page) => page.getByRole('button', { name: '메뉴', exact: true })
export const menus = (page: Page) => page.getByRole('menu')
export const item = (page: Page, name: string) =>
  menus(page)
    .last()
    .getByRole('menuitem', { name, exact: true })
    .or(menus(page).last().getByRole('menuitemcheckbox', { name, exact: true }))

export interface Entry {
  path: number[]
  name: string
  enabled: boolean
  checked: boolean
  submenu?: boolean
}
export async function readMenu(page: Page): Promise<Entry[]> {
  await page.keyboard.press('F10')
  const read = async (path: number[], trail: string[]): Promise<Entry[]> => {
    const items = menus(page).nth(path.length).locator('button')
    await expect(items.first()).toBeFocused()
    const { shape, all } = await items.first().evaluate((first) => {
      const rows = [...first.parentElement!.children]
      return {
        shape: rows.map((row) => (row.role === 'separator' ? '-' : 'x')).join(''),
        all: rows
          .filter((row) => row.role !== 'separator')
          .map((row) => ({
            label: row.firstElementChild!.textContent!,
            opens: row.ariaHasPopup === 'menu',
            enabled: row.ariaDisabled !== 'true',
            checked: row.ariaChecked === 'true',
          })),
      }
    })
    expect(shape, `the separators in ${trail.join(' ▸ ') || 'the menu'}`).toMatch(/^x+(-x+)*$/)
    const entries: Entry[] = []
    for (const [index, { label, opens, ...state }] of all.entries()) {
      const here = [...trail, label]
      if (opens && state.enabled) {
        await items.nth(index).press('ArrowRight')
        entries.push(...(await read([...path, index], here)))
        await page.keyboard.press('ArrowLeft')
        await expect(items.nth(index)).toBeFocused()
      } else
        entries.push({
          path: [...path, index],
          name: here.join(' ▸ '),
          ...state,
          ...(opens ? { submenu: true } : {}),
        })
    }
    return entries
  }
  const entries = await read([], [])
  await page.keyboard.press('Escape')
  await expect(menus(page)).toHaveCount(0)
  return entries
}

async function chooseAt(page: Page, path: number[]) {
  await page.keyboard.press('F10')
  for (const [depth, index] of path.entries())
    await menus(page).nth(depth).locator('button').nth(index).press('Enter')
  await expect(page.locator('.co-menu')).toHaveCount(0)
}
export async function choose(page: Page, ...labels: string[]) {
  await button(page).click()
  for (const label of labels) await item(page, label).click()
  await expect(page.locator('.co-menu')).toHaveCount(0)
}

const look = (page: Page) =>
  page.evaluate(() => {
    const { anchorOffset, focusOffset } = getSelection()!
    const drawn = [...document.querySelectorAll('canvas')].map((canvas) => canvas.toDataURL())
    return JSON.stringify([
      document.body.innerHTML,
      drawn,
      String(getSelection()),
      anchorOffset,
      focusOffset,
      document.fullscreenElement !== null,
    ])
  })
export async function lookWhenStill(page: Page): Promise<string> {
  let last = ''
  const isStill = async () => {
    const before = last
    last = await look(page)
    return last === before
  }
  await expect.poll(isStill, { intervals: [200] }).toBe(true)
  return last
}

export type Situations = Record<string, (page: Page) => Promise<unknown>>

async function openIn(
  context: BrowserContext,
  open: (page: Page) => Promise<string[]>,
  prepare: (page: Page) => Promise<unknown>,
) {
  const page = await context.newPage()
  const problems = await open(page)
  let handed = 0
  page.on('download', () => handed++)
  page.on('filechooser', () => handed++)
  page.on('popup', () => handed++)
  await page.evaluate(() => addEventListener('copy', () => document.body.append('copied')))
  await prepare(page)
  await lookWhenStill(page)
  return { page, problems, filesAndPages: () => handed }
}
type Opened = Awaited<ReturnType<typeof openIn>>

async function chooseAndObserve(
  { page, filesAndPages }: Opened,
  { path, checked }: Entry,
  timeout: number,
) {
  await page.keyboard.press('F10')
  await expect(menus(page)).toHaveCount(1)
  await page.keyboard.press('Escape')
  const before = await lookWhenStill(page)
  const handed = filesAndPages()
  await chooseAt(page, path)
  const changed = async () => filesAndPages() > handed || (await look(page)) !== before
  try {
    await expect.poll(changed, { timeout }).toBe(true)
  } catch {
    const after = (await readMenu(page)).find((entry) => String(entry.path) === String(path))
    return { noticed: after!.checked !== checked, escapeRestoredThePage: false }
  }
  await page.keyboard.press('Escape')
  const escapeRestoredThePage = filesAndPages() === handed && (await lookWhenStill(page)) === before
  return { noticed: true, escapeRestoredThePage }
}

const partOf = (path: number[], parts: number): number => {
  let hash = 0
  for (const step of path) hash = (hash * 31 + step + 1) >>> 0
  return hash % parts
}

export function everyEntryDoesSomething(
  editor: string,
  open: (page: Page) => Promise<string[]>,
  situations: Situations,
  parts: number,
  greyedInGenOfficeToo: string[] = [],
) {
  for (let part = 0; part < parts; part++)
    test(`${editor}: every menu entry does something, part ${part + 1} of ${parts} @slow`, async ({
      context,
    }) => {
      test.setTimeout(240_000)
      await context.grantPermissions(['clipboard-read', 'clipboard-write', 'local-fonts'])
      // A new profile reads the names in every font file of the computer, which takes gigabytes.
      await context.addInitScript(() => {
        const browser = window as unknown as { queryLocalFonts?(): Promise<unknown[]> }
        const query = browser.queryLocalFonts?.bind(window)
        if (query) browser.queryLocalFonts = async () => (await query()).slice(0, 5)
      })
      await context.addInitScript(() => localStorage.clear())
      const idle = new Map<string, string>()
      const succeeded = new Set<string>()
      const openedSubmenus = new Set<string>()
      const closedSubmenus = new Map<string, string>()
      const rounds = [2_000, 10_000].flatMap((patience) =>
        Object.entries(situations).map((situation) => ({ patience, situation })),
      )
      for (const { patience, situation } of rounds) {
        const [name, prepare] = situation
        let opened: Opened | null = await openIn(context, open, prepare)
        const allEntries = await readMenu(opened.page)
        for (const entry of allEntries) {
          const key = String(entry.path)
          if (entry.submenu) {
            if (!openedSubmenus.has(key)) closedSubmenus.set(key, entry.name)
            continue
          }
          for (let depth = 1; depth < entry.path.length; depth++) {
            const prefix = String(entry.path.slice(0, depth))
            openedSubmenus.add(prefix)
            closedSubmenus.delete(prefix)
          }
        }
        const entries = allEntries.filter(
          (entry) => !entry.submenu && partOf(entry.path, parts) === part,
        )
        const greyed = entries.filter((entry) => greyedInGenOfficeToo.includes(entry.name))
        expect(greyed.filter(({ enabled }) => enabled)).toEqual([])
        for (const entry of entries) {
          const key = String(entry.path)
          if (!greyed.includes(entry) && !succeeded.has(key)) idle.set(key, entry.name)
        }
        for (const entry of entries) {
          const key = String(entry.path)
          if (!entry.enabled || !idle.has(key)) continue
          opened ??= await openIn(context, open, prepare)
          const { noticed, escapeRestoredThePage } = await chooseAndObserve(opened, entry, patience)
          if (noticed) {
            idle.delete(key)
            succeeded.add(key)
          }
          expect.soft(opened.problems, `${entry.name} with ${name}`).toEqual([])
          if (escapeRestoredThePage) continue
          await opened.page.close()
          opened = null
        }
        await opened?.page.close()
        if (idle.size === 0 && closedSubmenus.size === 0) return
      }
      expect([...idle.values(), ...closedSubmenus.values()]).toEqual([])
    })
}
