# clara-office-files

Reads and edits Office files and PDFs from a Node.js program, with no screen and no office application. You pass the bytes of a file and a list of edits, and get new bytes or a reason why not. Nothing is written to the disk, and nothing is requested from another computer.

This is a port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It changes files with the same code as the clara-office editors. It is an independent project and is not affiliated with or endorsed by Genspark.

It reads and edits PowerPoint, Word and Excel files, and appends a second file of the same kind: a deck to a deck, a document to a document, and a workbook to a workbook. In a PDF it replaces and adds text, fills in and changes forms, changes comments, drawings, pictures, stamps, bookmarks, attached files and properties, and adds headers, footers, page numbers and watermarks. It also joins PDFs, takes out, turns, sorts, crops, resizes and combines their pages, makes the file smaller, sets its password, and adds to a signed file without breaking the signature.

It needs Node.js 26 or later, on macOS or Linux, and refuses to load on an earlier version. Node.js 26 is the first long-term version that can keep a process off the network. Nobody has tried it on Windows, where memory would have to be measured in another way.

[Office files from a Node.js program](https://github.com/sprintsolo/clara-office/blob/main/docs/library.md) shows how to use it together with `clara-office-render`, which makes PDFs and pictures, and how to run both on a server.

```bash
npm install clara-office-files
```

## Read a deck, then change it

```js
import { readFile, writeFile } from 'node:fs/promises'
import { edit, read } from 'clara-office-files'

const source = await readFile('deck.pptx')
const deck = await read({ source })
if (deck.status !== 'done') throw new Error(deck.reason)
const { slides, layouts } = deck.content
const [title] = slides[0].elements
const layout = layouts.find(({ placeholders }) => placeholders.length > 0)

const answer = await edit({
  source,
  edits: [
    { op: 'addSlideWithLayout', target: { slide: 0 }, layout: layout.index, as: 'summary' },
    {
      op: 'setText',
      target: { slide: { created: 'summary' }, el: 'e_2' },
      paragraphs: [{ runs: [{ text: 'Summary' }] }],
    },
    {
      op: 'setText',
      target: title.place,
      paragraphs: [{ runs: [{ text: 'Quarterly review' }] }],
    },
  ],
})

if (answer.status === 'done') await writeFile('deck-2.pptx', answer.bytes)
else console.error(answer.status, answer.reason)
```

For a deck, `read` gives the slides, their elements, notes, comments and animations, and the sections and layouts of the deck. Every slide and element has its `place`: what an edit takes as `target`. For an element in a group, pass `place.group` as the `group` of the edit.

## Read a document, then change it

```js
const source = await readFile('report.docx')
const report = await read({ source })
const { blocks, comments, notes } = report.content
const summary = blocks.find(({ type, text }) => type === 'paragraph' && text.startsWith('In brief'))

const answer = await edit({
  source,
  edits: [
    {
      op: 'insert_content',
      html: '<h2>Scope</h2>',
      afterBlockIndex: summary.place.block,
      as: 'scope',
    },
    { op: 'insert_content', html: '<p>All four sites.</p>', afterBlockIndex: { created: 'scope' } },
    { op: 'setFont', target: { blockIndexes: [summary.place.block] }, bold: true },
  ],
})
```

A document is a list of blocks: a paragraph, a heading, an item of a list, a table, or a picture or chart on a line of its own. `read` gives them with their text, their `html`, their tables and pictures, and the sections, comments, notes, tracked changes, fields, styles and properties of the document. An edit such as `insert_content` or `replace_blocks` takes the `html` of a block back.

## Read a workbook, then change it

```js
const source = await readFile('budget.xlsx')
const budget = await read({ source })
const { activeSheet, sheets } = budget.content
const { cells } = sheets.find(({ place }) => place.sheet === activeSheet)
const total = cells.find(({ formula }) => formula?.startsWith('=SUM('))

const answer = await edit({
  source,
  edits: [
    { op: 'insert_rows', sheet: activeSheet, row: 3, count: 1, as: 'travel' },
    {
      op: 'set_range',
      sheet: activeSheet,
      range: { created: 'travel', range: 'A1:B1' },
      values: [['Travel', 1200]],
    },
    {
      op: 'set_formula',
      sheet: activeSheet,
      address: 'D1',
      formula: `=${total.place.range}+travel!B1`,
    },
  ],
})

if (answer.status === 'done')
  for (const { edit, after } of answer.changes)
    if (edit === null) console.log('calculated again:', after.sheet, after.range)
```

`read` gives every sheet with its cells that hold something or have a format, each with its value, its formula and what its format has beyond the usual one. It also gives the merged cells, links, notes and comments, tables, pivot tables, charts, pictures, shapes, sparklines, filter, conditional formats, validations, hidden and resized rows and columns, and the names of the workbook. The value of a formula is the one that the file has. When it has none, GenOffice's engine calculates it.

## Read a PDF

```js
const source = await readFile('contract.pdf')
const contract = await read({ source, find: ['Delivery date', 'Total price'] })
if (contract.status !== 'done') throw new Error(contract.reason)

const { pages, fields, matches } = contract.content
for (const { place, hasText, lines } of pages) {
  if (!hasText) console.log(`Page ${place.page + 1} has no text.`)
  for (const { text } of lines) console.log(text)
}
for (const { place, value } of fields) console.log(place.field, value)
for (const { text, places } of matches) console.log(text, places[0].page, places[0].rect)
```

`read` gives:

- **`pages`**, each with its `lines` of text, its `annotations`, its `links`, its `pictures`, its `box`, how far it is turned, and the `label` that a viewer shows for it. A line has its text, font, size and color. Of a picture it gives the place.
- **`hasText`** of a page is `false` when no text is on it, as on a scan or an empty page. Nothing reads the words of a picture. A scan that a program has put its words behind has text.
- **`fields`** of a form: text, checkboxes, radio buttons, choices and signatures, with the value, the options and where each stands. Checkboxes that share a name and stand for different things are read like radio buttons. A field that stands on no page is not listed. The value of a signature is always `null`: `signatures` says more about it. `dateFormat`, `takesOtherText` and `readOnly` say what a field takes, and `isCalculated` that a script works its value out. Each of its `widgets` has a `widgetId`, by which `editFormWidget` finds it.
- **`bookmarks`**, **`properties`** and **`attachments`**. A bookmark has the page that it opens and, as `top`, the height on that page when the file gives one. Of an attached file it gives the name and the size, and not the content. A file that is attached to a place on a page is with the `annotations`, as `file`.
- **`signatures`**: who signed the file, and whether it is still as it was signed. [Edit a signed PDF](#edit-a-signed-pdf) says what the fields mean.
- **`allowed`**: what the file permits with the password that you passed. The package only tells you. Your program decides whether it keeps to that.
- **`hasTags`** and **`hasXfa`**: whether the file says what its text is, for a screen reader, and whether it has a form of the older kind XFA. `fields` can lack a part of such a form.
- **`matches`**, only when you pass `find`: one entry for each time that a text stands on a page, in the order of the pages. A text that goes on in the next line has a place for each line. Upper and lower case are the same, and a space also stands for the end of a line. A word that is parted by a hyphen at the end of a line is found. A text that goes on on the next page is not, and neither is one whose lines stand more than three lines apart.

A PDF has no paragraphs or tables. It has letters at places, and `read` puts the ones that follow each other on one line together. The cells of a table and the columns of a page are therefore lines of their own, in the order in which the program that made the file has written them. Cells that stand closer than about a letter are one line. `rect` says how they stand to each other.

A file can give another text in the place of letters that it draws, for a screen reader or a search. `read` gives that text. When it has the letters that are drawn, each one has the place of its own. Otherwise each has the place of all the letters drawn there.

PDFium reads a page that is damaged as far as it can, and does not say so. Text behind the damage is then missing. A PDF that can not be opened, or a page that can not be loaded, is `failed`.

[`clara-office-render`](https://github.com/sprintsolo/clara-office/blob/main/web/library/render/README.md) draws the pages.

## Correct a PDF

```js
const source = await readFile('contract.pdf')
const contract = await read({ source, find: ['12,500,000'] })
if (contract.status !== 'done') throw new Error(contract.reason)

const [page] = contract.content.pages
const price = page.lines.find(({ text }) => text.includes('12,500,000'))
const [, bottom, right] = price.place.rect
const comment = page.annotations.find(({ kind }) => kind === 'note')

const answer = await edit({
  source,
  edits: [
    {
      op: 'putTextEdit',
      input: {
        pageIndex: 0,
        rect: price.place.rect,
        oldText: price.text,
        newText: price.text.replace('12,500,000', '11,800,000'),
        fontSize: price.fontSize,
      },
    },
    {
      op: 'addDrawing',
      drawing: {
        kind: 'note',
        pageIndex: 0,
        at: [right + 10, bottom],
        contents: 'The price is the one of the second offer.',
        color: [1, 0.8, 0],
      },
    },
    { op: 'editSavedNote', annot: comment.annot, contents: 'Checked again.' },
    { op: 'setMetadata', metadata: { title: 'Supply contract, second version' } },
  ],
})

if (answer.status === 'done') await writeFile('contract-2.pdf', answer.bytes)
else console.error(answer.status, answer.reason)
```

| Edit               | What it does                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `putTextEdit`      | Puts `newText` in the place of `oldText`. Pass a line as `read` gives it, with its `place.rect`, `text` and `fontSize`. An empty `newText` deletes it                               |
| `addTextInsert`    | Writes a new text on the page. `origin` is where its first line starts                                                                                                              |
| `addMarkup`        | Marks text: `highlight`, `underline`, `squiggly` or `strikeout`. A rectangle of `find` becomes the eight numbers of `quads`: `[left, top, right, top, left, bottom, right, bottom]` |
| `addDrawing`       | Adds a `note`, an answer to one, a `link`, a `line`, an `arrow`, a `rect`, an `ellipse`, a `polygon`, an `ink` drawing, a `caret` or a `measure`                                    |
| `editSavedNote`    | Changes the text of a comment. `annot` is what `read` gives with it                                                                                                                 |
| `deleteSavedAnnot` | Deletes a comment or a drawing, and the answers to it                                                                                                                               |
| `setMetadata`      | Sets `title`, `author`, `subject` and `keywords`. An empty text clears one                                                                                                          |
| `setFormValue`     | [Fills in](#fill-in-a-form) a text, a checkbox, radio buttons or a choice                                                                                                           |
| `addFormField`     | Adds a field, or a radio button to a group                                                                                                                                          |
| `editFormWidget`   | Moves, resizes or removes a place of a field, or makes the field required. `widgetId` is what `read` gives for the place                                                            |
| `addImageEdit`     | Adds a [picture](#pictures-headers-and-watermarks), replaces, moves, turns or deletes one                                                                                           |
| `setStamps`        | Puts a watermark, a header, a footer and page numbers on every page                                                                                                                 |
| `addSeal`          | Puts a scanned seal on a page, or a part of it at the edge of each of several pages                                                                                                 |
| `setOutline`       | Sets all [bookmarks](#bookmarks-and-attached-files) of the file                                                                                                                     |
| `addAttachment`    | Attaches a file. `removeAttachment` takes one away                                                                                                                                  |

`capabilities().pdf` has all their fields. It also lists the edits of GenOffice's PDF editor that are not supported here, because they change an edit that is not saved yet.

- **Nothing on the page moves.** A PDF has letters at places and no paragraphs. A longer text runs on to the right, over what stands there, and is `failed` when it runs over the edge of the page. Write `\n` in it where a new line starts, and look at the page with `clara-office-render`.
- **A corrected line keeps its font** when that font has all the letters. Otherwise it gets another one from the package, so that a server needs none. For Korean letters that is Clara Sans KR. It has all 11,172 modern syllables and the Chinese characters of the Korean standard KS X 1001, in one weight. For Latin letters it is one as wide as Arial, Times New Roman, Courier New, Calibri or Cambria, whichever is closest. `newFont` and `font` choose `arial`, `times` or `courier`. A letter that no font here has, such as an emoji, is `failed`.
- **Some fonts can not write a space again**, such as those of papers made with LaTeX. The words would then run together, so the answer is `failed`. Pass `newFont`, and the line gets another font.
- **Some pages can not be corrected.** GenOffice writes a page again when its text changes, and with some pages it moves the new text or other letters, or changes a color or a picture. This also happens to columns that are one piece of text with spaces between them. The library compares the pages and answers `failed`. Leave the text as it is then, and say the change in a comment: a comment, a link or a drawing does not touch the page. Of 586 public test files for PDF programs, many of them made to be difficult, 493 took a corrected line, 18 needed another font for it, 23 were refused for this reason, and in 26 GenOffice did not find the line.
- **Two things are not seen in a corrected text.** In Arabic and Hebrew, letters in another order than you asked for, and in tilted text, a space that went lost. Look at the page with `clara-office-render` there.
- **Tags for screen readers can go lost.** GenOffice takes them from many a text that it corrects, and in some files from the text beside it. The answer is `done` then, with `lost`, which names the pages. A text that `addTextInsert` adds has no tags either, and neither has a picture, a watermark, a header or a footer. That takes nothing away, so `lost` does not name it.
- **A signed PDF is `signed`** and is not changed, unless you allow it. [Edit a signed PDF](#edit-a-signed-pdf) says how.
- **The new file holds nothing that an edit replaced or deleted**, unless it is a [signed one](#edit-a-signed-pdf). It is written as a whole and does not carry its former version with it. What you [crop or cut](#change-the-pages-the-size-or-the-password-of-a-pdf) is only hidden. One thing can stay: words that the tags of the file give to a screen reader in the place of a text (`/ActualText`). `lost` names the page then.

`lost` is a list. Its entry with `what: 'tags'` says that a screen reader is no longer told what the text on the pages in `places` is, such as a heading. The text itself is there. One with `what: 'calculation'` names the fields of a form that a script works out from others, and that still show what they did before. The field is only in the answer when something is lost. Everything else is still there, or the answer is not `done`.

### Fill in a form

```js
const source = await readFile('application.pdf')
const form = await read({ source })
if (form.status !== 'done') throw new Error(form.reason)
for (const { place, kind, value, options } of form.content.fields)
  console.log(place.field, kind, value, options)

const answer = await edit({
  source,
  edits: [
    { op: 'setFormValue', value: { name: 'name', kind: 'text', value: 'Kim Haneul' } },
    { op: 'setFormValue', value: { name: 'agree', kind: 'checkbox', checked: true } },
    { op: 'setFormValue', value: { name: 'city', kind: 'choice', value: 'Seoul' } },
    {
      op: 'addFormField',
      field: {
        name: 'phone',
        kind: 'text',
        pageIndex: 0,
        rect: [100, 60, 300, 80],
        value: '02-123',
      },
    },
  ],
})
```

- **A value that the field does not take is `failed`**, and `reason` says what it takes: a name that the form does not have, another kind, a choice that is none of the `options`, more letters than the field permits, a date in another form than `dateFormat`, a second line in a field of one, or a field that is read-only. A choice with `takesOtherText` takes a text of its own.
- **A field that a script limits to numbers takes every text.** The library knows the scripts for dates and no others, so check such a value yourself. It is shown as you pass it, and not with a currency or separators.
- **`name` is `place.field` and `kind` is the one that `read` gives.** A choice and radio buttons take the option by its name. An empty `value` clears a field. A choice from which a person can take several gets one.
- **Each place of a field shows the value**, also when the form has several fields of one name.
- **A Korean value looks the same in each program**, because the letters of a font of the package go into the file with it. A Latin value is drawn in the font of the field when that is Times, Courier or Helvetica, which every program has, and in Helvetica otherwise. A letter that no font here has is `failed`, and so is one of a script that is written from the right.
- **A text that is wider than its field is cut off** where the form gives the size of the letters, as in other programs. Look at the page with `clara-office-render`.
- **A list that is longer than its box is shown from the chosen option on.** PDFKit, which macOS uses to show a PDF, starts at the first option all the same, so an option further down is out of sight there. Its value is in the file.
- **Some forms leave it to each program to draw the fields**, such as those of LibreOffice. Some programs then leave Korean letters out. After an edit of the form, the file has a drawing of all of its fields, in the fonts that the point above names. When one of them can not be drawn here, the answer is `failed` and names it.
- **No script of the form runs.** A sum that a script works out from the values is not worked out again. `lost` names it with `what: 'calculation'`. You can fill it in yourself, although it is read-only.
- **A form of the older kind XFA is `unsupported`** for the three edits of forms, because a program that knows XFA shows other values than the ones filled in.
- **New fields** are texts, checkboxes, radio buttons, choices and empty places for a signature. Radio buttons with one `name` are a group. `editFormWidget` removes a field with the last of its places.
- **A file whose owner permits only filling in is `locked`** without the password of the owner, also for `setFormValue`.

### Pictures, headers and watermarks

```js
const answer = await edit({
  source,
  edits: [
    {
      op: 'addImageEdit',
      input: {
        kind: 'insertImage',
        pageIndex: 0,
        image: await readFile('logo.png'),
        rect: [60, 740, 140, 780],
        layer: 'aboveText',
      },
    },
    {
      op: 'setStamps',
      cfg: {
        wm: { text: 'Confidential', angle: 45, opacity: 0.15 },
        hf: { headerLeft: 'Supply contract', footerRight: '{page} / {total}' },
      },
    },
    {
      op: 'addSeal',
      seal: { image: await readFile('seal.jpg'), pageIndex: 0, center: [480, 120] },
    },
  ],
})
```

- **A picture is a PNG or a JPEG**, as bytes or as base64. It fills its `rect`, so give it the proportions of the picture. A photo is turned as the camera says.
- **`oldRect` says which picture is meant**, with the numbers that `read` gives in `pictures`. When several are at this place, the answer is `failed`. A picture in a template that is drawn more than once can not be changed.
- **A picture that would not be seen, or that would cover what was over it, is `failed`.** A picture with `layer: 'belowText'` lies under the first text of its page, and on a scan with words behind it the scan hides it. `reason` says when `layer: 'aboveText'` helps. On a page that is turned, a picture that replaces another lies as that one did. `quarterTurns` turns it.
- **A picture is a part of the page, and a stamp lies over it.** `addDrawing` with the kind `image` adds a stamp, and moves one of the file with `saved`. `deleteSavedAnnot` deletes it. A seal is a stamp too: `addSeal` takes away the white of the paper around it.
- **A watermark, a header and a footer go on every page.** GenOffice has none for some pages alone. In one list with an edit that adds, takes out or sorts pages, `setStamps` is `failed`: change the pages first, and set these in the file that comes back, so that the numbers are right. They are pictures, as in GenOffice's editor, so nobody can search their words. No edit takes them away from all pages at once. `read` gives each of them in the `pictures` of its page, and `deleteImage` deletes it there.
- **`{page}` and `{total}`** in a header or footer are the number of the page and of all pages. `pageNumber: true` writes both in the middle of the footer.
- **A text that does not fit is `failed`**: a watermark that the edge of the page would cut off, or texts of a header that would lie over each other. On a page that is turned, header and footer turn with it.
- **They have Liberation Sans, as wide as Arial, for Latin letters, and Clara Sans KR for a text with Korean ones.** That has one weight, so a Korean watermark is not bold.

### Bookmarks and attached files

- **`setOutline` replaces all bookmarks**, in up to six levels. Pass those that stay as well. Each opens a page, at the height `top` when you pass it. Their colors and bold letters go lost. When one of the file opens an address or another file, or nothing, the answer is `failed`, because GenOffice can not write it again.
- **`addAttachment` takes a name that is not in the file yet**, and `removeAttachment` one that is there once. The content of a removed file is not in the new file. Some files keep their attached files in a list with several levels. GenOffice does not change those, and the answer is `failed`.

## Redact a PDF

`redact` takes the text and the pictures of the areas that you name out of the file, paints the areas black, and takes the same words out of the rest of the file. This program removes a name wherever `find` sees it:

```js
const source = await readFile('letter.pdf')
const letter = await read({ source, find: ['Harriet Blackwood'] })
if (letter.status !== 'done') throw new Error(letter.reason)

const redact = (areas) => edit({ source, edits: [{ op: 'redact', areas }] })
const areas = letter.content.matches.flatMap(({ places }) => places)
let answer = await redact(areas)
if (
  answer.status === 'failed' &&
  answer.step === 'apply' &&
  answer.places.length > 0 &&
  answer.places.every(({ rect }) => rect)
) {
  console.log('The pages show parts of the name here as well:', answer.places)
  answer = await redact([...areas, ...answer.places])
}
if (answer.status !== 'done') throw new Error(answer.reason)

await writeFile('letter-redacted.pdf', answer.bytes)
for (const { before, after } of answer.changes) console.log(before, after)
```

The second call is for places that `find` did not name, such as a line with only `Mr. Blackwood`. Look at these places before you add them, because all that stands in them goes.

- **`redact` stands alone in its list.** With another edit beside it, the answer is `failed`. Call `edit` once for `redact` and once for the others.
- **`areas` are places on pages**, as `find` gives them. A letter that reaches into an area goes as a whole, and so does everything under the area: comments with their answers wherever these stand, links, and form fields as a whole. `changes` does not name them. When a letter that you want to keep stands so close that it goes as well, make the area smaller by a point. An area that only touches the letters of the line above or below stops before them, so the black place can be a little smaller than the area. An area with nothing in it is `failed`, because a wrong place would otherwise look like a redaction.
- **`elsewhere: 'refuse'`** is the default. When a page still shows removed words outside of the areas, also as the value of a form field or as a comment that is written on the page, the answer is `failed` and `places` has these places. With `elsewhere: 'keep'` they stay, and `stillShown` of the answer has each text with its places. Some files do not say which letters a text is. When the words can be such a text outside of the areas, its place is given in the same way, and its `text` in `stillShown` is `null`.
- **`unreadableFiles: 'refuse'`** is the default as well. When the words can be in an attached file that the library can not look into, such as a picture, the answer is `failed`, and `places` has its name. `'drop'` takes such files out, and `'keep'` leaves them in the new file.
- **A signed file is `signed`**, also when you allow changes after signing, because what was signed has to stay in the file.
- **The file is read again before you get it.** When a removed word is found in the new file, or something beside the areas is another one than before, the answer is `failed` and there are no bytes.

These parts of the file are cleaned:

| Part                                                                  | What becomes of it                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Properties, bookmarks, comments, form values, names of fields         | `■■■` takes the place of the words, and `***` in names and in the value of a check box or a radio button. A property that holds the words in a form that can not be kept goes: its `property` is then `Metadata`. In `changes`                                                                                               |
| Attached files                                                        | A file with the words in its content goes, with the comment that holds it and the answers to that. One with the words in its name gets another name. `changes` has the file                                                                                                                                                  |
| Links whose address has the words                                     | They go. In `changes`                                                                                                                                                                                                                                                                                                        |
| Scripts with the words                                                | They go, and are not in `changes`. A field that was calculated by one keeps its value                                                                                                                                                                                                                                        |
| Accessibility texts, page labels, names of layers and of destinations | `■■■` takes the place of the words, and `***` in the name of a destination. Of these, `changes` has only the links to such a destination                                                                                                                                                                                     |
| Notes inside the pictures that stay, such as who took a photo         | Those with the words go, and the picture stays as it is. They are not in `changes`                                                                                                                                                                                                                                           |
| Small pictures of the pages                                           | Those of the pages with an area go. They are not in `changes`                                                                                                                                                                                                                                                                |
| Fonts                                                                 | The shapes of letters that no page shows any more go. A font that lost text and numbers its letters as the text first used them gets other numbers, so that they do not tell how the text began. A font in the file whose name has the words gets another name. When the file only names such a font, the answer is `failed` |
| What a program kept in the file for itself (`PieceInfo`)              | It goes, also without the words. It is not in `changes`                                                                                                                                                                                                                                                                      |
| Earlier versions of the file                                          | They are not in the new file                                                                                                                                                                                                                                                                                                 |

**How words are looked for.** Upper and lower case are the same. These are looked for:

- The whole text that was removed, and each line of it that has three words or more. The last line has to have five.
- Of a text of up to four words, each word and number with three letters or digits or more, and each Korean, Chinese or Japanese word of two. A removed `Harriet Blackwood` also finds `Mr. Blackwood`, and logins that are made of the name, such as `hblackwood`, `harrietb` or `blackwood_h`. A removed `severe diabetes` also finds `diabetes`. Small words, such as `the`, `with` and `Ltd`, are not looked for alone. A word that was removed with a capital letter, and that the file also shows without one, such as `Brown`, is found only with its capital letter.
- Of a longer text, the words that are likely to tell who or what is meant: names, which are words that begin with a capital letter, Korean names of three syllables or more with a usual family name, numbers with four digits or more, mail addresses and logins. A word that the file also shows without its capital letter is no name. Of a line that is written in capitals, two such words that stand beside each other are looked for together.
- In the parts that no page shows, also every other removed word that the pages no longer show anywhere.

The other words of a longer text are not looked for one by one in what the pages show, because nearly every page has some of them. When a long passage has a name or a word that must not stand anywhere, such as an illness, look for it with `find` and pass its places too.

What it does not find or hide:

- **Words in pictures.** Nothing reads a picture or a scan. Its part under an area is taken out, but nobody knows which words that were, so they are not looked for in the rest of the file. The same words in a picture that no area covers stay.
- **Words that the file names wrongly.** The letters are those that the file gives for its text. A file can show other letters than it gives. Compare what `read` gives with a picture of the page when you do not know where a file comes from.
- **How long the text was.** The black area is as wide as the area that you name. Name a wider one to hide it.
- **Clues for someone who tries one name after the other.** The length of the text is one. A gap among the letters that are left in a font can be another.
- **Words of another form**, such as initials, a translation, another spelling, or a web address that writes letters like `ü` as `xn--`.
- **A name that begins on one page and ends on the next.** It is looked for by each of its words, and not as a whole.

Some files are `failed`, and nothing is written:

- An area covers a picture or a drawing that the file shows in more than one place.
- The file does not say which letters the text in an area is, or a font can not be written without the removed letters or without the order in which the text used them.
- GenOffice writes a page again when something of it is removed, and with some pages it changes a color, a pattern or a transparent part.

Of 76 public test files for PDF programs, many of them made to be difficult, 70 lost the one word that was named, and 6 were refused. Both options were `'keep'` for that. A removed word such as `Page` or `Link` is still in the bytes where the format itself has this name.

## Change the pages of a PDF

```js
const answer = await edit({
  source: await readFile('contract.pdf'),
  edits: [
    { op: 'deletePage', pageIndex: 4 },
    { op: 'rotatePages', pages: [2], dir: 90 },
    { op: 'insert_pages', after: 2, bytes: await readFile('annex.pdf') },
  ],
})

if (answer.status === 'done') {
  await writeFile('contract-with-annex.pdf', answer.bytes)
  for (const { what, before, after } of answer.renamed ?? []) console.log(what, before, after)
  for (const { reason } of answer.lost ?? []) console.log(reason)
}
```

| Edit              | What it does                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `append_document` | Puts the pages of another PDF, `bytes`, after the last one                                                         |
| `insert_pages`    | Puts the pages of another PDF after the page `after`, or before the first one with `null`                          |
| `replace_pages`   | Takes out `pages`, and puts the pages of another PDF in the place of the one with the lowest number                |
| `extract_pages`   | Leaves only `pages`, in the order of the list                                                                      |
| `deletePage`      | Takes out the page `pageIndex`                                                                                     |
| `setPageOrder`    | Puts the pages in the order of `order`, which has each page of the file once                                       |
| `insertBlankPage` | Adds an empty page after the page `after`, or before the first one with `null`. `width` and `height` are in points |
| `rotatePages`     | Turns `pages` by `dir`: `90` clockwise, `-90` or `180`. It adds to the turn that a page has                        |

- **Every page number means the file as you passed it in.** So the example deletes the fifth page, and the annex follows the third one, in whatever order the edits stand. An edit that needs a page which another one takes out is `failed`, and `earlierEdit` names the other. So is a second order in one list. New pages can still go to the place after a page that `deletePage` or `replace_pages` takes out, but not after one that `extract_pages` leaves out. For a change of the new pages, call `edit` once more with the new file.
- **To split a file**, call `edit` with `extract_pages` once for each part.
- **What belongs to a page goes with it**, from both files: bookmarks, links, form fields with their values, comments, layers and page labels.
- **Attached files belong to the whole PDF** and not to a page. Those of both files are in the new one, and each part of a file that you split has all of them. Look at `attachments` before you pass a part on.
- **A name that both files use gets a number in the second one**: the field `name` becomes `name_2`, and the attached file `prices.csv` becomes `prices (2).csv`. `renamed` of the answer lists each of them, with the number of the edit in `edit`, so that your program finds the values again. It also has the names of places in the file, `destination`, to which links and addresses with `#nameddest=` lead. A field with the same name in both files would be one field with one value.
- **What only the pages had that you take out is not in the new file**: their text, pictures, comments, bookmarks and form fields. A picture or a font that a page you keep uses as well stays. A form field on several pages stays with the pages that are left, and a group of buttons has none chosen when the chosen one was on a page that you take out. The title and the other properties stay, and an attached file or a bookmark that leads to a page you keep can still say something about the others.
- **The properties, the lock and the settings for viewers are those of the first file.** Those of the second one stay behind. With `setProtection` or `removeProtection` in the same list, the new file has the lock that this edit says.
- **A second file that has a password or a signature is `unsupported`**, and so is one whose pages are a form of the older kind XFA. A first file that is signed is `signed`. You can [allow](#edit-a-signed-pdf) only `rotatePages` there, because the others write the file anew. The owner of a locked PDF has to permit changes, as for every other edit.

`lost` names what could not go along. An entry with `edit` is about the second file of that edit, and one without about yours. `places` has the links that lead nowhere now, and is empty for everything else.

| `what`            | What it is                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `links`           | Links on pages that stay, which led to a page that is not in the new file. They are still there, and lead nowhere                                                         |
| `tags`            | The accessibility tags of a second file. Those of your file stay, but words that a screen reader says for a part on several pages go when you take one of these pages out |
| `scripts`         | Scripts of a second file that act on its form or on the whole file. They find fields by their names, which can be other ones now                                          |
| `xfa`             | The description of a form in the older kind XFA, beside the fields. The fields and their values are there                                                                 |
| `looksOfFields`   | How fields looked. One of the files asks viewers to draw all fields again, and a PDF can ask that only for all of them. The values are there                              |
| `articles`        | The order in which a viewer leads a reader through columns                                                                                                                |
| `templates`       | Hidden pages from which scripts make new ones                                                                                                                             |
| `colorProfile`    | The color profile that the pages of a second file were meant to be printed with. Their colors can look slightly different                                                 |
| `applicationData` | What a program kept for itself of the pages that it made                                                                                                                  |

## Change the pages, the size or the password of a PDF

```js
const answer = await edit({
  source: await readFile('report.pdf'),
  edits: [
    { op: 'cropPages', rect: [40, 60, 555, 780], pages: [0, 1] },
    {
      op: 'setProtection',
      userPassword: process.env.READERS_PASSWORD,
      ownerPassword: process.env.OWNERS_PASSWORD,
      permissions: { copying: false },
    },
  ],
})
```

| Edit               | What it does                                                                                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cropPages`        | Shows only `rect` of the pages in `pages`, or of every page                                                                                                                                                       |
| `setPageSize`      | Makes every page upright paper of the `size` `A3`, `A4`, `A5`, `Letter` or `Legal`, with everything on it larger or smaller. Alone in its list                                                                    |
| `mergePages`       | Puts 2 to 16 pages on each sheet (`perSheet`), in rows or with `direction: 'vertical'` in columns. `separator: true` draws lines between them. Alone in its list                                                  |
| `splitPages`       | Makes 2, 4 or 9 pages of each (`perPage`). Alone in its list                                                                                                                                                      |
| `reduceFileSize`   | Makes the file smaller. What is in it is packed better, what nothing uses goes, and pictures of more than 2,480 pixels in width or height get fewer. Photos in JPEG stay as they are. Alone in its list           |
| `setProtection`    | Sets or changes the passwords. `userPassword` opens the file. `ownerPassword` also lifts the limits of `permissions`: `printing`, `modifying`, `annotating` and `copying`, each permitted unless you pass `false` |
| `removeProtection` | Removes the passwords                                                                                                                                                                                             |

- **Cropping and cutting hide, and do not remove.** What is outside of `rect`, and what is on the other parts of a page that `splitPages` cut, stays in the file. Other programs can show it, search it and copy it, and so does `read` for the text. Do not use them to take something out of a page: [`redact`](#redact-a-pdf) does that.
- **What was cropped or cut can come back.** `setPageSize` and `mergePages` show the whole page again, as GenOffice does, and also what a part has beyond its edges. A page that has the new size already stays as it is.
- **On paper of another size, bookmarks and links still lead to their page**, but not always to the same place on it, as in GenOffice.
- **Some edits stand alone.** They make the file anew, so a place that `read` gave would mean nothing for the other edits. With another edit in the same list the answer is `failed`, with the step `address`. Pass the others first, and then the new file with this one. `changes` says which page became which.
- **A page is cropped, or its text or pictures change**, and not both in one call. The answer is `failed` otherwise.
- **Sheets and parts are a new file.** Bookmarks, attached files, properties, page labels, links, the form and the tags for screen readers do not come along, and `lost` names each that your file had. It names scripts, `layers`, the settings of a viewer (`viewerSettings`), the `language` of the file and properties with names of their own as well, and what the table for [the pages of a second file](#change-the-pages-of-a-pdf) calls `xfa`, `articles`, `templates`, `colorProfile` and `applicationData`. It does not name the XMP metadata, the names of places to which an address with `#nameddest=` leads, the base of addresses that are written without one, a file that belongs to the document and is not in its list of attached files, and the program and the time that made your file, which are gone as well. Parts keep links to addresses. On a sheet, the comments and the values of fields are drawn on the page as they are printed. A note is then only its sign, and what is not meant for printing, or what the file holds no picture of, is left out. Pages with a layer that is switched off are `unsupported`, because what it hides would be seen.
- **A smaller file keeps its text, links, form values and bookmarks.** When the file would not become smaller, the answer is `failed`, and you keep the one that you have. That happens more often to a file with a password, which can not be packed as tightly.
- **Only the owner changes or removes a password.** Pass the password of the owner as `password` of the request. With the one that only opens the file, the answer is `locked` with `password: 'owner'`.
- **A password that would lock everybody out is `failed`**: an empty one, one of more than 127 bytes in UTF-8, which are 42 Korean letters, and one with letters that a person can not type again, such as an invisible one or a Korean syllable in parts (NFD). `reason` names the kind of letter, and never the password. Limits without an `ownerPassword` of its own are `failed` as well, because everybody who opens the file could lift them.
- **Whoever has the password can still take the limits away** with a program that does not keep to them. They are a request, and not a lock.

## Edit a signed PDF

`read` gives the `signatures` of a PDF. Each has the `signer`, the time in `signedAt`, and a `state`:

| `state`   | What it means                                                                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `intact`  | The file is, byte for byte, the one that was signed                                                                                                 |
| `addedTo` | What was signed is as it was, and something was added behind it: a comment, or another signature                                                    |
| `broken`  | What was signed was changed, or the signature is damaged                                                                                            |
| `unknown` | It was made in a way that is not checked here, such as RSA-PSS. `problems` says `document-changed-after-signing` when something was added behind it |

`trusted` says whether an issuer on the list that Mozilla keeps for signed mail stands for the name. The list lacks many issuers that a country or a company trusts, so `false` does not mean that a signature is forged. Nobody asks whether a certificate was called back. `certifies` is there when the signer limited what others may do: `1` nothing, `2` filling in the form, `3` comments as well.

An edit of a signed file is `signed`, and no file comes back. `signatures` in the answer lists who signed. `canBeAllowed` says whether the same edits are done when you allow them:

```js
const request = { source: await readFile('signed.pdf'), edits }
let answer = await edit(request)
if (answer.status === 'signed' && answer.canBeAllowed && (await personAgrees(answer.signatures)))
  answer = await edit({ ...request, allowChangeAfterSigning: true })
```

- **The edits are added behind the bytes that were signed.** The new file begins with every byte of the old one, so the signature still holds for these. `signatures` of the answer is then `addedTo`, or `unknown` with `document-changed-after-signing`, and whoever checks the file can see that something was added after signing. A person has to decide whether the change is acceptable.
- **The old content stays in the file.** A text that you replace, a comment that you delete and a title that you change can still be read out of a signed file. Do not use an edit to take something out of it. [`redact`](#redact-a-pdf) is refused for this reason.
- **Some edits are refused all the same**, with `canBeAllowed: false`. They are those that write the whole file anew (`redact`, `mergePages`, `splitPages`, `reduceFileSize`, `setProtection`, and all that add, take out or sort pages), every edit of a file that also has a password, a change that the signer forbade, such as a new text in a file with `certifies` or an edit of a field that is locked, and files to which nothing can be added in a way that the signature survives. `reason` says which it is.

## Open a file that has a password

Pass the password of a Word file, an Excel file or a PDF beside its bytes, to `read` and to `edit`:

```js
const source = await readFile('salaries.xlsx')
const password = process.env.SALARIES_PASSWORD

const salaries = await read({ source, password })
if (salaries.status === 'locked') throw new Error(`The password is ${salaries.password}.`)
if (salaries.status !== 'done') throw new Error(salaries.reason)

const answer = await edit({
  source,
  password,
  edits: [{ op: 'set_cell', sheet: salaries.content.activeSheet, address: 'B2', value: 4200 }],
})

if (answer.status === 'done') await writeFile('salaries-2.xlsx', answer.bytes)
else console.error(answer.status, answer.reason)
```

- **The new file has the same password.** It is opened with it once more before you get it. Only the owner gets another one with `setProtection`, or none with `removeProtection`.
- **`locked` is the answer when the password does not open the file.** Its field `password` is `missing` when the request has none or an empty one, and `wrong` when it has another one. Do not look for these words in `reason`.
- **A password for a file that has none changes nothing.** The file is read and edited, and the new one has no password either.
- **The password is taken as it is**, with its spaces and capitals. It is not trimmed or normalized. When a PDF does not open with it, it is tried again in the ways in which older locks write letters such as `€`, and other programs those with accents.
- **Only the process that does the work gets the password**, in the message that also holds the file. It is in no answer, no error, no file, and no argument or variable of a process.
- **A new Word or Excel file is locked as current versions of Office do it**, with AES and 256 bits, also when the first one was locked in the way of Office 2007. A new PDF is locked in the way that it was, with the same passwords and permissions.

**A PDF can have two passwords**: one to open it, and one that also permits everything. Each of them reads all of it, and `allowed` says what the one that you passed permits. A PDF that has only the second one opens without a password.

**A PDF whose owner forbids changes is `locked` for an edit**, with `password: 'owner'`, also when the password that you passed opens it. So is one whose owner forbids comments, for an edit that adds, changes or deletes a comment, a link or a drawing. Pass the one of the owner. The new file still has both, and still forbids what it forbade.

These files are still refused:

- Presentations. A locked file does not show what it is, so a presentation is `locked` until you pass its password, and `unsupported` then.
- `.doc`, `.xls` and OpenDocument files, with every password.
- A second file that has a password, for `append_document` or for pages of another PDF. Its edit is `unsupported`.
- Word and Excel files that are locked in a way that GenOffice does not open, such as with RC4, or by the rights management of a company, which has no password. They are `unsupported`, and never `wrong`.
- PDFs that are locked with a certificate, which have no password, and PDFs of which only the attached files are locked. They are `unsupported`, and never `wrong`. So is an edit of a PDF whose lock can be opened and not be made again as it was, and one with a password whose letters, such as `€`, the file has in the way of older locks. `read` takes that password.
- PDFs of which the lock leaves out the texts of fields and comments. `password` is then `'wrong'`, also for the right one. The editor opens these files.
- A password of more than 255 characters opens a Word or Excel file, and `edit` cannot set it again.

## Places

A place in a deck is `{ slide, el, group, row, col }`, of which an edit takes what it needs.

- `slide` counts from 0, or is the identifier of a slide, such as `s_3`.
- `el` is the identifier of an element, such as `e_2`. `group` is the one of the group that holds it.
- `row` and `col` count the rows and columns of a table from 0.

In a document, a place is one of these. The edits of GenOffice take the numbers in fields of their own, such as `blockIndex`, `target.blockIndexes`, `row` or `id`. `capabilities` says which field takes what.

| Place                                | What it is                                                                 | In an edit                                       |
| ------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------ |
| `{ block }`                          | A block of the document's text, counted from 0. `read` counts the same way | `blockIndex: 3`, `target: { blockIndexes: [3] }` |
| `{ block, row }`, `{ block, col }`   | A row or a column of a table, counted from 0                               | `target: { blockIndexes: [3] }, row: 1`          |
| `{ section }`                        | A section, counted from 0: its paper, margins, headers and footers         | `section: 0`                                     |
| `{ part: 'word/comments.xml', id }`  | A comment                                                                  | `id: '2'`, or `parentId` for a reply             |
| `{ part: 'word/footnotes.xml', id }` | A footnote. Endnotes are in `word/endnotes.xml`                            | `kind: 'footnote', id: '1'`                      |
| `{ part: 'word/header1.xml' }`       | A header or a footer. Only `changes` gives this place                      | `kind: 'header', view: 'first', section: 0`      |

`-1` in `afterBlockIndex` is the start of the document.

In a workbook, a place is `{ sheet, range }`: the name of a sheet, and cells such as `B2` or `B2:D9`. The edits of GenOffice take them as `sheet`, `address`, `range`, `row`, `column` and the like. An edit without `sheet` means the sheet that the file opens with, which `read` gives as `activeSheet`. A chart is `chartPath`, the `part` that `read` gives for it. [Places in a workbook](#places-in-a-workbook) says what a range and a formula mean after other edits.

**Every place means the file as you passed it in**, whatever the edits before it moved. After an edit inserts a slide before slide 3, slide 3 is still the same slide, and the row below a deleted row keeps its number. GenOffice can give the identifier of a deleted slide to a new one. In a list of edits it still means the slide of your file.

What an edit makes has no place in your file, so give it a name with `as` and use `{ created: 'the name' }` in the edits after it. In a deck that works for a slide, an element, a row or a column, an animation, a comment, a section and an item of a diagram, and for [another deck](#append-another-deck). In a document it works for a block, a row or a column, a section, a comment and a note, and for [another document](#append-another-document). In a workbook it works for rows, columns, a sheet and a chart, and for [another workbook](#append-another-workbook). Outside a workbook it works for one thing at a time: an edit that makes several, such as two rows, takes no name. The placeholders of a new slide are `e_2`, `e_3` and so on, in the order in which `layouts` lists those of its layout. The elements of a copied slide keep their identifiers.

An edit to something that an earlier edit deleted is `failed`, and names both. So is an edit to an element that an earlier edit put into a group. Put it before the grouping, or name the group and pass the name as `group`.

In a document, `replace_blocks` takes away the blocks that it replaces, also when it puts one paragraph in the place of one other. An edit to the old number is `failed` then, and names both edits. Give the new block a name and use that. A range, such as `startBlockIndex` and `endBlockIndex`, has to be the blocks that stand there in your file: when an edit moved one of them away or put another between, the range is `failed`. A name stands for one place, so it is given as both ends or as neither.

In a deck, three things count what is there when the edit runs, not what was in the file: `srcPara`, `srcRun` and `paragraph`, which are positions in a text. `to` of `reorderElement` is a position among the elements as they are then.

### Places in a PDF

| Place                      | What it is                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `{ page }`                 | A page, counted from 0                                                                                                                 |
| `{ page, rect }`           | An area of a page: a line, a comment, a link, a form field or a text found                                                             |
| `{ field: 'buyer.name' }`  | A form field by its full name. Its `widgets` say where it stands                                                                       |
| `{ bookmark: [2, 0] }`     | The way to a bookmark: the first one under the third                                                                                   |
| `{ attachment: 'a.xlsx' }` | An attached file by its name                                                                                                           |
| `{ property: 'title' }`    | A property. Only the answer to an edit gives this place. `redact` can also name one that `read` does not give, by its name in the file |

`rect` is `[left, bottom, right, top]` in points, 72 to an inch, with x to the right and y **up**. It means the page as the file has it, before the page is turned. `box` of the page is the part that is shown, in the same numbers. Its left and bottom are not always 0.

The edits of GenOffice take the page as `pageIndex` and the area as `rect`, a field as `name` or `fieldName`, and one of its places as the `widgetId` that `read` gives. All of them mean the file as you passed it in, so an edit of a picture or a field that an earlier edit of the list added is `failed`. `destPage` of a new link is the one number that counts from 1, as in GenOffice.

For a picture of `clara-office-render`, which has 192 dots to an inch, a place on a page that is not turned begins at the pixel `(left - box[0]) * 192 / 72` from the left and `(box[3] - top) * 192 / 72` from the top.

### Places in a workbook

**A place is a position in the grid of your file.** When rows, columns or sheets come, go, move or get another name, it follows them. `move_range` and `sort_range` move what the cells hold and not the cells, so `A5` is still row 5 after them.

**The references in a formula are places too.** `=SUM(B2:B9)` means these cells of your file, also when an earlier edit of the list inserted a row above them or gave the sheet another name. That holds for every formula that you write: in cells, in validations, in conditional formats, in names and in the ranges of a chart.

**A range takes in what came between its ends.** That fits a format, a chart, a filter or a formula. An edit that writes, clears, sorts or deletes the cells of a range would do that to cells you did not mean. It is `failed` then and names the edit that broke up the range. Give an edit for each part.

**A name for new rows or columns stands for all of them.** `{ created: 'travel' }` in `row` is the first. `{ created: 'travel', range: 'A1:B2' }` counts the rows from the first new one and takes the columns of your file. For new columns it is the other way round. In a formula, write `travel!B1`. A new sheet is reached by its name in `as` or by the name that it has, and a sheet of your file comes first when both have the same name.

**An edit to a deleted cell is `failed`** and names both edits. So is a formula of yours that refers to one.

**A reference to the same cells of several sheets**, such as `Jan:Mar!B2`, is `unsupported` when an edit would have to move it, or would change which sheets it means. GenOffice does not move such references.

### Cells that are calculated again

GenOffice's engine calculates every formula that depends on an edit. A cell whose value changed that way is in `changes` with `edit: null`.

The engine cannot calculate everything. When a formula that depends on an edit is among that, the cell would show a wrong value or an error. The answer is `failed` with the step `recalculate`, and `places` lists the cells, in the file after the edits. If you can live with that, take the file and the list:

```js
const answer = await edit({ source, edits, allowStaleFormulas: true })
if (answer.status === 'done') console.log(answer.staleFormulas ?? [])
```

The engine cannot calculate:

- a function that it does not know
- a reference to several sheets at once
- a range with the sheet at both ends, such as `Sales!B2:Sales!B9`. Every edit of the workbook counts as one that it depends on. Write `Sales!B2:B9`
- a name that belongs to one sheet, written as `Sales!Local`, and a name that stands for a number or a text and not for cells
- a table whose name has letters that are not Latin, such as Korean ones
- any formula of a workbook that counts its days from 1904. `convert_to_values` and `add_pivot` need results, so they are `unsupported` there
- a formula that fills several cells, when more or other cells would have to change than the one that holds it

Write `SUMPRODUCT(B2:B9*C2:C9)` and not `SUM(B2:B9*C2:C9)`. The engine calculates both, and Excel takes the second for a formula about one row, because GenOffice does not store it as an array formula.

Every file that comes back also asks the program that opens it to calculate it again. Excel does that. A program that only reads the stored values does not.

## The answers

[The guide](https://github.com/sprintsolo/clara-office/blob/main/docs/library.md#what-each-answer-means) says what each status means and what to do about it.

| `status`      | What it carries                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `done`        | `bytes`, `format`, and `changes`: each place that changed, with the number of its edit, `before` in your file and `after` in the new one. `lost` for a PDF that [lost something](#correct-a-pdf), `renamed` for one that got [the pages of another](#change-the-pages-of-a-pdf), `signatures` for one that [is signed](#edit-a-signed-pdf), and `stillShown` for one that [keeps removed words elsewhere](#redact-a-pdf). `read` carries `content` |
| `unsupported` | `edit`: the number of the edit, or `null` for the file itself. `reason`                                                                                                                                                                                                                                                                                                                                                                            |
| `failed`      | `edit`, `step`, `reason`, `places`: the places in your file that were meant, or for `redact` where the removed words also stand, and `earlierEdit`: the edit that is in the way, or `null`                                                                                                                                                                                                                                                         |
| `tooLarge`    | `limit`: `size`, `time` or `memory`. `reason`                                                                                                                                                                                                                                                                                                                                                                                                      |
| `locked`      | `password`: `missing`, `wrong` or `owner`. `reason`. [Open a file that has a password](#open-a-file-that-has-a-password) says more                                                                                                                                                                                                                                                                                                                 |
| `signed`      | `signatures`, `canBeAllowed`, `reason`. Only for an edit of a PDF that somebody signed. [Edit a signed PDF](#edit-a-signed-pdf) says more                                                                                                                                                                                                                                                                                                          |

Only `done` carries bytes, and the types do not let you take them from another answer. Either every edit is in the file, or no file comes back. Edits are counted from 0.

In `changes`, `before` is `null` for what is new, and `after` for what is gone. In a workbook, `edit` is `null` for a cell that was only calculated again, and `done` has `staleFormulas` when you allowed them. What is not on a slide, such as a chart's data or a theme, is given by its path in the file: `{ part: 'ppt/charts/chart1.xml' }`. In a document, that is a header, the styles or the properties. What an edit of a Word file needs beside its place, such as the definition of a list, is not named. `clara-office-render` takes each `after` as a place and gives you the pages.

The steps are `open`, `address` (the place was left out, is not in the file, or is gone), `apply` (a field is wrong, or the edit changed nothing), `recalculate` (a formula that depends on an edit could not be calculated), `save`, `check` (the new file is not what the edits should have made of it) and `crash` (the process ended without an answer).

Presentations with a password, `.doc`, `.xls` and `.ppt` files, and files of any other kind are `unsupported`, and so are archives in the ZIP64 format. So is `find` for a file that is not a PDF. `size` is reached by a file with more than 10,000 parts, a part of more than 512 MB, or more than 1.5 GB in all when it is unpacked. [How large a file can be](#how-large-a-file-can-be) has the numbers for `time` and `memory`. A PDF reaches `size` when it needs more than 2,048 MB in PDFium, the engine that reads it, which can not have more. Raising `memoryMb` does not help there.

A call throws only for a wrong argument, or when the process cannot be started or measured.

## The edits

The names and fields are those of GenOffice. `clara-office guide slides`, `clara-office guide docs` and `clara-office guide sheet` describe them, and `capabilities` lists them:

```js
import { capabilities } from 'clara-office-files'

const { docx, pptx, xlsx, pdf } = await capabilities()
```

Each entry has the `op` and says whether it is `supported`. A supported one has its `fields` as a JSON Schema, in which `place` marks what is a place and the type `bytes` a `Uint8Array`. A picture or a sound that is a string is base64, or a data URL where the schema says so. It also has GenOffice's line on its use, what `as` can name, and its limits. One that is not supported has the reason. An edit that a new version of GenOffice brings is not supported until its places are described.

The fields are stricter than those of the command line. GenOffice skips a color that is not `#RRGGBB` or a field that it does not know without a word. Here such an edit is `failed`, and so is one with a field that has no effect beside the others, such as `underlineStyle` without `underline`. In a Word, Excel or PowerPoint file, an edit fails as well when it changes nothing, because GenOffice does not say whether that is so already or was skipped.

### In a deck

`flipElements` and `formatPicture` take several elements, and GenOffice skips those that it cannot change. Here the edit is `failed` unless it changed them all.

Not supported are masters and layouts (`target.part`), whose places `read` does not give, and the edits that take what the editor has copied.

Some edits are refused because of what the file holds:

- **A chart with something GenOffice does not read**: a trend line, error bars, up and down bars, drawn shapes, a link to a pivot table, categories in several levels, or a data label with its own text. `setChart` writes the whole chart again and would leave it out. The same holds for a type of chart that GenOffice does not write, a workbook outside the file, and a workbook with more than one sheet, formulas or data beside the chart. The look of an axis and other formatting that GenOffice does not read is not kept, and that is not reported.
- **An element that the file holds in two versions**, one for older programs. GenOffice changes the text of the older one only, which PowerPoint does not show.
- **A slide that another slide links to**, when it is deleted. Take the link off first, with `setLink` or `setText`.
- **A merge with the next cell when a new one stands between them.** `merge-right` and `merge-down` mean the next cell in your file. `merge-range` takes both ends.

### In a document

- **HTML is taken in whole or not at all.** GenOffice drops a tag, a style or a class that it does not know, and bold words in a cell. Here the edit is `failed` and says which. The fonts, colours and widths have edits of their own.
- **`<img>` takes a picture of your file**, as `doc:3.0` for the first picture in the text of block 3. A new one goes in with `insert_picture`, as a data URL or as bytes. No picture is fetched from an address.
- **Text in the place of a picture leaves the picture.** `replace_blocks` keeps the pictures and charts of the blocks beside the new text. `deleteBlocks` takes them away. Blocks with a note, a comment or a text box are not replaced at all, and neither is the last paragraph of a section by a table.
- **`setFont` takes no font, size, colour, highlight or raised text for a table**, because GenOffice skips them there. `setMatchedFont` does.
- **`setList` and `clearList` take no heading**, and `setImageProperties` needs both lengths for a picture whose size GenOffice does not know.
- **`set_header_footer` with `section` counts the sections of your file.** It is `failed` after an edit of the same list that adds or takes away a section. Two sections can have the same header in one part of the file, as they have after `insert_section_break`. GenOffice then changes both, and the edit is `failed`.
- **`findReplace` does not look into text boxes and tables of contents.** `changes` names the blocks in which it found the text.
- **A deleted paragraph leaves the text of its notes and comments in the file.** `read` gives them without a block. `delete_note` and `delete_comment` take them away.
- **Some edits do not go into one list.** `findReplace` in headers or comments does not follow another edit of them. Call `edit` again with the new file.
- **A new list joins the numbering of the first list of its kind in the document.** A document without lists gets the definition.
- **`remove_parts` is not supported.** It takes away what `read` does not show.

### In a workbook

- **A picture is taken as bytes or as base64**, in `path` of `add_image`. No path and no address is read.
- **A text that starts with `=` is a formula**, as in GenOffice. `type: 'text'` in `set_cell` keeps it a text. A number has to be passed as a number.
- **`set_filter_criteria` refuses a column with formulas.** GenOffice does not see what a formula gives, and would hide the wrong rows.
- **What GenOffice refuses is `failed` with its reason**, such as a deletion that would leave a formula without its cells, or a sheet name that is taken.
- **A sheet that a chart, a rule, a sparkline or a link still names** cannot be deleted. The answer is `failed`. Take a link away first, with `set_hyperlink` and the `target` `null`.
- **Cells that one formula fills are edited together.** An edit of some of them, a copy, a sort, and a row or a column that would come between them are `unsupported`. Clear or write all of them first.
- **Some references are not followed by GenOffice.** They are those of a text box or a control that shows a cell. An edit that would move the cell, or rename or delete its sheet, is `unsupported`.
- **A workbook with a data table of a what-if analysis** can be read. Its edits are `unsupported`.
- **A link to a cell that the file stores as an address outside of itself**, as some libraries write it, does not follow when rows or columns before the cell come or go. The answer is `failed`.
- **A filter over cells of a table is the filter of that table.** A table has one, for all of its columns. `read` gives the filter of a sheet only, and `set_filter_criteria` works with that one only.
- **A new heading in a table renames its column**, as in Excel, also in the formulas that name it. A number becomes a text, an empty heading becomes `Column1`, and one that another column has gets a number. A formula as a heading is `failed`.
- **A rule for some of the cells of an older rule** is `failed`, because GenOffice takes the older rule away from all of its cells. Name all of them, and give the others their rule again.

## Append another deck

`append_document` puts the slides of a second PowerPoint file after the last one. It is an edit of the list like the others:

```js
const answer = await edit({
  source,
  edits: [
    { op: 'append_document', bytes: await readFile('second.pptx'), as: 'second' },
    { op: 'setNotes', target: { slide: { created: 'second', slide: 0 } }, text: 'New part' },
  ],
})
```

`{ created: 'second', slide }` is a slide of the second file, counted from 0 or by its identifier in that file, whatever was moved or deleted since. Its elements and comments keep the identifiers that `read` gives for that file. In `changes` each new slide has its place in the new file as `after`.

The slides keep how they look: their layouts, masters, themes, table styles and fonts, and the size, color and alignment that the second file gives to text without a format. A master that the first file has already is not added again. With them come notes, comments with their authors and replies, sections, custom shows, links between slides, animations, pictures, media, charts with their workbooks, diagrams and embedded files.

| What                                                                                                           | What becomes of it                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slides of another size                                                                                         | They are made larger or smaller evenly and centred, with everything on them. A 4:3 slide in a 16:9 deck has empty sides, through which its background runs. What hung over the edge of a slide can show there |
| Sections, when only one file has them                                                                          | The slides of the other file are in the section "Default Section"                                                                                                                                             |
| A custom show with a name that is taken                                                                        | It gets a number: "Short (2)"                                                                                                                                                                                 |
| Slide numbers                                                                                                  | They go on from the first file. The number that `read` gives is the one that was written last, and programs count again when they show the slide                                                              |
| A button to the first or the last slide                                                                        | It leads to the first or the last slide of the new file                                                                                                                                                       |
| Settings of the show, the view and printing, the masters of notes and handouts, and the properties of the file | A file has them once, so those of the first file stay                                                                                                                                                         |

The answer is `unsupported`, with the number of the edit and the cause, when the second file has macros, when it is not a PowerPoint file, when either file is saved as "Strict Open XML", or when both files carry the same font in different files and neither has all letters of both decks. A font file often holds only the letters that its deck uses, so the others would be drawn in another font. It is also `unsupported` when the first file has its list of comment authors or of table styles under a name that no office program uses, and the second one brings more of them. For the same reason GenOffice takes a font out of the file when an edit writes a letter that the font does not have.

The library compares every appended slide with the second file as it is read alone. A difference is `failed` with the step `check`.

The new files were opened in GenOffice and in LibreOffice, and compared there with their two sources. Nobody has opened one in PowerPoint. In LibreOffice, a chart that PowerPoint 2007 wrote can show more labels than before, when the first file is from a later version: LibreOffice reads missing settings of a chart by the version that the file names.

## Append another document

`append_document` puts a second Word file after the end of the first, on a new page. In the list it is an edit like the others:

```js
const answer = await edit({
  source,
  edits: [
    { op: 'append_document', bytes: await readFile('annex.docx'), as: 'annex' },
    { op: 'setHeadingLevel', target: { blockIndexes: [{ created: 'annex', block: 0 }] }, level: 1 },
  ],
})
```

`{ created: 'annex', block }` is a block of the second file, as `read` counts them there, whatever was moved or deleted since. `{ created: 'annex', section }` is a section of it, and `{ created: 'annex', id }` a comment, a note or a tracked change. In `changes` each new block, section, comment and note has its place in the new file as `after`.

The second document keeps how it looks: its styles, the font, size and spacing that its file gives to text without a style, the fonts and colors of its theme, its lists, and the paper, margins, columns, line numbers, borders, headers and footers of its pages. With them come footnotes, endnotes, comments with their authors and replies, tracked changes that can still be accepted or rejected, pictures, shapes, text boxes, equations, charts with their workbooks, diagrams, embedded files, bookmarks, links, content controls, watermarks and embedded fonts.

| What                                                                                                                               | What becomes of it                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A style with the name of another one of the first file that looks different                                                        | It gets a number: "Heading 1 (2)". A table of contents of the first document does not list such a heading when it is updated                                                                                            |
| Fonts and colors of the theme                                                                                                      | They are written out, because a file has one theme. Another theme does not change them any more                                                                                                                         |
| A list                                                                                                                             | It starts again as it did, also when both files have a list with the same number                                                                                                                                        |
| Page numbers, and the numbers of notes                                                                                             | They go on from the first document, unless a section says where its page numbers start. Endnotes at the end of a document stand at the end of the whole new one                                                         |
| Headers and footers                                                                                                                | Each document keeps its own. A second document without a header does not get that of the first                                                                                                                          |
| A bookmark with a name that is taken                                                                                               | It gets a number, and the links and cross-references to it follow                                                                                                                                                       |
| A table of contents, and numbered figures                                                                                          | When Word updates them, a table of the second document lists only that document, and its figures begin at 1. A table of the first document also lists what comes from the second, except headings with a numbered style |
| A field that shows something about its file, such as the author or the file name, and a citation or a bibliography                 | It becomes the text that it showed. A content control lets go of the data of its file and keeps its text                                                                                                                |
| The default distance of tab stops, the layout rules for older versions of Word, hyphenation, and how East Asian punctuation is set | A file has them once, so those of the first file stay. **They can move the page breaks of the second document** and the borders of its tables                                                                           |
| Properties, protection, the data for a mail merge, AutoText, printer settings and custom XML                                       | Those of the first file stay                                                                                                                                                                                            |

The answer is `unsupported`, with the number of the edit and the cause, when the second file has macros, when it takes in another document by reference (a sub-document), when its pages have another color or background than those of the first file, or when it is not a Word file. The same holds for a few settings that a file has once for all pages, when only one of the two files has them and they show on the pages of the second: mirrored margins, a gutter at the top, pages folded as a book or two on a sheet, how page borders meet the header, notes at another place, and another order of the theme colors. A field about its file inside another field is refused too, and so is a part of a web page with the number of another one in the first file. So is a first file that gives all its text something that the second one cannot switch off, such as a border or tab stops in its defaults. It is also `unsupported` when both files carry the same font in different files and neither has all letters of both documents, or the letters cannot be read.

**Edit the end of the first document before you append another one.** Its last paragraph then holds the setup of its pages. An edit behind `append_document` that deletes or moves that paragraph, joins it with the next one, or puts something after it, is `failed` with the step `address`. So is a header or a footer for a section of the first document when the second has none, as its pages would get it too.

**A style id in an edit behind `append_document` is one of the joined file.** `Heading1` is the style of the first document, also for a block of the second. Where the style of the second one got a number, its id is `Heading1_2`. `read` gives the ids of the new file.

The library reads the joined file again and compares each block, section, header, comment and note with the two files as they are read alone. A difference is `failed` with the step `check`. The comparison is made with what GenOffice reads, so it does not see a difference in something that GenOffice does not show. A treemap, a sunburst, a waterfall, a map or a surface chart that takes its colors from the theme has those of the first file afterwards.

The new files were opened in the editor of this project and in LibreOffice, and compared there with their two sources. Nobody has opened one in Word.

## Append another workbook

`append_document` puts the sheets of a second Excel file after the last one. In the list it is an edit like the others:

```js
const answer = await edit({
  source,
  edits: [
    { op: 'append_document', bytes: await readFile('second.xlsx'), as: 'second' },
    {
      op: 'set_cell',
      sheet: { created: 'second', sheet: 'Costs' },
      address: 'B2',
      value: 1200,
    },
  ],
})
```

`{ created: 'second', sheet: 'Costs' }` is the sheet that is called "Costs" in the second file, whatever its name is in the new one. A place on it means the second file as you passed it in, whatever was moved since. A chart of it is `{ created: 'second', part }` in `chartPath`, with the `part` that `read` gives for the second file. In `changes` each new sheet has its place in the new file as `after`.

**A name that is taken gets a number**, and everything in the second file that uses the name follows. A sheet "Data" becomes "Data (2)", also when the first file has it as "DATA", and is shortened where it would have more than 31 letters. A table or a name of the workbook `Rate` becomes `Rate_2`. A name that belongs to one sheet stays. Formulas, conditional formats, validations, sparklines, charts, pivot tables, links and names all lead to the sheets that they led to before. So the cells keep their values, and they get the same ones when Excel calculates them again. Only functions such as `NOW` and `RAND`, which change at every calculation, give others.

**In a formula that you write**, name a sheet of the second file as it is called at that point of the list: `='Data (2)'!B2`, or by its new name after a `rename_sheet`. The reference means the second file as you passed it in. `=Data!B2` is the sheet of your own file when it has one of that name.

The sheets keep how they look, with the font, the colors and the cell styles of their file. With them come merged cells, frozen rows and columns, filters, page setup, print areas, protection, hidden rows and sheets, tables, charts and chart sheets, pivot tables, conditional formats, validations, sparklines, notes, comments with their authors and answers, links, pictures, shapes, embedded files, links to other workbooks, and formulas that fill several cells.

| What                                                                                                       | What becomes of it                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Fonts and colors of the theme                                                                              | They are written out, because a file has one theme. Another theme does not change them any more                                            |
| A table with one of the usual styles                                                                       | It gets a copy of the style with plain colors, called "Medium2"                                                                            |
| The usual font, which a file has once                                                                      | It is written on every cell and column of the second file, also on empty ones                                                              |
| The width of columns, which is counted in digits of the usual font                                         | It is given in digits of the first file, so that a column stays as wide                                                                    |
| A cell style with a name that is taken                                                                     | It gets a number, also when both look the same: "Normal 2"                                                                                 |
| A pivot table with one of the usual styles                                                                 | **It takes the theme colors of the first file.** So does a treemap, a sunburst, a waterfall, a map or a surface chart that names no colors |
| Text of a header or footer that names no font                                                              | It takes the usual font of the first file                                                                                                  |
| The window, the properties of the file, XML that programs keep in it, and whether it is calculated by hand | A file has them once, so those of the first file stay                                                                                      |

When both files have the same theme, or the same usual font, what depends on it stays as it is.

The answer is `unsupported`, with the number of the edit and the cause, when the second file holds something that a workbook has only once or that GenOffice does not know:

- macros
- data from a query, a connection or a data model
- slicers and timelines
- pictures in cells, and data types such as stocks
- form controls
- cells that are mapped to XML
- a data table of a what-if analysis
- a formula with `SHEET` or `SHEETS`, one with a name that only the first file has, or one with a table of another workbook
- colors or fonts of a theme that the file does not hold, as some programs write it

It is also `unsupported` when the two files count dates from different years, or differ in how they calculate formulas that depend on themselves. So is a first file that is protected against new sheets.

**A formula can find a place by a text**: `INDIRECT("Data!A1")`, `HYPERLINK("#Data!A1")` and `CELL("filename")`. No program can follow a name in a text. `FORMULATEXT` shows the names of another formula. A second file with such a formula is `unsupported` when one of its names had to change, and is taken when none had to. Such a formula in your own file stays as it is, and can find a new sheet that has the name it looks for. `INDIRECT` is calculated again when another edit of the list changes a cell, and else when Excel opens the file. Give the sheet another name first, or pass the two files the other way around.

`capabilities` has this list as well, with the rarer cases.

The library reads the new file again and compares each appended sheet with the second file as it is read alone: cells, formulas, looks, rules, tables, charts, pictures and names. It works out by itself where each reference in them has to lead. A difference is `failed` with the step `check`. The check does not look at the source of a pivot table, the cell whose text a shape shows and the sources of a consolidation. The colors of a chart, a shape and its text are only looked at when both files have the same theme. Otherwise the library makes sure that a chart takes no color from the theme of the first file, except for the kinds in the table above.

The new files were calculated again with LibreOffice and compared with their two sources by a program that shares no code with the library. They were also opened in the editor of this project. Nobody has opened one in Excel.

## The check

After saving, the library opens the new file and compares it with what the edits left.

For a deck:

- Every slide has the order, the bytes and the content that the edits left, down to each run of text, and every other part of the file its bytes. No part is new or missing without an edit.
- Every picture, chart, embedded file, sound, video, 3D model, note and comment of your file is still there, except where an edit deleted its place. Replacing something is not deleting it: a plain fill over a picture is `failed`. To take the picture away, pass `fill: 'none'` first. `setBackground` has the kind `reset` for that.
- No reference leads to a part that is not there, unless it did before.

For a document:

- Every block has its order and its content: its words, the look of each run, its paragraph, its cells. A block that no edit names has the same XML as before.
- The comments, notes, tracked changes, fields, styles, sections, headers, footers, watermark and properties are what the edits left. So are the definitions of styles and lists, one by one. Every other part has its bytes.
- Every picture, chart, embedded file, note, comment and end of a section is still in the block that held it, except where an edit is there to delete it. A content control is still around its block, and around every block that took the place of one in it.
- The fields, form fields, equations, bookmarks and content controls in the text of a block are still there, unless other text took the place of the block. When a row or a column of a table was deleted, that holds for each cell that is left.
- The workbook of an edited chart has the numbers that the chart shows, and still has its other sheets, formulas and data.
- No reference leads to a part that is not there, unless it did before.

For a workbook:

- Every sheet has its order, its name and its cells, each with the value, the formula and the format that the edits left. A cell that only had to be calculated again has the value of the engine.
- The merged cells, links, notes, comments with their answers, tables, pivot tables, filters, rules, sizes, names and settings of each sheet are what the edits left, at the places to which they moved.
- The formulas are right, in cells, names, rules, tables, charts and sparklines, and so are the places of notes. For this the library reads the XML of both files itself, and works out from your file where each reference has to lead. It uses neither GenOffice's code for reading files nor the one that moves references, so a fault in those is found.
- The headings of a table are the names of its columns, and a chart stores the values that its cells show. That holds for what an edit changed. What did not fit before is left as it was.
- Every picture, chart, shape, sparkline, note and comment of your file is still there, except where an edit deleted its place. So is every other part of the file, and pictures and other parts that are not XML have the same bytes.
- No reference leads to a part that is not there, unless it did before.

For a PDF:

- The new file is locked when yours was, opens with the same password, and not without it when yours did not. After `setProtection` it opens with the new one, and limits what you asked for.
- A signed file begins with every byte of yours, and has the same signatures.
- Every page has its size, its text, letter by letter at its place, its links, its comments and drawings, and as many pictures, except for what the edits name. Only the comments that an edit names are changed, new or gone.
- A page whose text or pictures an edit changes is drawn before and after, and both drawings are the same outside of the old and the new text or picture.
- The new text is on the page, inside its edges, in the place of the old one, and with its spaces. A new comment, drawing, picture or stamp is on the page as well, at its place.
- Each field that an edit fills in, adds, moves or removes is as the edit says, in what `read` gives for the new file. So are the bookmarks and the attached files that an edit names.
- All other fields with their values, the bookmarks, the attached files, the properties, what the file permits with your password, and whether it has accessibility tags and a form of the older kind XFA are the same. Tags that a page has lost are in `lost`.
- When pages were added, taken out, turned or sorted, each page of the new file is compared in this way with the one that it comes from, in either file. Every field, bookmark and attached file of both files that belongs there is there, and each page has its label.
- After `setPageSize`, every page has the new size, or had it before, and says what it did. After `mergePages` and `splitPages`, every sheet has the text of its pages, and the parts of a page together show all of it.
- After `redact`, a page with an area has the same letters at the same places outside of the areas, and looks the same there. No letter is left in an area. Everything else in this list is the same, except for what `changes` names and for the words that became `■■■`.

If any of this is not so, the answer is `failed` with the step `check`, and no file comes back.

The check does not see:

- **How a slide looks.** Text that no longer fits its box, or an element over another one, is not found.
- **What an edit lost of the rest of an element.** The text that `setText` replaces is meant to go. Formatting that GenOffice does not keep when it writes an element or a chart again goes without a report.
- **Whether PowerPoint opens the file.** It is GenOffice that reads it again.
- **Comments in the newer form with replies.** GenOffice does not read them, so `read` does not give them. The part that holds them stays as it is.
- **What was wrong in your file before.**
- **In a PDF, a text that the new one covers.** Both are there, and nobody can read them.
- **In a PDF, small things of a page whose text changes**: a line or a dot of a few pixels in a picture of the page that is 1,000 pixels long, and what a layer shows that is switched off.
- **In a PDF, parts that `read` does not give**, such as scripts, layers and the settings of a viewer. They are written as they were and not compared. [`mergePages` and `splitPages`](#change-the-pages-the-size-or-the-password-of-a-pdf) leave them out, and `lost` names them. `redact` cleans them of the removed words.
- **In a PDF, how comments, drawings, stamps and fields look**, such as their color, comments that are hidden, and the content of an attached file. Of that file, the name, the size and the description are compared.
- **In a PDF, a watermark, a header or a footer over the text of the page.** The letters under it are compared, and whether a person can still read them is not.
- **In a PDF, where a new comment, drawing or link is.** A stamp, a seal, a field and a picture are looked for at their place, the others by their kind and words.
- **In a workbook, the values that a chart stores for a name, for a range that goes on to the end of the sheet, or for cells of another file.** Programs read them again when they open the file. The reference itself is compared.
- **In a workbook, what a sort, `find_replace` or `convert_to_values` makes of a formula.** It is taken as GenOffice wrote it. The result is calculated again.
- **In a workbook, a look, a size or a setting that GenOffice reads wrong in both files.** Only GenOffice reads those.
- **In a workbook, whether a result is right.** The engine works it out, and no other program checks it.
- **In a workbook, the content of a part that is none of these**, such as the theme or the properties of the file. It is only looked for.
- **In a document, some of what an edited block loses.** GenOffice writes the block again. These go without a report: a bookmark in a paragraph that is replaced, a space of 0 before a paragraph where the style has another (`setParagraphFormat` with `spaceBefore: 0` is checked), a width that is less than a pixel off, the text that a merged cell hides under it after a row or a column came or went, the words that a bookmark covers, how the words of a cross-reference look, and settings for right-to-left scripts on words without such letters.
- **How a paragraph with the number of a caption looks.** GenOffice reads such a paragraph as one piece. Its words and its field are compared, and the look of its runs is not.
- **How large a watermark picture without `scale` is.** GenOffice fits it to the page when it saves.
- **The empty paragraph behind a table that has become the last block.** The editor adds it, and Word needs it.

`replace_blocks` puts all new blocks into the content control that all replaced blocks were in. When only some of them were in it, new blocks behind it are not in it. A control for plain text, a date, a picture, a check box or a choice from a list holds one paragraph, so several blocks in the place of that are `failed`. A block that is inserted behind the last one in a control is behind the control.

After `accept_changes` or `reject_changes`, a table that lost rows or cells and a paragraph that was joined with another cannot be followed. An edit in the same list that points at one of them is `unsupported`, and so is `accept_changes` or `reject_changes` itself when an earlier edit named a row, a column or a cell of such a table, or changed a paragraph that is joined to the one before it. Make the later edit in the next call. The other blocks can be edited in the same list.

Some correct edits are `failed` as well, and your file is untouched. Make the second edit in the next call:

- `splitTableCell`, and then the deletion of the row or the column with what the cell held
- `delete_comment`, `resolve_comment`, `delete_note` or `edit_note` for a comment or a note whose paragraph an earlier edit of the list deleted
- the header or the footer of the last section together with the one of another section or of another `view`, in a document that had none
- `accept_changes` or `reject_changes` that takes away a paragraph with a content control around it: delete the paragraph with `deleteBlocks`
- `replace_blocks` that puts several blocks in the place of one that `wrap_content_control` wrapped before it

GenOffice still loses some things in rare documents. The answer is then `failed`, and your file is untouched:

- a content control that holds only a table, when other blocks take the place of it
- a content control directly inside another one, when both hold only the paragraph that is replaced
- a content control that holds only a picture, when text takes the place of it: the picture stays, and the text would be beside the control
- fields, form fields and content controls in the cells of a table, when anything in the table changes
- a content control in a line of text, when its words are replaced or a field goes in beside it
- a content control, when `accept_changes` or `reject_changes` joins its paragraph with another
- a picture in a table whose tracked deletion is rejected: GenOffice leaves the deletion in the file
- new words in a cell that holds another table, and the look of a table without borders inside a cell

## The process

Each call starts one process and ends it before the answer arrives, also after a crash. The process cannot write files, use the network, start threads or start other programs, and it can read only the folder of this package. It does not inherit your environment variables.

```js
await edit({ source, edits }, { timeMs: 10_000, memoryMb: 512 })
```

| Limit      | Default | What is measured                                                                                                                                              |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timeMs`   | 60,000  | From the start of the process to its answer                                                                                                                   |
| `memoryMb` | 2,048   | The resident memory of the process, including what is outside the JavaScript heap. Checked ten times a second, so a fast rise can pass the limit for a moment |

A file that reaches a limit is `tooLarge`, and `limit` says which. A file whose text cannot fit is `tooLarge` before a process starts. A file with a password is unlocked in the process first, and then has the same limits. That is told from its list of parts: an edit needs at least ten bytes of memory for each byte in the XML of the sheets, shared texts, slides or the document, and reading needs four. Most files need far more, so one that passes can still reach the limit.

Your own program keeps the limits, so they are late while it is busy with something else. It also holds the file and the answer in its own memory, which `memoryMb` does not count. An answer can be much larger than its file, though not larger than `memoryMb`.

### How large a file can be

What an edit takes depends on the number of cells, paragraphs and slides more than on the size of the file. These are the middle values of five runs, with the check of the new file, for one cell, paragraph or title that is changed. They were measured on a Mac with an M1 Pro processor, at a load of 4 to 10 on its eight cores.

| File                                         | One thing changed       | Appended to itself      |
| -------------------------------------------- | ----------------------- | ----------------------- |
| Excel, 50,000 cells, 0.4 to 0.5 MB           | 2 to 3 s, 400 to 490 MB | 2 to 3 s, 400 to 460 MB |
| Excel, 200,000 cells, 1.5 to 2.1 MB          | 5 to 7 s, 620 to 750 MB | 5 to 8 s, 750 to 850 MB |
| Excel, 1,480,000 numbers, 10.9 MB            | 31 s, 1.8 GB            | 38 s, 2.8 GB            |
| Word, 100 paragraphs                         | 0.7 s, 270 MB           | 0.8 s, 270 MB           |
| Word, 3,000 paragraphs                       | 1.4 s, 370 MB           | 2.0 s, 480 MB           |
| Word, 10,000 paragraphs                      | 3.1 s, 610 MB           | 5.7 s, 950 MB           |
| Word, 300 paragraphs and 20 pictures, 50 MB  | 3.8 s, 790 MB           | 6.8 s, 1.6 GB           |
| PowerPoint, 10 slides                        | 0.6 s, 220 MB           | 0.9 s, 220 MB           |
| PowerPoint, 100 slides                       | 1.8 s, 230 MB           | 5.2 s, 280 MB           |
| PowerPoint, 300 slides                       | 5.1 s, 280 MB           | 19 s, 390 MB            |
| PowerPoint, 40 slides and 30 pictures, 76 MB | 1.8 s, 680 MB           | 4.1 s, 1.1 GB           |

- **Workbooks of 50,000 cells, documents of 3,000 paragraphs and decks of 100 slides are edited with limits of 512 MB and 10 seconds.** With more to use, Node.js cleans up later, and an inserted row in 50,000 formulas takes 540 MB.
- **Formulas take more than numbers, and an inserted row more than a changed cell.** In 200,000 formulas a row takes 10 seconds, and in 1,480,000 numbers 48 seconds and 3.2 GB.
- **The default limits hold every edit of a workbook of 500,000 cells**, which takes at most 25 seconds and 1.5 GB here. Raise both for a larger workbook.
- **Pictures add 6 to 13 times their size** to what the file takes without them, whatever the edit is. Those of both files count when one is appended.
- **A password adds about a second to an edit and 0.3 seconds to reading**, for the unlocking and the locking. For a large file it adds more: 1.6 seconds and 320 MB to an edit of a document of 50 MB, and 5.4 seconds and 590 MB for one of 150 MB. These are the middle values of three runs.

**A PDF takes about a second for every 100 pages of text to read, and two for an edit**, because the new file is read as well. These are the middle values of three runs. The computer was busier then, at a load of 10 to 22, so the time is that of the processor.

| PDF                                         | Read          | One line corrected | One comment added |
| ------------------------------------------- | ------------- | ------------------ | ----------------- |
| 10 pages of text                            | 0.8 s, 240 MB | 1.2 s, 320 MB      | 1.0 s, 290 MB     |
| 100 pages of text                           | 1.8 s, 280 MB | 2.7 s, 400 MB      | 2.5 s, 410 MB     |
| 1,000 pages of text                         | 9.1 s, 600 MB | 17 s, 910 MB       | 18 s, 890 MB      |
| 20 scanned pages at 200 dots an inch, 26 MB | 0.6 s, 290 MB | 1.1 s, 560 MB      | 0.9 s, 490 MB     |

A watermark, a header and page numbers on every page take 2.6 s and 470 MB for 10 pages, 6.8 s and 600 MB for 100 pages, and 64 s and 1 GB for 1,000 pages. **Pass a higher `timeMs` for that many pages.** For the 20 scanned pages it is 2.8 s and 560 MB. All values of a form with 40 fields are filled in in 0.9 s and 280 MB, and of one with 1,000 fields in 2.5 s and 500 MB.

Changes of the pages take about as much processor time. These are the middle values of three runs, and of one for 1,000 pages, at a load of 20 to 45.

| PDF                     | One page deleted | Another PDF of this size appended |
| ----------------------- | ---------------- | --------------------------------- |
| 10 pages of text        | 1.0 s, 240 MB    | 1.3 s, 300 MB                     |
| 100 pages of text       | 2.7 s, 380 MB    | 4.8 s, 430 MB                     |
| 1,000 pages of text     | 19 s, 700 MB     | 36 s, 1,270 MB                    |
| 20 scanned pages, 26 MB | 0.9 s, 510 MB    | 1.2 s, 630 MB                     |

A scan has no line to correct, so its number is that of a new text. An edit of scans takes about nine times the size of the file on top of 300 MB: 1.2 GB for 100 MB, and 2.8 GB for 300 MB, which needs a higher `memoryMb` than the default.

In a Linux container with two processors, the same edits took up to half as long again and 30 to 120 MB less. `web/scripts/measure-library.mjs` in the repository makes these files and measures them on your own server.

**The package has 17.0 MB, and 54.5 MB when it is installed.** 7.1 MB and 14.0 MB of that came with the edits of PDFs: the fonts for new text, GenOffice's code for PDFs with what it needs, and the module that reads and writes pictures. It asks for no other package.

The call needs the package as installed. A bundler that puts it into one file with your program breaks it.

### Inside a process that is locked down already

A process that cannot start another one does the same work in place:

```js
import { edit } from 'clara-office-files/in-process'

const answer = await edit({ source, edits })
```

`read` and `capabilities` are there as well. The answers are the same, except that **the limits on time and memory are yours to keep**: there is no second argument, and a crash ends your process. Start that process as `edit` does:

```bash
node --permission --allow-fs-read="$PWD/worker.js" \
  --allow-fs-read="$(realpath node_modules/clara-office-files)/*" \
  --max-old-space-size=2048 --max-semi-space-size=8 worker.js
```

`realpath` is for package managers that make the folder a link.

**Word files change the names that your process has.** GenOffice edits a document in the page of a browser, which is made with [jsdom](https://github.com/jsdom/jsdom). The first `edit` or `read` of a Word file, and `capabilities`, puts close to 400 names on `globalThis`, and they stay there: `window`, `document`, `ResizeObserver`, `matchMedia`, `requestAnimationFrame`, `cancelAnimationFrame`, and every name of a browser window that Node.js does not have, such as `Node`, `Element`, `HTMLElement`, `DOMParser` and `getComputedStyle`. The `navigator` of Node.js is replaced. No other name that your process had is changed, and PowerPoint files change none. A library that asks for `window` to find out whether it runs in a browser then takes your program for one. Load such libraries first, or give the work a process of its own. Several files after one another work. The page loads nothing and runs no script.

`--max-old-space-size` limits the JavaScript heap only. Measure the process from outside for the rest. `--max-semi-space-size` saves about 50 MB.

## Licenses

`LICENSE`, `NOTICE`, `MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt` and `RUST-STANDARD-LIBRARY.html` are in the package.
