/** GenOffice lists the files that it opened. A page cannot open them again, so the list is the application's. */
import { makeDirs } from './fs-tree'
import { USER_DATA } from './kept-names'
import { placeFile } from './node/fs'
import { dirname } from './node/path'

const FOLDER = '/recent'
const LIST_OF_POWERPOINT = `${USER_DATA}/slides-recent.json`
const LISTS = [`${USER_DATA}/recent.json`, LIST_OF_POWERPOINT]

let areSupplied = false
export const areRecentFilesSupplied = (): boolean => areSupplied

export function supplyRecentFiles(names: readonly string[]): void {
  const paths = names.flatMap((given, index) => {
    const name = given.replace(/[/\\]/g, '-')
    return /^\.*$/.test(name) ? [] : `${FOLDER}/${index}/${name}`
  })
  areSupplied = paths.length > 0
  for (const path of paths) {
    makeDirs(dirname(path))
    placeFile(path, '')
  }
  for (const list of LISTS) placeFile(list, JSON.stringify(paths))
}

export const placeInRecentFiles = (path: string | undefined): number | undefined =>
  path?.startsWith(`${FOLDER}/`) ? Number(path.split('/')[2]) : undefined

/** GenOffice adds each file that it opens or saves, and goes on when it cannot. */
export function refuseRecentFiles(path: string): void {
  if (path === LIST_OF_POWERPOINT) throw new Error('the application keeps the list of recent files')
}
