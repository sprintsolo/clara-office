import * as original from '../../../packages/docx-engine/src/xml-namespaces'

export * from '../../../packages/docx-engine/src/xml-namespaces'

const KNOWN_PREFIXES = [
  'w',
  'r',
  'wp',
  'wp14',
  'a',
  'a14',
  'pic',
  'c',
  'cx',
  'cx1',
  'cx2',
  'cx3',
  'cx4',
  'cx5',
  'cx6',
  'cx7',
  'cx8',
  'wps',
  'wpg',
  'wpc',
  'wpi',
  'wne',
  'aink',
  'am3d',
  'mc',
  'm',
  'v',
  'o',
  'w10',
  'w14',
  'w15',
  'w16',
  'w16cex',
  'w16cid',
  'w16du',
  'w16sdtdh',
  'w16sdtfl',
  'w16se',
  'asvg',
] as const

const SKIPPED = '<!--[\\s\\S]*?-->|<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|<\\?[\\s\\S]*?\\?>'
const PROLOG = new RegExp(`^(?:\\s*(?:${SKIPPED}))*`)
const ROOT = /<([A-Za-z_][\w.-]*:)?[A-Za-z_][\w.-]*(?:\s(?:"[^"]*"|'[^']*'|[^"'>])*)?>/g
const PREFIX_LIST =
  /\s(?:Requires|[A-Za-z_][\w.-]*:(?:Ignorable|MustUnderstand|ProcessContent))\s*=\s*(?:"([^"]*)"|'([^']*)')/g

const patternCache = new Map<string, RegExp>()
const MAX_PATTERN_CACHE = 32

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function prefixUsePattern(missing: readonly string[]): RegExp {
  const key = missing.join('\0')
  let pattern = patternCache.get(key)
  if (!pattern) {
    if (patternCache.size >= MAX_PATTERN_CACHE) patternCache.clear()
    pattern = new RegExp(`[< ](?:${missing.map(escapeRegex).join('|')}):`)
    patternCache.set(key, pattern)
  }
  return pattern
}

export function bindUnboundPrefixes(xml: string, donors: Record<string, string> = {}): string {
  const prolog = PROLOG.exec(xml)
  ROOT.lastIndex = prolog ? prolog[0].length : 0
  const rootMatch = ROOT.exec(xml)
  if (!rootMatch) return xml
  const root = rootMatch[0]
  const rootEnd = rootMatch.index + root.length

  const missing: string[] = []
  const missingSet = new Set<string>()
  for (const prefix of Object.keys(donors)) {
    if (!root.includes(`xmlns:${prefix}=`)) {
      missingSet.add(prefix)
      missing.push(prefix)
    }
  }
  for (const prefix of KNOWN_PREFIXES) {
    if (!root.includes(`xmlns:${prefix}=`) && !missingSet.has(prefix)) {
      missingSet.add(prefix)
      missing.push(prefix)
    }
  }
  if (missing.length === 0) return xml

  if (
    xml.includes('Requires=') ||
    xml.indexOf(':Ignorable=', rootEnd) !== -1 ||
    xml.indexOf(':MustUnderstand=', rootEnd) !== -1 ||
    xml.indexOf(':ProcessContent=', rootEnd) !== -1
  ) {
    return original.bindUnboundPrefixes(xml, donors)
  }
  if (
    root.includes(':Ignorable=') ||
    root.includes(':MustUnderstand=') ||
    root.includes(':ProcessContent=')
  ) {
    for (const m of root.matchAll(PREFIX_LIST)) {
      for (const token of (m[1] ?? m[2] ?? '').split(/\s+/)) {
        if (missingSet.has(token.split(':')[0]!)) {
          return original.bindUnboundPrefixes(xml, donors)
        }
      }
    }
  }
  if (!prefixUsePattern(missing).test(xml)) return xml
  return original.bindUnboundPrefixes(xml, donors)
}
