import type { Difference } from './differences.ts'

export interface KnownDifferences {
  reason: string
  /** As the command prints them, so that another difference in the same document is not hidden. */
  documents: Record<string, string[]>
}

const truth = (name: string) => `packages/docx-engine/tests/fixtures/truths/${name}/probe.docx`

/** On a Mac with Chrome 159, beside the Chromium 150 of the desktop application. */
export const known: KnownDifferences[] = [
  {
    reason:
      'the newer Chromium draws it otherwise: the same page in the Chromium of the desktop application shows no difference',
    documents: {
      // The wavy line under a changed format goes on without a break from one word to the next.
      'web/tests/samples/reviewed.docx': ['pictures: page 1 0.069%'],
      // It takes a heavier weight of the installed font for SimHei.
      [truth('apple-sd-gothic-factor')]: ['pictures: page 5 0.674%'],
    },
  },
  {
    reason:
      'the document names an installed font by another of its names, which only the desktop application can read in the font file (out of scope in #6)',
    documents: {
      [truth('cjk-face-factors')]: ['pictures: page 1 0.125%'],
      [truth('hg-missing-substitution')]: [
        'line positions: 1 of 12 lines, up to 2.61 px: page 1 "あいう abc" right -2.61 px',
        'pictures: page 1 0.038%',
      ],
    },
  },
]

export interface Judged {
  explained: { difference: string; reason: string }[]
  problems: string[]
}

export function judge(
  document: string,
  differences: Difference[],
  list: KnownDifferences[] = known,
): Judged {
  const reasons = new Map(
    list.flatMap(({ reason, documents }) =>
      (documents[document] ?? []).map((difference) => [difference, reason] as const),
    ),
  )
  const found = differences.map(({ kind, what }) => `${kind}: ${what}`)
  return {
    explained: found.flatMap((difference) => {
      const reason = reasons.get(difference)
      return reason ? [{ difference, reason }] : []
    }),
    problems: [
      ...found.filter((difference) => !reasons.has(difference)),
      ...[...reasons.keys()]
        .filter((difference) => !found.includes(difference))
        .map((difference) => `gone, but on the list of known differences: ${difference}`),
    ],
  }
}
