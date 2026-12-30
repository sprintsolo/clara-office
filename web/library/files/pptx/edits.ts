import {
  ANIM_DIRECTIONS,
  ANIM_EFFECTS,
  ANIM_TRIGGERS,
  animOptionSections,
  LINKABLE_SCHEME_SLOTS,
  NAMED_ACTIONS,
  TRANSITION_KINDS,
  transitionVariantsOf,
  type DeckGuide,
  type EffectsPatch,
  type ElementFontPatch,
  type HeaderFooterOptions,
  type NewChartKind,
  type NewElementBodyPr,
  type ParagraphFormatPatch,
  type PictureFormatPatch,
  type PictureImageEffects,
  type PictureStyle,
  type SlideAnimation,
  type SlideTransitionKind,
  type StrokePatch,
  type TextBodyPropsPatch,
  type editChartElement,
} from '@genoffice/pptx-engine'
import { opNames, opUsage, type EditParagraph, type EditRun } from '@genoffice/pptx-ops'
import { PRESET_SHAPE_TYPES } from '../../../../packages/pptx-engine/src/preset-shape-types'
import type { Edit, FieldShape } from '../contract'
import {
  bytes,
  either,
  flag,
  integer,
  like,
  list,
  map,
  nothing,
  number,
  object,
  oneOf,
  orNull,
  text,
  word,
} from '../fields'
import {
  always,
  both,
  onlyWith,
  own,
  place,
  possibleEdits,
  written,
  type Fields,
  type Rule,
} from '../rules'

type Every<T> = { [K in keyof Required<T>]: FieldShape }

const MOST_POINTS = 4_000
const NUMBERINGS = ['alphaLc', 'alphaUc', 'arabic', 'romanLc', 'romanUc']
  .flatMap((kind) => ['ParenBoth', 'ParenR', 'Period'].map((end) => kind + end))
  .concat(
    'arabicPlain arabicDbPeriod arabicDbPlain circleNumDbPlain circleNumWdBlackPlain circleNumWdWhitePlain ea1ChsPeriod ea1ChsPlain ea1ChtPeriod ea1ChtPlain ea1JpnChsDbPeriod ea1JpnKorPlain ea1JpnKorPeriod arabic1Minus arabic2Minus hebrew2Minus thaiAlphaPeriod thaiAlphaParenR thaiAlphaParenBoth thaiNumPeriod thaiNumParenR thaiNumParenBoth hindiAlphaPeriod hindiNumPeriod hindiNumParenR hindiAlpha1Period'.split(
      ' ',
    ),
  )
const BASE64 = '^[A-Za-z0-9+/\\s]+={0,2}\\s*$'
const UNDERLINES =
  'words sng dbl heavy dotted dottedHeavy dash dashHeavy dashLong dashLongHeavy dotDash dotDashHeavy dotDotDash dotDotDashHeavy wavy wavyHeavy wavyDbl'.split(
    ' ',
  )
const DASHES =
  'solid dash dot lgDash dashDot lgDashDot lgDashDotDot sysDash sysDot sysDashDot sysDashDotDot'.split(
    ' ',
  )
const CONNECTOR_DASHES = DASHES.filter((dash) => !dash.endsWith('DotDot'))
const VERTICAL = ['horz', 'vert', 'vert270', 'wordArtVert', 'eaVert']
const THEME_SLOTS =
  'dk1 lt1 dk2 lt2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'.split(' ')

const slide = place('slide')
const element = place('element')
const row = place('row')
const col = place('column')
const cells = list(object({ row, col }), 1)

const color = like('^#[0-9A-Fa-f]{6}$')
const colorOrAlpha = like('^#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?$')
const lengths = '\\s*-?\\d+(?:\\.\\d+)?\\s*(?:emu|in|cm|mm|pt|pc|px|EMU|IN|CM|MM|PT|PC|PX)\\s*'
const length = either(number(), like(`^${lengths}$`))
const size = either(number(0), like(`^${lengths.replace('-?', '')}$`))
const preset = like('^[A-Za-z0-9]+$')
const extension = like('^[A-Za-z0-9]+$')
const milliseconds = number(0)
const image = object({ base64: like(BASE64), ext: extension })
const box = object({ x: length, y: length, cx: size, cy: size })
const sides = object({}, { l: length, t: length, r: length, b: length })
const adjustments = map('^[A-Za-z0-9]+$', number())
const scheme = object(
  { scheme: oneOf(LINKABLE_SCHEME_SLOTS) },
  { lumMod: integer(0, 100_000), lumOff: integer(0, 100_000) },
)
const stops = list(object({ pos: number(0, 1), color: colorOrAlpha }), 2)
const rotation = object({ lat: number(), lon: number(), rev: number() })
const tagged = (kind: string, required: Fields = {}, optional: Fields = {}) =>
  object({ kind: oneOf([kind]), ...required }, optional)

const linkTo = [
  tagged('url', { url: word }),
  tagged('slide', { slideIndex: slide }),
  tagged('action', { action: oneOf(NAMED_ACTIONS) }),
]
const link = either(...linkTo, nothing)
const outside = like('^[^#]*[^#\\s][^#]*$')
const actionLink = either(
  ...linkTo,
  tagged('customshow', { id: integer(0) }, { return: flag }),
  tagged('file', { target: outside }),
  tagged(
    'presentation',
    { target: outside },
    { slide: integer(1), title: text, slideId: integer(1) },
  ),
  nothing,
)
const sound = object({ name: word, wavBase64: like('^UklGR[A-Za-z0-9+/\\s]+=*\\s*$') })
const action = orNull(
  object({ link: actionLink }, { sound: either(sound, oneOf(['keep'])), highlight: flag }),
)

