# Following GenOffice

The `upstream` branch is an exact mirror of GenOffice's `main`. None of our commits go there. A new version reaches `main` as one pull request that merges `upstream`.

```bash
git remote add upstream https://github.com/genspark-ai/genoffice.git   # once
git remote set-url --push upstream DISABLED                            # we never push there

git fetch upstream main
git push origin upstream/main:upstream                                 # fast-forward only
git switch -c sync/<date> origin/main
node web/scripts/upstream.mjs merge                                    # merge, resolving what we own
node web/scripts/upstream.mjs check
```

`merge` merges `origin/upstream`. It keeps our version of the files listed under `replaced` in `web/upstream.json`, keeps the files under `removed` deleted, and records the new base commit. It leaves every other conflict to you. Such a conflict can only be in a file listed under `patched`, so read the reason there first: the patch may no longer be needed.

Then run the checks in [CONTRIBUTING.md](../CONTRIBUTING.md). If the build reports that a module under `web/runtime` lacks an export, GenOffice started using another Electron or Node.js API; add it there. If the build says that nothing in an editor carries a mark of the built-in AI, look up how GenOffice marks that element now and change the mark in `web/vite.config.ts`. If it names a table of interface text, find where GenOffice keeps that text now and change the list in the same file. If it names a font declaration or a line that is no longer there, compare `web/chinese-fonts-on-demand.ts` with GenOffice's file; when the Chinese fonts themselves changed, run `uv run web/scripts/chinese-font-parts.py`. If the build of the command line says that a GenOffice file "no longer says" something, read the new text and change or drop the entry in `web/cli/text.mjs`; also look for new commands and conversions, which `web/cli/commands.ts` has to name before they are offered. If it stops at other people's work without an entry, GenOffice copied something new into its sources; find its license and add it to `web/scripts/copied.mjs`.

Before merging the sync pull request, run GenOffice's own tests against the merged tree:

```bash
npm test -w @genoffice/docs            # Word editor unit tests (shard or raise memory if needed)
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
npm test -w @genoffice/pptx-render
npm test -w @genoffice/xlsx-gateway
cd web && npm run test:upstream        # GenOffice's screen tests (Word 604, Excel 70, PowerPoint 261)
```

`npm test` from the repository root covers the rest of GenOffice's workspaces except `@genoffice/odf2ooxml`, which must be run on its own. When `test:upstream` fails because a previously listed test now passes, remove it from `web/tests/upstream/exceptions.ts` (or `sheets-exceptions.ts` / `slides-exceptions.ts`); only add an exception for a reason documented in [CONTRIBUTING.md](../CONTRIBUTING.md), after confirming desktop-side failures in the desktop build.

Do not push GenOffice's tags. Tags in this repository are clara-office releases.
