import { excelTools } from './excel'
import { pdfTools } from './pdf'
import { powerPointTools } from './powerpoint'
import { definitionsOf } from './tool'
import { wordTools } from './word'

const never = async (): Promise<never> => {
  throw new Error('there is no document here')
}

export const agentTools = {
  word: definitionsOf(wordTools({ runCommand: never, inPage: never, save: never })),
  excel: definitionsOf(excelTools({ runCommand: never, inPage: never, save: never })),
  powerpoint: definitionsOf(
    powerPointTools({ readDeck: never, applyOps: never, undo: never, inPage: never, save: never }),
  ),
  pdf: definitionsOf(
    pdfTools({ runTool: never, overview: never, selection: never, undo: never, save: never }),
  ),
}
