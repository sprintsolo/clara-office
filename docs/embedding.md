# Embedding an editor

A page of your application can hold the Word, the Excel, the PowerPoint and the PDF editor. Your page hands an editor a document, and the editor hands back what the person saves. Your page also decides whether the person may edit, under which name, and in which language, theme and unit. The document stays in the browser of the person, and no server is involved.

This describes version 1 of the contract. The editors are GenOffice's, ported to the browser; [the README](../README.md) says what works.

## Set up

1. **Put the editors on a site.** They are a folder of static files: `editors` in the npm package, and `web/dist` in a build. The folder can be on your application's site or on another one. The server has to send `.wasm` files as `application/wasm`, and should let the browser keep the files in `assets`, whose names change with their contents.
2. **Tell the editors who may embed them.** Beside the pages is `embed-sites.json`. List the origin of every site that embeds an editor, with its scheme and without a path:

   ```json
   { "sites": ["https://app.example.com"] }
   ```

   Pages of the editors' own site may always embed them. There are no wildcards, and a default port such as `:443` is left out. An entry that the browser cannot read as an origin allows nothing, and the console of the browser names it. The other entries still count. A new build brings an empty list, so keep yours.

   A desktop application made with Electron can share the editors with your web page. When its pages have a scheme of their own, register the scheme as `standard` and list its origin too:

   ```json
   { "sites": ["https://app.example.com", "my-app://app"] }
   ```

   Only the application knows this scheme. A browser names the entry in its console and leaves it out.

3. **Import `embedEditor`.** With the npm package and a bundler, import it from `clara-office`, and the tools for agents from `clara-office/agent-tools`. Without a bundler, import `embed.js` and `agent-tools.js` from the folder of the editors, or copy them into your application. They have no dependencies. The editors and these files have to come from the same version.

## Example

```html
<div id="editor" style="height: 100vh"></div>
<script type="module">
  import { embedEditor } from './embed.js'

  const response = await fetch('/files/report.docx')
  const editor = embedEditor(document.querySelector('#editor'), {
    editor: 'word',
    from: 'https://office.example.com/',
    document: { name: 'report.docx', bytes: await response.arrayBuffer() },
    async onSave(saved) {
      if (saved.kind !== 'document') return offerToThePerson(saved)
      const stored = await fetch('/files/report.docx', { method: 'PUT', body: saved.bytes })
      if (!stored.ok) throw new Error('The server did not take the file.')
    },
  })
  try {
    await editor.opened
  } catch (error) {
    console.log(error.code, error.message)
    editor.remove()
  }
</script>
```

## `embedEditor(container, options)`

Adds an iframe to `container` and fills it. One iframe shows one document. For another document, remove the editor and embed a new one. Several editors can be on one page.

