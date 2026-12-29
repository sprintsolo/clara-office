import { expect, test } from 'vitest'
import { familyNamesIn, familyNamesInBlob } from '../apps/font-names'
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

test('reading names from a Blob slices only the header and name table', async () => {
  const bytes = new Uint8Array(fontFile([[KOREAN.family, KOREAN.korean]]))
  const padded = new Uint8Array(bytes.byteLength + 1024 * 1024)
  padded.set(bytes)
  const blob = new Blob([padded])
  let bytesRead = 0
  const originalSlice = blob.slice.bind(blob)
  blob.slice = (start?: number, end?: number, contentType?: string) => {
    const slice = originalSlice(start, end, contentType)
    bytesRead += slice.size
    return slice
  }
  expect(await familyNamesInBlob(blob, KOREAN.family)).toEqual([KOREAN.family, KOREAN.korean])
  expect(bytesRead).toBeLessThan(1024)
})

test('reading a collection from a Blob returns the matching family without scanning glyphs', async () => {
  const collection = new Blob([
    fontFile([
      ['Batang', '바탕'],
      ['Gungsuh', '궁서'],
    ]),
    new Uint8Array(1024 * 1024),
  ])
  expect(await familyNamesInBlob(collection, 'Gungsuh')).toEqual(['Gungsuh', '궁서'])
  expect(await familyNamesInBlob(collection, '궁서')).toEqual(['Gungsuh', '궁서'])
  expect(await familyNamesInBlob(collection, 'Dotum')).toEqual([])
})
