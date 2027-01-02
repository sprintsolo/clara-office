# Office files from a Node.js program

Two packages for Node.js work on Office files and PDFs without an editor, an office application or a person. You give them the bytes of a file and get new bytes, its content, or a reason why not.

| Package               | What it does                         | PowerPoint | Word | Excel | PDF |
| --------------------- | ------------------------------------ | ---------- | ---- | ----- | --- |
| `clara-office-files`  | Reads a file                         | yes        | yes  | yes   | yes |
| `clara-office-files`  | Edits it                             | yes        | yes  | yes   | yes |
| `clara-office-files`  | Appends another file                 | yes        | yes  | yes   | yes |
| `clara-office-render` | Makes pictures of the pages you name | yes        | yes  | yes   | yes |
| `clara-office-render` | Makes a PDF of a file                | yes        | yes  | yes   |     |

Both are ports of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). The edits are GenOffice's own, and so is the layout of a page. clara-office is an independent project and is not affiliated with or endorsed by Genspark.

This page shows how the two work together, how to run them on a server, and what to do with each answer. The packages describe their own calls: [`clara-office-files`](../web/library/files/README.md) and [`clara-office-render`](../web/library/render/README.md).

## Install the packages

You need Node.js 26 or later, on macOS or Linux. To make a PDF or pictures of an Office file you also need a Chromium or Chrome on the computer. For pictures of a PDF you need none.

```bash
npm install clara-office-files clara-office-render
```

Install only the one that you need. When you use both, keep them at the same version.

**An update that raises only the last number of the version does not break your program.** Before 1.0.0, npm takes in only such updates by itself: `^0.4.1` in `package.json` allows 0.4.2 and not 0.5.0. A change that breaks programs raises the middle number, and [the changelog](../CHANGELOG.md) then says how to migrate.

The packages are on npm from 0.4.1 on. Each [release of this repository](https://github.com/sprintsolo/clara-office/releases) has the same files, and the releases from 0.2.0 to 0.4.0 are the only place for those versions. To install from a release, download the files, put them in your project, and name the files:

```bash
npm install ./vendor/clara-office-files-<version>.tgz ./vendor/clara-office-render-<version>.tgz
```

## Edit a deck, append another one, and make a PDF and pictures

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit, read } from 'clara-office-files'
import { render } from 'clara-office-render'

const source = await readFile('plan.pptx')
const deck = await read({ source })
if (deck.status !== 'done') throw new Error(deck.reason)
const [title] = deck.content.slides[0].elements

const edited = await edit({
  source,
  edits: [
    {
      op: 'setText',
      target: title.place,
      paragraphs: [{ runs: [{ text: 'Plan and results' }] }],
    },
    { op: 'append_document', bytes: await readFile('results.pptx'), as: 'results' },
    {
      op: 'setNotes',
      target: { slide: { created: 'results', slide: 0 } },
      text: 'The second part starts here.',
    },
  ],
})
if (edited.status !== 'done') throw new Error(`${edited.status}: ${edited.reason}`)
await writeFile('all.pptx', edited.bytes)

const chromium = process.env.CHROMIUM
const pdf = await render({ source: edited.bytes, as: 'pdf' }, { chromium })
if (pdf.status !== 'done') throw new Error(`${pdf.status}: ${pdf.reason}`)
await writeFile('all.pdf', pdf.files[0].bytes)

