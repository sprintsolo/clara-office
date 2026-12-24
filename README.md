# clara-office

**English** · [한국어](README.ko.md)

clara-office is a web port of [GenOffice](https://github.com/genspark-ai/genoffice), the open-source office suite by Genspark (Mainfunc, Inc.). It is an independent project and is not affiliated with or endorsed by Genspark.

It runs GenOffice's Word, Excel and PowerPoint editors in the browser as static files. There is no server: a document is opened, edited and saved inside the tab, and nothing is sent anywhere.

> **Status: early development.** There is no release yet. The table below lists only what has been verified.

|                         | Word        | Excel       | PowerPoint  |
| ----------------------- | ----------- | ----------- | ----------- |
| Opens in the browser    | not started | yes         | yes         |
| Edit one place and save | not started | yes         | yes         |
| Embedding API           | not started | not started | not started |
| Agent control           | not started | not started | not started |

## How it works

GenOffice is a desktop application: a window that draws the editor, and a main process that owns the files. clara-office keeps both and changes what is underneath. The main process runs unmodified in a Web Worker, and a small runtime stands in for Electron and Node.js. The Excel engine, written in Rust, is compiled to WebAssembly. [docs/architecture.md](docs/architecture.md) explains the design and the reasons for it.

Files are saved the way GenOffice saves them. Only what you edited is rewritten; the other parts of the file are copied byte for byte.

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

`web/dist` then holds the static files, and the preview serves them at `http://localhost:5180/sheets.html` and `/slides.html`.

## Not included

- PDF, Markdown and HTML editing, and Hancom (`.hwp`) documents. GenOffice has these; this port does not cover them.
- Real-time co-editing.
- GenOffice's built-in AI panel, account sign-in, usage statistics, updater and font downloads. They are turned off.

## Relationship to GenOffice

The document engines and the editors are GenOffice's work. This repository continues its git history, follows its releases by merging them, and keeps its own code in [`web/`](web/). [MODIFICATIONS.md](MODIFICATIONS.md) states what was changed. If you want the desktop application, or its AI features, use [GenOffice](https://github.com/genspark-ai/genoffice).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE), the same as GenOffice. [NOTICE](NOTICE) carries the attributions.
