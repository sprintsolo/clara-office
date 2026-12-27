import * as original from '../../../apps/slides/src/renderer/control'

export * from '../../../apps/slides/src/renderer/control'

/** GenOffice's command line finds a presentation by its file and does not answer for a new one. An application holds the editor itself. */
export const handleSlidesControl: typeof original.handleSlidesControl = (request, state) =>
  original.handleSlidesControl(
    request,
    Object.create(state, { path: { value: state.path || 'untitled.pptx' } }) as typeof state,
  )