| Option            | Value                                                                                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editor`          | `'word'`, `'excel'`, `'powerpoint'` or `'pdf'`                                                                                                                                         |
| `from`            | The address of the folder with the build                                                                                                                                               |
| `document`        | `{ name, bytes }` to open a file, or `'new'` for an empty document. `name` needs the extension, because it decides how the file is read. `bytes` is an `ArrayBuffer` or a `Uint8Array` |
| `onSave`          | Called with every file that the editor writes. See below                                                                                                                               |
| `settings`        | How the editor starts. See [Settings](#settings). Optional                                                                                                                             |
| `personal`        | Keeps what the person sets up, in the place of the browser. See [What a person sets up](#what-a-person-sets-up). Optional                                                              |
| `recent`          | The list under Open Recent. See [Recent files](#recent-files). Optional                                                                                                                |
| `onUnsavedChange` | Called with `true` when the document has edits that are not stored, and with `false` when it has none any more. Optional                                                               |

It returns:

| Member                         | Meaning                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `opened`                       | A promise. It resolves when the editor shows the document. For a file with a password that is after the person entered it. It rejects with an `EmbedError` |
| `frame`                        | The iframe, for your styles. It fills its container                                                                                                        |
| `set(settings)`                | Changes settings. See [Settings](#settings)                                                                                                                |
| `runAgentCommand(name, input)` | Lets an agent read or change the document. See [Agents](#agents)                                                                                           |
| `rename(name)`                 | Gives the document another name. See [Another name](#another-name)                                                                                         |
| `remove()`                     | Takes the editor off the page. Edits that were not saved are lost, and `opened` stays pending if it was. Every other call, waiting or new, rejects         |

Which files can be opened:

| Editor     | Extensions                                               |
| ---------- | -------------------------------------------------------- |
| Word       | `.docx`                                                  |
| Excel      | `.xlsx`, `.xlsm`, `.xls`, `.csv`, `.tsv`, `.ods`, `.ots` |
| PowerPoint | `.pptx`, `.ppt`, `.odp`, `.otp`                          |
| PDF        | `.pdf`                                                   |

## Saving

The editor calls `onSave({ kind, name, bytes })` and waits. For an export of several files it calls `onSave({ kind: 'export', name, files })`, see [Several files at once](#several-files-at-once).

- **Stored.** Return, or let the promise resolve, once the file is stored. Only then does the editor say that it saved.
- **Not stored.** Throw, or let the promise reject. The save has failed: the editor shows the message of the error, the document still counts as edited, and the next save sends everything again. Write the message for the person who reads it.
- **Always answer.** The editor waits as long as it takes, and does not save the document again before it has an answer. The person can go on working, and what they change meanwhile stays unsaved. An export can arrive while a document waits. While you store the documents of a mail merge, the open document is not saved.

`kind` is `'document'` for the open document. It is `'export'` for something made from it: a picture, a web page, a template, a `.csv` file of a sheet, another document that the Organizer changed. **Do not store an export in the document's place.**

`name` can differ from the name you gave, and the editor goes on under the new name:

- With Save As the person chose another name. Decide whether that makes another file on your side. The example above writes over the first one.
- A file of another format is saved in the present one: `.xls`, `.ods`, `.ots` and `.tsv` as `.xlsx`, and `.ppt`, `.odp` and `.otp` as `.pptx`. Store it with the new extension, or it will not open again.
- A new document has a name that the editor chose. Excel asks the person for one at the first save, unless AutoSave stored the workbook before.
- When you refuse a file that has a new name, Excel keeps that name, and the next save offers the workbook under it. Word, PowerPoint and PDF keep the old one.

A file that was opened with a password is saved with it, so the bytes stay locked. The password is not handed over.

### Several files at once

A command that makes several files hands them over in one call, with `files` in the place of `bytes`:

```js
{
  kind: 'export',
  name: 'report',
  files: [
    { name: 'report_files/image1.png', bytes },
    { name: 'report.md', bytes },
  ],
}
```

| Command                                          | Files                                                                                                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Export as Markdown, for a document with pictures | The text, and its pictures in a folder beside it. The text refers to them by these names, percent-encoded as in an address, so a space is `%20` |
| A mail merge with one document for each record   | A `.docx` file for each record                                                                                                                  |
| Export as pictures, for a deck of several slides | A `.png` or `.jpg` file for each slide, numbered in their order                                                                                 |
| Export as PNG or JPG, for a PDF of several pages | A `.png` or `.jpg` file for each page, with the number of the page                                                                              |

`name` is a name for all of them, without an extension. The names in `files` are all different, but two can differ only in capital letters. A `/` stands between a folder and a file. No name begins with one, and no folder is called `..`. Your answer counts for the whole set: when you refuse it, the command has failed. A command that ends up with one file hands it over like any other export, with `bytes`.

### AutoSave

With the setting `autoSave` the editor saves by itself, and calls `onSave` with the document as after a save by the person. The person can switch it at the top of the editor. To rule out saves that nobody asked for, set `showAutoSave` to `false`: the switch is then gone and AutoSave is off, whatever `autoSave` says and whatever the person chose before. One save in Word is no AutoSave and stays: GenOffice saves a document that has a name when the person inserts a section break, because the new section takes effect with the save.

The PDF editor has no switch, as in GenOffice, so there AutoSave is on only when your application sets `autoSave` to `true`, and `showAutoSave: false` keeps it off.

AutoSave works as in GenOffice:

- **When.** Every 30 seconds, and when the person leaves the editor, for example for a button of your page. Nothing comes when everything is stored, or while text is being typed into a cell, a table, a text box, or a comment or line of a PDF. PowerPoint counts the 30 seconds anew when the person begins or ends typing in a text box.
- **One at a time.** The editor does not save the document again before you have answered. What the person changes meanwhile comes with the next save.
- **Not stored.** The editor says so, in the status bar or in a message. The document stays unsaved, and the next AutoSave tries again.
- **A new document.** Word hands it over after the first 30 seconds with edits, and Excel and PDF like any other, under a name that the editor chose. Excel then does not ask the person for one any more. PowerPoint waits until the presentation has a name: from the first save by the person, or from `rename`.
- **Files that are converted.** A workbook in another format than `.xlsx` or `.xlsm` waits for the first save by the person, and a `.csv` file is never saved by itself, because it would lose what the format cannot hold. A `.ppt`, `.odp` or `.otp` file waits for the first edit, and its new form comes with the AutoSave after it.

## Unsaved edits

`onUnsavedChange(true)` comes shortly after an edit, and `onUnsavedChange(false)` after your application stored the document. It is only called when the answer changes, and the first call is with `true`. Opening a file is no edit, also when the editor converts it, as it does with a `.ppt`, `.odp` or `.otp` file. Your application still has the file that it gave. The person can save the new form without an edit, and `onSave` gets it.

Taking an edit back does not always take the `true` back. The editors decide this as in GenOffice. Taking back an edit that is stored already is an edit too, because your file still has it.

A PDF counts as unsaved also after an edit that GenOffice writes to the file at once, such as imported, replaced, cropped or resized pages. The editor keeps the changed file to itself until somebody saves. When you remove the editor before that, your file is as it was. Taking such an edit back takes the `true` back, too.

## Settings

Give settings with the option `settings`, or later with `editor.set(settings)`. Both take any part of these, and what you leave out stays as it is:

| Setting           | Value                                                                                                                                 | At the start, when you leave it out                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `mode`            | `'editing'` or `'viewing'`                                                                                                            | `'editing'`                                                         |
| `author`          | The name on the comments and tracked changes that the person makes from then on. Names that are in the document already do not change | A general name, such as `User`                                      |
| `language`        | The language of the interface, such as `'ko'` or `'pt-BR'`. One that the editors do not have becomes English                          | The language of the browser                                         |
| `theme`           | `'light'`, `'dark'` or `'system'`                                                                                                     | `'system'`                                                          |
| `autoSave`        | Whether the editor saves by itself: `true` or `false`. See [AutoSave](#autosave)                                                      | `false`, or what the person chose in an editor without this setting |
| `agents`          | Whether agents may work on the document: `true` or `false`. See [Agents](#agents)                                                     | `false`                                                             |
| `showAutoSave`    | Whether the person has the AutoSave switch: `true` or `false`. While it is `false`, AutoSave is off. See [AutoSave](#autosave)        | `true`                                                              |
| `showHideFromAi`  | Whether the menus offer to hide the selection from AI: `true` or `false`. See [Hiding from AI](#hiding-from-ai)                       | `true`                                                              |
| `measurementUnit` | The unit of rulers and lengths: `'in'`, `'cm'`, `'mm'`, `'pt'` or `'pi'`                                                              | Inches in English, and centimeters in other languages               |

```js
await editor.set({ mode: 'viewing', theme: 'dark' })
```

`set` returns a promise. It resolves when the change is in effect, and rejects when the editor does not know a setting or its value, or cannot fetch the text of a language. Nothing has changed then. An unknown setting at the start ends the opening with the error `failed`, so an editor never goes on without something that you asked for. A call before the document is open waits for it.

The person can still choose another unit in the preferences of the Word editor, and switch AutoSave at the top of the Word, Excel and PowerPoint editors unless `showAutoSave` is `false`. Your next change of the setting counts for more. Nothing else in the table is offered to them. Both choices are kept as [what a person sets up](#what-a-person-sets-up), and a setting that your application gives at the start goes before them.

In the PDF editor `measurementUnit` and `showHideFromAi` do nothing. The others work there as in the other editors.

### Hiding from AI

In Word, Excel and PowerPoint the right-click menus let the person hide a part of the document from AI. The mark is kept in the file, and [agents](#agents) that work through `runAgentCommand` see a placeholder. An agent that reads the file in another way does not keep to the mark unless you make it. If yours does not, set `showHideFromAi` to `false`, so that nobody relies on it.

The entry is then gone from every menu. The marks that a file has stay in it, and `runAgentCommand` still keeps to them. In Word the person can still take a mark off, with an entry of its own. In Excel and PowerPoint the same entry does both, so the marks stay until you show it again.

### Viewing

While `mode` is `'viewing'`, no command, shortcut, paste or drop changes the document, and an agent can only read it and show places in it. Only your application ends that state. The editors have no button for it, so put one on your page if the person may start to edit.

- **Word** shows its Read Mode, without the button that leaves it. The ribbon is hidden, and its application menu stays, for saving, printing and exporting.
- **PowerPoint** is in its read-only state, without its Edit Anyway button. The commands stay on the screen, and the editor says that the presentation is read-only when one of them would change it.
- **PDF** is in the state in which GenOffice shows a protected document. The commands that change it stay on the screen and are gray. Searching, zooming, comparing, copying text, `Recognize text`, printing, Save As, the conversions and the export as pictures work. Extracting and splitting pages do not, as in GenOffice.
- **Excel** has no such state in GenOffice, so this is an addition. The ribbon is hidden here too, except for the application menu. Selecting, scrolling, finding, zooming, copying and changing between sheets work.

A `.ppt`, `.odp` or `.otp` file that opens in this state opens at once. For editing, the editor first asks whether to convert it.

Edits that were made before stay in the document. The person can still save them, print, and export. Words that were recognized on a scan and not saved yet are the exception: on their own they do not make the PDF unsaved. They are saved together with earlier edits, or once your application allows editing again. Text that is being typed when the state begins is put into the document first, and an open dialog waits, out of sight, until editing is allowed again.

This decides what the person can do in the editor. It is not a protection of the file: whoever has your page open also has the bytes that you handed over.

## Agents

An agent can work on the open document while the person looks on: read it, change it, take its own change back, hear what the person has selected, show the person a place, and save. Your application passes the agent's calls to the editor, wherever the agent runs.

```js
import { agentTools } from 'clara-office/agent-tools'

