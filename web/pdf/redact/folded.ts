export type Folded = {
  letters: string
  from: readonly number[]
  to: readonly number[]
  isEdge: readonly boolean[]
}

type Kind = 'digit' | 'hangul' | 'ideograph' | 'letter'
type Letter = { said: string; kind: Kind; isUpper: boolean; isLower: boolean }
type Cluster = Letter | 'gap' | 'nothing'

const CLUSTERS =
  /[\u1100-\u115f\ua960-\ua97f][\u1160-\u11a7\ud7b0-\ud7c6]*[\u11a8-\u11ff\ud7cb-\ud7fb]*|[^]\p{M}*/gu
const ACCENTS = /[\u0300-\u036f]/g
const UNSEEN = /^[\p{Cf}\p{Variation_Selector}\u115f\u1160\u3164]+$/u
const GAPS = /[\p{P}\p{S}\p{Z}\p{Cc}\p{Cf}]/gu
const NUMBERS = /\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+\.\d+(?![.\d])/g

export const isHangul = (text: string) => /^\p{Script=Hangul}+$/u.test(text)
const isIdeographic = (text: string) =>
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(text)
export const isWithoutAlphabet = (text: string) => isHangul(text) || isIdeographic(text)
export const isNumber = (text: string) => /^\p{Nd}+$/u.test(text)

function kindOf(said: string): Kind {
  if (isNumber(said)) return 'digit'
  if (isHangul(said)) return 'hangul'
  return isIdeographic(said) ? 'ideograph' : 'letter'
}

function clusterOf(written: string): Cluster {
  const whole = written.normalize('NFC')
  if (UNSEEN.test(whole)) return 'nothing'
  const plain = whole.normalize('NFKD').replace(ACCENTS, '').replace(GAPS, '')
  const said = plain.toUpperCase().toLowerCase().normalize('NFC')
  if (!said) return 'gap'
  const [upper, lower] = [whole.toUpperCase(), whole.toLowerCase()]
  const hasCase = upper !== lower
  return {
    said,
    kind: kindOf(said),
    isUpper: hasCase && whole === upper,
    isLower: hasCase && whole === lower,
  }
}

const known = new Map<string, Cluster>()
const MOST_KNOWN = 50_000
function knownClusterOf(written: string): Cluster {
  const found = known.get(written)
  if (found) return found
  const cluster = clusterOf(written)
  if (known.size >= MOST_KNOWN) known.clear()
  known.set(written, cluster)
  return cluster
}

function* insideNumbers(text: string): Generator<number> {
  for (const { 0: number, index } of text.matchAll(NUMBERS))
    for (let at = 0; at < number.length; at++) if (/[.,]/.test(number[at]!)) yield index + at
}

export function fold(text: string): Folded {
  let letters = ''
  const [from, to, isEdge]: [number[], number[], boolean[]] = [[], [], []]
  const joins = new Set(insideNumbers(text))
  let [last, isBehindGap]: [Letter | undefined, boolean] = [undefined, true]
  for (const { 0: written, index } of text.matchAll(CLUSTERS)) {
    const cluster = knownClusterOf(written)
    if (cluster === 'nothing' || (cluster === 'gap' && joins.has(index))) continue
    if (cluster === 'gap') {
      isBehindGap = true
      continue
    }
    const goesOn = !isBehindGap && last?.kind === cluster.kind
    if (goesOn && last!.isUpper && cluster.isLower) isEdge[isEdge.length - last!.said.length] = true
    const isCapitalInside = goesOn && !last!.isUpper && last!.isLower && cluster.isUpper
    for (let unit = 0; unit < cluster.said.length; unit++) {
      from.push(index)
      to.push(index + written.length)
      isEdge.push(unit === 0 && (!goesOn || isCapitalInside))
    }
    letters += cluster.said
    ;[last, isBehindGap] = [cluster, false]
  }
  isEdge.push(true)
  return { letters, from, to, isEdge }
}