const places = edited.changes.flatMap(({ after }) => (after && 'slide' in after ? after : []))
const changed = await render({ source: edited.bytes, as: { pictures: places } }, { chromium })
if (changed.status !== 'done') throw new Error(`${changed.status}: ${changed.reason}`)
for (const { page, bytes } of changed.files) await writeFile(`slide-${page + 1}.png`, bytes)
```

- **`read` gives places.** Each slide and each element has a `place`, and an edit takes it as its `target`.
- **`edit` takes one list.** Either every edit is in the new file, or no file comes back. A place in the list always means the file as you passed it in. What an edit makes is reached by the name that you give it with `as`.
- **`append_document` is an edit like the others**, so it can stand anywhere in the list. [What it carries over and what it refuses](../web/library/files/README.md#append-another-deck) is in the package.
- **`changes` says what is different.** The example asks for pictures of exactly these slides.

## The same for a document

A Word document goes the same way. Its places are blocks, rows, columns, sections, notes and comments instead of slides and elements.

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit, read } from 'clara-office-files'
import { render } from 'clara-office-render'

const source = await readFile('report.docx')
const report = await read({ source })
if (report.status !== 'done') throw new Error(report.reason)
const { blocks } = report.content
const heading = blocks.find(({ type }) => type === 'heading')
const last = blocks.length - 1

const edited = await edit({
  source,
  edits: [
    { op: 'setFont', target: { blockIndexes: [heading.place.block] }, color: '#AA0000' },
    { op: 'insert_content', afterBlockIndex: last, html: '<p>The annex follows.</p>' },
    { op: 'append_document', bytes: await readFile('annex.docx'), as: 'annex' },
    {
      op: 'add_comment',
      blockIndex: { created: 'annex', block: 0 },
      comment: 'The second part starts here.',
    },
  ],
})
if (edited.status !== 'done') throw new Error(`${edited.status}: ${edited.reason}`)
await writeFile('report-with-annex.docx', edited.bytes)

const chromium = process.env.CHROMIUM
const pdf = await render({ source: edited.bytes, as: 'pdf' }, { chromium })
if (pdf.status !== 'done') throw new Error(`${pdf.status}: ${pdf.reason}`)
await writeFile('report-with-annex.pdf', pdf.files[0].bytes)

const places = edited.changes.flatMap(({ after }) => (after && 'block' in after ? after : []))
const changed = await render({ source: edited.bytes, as: { pictures: places } }, { chromium })
if (changed.status !== 'done') throw new Error(`${changed.status}: ${changed.reason}`)
for (const { page, bytes } of changed.files) await writeFile(`page-${page + 1}.png`, bytes)
```

- **The second document begins on a new page and keeps its look**, with its own paper, headers and lists. [What it carries over and what it refuses](../web/library/files/README.md#append-another-document) is in the package.
- **Some settings of the first file hold for both documents**: the default distance of tab stops, the layout rules for older versions of Word, hyphenation, and how East Asian punctuation is set. They can move page breaks in the second document.
- **A table of contents of the first document does not list every heading of the second.** A heading whose style looks different in the two files gets a style of its own, "Heading 1 (2)".
- **Edit the end of the first document before `append_document`**, as the example does. After it, the last paragraph holds the setup of the pages before it. Set the header of the first document before it too.

## The same for a workbook

In a workbook, places are cells, rows, columns, sheets and charts.

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit, read } from 'clara-office-files'
import { render } from 'clara-office-render'

const source = await readFile('north.xlsx')
const north = await read({ source })
if (north.status !== 'done') throw new Error(north.reason)
const { activeSheet } = north.content

const edited = await edit({
  source,
  edits: [
    { op: 'insert_rows', sheet: activeSheet, row: 3, count: 1, as: 'new' },
    {
      op: 'set_range',
      sheet: activeSheet,
      range: { created: 'new', range: 'A1:B1' },
      values: [['Travel', 1200]],
    },
    { op: 'append_document', bytes: await readFile('south.xlsx'), as: 'south' },
    {
      op: 'set_cell',
      sheet: { created: 'south', sheet: 'Costs' },
      address: 'B2',
      value: 950,
    },
  ],
})
if (edited.status !== 'done') throw new Error(`${edited.status}: ${edited.reason}`)
await writeFile('both.xlsx', edited.bytes)

const chromium = process.env.CHROMIUM
const pdf = await render({ source: edited.bytes, as: 'pdf' }, { chromium })
if (pdf.status !== 'done') throw new Error(`${pdf.status}: ${pdf.reason}`)
await writeFile('both.pdf', pdf.files[0].bytes)

