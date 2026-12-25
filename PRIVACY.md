# Privacy

clara-office has no server and collects nothing. Documents are opened, edited and saved inside your browser tab. The page downloads its own static files and makes no other request.

The [command line](web/cli/README.md) reads and writes the files you name and makes no network request. It keeps a record of its calls, with their arguments, in `~/.clara-office/cli-audit.jsonl` on your computer; `CLARA_OFFICE_AUDIT_LOG=off` turns that off.

GenOffice's usage statistics, account sign-in, AI features, updater and font downloads do not work in this build: the page and its worker can only reach the site they came from.

An application that embeds clara-office receives the document you save. What it does with it is covered by that application's privacy policy.
