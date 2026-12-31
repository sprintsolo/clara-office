# Privacy

clara-office has no server and collects nothing. Documents are opened, edited and saved inside your browser tab. The page downloads its own static files. Unless you connect an agent, it makes no other request.

You can connect an agent, such as Claude Code, to the document in a tab. It is off until you do so with a code from the agent, once for each document.

- With the connection off, the page makes no request to any other place.
- With it on, the page talks to one program on this computer.
- What an agent reads, the agent may send to the service it uses. For Claude Code that is Anthropic. Text that you hide with `Hide the selection from AI` does not reach the agent, with [two exceptions in Excel](docs/embedding.md#agents): a result that you move, sort or paste elsewhere as a value, and the results of a What-If data table.
- A button shows as long as the connection is on, in every view. The audience of a slide show sees it too, unless you switch the connection off before the show.
- The connection ends when you switch it off, close the tab or open another document in it. A command that already runs at that moment can still finish. The commands that wait behind it do not run.

The [command line](web/cli/README.md) reads and writes the files you name and makes no network request. Only `clara-office connect` opens a connection, inside your computer, to the document that you connect. `clara-office mcp` reads saved files whole and gives the agent also what you hid with `Hide the selection from AI`. The command line keeps a record of its calls, with their arguments, in `~/.clara-office/cli-audit.jsonl` on your computer; `CLARA_OFFICE_AUDIT_LOG=off` turns that off.

GenOffice's usage statistics, account sign-in, AI features, updater and font downloads do not work in this build. The page can only reach the site it came from and, for the agent, programs on this computer. Its worker can only reach the site.

Your browser keeps what you set up in the editors, so that it is there the next time: keyboard shortcuts, the words of your dictionary, options, the names of your installed fonts, the templates, themes, style sets and AutoText entries that you save, and the signatures and seals that you make in the PDF editor. A signature or seal stays in this browser until you remove it in the same dialog, or until you make ten newer ones. It keeps no document and no text that you searched for. A template or an AutoText entry holds the text you made it from, and is kept because you saved it. `Forget My Settings…` in the menu deletes all of this. An application that embeds an editor can ask to keep these things, except the names of the fonts, in the place of the browser.

An application that embeds clara-office receives the document you save. What it does with it is covered by that application's privacy policy.
