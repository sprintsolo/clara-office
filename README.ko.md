# clara-office

[English](README.md) · **한국어**

clara-office는 Genspark(Mainfunc, Inc.)의 오픈소스 오피스 [GenOffice](https://github.com/genspark-ai/genoffice)를 웹용으로 옮긴 프로젝트입니다. 독립 프로젝트이며, Genspark와 제휴하거나 Genspark의 보증을 받지 않았습니다.

GenOffice의 워드 · 엑셀 · 파워포인트 · PDF 편집기를 정적 파일만으로 브라우저에서 돌립니다. 서버가 없습니다. 문서는 탭 안에서 열고, 고치고, 저장하며 어디로도 보내지 않습니다.

<p>
  <img src="web/demo/pictures/word.png" alt="워드 편집기로 연 보고서" width="32%" />
  <img src="web/demo/pictures/excel.png" alt="엑셀 편집기로 연 예산" width="32%" />
  <img src="web/demo/pictures/powerpoint.png" alt="파워포인트 편집기로 연 슬라이드" width="32%" />
</p>

> **라이브 데모:** [sprintsolo.github.io/clara-office](https://sprintsolo.github.io/clara-office/) · **npm:** `npm install clara-office`
>
> 표에는 확인한 것만 적습니다. 없는 기능은 [아직 안 되는 것](#아직-안-되는-것)에 있습니다.

|                             | 워드 | 엑셀 | 파워포인트 | PDF    |
| --------------------------- | ---- | ---- | ---------- | ------ |
| 브라우저에서 열기           | 됨   | 됨   | 됨         | 됨     |
| 한 곳 고쳐 저장             | 됨   | 됨   | 됨         | 됨     |
| 다른 앱에 붙이는 API        | 됨   | 됨   | 됨         | 됨     |
| 에이전트가 파일 고침        | 됨   | 됨   | 됨         | 읽기만 |
| 에이전트가 열린 문서를 고침 | 됨   | 됨   | 됨         | 됨     |

## 빌드하고 써 보기

Git, Node.js 22.12 이상과 npm 10 이상, Rust가 필요합니다. Rust는 [rustup.rs](https://rustup.rs)에 있는 명령으로 설치하고, `cargo` 를 찾을 수 있게 터미널을 새로 여세요. 빌드에 맞는 Rust 버전은 그다음에 알아서 내려받습니다. Linux에서는 C 컴파일러도 있어야 합니다. Debian과 Ubuntu에서는 `build-essential` 패키지입니다.

빌드에는 빈 메모리 약 4GB가 필요하고, 디스크는 Rust와 내려받는 것, 아래의 애플리케이션을 모두 합쳐 7GB가 필요합니다. M4 맥에서 약 5분 걸립니다. macOS와 Linux에서 됩니다. Windows에서는 아직 아무도 해 보지 않았습니다.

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

`npm ci` 가 오래된 패키지와 취약점에 대한 경고를 냅니다. GenOffice의 패키지 목록에서 온 것이고 빌드를 막지 않으니 그대로 두세요.

Chrome에서 `http://localhost:5181` 을 여세요. 데모는 견본 문서 네 개가 든 정적 파일 폴더 `web/demo/dist` 입니다.

`npm run build` 는 편집기를 `web/dist` 에, 명령줄을 `web/cli/dist` 에 만듭니다. 둘을 npm 패키지 하나로 묶으려면 데모를 끄고 다음을 실행하세요.

```bash
npm run package
```

`web/release/clara-office-0.4.1.tgz` 에 네 편집기와 붙이는 함수, 명령줄이 들어 있습니다. 크기는 62MB이고 설치하면 158MB입니다. 그 옆에 편집기만 담은 `.zip` 과 데모를 담은 `.zip` 이 생깁니다. 아무것도 게시하지 않습니다.

## 내 페이지에 붙이기

내 애플리케이션의 페이지에 편집기를 넣을 수 있습니다. 페이지가 문서를 건네고 사용자가 저장한 것을 받으므로, 파일은 애플리케이션이 가집니다. 아래 순서대로 하면 `clara-office` 옆의 `my-page` 폴더에 문서 하나를 열고 다시 저장하는 작은 애플리케이션이 생깁니다.

1. 패키지를 설치하고, 서버가 브라우저에 보내는 자리에 편집기를 복사하고, 열어 볼 문서를 만듭니다.

   ```bash
   cd ../.. # from clara-office/web
   mkdir -p my-page/public/files && cd my-page
   npm init -y
   npm install ../clara-office/web/release/clara-office-0.4.1.tgz
   cp -R node_modules/clara-office/editors public/office
   echo '# My report' > report.md
   npx clara-office create --type docx --from report.md --out public/files/report.docx
   ```

2. 페이지를 씁니다.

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
         if (saved.kind !== 'document') throw new Error('이 페이지는 문서만 저장합니다.')
         const stored = await fetch(address, { method: 'PUT', body: saved.bytes })
         if (!stored.ok) throw new Error('서버가 파일을 받지 않았습니다.')
       },
     })
     await editor.opened
   </script>
   ```

3. 서버를 씁니다. `.wasm` 파일을 `application/wasm` 으로 보내면 어떤 서버든 됩니다.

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

4. `node server.mjs` 를 실행하고 `http://localhost:8080` 을 엽니다. 글을 누르고 무엇이든 친 다음 Cmd+S 나 Ctrl+S 를 누르면 `public/files/report.docx` 에 고친 내용이 들어갑니다. 메뉴는 브라우저의 언어로 나옵니다. `settings: { language: 'ko' }` 로 정할 수도 있습니다.

패키지의 새 버전을 받으면 `public/office` 를 지우고 편집기를 다시 복사하세요.

번들러를 쓰면 `import { embedEditor } from 'clara-office'` 로 가져옵니다. TypeScript 타입이 들어 있습니다.

- **저장.** 편집기는 `onSave` 가 끝난 뒤에만 저장했다고 알립니다. `onSave` 가 오류를 던지면 사용자에게 그 메시지를 보이고, 고친 내용은 저장하지 않은 것으로 남습니다.
- **다른 사이트.** 편집기를 페이지와 다른 사이트에 두어도 됩니다. 편집기 옆의 `embed-sites.json` 에 페이지의 사이트를 `{ "sites": ["https://app.example.com"] }` 처럼 적고, `from` 에 전체 주소를 주세요.
- **그 밖에.** 저장하지 않은 수정이 있는지 듣고, 고치기와 보기를 바꾸고, 자동 저장을 켜고, 사용자의 설정을 맡아 두고, 작성자 이름 · 언어 · 테마 · 단위를 정할 수 있습니다. 선택지 · 이벤트 · 오류는 [docs/embedding.md](docs/embedding.md)(영어)에 모두 있습니다.

## 열린 문서를 에이전트에게 맡기기

애플리케이션의 에이전트가 열린 문서를 읽고, 고치고, 자기가 고친 것을 되돌리고, 사용자가 선택한 것을 알고, 위치를 보여 주고, 저장할 수 있습니다. 사용자는 고친 것을 바로 보고 실행 취소할 수 있습니다. 사용자가 `선택한 부분을 AI에서 숨기기` 로 가린 것은 에이전트에게 가지 않습니다. 엑셀의 예외 두 가지는 [docs/embedding.md](docs/embedding.md#agents)(영어)에 있습니다. PDF 편집기에는 이 메뉴가 없어 에이전트가 PDF 전체를 읽을 수 있습니다.

패키지의 두 부분이 이 일을 합니다. `clara-office/agent-tools` 의 `agentTools` 는 도구를 설명합니다. MCP 서버와 언어 모델 API가 받는 꼴입니다. `editor.runAgentCommand(name, input)` 은 호출 하나를 페이지에서 실행합니다. 에이전트가 페이지 안에서 돌면 이 둘이면 됩니다.

Claude Code처럼 브라우저 밖에 있는 에이전트는 페이지에 닿을 길이 필요합니다. 아래 순서대로 하면 위의 애플리케이션에 MCP 서버가 생깁니다. 서버는 호출을 페이지에 넘기고 답을 돌려줍니다.

1. `my-page` 에서 `npm install @modelcontextprotocol/sdk@1` 을 실행합니다.

2. 페이지의 스크립트 끝에 더합니다.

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

3. MCP 서버를 씁니다.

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

4. `server.mjs` 에 두 줄을 더합니다.

   ```js
   import { serveAgent } from './agent.mjs' // 파일 맨 위
   if (await serveAgent(request, response)) return // "try" 안의 첫 줄
   ```

5. `node server.mjs` 를 다시 실행하고, Chrome에서 `http://localhost:8080` 을 열어 둡니다. 다른 터미널의 같은 `my-page` 폴더에서 Claude Code에 서버를 알려 주고 고쳐 달라고 합니다.

   ```bash
   claude mcp add --transport http my-page http://localhost:8080/mcp
   claude "열린 문서에 짧은 요약을 더하고 저장해 줘."
   ```

   Claude Code는 도구를 쓰기 전에 묻습니다. 물을 수 없는 `claude -p` 에는 `--allowedTools mcp__my-page` 를 더하세요. 고친 것이 페이지에 나타나고, 저장하면 `onSave` 가 불립니다.

페이지를 먼저 연 탭이 닫힐 때까지 연결을 가집니다. `serveAgent` 의 검사가 다른 사이트를 막고, `server.mjs` 의 `127.0.0.1` 이 다른 컴퓨터를 막습니다. 사용자나 에이전트가 누구인지는 묻지 않습니다. 네트워크에 두는 애플리케이션은 둘 다 확인해야 합니다.

[`web/examples/agent`](web/examples/agent) 는 한 페이지의 워드, 엑셀, 파워포인트, PDF 문서에서 같은 일을 합니다. `npm run build` 뒤에 내 파일로 실행할 수 있습니다.

```bash
cd web
node examples/agent/server.mjs ~/report.docx ~/budget.xlsx ~/plan.pptx ~/guide.pdf
```

출력된 주소를 열고, 페이지에서 에이전트를 허용하는 칸에 표시하고, 출력된 `claude mcp add` 명령을 실행하세요. 도구 목록과 에이전트가 할 수 있는 일은 [docs/embedding.md](docs/embedding.md#agents)(영어)에 있습니다.

### 애플리케이션 없이

데모처럼 편집기를 탭에서 바로 쓸 때는 애플리케이션 없이도 됩니다. ☰ 메뉴에서 `도움말 > 에이전트 연결…` 을 고르고, 같은 컴퓨터의 Claude Code 가 준 코드를 넣으세요. 그 전에는 연결이 꺼져 있습니다. 켜져 있는 동안에는 어느 보기에서나 표시가 보이고, 직접 끄거나, 탭을 닫거나, 그 탭에서 다른 문서를 열면 끝납니다. 페이지는 이 컴퓨터의 프로그램 하나와만 통신합니다. 에이전트가 읽은 내용은 에이전트가 쓰는 서비스로 보내질 수 있습니다. 준비하는 방법은 [web/cli/README.md](web/cli/README.md#work-on-the-documents-that-are-open-in-the-browser)(영어)에 있습니다.

## 명령줄

`clara-office` 명령은 브라우저 없이 `.docx` · `.xlsx` · `.pptx` 파일을 읽고, 고치고, 검사합니다. 편집기와 같은 코드를 씁니다. PDF의 글을 읽고, PDF를 이 세 가지 파일이나 Markdown으로 바꿉니다. Node.js 22.12 이상만 있으면 됩니다. 네트워크 요청은 하지 않으며, `clara-office connect` 만 이 컴퓨터 안에서 브라우저의 편집기와 통신합니다. GenOffice의 명령줄에서 데스크톱 앱이나 웹이 필요한 부분을 뺀 것입니다.

```bash
clara-office docs read report.docx --json
clara-office sheet apply budget.xlsx --cells cells.json --out budget-2.xlsx
clara-office help
```

npm 패키지에 들어 있습니다. `npm install --global clara-office` 로 명령을 설치합니다(또는 `web` 에서 `npm run package` 를 한 뒤 `npm install --global ./release/clara-office-0.4.1.tgz`). 자세한 것은 [web/cli/README.md](web/cli/README.md)(영어)에 있습니다.

에이전트도 쓸 수 있습니다. `clara-office mcp` 는 Claude Code 같은 MCP 클라이언트에 이 컴퓨터의 파일을 읽고 고치는 도구 23개를 줍니다:

```bash
claude mcp add clara-office -e CLARA_OFFICE_ALLOWED_ROOTS="$PWD" -- clara-office mcp
```

저장된 파일을 통째로 읽으므로, 열린 페이지의 에이전트에게는 `선택한 부분을 AI에서 숨기기` 로 가려지는 내용도 읽습니다.

## Node.js 프로그램에서 쓰기

직접 만든 프로그램에서 파일을 다루는 패키지가 둘 더 있습니다. `clara-office-files` 는 워드 · 엑셀 · PPT · PDF 파일을 읽고 고칩니다. 한 파일 뒤에 같은 종류의 다른 파일을 붙이기도 합니다. `clara-office-render` 는 파일을 PDF로 만들고, 파일과 PDF의 쪽을 그림으로 만듭니다. 사람이나 브라우저 창 없이 돌아갑니다. 둘 다 macOS나 Linux에서 Node.js 26 이상이 필요합니다.

```bash
npm install clara-office-files clara-office-render
```

필요한 것만 설치해도 됩니다. 사용법은 [가이드](docs/library.md)(영어)에 있습니다.

## 지원하는 브라우저

컴퓨터의 Chrome과 Edge입니다. 시험은 macOS의 Chrome과 Linux의 Chromium에서 돌립니다. Edge는 엔진이 같습니다. PDF 편집기의 명령은 Edge 159에서도 해 보았고, 동작과 저장한 파일이 Chrome과 같았습니다. 다른 편집기는 Edge에서 따로 시험하지 않았습니다.

Firefox와 Safari는 지원하지 않습니다. Firefox 153과 Safari의 엔진인 WebKit 26.5에서 확인한 것은 이렇습니다.

- 워드(Linux에서 한 번): 둘 다 문서를 열고 고치고 저장했습니다. 거기 WebKit에서는 새 문서가 열리지 않았지만, macOS의 WebKit에서는 열렸습니다.
- PDF(macOS에서 한 번): Firefox에서는 메모, 그리기, 양식, 글, 그림, 쪽 편집, 마스킹, 찾기, 저장이 Chrome과 같이 되었고, 인쇄도 브라우저의 인쇄 창 앞까지 같았습니다. WebKit에서도 같은 것이 되었습니다. 다만 첨부 파일 목록에 크기만 나오고 이름이 안 보일 때가 있습니다. 글자 인식은 둘 다 되었습니다. 한 쪽에 WebKit은 Chrome처럼 5초쯤, Firefox는 1분 넘게 걸렸습니다.
- 엑셀과 파워포인트는 거기서 해 보지 않았습니다.

## 속도와 메모리

칸마다 앞이 브라우저, 뒤가 GenOffice 데스크톱 앱입니다.

| 문서                        | 열기        | 저장          | 메모리        |
| --------------------------- | ----------- | ------------- | ------------- |
| 워드, 글 113쪽              | 2.0 / 4.0초 | 0.17 / 0.06초 | 780 / 885MB   |
| 엑셀, 20만 칸과 수식 1만 개 | 0.9 / 0.2초 | 0.66 / 0.69초 | 1,035 / 914MB |
| 엑셀, 10MB, 148만 칸        | 2.2 / 0.8초 | 3.1 / 2.8초   | 1,143 / 992MB |
| 파워포인트, 슬라이드 100장  | 1.0 / 1.2초 | 0.09 / 0.08초 | 386 / 467MB   |
| 파워포인트, 사진 60장, 42MB | 0.9 / 1.0초 | 0.36 / 0.59초 | 537 / 622MB   |
| PDF, 글 1,000쪽, 10MB       | 0.7 / 0.6초 | 0.66 / 0.13초 | 570 / 580MB   |
| PDF, 사진 100장, 113MB      | 1.6 / 0.4초 | 2.0 / 0.10초  | 1,091 / 534MB |

프로세서가 M4이고 메모리가 16GB인 맥의 Chrome 159에서 창 크기를 같게 하고 GenOffice v0.15.893과 함께 두세 번 잰 값의 중앙값입니다. 메모리는 탭의 값이고, 데스크톱은 창과 메인 프로세스를 더한 값입니다. PDF는 저장한 뒤의 값입니다. 처음 열 때 워드는 5.1MB, 엑셀은 9.6MB, 파워포인트는 5.7MB, PDF는 1.8MB를 내려받습니다(서버가 파일을 압축해 보낼 때). PDF에서 처음 찾거나 처음 글이나 그림을 고칠 때는 2.8MB를 더 내려받습니다. 워드 · 엑셀 · 파워포인트를 다시 재는 방법은 [CONTRIBUTING.md](CONTRIBUTING.md#the-page-beside-the-desktop-application)(영어)에 있습니다.

## 아직 안 되는 것

- 다른 형식의 파일로 워드 페이지를 시작하기. 주소는 `.docx` 로 끝나야 합니다. 편집기 안에서는 「열기」 나 창에 끌어 놓기로 `.doc` · `.dot` · `.dotx` · `.odt` · `.ott` 도 엽니다.
- 암호가 없는 통합 문서에 암호 걸기, 암호가 걸린 프레젠테이션 · `.doc` · `.xls` · 오픈도큐먼트 파일 열기. GenOffice도 하지 못합니다.
- PDF 파일로 바로 내보내기, 그리고 엑셀 인쇄 창에서 프린터 · 매수 · 한 부씩 인쇄 · 양면 인쇄를 고르기. 두 명령 모두 브라우저의 인쇄 창을 열며, 프린터 설정과 PDF 저장은 거기서 합니다.
- 프레젠테이션 슬라이드를 디스크의 선택한 폴더로 그림 내보내기(`파일 > 내보내기 > 이미지`). 브라우저는 모든 슬라이드 그림을 하나의 ZIP 파일로 내려받습니다.
- 표를 이름으로 가리키는 수식을 모두 다시 계산하기. 고친 뒤에 다시 계산하는 것은 표의 데이터 행(`Stock`, `Stock[#Data]`), 열 하나(`Stock[Count]`), 나란한 열(`Stock[[Count]:[Price]]`)이 범위를 받는 함수의 인수 하나를 통째로 차지하는 수식입니다. `SUM`, `AVERAGE`, `COUNTIF`, `SUMIFS`, `SUMPRODUCT`, `MATCH`, `VLOOKUP`, `XLOOKUP` 같은 함수가 그렇습니다. 수식과 같은 행의 셀(`Stock[@Count]`)도 계산합니다. 표를 쓴 다른 수식은 모두 파일에 있던 결과를 그대로 보여 주고 그대로 저장합니다. `Stock[#Totals]`, `=Stock[Count]*2`, `INDEX(Stock[Count],2)` 가 그렇고, 이름에 `(` · `#` · 쉼표 같은 기호가 든 열이나, 파일에 머리글 행이 없는 표를 쓴 수식도 그렇습니다. 너무 커서 전부 불러오지 못하는 통합 문서에서는 표를 쓴 수식이 모두 결과를 그대로 둡니다.
- 방금 복사한 시트의 새 결과를 바로 저장하기. 복사한 뒤 처음 저장할 때 새 시트의 수식은 파일에 있던 결과로 저장됩니다. 표를 쓰지 않은 수식도 그렇습니다. 그다음 저장부터 새 결과가 들어갑니다.
- 통합 문서의 표에서 요약 행을 켜거나 그 행의 글자 · 수식을 바꾼 뒤 저장하기. Microsoft Excel에서 열면 복구하겠느냐고 묻습니다([#17](https://github.com/sprintsolo/clara-office/issues/17)). GenOffice도 같습니다.
- 엑셀의 외부 웹 쿼리 연결 새로 고침(`데이터 > 쿼리 및 연결`). 페이지는 다른 사이트에 요청하지 않습니다.
- 엑셀과 파워포인트의 화면 캡처(`삽입 > 화면 캡처`)에서 운영체제 창 목록을 나열하기. 브라우저는 자체 화면 공유 권한 창을 씁니다.
- 워드 문서의 쪽을 그림으로 내보내기. GenOffice는 문서를 PDF로 만든 뒤 그 쪽을 그림으로 그립니다. 브라우저는 인쇄 창에서 만든 PDF도, 화면을 찍은 그림도 페이지에 주지 않습니다.
- 워드 문서를 다른 파일에 연결하기. 그림, 다른 문서의 글, 하이퍼링크의 대상 파일, 연결하여 붙여넣기(`편집 > 연결…`)가 모두 해당합니다. 고르는 자리는 숨기거나 흐리게 두었습니다. 내용을 넣는 것은 됩니다.
- 열린 문서를 디스크에서 옮기거나(`파일 > 옮기기`) 이름 바꾸기(`파일 > 이름 바꾸기`), `최근 문서`에서 파일을 다시 열기. 웹 페이지는 디스크의 파일을 다시 열 수 없으므로, 편집기를 넣은 앱이 목록을 줄 때만 이 메뉴가 있습니다.
- 데스크톱 편집기 창을 정렬하거나 합치기, 최소화, 창 전환(`모두 정렬`, `모든 창 합치기`, `탭 전환`, `최소화`, `닫기`) 및 데스크톱 `설정` 창. 새 창은 새 브라우저 탭으로 열리며, 브라우저가 먼저 가져가는 단축키(`Cmd/Ctrl+N`, `W`, `T`)는 브라우저 동작을 따릅니다.
- 워드 문서 안에 포함된 HTML 조각(`altChunk`) 보이기. 화면에는 그리지 않으며 저장할 때 파일 안에 그대로 남깁니다.
- Zotero. 문서에 든 필드는 그대로 남고 탭은 숨깁니다.
- 워드에서 저장한 템플릿의 첫 쪽 그림을 갤러리에 보이기.
- 프레젠테이션 안의 그림 중 PNG와 JPEG 외의 형식(EMF, WMF, TIFF 등)을 압축하거나 변환하기. PNG와 JPEG 그림은 브라우저에서 압축됩니다.
- 단독 페이지의 자동 저장. 저장할 때마다 파일을 내려받게 되기 때문입니다. 다른 앱에 넣은 편집기에서는 그 앱에 저장합니다. PDF 편집기에는 켜고 끄는 자리가 없어 앱이 정합니다.
- 복구용 사본은 탭을 닫으면 사라지고, 워드와 PDF 편집기는 사본을 만들지 않습니다. 저장하지 않은 수정이 있으면 닫기 전에 물어봅니다.

- PDF에 넣거나 고치는 글에 컴퓨터의 글꼴 쓰기. 페이지는 글꼴 파일을 읽지 못합니다. 고친 줄의 글자가 문서의 글꼴에 모두 있으면 그 글꼴로 둡니다. 없는 글자가 있으면 새 글자나 줄 전체가 다른 글꼴이 됩니다. 영문은 Arial · Times New Roman · Courier New · Calibri · Cambria와 폭이 같은 글꼴이나 그 가운데 가까운 것으로, 한글은 Clara Sans KR로 넣습니다. Clara Sans KR은 보통 굵기의 고딕이라, 명조나 굵은 한글 줄을 고치면 고딕이 되고 보통 굵기로 바뀔 수 있습니다. 영문과 한글을 섞어 새로 넣은 글은 둘 다 Clara Sans KR이 됩니다.
- PDF에 Clara Sans KR에 없는 글자 넣기. 이모지, 태국 글자, 옛한글, 그리고 한국 표준(KS X 1001) 밖의 한자가 그렇습니다. 표준 안의 4,888자 가운데서도 셋(U+9699, 호환용 글자 U+F95F와 U+F9AA)은 없습니다. 편집기가 알리고 넣지 않습니다.
- Adobe LiveCycle이 만드는 XFA 양식의 XFA 데이터 지키기. 편집기는 양식을 열 때 이를 알리고, 나머지 칸은 저장합니다. 쪽이 XFA 데이터로만 만들어지는 양식에서는 쪽을 더하거나 지우거나 옮기거나 추출하지 않고, 다른 파일에 넣지도 않습니다.
- PDF 양식의 합계를 다시 계산하기. 편집기는 양식의 스크립트를 돌리지 않습니다. 그래서 다른 칸을 고쳐도 스크립트가 계산하던 합계는 예전 값으로 남습니다. 합계를 확인하고, 고칠 수 있는 칸이면 새 값을 넣으십시오. 히브리 · 아랍 글자로 된 값은 저장되지만, 그리는 일은 파일을 다음에 여는 프로그램이 합니다.
- PDF의 쪽을 더하거나 지우거나 옮기거나 추출하거나 나누거나 합칠 때, 처음 파일에만 맞는 것을 지키기. 디지털 서명은 빠지며 편집기가 저장하기 전에 알립니다. 없어진 쪽으로 가던 링크는 아무 데도 가지 않습니다. 다른 파일에 넣는 파일의 접근성 태그, 스크립트, 인쇄용 색 프로필은 빠집니다. 편집기는 지키지 못한 것을 말합니다.
- PDF를 새로 쓸 때 디지털 서명을 지키기. 암호를 걸거나 바꾸거나 없앨 때와, 암호가 걸린 PDF를 고쳐 저장할 때도 서명이 빠지며 편집기가 알립니다. 크기를 줄인 사본에는 서명이 없습니다. 저장하지 않은 편집은 사본을 만들기 전에 열린 문서에 들어갑니다. 그 편집이 서명을 빠지게 하는 것이면, 사본 만들기를 취소해도 열린 문서에서 서명이 빠집니다.
- PDF를 보통으로 저장해서 예전 내용을 파일에서 없애기. 저장은 대개 파일 뒤에 바뀐 것을 덧붙입니다. 그래서 고치기 전의 글이나 지운 주석을 다른 프로그램이 파일의 앞부분에서 읽을 수 있습니다. 글과 그림을 완전히 없애는 일은 `영역 마스킹`이 합니다. 뺀 첨부 파일의 내용은 다음 저장 때 없어지지만, 디지털 서명이 남는 파일에서는 없어지지 않습니다. 서명이 그 내용까지 보증하므로 서명이 있는 동안 파일에 남고, 편집기는 이를 알리지 않습니다.
- PDF에서 표시하지 않은 곳의 같은 낱말까지 마스킹하기. `마스킹 적용`은 표시한 영역만 마스킹하고, 같은 낱말이 아직 있는 페이지를 알려 줍니다. 표시한 영역 밖의 그림과 스캔 속 글자는 보지 못합니다. 스캔까지 보게 하려면 `텍스트 인식`을 하고 저장한 다음 마스킹하십시오. 스캔에서 `민감한 정보 찾기`는 낱말을 통째로 표시하므로, 번호에 띄어 쓰지 않고 붙은 글자도 함께 표시됩니다. 돌아가거나 기울어진 글과 같은 글 위에 겹쳐 놓인 글은 몇 건인지 알려 주고 사람에게 맡깁니다. 그 낱말이 든 첨부 파일은 빠집니다. 그림처럼 안을 읽을 수 없는 첨부 파일이 있으면 아무것도 마스킹하지 않고 그 파일의 이름을 말합니다. 그 파일을 먼저 PDF에서 빼십시오. 디지털 서명은 빠집니다.
- PDF에 쪽 배경 넣기, 넓이 재기, 책갈피를 다른 자리로 옮기기, 일부 쪽에만 머리글 · 바닥글 · 쪽 번호 · 워터마크 넣기. GenOffice에도 없습니다. 머리글 · 바닥글 · 쪽 번호 · 워터마크는 모든 쪽에 들어가고, 베이츠 번호는 쪽 범위를 정할 수 있습니다. 파일에 이미 있는 글 상자, 꺾은선, 첨부 파일이 달린 주석은 보이고 그대로 남지만 고르거나 고치거나 지울 수 없습니다. 지운 책갈피와 뺀 첨부 파일은 실행 취소로 돌아오지 않습니다. 이름이 같은 파일을 둘 첨부하면 하나를 뺄 때까지 PDF가 저장되지 않습니다. PDF가 돌려서 보여 주는 쪽에 똑바로 놓인 그림은 뒤집거나 투명도를 바꾸면 90° 돌아갑니다.
- RSA가 아닌 열쇠의 인증서로 PDF에 서명하기. GenOffice도 같고, 편집기가 그 까닭을 말합니다. AES-256으로 잠근 새 방식의 `.p12` · `.pfx` 파일은 암호에 한글이 있으면 맞는 암호도 틀렸다고 나옵니다. 영문과 숫자로 된 암호로 다시 내보내십시오.
- PDF의 서명 가운데 일부는 「확인할 수 없음」으로 보입니다. 시각 도장, RSA-PSS, Ed25519와 옛 방식인 `adbe.x509.rsa_sha1` · `adbe.pkcs7.sha1`이 그렇습니다. 인증서가 폐지되었는지는 GenOffice처럼 확인하지 않습니다. SHA-1과 1024비트 RSA 열쇠는 유효한 것으로 봅니다. 서명자를 믿을 수 있는지는 Mozilla가 전자우편용으로 믿는 루트 인증서 목록으로 정하고, PDF 안에 그 루트 인증서까지 들어 있어야 합니다. 여러 나라와 회사의 인증서는 이 루트 아래에 있지 않습니다. 그럴 때 편집기는 내용은 그대로이고 서명자는 믿을 수 없다고 말합니다.
- PDF를 변환할 때 페이지가 너비를 잴 수 없는 글꼴(Georgia, Verdana 등)의 줄을 데스크톱과 똑같이 맞추기. Word · HTML · Markdown으로 바꿀 때 GenOffice는 줄이 그 글꼴로 다 들어가지 않으면 글자를 줄입니다. 페이지는 Arial · Helvetica · Times New Roman · Courier New · Calibri · Cambria의 너비만 알고, 다른 글꼴의 라틴 문자 줄은 원래 크기로 둡니다.
- 스캔한 쪽에서 `텍스트 인식`은 한글, 영어, 숫자를 읽습니다. 한자와 일본어, ㎡ ㈜ ₩ 같은 기호는 알림 없이 빠지거나 다르게 읽힙니다. 손글씨는 제대로 읽지 못합니다. PDF를 변환할 때도 스캔한 쪽을 같은 방법으로 읽습니다. 사진이거나, 읽지 않기로 했거나, 읽지 못한 쪽은 그림으로 남고, Excel에서는 그렇다고 알리는 행이 됩니다. 거의 흰색이 아닌 색종이도 그림으로 남습니다. 읽은 쪽은 글과 표로만 바뀌고, 그 쪽에 있던 사진은 새 파일에 들어가지 않습니다. 이 둘과 Excel 파일에 그림이 들어가지 않는 것은 GenOffice와 같습니다.
- PDF 편집기의 인쇄 창에서 프린터 · 매수 · 한 부씩 인쇄 · 양면 인쇄를 고르기. 브라우저의 인쇄 창이 묻습니다. 한 면만 찍는 프린터로도 양면을 찍을 수 있습니다. 책자에는 `수동 양면 인쇄` 가 있고, 다른 쪽은 홀수 쪽을 찍은 뒤 짝수 쪽을 찍습니다. 크기가 다른 쪽은 첫 쪽의 종이에 맞추고, 가로 쪽은 돌려서 세로 종이에 찍습니다. GenOffice가 시스템의 인쇄 창으로 찍을 때와 같습니다.
- PDF의 `페이지 자르기`와 `페이지 분할`은 쪽의 나머지 부분을 가릴 뿐 지우지 않습니다. 자르거나 나눈 쪽마다 원래 쪽의 글과 그림이 모두 들어 있어 다른 프로그램에서 볼 수 있습니다. 내용을 없애는 데 쓰지 마십시오. 그 일은 `영역 마스킹`이 합니다.
- PDF의 `페이지 모아찍기`는 GenOffice가 인쇄할 때처럼 주석과 양식 칸을 쪽에 그려 넣습니다. 그 뒤로는 쪽의 일부라서 주석을 열거나 칸을 채울 수 없습니다. 인쇄하지 않게 해 둔 주석과 칸은 빠집니다. `페이지 모아찍기`와 `페이지 분할`로 만든 파일에는 GenOffice처럼 책갈피가 없고, 나눈 쪽의 양식 칸은 프로그램에 따라 채울 수 없습니다. 숨겨진 레이어가 있는 쪽은 모아찍기와 분할을 하지 않습니다.
- 소유자 비밀번호 없이 PDF의 인쇄나 복사를 막기. 그러면 파일을 여는 사람이 누구나 제한을 풀 수 있어, 편집기가 여는 암호와 다른 소유자 비밀번호를 넣으라고 합니다. 보이지 않는 글자처럼 다시 칠 수 없는 글자가 든 암호도 받지 않습니다.
- PDF 소유자가 정한 제한을 모두 지키게 하기. 편집기는 수정과 인쇄의 제한을 지키고, 복사를 금지한 PDF를 변환하거나 그림으로 만들기 전에 소유자 비밀번호를 묻습니다. 그런 PDF에서도 글은 복사할 수 있습니다. 소유자가 주석이나 양식 입력만 금지한 PDF에서는 주석을 달고 칸을 채울 수 있습니다. 수정은 금지하고 주석이나 양식 입력을 허락한 PDF에서는 소유자 비밀번호를 넣기 전까지 주석과 양식도 쓸 수 없습니다.
- PDF 편집기의 몇 가지 안내를 영어와 한국어 밖의 언어로 보이기. 서명할 수 없는 까닭 같은 안내가 그렇고, 이때는 영어로 나옵니다.
- 암호가 걸린 PDF를 한 장에 한 쪽씩 차례로 찍는 것 말고 다르게 인쇄하기. 소책자, 포스터, 한 장에 여러 쪽, 다른 종이가 그렇습니다. GenOffice가 이때 암호 없이 파일을 읽기 때문이고, 인쇄 창이 그렇게 말합니다. 암호가 걸린 다른 PDF는 열린 PDF에 넣을 수 없고, 편집기가 그 암호를 먼저 지우라고 합니다. 주석, 양식, 글과 그림 고치기, 쪽을 바꾸는 모든 일, 나누기와 합치기, 마스킹, `페이지 모아찍기`, `페이지 분할`, 파일 크기 줄이기, 비교, 보통 인쇄는 됩니다. 저장한 파일과 새로 만든 PDF는 암호를 그대로 지닙니다. 쪽을 내보낸 그림에는 암호가 없으므로 만들기 전에 묻습니다. 암호가 걸린 PDF의 작은 사본은 암호가 없을 때만큼 작아지지 않아, 이미 작은 파일이라고 나올 수 있습니다. 옛 방식으로 잠갔고 암호에 `é` 같은 글자가 있는 파일과, 드물게 첨부 파일만 잠갔거나 부분마다 다르게 잠근 파일은 볼 수만 있습니다. 암호가 걸린 PDF에는 GenOffice처럼 서명할 수 없고 편집기가 그렇게 말합니다.

## 넣지 않은 것

- 마크다운 · HTML 편집과 한글(`.hwp`) 문서. GenOffice에는 있지만 이 프로젝트의 범위가 아닙니다.
- 실시간 동시 편집.
- GenOffice의 내장 AI(AI 교정 · 문법 검사 · 동의어 · 번역 포함), 로그인, 사용 통계, 업데이트, 글꼴 내려받기. 페이지와 워커가 다른 사이트에 닿지 않으므로 여기서는 동작하지 않습니다.
- 운영체제가 보관하는 인증서로 서명하기. GenOffice는 이것을 운영체제의 프로그램으로 하는데, 페이지는 그런 프로그램을 실행하지 못합니다. 페이지에서는 인증서 파일(`.p12` · `.pfx`)로 서명합니다.
- GenOffice 자체에도 없는 기능: OLE 개체 삽입, 온라인 그림, 받아쓰기, 워드 화면 캡처.

## 동작 방식

GenOffice는 데스크톱 앱입니다. 편집기를 그리는 창과, 파일을 다루는 메인 프로세스로 나뉩니다. clara-office는 둘을 그대로 두고 그 아래만 바꿉니다. 메인 프로세스를 고치지 않은 채 Web Worker에서 돌리고, Electron과 Node.js 자리는 작은 런타임이 대신합니다. Rust로 쓴 엑셀 엔진은 WebAssembly로 컴파일합니다. 설계와 이유는 [docs/architecture.md](docs/architecture.md)(영어)에 있습니다.

저장 방식은 GenOffice와 같습니다. 문단 하나나 셀 하나, 슬라이드 하나를 고치면 그것과 그 서식이 든 부분만 다시 쓰고, 나머지 부분은 바이트까지 그대로 복사합니다. 워드 문서에는 데스크톱의 GenOffice처럼 저장한 시각과 횟수도 적습니다.

## 워드의 맞춤법 검사

워드 편집기는 틀린 영어와 한국어 낱말에 밑줄을 긋습니다. GenOffice는 한국어를 검사하지 않으며, 한국어 검사는 이 프로젝트가 더한 기능입니다. 법령 · 백과사전 · 정부 뉴스에서 한국어 낱말의 약 5%에 밑줄이 그어지는데, 대부분은 사전에 없을 뿐 맞는 말입니다. 띄어쓰기와, 맞는 낱말을 잘못된 자리에 쓴 것은 찾지 못합니다. `API를` 이나 `3개월간` 처럼 다른 문자나 숫자가 섞인 낱말은 검사하지 않습니다.

한 언어만 끄려면 밑줄이 그어진 낱말을 오른쪽 단추로 누르고 「언어」 에서 고릅니다. 다시 켜는 것도 같은 메뉴입니다. 밑줄이 하나도 남지 않았으면 다른 언어의 틀린 낱말을 하나 쳐서 메뉴를 엽니다.

## 복사와 붙여넣기

글, 표, 그림을 워드 · 엑셀 · 파워포인트 편집기와 다른 브라우저 탭, 다른 프로그램 사이에서 주고받습니다. 마지막에 복사한 것이 붙습니다. 셀 범위는 워드와 파워포인트에서 표가 됩니다. 파워포인트에서는 75행 75열까지이고, 그보다 크면 글로 들어갑니다. 슬라이드 위에 붙인 글은 GenOffice 처럼 서식 없는 텍스트 상자가 됩니다. 편집 중인 글 안에 붙이면 서식이 남습니다. 슬라이드와 도형은 다른 탭의 프레젠테이션으로 옮겨도 그대로 고칠 수 있습니다.

키보드로는 권한 없이 됩니다. 붙여넣기 단추와 메뉴는 클립보드를 읽어야 해서 브라우저가 한 번 허락을 묻습니다. 거절하면 어떻게 붙여 넣는지 알려 줍니다.

페이지가 클립보드에 넣고 꺼낼 수 있는 것은 브라우저가 정합니다.

- 넣을 수 있는 것은 글, HTML, PNG 그림입니다. JPEG, GIF, BMP 그림은 다른 프로그램에 PNG로 갑니다. 워드 문서끼리는 원래 형식 그대로입니다.
- RTF, 메타파일(EMF, WMF), PDF, 파일, 그리고 Microsoft Office 같은 프로그램의 고유 형식은 넣지도 꺼내지도 못합니다. 그래서 도형과 슬라이드 개체는 Microsoft PowerPoint에서 그림이 되고, 슬라이드 한 장을 통째로 붙여 넣을 수는 없습니다. 엑셀에서 복사한 도형은 GenOffice처럼 그 통합 문서 안에서만 붙습니다.
- 클립보드에 웹 주소만 있는 그림은 메시지와 함께 뺍니다. 페이지는 다른 사이트에서 아무것도 불러오지 않습니다. Microsoft Word에서 복사한 글 속의 그림도 디스크의 파일 이름만 오므로 마찬가지입니다.
- 약 200MB가 넘는 슬라이드나 개체는 그 탭 안에서만 붙습니다. 워드에서 복사한 글 속의 그림은 합쳐서 50MB까지 다른 탭과 프로그램으로 갑니다.
- 복사한 개체의 그림과 워드 글 속의 그림은 복사한 직후 잠깐 뒤에 더해집니다. 곧바로 다른 창으로 가면 거기에는 그림이 없습니다.

## 브라우저가 기억하는 것

바꾼 단축키, 사전, 템플릿, 테마, 상용구, 옵션, 그리고 PDF에서 만든 서명과 도장은 같은 브라우저에서 편집기를 다시 열어도 남아 있습니다. 메뉴의 `Clara Office 정보` 옆에 있는 `내 설정 지우기…`를 누르면 모두 지워집니다. 템플릿이나 테마를 저장하면 갤러리에 들어가고, 같은 창에서 `파일로 저장`을 누르면 내려받습니다. 서명과 도장은 최근 것부터 열 개씩 남습니다. 문서는 남기지 않습니다. 사이트 데이터를 지울 때처럼 브라우저가 이것을 지울 수도 있으니, 잃으면 안 되는 템플릿은 파일로도 저장해 두세요.

## GenOffice와의 관계

문서 엔진과 편집기는 GenOffice가 만든 것입니다. 이 저장소는 GenOffice의 git 이력을 이어받고, 새 버전을 병합해 따라가며, 직접 쓴 코드는 [`web/`](web/)에 둡니다. 바꾼 내용은 [MODIFICATIONS.md](MODIFICATIONS.md)에 있습니다. 데스크톱 앱이나 AI 기능이 필요하면 [GenOffice](https://github.com/genspark-ai/genoffice)를 쓰세요.

## 기여

[CONTRIBUTING.md](CONTRIBUTING.md)를 봐 주세요. 보안 문제는 [SECURITY.md](SECURITY.md)에 적은 대로 비공개로 알려 주세요.

## 라이선스

GenOffice와 같은 [Apache License 2.0](LICENSE)입니다. 고지는 [NOTICE](NOTICE)에 있습니다. 한국어 맞춤법 사전(빌드의 `spelling/ko.*`)은 GPL-3.0을 따르는 별개의 저작물이고, 소스 주소는 빌드의 `THIRD-PARTY-NOTICES.txt` 에 있습니다.
