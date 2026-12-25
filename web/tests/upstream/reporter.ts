import { readdirSync } from 'node:fs'
import { basename, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
} from '@playwright/test/reporter'
import { exceptions, type ExceptionGroup } from './exceptions'
import { problemWith, type Outcome } from './verdict'

/** Playwright skips the rest of a serial file after a failure and says nothing about it. */
const NOT_RUN = 'an earlier test of the file failed'

const failingLine = ({ snippet = '' }: TestError): string =>
  snippet
    .split('\n')
    .filter((line) => stripVTControlCharacters(line).startsWith('>'))
    .join('\n')

const describe = (error: TestError): string => {
  const { file, line } = error.location ?? {}
  return `${error.message}\n${file ? `${basename(file)}:${line}` : ''}\n${failingLine(error)}`
}

function outcomeOf({ results, annotations }: TestCase): Outcome {
  const { status, errors } = results.at(-1) ?? { status: 'skipped', errors: [] }
  if (status !== 'skipped')
    return { status, causes: errors.map((error) => stripVTControlCharacters(describe(error))) }
  const reasons = annotations.map(({ type, description }) => description ?? type)
  return { status, causes: [reasons.join('\n') || NOT_RUN] }
}

export default class implements Reporter {
  private readonly listed = new Map<string, ExceptionGroup>()
  private readonly problems: string[] = []
  private projects: { specs: string[]; match: RegExp }[] = []
  private testDir = ''
  private tests: TestCase[] = []
  private done = 0

  constructor() {
    for (const group of exceptions)
      for (const name of group.tests) {
        if (this.listed.has(name)) this.problems.push(`${name}\n  is on the list twice`)
        this.listed.set(name, group)
      }
  }

  private fileOf(test: TestCase): string {
    return relative(this.testDir, test.location.file)
  }

  onBegin({ projects }: FullConfig, suite: Suite): void {
    const { testDir } = projects[0]!
    this.testDir = testDir
    const files = readdirSync(testDir)
    this.projects = projects.map(({ testMatch }) => {
      const match = testMatch as RegExp
      return { match, specs: files.filter((file) => match.test(`/${file}`)) }
    })
    this.tests = suite.allTests()
  }

  onError({ message }: TestError): void {
    this.problems.push(message ?? 'an error outside a test')
  }

  onTestEnd(): void {
    if (++this.done % 25 === 0) console.log(`${this.done} of ${this.tests.length}`)
  }

  async onEnd({ status }: FullResult): Promise<{ status: FullResult['status'] }> {
    const { problems, listed, tests } = this
    const counts = new Map<string, number>()
    const names = new Set<string>()
    for (const test of tests) {
      const [, , , ...titles] = test.titlePath()
      const name = [this.fileOf(test), ...titles].join(' › ')
      names.add(name)
      const group = listed.get(name)
      const outcome = outcomeOf(test)
      const problem = problemWith(outcome, group)
      if (problem) problems.push(`${name}\n  ${problem}\n  ${outcome.causes.join('\n  ')}`)
      const kind = problem
        ? 'not as expected'
        : (outcome.status !== 'passed' && group?.reason) || 'passed'
      counts.set(kind, (counts.get(kind) ?? 0) + 1)
    }

    const collected = new Set(tests.map((test) => this.fileOf(test)))
    for (const { match, specs } of this.projects)
      if (specs.length && specs.every((file) => collected.has(file)))
        for (const name of listed.keys()) {
          const file = name.split(' › ')[0]!
          if (match.test(`/${file}`) && !names.has(name))
            problems.push(`${name}\n  is on the list and is not a test`)
        }

    for (const problem of problems) console.log(`\n${problem}`)
    console.log(`\n${tests.length} tests`)
    for (const [kind, count] of counts) console.log(`${String(count).padStart(5)}  ${kind}`)
    if (status === 'timedout' || status === 'interrupted') return { status }
    return { status: problems.length || !tests.length ? 'failed' : 'passed' }
  }
}
