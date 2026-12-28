# clara-office

**English** · [한국어](README.ko.md)

clara-office is a web port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It is an independent project and is not affiliated with or endorsed by Genspark.

It runs GenOffice's Word, Excel and PowerPoint editors in the browser as static files. There is no server: a document is opened, edited and saved inside the tab, and nothing is sent anywhere.

> **Status: early development.** There is no release yet. The table below lists only what has been verified.

|                         | Word | Excel | PowerPoint |
| ----------------------- | ---- | ----- | ---------- |
| Opens in the browser    | yes  | yes   | yes        |
| Edit one place and save | yes  | yes   | yes        |
| Embedding API           | yes  | yes   | yes        |
| Agents change files     | yes  | yes   | yes        |
| Agents in an open page  | yes  | yes   | yes        |

## How it works

GenOffice is a desktop application: a window that draws the editor, and a main process that owns the files. clara-office keeps both and changes what is underneath. The main process runs unmodified in a Web Worker, and a small runtime stands in for Electron and Node.js. The Excel engine, written in Rust, is compiled to WebAssembly. [docs/architecture.md](docs/architecture.md) explains the design and the reasons for it.

Files are saved the way GenOffice saves them. A change to one paragraph, one cell or one slide rewrites the parts of the file that hold it and its style; the other parts are copied byte for byte. Word documents also record the time and count of the save, as GenOffice does on the desktop.

## Spelling in Word

The Word editor underlines misspelled English and Korean words. GenOffice checks no Korean; this port adds it. In statutes, encyclopedia articles and government news, it marks about 5% of the Korean words, and most of those are correct words that the dictionary does not have. It does not find wrong spacing, or a correct word in the wrong place. A word that mixes scripts or starts after a digit, such as `API를` or `3개월간`, is not checked.

To switch a language off, right-click a marked word and choose **Language**. The same menu switches it on again. If no word is marked any more, type a misspelled word of the other language first.

## Copy and paste

Text, tables and pictures go between the three editors, other browser tabs and other applications. What was copied last is what is pasted. A range of cells becomes a table in Word and in PowerPoint, up to 75 rows and columns in PowerPoint; a larger range becomes text there. Text pasted on a slide becomes a text box without formatting, as in GenOffice; pasted into a text that you are editing, it keeps its formatting. Slides and shapes go from one presentation to another in another tab and stay editable.

The keyboard works without a permission. The Paste buttons and menu entries read the clipboard, for which the browser asks you once. If you refuse, the page says how to paste.

A browser limits what a page can put on the clipboard and take from it:

- A page writes text, HTML and PNG pictures. A JPEG, GIF or BMP picture reaches another application as a PNG picture. Between two Word documents it keeps its format.
- RTF, metafiles (EMF, WMF), PDF, files, and the own formats of Microsoft Office and other applications cannot be written or read. So a shape or a slide object is a picture in Microsoft PowerPoint, and a whole slide cannot be pasted there. A shape copied in Excel stays in its workbook, as in GenOffice.
- A picture that is on the clipboard only by its web address is left out, with a message, because the page loads nothing from other sites. The same goes for the pictures inside a text copied from Microsoft Word, which it names by a file on your disk.
- Copies of slides or objects over about 200 MB can be pasted only in their own tab, and pictures inside a copied Word passage reach another tab or application up to 50 MB in all.
- The picture of a copied object, and the pictures inside a copied Word passage, are added a moment after the copy. If you switch to another window at once, they are missing there.

## What the browser remembers

Your keyboard shortcuts, dictionary, templates, themes, AutoText and options are there the next time you open an editor in the same browser. `Forget My Settings…`, beside `About Clara Office` in the menu, deletes all of it. Saving a template or a theme puts it into the gallery, and `Save as File` in the same dialog downloads it instead. No document is kept. A browser can delete what it keeps, for example when you clear the data of the site, so keep a file of a template that you cannot lose.

## Embedding

A page of another site can hold an editor. It hands over a document, receives what the person saves, and tells the editor when it could not store a file. It also knows whether there are unsaved edits, lets the person edit or only view, can keep what the person sets up, and sets the author's name, the language, the theme and the unit.

```js
import { embedEditor } from './embed.js'

embedEditor(document.querySelector('#editor'), {
  editor: 'word',
  from: 'https://office.example.com/',
  document: { name: 'report.docx', bytes },
  settings: { mode: 'editing', author: 'Kim Haneul', language: 'en', theme: 'system' },
  onSave: async (saved) => {
    /* Store saved.bytes, or each of saved.files. Throw if that fails. */
  },
})
```

The sites that may do this are listed in a file beside the editors. [docs/embedding.md](docs/embedding.md) describes every option, event and error.