const editor = embedEditor(container, {
  editor: 'word',
  from,
  document,
  onSave,
  settings: { agents: true },
})
const tools = agentTools.word // [{ name, description, inputSchema }, …] for your agent or your MCP server
const answer = await editor.runAgentCommand('read_document', {})
```

- **You allow it.** Without the setting `agents` every command is refused. You can switch it on and off at any time.
- **`agent-tools.js`** and `agent-tools.d.ts` are in the build, beside `embed.js`. The file is plain data without dependencies, for a browser and for Node.js. Each tool has a `name`, a `description` and an `inputSchema` in JSON Schema, which is the form in which MCP servers and the APIs of language models take tools. No name occurs twice, so the tools of several editors fit into one list. Take the file again when you take a new build.
- **`runAgentCommand(name, input)`** resolves with an answer that can be written as JSON. It rejects when the command is refused, and then nothing has changed. There are four exceptions, and the message names them: a batch of Excel operations of which one failed after others were applied, a PDF that was saved without a change that could not be written, a PDF command that asks the person first and fails after they agreed, which leaves the pages alone but makes the earlier changes part of the document, and a command that timed out, for example because your application took more than two minutes to store a file. Pass the message of the error on to the agent: it says why, and what to do instead. Commands run one after the other.

| For                               | Word                                                                                             | Excel                 | PowerPoint           | PDF                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------- | -------------------- | ----------------------------- |
| Reading                           | `read_document`, `read_blocks`                                                                   | `read_sheet`          | `read_deck`          | [PDF commands](#pdf-commands) |
| Changing                          | `insert_content`, `replace_blocks`, `apply_ops`, `insert_picture`, `insert_picture_at_selection` | `apply_sheet_ops`     | `apply_slide_ops`    | [PDF commands](#pdf-commands) |
| Taking its latest change back     | `undo_document`                                                                                  | `undo_sheet`          | `undo_deck`          | `undo_pdf`                    |
| What the person has selected      | `get_document_selection`                                                                         | `get_sheet_selection` | `get_deck_selection` | `get_pdf_selection`           |
| Showing the person a place        | `go_to_block`                                                                                    | `go_to_range`         | `go_to_slide`        | `goto_page`                   |
| Saving, which calls your `onSave` | `save_document`                                                                                  | `save_sheet`          | `save_deck`          | `save_pdf`                    |

In Word, Excel and PowerPoint, reading, changing and saving are the tools of GenOffice's MCP server, with their descriptions. The others are additions of this port, and so is the wording where a page differs from the desktop.

What an agent can count on, and what the person can:

- **Undo takes back only what the agent did.** When the person has edited since, it is refused, and the edit of the person stays. Called again, it takes back the change before. The person can undo the changes of an agent like their own.
- **The person can go on working.** An agent's change does not move their caret or their selection. A PDF scrolls to the change, unless they have the caret in a form field or have selected text. While they type in a cell, in a text box or in another place whose text is not in the document yet, a command that could lose it is refused with that reason, and works a moment later. So is a change while they are naming what to hide.
- **What the person hides from AI stays hidden.** The agent sees a placeholder such as `{{salary}}` in its place. While something is hidden, commands that could show it in a roundabout way are refused too: a search over it, a formula that reads it, a copy of it, and in Excel a filter, a pivot table and a defined name. In Word the words in text boxes and fields are then left out as well, because they cannot be hidden one by one. An agent cannot hide or show anything itself. In Excel a cell whose formula reads a hidden one, also by way of others, comes with a placeholder in the place of its result. In a workbook that is too large for the editor to load whole, every formula does. Two things are not followed: a result that the person moves, sorts or pastes elsewhere as a value, and the results of a What-If data table. The person sees all of it as before.
- **While the document is only viewed,** an agent can read, hear the selection and show a place. Everything else is refused. The same goes for a PDF whose owner forbids changes.
- **Pictures.** An agent has to send a picture itself, as a `data:` address, because the page loads nothing from another site. In Excel it cannot insert one, and a PDF takes PNG, JPEG and GIF.
- **Saving.** After `save_document` a Word document counts as saved. The person can still undo everything, also what the agent saved, and undoing makes the document unsaved again. With a `path` it goes on under that name, as after Save As. `save_sheet` saves only `.xlsx` workbooks, and `save_deck` a presentation that has a name. Edits that waited for `save_pdf` can no longer be undone after it, as after a save by the person. A change of whole pages still can. Leave these tools out of your list if the agent should not save.

An embedded editor has no menu entry `Connect an Agent…`. That is for a person who uses an editor in its own tab, and [web/cli/README.md](../web/cli/README.md#work-on-the-documents-that-are-open-in-the-browser) describes it. In your application, `agents` alone decides.

Whoever can call `runAgentCommand` can read the document and change it. Text in a document can also try to give an agent orders. Give the tools only to an agent that you would let do this, and let the person see when it is at work.

### PDF commands

GenOffice has no PDF tools in its MCP server. These are the tools of its built-in AI for PDFs, with their names, input and descriptions. Only `apply_ops` has another name here, `apply_pdf_ops`, because Word has a tool of that name.

| For                | Commands                                                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading            | `get_pdf_overview`, `read_pages`, `search_text`, `find_sensitive_info`, `read_annotations`, `list_form_fields`, `list_page_images`, `list_inserted_text`, `get_outline` |
| Comments and marks | `add_note`, `reply_note`, `edit_note`, `delete_note`, `markup_text`, `delete_markup`                                                                                    |
| Text of the page   | `edit_text`, `edit_block`, `move_text_block`                                                                                                                            |
| New text           | `insert_text`, `edit_inserted_text`, `move_inserted_text`, `delete_inserted_text`, `add_form_mark`                                                                      |
| Pictures           | `insert_image`, `transform_image`, `rotate_image`, `flip_image`, `crop_image`, `replace_image`, `set_image_opacity`, `remove_image_background`, `delete_image`          |
| Several at once    | `apply_pdf_ops`: values of form fields, new form fields, turning, deleting and ordering pages, and the properties of the document                                       |
| Pages              | `insert_blank_page`, `set_watermark`, `set_header_footer`                                                                                                               |
| After a question   | `set_page_size`, `crop_pages`, `replace_pages`, `extract_pages`, `split_pdf`, `split_pages`, `merge_pages`                                                              |
| Added by this port | `get_pdf_overview`, `undo_pdf`, `get_pdf_selection`, `save_pdf`                                                                                                         |

- **Left out** are `image_search`, `generate_image` and `create_document`, which need GenOffice's server.
- **What is not saved is read, too:** comments, values of form fields, corrected lines, new text, and which pages and fields were added or deleted. `list_inserted_text` reads the text on a new blank page. Only `find_sensitive_info` does not look in corrected lines and new text before a save, and its answer says so.
- **Text that a save cannot write** is refused at once by `edit_text` and `edit_block`, with the reason. It can hold letters that no font of the editor has, or be the second change in one piece of text: a PDF holds a line, or a part of it, as one piece, and a save keeps one change of it. Use `edit_block` to rewrite the paragraph with both changes, or save in between. A new change of the same words takes the place of the last one.
- **Some commands ask the person first.** The editor shows what the agent wants to do, and the command waits for the answer, however long it takes. When the person declines, the command is refused and nothing has changed. With `replace_pages` the person also chooses the file. `extract_pages`, `split_pdf`, `split_pages` and `merge_pages` leave the document as it is, and `onSave` gets their files as `'export'`. After one of these commands, what was changed before it can no longer be undone, as in GenOffice. When something could not go along with the pages, such as links to a page that is not in the file, the answer says so after `Could not be kept`. The answer of `save_pdf` says it in `note`.
- **No command redacts.** `find_sensitive_info` can mark what it finds. The person looks at the marks and applies them, as in GenOffice, and `onSave` then gets the redacted copy under a name of its own. The editor tells the person on which pages the same words still stand. `split_pages` only hides the rest of a page, and each part still holds all of its text. While there are marks, the commands that ask the person first are refused.
- **A PDF with a password** is read, edited and saved in the same way after the person has entered the password, and it stays locked with the same passwords. No answer to an agent has the password in it. An agent reads the text also where the owner of the PDF forbids copying: `get_pdf_overview` says which of `change`, `annotate`, `copy` and `print` the owner does not allow, and your application decides what to do with that. `runAgentCommand` waits until the password is entered. The files of `extract_pages`, `split_pdf`, `split_pages` and `merge_pages` have them, too. A PDF that the person chooses for `replace_pages` must have no password.

### Example: an agent outside the browser

[`web/examples/agent`](../web/examples/agent) is a small application with an MCP server. It opens a document of each kind, and an agent such as Claude Code changes them while you watch:

```bash
cd web
npm run build
node examples/agent/server.mjs ~/report.docx ~/budget.xlsx ~/plan.pptx ~/guide.pdf
```

It prints an address to open in the browser, and the command that adds the server to Claude Code. Tick the box on the page to allow agents. The server hands the page each call through an event stream, the page passes it to `runAgentCommand`, and the answer goes back the same way. Saving writes over the files that you named. The server accepts connections from your own computer only and asks nobody who they are. An application on a network has to check both the person and the agent.

## What a person sets up

Keyboard shortcuts, the dictionary, templates, themes, AutoText, options, and the signatures and seals of the PDF editor stay in the browser, for the site of the editors. No document is kept, and nothing you give in `settings`.

- A browser may keep things apart for each site that embeds the editors. What a person sets up in your application is then not there in another application or in the stand-alone page. Where it does not keep them apart, all of them share it.
- A browser can also be set to keep nothing for a frame of another site. The editor works, but the person starts again each time, and a theme or a signature is not kept.

With `personal` your application keeps all of this instead, and it follows the person to another computer. The browser then keeps only the names of the installed fonts, which are of no use on another computer.

```js
const personal = {
  items: await loadItemsOf(person),
  async onChange(name, value) {
    const address = `/people/me/office/${encodeURIComponent(name)}`
    const stored = await fetch(
      address,
      value === null ? { method: 'DELETE' } : { method: 'PUT', body: value },
    )
    if (!stored.ok) throw new Error('The server did not take it.')
    if (value === null) delete personal.items[name]
    else personal.items[name] = value
  },
}
embedEditor(container, { editor: 'word', from, document, onSave, personal })
```

- **`items`** is an object with everything that `onChange` handed over, by name. A value is a string, or an `ArrayBuffer` or `Uint8Array`. You may give a string back as its bytes in UTF-8. The editor reads `items` when it starts, so keep it up to date for the next one.
- **`onChange(name, value)`** stores one item, or deletes it when `value` is `null`. Calls for the same name come one after the other. For a template, a theme or the signatures the editor waits for the promise, and tells the person when it rejects. For everything else a rejection only goes to the console of the browser, and the editor goes on with the new value. Settle the promise in every case, because the next call for that name waits for it.
- **Names and values belong to the editors.** Do not change them. An editor ignores a name that it does not know. Templates and themes have the names `Templates/….dotx`, `Templates/….potx` and `Themes/….thmx`, and are ordinary files. The signatures and seals are one item, `pdf-signatures.json`. They are pictures of how a person signs, so give them to that person only. A template can be as large as a document.
- **Keyboard shortcuts** are kept apart for a Mac and for other computers, because their keys differ. All other items are the same everywhere.
- **One object for all editors on the page.** Editors that get the same `personal` object tell each other of changes. Word lists the themes when it starts, so a theme that another editor saved shows in the next one.
- **New from Template** is not in an embedded editor. A template that a person saves arrives in `onChange`, for your own list of templates. Without `personal` it arrives in `onSave` as an `export`.

A person clears all of it with Forget My Settings… in the menu. With `personal` that calls `onChange` with `null` for each item.

## Recent files

```js
recent: {
  files: [{ name: 'Plan.docx', id: 7 }, { name: 'Report.docx', id: 3 }],
  onOpen: (file) => openInMyApplication(file.id),
}
```

Word and PowerPoint then have Open Recent in the File menu, with the first ten names. `onOpen` gets the object from your list. The editor goes on showing its document: ask about unsaved edits if you need to, remove the editor and embed a new one. Without `recent`, or with an empty list, the menu is not there. GenOffice's Excel editor has no such menu, so nothing shows in Excel, and the PDF editor does not show the list either.

## Another name

`editor.rename(name)` gives the open document another name. The next save hands it over under that name, and the title of the editor's page follows. The promise resolves with the whole name. The extension stays, so `rename('Plan')` gives `Plan.docx`. A slash becomes a hyphen, and a name with nothing in it is refused.

Renaming is not an edit, and nothing is saved. While your application stores a file, `rename` rejects, so do it after `onSave` has ended. For a new workbook Excel still asks the person for a name at the first save, and suggests yours. A workbook that is converted, such as an `.xls` file, keeps its old extension until that save.

## Errors

`opened` rejects with an `EmbedError`. `code` is for your program. `message` is for the person, in the language of the editor. Only the messages of `failed` and `no-editor` are technical and in English.

| `code`                  | Meaning                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `unsupported-type`      | The editor does not open files with this extension                                                                                       |
| `damaged`               | The file is damaged, or not what its extension says. So is an `.odp` file with a password, and a presentation without slides             |
| `too-large`             | The file is over the limits of the editor                                                                                                |
| `password-protected`    | The file has a password, and the editor cannot ask for the password of this kind of file, such as `.pptx`, `.xls` or `.ods`              |
| `canceled`              | The person closed a question that came before the document, such as the one for its password                                             |
| `failed`                | The editor could not start                                                                                                               |
| `site-not-allowed`      | The site of your page is not in `embed-sites.json`                                                                                       |
| `version-not-supported` | `embed.js` and the editor speak different versions of the contract, or a `connect` message is not as described below                     |
| `no-editor`             | Nothing answered ten seconds after the page at `from` had loaded. The address is wrong, or your content security policy blocks the frame |

When Word opens a document, the console of the browser shows the warning `original archive write failed`. It is expected. On the desktop GenOffice keeps a copy of every file that it opens, and the page keeps none.

After an error the editor shows the reason and nothing else. An empty document in the place of a damaged one could otherwise be saved over it.

## What is different in an embedded editor

- New, Open, New from Template and New Window are not there, Open Recent shows only what your application supplies, and a document dropped on the window is not opened. Your application decides which document the editor shows.
- Comparing two documents in Word opens the result in a browser tab of its own. That tab is a stand-alone editor: what is saved there is downloaded, and what the person sets up there stays in the browser.
- AutoSave is offered, unless `showAutoSave` is `false`. The stand-alone page has none, because every save would be another download.
- A `.ppt`, `.odp` or `.otp` file counts as unsaved from its first edit on. In the stand-alone page it does so at once, because its new form is nowhere else.
- Everything else is as in the stand-alone page.

## What is different in the PDF editor

- **The person has no AutoSave switch,** because GenOffice's PDF editor has none. Your application decides with `autoSave`. GenOffice saves a PDF by itself after the first save by the person. Here it does not, unless `autoSave` is `true`.
- **`measurementUnit` and `showHideFromAi` do nothing.** GenOffice's PDF editor does not ask for the unit, and has no entry that hides something from AI.
- **Printing and exporting do not save.** GenOffice writes the edits to the file first, so that the output has them. Here they are in the output too, and the document stays unsaved. That holds for a smaller copy, pictures, extracted pages, `Merge pages` and `Split pages`, and `onSave` gets each of these as `'export'`.
- **A save adds to the file.** The changes come behind the bytes that you gave, as GenOffice writes them. A file with a password is written anew. As in GenOffice, a copy made with Save As leaves the earlier versions out when they take up more than a sixth of the file, unless the file is signed. After the person removed an attached file, the whole PDF is written anew, so that nothing of it is left. After the person added, deleted or moved pages, or put in those of another file, the PDF is written anew, so that nothing of a deleted page is left. Text that was corrected and comments that were deleted stay readable in the earlier part of the file otherwise, and what `Crop pages` hides stays in the page. Redaction takes text and pictures out. In a signed PDF the bytes that the signature covers stay, as long as the changes can be added behind them. The contents of an attached file that the person removed are then still in the file. The signature is left out when pages were changed in this way, when redactions were applied, when the password was set, changed or removed, and when the PDF has a password. The editor says that the signature could not be kept. Before a save that changes pages or writes a file with a password it also says that it will go. A smaller copy never has the signature. The open document keeps it, unless it had edits that were not saved yet and take the signature out: these go into the open document before the copy is made.
- **Text that is being written counts as unsaved**, although a comment or a corrected line is in the document only when the person has finished it.
- **A password stays with the file.** The person is asked for it, and what `onSave` gets is locked with it. A PDF whose owner forbids changes can only be read, also when the owner permits comments or filling in a form, until the person enters the password of the owner with `Enter Owner Password…` in the File menu. The owner can also set, change or remove the password in the editor, and `onSave` then gets the bytes of that. The editor does not tell your application about it. A smaller copy, and a new file made from pages, are locked in the same way. Pictures have no lock, so the person is asked before they are made. When the owner forbids copying, the person needs the password of the owner. A PDF that is locked with a certificate ends as `damaged`.
- **A converted PDF is an export.** `PDF Converter` makes a Word, Excel, PowerPoint, HTML or Markdown file, and `onSave` gets it with `kind: 'export'`. A Markdown file with pictures comes as [several files](#several-files-at-once). The new file has no password. The person is told so when the PDF has one, and a PDF whose owner forbids copying is converted only after the person entered the password of the owner. While `mode` is `'viewing'` the person cannot enter it. For HTML and Markdown the editor opens `docs.html` in a frame that nobody sees, and removes it afterwards. Keep that page beside `pdf.html`. When your application hides the editor with `display: none` meanwhile, the file comes after it is shown again.
- **The files of `Split PDF` come one by one**, each with a call of `onSave`, and not as one set.
- **Signing:** when a person signs the document, `onSave` gets the signed copy as `'document'`, under the name that the person gave it. Refuse it, and the editor stays with the document as it was. The certificate and its password never reach the application.
- **Left out:** GenOffice's built-in AI with its search for and creation of pictures, and signing with a certificate that the operating system keeps, which needs a program of the operating system. [The README](../README.md#not-working-yet) lists what is not there yet.

## What your page needs

- **A place on the screen.** Do not hide the container with `display: none` while you wait for `opened`. A browser does not draw in a hidden frame, and Excel waits until it has drawn. Lay something over it instead.
- **Its content security policy** has to allow the frame: `frame-src https://office.example.com`. The editors need no cross-origin isolation headers.
- **Permissions.** `embed.js` passes on the clipboard, full screen, the list of installed fonts, the microphone, screen recording, a second screen and sound. A `Permissions-Policy` header of your page can still take them away.
- **No `sandbox` attribute.** The editors do not run without an origin of their own.
- **Leaving the page.** The browser asks before it closes a page whose editor has unsaved edits, if the person has clicked in the editor. It does not ask when your own code removes the frame.
- **Reloading only the frame** loses the document, and the frame stays empty. Embed the editor again.

