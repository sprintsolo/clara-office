# Security policy

## Reporting a vulnerability

Report it privately through [GitHub's private vulnerability reporting](https://github.com/sprintsolo/clara-office/security/advisories/new). Do not open a public issue. We aim to answer within 72 hours.

If the problem is in GenOffice's own code and also affects the desktop application, please report it to [GenOffice](https://github.com/genspark-ai/genoffice/security/advisories/new) as well.

## Supported versions

Only the latest release gets security fixes.

## What the design guarantees

- A document is parsed, edited and saved inside the browser tab. With the agent connection off, the page makes no request to any other place than its own static files. Its content security policy limits connections to its own origin and, for that connection, `ws://127.0.0.1`. The worker refuses any address but its own origin.
- An embedded editor takes a document only from the window around it, and only when that window is of the editors' own site or of one that `embed-sites.json` lists. It hands files to that window alone. [docs/embedding.md](docs/embedding.md) says how.
- A connected agent is let in by the person. The connection is off by default, and only an editor in its own tab has it, not an embedded one. With it on, the page talks to one program on this computer, `clara-office connect`. What an agent reads, the agent may send to the service it uses.
  - The program listens on `127.0.0.1` only, on a port of its own for each code, and closes the port after one use or ten minutes. It accepts a page only from the site that it was started for.
  - The code holds 100 random bits. Page and program prove to each other that they know it and never send it. The page says nothing about the document before that.
  - The connection ends when the person switches it off, closes the tab or opens another document in it. The worker then refuses commands, also those that were waiting. One that already runs can still finish.
- The command line contains no network code outside one file, `connect.cjs`, which only `clara-office connect` loads. It writes only the output file, its call record, and a new file beside the output that then takes its place. `CLARA_OFFICE_ALLOWED_ROOTS` limits the folders it reads and writes.
- Document content never runs as code. VBA macros are kept in the file and are never executed.
- The built-in AI, sign-in, statistics and updater of GenOffice cannot reach their servers. Some of their code is still in the bundle.

A way around any of these is a vulnerability. So is a crafted document that escapes the page, or that makes the editor write something the user did not edit.
