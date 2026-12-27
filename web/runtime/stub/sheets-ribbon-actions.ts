import * as original from '../../../apps/sheets/src/renderer/ribbon-actions'

export * from '../../../apps/sheets/src/renderer/ribbon-actions'

/** The engine fails on a paste without parameters, so GenOffice's Paste button does nothing on the desktop. */
export const handleRibbonCommand: typeof original.handleRibbonCommand = (ctx, command) => {
  if (command !== 'paste') return original.handleRibbonCommand(ctx, command)
  void ctx.univerRef.current?.univerAPI.executeCommand('univer.command.paste', {})
}
