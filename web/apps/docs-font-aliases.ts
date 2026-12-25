import { resolveFontAliases } from '../../apps/docs/src/renderer/system-fonts'
import { ipcRenderer } from '../runtime/electron-renderer'
import { fontsNamed, whenAllowed } from './local-fonts'

const asked = new Set<string>()

ipcRenderer.answerInPage('docs:font-aliases', async (argument) => {
  const names = argument as unknown as string[]
  names.forEach((name) => asked.add(name))
  return Object.fromEntries(
    [...(await fontsNamed(names))].map(([name, [font]]) => [name, [font!.family]]),
  )
})
void whenAllowed(() => void resolveFontAliases([...asked]))