const run: Every<Omit<EditRun, 'text' | 'outline'>> = {
  bold: flag,
  italic: flag,
  underline: flag,
  fontSize: number(1, MOST_POINTS),
  fontFamily: word,
  color,
  colorScheme: scheme,
  strike: flag,
  baseline: number(-100, 100),
  cap: oneOf(['none', 'small', 'all']),
  letterSpacing: number(-MOST_POINTS, MOST_POINTS),
  kern: number(0, MOST_POINTS),
  underlineStyle: oneOf(UNDERLINES),
  underlineColor: either(color, oneOf([''])),
  strikeStyle: oneOf(['sngStrike', 'dblStrike']),
  baselinePct: number(-100, 100),
  eaFont: text,
  lang: text,
  noProof: flag,
  field: orNull(word),
  fieldId: word,
  equation: word,
  equationXml: word,
  srcRun: integer(0),
  link,
  redact: orNull(word),
}
const paragraph: Every<Omit<EditParagraph, 'runs'>> = {
  align: oneOf(['left', 'center', 'right', 'justify']),
  level: integer(0, 8),
  srcPara: integer(0),
  bullet: oneOf(['char', 'number', 'blip', 'none']),
  bulletChar: word,
  bulletFont: word,
  numType: oneOf(NUMBERINGS),
  startAt: integer(1, 32_767),
  bulletImage: image,
  lineSpacingPct: number(0, 13_200),
  lineSpacingPt: number(0, 1_584),
  marLEmu: size,
  indentEmu: length,
  spaceBeforePt: number(0, 1_584),
  spaceAfterPt: number(0, 1_584),
  rtl: flag,
}
const paragraphs = list(object({ runs: list(object({ text }, run)) }, paragraph), 1)
const pick = (from: Fields, names: string) =>
  Object.fromEntries(names.split(' ').map((name) => [name, from[name]!]))
const newParagraphs = list(
  object(
    {
      runs: list(
        object(
          { text },
          {
            ...pick(
              run,
              'bold italic underline strike fontSize fontFamily eaFont color baseline letterSpacing kern lang noProof',
            ),
            outline: object({ color, widthEmu: size }),
            field: word,
          },
        ),
      ),
    },
    pick(paragraph, 'align level rtl'),
  ),
  1,
)

const shadow = object(
  { color: colorOrAlpha, blurRad: number(0), dist: number(0), dirDeg: number() },
  {
    inner: flag,
    sx: number(),
    sy: number(),
    kxDeg: number(),
    kyDeg: number(),
    algn: oneOf(['tl', 't', 'tr', 'l', 'ctr', 'r', 'bl', 'b', 'br']),
    blackAsPreset: flag,
    rotWithShape: flag,
  },
)
const reflection = object(
  { blurRad: number(0), startA: number(0, 1), endPos: number(0, 1), dist: number(0) },
  { endA: number(0, 1) },
)
const camera = object({ prst: preset }, { rot: rotation, fov: number(0, 180) })
const lightRig = object(
  { rig: preset },
  { dir: oneOf(['tl', 't', 'tr', 'l', 'r', 'bl', 'b', 'br']), rot: rotation },
)
const bevel = object({ prst: preset }, { w: number(0), h: number(0) })
const contour = object({ w: number(0), color: colorOrAlpha })
const threeD = {
  camera: orNull(camera),
  lightRig: orNull(lightRig),
  bevel: orNull(bevel),
  bevelBottom: orNull(bevel),
  material: orNull(preset),
  extrusion: orNull(number(0)),
  extrusionColor: orNull(color),
  contour: orNull(contour),
}
const effects: Every<EffectsPatch> = {
  shadow: orNull(shadow),
  glow: orNull(object({ color: colorOrAlpha, radius: number(0) }, { scheme: preset })),
  reflection: orNull(reflection),
  softEdge: orNull(number(0)),
  ...threeD,
}

const font: Every<ElementFontPatch> & Fields = {
  fontFamily: word,
  fontSizePt: number(1, MOST_POINTS),
  fontSizeStep: object({ dir: oneOf([1, -1]), mode: oneOf(['ladder', 'point']) }),
  strike: flag,
  bold: flag,
  italic: flag,
  underline: flag,
  color,
  colorScheme: scheme,
  cap: oneOf(['none', 'small', 'all']),
  letterSpacingPt: number(-MOST_POINTS, MOST_POINTS),
  kernPt: number(0, MOST_POINTS),
  underlineStyle: oneOf(UNDERLINES),
  underlineColor: orNull(color),
  strikeStyle: oneOf(['sngStrike', 'dblStrike']),
  baselinePct: number(-100, 100),
  eaFontFamily: word,
  lang: like('^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$'),
  noProof: flag,
  outline: orNull(object({}, { color, widthEmu: size })),
  shadow: orNull(shadow),
  glow: orNull(object({ color: colorOrAlpha, radius: number(0) })),
  reflection: orNull(reflection),
}
const format: Every<Omit<ParagraphFormatPatch, 'bulletBlip'>> & Fields = {
  bullet: oneOf(['char', 'number', 'blip', 'none']),
  numType: oneOf(NUMBERINGS),
  startAt: integer(1, 32_767),
  bulletImage: image,
  bulletChar: word,
  bulletFont: word,
  bulletHangEmu: size,
  bulletSizePct: number(25, 400),
  bulletColor: color,
  lineSpacingPct: number(0, 13_200),
  lineSpacingPt: number(0, 1_584),
  spaceBeforePt: number(0, 1_584),
  spaceAfterPt: number(0, 1_584),
  marLEmu: size,
  indentEmu: length,
  align: oneOf(['left', 'center', 'right', 'justify']),
  rtl: flag,
  indentDelta: oneOf([1, -1]),
}
const textBody: Every<TextBodyPropsPatch> = {
  vert: oneOf(VERTICAL),
  autofit: oneOf(['none', 'shrink', 'resize']),
  insets: sides,
  wrap: flag,
  numCol: integer(1, 16),
  spcCol: number(0),
  warp: orNull(object({ prst: like('^text[A-Za-z0-9]+$') }, { adj: adjustments })),
  text3d: object({}, threeD),
}
const newTextBody: Every<NewElementBodyPr> = {
  wrap: oneOf(['square', 'none']),
  anchor: oneOf(['t', 'ctr', 'b']),
  insetsEmu: object({ l: length, t: length, r: length, b: length }),
  autoFit: oneOf(['shrink', 'resize']),
}
const strokeLook: Every<Omit<StrokePatch, 'color' | 'widthEmu'>> = {
  dash: oneOf(DASHES),
  cap: oneOf(['flat', 'rnd', 'sq']),
  compound: oneOf(['sng', 'dbl', 'thickThin', 'thinThick', 'tri']),
  join: oneOf(['round', 'bevel', 'miter']),
  gradient: object({ stops, angle: number() }),
}
const slideSide = either(number(914_400, 51_206_400), like(`^${lengths.replace('-?', '')}$`))
const widthEmu = either(number(1), like(`^${lengths.replace('-?', '')}$`))
const fill = either(
  oneOf(['none']),
  colorOrAlpha,
  scheme,
  object(
    { stops },
    {
      angle: number(),
      radial: flag,
      path: oneOf(['circle', 'rect', 'shape']),
      fillTo: object({ l: number(), t: number(), r: number(), b: number() }),
    },
  ),
)

