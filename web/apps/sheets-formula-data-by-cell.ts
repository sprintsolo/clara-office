import {
  isFormulaId,
  isFormulaString,
  ObjectMatrix,
  type IUniverInstanceService,
  type Workbook,
} from '@univerjs/core'
import { FormulaDataModel, type IFormulaDataItem } from '@univerjs/engine-formula'

/**
 * Before each value is written Univer lists every formula in the workbook, only to learn which of
 * the written cells gain or lose one, so laying ten thousand results over a sheet reads it ten
 * thousand times. The rest of the sheet has a say only through a shared formula, which moves to
 * another cell when its first one is overwritten.
 */
const readWholeWorkbook = FormulaDataModel.prototype.updateFormulaData

FormulaDataModel.prototype.updateFormulaData = function (unitId, sheetId, cellValue) {
  const workbooks: IUniverInstanceService = this['_univerInstanceService']
  const cells = workbooks.getUnit<Workbook>(unitId)?.getSheetBySheetId(sheetId)?.getCellMatrix()
  const changes = new ObjectMatrix<IFormulaDataItem | null>()
  let writtenCellsAreEnough = cells !== undefined
  new ObjectMatrix(cellValue).forValue((row, column, written) => {
    const held = cells?.getValue(row, column)
    writtenCellsAreEnough &&= !isFormulaId(written?.si) && !isFormulaId(held?.si)
    if (isFormulaString(written?.f)) changes.setValue(row, column, { f: written!.f! })
    else if (isFormulaString(held?.f)) changes.setValue(row, column, null)
    return writtenCellsAreEnough
  })
  return writtenCellsAreEnough
    ? changes.getMatrix()
    : readWholeWorkbook.call(this, unitId, sheetId, cellValue)
}
