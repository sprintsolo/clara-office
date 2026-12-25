import { expect, test } from 'vitest'
import type { ExceptionGroup } from './upstream/exceptions'
import { problemWith } from './upstream/verdict'

const group = { reason: '#16 will fix it', because: '', tests: [] } as const
const failing: ExceptionGroup = { ...group, tests: [], fails: ['no Menu', 'line is 2 pt off'] }
const skipping: ExceptionGroup = { ...group, tests: [], skips: 'no dictionary' }

test('a test passes, or stops only for causes on the list', () => {
  expect(problemWith({ status: 'passed', causes: [] })).toBeUndefined()
  expect(
    problemWith({ status: 'failed', causes: ['Error: no Menu\n a.ts:1'] }, failing),
  ).toBeUndefined()
  expect(problemWith({ status: 'timedOut', causes: ['no Menu'] }, failing)).toBeUndefined()
  expect(problemWith({ status: 'skipped', causes: ['no dictionary'] }, skipping)).toBeUndefined()
})

test('an unstable test may pass, and may not stop for another cause', () => {
  const unstable: ExceptionGroup = { ...failing, sometimesPasses: true }
  expect(problemWith({ status: 'passed', causes: [] }, unstable)).toBeUndefined()
  expect(problemWith({ status: 'failed', causes: ['no Menu'] }, unstable)).toBeUndefined()
  expect(problemWith({ status: 'failed', causes: ['crashed'] }, unstable)).toContain('failed')
})

test('everything else is a problem', () => {
  expect(problemWith({ status: 'failed', causes: ['no Menu'] })).toBe('failed')
  expect(problemWith({ status: 'skipped', causes: ['no dictionary'] })).toBe('skipped')
  expect(problemWith({ status: 'passed', causes: [] }, failing)).toContain('passes')
  expect(problemWith({ status: 'failed', causes: ['no Menu', 'crashed'] }, failing)).toContain(
    'no Menu',
  )
  expect(problemWith({ status: 'failed', causes: [] }, failing)).toContain('failed')
  expect(problemWith({ status: 'skipped', causes: ['no Menu'] }, failing)).toContain('skipped')
  expect(problemWith({ status: 'failed', causes: ['no dictionary'] }, skipping)).toContain('failed')
})
