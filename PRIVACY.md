# Privacy

clara-office has no server and collects nothing. Documents are opened, edited and saved inside your browser tab. The page downloads its own static files. Unless you connect an agent, it makes no other request.

You can connect an agent, such as Claude Code, to the document in a tab. It is off until you do so with a code from the agent, once for each document.

- With the connection off, the page makes no request to any other place.
- With it on, the page talks to one program on this computer.
- What an agent reads, the agent may send to the service it uses. For Claude Code that is Anthropic. Text that you hide with `Hide the selection from AI` does not reach the agent.
- The connection ends when you switch it off, close the tab or open another document in it.

The [command line](web/cli/README.md) reads and writes the files you name and makes no network request. Only `clara-office connect` opens a connection, inside your computer, to the document that you connect. The command line keeps a record of its calls, with their arguments, in `~/.clara-office/cli-audit.jsonl` on your computer; `CLARA_OFFICE_AUDIT_LOG=off` turns that off.

GenOffice's usage statistics, account sign-in, AI features, updater and font downloads do not work in this build. The page can only reach the site it came from and, for the agent, programs on this computer. Its worker can only reach the site.

Your browser keeps what you set up in the editors, so that it is there the next time: keyboard shortcuts, the words of your dictionary, options, the names of your installed fonts, and the templates, themes, style sets and AutoText entries that you save. It keeps no document and no text that you searched for. A template or an AutoText entry holds the text you made it from, and is kept because you saved it. `Forget My Settings…` in the menu deletes all of this. An application that embeds an editor can ask to keep these things, except the names of the fonts, in the place of the browser.

An application that embeds clara-office receives the document you save. What it does with it is covered by that application's privacy policy.