const pictureOutline = object(
  { w: number(0), color },
  {
    cap: oneOf(['sq', 'rnd']),
    cmpd: oneOf(['dbl', 'thickThin', 'thinThick', 'tri']),
    dash: oneOf(['solid']),
    miter: flag,
  },
)
const backFill = object({ color }, { shade: number(0) })
const imageEffect: Every<PictureImageEffects> = {
  saturation: number(),
  colorTemp: number(),
  artistic: object({ name: preset }, { trans: number(0, 1) }),
}
const imageEffects = orNull(object({}, imageEffect))
const pictureStyle: Every<Omit<PictureStyle, 'prst'>> = {
  adjust: adjustments,
  outline: pictureOutline,
  shadow,
  reflection,
  softEdge: number(0),
  bevel,
  lightRig: orNull(lightRig),
  contour,
  camera,
  material: preset,
  extrusion: number(0),
  extrusionColor: color,
  fill: backFill,
}
const picture: Every<PictureFormatPatch> = {
  transparent: orNull(color),
  lum: orNull(object({ bright: number(-1, 1), contrast: number(-1, 1) })),
  recolor: orNull(
    either(
      tagged('grayscale'),
      tagged('sepia'),
      tagged('washout'),
      tagged('blackWhite', { thresh: number() }),
      tagged('dark', { accent: integer(0, 6) }),
      tagged('light', { accent: integer(0, 6) }),
      tagged('custom', { color }),
    ),
  ),
  backFill: orNull(backFill),
  reset: oneOf([true]),
  size: object({ cx: size, cy: size }),
  style: object({ prst: preset }, pictureStyle),
  geometry: preset,
  imageEffects,
  baked: image,
}

const CHART_KINDS: Record<NewChartKind, true> = {
  bar: true,
  barStacked: true,
  barPercentStacked: true,
  line: true,
  lineStacked: true,
  linePercentStacked: true,
  lineNoMarkers: true,
  lineStackedNoMarkers: true,
  linePercentStackedNoMarkers: true,
  lineMarkers: true,
  lineStackedMarkers: true,
  linePercentStackedMarkers: true,
  area: true,
  areaStacked: true,
  areaPercentStacked: true,
  pie: true,
  doughnut: true,
  scatter: true,
  scatterMarkers: true,
  scatterSmoothMarkers: true,
  scatterSmooth: true,
  scatterStraightMarkers: true,
  scatterStraight: true,
  bubble: true,
  bubble3D: true,
  stockHLC: true,
  stockOHLC: true,
  radar: true,
  surface3D: true,
  surfaceWireframe3D: true,
  contour: true,
  contourWireframe: true,
  comboBarLine: true,
  comboBarLinePrimary: true,
  comboBarLineSecondary: true,
  comboAreaColumn: true,
  pie3D: true,
  bar3D: true,
  bar3DStacked: true,
  bar3DPercentStacked: true,
  bar3DStandard: true,
  line3D: true,
  area3D: true,
  area3DStacked: true,
  area3DPercentStacked: true,
  waterfall: true,
  funnel: true,
  treemap: true,
  sunburst: true,
  boxWhisker: true,
  histogram: true,
  pareto: true,
}
const chartKind = oneOf(Object.keys(CHART_KINDS))
const series = list(object({ name: text, values: list(number()) }), 1)
const perIndex = (shape: FieldShape) => map('^\\d+$', shape)
const chart: Every<Parameters<typeof editChartElement>[3]> = {
  kind: chartKind,
  barDir: oneOf(['col', 'bar']),
  categories: list(text),
  series,
  title: text,
  colorScheme: list(color, 1),
  legendPos: oneOf(['b', 't', 'r', 'l', 'none']),
  dataLabels: flag,
  dataLabelSpec: object(
    { on: oneOf(['all', 'lastSeries', 'lastPoint']) },
    {
      value: flag,
      seriesName: flag,
      categoryName: flag,
      percent: flag,
      pos: oneOf(['inEnd', 'ctr', 'r']),
    },
  ),
  valAxisTickOut: flag,
  catAxisTickOut: flag,
  catAxisHidden: flag,
  catAxisLineHidden: flag,
  dropLines: flag,
  hiLowLines: flag,
  gridlines: flag,
  minorGridlines: flag,
  catGridlines: flag,
  catMinorGridlines: flag,
  dataTable: flag,
  catAxisTitle: text,
  valAxisTitle: text,
  gapWidthPct: number(0, 500),
  overlapPct: number(-100, 100),
  valAxisHidden: flag,
  holeSizePct: number(1, 90),
  switchRowCol: flag,
  pointColors: perIndex(perIndex(orNull(color))),
  seriesColors: perIndex(color),
  seriesShapes: perIndex(
    oneOf(['box', 'cylinder', 'cone', 'coneToMax', 'pyramid', 'pyramidToMax']),
  ),
}

const animation: Every<
  Omit<SlideAnimation, 'spid' | 'triggerSpid' | 'mediaKind' | 'preset' | 'presetXml'>
