# Embedding an editor

A page of your application can hold the Word, the Excel and the PowerPoint editor. Your page hands an editor a document, and the editor hands back what the person saves. Nothing is downloaded and no server is involved.

This describes version 1 of the contract. The editors are GenOffice's, ported to the browser; [the README](../README.md) says what works.

## Set up

1. **Put a build on a site.** `web/dist` is a folder of static files. It can be on your application's site or on another one. The server has to send `.wasm` files as `application/wasm`.
2. **Tell the editors who may embed them.** Beside the pages is `embed-sites.json`. List the origin of every site that embeds an editor, with its scheme and without a path:

   ```json
   { "sites": ["https://app.example.com"] }
   ```

   Pages of the editors' own site may always embed them. There are no wildcards, and a default port such as `:443` is left out. A list with a mistake in it allows no other site, and the console of the browser says what is wrong. A new build brings an empty list, so keep yours.

3. **Copy `embed.js`, and `embed.d.ts` for TypeScript, from the build into your application.** They have no dependencies. Take them again when you take a new build.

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
    async onSave({ kind, name, bytes }) {
      if (kind === 'export') return offerToThePerson(name, bytes)
      const stored = await fetch('/files/report.docx', { method: 'PUT', body: bytes })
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

| Option     | Value                                                                                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editor`   | `'word'`, `'excel'` or `'powerpoint'`                                                                                                                                                  |
| `from`     | The address of the folder with the build                                                                                                                                               |
| `document` | `{ name, bytes }` to open a file, or `'new'` for an empty document. `name` needs the extension, because it decides how the file is read. `bytes` is an `ArrayBuffer` or a `Uint8Array` |
| `onSave`   | Called with every file that the editor writes. See below                                                                                                                               |

It returns:

| Member     | Meaning                                                                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `opened`   | A promise. It resolves when the editor shows the document. For a file with a password that is after the person entered it. It rejects with an `EmbedError` |
| `frame`    | The iframe, for your styles. It fills its container                                                                                                        |
| `remove()` | Takes the editor off the page. Edits that were not saved are lost, and `opened` stays pending if it was                                                    |

Which files can be opened:

| Editor     | Extensions                                               |
| ---------- | -------------------------------------------------------- |
| Word       | `.docx`                                                  |
| Excel      | `.xlsx`, `.xlsm`, `.xls`, `.csv`, `.tsv`, `.ods`, `.ots` |
| PowerPoint | `.pptx`, `.ppt`, `.odp`, `.otp`                          |

## Saving

The editor calls `onSave({ kind, name, bytes })` and waits.

- **Stored.** Return, or let the promise resolve, once the file is stored. Only then does the editor say that it saved.
- **Not stored.** Throw, or let the promise reject. The save has failed: the editor shows the message of the error, the document still counts as edited, and the next save sends everything again. Write the message for the person who reads it.
- **Always answer.** The editor waits as long as it takes, and does not save the document again before it has an answer. The person can go on working, and what they change meanwhile stays unsaved. An export can arrive while a document waits.

`kind` is `'document'` for the open document. It is `'export'` for something made from it: a picture, a web page, a template, a `.csv` file of a sheet, the documents of a mail merge, another document that the Organizer changed. **Do not store an export in the document's place.**

`name` can differ from the name you gave, and the editor goes on under the new name:

- With Save As the person chose another name. Decide whether that makes another file on your side. The example above writes over the first one.
- A file of another format is saved in the present one: `.xls`, `.ods`, `.ots` and `.tsv` as `.xlsx`, and `.ppt`, `.odp` and `.otp` as `.pptx`. Store it with the new extension, or it will not open again.
- A new document has a name that the editor chose. Excel asks the person for one at the first save.
- When you refuse a file that has a new name, Excel keeps that name, and the next save offers the workbook under it. Word and PowerPoint keep the old one.

A file that was opened with a password is saved with it, so the bytes stay locked. The password is not handed over.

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

After an error the editor shows the reason and nothing else. An empty document in the place of a damaged one could otherwise be saved over it.

## What is different in an embedded editor

- New, Open, Open Recent, New from Template and New Window are not there, and a document dropped on the window is not opened. Your application decides which document the editor shows.
- Comparing two documents in Word opens the result in a browser tab of its own. That tab is a stand-alone editor: what is saved there is downloaded.
- The interface is in the language of the browser.
- Everything else is as in the stand-alone page.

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
- `embed-sites.json` decides who may hand documents to the editor. It does not keep another site from showing the stand-alone page in a frame. The header `Content-Security-Policy: frame-ancestors https://app.example.com` on the editors' site does that.

## The messages

`embed.js` is the supported way in. This is what it does, for an application that cannot use it. The types are in [`web/embed/embed.ts`](../web/embed/embed.ts).

1. The application loads `docs.html`, `sheets.html` or `slides.html` with `?embed=1` in an iframe.
2. The editor posts `{ type: 'clara-office:hello', version }` to the window around it.
3. The application answers with `{ type: 'clara-office:connect', version, document }` and a `MessagePort`. `document` is `{ name, bytes }`, with `bytes` as an `ArrayBuffer`, or `'new'`. If the editor refuses, it posts `{ type: 'clara-office:refused', code, message }`.
4. Everything else goes through the port:

| From        | Message                                   | Meaning                                                     |
| ----------- | ----------------------------------------- | ----------------------------------------------------------- |
| Editor      | `{ type: 'opened' }`                      | The document is on the screen                               |
| Editor      | `{ type: 'open-failed', code, message }`  | It cannot be opened                                         |
| Editor      | `{ type: 'save', id, kind, name, bytes }` | Store this file and answer with the same `id`               |
| Application | `{ type: 'stored', id }`                  | It is stored                                                |
| Application | `{ type: 'not-stored', id, message }`     | It is not. An empty `message` gets a sentence of the editor |

Ignore a message whose type you do not know.

## Versions

The number of the contract changes only when an application written for the number before would no longer work. New messages, options and error codes can come without a new number. The changelog says how to go from one number to the next.
