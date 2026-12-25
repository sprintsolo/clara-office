import { ipcRenderer } from '../runtime/electron-renderer'
import { localFace } from './local-face'
import { fontsNamed, whenAllowed } from './local-fonts'
import type { NotFound } from './slides-fonts'

const notFound = new Set<string>()

async function tellOtherNames(names: string[]): Promise<void> {
  for (const [name, [font]] of await fontsNamed(names))
    await ipcRenderer.invoke('fonts:other-name', name, font!.family)
}

async function useLocalFace(name: string): Promise<void> {
  const face = localFace(name)
  const isInstalled = await face.load().then(
    () => true,
    () => false,
  )
  if (!isInstalled) return
  document.fonts.add(face)
  await ipcRenderer.invoke('fonts:local-face', name)
}

ipcRenderer.on('fonts:not-found', (_event, fonts: NotFound[]) => {
  const names = fonts.map(({ family }) => family)
  names.forEach((name) => notFound.add(name))
  void tellOtherNames(names)
  for (const { family, isFaceOfInstalled } of fonts)
    if (isFaceOfInstalled) void useLocalFace(family)
})
void whenAllowed(() => void tellOtherNames([...notFound]))
