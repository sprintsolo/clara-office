# Following GenOffice

The `upstream` branch is an exact mirror of GenOffice's `main`. None of our commits go there. A new version reaches `main` as one pull request that merges `upstream`.

```bash
git remote add upstream https://github.com/genspark-ai/genoffice.git   # once
git remote set-url --push upstream DISABLED                            # we never push there

git fetch upstream main
git push origin upstream/main:upstream                                 # fast-forward only
git switch -c sync/<date> origin/main
node web/scripts/upstream.mjs merge                                    # merge, resolving what we own
```

`merge` merges `origin/upstream` without committing. It keeps our version of the files listed under `replaced` in `web/upstream.json`, keeps the files under `removed` deleted, and records the new `base` commit. It leaves every other conflict to you. Such a conflict can only be in a file listed under `patched`, so read the reason there first: the patch may no longer be needed.

Before committing the merge:

1. Set `"release"` in `web/upstream.json` to the latest GenOffice `v*` tag at or before `origin/upstream`.
2. Check upstream changes to `replaced` files — especially `git diff <old-base>..origin/upstream -- NOTICE` — and copy any new GenOffice third-party attributions into the GenOffice section of our `NOTICE`.
3. Commit the merge, then run `node web/scripts/upstream.mjs check` (it requires `base` to be in the history of `HEAD`).

## Updating dependencies and building