const places = edited.changes.flatMap(({ after }) => (after && 'sheet' in after ? after : []))
const changed = await render({ source: edited.bytes, as: { pictures: places } }, { chromium })
if (changed.status !== 'done') throw new Error(`${changed.status}: ${changed.reason}`)
for (const { page, bytes } of changed.files) await writeFile(`page-${page + 1}.png`, bytes)
```

- **The references in a formula that you write are places too.** They mean your file, whatever earlier edits moved.
- **Every formula that depends on an edit is calculated again.** A cell whose value changed that way is named in `changes` with `edit: null`. If one of them cannot be calculated, the answer is `failed` with the step `recalculate` and the list of cells. `allowStaleFormulas: true` takes the file with that list instead, in `staleFormulas`.
- **The sheets of the second workbook follow those of the first and keep their look.** When both have a sheet "Costs", the second one becomes "Costs (2)", and every formula, name and chart of its file follows. [What it carries over and what it refuses](../web/library/files/README.md#append-another-workbook) is in the package.

## Find a text in a PDF and draw its page

```js
import { readFile, writeFile } from 'node:fs/promises'
import { read } from 'clara-office-files'
import { render } from 'clara-office-render'

const source = await readFile('contract.pdf')
const password = process.env.CONTRACT_PASSWORD
const contract = await read({ source, password, find: ['Delivery date'] })
if (contract.status !== 'done') throw new Error(`${contract.status}: ${contract.reason}`)

const places = contract.content.matches.flatMap(({ places }) => places)
const drawn = await render({ source, password, as: { pictures: places } })
if (drawn.status !== 'done') throw new Error(`${drawn.status}: ${drawn.reason}`)
for (const { page, bytes } of drawn.files) await writeFile(`page-${page + 1}.png`, bytes)
```

- **`read` gives lines with their places**, and also comments, form fields, bookmarks, links, attachments, properties and permissions. [The package describes them](../web/library/files/README.md#read-a-pdf).
- **A scan has no text.** `hasText` of its page is `false`, and `find` finds nothing there. The picture of the page is what you can give to a program that reads scans.
- **The places are in points from the bottom left**, before the page is turned. [Places in a PDF](../web/library/files/README.md#places-in-a-pdf) says where they are in the picture.

## Correct a contract and look at the page

This program puts another price in a contract, says so in a comment, and draws the page that changed.

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit, read } from 'clara-office-files'
import { render } from 'clara-office-render'

const source = await readFile('contract.pdf')
const password = process.env.CONTRACT_PASSWORD
const contract = await read({ source, password })
if (contract.status !== 'done') throw new Error(`${contract.status}: ${contract.reason}`)

const lines = contract.content.pages.flatMap((page) => page.lines)
const { text, fontSize, place } = lines.find((line) => line.text.includes('12,500,000'))
const [left, , , top] = place.rect

const edited = await edit({
  source,
  password,
  edits: [
    {
      op: 'putTextEdit',
      input: {
        pageIndex: place.page,
        rect: place.rect,
        oldText: text,
        newText: text.replace('12,500,000', '11,800,000'),
        fontSize,
      },
    },
    {
      op: 'addDrawing',
      drawing: {
        kind: 'note',
        pageIndex: place.page,
        at: [left - 24, top],
        contents: 'Changed after the second offer.',
        color: [1, 0.8, 0],
      },
    },
  ],
})
if (edited.status !== 'done') throw new Error(`${edited.status}: ${edited.reason}`)
if (edited.lost) console.warn(edited.lost)
await writeFile('contract-2.pdf', edited.bytes)

const places = edited.changes.flatMap(({ after }) => after ?? [])
const drawn = await render({ source: edited.bytes, password, as: { pictures: places } })
if (drawn.status !== 'done') throw new Error(`${drawn.status}: ${drawn.reason}`)
for (const { page, bytes } of drawn.files) await writeFile(`page-${page + 1}.png`, bytes)
```

