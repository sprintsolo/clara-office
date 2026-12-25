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
    because: 'it expects the Translate… context menu entry of the built-in AI',
    fails: ['slides-format-leftovers.spec.ts:780'],
    tests: [
      "slides-format-leftovers.spec.ts › a table's own right-click menu follows PowerPoint, Save as Picture writes it out, and Tab past the last cell adds a row",
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because:
      'without the 360px built-in AI sidebar the wider stage chooses a fit zoom where nudging the rotated member rounds outer chExt cy to 2743201 instead of 2743200 (the desktop application produces 2743201 at the same stage width)',
    fails: ['slides-nested-group-members.spec.ts:251'],
    tests: [
      'slides-nested-group-members.spec.ts › a shape in a group inside a group is picked by a click, moved, typed in and filled where it stands',
    ],
  },
  {
    reason: 'it tests the built-in AI',
    because: 'it expects the built-in AI group on the Home ribbon',
    fails: ['slides-style-pick-keeps-text-edit.spec.ts:294'],
    tests: [
      'slides-style-pick-keeps-text-edit.spec.ts › at the minimum window width every tab fits or scrolls under its edge arrow, and the AI group stays on the band (with the menu bar)',
      'slides-style-pick-keeps-text-edit.spec.ts › at the minimum window width every tab fits or scrolls under its edge arrow, and the AI group stays on the band (menu bar hidden)',
    ],
  },
  {
    reason: '#38 will fix it',
    because: 'Presenter View does not open a second audience window yet',
    fails: ['Test timeout of 180000ms exceeded.'],
    tests: [
      'slides-show-commit-linked-deck-audience-menu.spec.ts › the audience window of Presenter View has the show menu on right-click, and the presenter carries out what is picked',
    ],
  },
  {
    reason: '#40 will fix it',
    because: 'it reads or writes the system clipboard',
    fails: ['the page gives a test no electron.clipboard'],
    tests: [
      'rtl-slides-png-export.spec.ts › a PNG export under ar is byte-equal to the same export under en',
      'slides-clipboard-image.spec.ts › Slides copy provides an OS image while internal paste stays editable and stale captures are rejected',
      'slides-group-member-copy-paste.spec.ts › a copied member pasted while it is still selected lands on the slide, not in its group',
      'slides-group-members-fields.spec.ts › a field copied or cut with a selection over two paragraphs is a field again in another text box, in a table cell and where it was cut',
      'slides-paste-painter-preview.spec.ts › Paste Special pastes a copied object as an object or as a picture, and text into the text being edited',
    ],
  },
  {
    reason: '#41 will fix it',
    because:
      'picture compression and template thumbnail encoding need image decoding and resizing in the worker',
    fails: [
      'nativeImage.resize is not available in the browser',
      'nativeImage.toBitmap is not available in the browser',
      'slides-compress-fills-layouts.spec.ts:183',
      'slides-file-tools.spec.ts:851',
    ],
    tests: [
      'slides-compress-fills-layouts.spec.ts › Compress Pictures on the whole file resamples a picture fill and a layout picture, and one Undo restores them',
      'slides-compress-fills-layouts.spec.ts › a selected shape offers Picture Format, and Selected pictures only compresses the picture that fills it',
      'slides-compress-fills-layouts.spec.ts › Compress Pictures runs in Slide Master view, takes the slide background, and rewrites an opaque PNG as a JPEG at On-screen',
      'slides-compress-fills-layouts.spec.ts › Compress Pictures runs in Handout Master and Notes Master view on the picture selected there',
      "slides-file-tools.spec.ts › New from Template… lists the templates folder with each template's preview",
    ],
  },
  {
    reason: '#52 will fix it',
    because: 'live light/dark theme switching is not wired into the browser runtime yet',
    fails: ["Cannot read properties of undefined (reading 'setTheme')"],
    tests: [
      'theme-visual-slides.spec.ts › slides chrome darkens while the slide canvas stays paper-white',
    ],
  },
  ...(process.platform === 'darwin'
    ? ([
        {
          reason: 'it does not pass in the desktop application either',
          because: 'sends Control+p on macOS, where show-keys.ts binds the pen shortcut to Meta+p',
          fails: ['slides-canvas-show-keys.spec.ts:253'],
          tests: [
            'slides-canvas-show-keys.spec.ts › the show takes N, P, Delete, H, =, the pen chord and - as PowerPoint for Mac does',
          ],
        },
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
