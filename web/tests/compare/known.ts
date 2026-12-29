import type { Difference } from './differences.ts'

export interface KnownDifferences {
  reason: string
  documents: Record<string, string[]>
}

const truth = (name: string) => `packages/docx-engine/tests/fixtures/truths/${name}/probe.docx`
const NEWER_CHROMIUM =
  'the page shows no difference in the Chromium 150 of the desktop application, but Chrome 159'

export const known: KnownDifferences[] = [
  {
    reason: `${NEWER_CHROMIUM} draws the wavy line under a changed format without a break between words`,
    documents: { 'web/tests/samples/reviewed.docx': ['pictures: page 1 0.069%'] },
  },
  {
    reason:
      'two paragraphs oscillate between two CJK punctuation shrink states across genoffice:doc-css passes in GenOffice itself (desktop and browser both alternate identically); desktop takes one extra pass after reading local font aliases from disk',
    documents: {
      'e2e/assets/cover-photo-with-textboxes.docx': [
        'line breaks: 5 of 86 lines: page 3: a line ends "…教学辅导的同时，将教学内容制作成课件，期末上交。", here "…教学辅导的同时，将教学内容制作成课件，期末上交。"; page 5: a line ends "…大在高等教育大众化中的定位与思考》、xx副校长、", here "…市电大在高等教育大众化中的定位与思考》、xx副校"; page 5: a line ends "…育》，xx副校长的论文《基层电大联合办学的实践研", here "…教育》，xx副校长的论文《基层电大联合办学的实践"; and 2 more',
        'pictures: page 3 1.496%, page 5 1.777%',
      ],
    },
  },
  {
    reason: `${NEWER_CHROMIUM} takes a heavier weight of the installed font for SimHei`,
    documents: { [truth('apple-sd-gothic-factor')]: ['pictures: page 5 0.674%'] },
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
  {
    reason:
      "Chrome 159 and the desktop's Chromium 150 rasterize mixed Arabic/CJK/Latin text edges slightly differently on canvas (element positions, line breaks and the emoji line match)",
    documents: {
      'packages/pptx-engine/tests/fixtures/05_unicode_cjk_emoji.pptx': ['pictures: slide 1 0.114%'],
    },
  },
  {
    reason:
      'the desktop hands the macOS NanumGothic.ttc file directly to the page as a private FontFace, while the browser draws bold table header text with the system bold weight (all 49 elements, line breaks and the other 6 slides match)',
    documents: {
      'web/tests/samples/korean.pptx': ['pictures: slide 4 0.715%'],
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
