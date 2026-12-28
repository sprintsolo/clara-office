import type { ExceptionGroup } from './exceptions'

export const slidesExceptions: ExceptionGroup[] = [
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot rename or move a file on the disk',
    fails: ['slides-file-tools.spec.ts:160'],
    tests: [
      'slides-file-tools.spec.ts › File > Properties writes summary and custom properties; Rename… and Move… take the file along',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot launch an external application to edit an embedded object',
    fails: ['the page gives a test no electron.shell'],
    tests: [
      'slides-group-member-object.spec.ts › a double-click opens an embedded document two groups deep, and its saved file and picture come back into the member',
      'slides-object-display-as-icon.spec.ts › Insert > Object shows a document as its content, redraws it when the file comes back, and keeps the icon when asked',
      'slides-object-display-as-icon.spec.ts › Insert > Object shows a worksheet and a presentation as content',
      'slides-object-display-as-icon.spec.ts › Insert > Object embeds any other file as a Package object that opens after a yes, and turns a script away',
      'slides-r6-leftovers.spec.ts › Insert > Object makes a new object from the dialog, and what its app saves comes back into the deck',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot enumerate windows of other applications with desktopCapturer',
    fails: ['the page gives a test no electron.desktopCapturer'],
    tests: [
      'slides-insert-review.spec.ts › Insert: Screenshot of a window and a screen clipping, an embedded Object, and Record Audio',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a browser page prints through window.print rather than Electron main-process print handlers',
    fails: ['the page gives a test no electron.ipcMain'],
    tests: [
      'slides-master-guides-print.spec.ts › Header/Footer… from Print: after OK and after Cancel the preview shows pages again and every layout prints',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot intercept a hidden Electron print BrowserWindow',
    fails: ['the page gives a test no electron.app.on'],
    tests: [
      'slides-master-guides-print.spec.ts › an edit made from Print reaches the preview and the printout: the handout and notes header, and a slide footer',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it opens a second presentation from the disk through the OS open-file event',
    fails: ['the page gives a test no electron.app.emit'],
    tests: [
      'slides-notes-handout-master.spec.ts › Handout Master: Slides Per Page and Handout Orientation reach the file, the notes master and the print dialog',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'a browser page cannot follow links to other files or presentations on the disk',
    fails: ['the page gives a test no electron.shell'],
    tests: [
      'slides-r6-leftovers.spec.ts › Action Settings links to a slide of another presentation and to a file, and the show asks before it opens the file or plays the presentation',
      'slides-show-commit-linked-deck-audience-menu.spec.ts › a link to a slide of another presentation plays that presentation in the show, comes back after its end screen or on Esc, and keeps its ink in that file',
      "slides-show-commit-linked-deck-audience-menu.spec.ts › Presenter View plays a presentation a link leads to in both of its windows, with that presentation's notes and counter, and comes back to the link's slide",
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a browser page cannot open another presentation file on the disk linked by relative path',
    fails: ['slides-show-commit-linked-deck-audience-menu.spec.ts:558'],
    tests: [
      'slides-show-commit-linked-deck-audience-menu.spec.ts › a kiosk show plays a presentation it links to as a kiosk too, and its end screen stays until a click goes back to the link',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: "GenOffice's whiteboard editor is out of scope for clara-office",
    fails: ['the page gives a test no window at ://whiteboard/'],
    tests: [
      'whiteboard-insert-into-docs-slides.spec.ts › the whiteboard inserts a picture of the board into a new document and a new presentation',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the Translate… context menu entry of the built-in AI',
    fails: ['Test timeout of 240000ms exceeded.'],
    tests: [
      'slides-file-tools.spec.ts › Tools: Set Proofing Language, AutoCorrect as you type, and the Thesaurus on a picked word',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because:
      'without the built-in AI sidebar the wider .stage-wrap places sb.x + 4 on the margin outside the slide canvas (and the menu assertion below expects the built-in AI Translate… entry)',
    fails: ['slides-format-leftovers.spec.ts:750', 'slides-format-leftovers.spec.ts:781'],
    tests: [
      "slides-format-leftovers.spec.ts › a table's own right-click menu follows PowerPoint, Save as Picture writes it out, and Tab past the last cell adds a row",
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a standalone page cannot reopen files from the user disk, so Open Recent is left out unless an embedding application supplies it',
    fails: ['slides-reuse-slides-outline.spec.ts:185'],
    tests: [
      'slides-reuse-slides-outline.spec.ts › File starts with New Presentation, New from Template, Open and Open Recent, which lists the deck just opened',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the built-in AI group on the Home ribbon',
    fails: ['slides-style-pick-keeps-text-edit.spec.ts:733'],
    tests: [
      'slides-style-pick-keeps-text-edit.spec.ts › at the minimum window width every tab fits or scrolls under its edge arrow, and the AI group stays on the band (with the menu bar)',
      'slides-style-pick-keeps-text-edit.spec.ts › at the minimum window width every tab fits or scrolls under its edge arrow, and the AI group stays on the band (menu bar hidden)',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because: 'it opens a second Electron window without the editor and pastes there',
    fails: ['browserContext.waitForEvent'],
    tests: [
      'slides-clipboard-image.spec.ts › Slides copy provides an OS image while internal paste stays editable and stale captures are rejected',
    ],
  },
  {
    reason: 'this project has its own name',
    because: 'it expects "GenOffice Slides Object" in the list of Paste Special',
    fails: ['+   "Clara Office Slides Object",'],
    tests: [
      'slides-paste-painter-preview.spec.ts › Paste Special pastes a copied object as an object or as a picture, and text into the text being edited',
    ],
  },
  {
    reason: 'a browser cannot do it',
    because:
      'a browser tab keeps no recovery copy on disk, so New from Template… asks before discarding unsaved edits',
    fails: ['slides-file-tools.spec.ts:871'],
    tests: [
      "slides-file-tools.spec.ts › New from Template… lists the templates folder with each template's preview",
    ],
  },
  ...(process.platform === 'darwin'
    ? ([
        {
          reason: 'it does not pass in the desktop application either',
          because: 'GenOffice skips this test on macOS',
          skips: 'macOS switches masters from the menu bar',
          tests: [
            'slides-ppt-leftovers.spec.ts › without a menu bar the master bar moves between the three masters',
          ],
        },
      ] satisfies ExceptionGroup[])
    : []),
]
