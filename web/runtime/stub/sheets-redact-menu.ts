import { UniverInstanceType } from '@univerjs/core'
import {
  getMenuHiddenObservable,
  IMenuManagerService,
  MenuItemType,
  type IMenuButtonItem,
} from '@univerjs/ui'
import { combineLatest, map, Observable, type Subscriber } from 'rxjs'
import * as original from '../../../apps/sheets/src/renderer/redact-menu'
import { isShown, onShownChange } from '../shown'

export * from '../../../apps/sheets/src/renderer/redact-menu'

const id = original.HIDE_SELECTION_COMMAND_ID
const isTakenAway$ = new Observable((subscriber: Subscriber<boolean>) => {
  const tell = () => subscriber.next(!isShown('showHideFromAi'))
  tell()
  return onShownChange(tell)
})

export const installRedactMenu: typeof original.installRedactMenu = (runtime, onRequest) => {
  const installed = original.installRedactMenu(runtime, (selection) => {
    if (isShown('showHideFromAi')) onRequest(selection)
  })
  runtime.univer
    .__getInjector()
    .get(IMenuManagerService)
    .mergeMenu({
      [id]: {
        menuItemFactory: (accessor): IMenuButtonItem => ({
          id,
          type: MenuItemType.BUTTON,
          title: 'sheets-ui.rightClick.hideSelectionFromAi',
          hidden$: combineLatest([
            getMenuHiddenObservable(accessor, UniverInstanceType.UNIVER_SHEET),
            isTakenAway$,
          ]).pipe(map((reasons) => reasons.includes(true))),
        }),
      },
    })
  return installed
}
