# Architecture

clara-office runs GenOffice's desktop editors in a browser tab. This document says how, and why it is built this way.

## The desktop application

A GenOffice editor has two halves. The **renderer** is a React page that draws the editor. The **main process** is Node.js code that owns the files: it opens and saves them, keeps the document session, and starts the Rust workbook engine as a child process. The two talk only through Electron IPC, which passes structured clones. A preload script exposes that IPC to the page as a typed API.

## The same halves in a browser

| Desktop                 | Browser                                                 |
| ----------------------- | ------------------------------------------------------- |
| Renderer window         | The page                                                |
| Preload script          | The same script, loaded by the page before the renderer |
| Main process            | The same code in a module Web Worker                    |
| Electron IPC            | `postMessage`, which also passes structured clones      |
| Disk                    | An in-memory tree in the worker                         |
| Workbook engine process | A WebAssembly instance in the worker                    |

GenOffice's sources are not rewritten for this. At build time the bundler resolves `electron` and `node:*` to modules under `web/runtime`, which implement the part the editors use. A few of GenOffice's own modules that a page has to do without are replaced in the same way. Two Word modules are wrapped, so that a file that cannot be read is refused in plain words. Three Excel modules are wrapped, so that an edit which is undone in a large workbook does not leave a result in the place of a formula in the saved file. A fourth one is wrapped, so that the copy of the workbook which GenOffice keeps for a session is deleted when the session ends. GenOffice leaves it on the disk until its next start, and here the disk is the memory of the tab. All of them are listed in `web/vite.config.ts`, and the build fails when it no longer finds one. The worker plays the role of GenOffice's shell: it puts the document on the in-memory disk, creates an editor tab, and queues the document for it.

The engine is the unmodified crate at `apps/sheets/native/xlsx-engine`. `web/engine` wraps its public `protocol::Engine` in three exported functions and compiles it for `wasm32-wasip1`. Its WASI file system is the same in-memory tree that `node:fs` uses, so a path means the same file to both.

## Without the built-in AI

GenOffice's editors have an assistant of their own, which needs a server and an account. The pages do not have it.

GenOffice marks what belongs to the assistant with class names, component names and options, and some of it only by the text it shows. `web/without-built-in-ai.ts` takes what is marked out of the source while it is compiled, together with a group or a separator that would be left empty. The marks of each editor are listed in `web/vite.config.ts`, and the build of an editor fails when one of them is no longer found. The elements are removed and not hidden, because the assistant's panel is the largest single part of a long document's memory, and because GenOffice's own tests take the first visible ribbon button as the sign that the ribbon is ready.

In PowerPoint a key opens the assistant too. The call behind it is taken out, not only the box it opens: while GenOffice believes that the box is open, the wheel does not turn the page. In Excel the panel has a column of its own, so the page also answers GenOffice's question about its settings with the panel switched off.

`web/apps/docs-without-ai.ts` takes the commands of the assistant out of GenOffice's tables before the editor reads them, and the `*-without-ai.ts` files of all three editors change the messages that speak of it. Browser tests walk through every ribbon tab and the right-click menus, in Word also through the spelling dialog and the list of shortcuts, so a button that GenOffice adds there without a mark is noticed.

What an external agent uses stays: the code that reads and changes the open document, and the command that hides a selection from AI. PowerPoint's thesaurus stays as well. It looks words up in a list that comes with the editor.

## The application menu

On the desktop the operating system draws the application menu. GenOffice's main process builds it, and rebuilds it when the document changes the name or the state of an entry. The worker runs the same code. The page asks the worker for the menu when it opens, draws it, and sends back the entry that was chosen, whose own handler then runs in the worker. Cut, Copy, Select All and Full Screen have no handler, because Electron leaves them to the focused window. The page carries them out itself.

- **A page cannot do everything in the menu.** The `web/apps/*-menu.ts` file of each editor lists the commands that are left out, such as those for windows, for the user's folders and for the built-in AI. An Electron role that the page does not know is left out as well, and so is a submenu with nothing in it. A browser test chooses every entry that is left and fails when one has no effect. What the three editors share is in `web/runtime/application-menu.ts`.
- **The editor does not notice that the menu is open.** A native menu takes no focus. The page's menu needs the focus for the keyboard and for screen readers, so it keeps the focus events from the editor until the focus is back. Otherwise the editor would close a header that is being edited.
- **The menu follows the computer.** The page tells the worker whether it runs on a Mac, and GenOffice sees that as the platform. The worker has to know before it loads GenOffice, because the PowerPoint editor takes the size of an inserted picture from the platform while it loads. The name of the worker carries it. GenOffice then asks for the microphone and the emoji panel of a Mac as well. The browser asks for the microphone itself, and in place of the panel the editor shows its own dialog of symbols.
- **The editor gets a key first.** Electron gives the menu only the keys that the page did not use. `web/runtime/menu-keys.ts` waits in the same way until every listener has seen the key, also when one of them stopped it, and then sends it to the worker if the menu has an entry for it. A key whose entry is greyed does nothing, in the browser either. Undo in a text field, such as the search box, stays with the browser, and so do Cut, Copy and Paste. A save key that is held down saves once.
- **A browser keeps some keys.** Cmd or Ctrl with N, T or W, and the keys that change the tab, never reach a page. The menu, the list of shortcuts and Customize Keyboard do not show them.

