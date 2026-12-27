/** GenOffice sends the person to its Edit Anyway button, or to the author of the file. Here the application decides. */
import { strings } from '../../apps/slides/src/renderer/i18n/strings'
import { isViewing } from '../runtime/viewing'
import { statements } from './statements'

for (const table of Object.values(strings)) {
  const isReadOnly = statements(table.appReadOnlyBlocked).first
  for (const name of ['appReadOnlyBanner', 'appReadOnlyBlocked'] as const) {
    const ofGenOffice = table[name]
    Object.defineProperty(table, name, { get: () => (isViewing() ? isReadOnly : ofGenOffice) })
  }
}
