import { sheetsExceptions } from './sheets-exceptions'
import { slidesExceptions } from './slides-exceptions'

export type Reason =
  | 'a browser cannot do it'
  | 'it tests the built-in AI'
  | 'it belongs to a later spec'
  | 'it does not pass in the desktop application either'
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
    because: 'a page does not arrange, merge or minimise windows',
    fails: ['the page gives a test no window at shell/out'],
    tests: [
      'docs-draft-hf-and-gather-windows.spec.ts › Merge All Windows brings the arranged windows back as tabs with their unsaved edits',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a page does not arrange, merge or minimise windows',
    fails: ['docs-draft-view-arrange-all.spec.ts:436'],
    tests: [
      'docs-draft-view-arrange-all.spec.ts › Arrange All gives every open document a window and tiles them over the screen',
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
    fails: ['docs-keyboard-templates-window-gaps.spec.ts:588'],
    tests: [
      'docs-keyboard-templates-window-gaps.spec.ts › a window dragged out of the tab strip is one of the windows the keyboard goes round, and the Window menu has Minimize All and Zoom All',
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
    fails: ['the page gives a test no electron.dialog'],
    tests: [
      'docs-links.spec.ts › a picture inserted linked names its file, is read again by Update Now and keeps its bytes when the link is broken',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'only the built-in AI and the Zotero tab are missing; Zotero is reached over a TCP connection to a program on the computer',
    fails: ['- Expected  - 92\n+ Received  +  0'],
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
    fails: ['docs-page-setup-undo.spec.ts:314'],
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
      '-   "---",\n    "New Window",\n-   "Arrange All",\n-   "Merge All Windows",\n    "Split",\n-   "---",',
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
    skips: 'the spelling checker has no dictionary in this environment',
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
    fails: ['the page gives a test no electron.clipboard'],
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
    fails: ['- Expected  - 102\n+ Received  +   0'],
    tests: ['docs-menu-tree.spec.ts › the Docs menu bar matches its baseline'],
  },
  {
    reason: 'it belongs to a later spec',
    because:
      'it starts the application again and expects the keys, themes, style sets or templates it saved',
    fails: ['the page gives a test no electron.app'],
    tests: [
      'docs-design-theme-files.spec.ts › Design > Themes > Save Current Theme writes a theme file, lists it under Custom, and it applies to another document',
      'docs-template-gallery.spec.ts › a template saved from a document shows in the gallery with its first page, and makes a new document',
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because: 'it exports a PDF file and reads it',
    fails: ['the page gives a test no electron.dialog'],
    tests: [
      'docs-collapsible-headings.spec.ts › "Collapsed by default" is saved as w15:collapsed, reopens collapsed and prints without the body',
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
    reason: 'it belongs to a later spec',
    because: 'it pastes with the Paste button',
    fails: ['the page gives a test no electron.clipboard'],
    tests: [
      'docs-paste-split-button.spec.ts › docs paste split button › menu modes paste the clipboard in the chosen mode',
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because:
      "it changes the document through GenOffice's MCP server, the entrance for external agents",
    fails: ['await expect.poll(() => healthy(port), { timeout: 20_000 }).toBe(true)'],
    tests: [
      'docs-table-border-nil.spec.ts › the AI table tool writes nil for borders it removes, whether asked with null or with "none"',
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because: 'it expects the keys in the settings folder on the disk, and again after a restart',
    fails: ['await expect.poll(stored).toEqual({'],
    tests: [
      'docs-customize-keyboard-values.spec.ts › a font, a style and a font size given a chord in Customize Keyboard apply in the document and survive a restart',
      'docs-customize-keyboard.spec.ts › a chord assigned in Customize Keyboard runs its command, shows in the menu, and survives a restart',
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because: 'it expects the Paste entries of the menu',
    fails: [
      '-   "Paste",\n-   "Paste Special…",\n-   "Paste and Match Formatting",\n- ]\n+ Array []',
    ],
    tests: [
      "docs-edit-repeat-menu.spec.ts › File, Edit and Tools carry Word's remaining items at Word's place",
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because: 'it exports a PDF file and reads it',
    fails: ['the page gives a test no window.getBounds'],
    tests: [
      'docs-draft-view-arrange-all.spec.ts › Draft shows the text as one flow with its page breaks, and changes nothing in the file',
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because: 'it opens a template with a password',
    fails: ['Test timeout of 300000ms exceeded.'],
    tests: [
      'docs-keyboard-templates-window-gaps.spec.ts › a protected template asks for its password, and a template saved from Draft view gets its picture',
    ],
  },
  {
    reason: 'it belongs to a later spec',
    because: 'it expects the Paste entries of the menu',
    fails: [
      '- Expected  - 1\n+ Received  + 1\n\n  Array [\n    false,\n    false,\n    false,\n    false,\n-   true,\n+   null,',
    ],
    tests: [
      'docs-menu-command-state.spec.ts › Undo, Cut and Copy are greyed out until there is something to act on',
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'the right-click turns the selected cells into a caret',
    fails: [
      "expect(await selectionKind(page)).toBe('cell')",
      'await expect(item(label)).toBeEnabled()',
    ],
    tests: [
      'docs-entry-states-like-word.spec.ts › a right-click inside selected cells keeps them, so Merge Cells, Cut and Copy are live',
    ],
  },
  {
    reason: 'it does not pass in the desktop application either',
    because: 'Cut leaves the objects in the document',
    fails: ['await expect(objects).toHaveCount(0)'],
    tests: [
      'docs-floating-object-gaps.spec.ts › Align is on the Shape Format and Picture Format tabs; a dragged group follows the pointer whole and Cut takes all of it',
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
    because: 'both lay the page out once more than the test allows',
    fails: ['follow-up chain obstacles > width > obstacles'],
    tests: [
      "docs-truths.spec.ts › executable Word truths (rendered) › render-hf-anchor-band: Header wrapTopAndBottom band pushes the strip's own line under compatibilityMode 15; side-wrapped header drawings are body obstacles",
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
    skips: 'an earlier test of the file failed',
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
    reason: '#18 will fix it',
    because: 'the page has no spelling checker',
    skips: 'the spelling checker has no dictionary in this environment',
    tests: [
      'docs-ai-grammar-marks.spec.ts › an occurrence the dialog was told to Ignore Once is not offered again by the next check',
      'docs-context-menus-proofing-notes.spec.ts › a misspelled word of an opened file: suggestions, Ignore Once, Ignore All, AutoCorrect, Spelling…',
    ],
  },
  {
    reason: '#18 will fix it',
    because: 'the page has no spelling checker',
    skips: 'no dictionary in this environment',
    tests: [
      'docs-proofing-outside-body.spec.ts › Next Misspelling goes from the body into the header, on to the text box and round to the body',
      'docs-proofing-outside-body.spec.ts › Spelling… goes on from the body through the header and the text box, and Ignore Once in the header holds after it closes',
      'docs-proofing-outside-body.spec.ts › a header being edited marks its own misspelled words, and its right-click items act on them',
      'docs-spellcheck-reenable.spec.ts › re-enabling spellcheck respells existing text without user input',
      'docs-spelling-closed-stories.spec.ts › a right-click on a misspelled word of a text box in text mode offers the spelling items, and they act on the box',
      'docs-spelling-closed-stories.spec.ts › closed header strips and a text box show their misspelled words; hiding, saving and correcting follow',
      'docs-spelling-marks.spec.ts › misspelled words of an opened file are marked; typing, Ignore Once and the Spelling button follow',
      'docs-spelling-marks.spec.ts › typing in a document where nearly every word is marked stays quick, and the marks are right after it',
    ],
  },
  {
    reason: '#18 will fix it',
    because: 'the page has no spelling checker',
    skips: 'the spelling checker here has no single suggestion for any candidate',
    tests: [
      'docs-protect-sections-kinsoku-spell.spec.ts › AutoCorrect replaces a misspelling with the spelling checker’s only suggestion, and Backspace brings it back',
    ],
  },
  {
    reason: '#18 will fix it',
    because: 'the page has no spelling checker',
    fails: ['docs-word-acceptance-review.spec.ts:201'],
    tests: [
      'docs-word-acceptance-review.spec.ts › Tools > Spelling and Grammar corrects a misspelled word',
    ],
  },
  {
    reason: '#18 will fix it',
    because: 'the page has no spelling checker',
    skips: 'no spelling dictionary is loaded on this machine',
    tests: [
      'docs-word-keys-leftovers.spec.ts › Next Misspelling selects the next misspelled word and shows its menu',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it uses the system clipboard',
    fails: ['the page gives a test no electron.clipboard'],
    tests: [
      'docs-change-picture-sources.spec.ts › Change Picture replaces the picture from the clipboard and from the icons, at its width and with its wrapping',
      'docs-context-menu-word-items.spec.ts › hyperlink context menu items and Review comment navigation',
      'docs-dialog-protect-wordcount-table.spec.ts › Word Count adds footnotes on request, Paste Special names its source and result, Protect Document lists Sections',
      'docs-paste-options.spec.ts › docs paste options chip › chip re-applies merge/text/source modes and remembers the default',
      'docs-unavailable-entries.spec.ts › the dialogs list no control that is not built, and the controls next to them work',
      'docs-web-paste-font.spec.ts › docs web-HTML paste fonts › web pastes follow the caret font when generic and keep concrete site fonts',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it quits the application and waits for its process to end',
    fails: ['the page gives a test no app.process'],
    tests: [
      'docs-clean-open-stays-clean.spec.ts › AutoSave does not rewrite an untouched document protected for comments',
      'docs-clean-open-stays-clean.spec.ts › AutoSave does not rewrite an untouched document protected for forms',
      'docs-clean-open-stays-clean.spec.ts › AutoSave does not rewrite an untouched document protected for readOnly',
      'docs-clean-open-stays-clean.spec.ts › Read Mode and back with Esc leaves a clean document clean, editable, and its ribbon and menus as they were',
      'docs-clean-open-stays-clean.spec.ts › a document protected for comments opens clean: quitting asks nothing and leaves the file alone',
      'docs-clean-open-stays-clean.spec.ts › a document protected for forms opens clean: quitting asks nothing and leaves the file alone',
      'docs-clean-open-stays-clean.spec.ts › a document protected for readOnly opens clean: quitting asks nothing and leaves the file alone',
      'docs-clean-open-stays-clean.spec.ts › a document with a password to modify, opened with password, stays clean',
      'docs-clean-open-stays-clean.spec.ts › a document with a password to modify, opened with read-only, stays clean',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it answers a file or message dialog',
    fails: ['the page gives a test no electron.dialog'],
    tests: [
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Combine into a new document keeps the changes each document tracks under its author',
      "docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Combine into the open document brings the other document's changes in under their author",
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Compare Documents shows the whole comparison in a new document that saves as tracked changes',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Compare asks first when a document holds tracked changes: No goes back to the dialog, Yes compares with them accepted',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Compare into a new document tracks a cell paragraph format, a table row, a replaced picture and a moved sentence',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Compare into the open document tracks formatting, a table row and a replaced picture; they save, reject and reopen',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › Compare writes a paragraph whose formatting changed as a tracked change that is listed, rejected and saved',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › a column added beside merged cells is tracked as inserted cells and the merged cells stay merged, in a new document and in the open one',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › a comparison setting switched off leaves that part of the documents uncompared',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › a document that shares no paragraph is not combined, and the status bar says so',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › a row and a column added in a table with a cell merged down are tracked in the open document, the merge running through the new row, and rejected back',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › a table column only the revised document has is tracked as inserted cells, in a new document and in the open one',
      'docs-compare-combine-documents.spec.ts › docs Compare Documents and Combine Documents › the revised document comes in as tracked changes that are reviewed, saved and read back',
      'docs-design-theme-files.spec.ts › Design > Themes > Browse for Themes takes the theme of a theme file or a document; Reset to Theme from Template puts back the one at open',
      'docs-dialog-last-gaps.spec.ts › Select… in Insert Hyperlink links to a local file, and Find keeps every hit highlighted when asked',
      'docs-fields-links-leftovers.spec.ts › Preview Results asks the Fill-in question of each record once and shows the answer',
      'docs-greyed-controls-styles-fields.spec.ts › Styles: Delete takes a style out of the document, Organizer copies styles to and from another file',
      'docs-greyed-controls-styles-fields.spec.ts › Update Labels copies the first label of a label sheet into the others; the merge fills them record by record',
      'docs-header-footer-edit.spec.ts › docs header/footer rich editing › a layout-table header edits in place: cell text, a picture from file, saved into the table',
      'docs-index-columns-noteref.spec.ts › a new document that was never saved gets the index section too',
      'docs-index-tables-greyed.spec.ts › Index: AutoMark from a concordance file, a format with letter headings, headings for accented letters; Table of Figures Options',
      'docs-insert-file.spec.ts › a bookmark of the other document is inserted as a range, with the footnote inside it',
      'docs-insert-file.spec.ts › a section break of the other document comes along with its page setup',
      'docs-insert-file.spec.ts › the body of another document is inserted at the caret and saved',
      'docs-last-hidden-entries.spec.ts › Combine Documents: the original side has a label, taken by its tracked changes that name no author',
      'docs-mailings-index-leftovers.spec.ts › Preview Results works out the rule fields; a SET that Word has run is editable and keeps its bookmark',
      'docs-mailings-index-leftovers.spec.ts › a sheet of labels is saved as a labels main document and reopens as one',
      'docs-menu-command-state.spec.ts › Bar, Area and Radar charts, Borders and Shading, Font Substitution and Rules run',
      'docs-menu-command-state.spec.ts › Ribbon, Footnotes, Reset Ignored Words, Properties, Always Open Read-Only and the recipient dialogs run',
      'docs-menu-command-state.spec.ts › Save as Template writes a .dotx and leaves the document alone; New from Template starts an untitled document that saves as a .docx',
      'docs-references-mailings-gaps.spec.ts › the Rules menu writes Merge Record #, Merge Sequence #, Skip Record If, Fill-in and Set Bookmark, and Finish & Merge works them out',
      'docs-ribbon-remaining-controls.spec.ts › Record moves the preview; Merge Range with From and To decides what Finish & Merge writes',
      'docs-sort-filter-properties.spec.ts › Filter Recipients joins conditions with And and Or and Sort Records orders them, in the preview and in the merged document',
      'docs-word-acceptance-documents.spec.ts › File > Save As writes a .docx that opens again with its text',
      'docs-word-acceptance-objects.spec.ts › Insert > Pictures places a picture that takes a wrapping and a drag; Insert > Shapes, Text Box and Chart add a rectangle, a text box and a column chart',
      'docs-word-acceptance-objects.spec.ts › a square-wrapped picture dragged sideways is saved where it was dropped',
      'docs-word-acceptance-review.spec.ts › Review > Compare makes a document that carries the differences as tracked changes',
      'docs-word-keys-leftovers.spec.ts › Insert Merge Field opens the list of merge fields once a recipient list is attached',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it watches which links are opened',
    fails: ['the page gives a test no electron.shell'],
    tests: [
      'docs-link-paragraph-dialogs.spec.ts › Insert > Link reaches a heading, a bookmark, the top of the document and an e-mail address',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it asks where the application keeps its files',
    fails: ['the page gives a test no electron.app'],
    tests: [
      'docs-template-gallery.spec.ts › a macro-enabled template makes a document that holds no macros',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it sends input or commands from the main process',
    fails: ['the page gives a test no electron.webContents'],
    tests: [
      'docs-find-hits-style-area-keys.spec.ts › kept Find hits take one Bold, the collapsed triangle takes Enter, the style area names cell paragraphs and drags wider',
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 7 ruler: first-line marker, inches in Preferences, ruler and margins dialog follow',
      'docs-word-keys-windows-draft.spec.ts › Draft comes back after a header is edited from it, and the style area names each paragraph’s style',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'the test before it fails, and the file stops there',
    skips: 'an earlier test of the file failed',
    tests: [
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 10 zoom dialog, slider floor, view buttons',
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 11 navigation pane: heading click moves the caret, search counts hits',
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 12 hyperlink: Cmd/Ctrl+K inserts, the context menu offers Word’s items, Remove keeps the text',
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 13 save and reopen: styles, table, section break and list survive',
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 8 layout galleries: Next Page section break, Mirrored margins, A5',
      'docs-word-interaction-smoke.spec.ts › docs Word interaction smoke › 9 paste: Keep Text Only drops bold, the context menu Paste keeps it',
    ],
  },
  {
    reason: '#23 will fix it',
    because:
      'the menu button stays on the screen in Focus, inside the ribbon that the test expects to be hidden',
    fails: ["locator('.ribbon')).toBeHidden()"],
    tests: [
      'docs-menu-command-state.spec.ts › Focus, Number, Text Direction, Sort, Rename and Move run from the places Word has them in',
    ],
  },
  {
    reason: '#23 will fix it',
    because: 'it opens a second document from the first',
    fails: ['docs-word-keys-leftovers.spec.ts:409'],
    tests: [
      'docs-word-keys-leftovers.spec.ts › the menu bar shows the shortcut the open document assigns, and not in another document',
    ],
  },
  {
    reason: '#21 will fix it',
    because: 'the page does not pass on the unit chosen in the preferences',
    fails: ['docs-measurement-units.spec.ts:116'],
    tests: [
      'docs-measurement-units.spec.ts › docs measurement unit preference › ruler, margin dialog and indent fields follow the chosen unit',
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
]
