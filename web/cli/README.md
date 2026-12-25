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

`clara-office mcp` offers the same work as tools of the [Model Context Protocol](https://modelcontextprotocol.io). In the folder that holds your documents:

```bash
claude mcp add clara-office -e CLARA_OFFICE_ALLOWED_ROOTS="$PWD" -- clara-office mcp
```

Or put this into `.mcp.json` in that folder, which is also the form that other MCP clients take:

```json
{
  "mcpServers": {
    "clara-office": {
      "type": "stdio",
      "command": "clara-office",
      "args": ["mcp"],
      "env": { "CLARA_OFFICE_ALLOWED_ROOTS": "${PWD}" }
    }
  }
}
```

Then ask for a change: "In report.docx, replace 2025 with 2026." `CLARA_OFFICE_ALLOWED_ROOTS` keeps the tools inside the folder. Without it they reach every file that you can.

| For        | Tools                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Word       | `create_docx`, `docs_read`, `docs_apply`, `docs_check`                                                                                                  |
| Excel      | `create_xlsx`, `sheet_read`, `sheet_apply`, `sheet_check`                                                                                               |
| PowerPoint | `create_pptx`, `slides_read`, `slides_apply`, `slides_audit`, `slides_check`, `slides_replace`, `deck_start`, `deck_page`, `deck_build`, `deck_replace` |
| All        | `info`, `convert`, `merge`, `guide`, `pdf_read`                                                                                                         |

The tools change files on the disk. They do not reach a document that is open in a clara-office page, and a page does not notice that its file changed. The server handles one call at a time, so two changes to one file that arrive together are both kept. Two servers, or a server and a command, do not wait for each other.

## What it does to a file

- A change rewrites the parts of the file that hold it. The other parts keep their content.
- `apply`, `sheet recalc`, `sheet links` and `slides replace` write into the file they were given unless `--out` names another one. `apply --dry-run` writes nothing.
- A batch is applied as a whole or not at all, unless `--best-effort` or `--stop-on-error` says otherwise.
- Another file that exists already is replaced only with `--force`.
- If the workbook engine stops, a formula keeps the value it had and the answer says so in `warnings`.
- Pictures are files; Word operations and slides also take `data:` URLs. A web address is not downloaded.

## Settings

| Variable                     | Meaning                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| `CLARA_OFFICE_ALLOWED_ROOTS` | Folders the command may read and write, separated as in `PATH`. Unset: every folder. |
| `CLARA_OFFICE_AUDIT_LOG`     | Where each call is recorded, or `off`. Default: `~/.clara-office/cli-audit.jsonl`.   |

## Not included

GenOffice's commands for its desktop application, the web, generated pictures, whiteboards and Hancom documents: rendering pages as pictures, PDF output, opening a file in the application, and searching. `LICENSE`, `NOTICE`, `MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt` and `RUST-STANDARD-LIBRARY.html` are in the package.
