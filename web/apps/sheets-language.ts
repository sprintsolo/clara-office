/** GenOffice gives Univer its language only when the editor starts. */
import { LocaleService, LocaleType, type Injector } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { normalizeLang, type Lang } from '@genoffice/i18n'
import {
  applyUniverLocale,
  loadUniverLocale,
  univerLocaleFor,
} from '../../apps/sheets/src/renderer/univer-locales'
import type { UniverRuntime } from '../../apps/sheets/src/renderer/univer-state'
import { ipcRenderer } from '../runtime/electron-renderer'
import { fetchTextFirst } from '../runtime/language'
import { oneAtATime } from '../runtime/one-at-a-time'

fetchTextFirst(async (next) => void (await loadUniverLocale(normalizeLang(next))))

class InTheLanguageOfTheMoment extends FUniver {
  override _initialize(injector: Injector) {
    const runtime = { univer: { __getInjector: () => injector } } as UniverRuntime
    const speak = oneAtATime(async (lang: Lang) => {
      if (univerLocaleFor(lang)) await applyUniverLocale(runtime, lang)
      else injector.get(LocaleService).setLocale(LocaleType.EN_US)
    })
    ipcRenderer.on('app:language-changed', (_event: unknown, lang: Lang) => void speak(lang))
  }
}
FUniver.extend(InTheLanguageOfTheMoment)
