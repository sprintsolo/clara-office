import * as original from '../../../apps/sheets/src/renderer/op-executor'
import { isFromAgent, watchStepOfAgent } from '../../apps/sheets-agent-page'

export * from '../../../apps/sheets/src/renderer/op-executor'

export const applyChangePlan: typeof original.applyChangePlan = async (plan, context, options) => {
  const { then, verifyBeforeApply } = options ?? {}
  if (!then || !isFromAgent(then.ops)) return original.applyChangePlan(plan, context, options)
  let endStep = () => {}
  const outcome = await original.applyChangePlan(plan, context, {
    ...options,
    verifyBeforeApply() {
      const stale = verifyBeforeApply?.() ?? null
      if (!stale) endStep = watchStepOfAgent()
      return stale
    },
  })
  endStep()
  return outcome
}
