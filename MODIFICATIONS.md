# Modifications

clara-office is a modified version of [GenOffice](https://github.com/genspark-ai/genoffice)
(Copyright 2026 Mainfunc, Inc., Apache License 2.0). This file is the statement of changes
that section 4(b) of the license asks for.

- **Base.** The GenOffice commit this tree is built on is recorded in
  [`web/upstream.json`](web/upstream.json) (`base`), and the `upstream` branch mirrors GenOffice
  without any commit of ours.
- **Added.** Everything under `web/`: the browser runtime, a Korean font for PDF files made from three others, the page and worker entries, the
  WebAssembly wrapper around the workbook engine, the command line, and their tests. The build of the
  command line changes GenOffice's texts, in memory, as `web/cli/text.mjs` lists. At build time,
  `web/vite.config.ts` (with `web/pdf-build.ts` for the PDF editor) resolves Electron, Node.js, and selected GenOffice modules to browser
  implementations under `web/runtime/`, and applies in-memory source transforms (with
  `web/apps/*-without-ai.ts` removing remaining built-in AI commands and messages at startup):
  - `web/without-built-in-ai.ts` (Word, Excel, PowerPoint, PDF): strips GenOffice's built-in AI
    components, menu entries, commands, and triggers (and, in Word, a few desktop-only commands and
    tips listed in `web/vite.config.ts`, such as arranging windows and exporting page images)—along
    with wrappers, separators, or labels left empty—because the browser port omits the server-backed
    assistant and multi-window desktop actions.
  - `web/menu-button.ts` (Word, Excel, PowerPoint, PDF): inserts the application menu button before the
    first quick action in each editor's ribbon tab row, because browser pages have no native desktop
    menu bar.
  - `web/own-name.ts` (Word, Excel, PowerPoint, PDF, pages and workers): replaces GenOffice's application
    name with `Clara Office` in user-visible string literals (window titles, dialogs, menus,
    document metadata, the author of PDF comments, and split interface texts) so the port uses its own name.
  - `web/ocr/build.ts` (PDF, workers): names a font with Korean letters for the recognized text of a
    converted scan, lets a scan whose words were recognized and saved here be read again for the
    conversion so that a tilted table stays one, and takes the runtime of the recognition compressed.
  - `web/single-carlito-fonts.ts` (Excel, PowerPoint): extracts the Carlito `@font-face` rules from
    the stylesheets and exposes those rules and the four font files as a virtual module so
    `web/runtime/carlito-fonts.ts` installs them from `blob:` URLs, downloading each font file once
    instead of repeatedly across families and PowerPoint's worker.
  - `web/split-interface-text.ts` (Word, page and worker): splits the 23-language interface text
    tables into lazy per-language modules so the initial download includes only English, Chinese
    (keys), and the chosen language.
  - `web/chinese-fonts-on-demand.ts` (Word): inlines `fonts.generated.css` into `fonts.css` and
    splits the `@font-face` declarations of the two Chinese fonts so Han characters are fetched only
    when a document contains them (serving a smaller subset without Han for punctuation and
    symbols), and rewrites the two font-availability checks so opening a document does not trigger
    downloading those fonts just to probe them.
  - `web/skip-prosemirror-selection.ts` (Word): skips `.ProseMirror` roots in `react-dom-client`'s
    `contentEditable` selection snapshotting before commits, avoiding full-document DOM walks on
    every React render where ProseMirror owns its own selection.
  - `web/jszip-message-channel.ts` (Word): skips the `window.postMessage` branch in JSZip's bundled
    `setimmediate` polyfill so it falls through to `MessageChannel`, avoiding global `window`
    message broadcasts during long sessions.
- **Replaced.** The project documents and the GitHub configuration (`replaced` in
  `web/upstream.json`), because they describe this project.
- **Removed.** GenOffice's translated READMEs and README artwork, and the `ee/` directory, which carries a different license (`removed` in `web/upstream.json`).
- **Patched.** GenOffice source files that we changed, and the few that we added beside them, are
  listed one by one with the reason under `patched` in `web/upstream.json`. Each of them carries a
  `Modified by clara-office` comment. CI fails when a changed GenOffice file is missing from that
  list.
