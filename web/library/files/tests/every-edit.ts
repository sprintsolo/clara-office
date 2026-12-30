import type { DeckContent, Edit } from '../contract'
import { sample } from './library'

export const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const wav = Buffer.from(
  'RIFF$\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\0\0\0\0',
  'latin1',
).toString('base64')
const sound = { name: 'click.wav', wavBase64: wav }

const slide = { slide: 0 }
const named = (created: string) => ({ slide: 0, el: { created } })
const box = { x: 914400, y: 914400, cx: 1828800, cy: 914400 }
const beside = { ...box, x: 3657600 }
const words = (text: string) => [{ runs: [{ text }] }]
const COLORS = Object.fromEntries(
  'dk1 lt1 dk2 lt2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'
    .split(' ')
    .map((slot, index) => [slot, `#1${index.toString(16)}2030`]),
)

const shape: Edit = {
  op: 'addElement',
  target: slide,
  kind: 'rect',
  offset: box,
  fill: '#336699',
  paragraphs: [{ runs: [{ text: 'One' }] }, { runs: [{ text: 'Two' }] }],
  as: 'shape',
}
const second: Edit = { ...shape, offset: beside, as: 'second' }
const third: Edit = { ...shape, offset: { ...box, x: 6858000, y: 1828800 }, as: 'third' }
const picture: Edit = { op: 'addPicture', target: slide, offset: box, bytes: PIXEL, as: 'picture' }
const group: Edit = {
  op: 'groupElements',
  target: slide,
  els: [{ created: 'shape' }, { created: 'second' }],
  as: 'group',
}
const table: Edit = {
  op: 'addTable',
  target: slide,
  rows: 3,
  cols: 3,
  offset: { ...box, cx: 5486400, cy: 1371600 },
  as: 'table',
}
const chart: Edit = {
  op: 'addChart',
  target: slide,
  kind: 'bar',
  categories: ['A', 'B'],
  series: [{ name: 'S', values: [1, 2] }],
  offset: box,
  as: 'chart',
}
const diagram: Edit = {
  op: 'addSmartArt',
  target: slide,
  layout: 'process',
  items: [{ text: 'First' }, { text: 'Second' }, { text: 'Third' }],
  offset: { ...box, cx: 7315200, cy: 1828800 },
  real: true,
  as: 'diagram',
}
const chartOf = {
  ...diagram,
  layout: 'hierarchy',
  items: [{ text: 'A', children: [{ text: 'B' }] }],
}
const pictures = { ...diagram, layout: 'verticalPictureAccentList' }
const connector: Edit = {
  op: 'addConnector',
  target: slide,
  from: { created: 'shape' },
  to: { created: 'second' },
  as: 'line',
}
const fade: Edit = { op: 'addAnimation', target: named('shape'), effect: 'fade', as: 'fade' }
const spin: Edit = { op: 'addAnimation', target: named('shape'), effect: 'spin', as: 'spin' }
const section: Edit = { op: 'addSection', atSlideIndex: 0, name: 'Start', as: 'section' }
const later: Edit = { op: 'addSection', atSlideIndex: 1, name: 'Later', as: 'later' }
const comment: Edit = {
  op: 'addComment',
  target: slide,
  text: 'Look',
  author: 'Ann',
  as: 'comment',
}
const theComment = { authorId: { created: 'comment' }, idx: { created: 'comment' } }
const narration: Edit = {
  op: 'addNarration',
  target: slide,
  bytes: wav,
  ext: 'wav',
  durationMs: 900,
}
const document: Edit = {
  op: 'addOleObject',
  target: slide,
  offset: box,
  bytes: 'UEsDBAoAAAAAAAAAAAA=',
  ext: 'docx',
  icon: PIXEL,
  as: 'document',
}
const model: Edit = {
  op: 'addModel3d',
  target: slide,
  offset: box,
  bytes: 'Z2xURgIAAAAMAAAA',
  ext: 'glb',
  poster: { bytes: Buffer.from(PIXEL.split(',')[1]!, 'base64'), ext: 'png' },
  as: 'model',
}