If `package-lock.json` or any workspace `package.json` changed, reinstall root packages before building:

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
```

If `apps/sheets/native/xlsx-engine/` changed, refresh `web/engine/Cargo.lock` when `Cargo.toml` changed and rebuild the WebAssembly engine before building `web`:

```bash
cargo +1.90.0 metadata --format-version 1 --manifest-path web/engine/Cargo.toml >/dev/null
cd web && npm run build:engine
```

Then run the checks in [CONTRIBUTING.md](../CONTRIBUTING.md):

- **Missing runtime APIs or stub exports.** If the build reports a missing export on a module under `web/runtime` or `web/runtime/stub/`, or a test reports a missing Electron/Node property (such as a `session.defaultSession` event method or `process.platform` in a preload), add it in `web/runtime/`. When GenOffice adds identity checks across wrapped contexts (such as `editedBetween` in `apps/docs/src/renderer/file-actions.ts`), make sure wrappers under `web/runtime/stub/` preserve object identity for unchanged refs across `settleFontSettings()` calls.
- **Built-in AI.** If the build says that nothing in an editor carries a mark of the built-in AI, or fails to strip a refactored AI component, inspect how GenOffice renders that control now and update `web/vite.config.ts`, or `web/pdf-build.ts` for the PDF editor (and `web/without-built-in-ai.ts` if a new JSX shape appears). Also check `web/apps/{docs,sheets,slides}-menu.ts` when GenOffice moves an AI entry into an application menu, compare `web/apps/pdf-menu.ts` with the PDF menu in `apps/shell/src/main/index.ts`, and run `web/tests/browser/without-ai.spec.ts` and `web/tests/browser/docs.spec.ts` (including collapsed ribbons) to catch any AI control that dropped its class mark.
- **Interface text, fonts, and build guards.** If the build names a table of interface text, update `splitInterfaceText` in `web/vite.config.ts`. If it names a font declaration, compare `web/chinese-fonts-on-demand.ts` with GenOffice's file; when the Chinese fonts themselves changed, run `uv run web/scripts/chinese-font-parts.py`. If `skip-prosemirror-selection.ts` or `jszip-message-channel.ts` stops finding its pattern, inspect the updated dependency.
- **Fonts and forms of the PDF editor.** Each test under `GenOffice alone` in `web/tests/pdf-korean-fields.test.ts` and `web/tests/pdf-own-fonts.test.ts`, and "the fields of GenOffice still cover the text of their page" in `web/tests/browser/pdf-korean.spec.ts`, shows a problem that GenOffice has and we prevent. One that fails says that GenOffice has solved it. Then remove our part and the test:
  - Korean values and lists: `draw-fields.ts`, `field-font.ts` and `drawn-letters.ts` in `web/pdf/`, and `drawFieldsWithOwnFonts`.
  - Other programs that are asked to draw values which the file shows: `drawAllInsteadOfAsking` in `web/pdf/draw-fields.ts`.
  - The font of a form that is replaced, and the size of a new field: `keepingFontOfField` there.
  - Letters cut off in a field of several lines: `fitted` there.
  - The code of a choice that is drawn instead of its name: `shownIn` there.
  - Values that are left out silently: `web/apps/pdf-letters-without-font.ts`, and `noticingFailedFonts` and `stopIfFontFailed` in `web/runtime/pdf-fonts.ts`.
  - New texts that share a font: `insertByName` in `web/apps/pdf-font-choice.ts`.
  - The covered text: `web/apps/pdf-form-layer.css`.

  `web/pdf/draw-fields.ts` wraps a private method of `pdf-lib` (`updateWidgetAppearance`). When `pdf-lib` gets another version, the same test files show whether it still fits.

- **The packages in `web/library`.** `npm run build:library` stops with "nothing imports ... any more" when a module of ours no longer takes the place of the one that it is meant for. Look for where GenOffice or the dependency does that work now, and change the entry in `web/library/files/build.mjs`, or remove it with our module when it is no longer needed.
- **What GenOffice does not do for a PDF yet.** `web/library/files/tests/pdf-genoffice.test.ts` runs GenOffice's code without ours and expects each problem to be there. A test that fails means that GenOffice, or the PDFium that it brings, has solved it. Then remove ours, and the test with it:
  - "does not say that a PDF needs more memory" and "draws nothing, and says nothing": `assertEnoughMemory` and what it listens to in `web/library/pdf/pdfium.ts`. Only when both fail.
  - "draws no Korean text": `web/library/pdf/fonts.ts`.
  - "of which only the attachments are locked": `locksOnlyAttachments` in `web/library/files/pdf/lock-kinds.ts`.
- **What GenOffice does not do for an edited PDF yet.** `web/library/files/tests/pdf-edit-genoffice.test.ts` saves with GenOffice's code without ours. A test that fails means that GenOffice has solved it. Then remove ours, and the test with it:
  - "says nothing about what it leaves out", for each kind of edit: the check of that kind in `effectOf` of its rule in `web/library/files/pdf/edits.ts`, and for a text beyond the edge of the page `isCut` in `check.ts`, once GenOffice names what it left out in its answer as it does for text. Turn that answer into `failed` in `save.ts` beside it.
  - "says nothing about a look that it leaves out": `wrongTextEdit` there.
  - "puts a note where nobody sees it": `assertOnPage` there, and `isOnPage` in `check.ts`.
  - "makes a comment of its own of an answer to none": `answeredBy` in `edits.ts`.
  - "writes an address with a bracket or in Korean as another one": `addressOf` there.
  - "writes the label of a measure in Latin letters only": `SAME_BYTE_IN_WINANSI` there, and its limit in `capabilities`.
  - "drops the commas of the keywords" and "leaves the old title in the metadata": `setPropertiesAsGiven` in `web/pdf/properties-in-xmp.ts`, and its call in `web/library/files/pdf/whole-file.ts`. The editor uses the rest of that module.
  - "changes a form with a new note", both tests: `FORM_WITHOUT_FIELDS` in `web/library/files/pdf/save.ts`. When it keeps the XFA of a form that makes the pages, `MADE_BY_XFA` in `editing.ts` stays all the same, because nobody sees the edit.
  - "writes a name with a small hexadecimal digit as another one": `web/pdf/names.ts`. It wraps a function of `pdf-lib`, so look there as well.
  - "loses the spaces of a changed text, and says nothing": `unreadable` in `look.ts` and `check.ts`.
  - "puts the end of a changed text where its space was": `hasItsSpaces` in `letters.ts`.
  - "leaves a gradient where it was on a page of another size": `web/pdf/patterns.ts`, and its call in `resize` of `web/library/files/pdf/file-edits.ts`.
  - "leaves a page out of its sheet whose corner is not at 0, 0": `moveCornersToZero` in `web/pdf/drawn-annotations.ts`.
  - "crops no page that is not there, and says nothing": nothing to remove. `pageOf` in `rule.ts` also serves the other edits.
  - "changes the colours of a page with a changed text": `pictures.ts`, and what `check.ts` and `look.ts` do with it.
  - "moves the other cells of a row with a changed text": the comparison stays, because it also shows that an edit did what it was asked for. Remove only the sentence about it in the README of the package.
  - "takes the tags from a changed text": `hasLostTags` and `lost` in `check.ts`. Make a loss of tags `failed` then.
  - The maintainer keeps the tests for `dropWhatIsGone` and `FORMATTED_CONTENTS` in `whole-file.ts`, and runs them against `origin/upstream`.
- **What GenOffice does not do for the pages of a PDF yet.** `web/tests/pdf-compose-genoffice.test.ts` joins and divides files with GenOffice's code without `composePdf` in `web/pdf/compose.ts`. A test that fails means that GenOffice has solved it, for one of the ways to change pages. When it has for all of them, remove ours, and the test with it. When nothing is left, GenOffice's own functions take the place of `composePdf` in `clara-office-files`, and in the editor `web/apps/pdf-pages.ts` goes with the functions of `web/runtime/stub/pdf-save-pdf.ts` that call it:
  - "without its bookmarks", "without what belongs to them" and "has bookmarks that lead to the wrong place": `outline.ts` in `web/pdf/compose`.
  - "without its fields in the form": `form.ts` there.
  - "without the files that are attached to it": `attachments.ts` there.
  - "with links that lead to pages of the first file" and "with links that lead to the wrong page": `destinations.ts` there. "without the first part of the addresses of its links": `completeAddresses` in it.
  - "without its page labels", "gives the pages behind it the labels of others" and "gives a page that it moves the label of another": `labels.ts` there.
  - "says nothing about the older form that it leaves out": `dropXfa` in `form.ts` there, once GenOffice names it in its answer, and `noteXfaFormThatSavingDrops` in `web/apps/pdf-pages.ts`.
  - "takes pages without the form that makes them, and says nothing": `arePagesMadeByXfa` in `form.ts` there, and `PagesMadeByXfa`.
  - "puts a new field in the wrong place on a page that is turned left": `TURNS` in `web/library/files/pdf/page-edits.ts`, which turns such a page to the right instead.
  - The maintainer keeps the tests for `layers.ts`, `reduce.ts`, `shown.ts`, `tags.ts`, `fill-records.ts` and `dropSignatures` in `form.ts` there, and runs them against `origin/upstream`.
- **The redaction of a PDF.** `web/pdf/redact.ts` runs after GenOffice's `redactPdf` in `apps/pdf/src/main/redaction.ts`, and needs its fields, its limit of areas in one call (`MAX_REDACTION_REGIONS`) and the wording of its two refusals (`CANNOT_REDACT`). Compare that file with the last version, and also what `savePdfToPath` in `apps/pdf/src/main/save-pdf.ts` does before and after it, because ours calls only `redactPdf`. The maintainer keeps a private test for each protection in `web/pdf/redact`, and runs them with the new version. When a test says that GenOffice does the same by itself, remove ours. Then run `web/tests/pdf-redact*.test.ts`, `web/tests/browser/pdf-redact.spec.ts` and `web/library/files/tests/pdf-redact.test.ts`. In the editor, `web/apps/pdf-redaction.ts` and `savePdfToPath` in `web/runtime/stub/pdf-save-pdf.ts` put it in the place of GenOffice's, with the form fills that `resultingStaticFormFills` in `save-pdf.ts` leaves out for an area.
- **What GenOffice does not do for a locked PDF in the editor yet.** `web/tests/pdf-lock-genoffice.test.ts` does the same for the PDF editor:
  - "saves no edit of a PDF whose trailer has the lock itself": `emptyPdfWith` in `web/pdf/lock.ts`.
  - "without an ID so that no password opens it": the line about the ID in `encryptDocumentWithOriginalProtection` there.
  - "does not unlock a PDF with an attachment that it has saved" and "cuts the end of a locked stream": `unlockedByPdfium` there, with `sayWhatMetadataSays` and `forgetFormerLock`, which tidy up after PDFium. Only when both fail.
  - "writes compressed metadata without saying that it is compressed": `sayWhatMetadataSays` there.
  - "makes no new file from the pages of a locked PDF": `web/apps/pdf-locked-again.ts`, which `web/runtime/stub/pdf-save-pdf.ts` and `web/apps/pdf-smaller.ts` use.
  - "changes no page of a locked PDF at once": `editPdfFile` in `web/runtime/stub/pdf-save-pdf.ts`, as far as it cuts and resizes pages.
  - "cannot compare with a locked PDF": `web/apps/pdf-compare.ts` and its question in `web/runtime/stub/pdf-app.tsx`.
  - `web/tests/pdf-sheets-genoffice.test.ts` does the same for `Merge pages`: `mergePagesBytes` in `web/runtime/stub/pdf-save-pdf.ts` and in `web/library/files/pdf/file-edits.ts`, with `web/pdf/drawn-annotations.ts`.
  - "opens no locked PDF for printing": `openPdfFile` in `web/runtime/stub/pdf-open-document.ts`.
  - "finds no pictures and checks no text in a locked PDF": `readUnlockedCopies` in `web/apps/pdf-lock.ts`.
  - "cannot check its own save of a PDF whose texts are not locked": `unlockedIfPdfiumRefusesLock` in `web/pdf/lock.ts`, with `web/runtime/stub/pdf-text-edit.ts` and `pdf-image-edit.ts`.
  - When GenOffice's `pdf-crypt.ts` changed, compare it with `web/pdf/lock.ts` and remove what is no longer needed there. When GenOffice asks for the password of the owner while a document is open, use its way and remove `askForOwnerPassword` in `web/apps/pdf-open.ts` with the question in `web/runtime/stub/pdf-app.tsx`. The maintainer keeps the tests for the other rules about protection in `web/pdf/lock.ts` and `web/runtime/stub/pdf-protection-dialog.tsx`, and runs them against `origin/upstream`.
- **Command line.** If `npm run build:cli` says that a GenOffice file "no longer says" something, read the new text and update `web/cli/text.mjs`; also check for new commands and conversions in `web/cli/commands.ts`.
- **Third-party notices.** If a build stops at other people's work without an entry, inspect the file: add genuinely third-party code or generated assets to `COPIED` in `web/scripts/copied.mjs` (with license and source), or add a targeted exemption to `NOT_COPIED` if it is only a comment or URL.
- **Pictures and properties of a PDF.** The tests under `GenOffice alone` in `web/tests/pdf-pictures.test.ts` and `web/tests/pdf-properties.test.ts` work in the same way:
  - The old title and author that other programs show: `web/pdf/properties-in-xmp.ts`. It wraps methods of `pdf-lib`.
  - Half transparent pictures that become lighter: `createFromBitmap` in `web/runtime/image.ts` then has to read multiplied colors, as Electron does.
- **Text recognition.** The tests under `GenOffice alone` in `web/tests/text-recognition.test.ts` work in the same way:
  - Words in columns and tables that are saved beside their places: `web/ocr/ocr-bake.ts` and its entry in `web/ocr/build.ts`.
  - A page that is not drawn while the tab is behind another one: `renderPageForOcr` in `web/ocr/ocr-layer.ts`.
  - An engine that breaks at every page and counts as pages without text: `failures` in `web/ocr/ocr-layer.ts`.
  - Recognized words that are not saved yet when something is redacted: `web/ocr/recognized-words.ts` and `requestRedactionSaveAs` in `web/runtime/stub/pdf-ribbon.tsx`.
  - Recognized Korean text in a font without Korean letters: the changes to `packages/pdf2docx/src/ocr.ts` in `web/ocr/build.ts`.
  - A tilted table that falls apart when it is converted, also after its words were saved: `'levelled'` in `web/ocr/`, and the change to `packages/pdf2docx/src/extract/index.ts` in `web/ocr/build.ts`.

  The build stops when one of these two files changed there. `web/ocr/ocr-layer.ts` follows `renderPageForOcr` and counts on `App.tsx` to end a pass and start the next one in the same task, so compare it when these changed. The browser test that saves during a pass fails when the second no longer holds.

- **Korean letters on pictures.** The build stops when `SignatureDialog.tsx`, `stamps.ts` or `static-form-fill.ts` names its fonts in another way. Change `koreanLettersOnPictures` in `web/pdf-build.ts` then. `web/apps/pdf-letters-on-pictures.ts` finds the dialogs by their class names, and the browser test for Korean letters fails when these change.
- **Text that an agent changed in a PDF.** The build stops when `App.tsx` of the PDF editor takes the text of an agent, or asks for the picture of a changed page, in another way. Change `textOfAgentsAsSaved` in `web/pdf-build.ts` then. `web/tests/browser/pdf-agent-text.spec.ts` shows whether GenOffice needs it still, for two things. When it shows the edits of its AI as they are saved, remove `probeOf`, `showWhileDragged`, `web/runtime/stub/pdf-text-edit-preview.ts` and `renderPagePreviewPng` in `web/runtime/stub/pdf-image-edit.ts`. When it refuses an edit that a save would leave out, remove `withOthers` and `validateTextEdits` in `web/runtime/stub/pdf-text-edit.ts`.
- **Attachments of a PDF.** `web/pdf/attachments.ts` works around GenOffice's `applyAttachments`. The maintainer keeps the test that asks the new GenOffice whether it is still needed.
- **Conversions of a PDF.** `web/apps/pdf-convert.ts` follows `exportPdfAsDocxLocal`, `exportPdfAsPptxLocal` and `exportPdfAsXlsxLocal` in `apps/shell/src/main/index.ts`, and `pdf-hidden-word.ts` follows `exportDocsHeadless`. Compare them when these changed. `web/apps/pdf-convert-labels.ts` holds the texts of that shell, and ours at the end of each language. `web/apps/pdf-unlocked-file.ts` holds rules for a file that is made from a protected PDF. The maintainer keeps the tests that ask the new GenOffice for each rule, and runs them against `origin/upstream`. When GenOffice holds to a rule by itself, remove ours.
- **Signatures of a PDF.** `web/pdf/` and `web/apps/pdf-sign.ts` hold rules for checking and making signatures. The maintainer keeps the tests that ask the new GenOffice for each rule, and runs them against `origin/upstream`. When GenOffice holds to a rule by itself, remove ours. If the build says that the dialog for signing decides in another way whose certificates it offers, read `apps/pdf/src/renderer/CertSignDialog.tsx` and update `certificatesFromFilesOnly` in `web/pdf-build.ts`.
- **Edits of a signed PDF, passwords that the library and the editor set, and pages with a hidden layer.** `web/library/files/pdf/signed.ts`, `web/pdf/protection-problem.ts` and `web/pdf/layers.ts` hold rules of their own. The maintainer keeps the test that asks the new GenOffice for each rule. When GenOffice holds to a rule by itself, remove ours.
- **Places of what is found in a PDF.** `web/runtime/stub/pdf-search.ts` follows `searchInIndex`, `findPatternsInIndex` and `patternMarks` in `apps/pdf/src/renderer/search.ts`, and gives them one item for each page to learn the range of a hit. Compare it when that file changed. The maintainer keeps the test that asks the new GenOffice whether it is still needed. The build stops when `applyTextInserts` in `apps/pdf/src/main/text-edit.ts` places a text in another way. Change `web/ocr/build.ts` then.
- **Unit guards and command inventories.** Run `cd web && npm test && npm run test:cli`. Update `web/tests/docs-questions.test.ts` for newly added preload IPC channels or imports, `web/tests/kept-names.test.ts` (`web/runtime/kept-names.ts`) for new `localStorage` keys, `web/apps/docs-viewing-commands.ts` / `web/apps/sheets-viewing.ts` if viewing mode needs new read-only commands, and `web/tests/compare/commands/{,sheets/,slides/}specs.ts` when GenOffice adds or removes editor commands.

## GenOffice's own tests and desktop comparison

Before merging the sync pull request, run GenOffice's own unit tests against the merged tree (limit workers with `VITEST_MAX_WORKERS=2` and shard `@genoffice/docs` on 16 GB machines):

```bash
npm test -w @genoffice/docs            # Word editor unit tests (shard or raise memory if needed)
RUSTUP_TOOLCHAIN=1.90.0 npm test -w @genoffice/sheets   # Rust engine tests, sidecar build, and Excel unit tests
npm test -w @genoffice/slides          # PowerPoint editor unit tests
npm test -w @genoffice/pdf             # PDF editor unit tests
npm test -w @genoffice/docx-engine
npm test -w @genoffice/doc2docx
npm test -w @genoffice/compound-file
npm test -w @genoffice/odf2ooxml       # not included in the root npm test script
npm test -w @genoffice/zip-gate
npm test -w @genoffice/file-parse
npm test -w @genoffice/font-metrics
npm test -w @genoffice/html2docx
npm test -w @genoffice/electron-utils
npm test -w @genoffice/pptx-engine
npm test -w @genoffice/pptx-ops
npm test -w @genoffice/pptx-render
npm test -w @genoffice/ppt2pptx
npm test -w @genoffice/xlsx-gateway
npm test -w @genoffice/ui
npm test -w @genoffice/i18n
npm test -w @genoffice/pdf2docx
npm test -w @genoffice/pipelines
```

Next, check `git diff <old-base>..origin/upstream -- e2e/helpers.ts` and re-export or mirror any new helpers or launch options in `web/tests/upstream/helpers.ts`, then run GenOffice's screen tests for Word, Excel, PowerPoint and PDF:

```bash
cd web && npm run test:upstream        # GenOffice's screen tests for Word, Excel, PowerPoint and PDF
```

When `test:upstream` fails because a previously listed test now passes, remove it from `web/tests/upstream/exceptions.ts` (or `sheets-exceptions.ts` / `slides-exceptions.ts` / `pdf-exceptions.ts`); only add an exception for a reason documented in [CONTRIBUTING.md](../CONTRIBUTING.md), after confirming desktop-side failures in the desktop build.

Finally, build the GenOffice desktop checkout at the new `base` commit (`RUSTUP_TOOLCHAIN=1.90.0 NODE_OPTIONS=--max-old-space-size=4096`, building `@genoffice/docs`, `@genoffice/sheets`, `@genoffice/slides`, and `@genoffice/pdf` as in [CONTRIBUTING.md](../CONTRIBUTING.md)) and run the desktop comparison and speed/memory checks:

```bash
export GENOFFICE_DESKTOP=/path/to/genoffice-at-base
export BROWSER_CHANNEL=chrome
cd web
npm run compare
npm run compare -- --speed --long-use
npm run compare:commands               # optional full command parity (or :sheets / :slides)
```

Do not push GenOffice's tags. Tags in this repository are clara-office releases.