The build puts the button in front of the first quick action of the ribbon (`web/menu-button.ts`) and stops when GenOffice no longer has that row.

## Saving and opening

The worker hands every file that GenOffice writes into the user's folder to the page, and the page hands it to the browser as a download.

- **One save is one file.** GenOffice saves a workbook in two steps when rows or sheets moved and there are names, tables, pivot tables or slicers to write as well. Both steps write the whole file, and only the second one holds everything. `web/runtime/stub/sheets-save-actions.ts` keeps the files back until GenOffice opens the result again, which it does after the last step that succeeded. When the second step fails, the first file arrives with GenOffice's own message, and the workbook stays open even if it was saved in order to open another file.
- **Opening asks first.** Excel and PowerPoint open a file over the present document without a question, because the desktop keeps a recovery copy. A page has none, so it asks what GenOffice asks when a tab is closed: save, do not save, or cancel. It asks after the file was picked, because a browser opens its file dialog only shortly after a click. PowerPoint's New Presentation opens a browser tab, as it opens a tab on the desktop.
- **The Word editor hears of dropped files in the worker.** On the desktop the shell opens them in a new tab. `web/apps/docs-open.ts` opens the last of them that is a Word file in the place of the present document, after the same question. While one of the page's own dialogs is open, nothing can be dropped.
- **A converted document is not a download yet.** GenOffice converts `.doc`, `.dot`, `.odt` and `.ott` files into a `.docx` file and asks where to put it. Here the copy goes to the in-memory disk without that question, and the first save hands it over. Until then the document counts as unsaved, because no file of the user holds it. A New Window of it does not, as on the desktop. A `.dotx` file opens as New from Template opens it, as an untitled document.
- **Another tab takes its document from the tab that opened it.** GenOffice opens the result of a comparison, and a New Window, in a new tab. The page does the same, and the new page takes the document straight from the first one. `web/runtime/new-tab.ts` keeps it until the editor shows there. A browser blocks a tab that opens too long after a click, which a comparison of long documents can outlast. When the tab is blocked, closed, or does not get as far as showing the editor, the first page says so and offers to open it again, or to download a result. As on the desktop, New Window shows the file as it was last opened or saved, and in the menu a blank document.
- **An export ends with the file.** GenOffice opens an exported file or shows its folder, which a page cannot do. The download takes the place of that, and the message names the file without the folder of the in-memory disk. GenOffice writes the pictures of a Markdown export beside it, one file for each. A browser would hold back the text behind them, so they are left out and the message counts them.
- **A refusal has a reason.** GenOffice shows no message when a conversion fails in a window that it does not know, asks for a password that this port cannot use yet, and names a damaged file by the error of its parser. The page says whether the file is damaged, protected, too large, a Hancom document or of another kind. GenOffice's own limits decide what is too large and what opens read-only. A file for which the browser has not enough memory, or one of several gigabytes, which it cannot read at all, counts as too large too. The present document stays until the other one has been read.
- **Text that is being typed counts.** The PowerPoint editor puts text into the deck when its field loses the focus. The page ends the typing before it opens another file, and asks before it closes with typed text. The notes work the same way.

## What the shell answers

GenOffice's Word editor asks its desktop shell some 130 questions. `web/tests/docs-questions.test.ts` reads them out of GenOffice's sources, loads the page's worker and looks for the answer to each. A question without an answer has to be on its list with a reason, so one that a new version of GenOffice adds is noticed.

