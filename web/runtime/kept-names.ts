/** Where GenOffice keeps the settings of the user, on the in-memory disk. */
export const USER_DATA = '/home/.app'

export const KEYBOARD = 'clara-office:keyboard'
export const APP_SETTINGS = 'clara-office:settings'
export const SPELL_DICTIONARY = 'clara-office:spell-dictionary'
export const LANGUAGES_CHECKED = 'clara-office:spell-languages'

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
  'aidocs.trackChangesOptions',
  'aisheets.csv-neutralize-formulas',
  'aisheets.spellcheck',
  'aislides.inkPresets',
  'docs-word-count-include-notes',
  'docs.autoCaption',
  'docs.captionLabels',
  'docs.story.face',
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
  'genoffice.docs.zoteroAutoRefresh',
  'sheets-ai-panel-width',
  'slides-ai-panel-width',
  'slides-ai-rewrite-ack',
]

export const HELD_BY_WORKER = [KEYBOARD, APP_SETTINGS]
export const KEPT_TEXTS: readonly string[] = [
  ...HELD_BY_WORKER,
  SPELL_DICTIONARY,
  LANGUAGES_CHECKED,
  ...NAMES_OF_GENOFFICE,
]

export const KEPT_FOLDERS = ['Templates', 'Themes'] as const
export type KeptFolder = (typeof KEPT_FOLDERS)[number]
export interface KeptFile {
  /** With its folder, such as `Templates/Letter.dotx`. */
  name: string
  bytes: Uint8Array
}
const KEPT_FILE = /^(?:Templates\/[^/\\]+\.(?:dotx|potx)|Themes\/[^/\\]+\.thmx)$/i
export const isKeptFile = (name: string): boolean => KEPT_FILE.test(name)
export const nameOfKeptFile = (path: string): string | undefined => {
  const name = path.slice(USER_DATA.length + 1)
  return path.startsWith(`${USER_DATA}/`) && isKeptFile(name) ? name : undefined
}