## Security

- The editor listens to the window that embeds it and to no other, and only if the browser says that this window is of a listed site. It then takes one `MessagePort` from that window and hears nothing else.
- `embed.js` listens to its own iframe only, and hands the document to the origin of `from` only.
- `embed-sites.json` decides who may hand documents to the editor. It does not keep another site from showing the stand-alone page in a frame. The header `Content-Security-Policy: frame-ancestors 'self' https://app.example.com` on the editors' site does that. The PDF editor needs `'self'` for its conversion to HTML and Markdown.

## The messages

`embed.js` is the supported way in. This is what it does, for an application that cannot use it. The types are in [`web/embed/embed.ts`](../web/embed/embed.ts).

1. The application loads `docs.html`, `sheets.html`, `slides.html` or `pdf.html` with `?embed=1` in an iframe.
2. The editor posts `{ type: 'clara-office:hello', version }` to the window around it.
3. The application answers with `{ type: 'clara-office:connect', version, document, settings, personal, recent }` and a `MessagePort`. `document` is `{ name, bytes }`, with `bytes` as an `ArrayBuffer`, or `'new'`. `personal` is the object with the items, and `recent` a list of names. These two and `settings` can be left out. `embed.js` also puts the language into the address as `lang`, so that the page does not load another one first. If the editor refuses, it posts `{ type: 'clara-office:refused', code, message }`.
4. Everything else goes through the port:

