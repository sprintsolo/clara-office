# clara-office-render

Makes a PDF of a PowerPoint, Word or Excel file, or pictures of its pages, from a Node.js program. It also makes pictures of the pages of a PDF. You pass the bytes of the file, and for an Office file the path of a Chromium, and get files or a reason why not. Nothing is requested from another computer.

This is a port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). The pages of an Office file are laid out by GenOffice's own editors, in their export for a computer without a screen. It is an independent project and is not affiliated with or endorsed by Genspark.

**This is an early version.**

It needs Node.js 26 or later, on macOS or Linux, and refuses to load on an earlier version. Node.js 26 is the first long-term version that can keep a process off the network. For Word, Excel and PowerPoint files it also needs a Chromium or Chrome that is installed on the computer. The package does not bring or download one. **A PDF needs no browser.**

[Office files from a Node.js program](https://github.com/sprintsolo/clara-office/blob/main/docs/library.md) shows how to use it together with `clara-office-files`, which reads and edits files, and how to run both on a server.

```bash
npm install clara-office-render
```

## Make a PDF

```js
import { readFile, writeFile } from 'node:fs/promises'
import { render } from 'clara-office-render'

const answer = await render(
  { source: await readFile('deck.pptx'), as: 'pdf' },
  { chromium: '/usr/bin/chromium' },
)

if (answer.status === 'done') await writeFile('deck.pdf', answer.files[0].bytes)
else console.error(answer.status, answer.reason)
```

## Make pictures of the pages that changed

`as: { pictures: 'all' }` gives a PNG of every page. A list of places gives only the pages that hold one of them:

```js
const answer = await render(
  { source, as: { pictures: [{ slide: 1 }, { slide: 4, el: 'e_2' }] } },
  { chromium: '/usr/bin/chromium' },
)
if (answer.status === 'done')
  for (const { page, shows, bytes } of answer.files) await writeFile(`page-${page + 1}.png`, bytes)
```

The pictures are drawn from the PDF, at 192 dots per inch. Every place means the file that you pass in this call, and not the one before an edit. After an edit with `clara-office-files`, pass the new file with the places that its answer gives as `after`:

```js
const places = edited.changes.flatMap(({ after }) => after ?? [])
await render({ source: edited.bytes, as: { pictures: places } }, { chromium })
```

| Place                                           | What it means                                                                | The pages you get                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `{ slide }`                                     | A slide, counted from 0, or its identifier such as `s_3`                     | That slide                                                                   |
| `{ slide, el }`, `{ slide, group, el }`         | An element, or one inside a group                                            | The slide it is on                                                           |
| `{ slide, el, row, col }`                       | A cell of a table. With only `row` or only `col`, the row or the column      | The slide it is on                                                           |
| `{ block }`                                     | A paragraph, a table or another block of the document's text, counted from 0 | Every page on which it can be seen                                           |
| `{ block, row }`, `{ block, row, col }`         | A row or a cell of a table                                                   | Every page that has the row                                                  |
| `{ block, col }`                                | A column of a table                                                          | Every page that has the table                                                |
| `{ section }`                                   | A section of a document, counted from 0                                      | Every page that has some of it                                               |
| `{ part: 'word/header1.xml' }`                  | A header or footer                                                           | The pages that show it                                                       |
| `{ part: 'word/footnotes.xml', id }`            | A footnote, or without `id` all. `word/endnotes.xml` are the endnotes        | The page of its number in the text. For an endnote, every page that has some |
| `{ part: 'word/comments.xml', id }`             | A comment, or without `id` all                                               | Every page that has the paragraph it is on                                   |
| `{ part: 'ppt/slideLayouts/slideLayout2.xml' }` | A slide, layout, master, theme, picture, chart or other part of the file     | The slides that use it                                                       |
| `{ sheet: 'Sales' }`                            | A sheet of a workbook, by its name                                           | Every page of that sheet                                                     |
| `{ sheet: 'Sales', range: 'A1:D9' }`            | Cells of a sheet, or one cell such as `B2`                                   | Every page that has one of them                                              |
| `{ part: 'xl/charts/chart1.xml' }`              | A sheet, chart, picture or other part of the file                            | Every page of the sheets that use it                                         |

A place that is not in the file is an answer with `step: 'address'`. So is `{ slide: { created: 'a name' } }`, which has a meaning only inside a list of edits. An `el` in a layout or a master is not looked up.

Rows and columns that a workbook repeats on every page are on every page. A merged cell is on each page that shows a part of it. Cells that are hidden, or outside the print area, give no picture.

A part that no page holds, such as `ppt/presentation.xml`, `docProps/core.xml`, `xl/styles.xml` or a header that is not shown, gives no picture and is listed in `leftOut`. Slides can still depend on such a part: the size of the slides, the table styles and the embedded fonts are kept outside them. So do sheets on the styles and the shared texts of a workbook. Ask for `'all'` when you changed one yourself. For the other parts of a Word file, such as `word/styles.xml`, it is not known which pages they change. The answer is then `unsupported`, and you can ask for `'all'`.

## Draw the pages of a PDF

```js
const answer = await render({ source: await readFile('form.pdf'), as: { pictures: 'all' } })
if (answer.status === 'done')
  for (const { page, bytes } of answer.files) await writeFile(`page-${page + 1}.png`, bytes)
```

- **Pass `{ page }` for the pages that you want**, counted from 0. It is what `read` of `clara-office-files` gives as a place, so a text that it has found can be passed on as it is. The whole page is drawn, also when the place has a `rect`. A form field, a bookmark or an attachment is no place on a page: pass the `place` of one of its `widgets`, or its `target`.
- **Comments, markings and the values of a form are in the picture**, as a viewer shows them. Notes that a viewer opens in a window of their own show their icon only.
- **`as: 'pdf'` is `unsupported`** for a PDF, because you have it already.
- **`substitutedFonts`** lists the fonts that are not in the file, with what was drawn in their place. [Fonts](#fonts) says which text is then missing. `leftOut` names the pages on which it is.
- **A picture inside a PDF that is damaged or missing is not in `leftOut`**, and neither is the rest of a page that breaks off. PDFium does not say what it could not draw.
- **PDFium draws the pages**, the engine that GenOffice's PDF editor uses. It is in the package.

## Print a file that has a password

Pass the password of a Word, Excel or PDF file beside its bytes:

```js
const answer = await render({ source, password, as: 'pdf' }, { chromium: '/usr/bin/chromium' })
if (answer.status === 'locked') console.error(`The password is ${answer.password}.`)
```

**The PDF and the pictures have no password.** Everybody who gets them can read them, so keep them as safe as the file.

When the password does not open the file, the answer is `locked`. Its field `password` is `missing` when the request has none or an empty one, and `wrong` when it has another one. A password for a file that has none changes nothing. The password is in no answer, no error, no file, and no argument or variable of a process.

Of the two passwords that a PDF can have, each one draws it. A PDF that is locked with a certificate has no password and is `unsupported`. One of which only the attached files are locked is drawn without a password. When the lock leaves out the texts of fields and comments, which is rare, the answer is `wrong` for the right password, too.

A presentation with a password is `unsupported`. A locked file does not show what it is, so it is `locked` until you pass its password. A Word or Excel file is `unsupported`, and never `wrong`, when it is locked in a way that GenOffice does not open, such as with RC4 or by the rights management of a company.

## The answers

[The guide](https://github.com/sprintsolo/clara-office/blob/main/docs/library.md#what-each-answer-means) says what each status means and what to do about it. It also shows how to use this package together with `clara-office-files`, which edits files and gives the same five answers, and `signed` for a PDF that somebody signed. Neither package needs the other.

| `status`      | What it carries                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| `done`        | `format`, `files`, `substitutedFonts`, `leftOut`                                                                |
| `unsupported` | `reason`. `edit` is always `null`                                                                               |
| `failed`      | `step`, `reason`, and `places`: the places that are not in the file. `edit` and `earlierEdit` are always `null` |
| `tooLarge`    | `limit`: `size`, `time` or `memory`. `reason`                                                                   |
| `locked`      | `password`: `missing` or `wrong`. `reason`                                                                      |

- **`files`** holds one PDF, or one PNG for each page. `page` is the page of the PDF, counted from 0, and `null` for the PDF itself. `shows` lists the slide, or the blocks, and in a table the rows, or the cells of a sheet, that can be seen in it. For a PDF that is the page itself.
- **`substitutedFonts`** lists each font that the file asks for and that was not drawn, as `wanted`, with the font that was `used` in its place. A font can have more than one replacement, for example for Latin letters and for symbols.
- **`leftOut`** lists what the file has and no page shows, as a `place` and `what` it is: hidden slides, comments, hidden text, pictures that the file only links to or that can not be drawn, and parts that you asked for and no page holds. GenOffice prints the comments and tracked changes of a Word file in the margin, so only comments without a place in the text are listed. The words that GenOffice adds to them, such as "Commented", are in English. The notes for the speaker are never on a slide, and are not listed. A place on a hidden slide gives no picture. For a workbook, see below.

A picture can not be drawn when it is damaged, or missing in the file, or of a kind that GenOffice does not show in that place, such as the filling of letters. For a deck its place is the slide with the element that has the picture, which is the group for a member of one, only the slide for its background, and the layout, master or theme that has the picture as a `part` for one that the slide takes from there. A picture that the author drew over a chart belongs to the chart. What the deck itself hides or does not use is not listed: a hidden element, the background and pictures of a layout or master that a slide covers or turns off, and a picture for a bullet, a fill or a cell that is not there. A picture that is cut off in the middle is drawn as far as its file goes, and is not listed. The list is about all slides, pages or sheets, also when you asked for pictures of some. Only for a PDF it is about the pages that you asked for.

Where the package can not tell whether a picture is missing, it does not list it. That is so for an EMF or WMF that is cut off and shares the headers and footers of a sheet with a picture of another kind, for a picture in a cell that a workbook only links to, and for the content that a workbook holds only for older programs. It is also so in a deck for the filling of the legend of a chart, and for the bullets of vertical text when a layout or master gives only the bullet or only the direction. A deck that is so damaged that its pictures can not be looked up still becomes a PDF, and then no picture of it is listed.

The steps are `open`, `address` (the place is not in the file), `save` and `crash` (the process or the browser ended without an answer). A presentation in which every slide is hidden fails at `save`.

Presentations with a password, `.doc`, `.xls` and `.ppt` files, and files of any other kind are `unsupported`.

`render` throws only for a wrong argument, which includes a path without a program or no path for a file that is not a PDF, and when the process or the Chromium at that path does not start.

## Workbooks

The PDF has every sheet that is not hidden, in the order of the workbook, with the paper, scale, print area and repeated titles that the file has. Formulas are calculated first when the workbook has at most 50,000 cells. A larger one shows the results that are saved in the file, unless the file asks for a new calculation.

Programs such as openpyxl save a formula without its result. GenOffice's editor then shows `#NAME?` for a name that is also a function, such as `Rate`. This package calculates such a formula with the engine that reads the file, and `leftOut` names the cell when that gives no result either. That is so for a name that stands for a number and not for a cell, for an array formula, and in a workbook that counts dates from 1904. A formula that hides the error, such as `IFERROR(A1*Rate,0)`, shows what it gives for an error in these three cases, and is not named.

GenOffice's own export leaves out the data bars, icons and sparklines in the cells. This package adds them. GenOffice's code for the screen draws them, so they are what its editor shows for the same file, also where that differs from Excel. GenOffice's editor still exports without them.

`leftOut` names, with the sheet and the cells:

- hidden sheets, and hidden rows and columns that hold something. A filter hides rows as well
- cells outside the print area, for which only the sheet is given, and sheets that are not hidden and have no page
- comments, and pictures that are placed in a cell
- formatting that GenOffice shows on the screen and does not print: turned and indented text, diagonal borders, raised and lowered text, and letters that look different from the rest of their cell. The text itself is printed. A sheet that runs from right to left is printed from left to right, and is named as well
- results of formulas: a cell that shows `#NAME?` because its formula was saved without a result and could not be calculated. An error that is saved in the file is not named
- charts, pictures, shapes and embedded objects that are on no page
- pictures that the file only links to or that can not be drawn, also one that fills a shape or a part of a chart. For a header or footer only the sheet is given
- data bars, icons and sparklines that GenOffice does not show. It shows the first 200 sparklines of a sheet, none of the icon sets that came with Excel 2010, such as stars, no data bars that are only written in the way of Excel 2010, and no data bars for formulas that have no result in the file and get none from the engine

The name of the file is not known to the package. A header or footer that shows it has "document".

## The process and the browser

A PDF is drawn in one process, which can write no files, use no network and start no other program. The limits below hold for it as well. It is also `tooLarge` with the limit `size` when it, or the picture of one of its pages, needs more than 2,048 MB in PDFium, which can not have more. The rest of this section is about the other files.

Each call starts a process for the work, which starts one browser, and a small process that cleans up when your own program is killed. All have ended when the answer arrives, also after a crash or a limit, and shortly after your program when that is killed. They write only to a temporary folder of their own, which is removed as well. No port is opened: the browser is driven through a pipe, and it gets the pages of the editor from the package through that pipe.

```js
await render(request, { chromium, timeMs: 60_000, memoryMb: 3_072 })
```

| Limit      | Default | What is measured                                                                                                                                                                                 |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `timeMs`   | 120,000 | From the start of the process to its answer                                                                                                                                                      |
| `memoryMb` | 4,096   | The resident memory of every process that the call starts, added up. Memory that they share counts for each of them. Checked four times a second, so a fast rise can pass the limit for a moment |

A file that reaches a limit is `tooLarge`, and `limit` says which. A file of more than 74 MB (77.6 million bytes) is `tooLarge` with the limit `size`, because Chromium does not take it. So is a file whose text cannot fit into `memoryMb`, with the limit `memory`. Both are told before a process starts, or for a file with a password once it is unlocked.

### How large a file can be

These are the middle values of three runs, measured on a Mac with an M1 Pro processor, at a load of 3 to 9 on its eight cores. A picture of one page of a document, or of one slide, takes as long as the PDF, because all pages are drawn first. A picture of one page of a workbook takes less than the PDF.

| File                                        | PDF          |
| ------------------------------------------- | ------------ |
| Word, 100 paragraphs                        | 7 s, 2.1 GB  |
| Word, 1,000 paragraphs                      | 19 s, 2.5 GB |
| Word, 3,000 paragraphs                      | 78 s, 3.8 GB |
| Word, 300 paragraphs and 20 pictures, 50 MB | 12 s, 2.9 GB |
| PowerPoint, 10 slides                       | 6 s, 1.8 GB  |
| PowerPoint, 100 slides                      | 10 s, 2.2 GB |
| PowerPoint, 300 slides                      | 21 s, 2.7 GB |
| Excel, 10,000 cells                         | 10 s, 2.3 GB |
| Excel, 50,000 cells                         | 19 s, 3.4 GB |
| Excel, 200,000 cells                        | 54 s, 4.7 GB |

Most of this is the browser: the memory that its processes share counts for each of them. With the default limits all of them pass but the last one. A slower server needs more time.

| Workbook      | Picture of one page |
| ------------- | ------------------- |
| 10,000 cells  | 5 to 7 s, 2.0 GB    |
| 50,000 cells  | 10 to 13 s, 3.3 GB  |
| 100,000 cells | 17 s, 4.1 GB        |

From 100,000 cells on, a picture reaches the default limit on memory in some runs and is `tooLarge` then. Raise `memoryMb` for such a workbook.

One very large picture does the same: a deck with a picture of 21 megapixels and 60 MB took 4 to 4.8 GB.

A PDF needs far less, because no browser starts. These are the middle values of three runs. The computer was busier then, at a load of 15 to 22, so the time is that of the processor.

| PDF                                         | Pictures of all pages | Picture of one page |
| ------------------------------------------- | --------------------- | ------------------- |
| 10 pages of text                            | 1.0 s, 160 MB         | 0.2 s, 130 MB       |
| 100 pages of text                           | 7.3 s, 280 MB         | 0.2 s, 130 MB       |
| 1,000 pages of text                         | 71 s, 1.3 GB          | 0.2 s, 130 MB       |
| 20 scanned pages at 200 dots an inch, 26 MB | 11 s, 310 MB          | 0.7 s, 200 MB       |

Draw a PDF of many hundred pages in several calls, with some of its pages each. On the busy computer the 1,000 pages took up to 178 seconds in one call, which is more than the default limit.

Chromium's sandbox stays on, and a page can not reach the network: every request that is not for a file of the package is refused, and Chromium is told that no host name exists.

### In a container

Chromium's sandbox does not work for the user `root`. It also needs user namespaces, which Docker's default rules and some Linux distributions keep from an ordinary user. Chromium then does not start, and the error that `render` throws says so. The best way is to run as an ordinary user and to allow the namespaces, for example with the [seccomp profile that Playwright publishes](https://playwright.dev/docs/docker#crawling-and-scraping).

If you decide to run without the sandbox, because the container is the boundary that you trust, give the path of a script that adds the flag:

```sh
#!/bin/sh
exec /usr/bin/chromium --no-sandbox "$@"
```

A file from a stranger that takes over the browser is then held only by the container. The package has no option for this.

## Fonts

The fonts are the ones that are installed on the computer, and the ones in this package. Nothing is downloaded. `fc-list` lists what a Linux server has. The names of the fonts in this package begin with "GenOffice" or end with "GO". GenOffice's desktop application on a Mac also reads the fonts inside Microsoft Office. This package does not, so a presentation can look different there.

The package has a Korean font, "GenOffice Sans KR", that Word files use when theirs is missing. PowerPoint files use a font of the server. A server that prints East Asian text therefore needs a font for it, for example the Debian package `fonts-nanum` or `fonts-noto-cjk`. Without one, the letters are empty boxes, and `substitutedFonts` names a font that has no such letters.

**A PDF is drawn with the fonts in it**, and not with those of the server, so its pictures are the same on every computer. Many PDFs name a font without having it. Latin text is then drawn in a font that looks alike, and Korean text in "Clara Sans KR", which has all 11,172 modern syllables and the Chinese characters of the Korean standard KS X 1001. A page with other letters in such a font is listed in `leftOut` as "text in a font that the file does not have". That is so for a comment, too, whose text the file has no picture of: Korean text in it is not drawn either. For the values of a form and the text of a stamp it is not known.

## Licenses

`LICENSE`, `NOTICE`, `MODIFICATIONS.md`, `THIRD-PARTY-NOTICES.txt` and `RUST-STANDARD-LIBRARY.html` are in the package.
