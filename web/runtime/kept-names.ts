export const USER_DATA = '/home/.app'

/** Other keys are free on a Mac, and GenOffice drops the ones that a computer does not have. */
export const KEYBOARDS = {
  mac: 'clara-office:keyboard-mac',
  other: 'clara-office:keyboard',
} as const
export const APP_SETTINGS = 'clara-office:settings'
export const SPELL_DICTIONARY = 'clara-office:spell-dictionary'
export const LANGUAGES_CHECKED = 'clara-office:spell-languages'

const TRACK_CHANGES_OPTIONS = 'aidocs.trackChangesOptions'
const NAMES_OF_GENOFFICE = [
  'ai-sheets-auto-save',
  'ai-sheets-cross-highlight',
  'ai-sheets-ribbon-collapsed',
  'ai-slides-anim-autopreview',
  'ai-slides-auto-save',
  'ai-slides-default-shape',
  'ai-slides-default-size',
  'ai-slides-default-text-box',
  'ai-slides-grid-default',
  'ai-slides-grid-prefs',
  'ai-slides-ribbon-collapsed',
  'ai-slides-thumbs-width',
  'aidocs.autoSave',
  'aidocs.autoText',
  'aidocs.autocorrect',
  'aidocs.autocorrect.lists',
  'aidocs.balloonMode',
  'aidocs.checkGrammar',
  'aidocs.commentsMode',
  'aidocs.darkPage',
  'aidocs.designDefault',
  'aidocs.hideGrammar',
  'aidocs.inkPresets',
  'aidocs.leftPane',
  'aidocs.list.library.bullets',
  'aidocs.list.library.multi',
  'aidocs.list.library.numbers',
  'aidocs.marginLastCustom',
  'aidocs.navPrefs',
  'aidocs.navWidth',
  'aidocs.pasteFromOtherApps',
  'aidocs.ribbonCollapsed',
  'aidocs.showRuler',
  'aidocs.snapToDrawingGrid',
  'aidocs.snapToObjects',
  'aidocs.spellcheck',
  'aidocs.styleAreaWidth',
  'aidocs.styleSets',
  'aidocs.tableGridlines',
  TRACK_CHANGES_OPTIONS,
  'aipdf.nightMode',
  'aisheets.csv-neutralize-formulas',
  'aisheets.spellcheck',
  'aislides.inkPresets',
  'docs-word-count-include-notes',
  'docs.autoCaption',
  'docs.captionLabels',
  'docs.story.face',
  'genoffice-pdf-draw-color',
  'genoffice-pdf-draw-width',
  'genoffice-pdf-ribbon-collapsed',
  'genoffice-pdf-sidebar-width',
  'genoffice.docs.detectLanguage',
  'genoffice.docs.fontSubstitutes',
  'genoffice.sheets.recentFunctions',
  'sheets.statusBarStats',
  'slides.autocorrect',
  'slides:recent-colors',
  'slides:recent-symbols',
]

/** GenOffice keeps these too. They hold what a document says, or belong to what the pages leave out. */
export const NAMES_LEFT_OUT = [
  'aidocs.list.recent.bullets',
  'aidocs.list.recent.multi',
  'aidocs.list.recent.numbers',
  'docs.link.recentEmails',
  'genoffice.sheets.findHistory',
  'genoffice.sheets.replaceHistory',
  'ai-excel-chat-history',
  'ai-sheets-show-ai',
  'ai-slides-page-variant',
  'ai-slides-qc',
  'ai-slides-show-ai',
  'aidocs.measurementUnit',
  'aidocs.showAi',
  'aidocs.showNav',
  'aidocs.translateLang',
  'aisheets.spell-dictionary',
  'docs-ai-panel-width',
  'docs-ai-rewrite-ack',
  'genoffice-pdf-last-zoom',
  'genoffice-pdf-show-ai',
  'genoffice-pdf-view-state',
  'genoffice.docs.zoteroAutoRefresh',
  'sheets-ai-panel-width',
  'slides-ai-panel-width',
  'slides-ai-rewrite-ack',
]

export const KEPT_TEXTS: readonly string[] = [
  KEYBOARDS.mac,
  KEYBOARDS.other,
  APP_SETTINGS,
  SPELL_DICTIONARY,
  LANGUAGES_CHECKED,
  ...NAMES_OF_GENOFFICE,
]

/** Word writes these also when the person did not touch them, such as after opening a document. */
export const WRITTEN_UNPROMPTED: readonly string[] = ['aidocs.spellcheck', TRACK_CHANGES_OPTIONS]

/** Word puts this setting of the open document among the options, and never reads it from there. */
export const withoutTheDocument = (name: string, text: string): string =>
  name === TRACK_CHANGES_OPTIONS
    ? JSON.stringify({ ...(JSON.parse(text) as object), trackMoves: undefined })
    : text

export const KEPT_FOLDERS = ['Templates', 'Themes'] as const
export type KeptFolder = (typeof KEPT_FOLDERS)[number]
export interface KeptFile {
  name: string
  bytes: Uint8Array
}
/** The signatures and seals that a person made in the PDF editor. */
export const SIGNATURES = 'pdf-signatures.json'
/** How the names of all kept files begin. */
export const KEPT_FILES: readonly string[] = [...KEPT_FOLDERS.map((each) => `${each}/`), SIGNATURES]
const IN_FOLDER = /^(?:Templates\/[^/\\]+\.(?:dotx|potx)|Themes\/[^/\\]+\.thmx)$/i
export const isKeptFile = (name: string): boolean => name === SIGNATURES || IN_FOLDER.test(name)
export const nameOfKeptFile = (path: string): string | undefined => {
  const name = path.slice(USER_DATA.length + 1)
  return path.startsWith(`${USER_DATA}/`) && isKeptFile(name) ? name : undefined
}
