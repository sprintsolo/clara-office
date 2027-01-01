import { pdfExceptions } from './pdf-exceptions'
import { sheetsExceptions } from './sheets-exceptions'
import { slidesExceptions } from './slides-exceptions'

export type Reason =
  | 'a browser cannot do it'
  | 'it tests the built-in AI'
  | 'it belongs to a later spec'
  | 'it does not pass in the desktop application either'
  | 'this project has its own name'
  | `#${number} will fix it`

/** Each error of a test has to hold one of `fails`, or its reason for skipping `skips`. */
export type ExceptionGroup = {
  reason: Reason
  because: string
  tests: string[]
  /** Only for a test that was seen to pass and to fail in the desktop application. */
  sometimesPasses?: true
} & ({ fails: string[]; skips?: undefined } | { skips: string; fails?: undefined })

export const exceptions: ExceptionGroup[] = [
  {
    reason: 'a browser cannot do it',
    because:
      'a standalone page cannot overwrite a file on disk, so AutoSave is off and hidden outside an embedding application',
    fails: ['docs-clean-open-stays-clean.spec.ts:290'],
    tests: [
      'docs-clean-open-stays-clean.spec.ts › AutoSave does not rewrite an untouched document protected for readOnly',
      'docs-clean-open-stays-clean.spec.ts › AutoSave does not rewrite an untouched document protected for forms',
      'docs-clean-open-stays-clean.spec.ts › AutoSave does not rewrite an untouched document protected for comments',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a page does not arrange, merge or minimise windows',
    fails: ['the page gives a test no window at shell/out'],
    tests: [
      'docs-draft-hf-and-gather-windows.spec.ts › Merge All Windows brings the arranged windows back as tabs with their unsaved edits',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a page does not arrange, merge or minimise windows',
    fails: ['the page gives a test no electron.screen'],
    tests: [
      'docs-draft-view-arrange-all.spec.ts › Arrange All gives every open document a window and tiles them over the screen',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'GenOffice converts HTML or MHTML stored under a .doc name in a hidden inert Electron window, and this test opens files by disk path through the desktop shell',
    fails: ['window.aiOffice.openPath is not a function'],
    tests: [
      'docs-doc-html-content.spec.ts › a .doc that holds an HTML page, a web archive or RTF opens as that content, and Word 2003 XML is named',
      'docs-doc-html-content.spec.ts › a page under a .doc name is laid out, not run: no script, no frame, no file of the reader, no refresh',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'GenOffice shows an embedded HTML fragment as a picture of the screen',
    fails: ['await expect(first).toBeVisible({ timeout: 60_000 })'],
    tests: [
      'docs-html-chunk-edit-saves.spec.ts › an edit in a document that is one HTML chunk is saved into its content',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a page does not arrange, merge or minimise windows',
    fails: ['docs-keyboard-templates-window-gaps.spec.ts:593'],
    tests: [
      'docs-keyboard-templates-window-gaps.spec.ts › a window dragged out of the tab strip is one of the windows the keyboard goes round, and the Window menu has Minimize All and Zoom All',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a saved template gets no picture of its first page',
    fails: ['docs-keyboard-templates-window-gaps.spec.ts:338'],
    tests: [
      'docs-keyboard-templates-window-gaps.spec.ts › a protected template asks for its password, and a template saved from Draft view gets its picture',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'the pasted link reads another file on the disk',
    fails: ['the page gives a test no window at shell/out'],
    tests: [
      'docs-last-hidden-entries.spec.ts › Paste link: a copy from a saved document goes in as a LINK field that Edit > Links updates',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it reads a linked file from the disk',
    fails: ['Test timeout of 300000ms exceeded.'],
    tests: [
      'docs-links.spec.ts › a picture inserted linked names its file, is read again by Update Now and keeps its bytes when the link is broken',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a page cannot link to a local file on the disk, so Select… in Insert Hyperlink is left out',
    fails: ['Test timeout of 240000ms exceeded.'],
    tests: [
      'docs-dialog-last-gaps.spec.ts › Select… in Insert Hyperlink links to a local file, and Find keeps every hit highlighted when asked',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a page cannot rename or move a file on the disk',
    fails: ['docs-menu-command-state.spec.ts:1460'],
    tests: [
      'docs-menu-command-state.spec.ts › Focus, Number, Text Direction, Sort, Rename and Move run from the places Word has them in',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'View > Merge All Windows is left out because a page does not arrange or merge windows',
    fails: ['helpers.ts:319'],
    tests: [
      'docs-ribbon-states-like-word.spec.ts › a blank document greys and enables the ribbon as Word does, and the Review buttons say there is nothing tracked',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'only the built-in AI, the Zotero tab (reached over TCP to a local program), and View’s window controls (Arrange All, Merge All Windows, Switch Tabs) are missing',
    fails: ['- Expected  - 80\n+ Received  +  0'],
    tests: [
      'docs-ribbon-structure.spec.ts › docs ribbon structure › every ribbon tab matches its baseline',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'Chrome 159 names the size of two background layers once, Electron’s Chromium twice; both draw the same lines',
    fails: ['Expected: "32px 48px, 32px 48px"\nReceived: "32px 48px"'],
    tests: [
      'docs-drawing-grid.spec.ts › Drawing Grid shows the grid of the file, changes it, and Gridlines draws it',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it opens another file by its path on the disk',
    fails: ['docs-page-setup-undo.spec.ts:316'],
    tests: ['docs-page-setup-undo.spec.ts › one OK in the Document dialog is one undo step'],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it uses the list of links to other files, which a page cannot read',
    fails: ['docs-fields-links-leftovers-2.spec.ts:53'],
    tests: [
      'docs-fields-links-leftovers-2.spec.ts › Update Now reads a linked BMP, and Change Picture takes a WebP from the clipboard: both are kept as PNG',
      'docs-fields-links-leftovers-2.spec.ts › link fields of a header, a footnote and a text box are listed under Edit > Links, locked, given another source and broken; Undo takes the header lock back',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it uses the list of links to other files, which a page cannot read',
    fails: ['docs-fields-links-leftovers.spec.ts:66'],
    tests: [
      'docs-fields-links-leftovers.spec.ts › linked pictures in a table cell and a text box are listed, updated, relinked by an insert and broken',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it uses the list of links to other files, which a page cannot read',
    fails: ['docs-links-fields-outside-body.spec.ts:101'],
    tests: [
      'docs-links-fields-outside-body.spec.ts › the linked pictures of a header are listed under Edit > Links, updated, relinked and broken',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it uses the list of links to other files, which a page cannot read',
    fails: ["'Links…']))?.enabled).toBe(false)"],
    tests: [
      'docs-links.spec.ts › a file inserted with Link to File is an INCLUDETEXT field the Links dialog updates, locks and breaks',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it uses the list of links to other files, which a page cannot read',
    fails: ["'Links…']))?.enabled).toBe(true)"],
    tests: [
      'docs-links.spec.ts › link fields a file came with are listed, and can be locked, set to update automatically and broken',
      'docs-links.spec.ts › several links selected at once are locked and broken together; Open Source and Change Source take one',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a page does not know the folder of a file',
    fails: ['Received: "/work"'],
    tests: [
      'docs-sort-filter-properties.spec.ts › Properties shows the file, its statistics and its headings, and keeps custom properties in docProps/custom.xml',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it uses the list of links to other files, which a page cannot read',
    fails: ["['Edit', 'Links…'])?.enabled).toBe(false)"],
    tests: [
      'docs-unavailable-entries.spec.ts › the menu bar and the ribbon list no entry that is not built',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it expects the menu entries for windows, which a page does not control',
    fails: [
      '-   "---",\n-   "New Window",\n-   "Arrange All",\n-   "Merge All Windows",\n    "Split",\n-   "---",',
    ],
    tests: [
      'docs-word-keys-windows-draft.spec.ts › the Window menu is Word’s, Split and the window chords work, and a second window is reached from the keyboard',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it opens another file by its path on the disk',
    fails: ['docs-keyboard-templates-window-gaps.spec.ts:537'],
    tests: [
      'docs-keyboard-templates-window-gaps.spec.ts › Reduce File Size stores a BMP again as PNG and a lossy WebP as JPEG, and leaves an animated GIF alone',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it counts the native menus that Electron opens',
    fails: ['the page gives a test no Menu.prototype'],
    tests: [
      'docs-spell-suggestions.spec.ts › context menu offers spelling suggestions and applies one',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it reads what the dialog says about the grammar check of the built-in AI',
    fails: ['Test timeout of 180000ms exceeded.'],
    tests: [
      'docs-ai-grammar-marks.spec.ts › without an AI provider the dialog says grammar was not checked and spelling still works',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'the built-in assistant rewrites the selection',
    fails: ['the page gives a test no electron.ipcMain'],
    tests: [
      'docs-ai-selection-only.spec.ts › a Selection only request sends and changes only the selected paragraph',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'the built-in assistant makes the change',
    fails: ["waiting for locator('.ai-dock .ai-rail')"],
    tests: [
      'docs-page-level-undo.spec.ts › page setup and a watermark made by the AI tools are undo steps in order with typing',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'the model behind the built-in AI names the synonyms',
    fails: ['Test timeout of 120000ms exceeded.'],
    tests: [
      'docs-synonyms-submenu.spec.ts › Synonyms opens a submenu of candidates and a pick replaces the word',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: ['docs-word-mac-keys.spec.ts:527'],
    tests: ['docs-word-mac-keys.spec.ts › the Word for Mac chords Docs lacked work on a document'],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: ['Matcher error: received value must be a non-null object\n\nReceived has value: null'],
    tests: [
      'docs-ai-grammar-marks.spec.ts › a grammar check marks the page; suggestions, Ignore Once, Grammar… and Hide Grammar Errors work',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: [
      'Received: undefined\n\nCall Log:\n- Timeout 20000ms exceeded while waiting on the predicate\ndocs-ai-grammar-marks.spec.ts:501',
    ],
    tests: [
      'docs-ai-grammar-marks.spec.ts › Hide Grammar Errors belongs to the document: read from the file, and saved with it',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'the model behind the built-in AI checks the grammar',
    fails: ['Test timeout of 240000ms exceeded.'],
    tests: [
      'docs-ai-grammar-marks.spec.ts › the grammar check goes on into the header and the text box: marks, right-click and Change act there',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: ["waiting for locator('.ai-dock')"],
    tests: [
      'docs-context-menus-proofing-notes.spec.ts › a tracked change is named at the top of the menu, and Tools > Translate Selection takes the caret word',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: [
      '- Expected  - 2\n+ Received  + 2\n\n@@ -10,11 +10,11 @@\n    true,\n    true,\n    true,\n    true,\n    true,\n-   true,\n-   true,\n+   null,\n+   null,',
    ],
    tests: [
      'docs-entry-states-like-word.spec.ts › the menu bar greys what Word greys at a caret, on a selection, in a table, on cells and on a picture',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: [
      '- Expected  - 2\n+ Received  + 2\n\n  Array [\n    true,\n-   true,\n-   false,\n+   null,\n+   null,',
    ],
    tests: [
      'docs-entry-states-like-word.spec.ts › a read-only document keeps Replace… and Thesaurus… live; neither changes it',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: ['Error: Tools > Thesaurus…'],
    tests: [
      'docs-word-mac-shortcuts.spec.ts › each Word for Mac menu shortcut shows on its item and runs from the keyboard',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: [
      "Cannot read properties of null (reading 'enabled')\ndocs-menu-command-state.spec.ts:66",
    ],
    tests: ['docs-menu-command-state.spec.ts › View menu check marks follow the document window'],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the menu entries of the built-in AI',
    fails: ['Select a word or a short phrase first'],
    tests: [
      'docs-menu-command-state.spec.ts › the Tools items, Add Text and Finish & Merge that held a place now run',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because:
      'it expects the entries of the built-in AI, and those of the desktop shell and others that the page leaves out',
    fails: ['- Expected  - 94\n+ Received  +  0'],
    tests: ['docs-menu-tree.spec.ts › the Docs menu bar matches its baseline'],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a page keeps saved themes in browser storage rather than the desktop settings folder on disk',
    fails: ['docs-design-theme-files.spec.ts:210'],
    tests: [
      'docs-design-theme-files.spec.ts › Design > Themes > Save Current Theme writes a theme file, lists it under Custom, and it applies to another document',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a saved template gets no picture of its first page',
    fails: ['docs-template-gallery.spec.ts:151'],
    tests: [
      'docs-template-gallery.spec.ts › a template saved from a document shows in the gallery with its first page, and makes a new document',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a browser page prints through the print dialog and cannot write a PDF file directly to disk',
    fails: ['Expected: true\nReceived: false', 'docs-save-as-formats.spec.ts:77'],
    tests: [
      'docs-collapsible-headings.spec.ts › "Collapsed by default" is saved as w15:collapsed, reopens collapsed and prints without the body',
      'docs-draft-view-arrange-all.spec.ts › Draft shows the text as one flow with its page breaks, and changes nothing in the file',
      "docs-draft-view-arrange-all.spec.ts › a PDF exported from Draft has the print layout's pages, columns included",
      'docs-equation-line-breaks.spec.ts › an over-wide display equation wraps at its operators as Equation Options says, and the file keeps it whole',
      'docs-equation-options.spec.ts › Equation Options moves the display equations that follow the document, saves and reopens',
      'docs-footnote-columns.spec.ts › Columns lays a dozen footnotes out in two and three columns: screen, print, PDF, file, reopen, back to one',
      'docs-footnote-columns.spec.ts › a page takes more lines once its notes stand in columns, and the area stays clear of the text',
      'docs-hyphenation-places.spec.ts › text boxes, headers, footers and notes hyphenate by the rules of Tools > Hyphenation',
      'docs-hyphenation.spec.ts › a document that declares no language is not hyphenated, as in Word; the same text under en-US is',
      'docs-hyphenation.spec.ts › text that names its own language hyphenates under defaults that name none: a run, its character style, its paragraph style',
      'docs-hyphenation.spec.ts › words in capitals, the consecutive limit and the zone change where the page hyphenates and are saved',
      'docs-index-entries-reopen.spec.ts › an index with right-aligned pages reopens with entry and page apart, on the page and in the PDF',
      'docs-link-paragraph-dialogs.spec.ts › Format > Paragraph: Mirror indents, hyphenation, the grid, Tabs… and Set As Default',
      'docs-mirrored-margins.spec.ts › docs mirrored margins › even pages swap inside/outside on the canvas, ruler, dialog and export',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › bottom-float-section-break',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › continuous-section',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › float-anchor',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-anchored-pictures',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-float-table-split-boxes',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-float-tables-body',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-float-tables-nested-hf',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-footnoted-table-tail-seam',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-table-overwide-centred',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-toc-narrow-column',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › header-anchors',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › long-table',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › mixed-content-tables',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › multi-section',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › oversized-table',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › ruled-header',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › tab-stops',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › tblheader-repeat',
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › two-columns',
      'docs-para-border-side-distance.spec.ts › the left and right distance move the border line, not the text',
      'docs-preview-close-restores-pages.spec.ts › the pages come back when the print sheet, the preview or a PDF export closes',
      'docs-save-as-formats.spec.ts › Save As writes a PDF, HTML or Markdown copy and leaves the document on its .docx',
      'docs-section-endnotes.spec.ts › a file with endnotes at section ends pages them between entries, on the sheets and in the PDF',
      'docs-vertical-text-layout.spec.ts › a Horizontal in Vertical run stands upright in vertical text and reads upwards in horizontal text, fitted or not',
      'docs-vertical-text-layout.spec.ts › a table in a vertical section stays upright on the page, with the next text below it',
      'docs-vertical-text-layout.spec.ts › text in a vertical cell breaks at the space in a row as tall as its horizontal neighbour',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      "a browser page cannot listen on a local TCP port to host GenOffice's desktop HTTP MCP server",
    fails: ['await expect.poll(() => healthy(port), { timeout: 20_000 }).toBe(true)'],
    tests: [
      'docs-table-border-nil.spec.ts › the AI table tool writes nil for borders it removes, whether asked with null or with "none"',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a page keeps keyboard assignments in browser storage rather than the settings folder on disk',
    fails: ['await expect.poll(stored).toEqual({'],
    tests: [
      'docs-customize-keyboard-values.spec.ts › a font, a style and a font size given a chord in Customize Keyboard apply in the document and survive a restart',
      'docs-customize-keyboard.spec.ts › a chord assigned in Customize Keyboard runs its command, shows in the menu, and survives a restart',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it expects the entry for links to other files, which a page cannot read',
    fails: ["'Links…', '---', 'Select Data…'"],
    tests: [
      "docs-edit-repeat-menu.spec.ts › File, Edit and Tools carry Word's remaining items at Word's place",
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'GenOffice has marked it as a known defect',
    skips: 'fixme',
    tests: [
      'docs-pagination-invariants.spec.ts › pagination invariants (rendered) › geo-table-pct-nonuniform (known: row-split decision differs between first pass and split-state re-measure)',
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'both build page gaps that match no page boundary',
    fails: ['page gaps built must equal page boundaries'],
    tests: [
      'docs-truths.spec.ts › executable Word truths (rendered) › render-legacy-side-picture-overflow: Under legacy layout (compatibilityMode 14 or none) a wrapSquare picture anchored to the last paragraph that fits a page stays on that page and overflows the bottom margin, pulled up only at the paper edge; a column-wide picture turns the page only when its anchor line no longer fits below it',
      "docs-truths.spec.ts › executable Word truths (rendered) › render-pbb-text-space-before-c14: Space before at a page top opened by the paragraph's own break, compat 14: a pageBreakBefore paragraph keeps max(0, before - previous after) (20 pt after a plain paragraph, 0 after an after=400 one), direct or from its style; a break-only paragraph before it still drops it",
      "docs-truths.spec.ts › executable Word truths (rendered) › render-pbb-text-space-before: Space before at a page top opened by the paragraph's own break, compat 15: a pageBreakBefore paragraph drops it (direct or styled, also after an after=400 neighbour), a paragraph led by its own w:br keeps it, a break-only paragraph before it drops it",
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: "both miss Word's measurement",
    fails: [
      'pageTextTopDeltaPt - C1: previous after=0 keeps the full 24',
      'pageTextTopDeltaPt - D1: previous after=600 leaves nothing',
    ],
    tests: [
      "docs-truths.spec.ts › executable Word truths (rendered) › render-section-start-space-before: Space before of the first paragraph of a nextPage section: the excess over the previous paragraph's space after is kept at the page top (before=480 after prev after=200 -> +14, after=0 -> +24, after=600 -> flush), the same in compat 12 and 15",
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'GenOffice skips its picture comparison outside Linux',
    skips: 'pixel baselines are rendered on Linux CI',
    tests: [
      'docs-visual.spec.ts › docs visual regression › captable-float renders pixel-identical pages',
      'docs-visual.spec.ts › docs visual regression › captable-inline renders pixel-identical pages',
      'docs-visual.spec.ts › docs visual regression › captable-page-anchor renders pixel-identical pages',
      'docs-visual.spec.ts › docs visual regression › captable-pct renders pixel-identical pages',
      'docs-visual.spec.ts › docs visual regression › kitchen-sink renders pixel-identical pages',
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'GenOffice has marked it as a known defect',
    skips: 'Margins and paper size live outside the editor history',
    tests: [
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 8b undo reverts the page setup changes',
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'the keypad chord does not set the Normal style',
    fails: [".doc-page p', { hasText: 'Alpha heading' })).toHaveCount(1)"],
    tests: [
      'docs-word-keys-leftovers.spec.ts › Normal style, Mark Table of Contents Entry and Copy Text run from their keys and reach the file',
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because:
      'both may count one more pass, because the test takes a pause between two passes for the end',
    sometimesPasses: true,
    fails: ['expect(await passes()).toBe(settled)'],
    tests: [
      'docs-zoom-keeps-layout.spec.ts › a zoom change keeps the pagination pass and the page counter',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'only the desktop shell has the Home that Back to Home returns to',
    fails: ['Received: "missing"\ndocs-word-mac-keys.spec.ts:206'],
    tests: [
      'docs-word-mac-keys.spec.ts › the chords Word for Mac uses differently do what Word does',
    ],
  },
  ...sheetsExceptions,
  ...slidesExceptions,
  ...pdfExceptions,
]