> &
  Fields = {
  sourceId: place('element', { group: 'groupId' }),
  groupId: place('group'),
  triggerId: place('element', { group: 'triggerGroupId' }),
  triggerGroupId: place('group'),
  effect: oneOf(ANIM_EFFECTS),
  trigger: oneOf(ANIM_TRIGGERS),
  durationMs: milliseconds,
  delayMs: milliseconds,
  motionPath: word,
  pathPreset: integer(0),
  pathLocked: flag,
  paragraph: integer(0),
  direction: oneOf(ANIM_DIRECTIONS),
  variant: word,
}
const { sourceId, effect, trigger, durationMs, delayMs, ...animationLook } = animation
const animationClass = oneOf(['entrance', 'emphasis', 'exit', 'path', 'motion', 'media'])

const headerFooter: Every<HeaderFooterOptions> = {
  footer: orNull(text),
  slideNum: flag,
  date: orNull(text),
  dateAuto: flag,
}
const guide: Every<Pick<DeckGuide, 'inner' | 'userDrawn'>> = { inner: text, userDrawn: flag }

const node = place('item')
const id = place('item')
const MOST_LEVELS = 5
const nested = (levels: number): FieldShape =>
  object({ text }, levels > 1 ? { children: list(nested(levels - 1)) } : {})
const items = list(either(text, nested(MOST_LEVELS)), 1)
const file = { bytes, ext: extension }
const landed = either(
  object({ bytes }, { ext: extension }),
  object({ mediaPath: like('^ppt/media/[^/]+$') }),
)
const layout = either(integer(0), word)

const NEW_LINES = ['line', 'lineArrow', 'lineArrowDouble', 'lineBent', 'lineCurved']
const NEW_SHAPES = [...new Set(['textbox', ...PRESET_SHAPE_TYPES, ...NEW_LINES])]

type Target = 'deck' | 'slide' | 'element' | 'member'
type Making =
  'slide' | 'element' | 'line' | 'animation' | 'section' | 'item' | 'comment' | 'document'
export type EditRule = Rule & {
  on: Target
  creates?: Making
  /** GenOffice changes the file under what it has read of it, so that has to be read again. */
  readAgain?: true
}
type More = Partial<Pick<EditRule, 'creates' | 'deletes' | 'problem' | 'readAgain' | 'limits'>>

function rule(on: Target, required: Fields, optional: Fields = {}, more: More = {}): EditRule {
  const target: Fields =
    on === 'slide'
      ? { target: object({ slide }) }
      : on === 'deck'
        ? {}
        : { target: object({ slide, el: element }) }
  return {
    on,
    shape: object(
      { op: text, ...target, ...required },
      {
        ...(on === 'member' && { group: place('group') }),
        ...optional,
        ...(more.creates && { as: word }),
      },
    ),
    ...more,
  }
}
const runsOf = ({ paragraphs = [] }: Edit) =>
  (paragraphs as { runs: Record<string, unknown>[] }[]).flatMap(({ runs }) => runs)

function wrongText({ paragraphs }: Edit): string | false | undefined {
  type Given = Record<string, unknown> & { runs: Record<string, unknown>[] }
  for (const paragraph of paragraphs as Given[]) {
    const problem = wrongBullet(paragraph)
    if (problem) return problem
    for (const run of paragraph.runs) {
      const problem =
        onlyWith(run, ['underlineStyle'], run.underline, '"underline": true') ||
        (!!run.underlineColor &&
          onlyWith(run, ['underlineColor'], run.underline, '"underline": true')) ||
        onlyWith(run, ['strikeStyle'], run.strike, '"strike": true') ||
        onlyWith(run, ['fieldId'], run.field, '"field"') ||
        onlyWith(run, ['equationXml'], !run.equation, 'a run without "equation"')
      if (problem) return problem
    }
  }
}
const wrongBullet = (given: Readonly<Record<string, unknown>>) =>
  onlyWith(given, ['bulletChar', 'bulletFont'], given.bullet === 'char', '"bullet": "char"') ||
  onlyWith(given, ['numType', 'startAt'], given.bullet === 'number', '"bullet": "number"') ||
  onlyWith(given, ['bulletImage'], given.bullet === 'blip', '"bullet": "blip"')

function wrongSeries({ series, categories }: Edit): string | false {
  const amount = (categories as unknown[] | undefined)?.length
  const longer = (series as { name: string; values: unknown[] }[] | undefined)?.find(
    ({ values }) => values.length !== amount,
  )
  return (
    amount !== undefined &&
    !!longer &&
    `the series ${written(longer.name)} has ${longer.values.length} values for ${amount} categories.`
  )
}

const FIELDS_OF_A_BACKGROUND: Readonly<Record<string, string>> = {
  color: 'solid',
  from: 'gradient',
  to: 'gradient',
  angleDeg: 'gradient',
  radial: 'gradient',
  source: 'image',
  tile: 'image',
  hidden: 'graphics',
}
const wrongBackground = (edit: Edit) =>
  Object.entries(FIELDS_OF_A_BACKGROUND)
    .map(([field, kind]) => onlyWith(edit, [field], edit.kind === kind, `"kind": "${kind}"`))
    .find(Boolean)

const DIRECTED = ['flyIn', 'flyOut', 'wipe', 'wipeOut']
function wrongAnimation({ items }: Edit): string | false | undefined {
  for (const item of items as Record<string, unknown>[]) {
    const effect = String(item.effect)
    const options = animOptionSections(effect).flatMap(({ choices }) => choices)
    const chosen = typeof item.variant === 'string' ? item.variant.split('+') : []
    const unknown = chosen.find((each) => !options.includes(each))
    const problem =
      onlyWith(
        item,
        ['direction'],
        DIRECTED.includes(effect),
        `the effects ${DIRECTED.join(', ')}`,
      ) ||
      onlyWith(
        item,
        ['motionPath', 'pathPreset', 'pathLocked'],
        effect === 'motionPath',
        'the effect motionPath',
      ) ||
      (unknown !== undefined &&
        `"variant" of ${effect} must be one of ${options.join(', ') || 'none'}, and is ${written(unknown)}.`)
    if (problem) return problem
  }
}
function wrongVariant({ kind, variant }: Edit): string | undefined {
  const choices = transitionVariantsOf(kind as SlideTransitionKind)
  if (variant === undefined || choices.some((each) => each === variant)) return
  return `"variant" of ${kind} must be one of ${choices.join(', ') || 'none'}, and is ${written(variant)}.`
}
export const APPEND = 'append_document'
const APPEND_LIMITS = [
  'Refused, when the second file holds it: macros; a font that both files carry in different files, when neither has the letters of both or they cannot be read; a file that is not a PowerPoint file, or that is saved as Strict Open XML. Refused as well when the first file is Strict Open XML, or has its list of comment authors or table styles under an unusual name.',
  'The first file has these once, so the ones of the second are left out: settings of the show, the view and printing, the master of the handout and of the notes, and the properties of the file.',
  'Slides of another size are made larger or smaller evenly and centred, so the sides stay empty and what hung over the edge of a slide can show there.',
  'A name of a custom show that is taken gets a number. When one of the files has sections, the slides outside of them get the section "Default Section".',
].join(' ')

