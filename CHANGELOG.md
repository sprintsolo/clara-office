# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org). Each release names the GenOffice version it is based on. A breaking change comes with the steps to migrate.

## [Unreleased]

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
