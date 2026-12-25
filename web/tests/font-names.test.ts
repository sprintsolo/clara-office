import { expect, test } from 'vitest'
import { familyNamesIn } from '../apps/font-names'
import { fontFile } from './font-file'

const KOREAN = { family: 'Malgun Gothic', korean: '맑은 고딕' }

test('a font file tells the names of its family in every language', () => {
  const names = familyNamesIn(fontFile([[KOREAN.family, KOREAN.korean]]), KOREAN.family)
  expect(names).toEqual([KOREAN.family, KOREAN.korean])
})

test('a file with several fonts tells the names of the one that is asked for', () => {
  const collection = fontFile([
    ['Batang', '바탕'],
    ['Gungsuh', '궁서'],
  ])
  expect(familyNamesIn(collection, 'Gungsuh')).toEqual(['Gungsuh', '궁서'])
  expect(familyNamesIn(collection, '궁서')).toEqual(['Gungsuh', '궁서'])
  expect(familyNamesIn(collection, 'Dotum')).toEqual([])
})
