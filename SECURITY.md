# Security policy

## Reporting a vulnerability

Report it privately through [GitHub's private vulnerability reporting](https://github.com/sprintsolo/clara-office/security/advisories/new). Do not open a public issue. We aim to answer within 72 hours.

If the problem is in GenOffice's own code and also affects the desktop application, please report it to [GenOffice](https://github.com/genspark-ai/genoffice/security/advisories/new) as well.

## Supported versions

Only the latest release gets security fixes.

## What the design guarantees

- A document is parsed, edited and saved inside the browser tab. The page requests nothing but its own static files. Its content security policy limits connections to its own origin, and the worker refuses any other address.
- An embedded editor takes a document only from the window around it, and only when that window is of the editors' own site or of one that `embed-sites.json` lists. It hands files to that window alone. [docs/embedding.md](docs/embedding.md) says how.
- The command line contains no network code. It writes only the output file, its call record, and a new file beside the output that then takes its place. `CLARA_OFFICE_ALLOWED_ROOTS` limits the folders it reads and writes.
- Document content never runs as code. VBA macros are kept in the file and are never executed.
- The built-in AI, sign-in, statistics and updater of GenOffice cannot reach their servers. Some of their code is still in the bundle.

A way around any of these is a vulnerability. So is a crafted document that escapes the page, or that makes the editor write something the user did not edit.
