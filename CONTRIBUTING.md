# Contributing to clara-office

Thank you for helping. This document is all you need to build, test and send a change.

## Where a change belongs

clara-office is GenOffice plus a browser runtime. Most of this repository is GenOffice's code.

- **How Word, Excel, PowerPoint or PDF files are read, edited and saved, and how the editors look** comes from GenOffice. If the desktop application has the same problem, report it to [GenOffice](https://github.com/genspark-ai/genoffice/issues). We take the fix with the next merge.
- **Anything that only happens in the browser** belongs here, and the code goes in `web/`.
- We do not add editor features that GenOffice does not have. The exceptions are Korean spelling in Word, and the entry that takes the password of the owner of a PDF.

Change a GenOffice source file only when `web/` cannot solve the problem. If you must, keep the patch small, put a `Modified by clara-office` comment in the file, and add the file with the reason to `patched` in `web/upstream.json`. CI fails without it. GenOffice's own rules in [CLAUDE.md](CLAUDE.md) apply to its code.

[docs/architecture.md](docs/architecture.md) explains the design.

## Set up

You need Git, Node.js 22.12 or later, npm 10 or later, and Rust, installed with [rustup](https://rustup.rs). Open a new terminal after that, so that the build finds `cargo`. On Linux, Rust also needs a C compiler. The engine build installs its pinned Rust toolchain through rustup. The unit tests and the browser tests also run the packages in `web/library` on Node.js 26: install it with `nvm install 26`, or give the path of its program in `CLARA_OFFICE_NODE_26`. The README says how much memory and disk the build needs.

Fork the repository on GitHub and clone your fork whole, without `--depth`, because a check compares your files with a GenOffice commit in the history.

```bash
git clone https://github.com/<you>/clara-office.git
cd clara-office
git switch -c <your-branch> origin/main
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci   # GenOffice's packages; the desktop shell is not needed
cd web
npm ci
npm run build:engine                     # Excel engine to WebAssembly
npm run build
npm run preview                          # http://localhost:5180/sheets.html
```

`WEB_APPS=sheets npm run build` builds one editor, `npm run build:cli` only the command line, and `npm run build:library` the two packages in `web/library`, which `npm run build` leaves out and which need its pages. The build collects the licenses of everything it bundles. It stops at an npm package or a Rust crate whose license is not permissive, except the Korean dictionary, which ships as files of its own under the GPL-3.0, and at a file that looks like other people's work and has no entry in `web/scripts/copied.mjs`. Add the license and the source there, or say why the file is not copied. `npm run demo` serves the first page and the samples of the demo, whose sources are in `web/demo`, and `npm run package` makes the files of a release without publishing them. There is no hot-reloading server: the page and the worker need different replacements for the same modules, and Vite can only do that in a build.

## Checks

CI runs those of these that your change can break, and all of them after the merge. `web/scripts/ci-jobs.mjs` has the rules; a file that they do not name runs everything, and a build stops at a file whose change would not run its tests. Run the checks before you push:

```bash
cd web
npm run check          # format, lint, types, upstream list, public-text scan
npm test               # unit tests
npm run test:cli       # GenOffice's tests for its command line, on the WebAssembly engine
npm run build
npm run test:browser   # opens, edits and saves real files in Chromium
```

Before the first browser test run `npx playwright install chromium`, or set `BROWSER_CHANNEL=chrome` to use the Chrome you have. All of them take long. While you work, run only the files that cover your change. They are in `web/tests` and `web/tests/browser` and have the name of what they test, for example `docs-print.spec.ts` for printing from Word and `demo.spec.ts` for the demo:

```bash
npx vitest run tests/fs.test.ts
BROWSER_CHANNEL=chrome npx playwright test -c tests/browser edit-save.spec.ts
```

Give a browser test that takes more than a minute the tag `@slow`. CI runs those in shards of their own, because Playwright gives each shard the same number of tests, however long they take.

`readme.spec.ts` runs the code of both READMEs as it is printed there, so change the test only when the steps change.

A change that touches opening or saving needs a test that edits one place and shows that the rest of the file is unchanged.

If you patch a GenOffice source file, also run that package's own tests, for example `npm test -w @genoffice/sheets` from the repository root.

### GenOffice's screen tests

GenOffice's screen tests for Word (644), Excel (109), PowerPoint (275) and PDF (39) run against the built page with their files unchanged. Only the helper that starts the desktop application is replaced, by `web/tests/upstream/helpers.ts`. GenOffice writes some page edits of a PDF, such as `Page size`, to the file at once. The page keeps them until a save, so the helper writes them to the file for these tests. Use a Mac for the Word suite: some of its tests compare with values that Word gave there.

```bash
cd web
npm run build
npm run test:upstream                       # all of them
npm run test:upstream -- --project=docs     # Word's 644 tests
npm run test:upstream -- --project=sheets   # Excel's 109 tests
npm run test:upstream -- --project=slides   # PowerPoint's 275 tests
npm run test:upstream -- --project=pdf      # the 39 tests for PDF
npm run test:upstream -- docs-truths        # one file
```

`web/tests/upstream/exceptions.ts` (with `sheets-exceptions.ts` for Excel, `slides-exceptions.ts` for PowerPoint and `pdf-exceptions.ts` for PDF) lists every test that does not pass, by name, with the reason and what its failure says. The run fails when a test outside the list does not pass, when a test on the list passes, and when a test on the list stops for another cause. When a change makes a test pass, take the test off the list.

Before you list a test as failing in the desktop application too, run it there from the repository root:

```bash
npx install-electron                   # the setup above skipped it
npm run build -w @genoffice/docs       # or @genoffice/sheets, @genoffice/slides, @genoffice/pdf
npm run build -w @genoffice/shell
npx playwright test -c e2e/playwright.config.ts docs-truths
```

### The page beside the desktop application

One command opens the same Word, Excel or PowerPoint file in GenOffice's desktop application and in the built page, and reports what differs. Use it as evidence for a change that touches what a file looks like, what is calculated, what is saved, or how fast it is.

It runs on a Mac and needs the desktop application, built from the GenOffice commit in `web/upstream.json`. Build it once, next to this repository:

```bash
git worktree add --detach ../genoffice "$(node -p "require('./web/upstream.json').base")"
(cd ../genoffice && npm ci && npm run build -w @genoffice/docs && npm run build -w @genoffice/sheets && npm run build -w @genoffice/slides)
```

Then, after `npm run build` in `web`:

```bash
export GENOFFICE_DESKTOP="$(cd ../genoffice && pwd)"
export BROWSER_CHANNEL=chrome
cd web
npm run compare -- report.docx                   # one or more files (.docx, .xlsx, .pptx)
npm run compare                                  # every Word, Excel and PowerPoint file in this repository
npm run compare -- --only=sheets                 # only workbooks (or docs, slides)
npm run compare -- --speed                       # speed and memory of the Word, Excel and PowerPoint samples
npm run compare -- --speed --only=slides         # only PowerPoint samples
npm run compare -- --speed --long-use            # also whether memory after garbage collection stops growing
npm run compare:commands                         # every Word command and extra UI control, beside the desktop
npm run compare:commands -- --record-sample 20   # also record 20 random Word rows on both sides
npm run compare:commands:sheets                  # every Excel command, extra UI control, and 9 surgical saves, beside the desktop
npm run compare:commands:sheets -- --record-sample 20  # also record 20 random Excel rows on both sides
npm run compare:commands:slides                  # every PowerPoint command, extra UI control, and 10 surgical saves, beside the desktop
npm run compare:commands:slides -- --record-sample 20  # also record 20 random PowerPoint rows on both sides
```

It stops when one of the two builds is older than its sources.

**What differs.**

- **Word (`.docx`)**: compares the number of pages, where each page starts, and every line (more than half a pixel away or broken elsewhere), pictures each page, types the same text, saves, compares part by part, and checks the saved file for new ISO `wml.xsd` violations.
- **Excel (`.xlsx`)**: compares sheet names, every calculated cell value and formula before and after the same edit, pictures each sheet at 100% zoom, saves, compares part by part, and checks the saved file for new ISO `sml.xsd` violations.
- **PowerPoint (`.pptx`)**: compares slide count, slide dimensions, element positions (more than half a pixel) and text line breaks, pictures each slide at 100% zoom, makes the same edit, saves, compares part by part, and checks the saved file for new ISO `pml.xsd` violations.

All pictures, pixel diffs, reports and both saved files are written to `web/test-results/compare`.

Chromium draws a few letters a quarter of a pixel further on in some runs, also when the desktop application is compared with itself. A page, sheet or slide is the same when no more than that differs: at most 1,000 pixels in 12 small squares, none by more than a quarter of black.

`web/tests/compare/known.ts` lists the differences we know, with the reason. The command fails on a difference that is not on the list, and on one that is on the list and is gone. The list was made with Chrome 159; another version may draw some of them otherwise. When a difference is new, run the file again first. The desktop application itself lays out `e2e/assets/cover-photo-with-textboxes.docx` otherwise in about one of eight runs on a busy computer.

**Speed.** Both windows have the same size and scale, and each side is measured three times, in turn. Leave the computer alone while it runs: a run fails when another application comes to the front. Close what you can, because every other program makes the numbers worse. The large Excel and PowerPoint samples (200,000 cells with 10,000 formulas, a 10 MB workbook, 100 slides, and 60 photos at ~40 MB) are generated deterministically under `web/test-results/compare/generated`. The table gives the median with the lowest and the highest value. A value past its limit fails, and so does one that is worse than the desktop's in every run where the limit does not permit being slower. When the runs of the two sides overlap, the table says `within the spread`. For key presses and pauses, 8 ms are no difference, because the browser's clock for them is no finer. The limits are those of [#6](https://github.com/sprintsolo/clara-office/issues/6) and [#28](https://github.com/sprintsolo/clara-office/issues/28).

## Pull requests

- Push your branch to your fork and open the pull request against `main` of `sprintsolo/clara-office`. [Its form](.github/pull_request_template.md) asks what you ran, and for a visible change a picture from before and after. If you could not run the whole browser suite, say which files you ran. Keep the change small, and explain why it is needed.
- `main` only takes pull requests with green checks, merged with a merge commit. A maintainer starts the checks for a first pull request.
- Commit subjects follow `<type>(<scope>): <summary>`, for example `fix(sheets): keep the frozen pane after saving`. The type is `feat`, `fix`, `perf`, `refactor`, `test`, `docs` or `chore`, and the scope is the editor or folder, such as `docs`, `sheets`, `slides`, `web` or `cli`.
- Add a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md) when a person who uses the editors, the package or the command line notices the change.
- Write code, comments, commits, issues and documents in English. `README.ko.md` is the Korean edition of the README; update both when a feature changes.
- Do not put customer data, credentials or private paths in the repository. Make a new sample file instead of attaching a real document.

## Taking a new GenOffice version

Maintainers do this; see [docs/upstream.md](docs/upstream.md). [docs/releasing.md](docs/releasing.md) describes a release.

## License

There is no CLA. By contributing you agree that your contribution is licensed under the [Apache License 2.0](LICENSE).

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