| From        | Message                                   | Meaning                                                                                                                        |
| ----------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Editor      | `{ type: 'opened' }`                      | The document is on the screen                                                                                                  |
| Editor      | `{ type: 'open-failed', code, message }`  | It cannot be opened                                                                                                            |
| Editor      | `{ type: 'save', id, kind, name, bytes }` | Store this file and answer with the same `id`                                                                                  |
| Editor      | `{ type: 'save', id, kind, name, files }` | Store these files together, and answer in the same way                                                                         |
| Editor      | `{ type: 'unsaved', unsaved }`            | The document has edits that are not stored, or has none any more                                                               |
| Editor      | `{ type: 'keep', id, name, value }`       | Keep this item, or delete it when `value` is `null`, and answer with the same `id`                                             |
| Editor      | `{ type: 'open-recent', index }`          | The person chose this entry of `recent`                                                                                        |
| Application | `{ type: 'kept', name, value }`           | Another editor changed this item, or deleted it when `value` is `null`                                                         |
| Application | `{ type: 'set', id, settings }`           | Change these settings                                                                                                          |
| Application | `{ type: 'rename', id, name }`            | Give the document this name                                                                                                    |
| Application | `{ type: 'agent', id, name, input }`      | Carry out this command of an agent                                                                                             |
| Editor      | `{ type: 'done', id, value }`             | The request with this `id` is carried out. `value` is the whole name after a `rename`, and the answer to a command of an agent |
| Editor      | `{ type: 'not-done', id, message }`       | It is not, and nothing has changed                                                                                             |
| Application | `{ type: 'stored', id }`                  | It is stored                                                                                                                   |
| Application | `{ type: 'not-stored', id, message }`     | It is not. An empty `message` gets a sentence of the editor                                                                    |

Ignore a message whose type you do not know. The editor answers a request that it does not know with `not-done`.

## Versions

The number of the contract changes only when an application written for the number before would no longer work. New messages, options and error codes can come without a new number. The changelog says how to go from one number to the next.
