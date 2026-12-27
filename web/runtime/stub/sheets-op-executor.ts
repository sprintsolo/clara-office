import * as original from '../../../apps/sheets/src/renderer/op-executor'
import {
  afterSwitchToViewing,
  isFromAgent,
  keepSelectionOfUser,
  watchStepOfAgent,
  whyNothingCanChange,
} from '../../apps/sheets-agent-page'

export * from '../../../apps/sheets/src/renderer/op-executor'

export const applyChangePlan: typeof original.applyChangePlan = async (plan, context, options) => {
  const { then, verifyBeforeApply } = options ?? {}
  if (!then || !isFromAgent(then.ops)) return original.applyChangePlan(plan, context, options)
  let endStep = () => {}
  try {
    const outcome = await keepSelectionOfUser(() =>
      original.applyChangePlan(plan, context, {
        ...options,
        verifyBeforeApply() {
          const stale = verifyBeforeApply?.() ?? whyNothingCanChange()
          if (!stale) endStep = watchStepOfAgent()
          return stale
        },
      }),
    )
    return afterSwitchToViewing(outcome)
  } finally {
    endStep()
  }
}
