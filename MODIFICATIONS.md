# Modifications

clara-office is a modified version of [GenOffice](https://github.com/genspark-ai/genoffice)
(Copyright 2026 Mainfunc, Inc., Apache License 2.0). This file is the statement of changes
that section 4(b) of the license asks for.

- **Base.** The GenOffice commit this tree is built on is recorded in
  [`web/upstream.json`](web/upstream.json) (`base`), and the `upstream` branch mirrors GenOffice
  without any commit of ours.
- **Added.** Everything under `web/`: the browser runtime, the page and worker entries, the
  WebAssembly wrapper around the workbook engine, the command line, and their tests. The build of the
  command line changes GenOffice's texts, in memory, as `web/cli/text.mjs` lists. The build of the
  pages leaves out the elements of GenOffice's built-in AI that `web/vite.config.ts` lists, and
  `web/apps/*-without-ai.ts` takes it out of commands and messages when a page starts. The build of
  the Word page also changes four things in memory so that it downloads less: where the interface text of each language is
  (`web/split-interface-text.ts`), the declarations of the Chinese fonts and the two functions that
  look for them (`web/chinese-fonts-on-demand.ts`).
- **Replaced.** The project documents and the GitHub configuration (`replaced` in
  `web/upstream.json`), because they describe this project.
- **Removed.** GenOffice's translated READMEs and README artwork, and the `ee/` directory, which carries a different license (`removed` in `web/upstream.json`).
- **Patched.** GenOffice source files that we changed are listed one by one with the reason under
  `patched` in `web/upstream.json`. Each of them carries a `Modified by clara-office` comment. CI
  fails when a changed GenOffice file is missing from that list.
