# clara-office

Reads, changes and checks Word, Excel and PowerPoint files from the command line. It also reads the text of a PDF, and turns a PDF into a Word, Excel, PowerPoint or Markdown file. It needs Node.js 22.12 or later and nothing else: no office application, no account, no server. It makes no network request. Only `clara-office connect` opens a connection, inside your computer, to a document that you connect in the browser.

This is a port of the command line of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It writes files with the same code as the clara-office editors. It is an independent project and is not affiliated with or endorsed by Genspark.

```bash
clara-office help                                    # every command
clara-office create --type docx --from notes.md --out notes.docx
clara-office docs read notes.docx --json
echo '[{ "op": "findReplace", "find": "draft", "replace": "final" }]' | clara-office docs apply notes.docx --ops -
clara-office sheet apply budget.xlsx --cells cells.json --out budget-2.xlsx
clara-office slides audit deck.pptx
```

`clara-office guide docs`, `guide sheets` and `guide slides` print the operations that `apply` takes.

There are two ways to use it with an agent such as Claude Code:

|                              | `clara-office mcp`      | `clara-office connect`                  |
| ---------------------------- | ----------------------- | --------------------------------------- |
| Works on                     | files on the disk       | documents that are open in your browser |
| You see each change          | when you open the file  | at once, and you can undo it            |
| "Hide the selection from AI" | gives out what it marks | does not give it out. PDF has no marks  |

## Use it from Claude Code