export const LISTS: Record<string, Edit[]> = {
  append_document: [
    { op: 'append_document', bytes: sample('plan.pptx').toString('base64'), as: 'more' },
    {
      op: 'setText',
      target: { slide: { created: 'more', slide: 0 }, el: 'e_2' },
      paragraphs: words('New'),
    },
  ],
  setText: [shape, { op: 'setText', target: named('shape'), paragraphs: words('New') }],
  setFont: [
    shape,
    {
      op: 'setFont',
      target: named('shape'),
      font: { bold: true, fontSizePt: 30, color: '#AA0000' },
    },
  ],
  setParagraphFormat: [
    shape,
    {
      op: 'setParagraphFormat',
      target: named('shape'),
      format: { align: 'right', bullet: 'number' },
    },
  ],
  insertEquation: [{ op: 'insertEquation', target: slide, latex: 'E = mc^2', box, as: 'equation' }],
  deleteElement: [shape, { op: 'deleteElement', target: named('shape') }],
  setFill: [
    shape,
    { op: 'setFill', target: named('shape'), fill: { scheme: 'accent2', lumMod: 60000 } },
  ],
  setStroke: [
    shape,
    {
      op: 'setStroke',
      target: named('shape'),
      stroke: { color: '#112233', widthEmu: '2pt', dash: 'dash' },
    },
  ],
  setTransform: [
    shape,
    { op: 'setTransform', target: named('shape'), box: { ...box, x: '3cm' }, rotDeg: 15 },
  ],
  setConnectorEndpoints: [
    shape,
    second,
    third,
    connector,
    {
      op: 'setConnectorEndpoints',
      target: named('line'),
      p1: { x: 914400, y: 914400 },
      p2: { x: 7772400, y: 1828800 },
      end: { targetId: { created: 'third' }, idx: 0 },
    },
  ],
  rerouteConnectors: [
    shape,
    second,
    { ...connector, fromSide: 'left', toSide: 'right' },
    { op: 'rerouteConnectors', target: named('line') },
  ],
  flipElements: [
    shape,
    { op: 'flipElements', target: slide, els: [{ created: 'shape' }], axis: 'h' },
  ],
  setPictureSrcRect: [
    picture,
    { op: 'setPictureSrcRect', target: named('picture'), srcRect: { l: 0.1, t: 0, r: 0.2, b: 0 } },
  ],
  setRedaction: [picture, { op: 'setRedaction', target: named('picture'), label: 'Photo' }],
  setPictureOpacity: [picture, { op: 'setPictureOpacity', target: named('picture'), opacity: 0.5 }],
  reorderElement: [shape, { op: 'reorderElement', target: named('shape'), dir: 'back' }],
  setElementName: [shape, { op: 'setElementName', target: named('shape'), name: 'Total' }],
  setElementHidden: [shape, { op: 'setElementHidden', target: named('shape'), hidden: true }],
  setElementLocked: [shape, { op: 'setElementLocked', target: named('shape'), locked: true }],
  setElementAspectLock: [
    shape,
    { op: 'setElementAspectLock', target: named('shape'), locked: true },
  ],
  setElementAltText: [
    picture,
    { op: 'setElementAltText', target: named('picture'), text: 'A dot' },
  ],
  formatPicture: [
    picture,
    {
      op: 'formatPicture',
      target: named('picture'),
      patch: { lum: { bright: 0.2, contrast: -0.1 }, recolor: { kind: 'sepia' } },
    },
  ],
  groupElements: [shape, second, group],
  ungroupElement: [shape, second, group, { op: 'ungroupElement', target: named('group') }],
  setShapeGeometry: [shape, { op: 'setShapeGeometry', target: named('shape'), prst: 'ellipse' }],
  setShapeAdjust: [
    { ...shape, kind: 'roundRect' },
    { op: 'setShapeAdjust', target: named('shape'), adjust: { adj: 30000 } },
  ],
  setShapeCustomGeometry: [
    shape,
    {
      op: 'setShapeCustomGeometry',
      target: named('shape'),
      path: {
        w: 100,
        h: 100,
        cmds: [
          { op: 'M', pts: [0, 0] },
          { op: 'L', pts: [100, 0] },
          { op: 'L', pts: [50, 100] },
          { op: 'Z', pts: [] },
        ],
      },
    },
  ],
  mergeShapes: [
    shape,
    { ...second, offset: { ...box, x: 1828800 } },
    {
      op: 'mergeShapes',
      target: slide,
      ids: [{ created: 'shape' }, { created: 'second' }],
      mode: 'union',
    },
  ],
  setTextAnchor: [shape, { op: 'setTextAnchor', target: named('shape'), anchor: 'bottom' }],
  setTextBodyProps: [
    shape,
    {
      op: 'setTextBodyProps',
      target: named('shape'),
      props: { autofit: 'shrink', insets: { l: '1cm' } },
    },
  ],
  setEffects: [
    shape,
    {
      op: 'setEffects',
      target: named('shape'),
      effects: {
        shadow: { color: '#00000080', blurRad: 50800, dist: 38100, dirDeg: 45 },
        bevel: { prst: 'circle' },
      },
    },
  ],
  setLink: [
    shape,
    { op: 'setLink', target: named('shape'), link: { kind: 'slide', slideIndex: 1 } },
  ],
  setAction: [
    shape,
    {
      op: 'setAction',
      target: named('shape'),
      click: { link: { kind: 'url', url: 'https://example.com/' }, sound },
    },
  ],
  alignElements: [
    shape,
    third,
    {
      op: 'alignElements',
      target: slide,
      els: [{ created: 'shape' }, { created: 'third' }],
      mode: 'top',
    },
  ],
  distributeElements: [
    shape,
    second,
    third,
    {
      op: 'distributeElements',
      target: slide,
      els: [{ created: 'shape' }, { created: 'second' }, { created: 'third' }],
      axis: 'vertical',
    },
  ],
  setImageFill: [shape, { op: 'setImageFill', target: named('shape'), source: { bytes: PIXEL } }],
  addElement: [shape],
  addConnector: [shape, second, connector],
  addPicture: [picture],
  replacePicture: [picture, { op: 'replacePicture', target: named('picture'), bytes: PIXEL }],
  addTable: [table],
  addChart: [chart],
  addSmartArt: [diagram],
  convertToSmartArt: [
    shape,
    { op: 'convertToSmartArt', target: named('shape'), layout: 'list', real: true, as: 'diagram' },
  ],
  setSmartArtItems: [
    diagram,
    { op: 'setSmartArtItems', target: named('diagram'), items: [{ text: 'A' }, { text: 'B' }] },
  ],
  addMedia: [
    {
      op: 'addMedia',
      target: slide,
      kind: 'video',
      bytes: 'AAAAGGZ0eXBtcDQy',
      ext: 'mp4',
      offset: box,
      poster: { bytes: PIXEL },
      as: 'video',
    },
  ],
  addOleObject: [document],
  setOleObjectData: [
    document,
    { op: 'setOleObjectData', target: named('document'), bytes: 'UEsDBAoAAAAAAAAAAAE=' },
  ],
  addNarration: [narration],
  clearNarration: [narration, { op: 'clearNarration', target: slide }],
  addModel3d: [model],
  setModel3dView: [model, { op: 'setModel3dView', target: named('model'), ax: 10, ay: 20, az: 0 }],
  addInk: [
    {
      op: 'addInk',
      target: slide,
      picture: PIXEL,
      color: '112233',
      points: [914400, 914400, 1828800, 1828800],
      as: 'ink',
    },
  ],
  editSmartArtNode: [
    diagram,
    {
      op: 'editSmartArtNode',
      target: named('diagram'),
      action: 'addAfter',
      node: [0],
      text: 'New',
      as: 'new',
    },
  ],
  setSmartArtBranch: [
    chartOf,
    { op: 'setSmartArtBranch', target: named('diagram'), node: [0], branch: 'leftHanging' },
  ],
  setSmartArtLayout: [
    diagram,
    { op: 'setSmartArtLayout', target: named('diagram'), layout: 'cycle' },
  ],
  setSmartArtDirection: [
    diagram,
    { op: 'setSmartArtDirection', target: named('diagram'), rtl: true },
  ],
  setSmartArtColors: [diagram, { op: 'setSmartArtColors', target: named('diagram'), accent: 3 }],
  setSmartArtStyle: [
    diagram,
    { op: 'setSmartArtStyle', target: named('diagram'), style: 'moderate' },
  ],
  resetSmartArt: [
    diagram,
    { op: 'setFill', target: named('diagram'), fill: '#FF0000' },
    { op: 'resetSmartArt', target: named('diagram') },
  ],
  convertSmartArt: [
    diagram,
    { op: 'convertSmartArt', target: named('diagram'), to: 'shapes', as: 'shapes' },
  ],
  setSmartArtPicture: [
    pictures,
    { op: 'setSmartArtPicture', target: named('diagram'), node: [0], bytes: PIXEL },
  ],
  setTableCell: [
    table,
    { op: 'setTableCell', target: named('table'), row: 1, col: 2, paragraphs: words('Cell') },
  ],
  tableMerge: [
    table,
    { op: 'tableMerge', target: named('table'), kind: 'merge-right', row: 0, col: 0 },
  ],
  tableStructure: [
    table,
    { op: 'tableStructure', target: named('table'), kind: 'insert-row', index: 0, as: 'row' },
  ],
  setTableRowHeight: [
    table,
    { op: 'setTableRowHeight', target: named('table'), row: 1, hEmu: '2cm' },
  ],
  setTableColWidth: [
    table,
    { op: 'setTableColWidth', target: named('table'), col: 1, wEmu: '5cm' },
  ],
  setTableCellAnchor: [
    table,
    { op: 'setTableCellAnchor', target: named('table'), row: 1, col: 1, anchor: 'bottom' },
  ],
  setTableCellTextDirection: [
    table,
    {
      op: 'setTableCellTextDirection',
      target: named('table'),
      cells: [{ row: 0, col: 1 }],
      vert: 'vert270',
    },
  ],
  setTableCellMargins: [
    table,
    {
      op: 'setTableCellMargins',
      target: named('table'),
      cells: [{ row: 0, col: 1 }],
      margins: { l: 1000 },
    },
  ],
  setTableStyle: [
    table,
    {
      op: 'setTableStyle',
      target: named('table'),
      shadingColor: '#DDEEFF',
      cells: [{ row: 0, col: 0 }],
    },
  ],
  setChart: [
    chart,
    {
      op: 'setChart',
      target: named('chart'),
      patch: { title: 'Sales', series: [{ name: 'T', values: [3, 4] }] },
    },
  ],
  deleteSlide: [{ op: 'deleteSlide', target: { slide: 1 } }],
  duplicateSlide: [{ op: 'duplicateSlide', target: slide, as: 'copy' }],
  addBlankSlide: [{ op: 'addBlankSlide', target: slide, as: 'blank' }],
  addSlideWithLayout: [{ op: 'addSlideWithLayout', target: slide, layout: 0, as: 'new' }],
  moveSlide: [{ op: 'moveSlide', target: slide, to: 1 }],
  setSlideLayout: [
    { op: 'addBlankSlide', target: slide, as: 'blank' },
    { op: 'setSlideLayout', target: { slide: { created: 'blank' } }, layout: 0 },
  ],
  setBackground: [{ op: 'setBackground', target: slide, kind: 'solid', color: '#F0F0F0' }],
  setHidden: [{ op: 'setHidden', target: slide, hidden: true }],
  setTransition: [{ op: 'setTransition', target: slide, kind: 'push' }],
  copyTransition: [
    { op: 'setTransition', target: slide, kind: 'push' },
    { op: 'copyTransition', target: { slide: 1 }, from: 0 },
  ],
  setTransitionOptions: [
    { op: 'setTransition', target: slide, kind: 'push' },
    { op: 'setTransitionOptions', target: slide, durationMs: 1500 },
  ],
  setTransitionSound: [
    { op: 'setTransition', target: slide, kind: 'push' },
    { op: 'setTransitionSound', target: slide, sound },
  ],
  setAdvanceTime: [{ op: 'setAdvanceTime', target: slide, ms: 3000 }],
  setAnimations: [
    shape,
    {
      op: 'setAnimations',
      target: slide,
      items: [
        {
          sourceId: { created: 'shape' },
          effect: 'fade',
          trigger: 'onClick',
          durationMs: 500,
          delayMs: 0,
        },
      ],
    },
  ],
  addAnimation: [shape, fade],
  removeAnimation: [
    shape,
    fade,
    { op: 'removeAnimation', target: slide, seq: { created: 'fade' } },
  ],
  reorderAnimation: [
    shape,
    fade,
    spin,
    { op: 'reorderAnimation', target: slide, seq: { created: 'spin' }, to: { created: 'fade' } },
  ],
  setNotes: [{ op: 'setNotes', target: slide, text: 'Say hello' }],
  addComment: [comment],
  deleteComment: [comment, { op: 'deleteComment', target: slide, ...theComment }],
  setSlideSize: [{ op: 'setSlideSize', cx: 9144000, cy: 5143500 }],
  findReplace: [shape, { op: 'findReplace', find: 'Two', replace: 'Three', slideIndex: 0 }],
  applyHeaderFooter: [{ op: 'applyHeaderFooter', settings: { footer: 'Draft', slideNum: true } }],
  setSections: [
    {
      op: 'setSections',
      sections: [
        { id: '{11111111-2222-3333-4444-555555555555}', name: 'All', slideIndices: [0, 1] },
      ],
    },
  ],
  addSection: [section],
  renameSection: [section, { op: 'renameSection', id: { created: 'section' }, name: 'Opening' }],
  removeSection: [section, { op: 'removeSection', id: { created: 'section' } }],
  moveSection: [section, later, { op: 'moveSection', id: { created: 'later' }, dir: 'up' }],
  applyTheme: [{ op: 'applyTheme', name: 'Ours', colors: COLORS, majorFont: 'Georgia' }],
  replaceFont: [
    { ...shape, paragraphs: [{ runs: [{ text: 'x', fontFamily: 'Impact' }] }] },
    { op: 'replaceFont', from: 'Impact', to: 'Georgia' },
  ],
  setThemeColors: [
    { op: 'setThemeColors', name: 'Others', colors: { ...COLORS, accent1: '#AABBCC' } },
  ],
  setShowSetup: [
    {
      op: 'setShowSetup',
      setup: {
        loop: true,
        showNarration: true,
        showAnimation: true,
        useTimings: true,
        range: { start: 1, end: 1 },
      },
    },
  ],
  setProperties: [{ op: 'setProperties', core: { title: 'Plan' }, custom: { Round: 2 } }],
  setReadOnlyRecommended: [{ op: 'setReadOnlyRecommended', on: true }],
  setViewSettings: [{ op: 'setViewSettings', snapToGrid: true, gridSpacing: 90000 }],
  setMasterPlaceholder: [
    narration,
    { op: 'setMasterPlaceholder', master: 'handout', placeholder: 'hdr', visible: false },
  ],
  applyPageHeaderFooter: [
    {
      op: 'applyPageHeaderFooter',
      settings: { pageNumber: true, header: 'Draft', footer: null, date: null },
    },
  ],
  setHandoutSetup: [{ op: 'setHandoutSetup', orientation: 'landscape' }],
  setCustomShows: [{ op: 'setCustomShows', shows: [{ id: 0, name: 'Short', slideIndexes: [1] }] }],
}

const SECOND_SLIDE = /"(?:slide|slideIndex|atSlideIndex|to)":1\b|"slideInd(?:ices|exes)":\[(?:0,)?1/

export function everyEditAtOnce({ slides, layouts }: DeckContent): Edit[] {
  const lists = Object.entries(LISTS).filter(
    ([op, list]) =>
      op !== 'deleteSlide' &&
      (layouts.length > 1 || op !== 'setSlideLayout') &&
      (slides.length > 1 || !SECOND_SLIDE.test(JSON.stringify(list))),
  )
  const nameIn = (op: string, value: unknown): unknown => {
    if (value instanceof Uint8Array || typeof value !== 'object' || value === null) return value
    if (Array.isArray(value)) return value.map((each) => nameIn(op, each))
    return Object.fromEntries(
      Object.entries(value).map(([key, each]) => [
        key,
        key === 'as' || key === 'created' ? `${each} of ${op}` : nameIn(op, each),
      ]),
    )
  }
  const seen = new Set<string>()
  return lists.flatMap(([op, list]) =>
    list
      .filter((edit) => edit.as || !seen.has(JSON.stringify(edit)))
      .map((edit) => {
        seen.add(JSON.stringify(edit))
        return nameIn(op, edit) as Edit
      }),
  )
}
