# Releasing

Maintainers make a release from `main`. Every commit there has passed CI.

1. Open a pull request that sets `version` in `web/package.json`, renames `## [Unreleased]` in `CHANGELOG.md` to `## [<version>] - <date>`, and adds a new empty `## [Unreleased]`. Versions follow [Semantic Versioning](https://semver.org). A change that breaks an application embedding the editors raises the major version and says in the changelog how to migrate.
2. After it is merged, tag the merge commit and push that one tag. Never push GenOffice's tags.

   ```bash
   git fetch origin main
   git tag -a v<version> -m "clara-office <version>" origin/main
   git push origin v<version>
   ```

3. The Release workflow builds and tests that commit, packages `web/dist`, and makes a draft release with the archive, `SHA256SUMS.txt` and the notes. It stops if the tag, `web/package.json` and `CHANGELOG.md` do not name the same version.
4. Read the draft, try the archive, and publish it.

The archive carries `LICENSE`, `NOTICE`, `MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt`, `RUST-STANDARD-LIBRARY.html` and the license files that `NOTICE` names. They lie next to the pages, so a server that serves `sheets.html` also serves `THIRD-PARTY-NOTICES.txt`. The notes name the GenOffice version it is based on, from `web/upstream.json`.

To see the files without a release, run the workflow by hand, or run `node web/scripts/release.mjs` after a build and look in `web/release`.