const makes = (creates: Making): More => ({ creates })
const members = list(place('element'), 1)
const several = list(place('element'), 2)
const at = { offset: box }
const TEXT_IS_COUNTED_NOW =
  'srcPara and srcRun count the text as the edits before this one left it.'
const CHART_IS_BUILT_AGAIN =
  'GenOffice writes the chart again from the data it reads. Formatting it does not know, such as the look of an axis or the format of a number, is not kept. A field for a part that the type of the chart does not have, such as the hole of a column chart, changes nothing.'

export const EDITS: Readonly<Record<string, EditRule>> = {
  setText: rule('member', { paragraphs }, {}, { limits: TEXT_IS_COUNTED_NOW, problem: wrongText }),
  setFont: rule('member', { font: object({}, font) }, { cells, node }),
  setParagraphFormat: rule('member', { format: object({}, format) }, { cells }),
  insertEquation: rule(
    'slide',
    { target: object({ slide }, { el: element }), latex: word },
    { position: oneOf(['start', 'end']), box },
    makes('element'),
  ),

  deleteElement: rule(
    'member',
    { target: object({ slide }, { el: element }) },
    { els: members },
    {
      deletes: always,
      problem: ({ target, els, group }) => {
        const { el } = target as { el?: unknown }
        const named = (els as unknown[] | undefined)?.map(written)
        return (
          onlyWith({ els }, ['els'], group !== undefined, '"group", the group that they are in') ||
          ((named ? el !== undefined && !named.includes(written(el)) : el === undefined) &&
            'name the element in "target.el", or members of a group in "els".')
        )
      },
    },
  ),
  setFill: rule(
    'member',
    { fill },
    { node },
    {
      deletes: ({ fill }) => fill === 'none',
      limits: 'A shape that one can see through stays so when it gets a color as #RRGGBB.',
    },
  ),
  setStroke: rule(
    'member',
    {
      stroke: orNull(object({ color: colorOrAlpha, widthEmu }, strokeLook)),
    },
    { node },
  ),
  setTransform: rule(
    'member',
    {},
    { box, absBox: box, rotDeg: number(), resizeTableGrid: flag },
    { problem: (edit) => both(edit, 'box', 'absBox') },
  ),
  setConnectorEndpoints: rule(
    'element',
    { p1: object({ x: length, y: length }), p2: object({ x: length, y: length }) },
    {
      start: orNull(object({ targetId: element, idx: integer(0) })),
      end: orNull(object({ targetId: element, idx: integer(0) })),
    },
  ),
  rerouteConnectors: rule('member', {}),
  flipElements: rule(
    'slide',
    { els: members, axis: oneOf(['h', 'v']) },
    {},
    { limits: 'It does not flip a member of a group: GenOffice does not write that.' },
  ),
  setPictureSrcRect: rule(
    'member',
    {
      srcRect: orNull(
        object({}, { l: number(-10, 1), t: number(-10, 1), r: number(-10, 1), b: number(-10, 1) }),
      ),
    },
    { box, frame: object({ l: number(), t: number(), w: number(0), h: number(0) }) },
  ),
  setRedaction: rule('element', { label: orNull(word) }),
  setPictureOpacity: rule('element', { opacity: number(0, 1) }),
  reorderElement: rule(
    'member',
    {},
    {
      dir: oneOf(['front', 'back', 'forward', 'backward']),
      to: integer(0),
    },
    {
      problem: (edit) =>
        both(edit, 'dir', 'to') || onlyWith(edit, ['to'], edit.group, 'a member of a "group"'),
    },
  ),
  setElementName: rule('member', { name: word }),
  setElementHidden: rule('member', { hidden: flag }),
  setElementLocked: rule('member', { locked: flag }),
  setElementAspectLock: rule('element', { locked: flag }),
  setElementAltText: rule('element', { text }),
  formatPicture: rule(
    'member',
    { target: object({ slide }, { el: element }), patch: object({}, picture) },
    {
      targets: list(
        object(
          { el: place('element', { group: 'group' }) },
          { group: place('group'), baked: image, imageEffects },
        ),
        1,
      ),
    },
    {
      problem: ({ target, targets }) =>
        ((target as { el?: unknown }).el === undefined) === (targets === undefined) &&
        'pass "target.el" for one picture or "targets" for several.',
    },
  ),
  groupElements: rule('slide', { els: several }, {}, makes('element')),
  ungroupElement: rule('element', {}),
  setShapeGeometry: rule('member', { prst: oneOf(PRESET_SHAPE_TYPES) }),
  setShapeAdjust: rule('member', { adjust: adjustments }),
  setShapeCustomGeometry: rule('member', {
    path: object({
      w: number(0),
      h: number(0),
      cmds: list(object({ op: oneOf(['M', 'L', 'C', 'Q', 'Z']) }, { pts: list(number()) }), 1),
    }),
  }),
  mergeShapes: rule(
    'slide',
    { ids: several, mode: oneOf(['union', 'combine', 'fragment', 'intersect', 'subtract']) },
    {},
    {
      limits:
        'The first of `ids` becomes the result and keeps its place, and the others are deleted. A picture or chart is refused as one of the others. Other pieces of "fragment" cannot be named.',
    },
  ),
  setTextAnchor: rule('member', { anchor: oneOf(['top', 'middle', 'bottom']) }),
  setTextBodyProps: rule('member', { props: object({}, textBody) }),
  setEffects: rule('member', { effects: object({}, effects) }),
  setLink: rule('element', { link }),
  setAction: rule('member', {}, { click: action, hover: action }),
  alignElements: rule(
    'slide',
    { els: members, mode: oneOf(['left', 'centerH', 'right', 'top', 'centerV', 'bottom']) },
    { to: oneOf(['selection', 'slide']) },
  ),
  distributeElements: rule(
    'slide',
    { els: members, axis: oneOf(['horizontal', 'vertical']) },
    { to: oneOf(['selection', 'slide']) },
  ),
  setImageFill: rule('member', { source: landed }, { tile: flag }),

  addElement: rule(
    'slide',
    { ...at, kind: oneOf(NEW_SHAPES) },
    {
      paragraphs: newParagraphs,
      fill: colorOrAlpha,
      stroke: object({ color, widthEmu }),
      adjustments,
      bodyPr: object({}, newTextBody),
    },
    {
      creates: 'element',
      problem: (edit) =>
        onlyWith(
          edit,
          ['paragraphs', 'fill', 'bodyPr'],
          !NEW_LINES.includes(edit.kind as string),
          'a shape, not with a line',
        ) ||
        (runsOf(edit).some(({ fontFamily, eaFont }) => fontFamily && eaFont) &&
          'pass "fontFamily" or "eaFont" for a run, not both. setText takes both.'),
      limits:
        'Text here takes fewer fields than setText. Name the shape with "as", and use setText.',
    },
  ),
  addConnector: rule(
    'slide',
    { from: element, to: element },
    {
      kind: oneOf(['straight', 'elbow', 'curved']),
      fromSide: oneOf(['top', 'left', 'bottom', 'right']),
      toSide: oneOf(['top', 'left', 'bottom', 'right']),
      arrow: oneOf(['none', 'end', 'both']),
      line: object({}, { color, widthPt: number(0), widthEmu, dash: oneOf(CONNECTOR_DASHES) }),
    },
    makes('element'),
  ),
  addPicture: rule(
    'slide',
    { ...at, bytes },
    { ext: extension, name: text, descr: text },
    makes('element'),
  ),
  replacePicture: rule(
    'member',
    { target: object({ slide }, { el: element }), bytes },
    {
      ext: extension,
      background: flag,
      fill: flag,
      tileScale: object({ x: number(0), y: number(0) }),
      layerBytes: bytes,
      layerExt: extension,
      keepSrcRect: flag,
      keepEffects: flag,
    },
    {
      problem: (edit) =>
        onlyWith(edit, ['tileScale'], edit.background || edit.fill, '"background" or "fill"') ||
        onlyWith(edit, ['layerExt'], edit.layerBytes, '"layerBytes"'),
    },
  ),
  addTable: rule(
    'slide',
    { ...at, rows: integer(1, 75), cols: integer(1, 75) },
    {
      colWidthsEmu: list(size),
      rowHeightsEmu: list(size),
      cellProps: list(
        list(
          object(
            {},
            {
              gridSpan: integer(1),
              rowSpan: integer(1),
              hMerge: flag,
              vMerge: flag,
              anchor: oneOf(['t', 'ctr', 'b']),
            },
          ),
        ),
      ),
    },
    makes('element'),
  ),
  addChart: rule(
    'slide',
    { ...at, kind: chartKind, categories: list(text), series },
    {
      title: text,
      barDir: oneOf(['col', 'bar']),
      colorScheme: list(color, 1),
      holeSizePct: number(1, 90),
      gridlines: flag,
      gapWidthPct: number(0, 500),
      overlapPct: number(-100, 100),
      catAxisTickOut: flag,
    },
    {
      creates: 'element',
      problem: (edit) =>
        wrongSeries(edit) ||
        onlyWith(edit, ['holeSizePct'], edit.kind === 'doughnut', '"kind": "doughnut"'),
    },
  ),
  addSmartArt: rule('slide', { ...at, layout: preset, items }, { real: flag }, makes('element')),
  convertToSmartArt: rule('element', { layout: preset }, { real: flag }, makes('element')),
  setSmartArtItems: rule('element', { items }),
  addMedia: rule(
    'slide',
    { ...at, kind: oneOf(['video', 'audio']), bytes },
    { ext: extension, name: text, poster: object({ bytes }, { ext: extension }) },
    makes('element'),
  ),
  addOleObject: rule(
    'slide',
    { ...at, ...file, icon: bytes },
    { content: object({ cx: size, cy: size }) },
    makes('element'),
  ),
  setOleObjectData: rule(
    'member',
    { bytes },
    {
      preview: object({ png: bytes, cx: size, cy: size }),
    },
  ),
  addNarration: rule(
    'slide',
    { ...file, durationMs: milliseconds },
    {},
    {
      creates: 'element',
      deletes: always,
      limits:
        'It takes the place of a narration that is there. GenOffice asks for `durationMs` and does not write it.',
    },
  ),
  clearNarration: rule('slide', {}, {}, { deletes: always }),
  addModel3d: rule(
    'slide',
    { ...at, ...file },
    { name: text, poster: object({ bytes: { type: 'bytes' }, ext: extension }) },
    makes('element'),
  ),
  setModel3dView: rule(
    'element',
    { ax: number(), ay: number(), az: number() },
    { poster: bytes, posterExt: extension },
  ),
  addInk: rule(
    'slide',
    { picture: bytes },
    {
      ...inkStroke(),
      strokes: list(object({}, inkStroke()), 1),
    },
    makes('element'),
  ),

  editSmartArtNode: rule(
    'element',
    {
      action: oneOf(
        'setText addAfter addBefore addAbove addBelow addBullet addAssistant promote demote moveBefore moveAfter delete'.split(
          ' ',
        ),
      ),
    },
    { node, id, text, keepChildren: flag },
    {
      creates: 'item',
      deletes: ({ action }) => action === 'delete',
      problem: (edit) =>
        onlyWith(edit, ['keepChildren'], edit.action === 'delete', '"action": "delete"'),
    },
  ),
  setSmartArtBranch: rule(
    'element',
    { branch: oneOf(['standard', 'both', 'leftHanging', 'rightHanging']) },
    { node, id },
  ),
  setSmartArtLayout: rule('element', { layout: preset }),
  setSmartArtDirection: rule('element', { rtl: flag }),
  setSmartArtColors: rule(
    'element',
    {},
    {
      colors: word,
      accent: integer(1, 6),
      recolorPictures: flag,
    },
  ),
  setSmartArtStyle: rule('element', { style: word }),
  resetSmartArt: rule('element', {}),
  convertSmartArt: rule('element', { to: oneOf(['shapes', 'text']) }, {}, makes('element')),
  setSmartArtPicture: rule(
    'element',
    {},
    { node, id, bytes, ext: extension, remove: oneOf([true]) },
    { deletes: ({ remove }) => remove === true },
  ),

  setTableCell: rule(
    'element',
    { row, col, paragraphs },
    {},
    {
      limits: TEXT_IS_COUNTED_NOW,
      problem: (edit) =>
        wrongText(edit) ||
        ((edit.paragraphs as { bullet?: unknown }[]).some(({ bullet }) => bullet === 'blip') &&
          'GenOffice writes no pictures as bullets in a table.'),
    },
  ),
  tableMerge: rule(
    'element',
    { kind: oneOf(['merge-right', 'merge-down', 'merge-range', 'split']), row, col },
    { row2: row, col2: col, cols: integer(1), rows: integer(1), cells },
    {
      problem: (edit) =>
        onlyWith(edit, ['cols', 'rows', 'cells'], edit.kind === 'split', '"kind": "split"') ||
        onlyWith(edit, ['row2', 'col2'], edit.kind === 'merge-range', '"kind": "merge-range"'),
    },
  ),
  tableStructure: rule(
    'element',
    {
      kind: oneOf(['insert-row', 'delete-row', 'insert-col', 'delete-col']),
      index: place('line'),
    },
    { before: flag, count: integer(1, 1_000) },
    { creates: 'line', deletes: ({ kind }) => String(kind).startsWith('delete') },
  ),
  setTableRowHeight: rule('element', { row, hEmu: size }),
  setTableColWidth: rule('element', { col, wEmu: size }),
  setTableCellAnchor: rule(
    'element',
    { row, col, anchor: oneOf(['top', 'middle', 'bottom']) },
    { centered: flag },
  ),
  setTableCellTextDirection: rule('element', { cells, vert: oneOf(VERTICAL) }),
  setTableCellMargins: rule('element', {
    cells,
    margins: orNull(object({}, { l: number(0), r: number(0), t: number(0), b: number(0) })),
  }),
  setTableStyle: rule(
    'element',
    {},
    {
      styleName: word,
      styleId: word,
      ...Object.fromEntries(
        [
          'firstRow',
          'lastRow',
          'firstCol',
          'lastCol',
          'bandRow',
          'bandCol',
          'rtl',
          'keepFormatting',
        ].map((name) => [name, flag]),
      ),
      shadingColor: either(color, oneOf(['none'])),
      borderColor: color,
      borderWidthPt: number(0.01, 1_584),
      borderPreset: oneOf(['all', 'none']),
      cells,
    },
    {
      readAgain: true,
      problem: (edit) =>
        both(edit, 'styleName', 'styleId') ||
        onlyWith(
          edit,
          ['borderColor', 'borderWidthPt'],
          edit.borderPreset === 'all',
          '"borderPreset": "all"',
        ),
    },
  ),
  setChart: rule(
    'member',
    { patch: object({}, chart) },
    {},
    {
      readAgain: true,
      limits: CHART_IS_BUILT_AGAIN,
      problem: ({ patch }) => wrongSeries(patch as Edit),
    },
  ),

  deleteSlide: rule('slide', {}, {}, { deletes: always }),
  duplicateSlide: rule('slide', {}, { clearText: flag }, makes('slide')),
  addBlankSlide: rule('slide', {}, {}, makes('slide')),
  addSlideWithLayout: rule(
    'deck',
    {},
    {
      target: object({ slide }),
      layout,
      layoutPath: word,
    },
    { creates: 'slide', problem: (edit) => both(edit, 'layout', 'layoutPath') },
  ),
  moveSlide: rule('slide', { to: slide }),
  setSlideLayout: rule(
    'slide',
    {},
    { layout, layoutPath: word },
    { problem: (edit) => both(edit, 'layout', 'layoutPath') },
  ),
  setBackground: rule(
    'slide',
    { kind: oneOf(['solid', 'gradient', 'image', 'reset', 'graphics']) },
    {
      color: colorOrAlpha,
      from: colorOrAlpha,
      to: colorOrAlpha,
      angleDeg: number(),
      radial: flag,
      source: landed,
      tile: flag,
      hidden: flag,
    },
    { deletes: ({ kind }) => kind === 'reset', problem: wrongBackground },
  ),
  setHidden: rule('slide', { hidden: flag }),
  setTransition: rule(
    'slide',
    { kind: oneOf(TRANSITION_KINDS) },
    { variant: word },
    { problem: wrongVariant, limits: 'variant is one of the choices that the kind has.' },
  ),
  copyTransition: rule('slide', { from: slide }),
  setTransitionOptions: rule(
    'slide',
    {},
    {
      durationMs: milliseconds,
      variant: word,
      advanceOnClick: flag,
    },
  ),
  setTransitionSound: rule(
    'slide',
    {},
    {
      sound: either(sound, oneOf(['none', 'stop'])),
      loop: flag,
    },
    {
      problem: (edit) => both(edit, 'sound', 'loop'),
      limits: 'loop is for the sound that is there already, so it takes an edit of its own.',
    },
  ),
  setAdvanceTime: rule('slide', { ms: orNull(milliseconds) }),
  setAnimations: rule(
    'slide',
    {
      items: list(
        object({ sourceId: sourceId!, effect, trigger, durationMs, delayMs }, animationLook),
      ),
    },
    {},
    { problem: wrongAnimation },
  ),
  addAnimation: rule(
    'member',
    {},
    {
      effect: word,
      kind: animationClass,
      trigger: word,
      duration: milliseconds,
      durationMs: milliseconds,
      delay: milliseconds,
      delayMs: milliseconds,
      direction: oneOf(ANIM_DIRECTIONS),
      variant: orNull(word),
      paragraph: integer(0),
      motionPath: word,
      presetXml: word,
      after: place('animation'),
    },
    {
      creates: 'animation',
      limits: 'paragraph counts the text as the edits before this one left it.',
    },
  ),
  removeAnimation: rule(
    'slide',
    { target: object({ slide }, { el: element }) },
    { seq: place('animation'), group: place('group') },
    {
      problem: ({ seq, target }) =>
        seq !== undefined &&
        (target as { el?: unknown }).el !== undefined &&
        'pass "seq" for one animation or "target.el" for all of an element, not both.',
    },
  ),
  reorderAnimation: rule('slide', { seq: place('animation'), to: place('animation') }),
  setNotes: rule('slide', { text }, {}, { deletes: ({ text }) => !(text as string).trim() }),
  addComment: rule('slide', { text: word, author: word }, {}, makes('comment')),
  deleteComment: rule(
    'slide',
    { authorId: place('comment'), idx: place('comment') },
    {},
    { deletes: always },
  ),

  [APPEND]: rule('deck', { bytes }, {}, { creates: 'document', limits: APPEND_LIMITS }),
  setSlideSize: rule('deck', { cx: slideSide, cy: slideSide }),
  findReplace: rule(
    'deck',
    { find: like('[\\s\\S]'), replace: text },
    {
      matchCase: flag,
      firstOnly: flag,
      slideIndex: slide,
      elementId: place('element', { slide: 'slideIndex' }),
    },
  ),
  applyHeaderFooter: rule('deck', { settings: object({}, headerFooter) }),
  setSections: rule('deck', {
    sections: list(object({ id: word, name: word, slideIndices: list(slide) })),
  }),
  addSection: rule('deck', { atSlideIndex: slide, name: word }, {}, makes('section')),
  renameSection: rule('deck', { id: place('section'), name: word }),
  removeSection: rule('deck', { id: place('section') }),
  moveSection: rule('deck', { id: place('section'), dir: oneOf(['up', 'down']) }),
  applyTheme: rule(
    'deck',
    {
      name: word,
      colors: object({}, Object.fromEntries(THEME_SLOTS.map((slot) => [slot, color]))),
    },
    { majorFont: word, minorFont: word },
  ),
  replaceFont: rule('deck', { from: word, to: word }),
  setThemeColors: rule('deck', {
    name: word,
    colors: object(Object.fromEntries(THEME_SLOTS.map((slot) => [slot, color]))),
  }),
  setShowSetup: rule('deck', {
    setup: object(
      { loop: flag, showNarration: flag, showAnimation: flag, useTimings: flag },
      {
        range: orNull(object({ start: place('slideNumber'), end: place('slideNumber') })),
        customShow: orNull(integer(0)),
        type: oneOf(['speaker', 'window', 'kiosk']),
      },
    ),
  }),
  setProperties: rule(
    'deck',
    {},
    {
      core: map('', orNull(text)),
      app: map('', orNull(text)),
      custom: map('', orNull(either(text, number(), flag))),
      customKinds: map('', oneOf(['text', 'number', 'bool', 'date'])),
    },
  ),
  setReadOnlyRecommended: rule('deck', { on: flag }),
  setViewSettings: rule(
    'deck',
    {},
    {
      snapToGrid: flag,
      gridSpacing: number(1),
      guides: list(object({ orient: oneOf(['horz', 'vert']), pos: number() }, guide)),
    },
  ),
  setMasterPlaceholder: rule('deck', {
    master: oneOf(['notes', 'handout']),
    placeholder: oneOf(['hdr', 'dt', 'sldImg', 'body', 'ftr', 'sldNum']),
    visible: flag,
  }),
  applyPageHeaderFooter: rule('deck', {
    settings: object(
      { pageNumber: flag },
      { header: orNull(text), footer: orNull(text), date: orNull(text), dateAuto: flag },
    ),
  }),
  setHandoutSetup: rule('deck', { orientation: oneOf(['portrait', 'landscape']) }),
  setCustomShows: rule('deck', {
    shows: list(object({ id: integer(0), name: word, slideIndexes: list(slide) })),
  }),
}

