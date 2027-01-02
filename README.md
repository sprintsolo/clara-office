# clara-office

**English** · [한국어](README.ko.md)

clara-office is a web port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It is an independent project and is not affiliated with or endorsed by Genspark.

It runs GenOffice's Word, Excel, PowerPoint and PDF editors in the browser as static files. There is no server: a document is opened, edited and saved inside the tab, and nothing is sent anywhere.

<p>
  <img src="web/demo/pictures/word.png" alt="A report in the Word editor" width="32%" />
  <img src="web/demo/pictures/excel.png" alt="A budget in the Excel editor" width="32%" />
  <img src="web/demo/pictures/powerpoint.png" alt="Slides in the PowerPoint editor" width="32%" />
</p>

> **Try the live demo:** [sprintsolo.github.io/clara-office](https://sprintsolo.github.io/clara-office/) · **npm:** `npm install clara-office`
>
> The table lists only what has been verified. [Not working yet](#not-working-yet) lists what is missing.

|                         | Word | Excel | PowerPoint | PDF       |
| ----------------------- | ---- | ----- | ---------- | --------- |
| Opens in the browser    | yes  | yes   | yes        | yes       |
| Edit one place and save | yes  | yes   | yes        | yes       |
| Embedding API           | yes  | yes   | yes        | yes       |
| Agents change files     | yes  | yes   | yes        | read only |
| Agents in an open page  | yes  | yes   | yes        | yes       |

## Build and try it

You need Git, Node.js 22.12 or later with npm 10 or later, and Rust. Install Rust with the command on [rustup.rs](https://rustup.rs), and open a new terminal afterwards so that it finds `cargo`. The build then fetches the version of Rust that it needs by itself. On Linux, Rust also needs a C compiler, which the package `build-essential` brings on Debian and Ubuntu.

The build needs about 4 GB of free memory, and 7 GB of disk for Rust, all downloads and the application below. It takes about five minutes on a Mac with an M4 processor. It runs on macOS and Linux. Nobody has tried it on Windows.

```bash
git clone https://github.com/sprintsolo/clara-office.git
cd clara-office
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
cd web
npm ci
npm run build:engine
npm run build
npm run demo
```

`npm ci` prints warnings about old packages and vulnerabilities. They come from GenOffice's own list of packages and do not stop the build, so leave them as they are.

Open `http://localhost:5181` in Chrome. The demo is a folder of static files, `web/demo/dist`, with four sample documents.

`npm run build` puts the editors into `web/dist` and the command line into `web/cli/dist`. To pack them into one npm package, stop the demo and run:

```bash
npm run package
```

`web/release/clara-office-0.4.1.tgz` then holds the four editors, the function that embeds them, and the command line. It is 62 MB, and 158 MB once installed. Beside it are the editors alone and the demo, each as a `.zip` file. Nothing is published.

## Put an editor on your page

A page of your application can hold an editor. Your page hands over a document and receives what the person saves, so your application keeps the files. The steps below make a small application in a folder `my-page` beside `clara-office`. It opens one document and stores it again.

1. Install the package, copy the editors to a place that your server sends to the browser, and make a document to work on:

   ```bash
   cd ../.. # from clara-office/web
   mkdir -p my-page/public/files && cd my-page
   npm init -y
   npm install ../clara-office/web/release/clara-office-0.4.1.tgz
   cp -R node_modules/clara-office/editors public/office
   echo '# My report' > report.md
   npx clara-office create --type docx --from report.md --out public/files/report.docx
   ```

2. Write the page:

   ```html
   <!-- public/index.html -->
   <!doctype html>
   <meta charset="utf-8" />
   <style>
     html,
     body,
     #editor {
       height: 100%;
       margin: 0;
     }
   </style>
   <div id="editor"></div>
   <script type="module">
     import { embedEditor } from '/office/embed.js'

     const address = '/files/report.docx'
     const editor = embedEditor(document.querySelector('#editor'), {
       editor: 'word', // or 'excel', 'powerpoint', 'pdf'
       from: '/office/',
       document: { name: 'report.docx', bytes: await (await fetch(address)).arrayBuffer() },
       async onSave(saved) {
         if (saved.kind !== 'document')
           throw new Error('This page stores only the document itself.')
         const stored = await fetch(address, { method: 'PUT', body: saved.bytes })
         if (!stored.ok) throw new Error('The server did not take the file.')
       },
     })
     await editor.opened
   </script>
   ```

3. Write the server. Any server will do if it sends `.wasm` files as `application/wasm`:

   ```js
   // server.mjs
   import { readFile, rename, writeFile } from 'node:fs/promises'
   import { createServer } from 'node:http'
   import { extname } from 'node:path'

   const TYPES = {
     '.html': 'text/html',
     '.js': 'text/javascript',
     '.css': 'text/css',
     '.svg': 'image/svg+xml',
     '.wasm': 'application/wasm',
   }
   createServer(async (request, response) => {
     try {
       const { pathname } = new URL(request.url, 'http://localhost')
       const file = `public${pathname === '/' ? '/index.html' : pathname}`
       if (request.method === 'PUT' && pathname === '/files/report.docx') {
         await writeFile(`${file}.new`, request)
         await rename(`${file}.new`, file)
         return response.writeHead(204).end()
       }
       const bytes = await readFile(file)
       response.writeHead(200, {
         'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
       })
       response.end(bytes)
     } catch {
       if (!response.headersSent) response.writeHead(404)
       response.end()
     }
   }).listen(8080, '127.0.0.1')
   ```

4. Run `node server.mjs` and open `http://localhost:8080`. Click in the text, type something and press Cmd+S or Ctrl+S. `public/files/report.docx` now has your change. The menus are in the language of your browser, unless you give `settings: { language: 'en' }`.

For a new version of the package, delete `public/office` before you copy the editors again.

With a bundler, write `import { embedEditor } from 'clara-office'`. TypeScript types are included.

- **Save.** The editor says that it saved only after `onSave` has ended. When `onSave` throws, the person sees the message, and the edits still count as unsaved.
- **Another site.** The editors can be on another site than your page. List your page's site in `embed-sites.json` beside the editors, for example `{ "sites": ["https://app.example.com"] }`, and give `from` the whole address.
- **More.** Your page can hear about unsaved edits, switch between editing and viewing, turn on AutoSave, keep a person's settings, and set the author's name, language, theme and unit. [docs/embedding.md](docs/embedding.md) describes every option, event and error.

## Let an agent work on the open document

An agent of your application can read the open document, change it, take its own change back, see what the person has selected, show the person a place, and save. The person sees each change at once and can undo it. What the person hides with `Hide the selection from AI` does not reach the agent, with two exceptions in Excel that [docs/embedding.md](docs/embedding.md#agents) names. The PDF editor has no such entry, so an agent can read the whole PDF.

Two parts of the package do this. `agentTools` from `clara-office/agent-tools` describes the tools, in the form that MCP servers and the APIs of language models take. `editor.runAgentCommand(name, input)` carries out one call in the page. If your agent runs in the page, these two are all it needs.

An agent outside the browser, such as Claude Code, needs a way to the page. These steps give the application above an MCP server that passes each call to the page and brings the answer back:

1. In `my-page`, run `npm install @modelcontextprotocol/sdk@1`.

2. Add this to the end of the script of the page:

   ```js
   new EventSource('/calls').onmessage = async ({ data }) => {
     const { id, name, input } = JSON.parse(data)
     const answer = await editor.runAgentCommand(name, input).then(
       (value) => ({ id, text: JSON.stringify(value) ?? 'done' }),
       (error) => ({ id, text: error.message, isError: true }),
     )
     await fetch('/answers', { method: 'POST', body: JSON.stringify(answer) })
   }
   await editor.set({ agents: true })
   ```

3. Write the MCP server:

   ```js
   // agent.mjs
   import { randomUUID } from 'node:crypto'
   import { json } from 'node:stream/consumers'
   import { Server } from '@modelcontextprotocol/sdk/server/index.js'
   import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
   import {
     CallToolRequestSchema,
     ListToolsRequestSchema,
   } from '@modelcontextprotocol/sdk/types.js'
   import { agentTools } from 'clara-office/agent-tools'

   const HOST = 'localhost:8080'
   const CLOSED = { text: 'The document is not open in the browser.', isError: true }
   const waiting = new Map()
   let page

   function connectPage(response) {
     if (page) return response.writeHead(409).end()
     page = response
     response.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(': connected\n\n')
     response.on('close', () => {
       page = undefined
       for (const answer of waiting.values()) answer(CLOSED)
       waiting.clear()
     })
   }

   function askPage(name, input) {
     if (!page) return CLOSED
     const id = randomUUID()
     page.write(`data: ${JSON.stringify({ id, name, input })}\n\n`)
     return new Promise((answer) => waiting.set(id, answer))
   }

   async function serveTools(request, response) {
     const server = new Server(
       { name: 'my-page', version: '1.0.0' },
       { capabilities: { tools: {} } },
     )
     server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: agentTools.word }))
     server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
       const { text, isError } = await askPage(params.name, params.arguments)
       return { content: [{ type: 'text', text }], isError }
     })
     response.on('close', () => server.close())
     const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
     await server.connect(transport)
     await transport.handleRequest(request, response)
   }

   export async function serveAgent(request, response) {
     const { host, origin = `http://${HOST}`, 'sec-fetch-site': from = 'none' } = request.headers
     const isOwn = host === HOST && origin === `http://${HOST}` && /^(same-origin|none)$/.test(from)
     if (!isOwn) response.writeHead(403).end()
     else if (request.url === '/calls') connectPage(response)
     else if (request.url === '/answers') {
       const { id, ...answer } = await json(request)
       waiting.get(id)?.(answer)
       waiting.delete(id)
       response.writeHead(204).end()
     } else if (request.url === '/mcp') await serveTools(request, response)
     else return false
     return true
   }
   ```

4. Add two lines to `server.mjs`:

   ```js
   import { serveAgent } from './agent.mjs' // at the top of the file
   if (await serveAgent(request, response)) return // the first line inside "try"
   ```

5. Start `node server.mjs` again, open `http://localhost:8080` in Chrome and leave it open. In another terminal, also in `my-page`, give the server to Claude Code and ask for a change:

   ```bash
   claude mcp add --transport http my-page http://localhost:8080/mcp
   claude "Add a short summary to the open document and save it."
   ```

   Claude Code asks before it uses a tool. With `claude -p`, which cannot ask, add `--allowedTools mcp__my-page`. The change appears on the page, and saving calls your `onSave`.

The first tab that opens the page has the connection until it is closed. The check in `serveAgent` keeps other sites out, and `127.0.0.1` in `server.mjs` keeps other computers out. Nothing here asks who a person or an agent is. An application on a network has to check both.

[`web/examples/agent`](web/examples/agent) does the same for a Word, an Excel, a PowerPoint and a PDF document on one page. After `npm run build` you can run it with files of your own:

```bash
cd web
node examples/agent/server.mjs ~/report.docx ~/budget.xlsx ~/plan.pptx ~/guide.pdf
```

Open the address that it prints, tick the box on the page that allows agents, and run the `claude mcp add` command that it prints. [docs/embedding.md](docs/embedding.md#agents) lists the tools and what an agent may do.

### Without an application

An editor in its own tab, such as the demo, needs no application for this. Choose `Help > Connect an Agent…` in the ☰ menu and enter a code from Claude Code on the same computer. The connection is off until then, shows in every view while it is on, and ends when you switch it off, close the tab or open another document in it. The page talks to one program on your computer. What the agent reads, it may send to the service it uses. [web/cli/README.md](web/cli/README.md#work-on-the-documents-that-are-open-in-the-browser) says how to set it up.

## Command line

`clara-office` reads, changes and checks `.docx`, `.xlsx` and `.pptx` files without a browser, with the same code as the editors. It reads the text of a PDF, and turns a PDF into one of these files or into Markdown. It needs Node.js 22.12 or later and nothing else. It makes no network request, except that `clara-office connect` talks to the editor in your browser, inside your computer. It is the command line of GenOffice without the parts that need its desktop application or the web.

```bash
clara-office docs read report.docx --json
clara-office sheet apply budget.xlsx --cells cells.json --out budget-2.xlsx
clara-office help
```

It is in the npm package: `npm install --global clara-office` puts the command on your path (or, after `npm run package` in `web`, `npm install --global ./release/clara-office-0.4.1.tgz`). [web/cli/README.md](web/cli/README.md) describes it.

An agent can use it too. `clara-office mcp` gives Claude Code, or another MCP client, 23 tools that read and change files on your computer:

```bash
claude mcp add clara-office -e CLARA_OFFICE_ALLOWED_ROOTS="$PWD" -- clara-office mcp
```

It reads saved files whole, also what `Hide the selection from AI` hides from an agent in an open page.

## From a Node.js program

Two more packages work on files in a program of your own, without a browser window or a person. `clara-office-files` reads and edits Word, Excel and PowerPoint files and PDFs, and appends one file to another of the same kind. `clara-office-render` makes PDFs and pictures of their pages, and pictures of the pages of a PDF. Both need Node.js 26 or later, on macOS or Linux.

```bash
npm install clara-office-files clara-office-render
```

Install only the one that you need. [The guide](docs/library.md) shows how to use them.

## Supported browsers

Chrome and Edge on a computer. The tests run in Chrome on macOS and in Chromium on Linux. Edge has the same engine. The commands of the PDF editor were also tried in Edge 159, and it did and saved the same as Chrome. The other editors have not been tested in Edge by themselves.

Firefox and Safari are not supported. What happened in Firefox 153 and in WebKit 26.5, the engine of Safari:

- Word, in one check on Linux: both opened, changed and saved a document. A new document did not open in WebKit there. It did in the WebKit of macOS.
- PDF, in one check on macOS: in Firefox, the comments, drawings, forms, text, pictures, changes of pages, redaction, search and saving worked as in Chrome, and so did printing as far as the browser's print dialog. In WebKit the same worked. The list of attachments shows their size there, but not always their name. Text recognition worked in both, and a page took about 5 seconds in WebKit, as in Chrome, and more than a minute in Firefox.
- Excel and PowerPoint have not been tried there.

## Speed and memory

Each cell has the browser first and GenOffice's desktop application second:

| Document                                 | Opens       | Saves         | Memory         |
| ---------------------------------------- | ----------- | ------------- | -------------- |
| Word, 113 pages of text                  | 2.0 / 4.0 s | 0.17 / 0.06 s | 780 / 885 MB   |
| Excel, 200,000 cells and 10,000 formulas | 0.9 / 0.2 s | 0.66 / 0.69 s | 1,035 / 914 MB |
| Excel, 10 MB, 1,480,000 cells            | 2.2 / 0.8 s | 3.1 / 2.8 s   | 1,143 / 992 MB |
| PowerPoint, 100 slides                   | 1.0 / 1.2 s | 0.09 / 0.08 s | 386 / 467 MB   |
| PowerPoint, 60 photos, 42 MB             | 0.9 / 1.0 s | 0.36 / 0.59 s | 537 / 622 MB   |
| PDF, 1,000 pages of text, 10 MB          | 0.7 / 0.6 s | 0.66 / 0.13 s | 570 / 580 MB   |
| PDF, 100 photos, 113 MB                  | 1.6 / 0.4 s | 2.0 / 0.10 s  | 1,091 / 534 MB |

These are medians of two or three runs in Chrome 159 on a Mac with an M4 processor and 16 GB of memory, in windows of the same size, with GenOffice v0.15.893. Memory is that of the tab, and of the window and the main process on the desktop. For PDF it is the memory after saving. The first visit downloads 5.1 MB for Word, 9.6 MB for Excel, 5.7 MB for PowerPoint and 1.8 MB for PDF, when the server compresses the files. In a PDF, the first search or the first change of text or pictures downloads 2.8 MB more. [CONTRIBUTING.md](CONTRIBUTING.md#the-page-beside-the-desktop-application) says how to measure Word, Excel and PowerPoint again.

## Not working yet

- Starting the Word page with a file in another format. The address has to end in `.docx`. From inside the editor, Open and dropping a file on the window also take `.doc`, `.dot`, `.dotx`, `.odt` and `.ott`.
- Setting a password on a workbook that has none, and opening password-protected presentations, `.doc`, `.xls` and OpenDocument files. GenOffice does not do that either.
- Writing a PDF file directly, or choosing a printer, copy count, collation or duplex mode inside the Excel Print dialog. Both commands open the browser's print dialog, which handles printer options and saving as PDF.
- Exporting presentation slides as images into a chosen folder on disk (`File > Export > Images`); the browser downloads all slide images together as a ZIP archive instead.
- Calculating all formulas of a workbook again that name a table. After an edit, the editor calculates one when the data rows of the table (`Stock` or `Stock[#Data]`), a column (`Stock[Count]`) or columns side by side (`Stock[[Count]:[Price]]`) are the whole argument of a function that takes a range, such as `SUM`, `AVERAGE`, `COUNTIF`, `SUMIFS`, `SUMPRODUCT`, `MATCH`, `VLOOKUP` and `XLOOKUP`. It also calculates with a cell in the row of the formula (`Stock[@Count]`). Every other formula with a table keeps the result that the file has, and so does the saved file: `Stock[#Totals]`, `=Stock[Count]*2` and `INDEX(Stock[Count],2)`, for example, and any formula with a column whose name has a sign such as `(`, `#` or a comma, or with a table that has no header row in the file. In a workbook that is too large to load whole, all formulas with a table keep their result.
- Saving new results in a sheet that you just copied. In the first save after the copy, the formulas of the new sheet have the results that the file had, also those without a table. The next save has the new ones.
- Saving a table of a workbook after you switched its totals row on, or changed a text or a formula in that row. Microsoft Excel offers to repair the file when you open it ([#17](https://github.com/sprintsolo/clara-office/issues/17)). GenOffice does the same.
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
- AutoSave in the stand-alone page, where every save is a download. In an embedded editor it saves to the application. The PDF editor has no switch for it, so there the application decides.
- Recovery copies are lost when the tab closes, and the Word and PDF editors make none. The page asks before it closes with unsaved changes.

- In a PDF: the fonts of your computer for text that you add or correct, because a page cannot read their files. A corrected line keeps the font of the document when that font has all its letters. Otherwise the new letters, or the whole line, get another font. For Latin letters that is one of the same width as Arial, Times New Roman, Courier New, Calibri or Cambria, or the one of these that is closest. For Korean letters it is Clara Sans KR, a sans serif font in the regular weight. A serif (myeongjo) or bold Korean line that you correct can therefore turn to sans serif and to the regular weight. A text that you add with Latin and Korean letters in it has Clara Sans KR for both.
- In a PDF: letters that Clara Sans KR does not have, such as emoji, Thai, old Hangul, and Chinese characters outside the Korean standard KS X 1001. Three of the 4,888 in it are missing too: U+9699, and the compatibility characters U+F95F and U+F9AA. The editor says so and does not put them in.
- In a PDF form with XFA, which Adobe LiveCycle makes: keeping the XFA data. The editor says so when it opens the form, and saves the other fields. When the pages of a form come from the XFA data alone, the editor refuses to add, delete, move or extract pages, and to put them into another file.
- Working out the sums of a PDF form again. The editor runs no script of a form, so a total that a script would work out keeps its old value when you change another field. Check it, or write the new one where the field takes it. Values in Hebrew or Arabic letters are saved, and the next program that opens the file draws them.
- In a PDF, when pages are added, deleted, moved, extracted, split or merged: what holds only for the file as it was. A digital signature goes, and the editor says so before it saves. Links to a page that is no longer there lead nowhere. Accessibility tags, scripts and the color profile for printing of a file that is put into another one are left out. The editor names what it could not keep.
- In a PDF: keeping a digital signature when the file is written anew. The signature also goes when a password is set, changed or removed, and with every change of a PDF that has a password. The editor says so. A smaller copy never has the signature. Edits that are not saved yet go into the open document before the copy is made, so when they take the signature out, it is gone there, too, also when you cancel the copy.
- In a PDF: taking earlier contents out of the file with an ordinary save. A save usually adds the changes behind the bytes of the file, so other programs can still read the text that you corrected, or a comment that you deleted, in the earlier part. `Redact area` takes text and pictures out for good. The contents of a removed attachment go with the next save, unless a digital signature stays in the file. The signature covers them, so they stay as long as it does, and the editor does not say so.
- In a PDF, `Apply redactions` redacts the areas that you marked, and not the same words elsewhere on the pages. The editor lists the pages where they still stand. It does not see words in pictures and scans outside of the marked areas. To have it look at scans, use `Recognize text` and save before you redact. On a scan `Find sensitive info` marks whole words, so what stands next to a number without a space is marked with it. Text that is turned or on a slant, and text that lies over the same text, is counted and left to you. An attached file that contains the words is removed. When the editor cannot look into an attached file, such as a picture, it redacts nothing and names the file. Remove the file from the PDF first. A digital signature goes.
- In a PDF, as in GenOffice: page backgrounds, measuring an area, moving a bookmark to another place, and a header, footer, page number or watermark on some pages only, because these go on every page. Bates numbers take a range. A text box, a connected line or a comment with an attached file that is in the file already is shown and kept, but cannot be selected, changed or deleted. Undo does not bring back a deleted bookmark or a removed attachment. A PDF with two attachments of the same name cannot be saved until you remove one of them. On a page that the PDF itself shows turned, a picture that stands upright turns by 90° when you flip it or change its transparency.
- In a PDF: signing with a certificate whose key is not an RSA key, as in GenOffice. The editor says so. A newer `.p12` or `.pfx` file, locked with AES-256, whose password has Korean letters is refused as if the password were wrong. Export it again with a password of Latin letters and digits.
- Some signatures of a PDF are listed as ones that cannot be checked: time stamps, RSA-PSS, Ed25519, and the older kinds `adbe.x509.rsa_sha1` and `adbe.pkcs7.sha1`. Whether a certificate was revoked is not checked, as in GenOffice. SHA-1 and RSA keys of 1024 bits count as valid. A signer is trusted by the list of root certificates that Mozilla trusts for e-mail, and only when the PDF holds the root certificate, too. The signers of many countries and companies are not below one of these roots. The editor then says that the content is intact and the signer not trusted.
- Converting a PDF as exactly as the desktop application does when the document uses a font that a page cannot measure, such as Georgia or Verdana. For Word, HTML and Markdown, GenOffice makes a line smaller when it would not fit in its font. The page knows the widths of Arial, Helvetica, Times New Roman, Courier New, Calibri and Cambria, and leaves Latin lines in other fonts at their size.
- On a scanned page, `Recognize text` reads Korean, English and digits. Chinese characters, Japanese and signs such as ㎡, ㈜ and ₩ are left out or misread without a warning. Handwriting is not read reliably. Converting a PDF reads its scanned pages in the same way. A page stays a picture, and in Excel becomes a row that says so, when it is a photograph, when you do not want it read, or when it cannot be read. So does a page on colored paper that is not almost white. A page that was read becomes text and tables only, and a photograph on it is not in the new file. These two and the missing pictures of an Excel file are as in GenOffice.
- In a PDF: choosing the printer, the copies, collation or two sides in the Print dialog of the editor. The dialog of the browser asks for them. A printer that prints on one side only can still do both: a booklet has `Two-sided by hand`, and for other pages print the odd pages and then the even ones. Pages of different sizes go onto the paper of the first page, and a landscape page is turned onto portrait paper, as GenOffice does when it prints through the dialog of the system.
- In a PDF, `Crop pages` and `Split pages` hide the rest of a page and do not remove it. A cropped page, and each part of a split one, still holds the text and the pictures of the whole page, and other programs can show them. Do not use them to take something out of a page. `Redact area` does that.
- In a PDF, `Merge pages` draws the comments and form fields onto the sheets, as GenOffice does for printing. They are then part of the page: a comment no longer opens, and a field cannot be filled in. A comment or field that is not meant for printing is left out. The new files of `Merge pages` and `Split pages` have no bookmarks. In some programs the fields on cut pages cannot be filled in. Both are as in GenOffice. Pages with a hidden layer are not put on sheets or split.
- In a PDF, limits for its readers, such as no printing, without an owner password of its own. Whoever opens the file could lift them otherwise, so the editor asks for one. It also refuses a password with letters that nobody could type again, such as invisible ones.
- In a PDF: keeping a reader to all limits of its owner. The editor keeps to the ones for changes and printing, and asks for the password of the owner before it converts a PDF, or makes pictures of it, whose owner forbids copying. Text can be copied from such a PDF all the same, and comments and form values can be added where the owner forbids only these. When the owner forbids changes but permits comments or filling in a form, these do not work either, until the person enters the password of the owner.
- A few messages of the PDF editor in other languages than English and Korean, such as the reasons why a PDF cannot be signed. They are in English then.
- In a PDF with a password: printing it in another way than one page to a sheet in its order, such as a booklet, a poster, several pages on a sheet, or on another paper. GenOffice reads the file without the password for that. The Print dialog says so. Another PDF that has a password cannot be put into the open one. The editor asks you to remove that password first. Comments, forms, corrections of text and pictures work, and so do all changes of pages, splitting and merging the file, redaction, `Merge pages`, `Split pages`, a smaller copy, comparing, and printing the pages one to a sheet. The saved file and the new PDFs keep the passwords. Pictures of the pages have none, and the editor asks before it makes them. A smaller copy of a PDF with a password is not as small as one without, so the editor can say that the file is already small. A PDF with an older lock whose password has letters such as `é` can only be read. So can the rare one that locks only its attachments, or parts of it in different ways. A PDF with a password cannot be signed, as in GenOffice, and the editor says so.

## Not included

- Markdown and HTML editing, and Hancom (`.hwp`) documents. GenOffice has these; this port does not cover them.
- Real-time co-editing.
- GenOffice's built-in AI (including AI proofreading/grammar, thesaurus/synonyms and translation), account sign-in, usage statistics, updater and font downloads. They cannot work here, because the page and its worker reach no other site.
- Signing with a certificate that the operating system keeps. GenOffice uses programs of the operating system for that, which a page cannot start. A page signs with a certificate file (`.p12` or `.pfx`).
- Features that GenOffice itself does not build: inserting OLE objects, online pictures, dictation and Word screenshots.

## How it works

GenOffice is a desktop application: a window that draws the editor, and a main process that owns the files. clara-office keeps both and changes what is underneath. The main process runs unmodified in a Web Worker, and a small runtime stands in for Electron and Node.js. The Excel engine, written in Rust, is compiled to WebAssembly. [docs/architecture.md](docs/architecture.md) explains the design and the reasons for it.

Files are saved the way GenOffice saves them. A change to one paragraph, one cell or one slide rewrites the parts of the file that hold it and its style; the other parts are copied byte for byte. Word documents also record the time and count of the save, as GenOffice does on the desktop.

## Spelling in Word

The Word editor underlines misspelled English and Korean words. GenOffice checks no Korean; this port adds it. In statutes, encyclopedia articles and government news, it marks about 5% of the Korean words, and most of those are correct words that the dictionary does not have. It does not find wrong spacing, or a correct word in the wrong place. A word that mixes scripts or starts after a digit, such as `API를` or `3개월간`, is not checked.

To switch a language off, right-click a marked word and choose **Language**. The same menu switches it on again. If no word is marked any more, type a misspelled word of the other language first.

## Copy and paste

Text, tables and pictures go between the Word, Excel and PowerPoint editors, other browser tabs and other applications. What was copied last is what is pasted. A range of cells becomes a table in Word and in PowerPoint, up to 75 rows and columns in PowerPoint; a larger range becomes text there. Text pasted on a slide becomes a text box without formatting, as in GenOffice; pasted into a text that you are editing, it keeps its formatting. Slides and shapes go from one presentation to another in another tab and stay editable.

The keyboard works without a permission. The Paste buttons and menu entries read the clipboard, for which the browser asks you once. If you refuse, the page says how to paste.

A browser limits what a page can put on the clipboard and take from it:

- A page writes text, HTML and PNG pictures. A JPEG, GIF or BMP picture reaches another application as a PNG picture. Between two Word documents it keeps its format.
- RTF, metafiles (EMF, WMF), PDF, files, and the own formats of Microsoft Office and other applications cannot be written or read. So a shape or a slide object is a picture in Microsoft PowerPoint, and a whole slide cannot be pasted there. A shape copied in Excel stays in its workbook, as in GenOffice.
- A picture that is on the clipboard only by its web address is left out, with a message, because the page loads nothing from other sites. The same goes for the pictures inside a text copied from Microsoft Word, which it names by a file on your disk.
- Copies of slides or objects over about 200 MB can be pasted only in their own tab, and pictures inside a copied Word passage reach another tab or application up to 50 MB in all.
- The picture of a copied object, and the pictures inside a copied Word passage, are added a moment after the copy. If you switch to another window at once, they are missing there.

## What the browser remembers

Your keyboard shortcuts, dictionary, templates, themes, AutoText, options, and the signatures and seals that you make in a PDF are there the next time you open an editor in the same browser. `Forget My Settings…`, beside `About Clara Office` in the menu, deletes all of it. Saving a template or a theme puts it into the gallery, and `Save as File` in the same dialog downloads it instead. The ten newest signatures and the ten newest seals are kept. No document is kept. A browser can delete what it keeps, for example when you clear the data of the site, so keep a file of a template that you cannot lose.

## Relationship to GenOffice

The document engines and the editors are GenOffice's work. This repository continues its git history, follows its releases by merging them, and keeps its own code in [`web/`](web/). [MODIFICATIONS.md](MODIFICATIONS.md) states what was changed. If you want the desktop application, or its AI features, use [GenOffice](https://github.com/genspark-ai/genoffice).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE), the same as GenOffice. [NOTICE](NOTICE) carries the attributions. The Korean spelling dictionary, `spelling/ko.*` in a build, is a separate work under the GPL-3.0. `THIRD-PARTY-NOTICES.txt` in the build has its source address.