- **An address in a document is a stranger's.** On the desktop the shell passes `http`, `https` and `mailto` addresses to the browser and drops the rest. `web/runtime/links.ts` applies the same rule to `window.open` and to the middle mouse button. The new tab gets neither a reference to the page nor its address. No link takes the editor's own tab elsewhere, also not from the copies of the document in the split window and the thumbnails.
- **A right-click without a menu shows none.** The editor has no menu of its own for a document in Read Mode or for a closed header. The desktop shows one there only for selected text and for a picture. The page leaves those two to the browser's menu and suppresses it otherwise. On a link it is always suppressed, because it would open any address.
- **A file from the disk has no address here.** Its path exists only on the in-memory disk, so a link to it would be broken in the saved document. The Word page hides Link to File and the button that picks a file for a hyperlink, does not open Edit Links, and answers that nothing can be pasted as a link. A FILENAME field with the path of the document gets its name alone.
- **A letter key typed in a text field stays there.** On the desktop the menu takes the key for bold, moves the caret into the document, and the next letter replaces the selected paragraph. Here the keys of the commands that format letters do nothing while a text field, such as a comment, has the caret. This is on purpose different from GenOffice.
- **The Zotero tab is always hidden.** GenOffice also shows it for a document that holds Zotero fields. Its buttons talk to a program on the same computer, which a page cannot do. `web/runtime/stub/docs-ribbon.tsx` takes the tab away.

## Commands for agents

GenOffice's shell drives an open Word document for an external agent. Its bridge, `docs-bridge.ts`, runs in the worker unchanged and offers the same commands: read the document or some of its blocks, insert, replace, apply operations such as find and replace, insert a picture, and save. Nothing calls them yet. The entrance for external agents will be designed for all three editors at once.

- **There is one way in.** A command is a message on the page's connection to its worker (`agent` in `web/runtime/protocol.ts`), and the answer comes back on it. Only the page holds that connection. The page listens to no message from a window and opens no channel that another page could join.
- **A save takes a name and no folder.** The file reaches the user as a download, and a page cannot choose where a download goes. A name counts as taken when the tab has opened or saved a file of that name, and then the agent has to ask for `overwrite`. The page does not know what is in the user's folders.
- **A save by an agent can be undone past.** After a save GenOffice reads the file back into the editor. When a block reads back with other attributes than it was made with, as text and pictures from an agent do, it empties the undo history. For a save by an agent the worker gives the answer with which GenOffice leaves the document as it is and unsaved. So the user can still undo everything, and the page still asks before it closes. A save by the user works as on the desktop, and may end the history.
- **The user can go on typing.** GenOffice refuses a change by block number when the user has edited the document since the agent last read it. Two cases are left in which the desktop loses text. An inserted picture takes the selection, so the next letter replaces the picture. `web/runtime/stub/docs-ai-scope-guard.ts` leaves the caret where it was. And text typed in a text box, a header or a table inside a table reaches the document only when the caret leaves it. GenOffice's AutoSave waits while the user types in most of these. While the caret is in one, or a character is being composed, the page refuses an agent's `replace_blocks`, `apply_ops` and `save_document` with that reason.
- **A picture has to come with its data.** The page makes no request to another site, so an agent that names a web address is told to send the picture itself.
- **Hidden text stays hidden.** An agent reads through the same code that puts a placeholder in the place of text the user hides from AI.

## Printing

GenOffice's print dialog lays the document out as sheets, one for each page of the editor, and Electron prints those. The page prints the same sheets with the print dialog of the browser. `web/apps/docs-print.ts` gives each sheet a CSS page of its own size, so a document whose sections differ in size keeps every size. A browser leaves out shading and highlights unless the user asks for them, so the sheets say that their colours belong to the document. The desktop turns a landscape sheet onto portrait paper instead, because a printer job there has one paper.

A browser lays a page out again to print it, and rounds the height of a line to the pixels of the paper. On a screen of high density the editor rounds to finer pixels, so in a long document the lines would move against the edges of the pages and be cut there. Electron can print a zoomed page at the inverse scale. A page cannot choose the scale of the print, so `docs-print.css` zooms the inside of each sheet to the pixels of the screen and scales it back.

The dialog of the browser asks for the printer, the copies and the sides, so GenOffice's own fields for them are hidden. A browser does not tell a page whether the user printed or cancelled, and the dialog closes in both cases. The page cannot write a PDF file, so Convert to PDF opens the print dialog too. The browser's own Print entry does not go through these sheets.

The Excel and PowerPoint editors write their pages as a separate HTML document, which GenOffice prints from a hidden window. `web/runtime/print.ts` prints the same document from a hidden frame. The document is GenOffice's in each case and holds the paper size of every page. Export PDF prints straight away. For PowerPoint it uses the document that GenOffice makes for a PDF file, in which text can be selected and links work. The Print dialog of PowerPoint prints the slides as pictures, as on the desktop. The browser suggests the title of the page as the name of the PDF, so the page carries the name of the document while its dialog is open.

