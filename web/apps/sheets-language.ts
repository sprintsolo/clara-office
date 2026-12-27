/** GenOffice gives Univer its language only when the editor starts. */
import { LocaleService, LocaleType, type Injector } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import type { Lang } from '@genoffice/i18n'
import { applyUniverLocale, univerLocaleFor } from '../../apps/sheets/src/renderer/univer-locales'
import type { UniverRuntime } from '../../apps/sheets/src/renderer/univer-state'
import { ipcRenderer } from '../runtime/electron-renderer'

class InTheLanguageOfTheMoment extends FUniver {
  override _initialize(injector: Injector) {
    const runtime = { univer: { __getInjector: () => injector } } as UniverRuntime
    ipcRenderer.on('app:language-changed', (_event: unknown, lang: Lang) => {
      if (univerLocaleFor(lang)) void applyUniverLocale(runtime, lang)
      else injector.get(LocaleService).setLocale(LocaleType.EN_US)
    })
  }
}
FUniver.extend(InTheLanguageOfTheMoment)
