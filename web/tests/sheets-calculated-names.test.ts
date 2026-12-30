import { describe, expect, test } from 'vitest'
import {
  isReadDifferently,
  namesToCalculate,
} from '../../apps/sheets/src/renderer/calculated-names'

const names = namesToCalculate(
  Object.entries({
    단가: '매출!$A$2:$A$6',
    수량: '매출!$B$2:$B$6',
    표: '매출!$A$2:$C$6',
    세율: '10%',
    첫째: '매출!$A$2',
    두배: 'SUM(매출!$A$2:$A$6)*2',
    동적: 'OFFSET(매출!$A$2,0,0,5,1)',
    목록: '{1,2,3}',
    차이: '매출!$A$2-매출!$A$3',
    별칭: '차이',
    고른값: 'INDEX(매출!$A$2:$A$6,매출!$D$1)',
    끝값: '매출!$A$6',
    구간: '첫째:끝값',
    흐름: '매출!$D$2#',
    둘: '매출!$A$2,매출!$A$3',
    끝상대: 'INDEX(매출!$A$2:$A$6,1):A6',
    따옴표: `'10" 매출'!A2`,
    SU: '매출!$A$2:$A$6',
    상대: '매출!A2',
    위칸: 'INDIRECT("R[-1]C",FALSE)',
    고유: 'SUMPRODUCT(1/COUNTIF(매출!$A$2:$A$6,매출!$A$2:$A$6))',
    끊김: 'SUM(#REF!)',
    못씀: '1',
  }).map(([name, formula]) => ({ name, formula })),
  ({ name }) => name !== '못씀',
  (definition, resolved) => definition === '차이' && !resolved.has('차이'),
)

test('names that Univer resolves in another way are left out', () => {
  expect(Object.fromEntries(names)).toEqual({
    단가: 'range',
    수량: 'range',
    표: 'range',
    세율: 'value',
    첫째: 'value',
    두배: 'expression',
    동적: 'range',
    목록: 'range',
    차이: 'expression',
    별칭: 'expression',
    고른값: 'range',
    끝값: 'value',
    구간: 'range',
    흐름: 'range',
    su: 'range',
  })
})

test.each(['차이', '=차이', 'SUM(차이)*2', 'SUM(두배,단가)'])(
  'an expression is whole in %s',
  (formula) => {
    expect(isReadDifferently(formula, names)).toBe(false)
  },
)
test.each(['차이*2', '-차이', '두배+1', 'IF(차이>0,1,2)'])(
  'an expression loses its parentheses in %s',
  (formula) => {
    expect(isReadDifferently(formula, names)).toBe(true)
  },
)

describe('a name for a range', () => {
  test.each([
    'SUM(단가)',
    'MAX(1)+SUM(1)*2',
    'INDEX(매출!$A$2:$B$6,0,1)',
    'SUM( 단가 , 수량 )*2+첫째*세율',
    'SUMIF(단가,">"&첫째,수량)',
    'SUMIFS(단가,수량,2)',
    'IF(COUNTIF(단가,"a,b(")>0,VLOOKUP(A2,표,2,FALSE),첫째)',
    'INDEX(단가,MATCH(A2,수량,0))',
    'INDEX(단가,B1)',
    'SUM(A1:B2)+세율',
    'SUM(A1:INDEX(A1:A9,2))*세율',
    '_xlfn.STDEV.S(동적)',
    'SUM({1,2},단가)',
    'SUM(매출!$A$2:$A$6)&"단가*수량"',
  ])('is taken whole by %s', (formula) => {
    expect(isReadDifferently(formula, names)).toBe(false)
  })

  test.each([
    '단가*수량',
    '단가',
    'SUM(단가*수량)',
    'ROUND(단가,0)',
    'VLOOKUP(단가,표,2,0)',
    'SUMIF(단가,수량,단가)',
    'SUM(단가 수량)',
    'SUM(단가)+목록',
    'INDEX(표,0,1)*2',
    '첫째:끝값*2',
    'INDEX(표,MATCH(A2,단가,0),)',
    `'10" 매출'!$A$2+단가*2`,
    'SUMPRODUCT(1/COUNTIF(단가,단가))',
  ])('gives one of its cells to %s', (formula) => {
    expect(isReadDifferently(formula, names)).toBe(true)
  })
})