When you allow it, an agent works on the open document too. It reads, changes, takes its own change back, sees what the person has selected and shows them a place. The build has the tool definitions ready for an agent or an MCP server, and [an example](docs/embedding.md#example-an-agent-outside-the-browser) lets Claude Code change three open documents.

An editor in its own tab needs no application for that. Choose `Help > Connect an Agent…` in the ☰ menu and enter a code from Claude Code on the same computer. The connection is off until then, shows in every view while it is on, and ends when you switch it off, close the tab or open another document in it. The page talks to one program on your computer. What the agent reads, it may send to the service it uses. [web/cli/README.md](web/cli/README.md#work-on-the-documents-that-are-open-in-the-browser) says how to set it up.

## Command line

`clara-office` reads, changes and checks `.docx`, `.xlsx` and `.pptx` files without a browser, with the same code as the editors. It needs Node.js 22.12 or later and nothing else. It makes no network request, except that `clara-office connect` talks to the editor in your browser, inside your computer. It is the command line of GenOffice without the parts that need its desktop application or the web.

```bash
clara-office docs read report.docx --json
clara-office sheet apply budget.xlsx --cells cells.json --out budget-2.xlsx
clara-office help
```

There is no published package yet. `npm run build:cli` makes it in `web/cli/dist`, and `npm install --global ./cli/dist` puts the command on your path. [web/cli/README.md](web/cli/README.md) describes it.

An agent can use it too. `clara-office mcp` gives Claude Code, or another MCP client, 23 tools that read and change files on your computer:

```bash
claude mcp add clara-office -e CLARA_OFFICE_ALLOWED_ROOTS="$PWD" -- clara-office mcp
```

It reads saved files whole, also what `Hide the selection from AI` hides from an agent in an open page.

## Not working yet

- Starting the Word page with a file in another format. The address has to end in `.docx`. From inside the editor, Open and dropping a file on the window also take `.doc`, `.dot`, `.dotx`, `.odt` and `.ott`.
- Setting a password on a workbook that has none, and opening password-protected presentations, `.doc`, `.xls` and OpenDocument files. GenOffice does not do that either.
- Writing a PDF file directly, or choosing a printer, copy count, collation or duplex mode inside the Excel Print dialog. Both commands open the browser's print dialog, which handles printer options and saving as PDF.
- Exporting presentation slides as images into a chosen folder on disk (`File > Export > Images`); the browser downloads all slide images together as a ZIP archive instead.
- Refreshing external web query connections in Excel (`Data > Queries & Connections`). The page makes no requests to other sites.
- Capturing desktop OS window thumbnails in Excel and PowerPoint (`Insert > Screenshot`). The browser uses its screen-sharing permission prompt instead of listing OS windows.
- Exporting the pages of a Word document as pictures. GenOffice turns the document into a PDF and draws the pages from that. A browser keeps the PDF of its print dialog to itself and gives a page no picture of what it shows.
- Linking a Word document to another file: a picture, the text of a document, the target of a hyperlink, or a pasted link (`Edit > Links…`). The options for it are hidden or greyed out. The content itself goes in.
- Moving or renaming the open file on disk (`File > Move`, `File > Rename`), or reopening files from `Open Recent`. A page cannot open a file of your disk again, so that menu is there only when an application that embeds the editor supplies the list.
- Arranging, merging, minimising or switching desktop editor windows (`Arrange All`, `Merge All Windows`, `Switch Tabs`, `Minimize`, `Close`), and the desktop `Settings` window. Opening a new window opens a new browser tab, and browser-owned shortcuts (`Cmd/Ctrl+N`, `W`, `T`) are handled by the browser.
- Showing HTML fragments (`altChunk`) embedded in a Word document. They are not drawn on the page and are kept unchanged when the file is saved.
- Zotero. The fields of a document are kept, and its tab is hidden.
- A picture of the first page in the gallery for a template that you save from the Word editor.
- Compressing or converting pictures inside a presentation when they are in formats other than PNG and JPEG (such as EMF, WMF, or TIFF); PNG and JPEG pictures are compressed in the browser.
- AutoSave in the stand-alone page, where every save is a download. In an embedded editor it saves to the application.
- Recovery copies are lost when the tab closes, and the Word editor makes none. The page asks before it closes with unsaved changes.

## Build

You need Node.js 22.12 or later and [rustup](https://rustup.rs).

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
cd web
npm ci
npm run build:engine
npm run build
npm run preview
```

`web/dist` then holds the static files, `web/cli/dist` the command line, and the preview serves the pages at `http://localhost:5180/docs.html`, `/sheets.html` and `/slides.html`. `?file=` opens a file from the same site; without it, the page starts a new document.

## Not included

- PDF, Markdown and HTML editing, and Hancom (`.hwp`) documents. GenOffice has these; this port does not cover them.
- Real-time co-editing.
- GenOffice's built-in AI (including AI proofreading/grammar, thesaurus/synonyms and translation), account sign-in, usage statistics, updater and font downloads. They cannot work here, because the page and its worker reach no other site.
- Features that GenOffice itself does not build: inserting OLE objects, online pictures, dictation and Word screenshots.

## Relationship to GenOffice

The document engines and the editors are GenOffice's work. This repository continues its git history, follows its releases by merging them, and keeps its own code in [`web/`](web/). [MODIFICATIONS.md](MODIFICATIONS.md) states what was changed. If you want the desktop application, or its AI features, use [GenOffice](https://github.com/genspark-ai/genoffice).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE), the same as GenOffice. [NOTICE](NOTICE) carries the attributions. The Korean spelling dictionary, `spelling/ko.*` in a build, is a separate work under the GPL-3.0. `THIRD-PARTY-NOTICES.txt` in the build has its source address.
