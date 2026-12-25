import { LifecycleService, LifecycleStages, type Injector } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'

/**
 * Univer reports selections and scrolling only from its stage Steady on, a fixed three seconds after
 * the first render. GenOffice has the same gap, except where its shell had a spare editor running
 * before the file was opened. Univer refuses a new stage while it announces one.
 */
class SteadyAtFirstRender extends FUniver {
  override _initialize(injector: Injector) {
    const lifecycle = injector.get(LifecycleService)
    lifecycle.lifecycle$.subscribe((stage) => {
      if (stage === LifecycleStages.Rendered)
        queueMicrotask(() => {
          lifecycle.stage = LifecycleStages.Steady
        })
    })
  }
}

FUniver.extend(SteadyAtFirstRender)
