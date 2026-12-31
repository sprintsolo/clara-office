# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org). Each release names the GenOffice version it is based on. A breaking change comes with the steps to migrate.

## [Unreleased]

### Added

- PDF editor. `pdf.html` opens, edits and saves PDF files in the browser: comments, highlights, drawings, shapes, stamps, form fields and their values, new text and corrections of text. A save adds the changes behind the bytes of the file, and writes a file with a password anew. The README lists what does not work yet.
- PDF editor: a PDF with a password is opened, edited and saved, and stays locked with the same passwords and permissions. So is a page that is extracted from it. The owner sets, changes and removes the passwords. Who may print it prints it. A PDF whose owner forbids changes can only be read, and `Enter Owner Password…` in the File menu opens it for changes. A password that is too long for a PDF is refused.
- PDF editor: a smaller copy, the pages as pictures, several pages on a sheet and a page cut into several include unsaved edits. Sheets show the comments and form fields. New files made from a PDF with a password keep it. Pictures have none, so the person is asked first. Two PDFs are compared page by page, also when one of them or both have a password. An application gets the pictures of all pages in one call of `onSave`.
- Korean in a PDF. Text that you add with `Edit > Insert text`, lines that you correct and values of form fields are saved with a font inside the file, so that other programs show the same letters. The font has all 11,172 modern syllables, the symbols of KS X 1001 and its common Chinese characters. The page downloads it (2 MB) when the first Korean letter needs it.
- PDF editor: pictures are added, replaced, moved, resized, turned, flipped, cropped, made transparent and deleted. A half transparent picture keeps its color, and a picture that the page clips takes its frame along. A picture that is already turned, clipped or half transparent is saved as the screen shows it. Drawn, typed and loaded signatures and seals stay in the browser, or with the application that keeps what a person sets up, until the person removes them or makes ten newer ones. Headers, footers, page numbers, watermarks and typed signatures are drawn with Korean letters on every computer. A new title, author, subject or list of keywords also goes into the XMP metadata of a file that names it there, because other programs read that first. A removed attachment leaves the file, unless a signature covers it.
- PDF editor: a person sees who signed a PDF and whether it was changed since, and signs one with a `.p12` or `.pfx` file, with a visible signature or none. The signed copy becomes the open document. The certificate and its password stay in the page. Whether a signer is trusted is decided by the root certificates that Mozilla trusts for e-mail.
- Embedding: `editor: 'pdf'` puts the PDF editor on a page of an application. The version of the contract stays 1. `mode: 'viewing'` keeps the document as it is, and pages that were imported, replaced, cropped or resized count as unsaved until a save. The person has no AutoSave switch there, `showHideFromAi` and `measurementUnit` do nothing, and it has no commands for agents yet. [The guide](docs/embedding.md#what-is-different-in-the-pdf-editor) says more.
- `clara-office-files` reads PDFs: text, comments, links and form fields with their places, bookmarks, attachments, properties and what the file permits. With the new field `find`, `read` also gives the places of the texts that you look for. A page that is a scan says that it has no text. [The README](web/library/files/README.md#read-a-pdf) describes it.
- `clara-office-files` edits PDFs. It replaces and adds text, marks text, adds comments, answers, links, shapes and drawings, changes and deletes comments, and sets the title, author, subject and keywords. Korean text needs no font on the server. The new file is opened again and compared with the first one. When an edit would harm something else on a page, the answer is `failed`, and tags for screen readers that are gone are named in the new field `lost`. The package is 6.4 MB larger for that. [The README](web/library/files/README.md#correct-a-pdf) describes it.
- `clara-office-files` fills in the form of a PDF, also in Korean, and adds, moves and removes its fields. A value that is no option of a field, too long, or no date where the field takes one is `failed`, and a form of the older kind XFA is `unsupported`. A sum that a script would work out again is named in `lost`, with `what: 'calculation'`. [The README](web/library/files/README.md#fill-in-a-form) describes it.
- `clara-office-files` adds, replaces, moves, turns and deletes the pictures of a PDF, adds stamps and seals, puts a header, a footer, page numbers and a watermark on every page, sets the bookmarks, and adds and removes attached files. `read` gives the places of the pictures. The package is 0.4 MB larger for all of this.
- An edited PDF that had a password has the same passwords, permissions and lock. When its owner forbids changes, an edit is `locked` with the new value `password: 'owner'`. A PDF that somebody signed gets the new status `signed` and is not changed. A program that lists every status needs both.
- `clara-office-render` makes pictures of the pages of a PDF, with comments and form values, and needs no browser for that. `chromium` is now optional in the types. Word, Excel and PowerPoint files still need it. Korean text whose font is not in the PDF is drawn, in all 11,172 modern syllables and with the Chinese characters of KS X 1001. GenOffice's PDFium leaves it empty.
- Both take the password of a PDF, and a PDF with none or a wrong one is `locked`. One that is locked with a certificate is `unsupported`.

### Changed

- A PDF was `unsupported` in both packages. A program that relied on that gets `done` now, with `format: 'pdf'`. In TypeScript, `Format`, `Place` and the answer of `read` have one case more, so a program that took everything but Word and Excel for a deck has to look at `format`.

### Fixed

- `clara-office-render`: on a busy computer, a chart, or the picture that fills a shape, was missing in the PDF and the pictures of an Excel file, and so were rows and columns that only the chart reached. Only `leftOut` said so. GenOffice waits a few seconds for the charts and pictures of a sheet and then prints without them. It now waits until they are drawn. When the time limit comes first, the answer is `tooLarge` with `limit: 'time'`.
- `clara-office-render`: the charts and pictures of the sheet that was open when an Excel file was saved were missing, unless it was the first one shown.
- `clara-office-render`: on a busy computer, the PDF of a Word file could be `done` with fewer pages than the document has, and its pictures could be `failed`.

## [0.3.0] - 2026-12-31

Based on GenOffice v0.15.893 and the commits after it, up to `192c0e55`.

### Added

- Embedding: with the setting `showAutoSave: false` an application takes the AutoSave switch away. AutoSave is then off, whatever `autoSave` says and whatever the person chose before.
- Embedding: with the setting `showHideFromAi: false` an application takes the menu entry that hides the selection from AI away. The marks that a file has stay in it. An application whose agent reads the file in its own way does not keep to these marks.
- `clara-office-files` and `clara-office-render` open Word and Excel files that have a password. `read`, `edit` and `render` take it as `password` beside `source`, and the file that `edit` returns has the same password. A PDF or a picture has none. A file whose password is missing or wrong gets the new status `locked`, with `password: 'missing'` or `'wrong'`. Before, it was `unsupported`. A program that lists every status needs this one, too. [The guide](docs/library.md#a-file-that-has-a-password) says how it is used and which files are still refused.

### Changed

- Embedding: a `.ppt`, `.odp` or `.otp` file that opens with `mode: 'viewing'` opens without the question about converting it.
- Embedding: a `.ppt`, `.odp` or `.otp` file counts as unsaved from its first edit on, and no longer as soon as it is open. `onUnsavedChange`, the question before the page closes and AutoSave go by that. A save by the person before an edit still hands over the `.pptx` file.

### Fixed

- Excel editor: a sheet with the data bars that Excel makes by default is saved after rows or columns were inserted or deleted, and after that was undone. GenOffice refuses to save it. A row or a column that comes or goes also leaves the other rules of the sheet as they are in the file. Before, it deleted a rule for dates, and the formula of a rule could point at the wrong cell. Editing the rules of a sheet with such data bars is still refused when you save, and the editor says so. That now holds for other cells of a data bar, too. Before, the bar was saved without the half that newer versions of Excel read.
- A presentation counts as unsaved when the person takes back an edit that was stored already, also while the application is still storing it. It counted as stored, so AutoSave and the question before the page closes left the older file behind.
- Embedding: when the application switches AutoSave off, Word starts no AutoSave after a slow one, and Excel and PowerPoint stop one that has not begun to write.
- `leftOut` of `clara-office-render` names every picture of a deck or a workbook that is damaged, missing in the file or not drawn by GenOffice, with its slide, layout, master, theme or cells. Before, it named only pictures that the file links to, also those that the deck hides. What it says for these is now "picture that is linked from another place or can not be drawn", as for Word files.
- Word editor: Enter in the last paragraph of a section, or a paste of several paragraphs into it, leaves both parts in the section. GenOffice ends the section with the first part, and the rest gets the page setup of the next one. A new line that Enter makes there can still be typed into after a save.
- Word editor: a paragraph that Enter or a paste splits stays in its content control. GenOffice saves two controls with one id, or the second half behind the control. In a control for plain text, a date or a choice, which may have only one paragraph, Enter puts a line break where the text may have several lines, as in Word, and does nothing elsewhere.
- Word editor: a document can be saved after undo brings back a paragraph of a content control that the last save left out. In GenOffice that save fails.
- Documents: when several paragraphs take the place of one in a content control, all of them are in the control, also with headings, lists and tables among them. The ones after the first were behind the control when it was the last or the only paragraph there, and `clara-office-files` answered `done`. It now answers `failed` when a new paragraph would not be in the control, or when the control holds one paragraph only, as one for plain text does.
- A formula of the file that names a table, such as `=SUM(Stock[Count])`, shows and saves the new result after an edit. GenOffice keeps the old one. This holds for the data rows, a column or some columns of a table as an argument of functions such as `SUM`, `SUMIFS` and `VLOOKUP`, and for `Stock[@Count]`. Every other formula with a table keeps the result of the file, because Univer does not read it as Excel does, or that has not been shown. The [README](README.md#not-working-yet) says which are calculated. A formula with a table also finds the right cells after columns were added or deleted on the left of the table, after its last rows were deleted together with those below, after the table got another size, and after its sheet was copied. And it can name a table with `_` or `.`, such as `Sales_2026[Count]`. In GenOffice that is `#NAME?` when you type it.
- A table that got another size, a totals row or no header row, or that was made here, is saved where it is after rows or columns were added or deleted. GenOffice saves it where it was before, so its formulas mean other cells in the saved file. And it does not save a table that got a totals row, when that table has the filter of its sheet and rows or columns moved after that. A heading typed into such a table is saved in its cell and as the name of its column. GenOffice writes the old name over it, or leaves the old name in the table, for which Excel repairs the file.

## [0.2.0] - 2026-12-30

Based on GenOffice v0.15.893 and the commits after it, up to `192c0e55`.

### Added

- Decks that GenOffice reads or saves wrongly: a deck with a group without properties opens, an edit in a table row with an empty cell goes into the right cell, a style for a whole table reaches every cell, and a link in a table cell or a run that is turned into a field, such as a slide number, is saved.
- Documents that GenOffice saves or changes wrongly: new numbers of a chart that GenOffice made are saved, in the chart and in its workbook, and the pictures and charts of a paragraph stay when an agent or the command line puts text in its place.
- A section of a document, and a content control, stay when the last paragraph of it becomes a heading or a list item, gets another style, or is joined to the paragraph before it. GenOffice drops them, and two sections become one. A new comment has the name of its author when the newest comment was deleted before. New text in a header keeps the picture in its line. New numbers of a chart go into the sheet that it reads. On the command line an edit can follow one that accepts or rejects changes.
- A document looks more like in Word: Latin text keeps its font under a style that names only one for East Asian text, a fixed color of a shape is shown with the changes that the file makes to it, and the alignment in the defaults of the document applies.
- Text with a gradient or a pattern keeps it when new text is typed over it. A new slide joins the section of the slide before it.
- A copy of a slide has comments of its own. A line break typed into a text box is saved as one. All borders of a table without a color have that of the text. New text keeps the shadow, glow and reflection of the text that it is typed over, and text in a table can get them. Text can get a color that the theme had before its colors changed. A new slide does not get into the section of a slide that was deleted before. A comment names its author when PowerPoint wrote more than a name about the person.
- Rows and columns inserted or deleted in a workbook leave the rest of it right. GenOffice damages formulas, names and chart ranges that point at another sheet when the file stores letters as numeric character references, and leaves notes where they were.
- A new heading in a table of a workbook renames its column, also in the formulas that name it, and a chart stores the new values of its cells. GenOffice leaves the old name, for which Excel repairs the file, and the old values, which programs show that do not read the cells.
- Edits of a workbook that GenOffice saves wrongly: a link, a choice list, a note, a chart, a picture, a shape or a sparkline on a sheet with the data bars of Excel 2010 no longer makes a file that Excel cannot read. Page breaks and the formulas that a table keeps for new rows follow inserted and deleted rows and columns. A new filter leaves rows hidden that you hid yourself, or that the filter of another table hides. A sheet is not deleted while a newer chart, a filtered series or a newer rule still shows it. A workbook whose styles leave out a list, as small libraries write it, is calculated.
- A renamed sheet gets its new name in every formula, also in `Sheet1:Sheet3!A1`, in `Sheet1!Total` and in the rules, data validations and sparklines that Excel 2010 brought. A sheet name that looks like a cell stays as it is: GenOffice copies `SUM('Q1'!A:A)` as `SUM('Q2'!A:A)`. Those also follow inserted and deleted rows and columns now. `clara-office sheet links --update` keeps the result of a formula with a name for a number, where it wrote `#NAME?`.
- A formula that uses a defined name is calculated again after an edit. In GenOffice the editor keeps the old result, and the command line keeps it when the name begins with a letter that is not ASCII, like a Korean one. The editor still keeps it where Univer does not read the name as Excel does: a name that Univer refuses, like `Rate`, which is also a function, or `İndirim`; a name that has a definition for one sheet and another elsewhere; one that depends on the cell of the formula; and a range or an expression used as one value, as in `=Cost*Units`.
- TRUE and FALSE are printed as the grid shows them, on paper, in PDFs and in pictures, and are exported to CSV that way. GenOffice writes 1 and 0. A formula with such a result in a large workbook no longer stops the calculation of the other formulas after an edit.
- Two packages for Node.js programs, `clara-office-files` and `clara-office-render`. The first reads and edits PowerPoint, Word and Excel files, and appends a second file of the same kind, which keeps its look. The formulas of an appended workbook follow its sheets when they get other names. In a workbook it calculates every formula that depends on an edit again, and names the ones that it cannot calculate. It hands a workbook out only when its formulas, names, charts, tables and notes are what a calculation of its own expects. The second makes PDFs of PowerPoint, Word and Excel files, and pictures of their pages, with the data bars, icons and sparklines of a workbook. It calculates formulas that were saved without a result, also where the editor shows `#NAME?` for a name like `Rate`, and names the cells that it cannot calculate. Workbooks of 50,000 cells, documents of 3,000 paragraphs and decks of 100 slides are edited within 512 MB and 10 seconds, and a file that is too large is answered as that. [The guide](docs/library.md) shows how to use them.

### Fixed

- Embedding: an entry of `embed-sites.json` that the browser cannot read no longer shuts out the other sites on the list. A web page and an Electron application with a scheme of its own, such as `my-app://app`, can use the same editors.

## [0.1.0] - 2026-12-29

Based on GenOffice v0.15.893 and the commits after it, up to `192c0e55`.

### Added

- Word, Excel and PowerPoint editors that open, edit and save files in the browser. The README lists what does not work yet.
- GenOffice's application menu in the three editors, behind a button in front of the save button. F10 opens it too. Entries that a browser cannot carry out are left out.
- The keyboard shortcuts of that menu, also while the keyboard is set to Korean, except the few that a browser keeps for its own windows and tabs.
- A question about unsaved edits before an editor opens another file over the document.
- The Word editor opens `.doc`, `.dot`, `.dotx`, `.odt` and `.ott` files too, from its menu or dropped on the window, and says why when it cannot open a file. The present document stays open.
- A workbook or a deck dropped on the window opens in the place of the present one, after the question about unsaved edits. A film or a sound file dropped on a slide is inserted.
- Opening a `.ppt`, `.odp` or `.otp` file downloads nothing. The first save gives a `.pptx` file.
- Password-protected `.docx` and `.xlsx` files open with their password and are saved with it. The Word editor sets, changes and removes the password. A document that an agent saves keeps it.
- The Excel and PowerPoint editors say when a file cannot be opened, and why.
- When several documents are dropped, one opens and the page names the others.
- The Word editor opens the result of Compare or Combine Documents, and a New Window, in another browser tab. When the browser blocks the tab, the editor says so, offers to open it again, and offers the result as a file.
- The Word editor exports to HTML and to Markdown. Pictures of a Markdown export are in a folder beside the text.
- The Word editor opens `http`, `https` and `mailto` links in a new tab that cannot reach the page. Other addresses do not open.
- In the Word editor the keys for bold and other letter formats leave the document alone while you type in a comment or another text field.
- The Zotero tab of the Word editor is hidden. The fields of a document are kept.
- The ruler and the dialogs of the Word editor follow the unit chosen in its preferences.
- Keyboard shortcuts, the dictionary, saved templates and themes, AutoText and options are there after the tab was closed, and other open tabs follow a change. In the stand-alone pages Save as Template and saving a theme put the file into the gallery, and offer it as a download too. `Forget My Settings…` in the menu deletes all of it. No document is kept, and neither is what you searched for.
- Printing from the three editors. Each page of a document or a sheet, each slide, handout and notes page becomes one sheet of its own paper size. The print dialog of the browser can save a PDF.
- Export of slides as pictures.
- A command that makes several files downloads one zip file: the pictures of the slides, a Markdown export with pictures, or a mail merge with one document for each record.
- Korean text on slides has the width of its font, and a changed text box keeps the size that GenOffice gives it.
- A font is found by its Korean and by its English name, once you let the browser list your fonts.
- Spelling in the Word editor, in English and Korean, with suggestions, the spelling dialog and your own dictionary. GenOffice checks no Korean. Each language can be switched off.
- A command line that creates, reads, changes and checks Word, Excel and PowerPoint files with Node.js alone.
- One npm package (`clara-office`) with the three editors, the function that embeds them, and the command line, and a demo of static files with invented samples. `npm run package` makes both.
- An MCP server, `clara-office mcp`, with which Claude Code and other agents work on those files.
- Embedding: a page of another site opens a document in an editor, or starts a new one, and receives every saved file. When it says that it could not store a file, the save has failed and the edits stay unsaved. A document that cannot be opened is reported with a reason. `embed-sites.json` lists the sites that may embed an editor. This is version 1 of the contract, described in `docs/embedding.md`.
- Embedding: the application hears when a document has unsaved edits and when it has none any more. It switches between editing and viewing, and the person cannot leave viewing alone. It sets the author of comments and tracked changes, the language, the theme and the unit of measurement, at the start and later, and gives the document another name.
- Embedding: the application can keep what a person sets up, with the option `personal`, so that it follows the person to another computer. With the option `recent` it supplies the list under Open Recent in Word and PowerPoint. Without it that menu is not there.
- Embedding: AutoSave stores the document in the application, which can switch it on and off, and a command that makes several files hands them over together with their names. The stand-alone page has no AutoSave, because every save would be a download.
- Embedding: an agent works on the open document, once the application allows it with the setting `agents`. It reads, changes, takes back its own change and no other, hears what the person has selected, shows them a place, and saves. `agent-tools.js` has the definitions of these commands for an agent or an MCP server, and `web/examples/agent` is an application with one. What the person hides from AI does not reach the agent.
- `Help > Connect an Agent…` in the menu of an editor in its own tab: Claude Code, or another MCP client on the same computer, works on the document in front of you through `clara-office connect`. It is off until you enter a code that works once. A button shows while it is on, also in a slide show and the other views that cover the ribbon. It ends when you switch it off, close the tab or open another document in it. The content security policy of the pages now names `ws://127.0.0.1`.
- Text that is hidden from AI on a slide stays hidden after saving, also where the text had no formatting of its own.
- Copy and paste between the three editors, browser tabs and other applications: formatted text, tables and pictures, and slides and shapes that stay editable. What was copied last is what is pasted. A range of cells becomes a table on a slide. The Paste buttons and menu entries work with the browser's permission and say what to do without it.
- Third-party notices, generated with each build. They cover the npm packages, the Rust crates and standard library, the fonts, and the code and data that GenOffice copied into its sources.
- Project documents, statement of modifications, and continuous integration.