- **Nothing else on the page moves.** A longer text runs on to the right, over what stands there. Look at the picture before you pass the file on.
- **`failed` can mean that this page can not be corrected** without harm to the rest of it. `reason` says so. A comment is always possible then.
- **`lost` names what is gone without an edit asking for it**: the tags that a screen reader uses, a sum of a form that no script works out again, and what does not come along when pages are added, taken out or put on sheets, such as bookmarks, links or scripts.
- **Links, shapes, drawings, answers to comments and the properties of the file** are edits as well. [The package describes them](../web/library/files/README.md#correct-a-pdf).
- **[Forms are filled in and changed](../web/library/files/README.md#fill-in-a-form)**, and [pictures, seals, headers, page numbers and watermarks](../web/library/files/README.md#pictures-headers-and-watermarks) are added.
- **Pages** are added from another PDF, extracted, deleted, sorted and turned. Bookmarks, links, form fields with their values, layers and page labels go with them, and nothing of a page that was left out is in the new file. An attached file belongs to the whole PDF, so each part of a file that you split has all of them. [The package describes it](../web/library/files/README.md#change-the-pages-of-a-pdf).
- **A signed PDF is not changed unless you allow it.** The answer is `signed`. With `allowChangeAfterSigning` the edits are added behind what was signed. The signature then still holds for that part, and the old content stays in the file. [The package says more](../web/library/files/README.md#edit-a-signed-pdf).
- **Pages are cropped, resized, put on sheets and cut into parts, and the file gets smaller or a password.** Cropping and cutting hide, and do not remove. [The package says more](../web/library/files/README.md#change-the-pages-the-size-or-the-password-of-a-pdf).

## Redact a name

This program takes a name out of a PDF for good: from the pages, and from the properties, bookmarks, comments, form values, attached files and scripts.

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit, read } from 'clara-office-files'
import { render } from 'clara-office-render'

const source = await readFile('letter.pdf')
const letter = await read({ source, find: ['Harriet Blackwood'] })
if (letter.status !== 'done') throw new Error(`${letter.status}: ${letter.reason}`)

const areas = letter.content.matches.flatMap(({ places }) => places)
const redacted = await edit({ source, edits: [{ op: 'redact', areas }] })
if (redacted.status !== 'done') {
  console.error(redacted.reason, redacted.places)
  process.exit(1)
}
await writeFile('letter-redacted.pdf', redacted.bytes)

const drawn = await render({ source: redacted.bytes, as: { pictures: areas } })
if (drawn.status !== 'done') throw new Error(`${drawn.status}: ${drawn.reason}`)
for (const { page, bytes } of drawn.files) await writeFile(`page-${page + 1}.png`, bytes)
```

- **`failed` with the step `apply` can name more places.** The pages then show a part of the name there, such as the family name alone, or letters that the file does not name. Look at them, add them to `areas` and call `edit` again. With `elsewhere: 'keep'` they stay, and `stillShown` names them.
- **Words in pictures and scans are not found.** Look at the pages that have pictures, and name the areas yourself.
- **The black area shows how long the name was.** Name a wider area to hide that.
- **`redact` stands alone in its list of edits.** [The package describes](../web/library/files/README.md#redact-a-pdf) what is cleaned, how words are looked for, and what it does not find.

## A file that has a password

`read`, `edit` and `render` take the password of a Word file, an Excel file or a PDF beside its bytes.

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit } from 'clara-office-files'
import { render } from 'clara-office-render'

const password = process.env.REPORT_PASSWORD
const edited = await edit({
  source: await readFile('report.docx'),
  password,
  edits: [{ op: 'insert_content', afterBlockIndex: 0, html: '<p>Approved.</p>' }],
})
if (edited.status === 'locked') throw new Error(`The password is ${edited.password}.`)
if (edited.status !== 'done') throw new Error(`${edited.status}: ${edited.reason}`)
await writeFile('report-approved.docx', edited.bytes)

const chromium = process.env.CHROMIUM
const pdf = await render({ source: edited.bytes, password, as: 'pdf' }, { chromium })
if (pdf.status !== 'done') throw new Error(`${pdf.status}: ${pdf.reason}`)
await writeFile('report-approved.pdf', pdf.files[0].bytes)
```

- **The edited file has the same password.** You get it without one only when you ask for `removeProtection` in a PDF, as its owner. So your program cannot store an open copy by mistake.
- **The PDF and the pictures have no password.** Store them only where the file could lie open.
- **`read` answers with the content of the file.** Your program holds it unlocked, and what your program logs or passes on is up to you.
- **How the password reaches your program is up to you.** The packages put it in no answer, no error, no file, and no argument or variable of a process.
- **A PDF can have two passwords**, and each of them reads and draws all of it. `allowed` in the content says what the one that you passed permits, and your program decides what to do with that. An edit is `locked` with `password: 'owner'` when the owner forbids changes and you did not pass the password of the owner.
- **Some files with a password are still refused**: presentations, `.doc`, `.xls` and OpenDocument files, a second file for `append_document`, and a PDF that is locked with a certificate and not with a password. [The package has the list](../web/library/files/README.md#open-a-file-that-has-a-password).

## What can be asked for

`capabilities()` of `clara-office-files` lists every edit, its fields and its limits. It also lists the edits that are not supported, with the reason. Pass its answer to an agent that writes the list of edits.

## What each answer means

A call throws only when you passed a wrong argument, or when its process or the browser cannot start. Everything that depends on the file is an answer with a `status`.

| `status`      | Meaning                                                   | What to do                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `done`        | The work is finished, and the new file was read again     | Take `bytes` or `files`. `changes`, `staleFormulas`, `lost`, `renamed`, `stillShown`, `leftOut` and `substitutedFonts` say what a person should know about them                                                                                                                                                                                                                                                               |
| `unsupported` | The library does not do this, whatever you try            | Do not try again. `reason` says what stands in the way, and `edit` which edit it was. For an appended file, the cause is nearly always in that file, for example its macros. Leave the edit out, or give the task to another program                                                                                                                                                                                          |
| `failed`      | The library does this, and here it did not work           | Look at `step`. At `address` and `apply` the list of edits is wrong: `edit` and `places` say where, and `earlierEdit` which edit is in the way. At `open` the file is damaged. At `recalculate` a formula could not be calculated: show a person the cells in `places`, or pass `allowStaleFormulas`. At `check` the result was not what the edits ask for, so it was thrown away. Please report that, and `save` and `crash` |
| `tooLarge`    | The file reached a limit                                  | Raise `timeMs` or `memoryMb` when `limit` is `time` or `memory` and the server has more to give. Otherwise, and always at `size`, tell the person that the file is too large. [How large a file can be](#how-large-a-file-can-be) has the numbers                                                                                                                                                                             |
| `locked`      | The file has a password, and the request does not open it | Ask the person for the password when `password` is `missing`, and again when it is `wrong`. When it is `owner`, the PDF opens and its owner forbids changes: ask for the password of the owner. So it is when a password is to be changed or removed. Do not try passwords in a row on your own                                                                                                                               |
| `signed`      | Somebody signed the PDF, and the edit was not done        | Show the person `signatures`. When `canBeAllowed` is `true` and the person agrees, pass the same request with `allowChangeAfterSigning: true`. Otherwise ask for the version without a signature, or leave the file as it is                                                                                                                                                                                                  |

Only `done` has a file. The same request on the same file gives the same status, except where time and memory run out, so trying again helps only when the server was busy.

## How large a file can be

A call has a limit on time and one on memory, and you can set both. A file that reaches one is `tooLarge`. Where the size of the file already tells it, you get that answer before the work begins.

|                                   | Limits when you set none | An ordinary file                             | What it takes                |
| --------------------------------- | ------------------------ | -------------------------------------------- | ---------------------------- |
| `edit` of `clara-office-files`    | 60 s, 2,048 MB           | 50,000 cells, 3,000 paragraphs or 100 slides | Fits into 512 MB and 10 s    |
| `render` of `clara-office-render` | 120 s, 4,096 MB          | 10,000 cells, 1,000 paragraphs or 100 slides | 10 to 19 s and 2.2 to 2.5 GB |

A workbook of 10 MB with 1.5 million cells took 31 seconds and 1.8 GB for one edit, and more than the 2,048 MB for an inserted row. A PDF of 1,000 pages is read in 9 seconds with 600 MB, and edited in 17 seconds with 900 MB. Pictures of all its pages took 71 seconds and 1.3 GB, and one of a single page 0.2 seconds. The numbers were measured on a computer with eight cores. [One package](../web/library/files/README.md#how-large-a-file-can-be) and [the other](../web/library/render/README.md#how-large-a-file-can-be) have a table each.

## Run it on a server

This program answers a request with the PDF of the deck in its body. It works on two files at a time.

```js
import { createServer } from 'node:http'
import { render } from 'clara-office-render'

const AT_ONCE = 2
const STATUS = { unsupported: 415, failed: 422, tooLarge: 413, locked: 423 }
const waiting = []
let working = 0

async function inTurn(work) {
  if (working === AT_ONCE) await new Promise((resolve) => waiting.push(resolve))
  else working++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else working--
  }
}

const server = createServer(async (request, response) => {
  try {
    const source = Buffer.concat(await request.toArray())
    const limits = { chromium: process.env.CHROMIUM, timeMs: 60_000, memoryMb: 3_072 }
    const answer = await inTurn(() => render({ source, as: 'pdf' }, limits))
    if (answer.status === 'done')
      response.writeHead(200, { 'content-type': 'application/pdf' }).end(answer.files[0].bytes)
    else response.writeHead(STATUS[answer.status]).end(answer.reason)
  } catch (error) {
    console.error(error)
    response.writeHead(500).end()
  }
})
server.listen(Number(process.env.PORT ?? 3000))
```

- **Count the processes.** Each call starts a process of its own, and `render` a browser as well. Nothing limits how many run at the same time, so your program has to. Multiply the number at once by `memoryMb` to see what the server can need, and add the size of the files that your own program holds.
- **Limit the size of an upload** before it reaches the library. The example leaves that to the server in front of it.
- **Files stay on the computer.** The processes cannot use the network, and Chromium cannot reach a page outside the package. `clara-office-files` writes nothing to the disk. `clara-office-render` uses a temporary folder and removes it.
- **Install the packages as they are.** A bundler that puts them into one file with your program breaks them.
- **For PDFs alone, `clara-office-render` needs no browser.** It draws them in one process that can write no files, use no network and start no other program.
- **In a container**, Chromium needs an ordinary user and user namespaces. [The package says how](../web/library/render/README.md#in-a-container). For East Asian text it also needs [a font](../web/library/render/README.md#fonts).
- **Where a program cannot start another one**, `clara-office-files` [runs in place](../web/library/files/README.md#inside-a-process-that-is-locked-down-already). A Word file then adds the names of a browser window to that process. `clara-office-render` always needs to start one.

## What was tried

The result of an edit is read again by GenOffice before you get it, and not by PowerPoint. Edited documents and workbooks were also opened in the editor, and an edited workbook with LibreOffice and openpyxl. Edited documents and workbooks with a password were opened with it in LibreOffice, which refused them without it. Excel for Mac opened one such workbook with its password, and refused another password. No other edited file was opened with Excel. Decks, documents and workbooks that were appended to others were opened in the editor and in LibreOffice. Nobody has opened one of these in PowerPoint, Word or Excel yet. Four PDFs from which a name was redacted were searched with a separate program that reads every object of a file, and it found no part of the name. The packages name their other limits.
