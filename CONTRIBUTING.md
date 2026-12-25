# Contributing to clara-office

Thank you for helping. This document is all you need to build, test and send a change.

## Where a change belongs

clara-office is GenOffice plus a browser runtime. Most of this repository is GenOffice's code.

- **How Word, Excel or PowerPoint files are read, edited and saved, and how the editors look** comes from GenOffice. If the desktop application has the same problem, report it to [GenOffice](https://github.com/genspark-ai/genoffice/issues). We take the fix with the next merge.
- **Anything that only happens in the browser** belongs here, and the code goes in `web/`.
- We do not add editor features that GenOffice does not have.

Change a GenOffice source file only when `web/` cannot solve the problem. If you must, keep the patch small, put a `Modified by clara-office` comment in the file, and add the file with the reason to `patched` in `web/upstream.json`. CI fails without it. GenOffice's own rules in [CLAUDE.md](CLAUDE.md) apply to its code.

[docs/architecture.md](docs/architecture.md) explains the design.

## Set up

You need Node.js 22.12 or later, npm 10 or later, and [rustup](https://rustup.rs). The engine build installs its pinned Rust toolchain through rustup.

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci   # GenOffice's packages; the desktop shell is not needed
cd web
npm ci
npm run build:engine                     # Excel engine to WebAssembly
npm run build
npm run preview                          # http://localhost:5180/sheets.html
```

`WEB_APPS=sheets npm run build` builds one editor, and `npm run build:cli` only the command line. The build collects the licenses of everything it bundles. It stops at an npm package or a Rust crate whose license is not permissive, and at a file that looks like other people's work and has no entry in `web/scripts/copied.mjs`. Add the license and the source there, or say why the file is not copied. There is no hot-reloading server: the page and the worker need different replacements for the same modules, and Vite can only do that in a build.

## Checks

CI runs these on every pull request. Run them before you push:

```bash
cd web
npm run check          # format, lint, types, upstream list, public-text scan
npm test               # unit tests
npm run test:cli       # GenOffice's tests for its command line, on the WebAssembly engine
npm run build
npm run test:browser   # opens, edits and saves real files in Chromium
```

Before the first browser test run `npx playwright install chromium`, or set `BROWSER_CHANNEL=chrome` to use the Chrome you have.

A change that touches opening or saving needs a test that edits one place and shows that the rest of the file is unchanged.

If you patch a GenOffice source file, also run that package's own tests, for example `npm test -w @genoffice/sheets` from the repository root.

### GenOffice's Word tests

GenOffice has 604 screen tests for its Word editor. They run against the built page with their files unchanged. Only the helper that starts the desktop application is replaced, by `web/tests/upstream/helpers.ts`. Use a Mac: 47 of the tests compare with values that Word gave there.

```bash
cd web
npm run build
npm run test:upstream                  # all of them, about 15 minutes
npm run test:upstream -- docs-truths   # one file
```

`web/tests/upstream/exceptions.ts` lists every test that does not pass, by name, with the reason and what its failure says. The run fails when a test outside the list does not pass, when a test on the list passes, and when a test on the list stops for another cause. When a change makes a test pass, take the test off the list.

Before you list a test as failing in the desktop application too, run it there from the repository root:

```bash
npx install-electron                   # the setup above skipped it
npm run build -w @genoffice/docs
npm run build -w @genoffice/shell
npx playwright test -c e2e/playwright.config.ts docs-truths
```

## Pull requests

- Branch from `main`, keep the change small, and explain why it is needed.
- `main` only takes pull requests with green checks, merged with a merge commit.
- Commit subjects follow `<type>(<scope>): <summary>`, for example `fix(sheets): keep the frozen pane after saving`.
- Write code, comments, commits, issues and documents in English. `README.ko.md` is the Korean edition of the README; update both when a feature changes.
- Do not put customer data, credentials or private paths in the repository. Make a new sample file instead of attaching a real document.

## Taking a new GenOffice version

Maintainers do this; see [docs/upstream.md](docs/upstream.md). [docs/releasing.md](docs/releasing.md) describes a release.

## License

There is no CLA. By contributing you agree that your contribution is licensed under the [Apache License 2.0](LICENSE).

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
