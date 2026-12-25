import { ipcRenderer } from '../runtime/electron-renderer'
import { fontsNamedIfAllowed, onFontsAllowed } from './local-fonts'

const notFound = new Set<string>()

async function tellOtherNames(names: string[]): Promise<void> {
  const fonts = await fontsNamedIfAllowed(names)
  if (fonts.size === 0) return
  const families = Object.fromEntries([...fonts].map(([name, [font]]) => [name, font!.family]))
  await ipcRenderer.invoke('fonts:other-names', families)
}

ipcRenderer.on('fonts:not-found', (_event, names: string[]) => {
  names.forEach((name) => notFound.add(name))
  void tellOtherNames(names)
})
void onFontsAllowed(() => void tellOtherNames([...notFound]))
