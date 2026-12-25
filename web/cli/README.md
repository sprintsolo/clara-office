# clara-office

Reads, changes and checks Word, Excel and PowerPoint files from the command line. It needs Node.js 22.12 or later and nothing else: no office application, no account, no server. It makes no network request.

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

The tools change files on the disk. They do not reach a document that is open in a clara-office page, and they write a file that a page or another office program has open. They read all of a file, also what "Hide the selection from AI" marks in the editors: the mark is for GenOffice's built-in AI. The server handles one call at a time, so two changes to one file that arrive together are both kept. Two servers, or a server and a command, do not wait for each other.

## What it does to a file

- A change rewrites the parts of the file that hold it. The other parts keep their content.
- `apply`, `sheet recalc`, `sheet links` and `slides replace` write into the file they were given unless `--out` names another one. `apply --dry-run` writes nothing.
- A batch is applied as a whole or not at all, unless `--best-effort` or `--stop-on-error` says otherwise.
- Another file that exists already is replaced only with `--force`. The tool `deck_build` rebuilds `deck.pptx` in the folder of its deck.
- `sheet links` reads the workbooks that a workbook links to, also outside `CLARA_OFFICE_ALLOWED_ROOTS`.
- If the workbook engine stops, a formula keeps the value it had and the answer says so in `warnings`.
- Pictures are files; Word operations and slides also take `data:` URLs. A web address is not downloaded.

## On Windows

The tests of the command and of every tool run on macOS and on Linux x64. **Nobody has run it on Windows yet.** Paths such as `C:\Work\report.docx` and `\\server\share\report.docx` are tested only with an imitation of the path rules of Windows. Three things differ from the examples above:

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