`clara-office mcp` offers most of this as tools of the [Model Context Protocol](https://modelcontextprotocol.io). In the folder that holds your documents:

```bash
claude mcp add clara-office -e CLARA_OFFICE_ALLOWED_ROOTS="$PWD" -- clara-office mcp
```

Or put this into `.mcp.json` in that folder. Other MCP clients take the same entry with the path of the folder in place of `${CLAUDE_PROJECT_DIR:-.}`, which stands for the folder that Claude Code was started in:

```json
{
  "mcpServers": {
    "clara-office": {
      "type": "stdio",
      "command": "clara-office",
      "args": ["mcp"],
      "env": { "CLARA_OFFICE_ALLOWED_ROOTS": "${CLAUDE_PROJECT_DIR:-.}" }
    }
  }
}
```

Then ask for a change: "In report.docx, replace 2025 with 2026." `CLARA_OFFICE_ALLOWED_ROOTS` keeps the tools inside the folder. Without it they reach every file that you can. Links are the exception: `create_pptx` reads the page files of a `spec_dir` also where they are links that lead out of the folder.

| For        | Tools                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Word       | `create_docx`, `docs_read`, `docs_apply`, `docs_check`                                                                                                  |
| Excel      | `create_xlsx`, `sheet_read`, `sheet_apply`, `sheet_check`                                                                                               |
| PowerPoint | `create_pptx`, `slides_read`, `slides_apply`, `slides_audit`, `slides_check`, `slides_replace`, `deck_start`, `deck_page`, `deck_build`, `deck_replace` |
| All        | `info`, `convert`, `merge`, `guide`, `pdf_read`                                                                                                         |

The tools change files on the disk. They do not reach a document that is open in a clara-office page (`clara-office connect` does), and they write a file that a page or another office program has open. They read all of a file, also what "Hide the selection from AI" marks in the editors: the mark is for GenOffice's built-in AI. The server handles one call at a time, so two changes to one file that arrive together are both kept. Two servers, or a server and a command, do not wait for each other.

## Work on the documents that are open in the browser

With `clara-office connect` Claude Code reads the document that you are looking at, changes it, takes its own changes back, knows what you have selected, shows you a place, and saves. This works in the Word, Excel, PowerPoint and PDF editors. For a PDF, the command has to be newer than 0.3.0. The editor has to be open in its own tab, not inside another application, and the browser has to run on the same computer.

Set it up once, with the address of the site that shows the editors:

```bash
claude mcp add open-documents -- clara-office connect https://office.example.com
```

The dialog of the editor shows this line with the right address. Another MCP client takes the command `clara-office` with the arguments `connect` and the address. The site needs `https`, unless it is on `localhost`.

Then, for each document:

1. Open it in the editor.
2. Ask Claude Code for a connection code. It looks like `50817-7k3m-…`.
3. Choose `Help > Connect an Agent…` in the ☰ menu, paste the code and press `Connect`.
4. Chrome may ask whether the site may access other apps and services on this device. Allow it. If you blocked it before, open the site settings to the left of the address, allow "Apps on device", and connect again.
5. Ask for a change: "Shorten the second paragraph." `Agent connected` stands beside the ☰ button as long as the connection is on. In a view that covers this button, such as a slide show or Word's Read Mode, it stands near the upper corner on the other side. The audience of a slide show sees it too. Switch the connection off before the show if they should not.

A code works once, for one document, for ten minutes. For several documents ask for a code each. Claude Code lists them with their editor and file name, and names the document in every call, so two Word documents are not mixed up. A document that was never saved has no name.

**For a PDF with a password,** enter the password in the editor yourself. The agent works on the open document and never gets the password. What the agent wants to do with whole pages, such as cropping them or taking some out into a new file, the editor asks you about first.

**It ends** when you press `Agent connected` and then `Switch Off`, when you close or reload the tab, when you open another document in it, and when Claude Code ends. A command that already runs when you switch off can still finish. The commands that wait behind it do not run. To go on, use a new code.

**Saving** goes through your browser, like a save of your own: the file is downloaded. The agent is told to save only when you ask for it.

**What leaves your computer.** The page and the command talk inside your computer only. What the agent reads, the agent may send to the service it uses. For Claude Code that is Anthropic. What you hide with "Hide the selection from AI" does not reach the agent: it sees a placeholder. [Two things in Excel are exceptions](https://github.com/sprintsolo/clara-office/blob/main/docs/embedding.md#agents): a result that you move, sort or paste elsewhere as a value, and the results of a What-If data table. Text in a document can try to give the agent orders, so look at what it does in documents from others. The record of calls gets one line for `clara-office connect`, when the command ends. It does not hold what was done in the documents.

This was tested in Chrome. The browser tests run on macOS and Linux and answer Chrome's question by a setting. Firefox and Safari have not been tried.

## What it does to a file

- A change rewrites the parts of the file that hold it. The other parts keep their content.
- `apply`, `sheet recalc`, `sheet links` and `slides replace` write into the file they were given unless `--out` names another one. `apply --dry-run` writes nothing.
- A batch is applied as a whole or not at all, unless `--best-effort` or `--stop-on-error` says otherwise.
- Another file that exists already is replaced only with `--force`. The tool `deck_build` rebuilds `deck.pptx` in the folder of its deck.
- `sheet links` reads the workbooks that a workbook links to, also outside `CLARA_OFFICE_ALLOWED_ROOTS`.
- If the workbook engine stops, a formula keeps the value it had and the answer says so in `warnings`.
- Pictures are files; Word operations and slides also take `data:` URLs. A web address is not downloaded.

## On Windows

The tests of the command, its tools, and MCP stdio run on macOS, Linux x64, and Windows x64 in CI, including Windows paths with drive letters, spaces, and Korean names (`C:\Work\...`). Network share paths such as `\\server\share\report.docx` are tested with unit tests of the path rules. Three things differ from the examples above:

- Set up Claude Code with `.mcp.json`. The `claude mcp add` line is for a Unix shell.
- Give the operations as a file, `--ops ops.json`. The `echo` line is for a Unix shell too, and Windows PowerShell 5.1 pipes text to a program [as ASCII](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_preference_variables?view=powershell-5.1) by default, which has no Korean letters.
- Save that file, and Markdown, as UTF-8 without a byte order mark. With the mark, JSON is refused, and a heading in the first line of a Markdown file stays plain text.

## Settings

| Variable                     | Meaning                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| `CLARA_OFFICE_ALLOWED_ROOTS` | Folders the command may read and write, separated as in `PATH`: `:`, on Windows `;`. Unset: every folder. |
| `CLARA_OFFICE_AUDIT_LOG`     | Where each call is recorded, or `off`. Default: `~/.clara-office/cli-audit.jsonl`.                        |

## Not included

GenOffice's commands for its desktop application, the web, generated pictures, whiteboards and Hancom documents: rendering pages as pictures, PDF output, opening a file in the application, and searching. `LICENSE`, `NOTICE`, `MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt` and `RUST-STANDARD-LIBRARY.html` are in the package.
