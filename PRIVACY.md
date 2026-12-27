# Privacy

clara-office has no server and collects nothing. Documents are opened, edited and saved inside your browser tab. The page downloads its own static files and makes no other request.

The [command line](web/cli/README.md) reads and writes the files you name and makes no network request. It keeps a record of its calls, with their arguments, in `~/.clara-office/cli-audit.jsonl` on your computer; `CLARA_OFFICE_AUDIT_LOG=off` turns that off.

GenOffice's usage statistics, account sign-in, AI features, updater and font downloads do not work in this build: the page and its worker can only reach the site they came from.

Your browser keeps what you set up in the editors, so that it is there the next time: keyboard shortcuts, the words of your dictionary, options, the names of your installed fonts, and the templates, themes, style sets and AutoText entries that you save. It keeps no document and no text that you searched for. A template or an AutoText entry holds the text you made it from, and is kept because you saved it. `Forget My Settings…` in the menu deletes all of this. An application that embeds an editor can ask to keep these things, except the names of the fonts, in the place of the browser.

An application that embeds clara-office receives the document you save. What it does with it is covered by that application's privacy policy.