function inkStroke(): Fields {
  return {
    points: list(number(), 2),
    color: like('^[0-9A-Fa-f]{6}$'),
    tool: oneOf(['pen', 'highlighter']),
    brush: object({ width: number(0), height: number(0) }),
    timeOffset: number(),
  }
}

export const NOT_SUPPORTED: Readonly<Record<string, string>> = {
  pasteElements: 'It takes what the editor copied, which has no form that is described.',
  pasteSlide: 'It takes what the editor copied, which has no form that is described.',
  insertSlidePptx: 'It takes a slide that GenOffice has read out of another file.',
  setPartGuides: 'Masters and layouts are not supported: reading does not give their places.',
}

export const ruleOf = (edit: Edit) => own(EDITS, edit?.op)

export function whyNotSupported(edit: Edit): string | undefined {
  if (!ruleOf(edit))
    return `"${edit?.op}" is not supported in a PowerPoint file. ${own(NOT_SUPPORTED, edit?.op) ?? 'GenOffice has no such edit.'}`
  const { part } = (edit.target ?? {}) as { part?: unknown }
  if (part !== undefined)
    return 'Masters and layouts are not supported: reading does not give their places.'
}

const APPEND_USAGE =
  '`{bytes}` — puts the slides of another PowerPoint file after the last one, with their look, notes, comments and media. Name it with "as", and a slide of it is {"created": name, "slide": place in that file}.'

export const deckEdits = () =>
  possibleEdits([...opNames(), APPEND], EDITS, NOT_SUPPORTED, (op) =>
    op === APPEND ? APPEND_USAGE : (opUsage(op) ?? ''),
  )