GenOffice reads the addresses of its fonts out of a style sheet, to put the fonts into that document, and fetches them from the page. The build therefore puts style sheets next to the pages, where an address means the same to both.

GenOffice writes the pictures of slides to a folder, one file for each. Chrome lets a page start one download and holds the others back until the user agrees, so `web/apps/slides-export.ts` puts several pictures into one zip file.

## What the Word page downloads

On the desktop every part of the editor is a file on the disk. Here it is a download, so the build of the Word editor changes three things.

- **One interface language.** GenOffice's tables hold the text of 23 languages, 3.4 MB in the page alone. `web/split-interface-text.ts` moves each language to a file of its own. The page and its worker load the chosen one, next to English, which is shown where a translation is missing, and Chinese, which defines the keys. The tables are listed in `web/vite.config.ts`. The language is fixed when the page loads. When its file does not arrive, the interface is in English.
- **Chinese characters only for text that has them.** GenOffice falls back to two Chinese fonts of 2.1 and 2.8 MB for much more than Chinese: for signs such as ※ and 「」, for wide quotation marks, and, because their declarations claim every character, for Hangul that they do not contain. `web/chinese-fonts-on-demand.ts` splits each declaration in two. GenOffice's file is asked for Chinese characters only, and a copy without them, 130 or 180 KB, for the rest. The copy is made from the same font, so both draw what the whole font would. GenOffice also measures these fonts each time it opens a document, to see whether they are installed. The build puts the answer in the place of the measurement.
- **No converter for Hancom documents.** It is 12 MB, and this port does not open those documents.

The build stops when GenOffice no longer has what these steps change.

## Spelling

GenOffice asks Chromium's spelling checker about each word and expects the answer at once. A page has no such call, so the Word page brings Hunspell as WebAssembly, with a dictionary for English and one for Korean.

- **A worker reads the dictionaries, and the page answers.** Reading takes about half a second. `web/runtime/spell.worker.ts` does it and hands its whole WebAssembly memory to the page, which puts it into a module of its own. From then on the page answers without waiting. Each language has a worker and a module of its own, so English, whose dictionary is much smaller, does not wait for Korean. The marks, the menu, the dialog and automatic correction are GenOffice's.
- **The script of a word chooses the dictionary.** A word in Hangul goes to the Korean one, a word in Latin letters to the English one. A word of another script, of two scripts, or with a digit in front is not checked. GenOffice's **Language** menu switches each one off, and the browser's storage keeps the choice.
- **Hangul is GenOffice's one changed line.** `spell-walk.ts` leaves out the scripts that are written without spaces, and Hangul with them. The changed line lets a word through that begins with Hangul, unless a digit stands in front of it. Every word reaches the checker through that file, so nothing under `web/` could bring the Korean ones back.
- **Korean nouns are written together.** The dictionary has the words for secret, keeping and duty, and not the single word that a contract makes of them. A word that the dictionary does not know passes when it consists of known nouns of two syllables or more and ends in a known word that begins with one. Whether a word is a noun is asked of the dictionary too: only a noun takes the object particle. In statutes, encyclopedia articles and government news this lowers the share of marked words from about 14% to 5%, and it hides two of 113 mistakes that the dictionary alone finds. A short list of contract terms is in `web/runtime/spell-image.ts`.
- **A compound gets suggestions too.** The dictionary has none for it, so the part that is right stays and the dictionary is asked about the other one.
- **The Korean dictionary stays apart.** Its license is the GPL-3.0, so a build ships it unchanged, only compressed, in files of its own, and `THIRD-PARTY-NOTICES.txt` names the license and the source. The contract terms are ours. The worker appends them in memory.

## Why not a rewritten bridge

The other way to do this is to write a browser backend that answers the preload API directly. It gives a smaller bundle and full control over every call. It also means writing the behaviour of the main process a second time, tens of thousands of lines of it, and following every upstream change by hand.

GenOffice changes daily. Running its main process as it is means that a new release is a git merge, and that saving and session handling behave as they do on the desktop because they are the same code. The price is that the runtime has to keep up when GenOffice starts using another Electron or Node.js API.

## The command line

GenOffice has a command line that shares the editors' code: Word files go through the Word editor's document model on jsdom, workbooks through the engine and the save plan, presentations through the same operations. `web/cli` builds it into one npm package for Node.js.

