# Releasing

Maintainers make a release from `main`. Every commit there has passed CI.

1. Renew the root certificates that decide which signers of a PDF are trusted, and read what changed. The list is Mozilla's:

   ```bash
   node web/scripts/trusted-roots.mjs && git diff web/pdf/trusted-roots.ts
   ```

2. Open a pull request that sets `version` in `web/package.json`, renames `## [Unreleased]` in `CHANGELOG.md` to `## [<version>] - <date>`, and adds a new empty `## [Unreleased]`. Name the GenOffice version below the heading, as `web/upstream.json` has it, and put the new version into the file names in `README.md` and `README.ko.md`, because a test follows their steps. Versions follow [Semantic Versioning](https://semver.org). A change that breaks an application embedding the editors raises the major version. A change that breaks a program that uses `clara-office-files` or `clara-office-render` raises at least the middle number before 1.0.0, such as 0.4 to 0.5, and the major version from then on. For both, the changelog says how to migrate.
3. After it is merged, tag the merge commit and push that one tag. Never push GenOffice's tags.

   ```bash
   git fetch origin main
   git tag -a v<version> -m "clara-office <version>" origin/main
   git push origin v<version>
   ```

4. The Release workflow builds and tests that commit, packages it, and makes a draft release with the archives, the packages for Node.js programs, `SHA256SUMS.txt` and the notes. It does not publish to npm and does not put the demo anywhere. It stops if the tag, `web/package.json` and `CHANGELOG.md` do not name the same version.
5. Read the draft, try the archives, and publish it.
6. Publish the three packages from the release, so that npm and the release hold the same files:

   ```bash
   npm publish clara-office-files-<version>.tgz
   npm publish clara-office-render-<version>.tgz
   npm publish clara-office-<version>.tgz
   ```

   npm never takes the same version twice. When one of them fails, repeat only that one. Afterwards `npm view <package> version` names the new version for each.

7. Deploy the demo archive: run the **Demo** workflow (`.github/workflows/pages.yml`) to publish it to GitHub Pages, or unpack `clara-office-demo-<version>.zip` on your own site.

| File                                 | Content                                                                           |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| `clara-office-<version>.tgz`         | The npm package: the editors, the function that embeds them, and the command line |
| `clara-office-editors-<version>.zip` | `web/dist`                                                                        |
| `clara-office-demo-<version>.zip`    | `web/demo/dist`: a first page, the editors, and the samples                       |
| `clara-office-files-<version>.tgz`   | The npm package for Node.js programs that reads, edits and joins files            |
| `clara-office-render-<version>.tgz`  | The npm package for Node.js programs that makes PDFs and pictures                 |

The editors in each of them, and the command line in the package, carry `LICENSE`, `NOTICE`, `MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt`, `RUST-STANDARD-LIBRARY.html` and the license files that `NOTICE` names. They lie next to the pages, so a server that serves `sheets.html` also serves `THIRD-PARTY-NOTICES.txt`. The notes name the GenOffice version it is based on, from `web/upstream.json`.

To see the files without a release, run the workflow by hand, or run `npm run package` in `web` after a build and look in `web/release`. It takes the packages for Node.js programs in when `npm run build:library` was run before.

## The packages for Node.js programs

`clara-office-files` and `clara-office-render` belong to the same release as the editors and have the version of `web/package.json`. They are on npm from 0.4.1 on, and [the guide](library.md#install-the-packages) says how to install them.

Before you publish the draft, install its two files in an empty project outside of this repository, on Node.js 26, and run the examples of the guide there. Read, edit and draw a PDF with a password as well.

To let people try the packages before the version is finished, release a version such as `0.2.0-preview.1` in the same way, with a section of that name in `CHANGELOG.md`. Mark the draft as a pre-release before you publish it, and leave out steps 6 and 7.