- **The sources stay as they are.** The build gives a few modules a replacement: where files lie, how the engine starts, and stubs for the application, the web and Hancom documents. `web/cli/commands.ts` lists the commands and options that remain. `web/cli/text.mjs` puts our name into string literals and guides and changes sentences that would promise something that is left out, together with one lookup of the AI settings that goes with them. The build stops when GenOffice no longer has a sentence that is listed there.
- **The engine is the same WebAssembly file, in a process of its own**, as on the desktop. An engine that dies, or runs out of memory, is reported by the command that waited for it. It reads and writes the disk directly, and keeps its temporary files in memory, so nothing of a workbook is left behind when a command is interrupted. The engine knows POSIX paths only. On Windows `web/cli/windows-paths.ts` renames each path on its way in, so `C:\a\b.xlsx` is `/C:/a/b.xlsx` inside the engine, and back when the engine opens a file or names one.
- **The MCP server is GenOffice's, over standard input and output.** `web/cli/mcp-tools.ts` names the 23 tools that are offered. The rest of GenOffice's 36 need the web, the desktop application or an editor that is not part of this port. GenOffice handles overlapping calls at the same time, and of two changes to one file the later one wins. Here a call waits for the one before it. GenOffice's deck tools can refuse after they wrote a file of the deck; here the files are put back.
- **There is no network code.** The build replaces Node's network modules and undici with an empty one, and the command refuses `fetch` and removes `WebSocket` when it starts.

## Consequences

- **Our code stays in `web/`.** A GenOffice file is patched only when the runtime cannot solve the problem. Patches are listed in `web/upstream.json`, and CI checks the list.
- **A panic ends a WebAssembly instance.** The desktop engine catches panics while it recalculates a workbook. WebAssembly has no unwinding, so requests that name a file instead of a session run in an instance of their own, and a panic costs that one request.
- **There are no threads.** The engine indexes a worksheet when it is first read instead of in the background. This also means the host page needs no cross-origin isolation headers.
- **A page cannot block on the worker.** Electron's `sendSync` returns `undefined`.
- **The disk is the memory of the tab.** The engine keeps the cells of an open workbook in temporary files, 86 MB for a workbook of 1.5 million cells, and a save unpacks the sheet that changed. A deleted file gives its memory back at once (`web/runtime/fs-tree.ts`). A garbage collection would come late, because these bytes are outside the heap that it watches. The `buffer` package converts UTF-8 through arrays with an element for each character, so `web/runtime/node/buffer.ts` puts the browser's own conversion in its place.
- **The disk lives as long as the tab.** The page hands every file saved to `/work` to the user. The copy of each opened file that GenOffice's Word editor keeps on the desktop is not made, because it would only take memory. The Word editor makes no recovery copies either: they would be lost with the tab, and GenOffice saves a document that has no file yet instead of copying it, which here would hand the user a file they did not save. The recovery copies of the other editors stay on the in-memory disk and are lost with it, so the page asks before it closes with unsaved changes.
- **A page cannot read a font file.** GenOffice sets the height of a line from the measurements in the file of an installed font. `web/apps/docs-font-metrics.ts` takes them from text it lays out in a hidden frame, which needs no permission. Whether a font is East Asian, which makes its lines higher, comes from GenOffice's own table, or from the letters the font has. Listing the installed fonts does need permission, so the page asks when the user opens the font list or a dialog that lists fonts, and not when a document opens.
- **Slides are laid out in the worker, which has no page to measure in.** GenOffice's main process looks through the font folders, picks a file for each name, and adds up the widths of its letters. Here `web/apps/slides-fonts.ts` puts a small file into that folder for each installed font, with only its name and weight in it, and answers for the rest by measuring on an `OffscreenCanvas`. So GenOffice's own rules still decide which font stands for which name. A font measured this way has no outlines, so an equation is drawn with the font that comes with GenOffice. A font that has every character is listed behind each measured one, and its width tells that the font has no such letter. GenOffice misses or cannot read some fonts of macOS and draws others for them. The worker does the same, from a list, because the lines would break elsewhere otherwise.
- **Some fonts have a name that the browser does not know.** Chrome on a Mac draws the Korean name of Apple SD Gothic Neo in Times New Roman, for example. Once the user lets the page list the fonts, `web/apps/local-fonts.ts` reads the names in their files, and all three editors find a font by any of them. It keeps the names in the browser's storage, because reading every font of a Mac takes two seconds. Without the permission it does nothing.
- **The page makes no network request** other than for its own static files. Its content security policy enforces that for the page. The policy does not reach the worker, so `web/runtime/network.ts` refuses other addresses there. The main process's code for the built-in AI and accounts is partly replaced by stubs, and what is left of it cannot reach a server.
