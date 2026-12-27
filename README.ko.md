# clara-office

[English](README.md) · **한국어**

clara-office는 Genspark(Mainfunc, Inc.)의 오픈소스 오피스 [GenOffice](https://github.com/genspark-ai/genoffice)를 웹용으로 옮긴 프로젝트입니다. 독립 프로젝트이며, Genspark와 제휴하거나 Genspark의 보증을 받지 않았습니다.

GenOffice의 워드 · 엑셀 · 파워포인트 편집기를 정적 파일만으로 브라우저에서 돌립니다. 서버가 없습니다. 문서는 탭 안에서 열고, 고치고, 저장하며 어디로도 보내지 않습니다.

> **상태: 개발 초기.** 아직 릴리스가 없습니다. 아래 표에는 확인한 것만 적습니다.

|                      | 워드    | 엑셀    | 파워포인트 |
| -------------------- | ------- | ------- | ---------- |
| 브라우저에서 열기    | 됨      | 됨      | 됨         |
| 한 곳 고쳐 저장      | 됨      | 됨      | 됨         |
| 다른 앱에 붙이는 API | 됨      | 됨      | 됨         |
| 에이전트가 파일 고침 | 됨      | 됨      | 됨         |
| 열린 페이지를 조종   | 시작 전 | 시작 전 | 시작 전    |

## 동작 방식

GenOffice는 데스크톱 앱입니다. 편집기를 그리는 창과, 파일을 다루는 메인 프로세스로 나뉩니다. clara-office는 둘을 그대로 두고 그 아래만 바꿉니다. 메인 프로세스를 고치지 않은 채 Web Worker에서 돌리고, Electron과 Node.js 자리는 작은 런타임이 대신합니다. Rust로 쓴 엑셀 엔진은 WebAssembly로 컴파일합니다. 설계와 이유는 [docs/architecture.md](docs/architecture.md)(영어)에 있습니다.

저장 방식은 GenOffice와 같습니다. 문단 하나나 셀 하나, 슬라이드 하나를 고치면 그것과 그 서식이 든 부분만 다시 쓰고, 나머지 부분은 바이트까지 그대로 복사합니다. 워드 문서에는 데스크톱의 GenOffice처럼 저장한 시각과 횟수도 적습니다.

## 워드의 맞춤법 검사

워드 편집기는 틀린 영어와 한국어 낱말에 밑줄을 긋습니다. GenOffice는 한국어를 검사하지 않으며, 한국어 검사는 이 프로젝트가 더한 기능입니다. 법령 · 백과사전 · 정부 뉴스에서 한국어 낱말의 약 5%에 밑줄이 그어지는데, 대부분은 사전에 없을 뿐 맞는 말입니다. 띄어쓰기와, 맞는 낱말을 잘못된 자리에 쓴 것은 찾지 못합니다. `API를` 이나 `3개월간` 처럼 다른 문자나 숫자가 섞인 낱말은 검사하지 않습니다.

한 언어만 끄려면 밑줄이 그어진 낱말을 오른쪽 단추로 누르고 「언어」 에서 고릅니다. 다시 켜는 것도 같은 메뉴입니다. 밑줄이 하나도 남지 않았으면 다른 언어의 틀린 낱말을 하나 쳐서 메뉴를 엽니다.

## 복사와 붙여넣기

글, 표, 그림을 세 편집기와 다른 브라우저 탭, 다른 프로그램 사이에서 주고받습니다. 마지막에 복사한 것이 붙습니다. 셀 범위는 워드와 파워포인트에서 표가 됩니다. 파워포인트에서는 75행 75열까지이고, 그보다 크면 글로 들어갑니다. 슬라이드 위에 붙인 글은 GenOffice 처럼 서식 없는 텍스트 상자가 됩니다. 편집 중인 글 안에 붙이면 서식이 남습니다. 슬라이드와 도형은 다른 탭의 프레젠테이션으로 옮겨도 그대로 고칠 수 있습니다.

키보드로는 권한 없이 됩니다. 붙여넣기 단추와 메뉴는 클립보드를 읽어야 해서 브라우저가 한 번 허락을 묻습니다. 거절하면 어떻게 붙여 넣는지 알려 줍니다.

페이지가 클립보드에 넣고 꺼낼 수 있는 것은 브라우저가 정합니다.

- 넣을 수 있는 것은 글, HTML, PNG 그림입니다. JPEG, GIF, BMP 그림은 다른 프로그램에 PNG로 갑니다. 워드 문서끼리는 원래 형식 그대로입니다.
- RTF, 메타파일(EMF, WMF), PDF, 파일, 그리고 Microsoft Office 같은 프로그램의 고유 형식은 넣지도 꺼내지도 못합니다. 그래서 도형과 슬라이드 개체는 Microsoft PowerPoint에서 그림이 되고, 슬라이드 한 장을 통째로 붙여 넣을 수는 없습니다. 엑셀에서 복사한 도형은 GenOffice처럼 그 통합 문서 안에서만 붙습니다.
- 클립보드에 웹 주소만 있는 그림은 메시지와 함께 뺍니다. 페이지는 다른 사이트에서 아무것도 불러오지 않습니다. Microsoft Word에서 복사한 글 속의 그림도 디스크의 파일 이름만 오므로 마찬가지입니다.
- 약 200MB가 넘는 슬라이드나 개체는 그 탭 안에서만 붙습니다. 워드에서 복사한 글 속의 그림은 합쳐서 50MB까지 다른 탭과 프로그램으로 갑니다.
- 복사한 개체의 그림과 워드 글 속의 그림은 복사한 직후 잠깐 뒤에 더해집니다. 곧바로 다른 창으로 가면 거기에는 그림이 없습니다.

## 다른 앱에 붙이기

다른 사이트의 페이지에 편집기를 넣을 수 있습니다. 페이지가 문서를 건네고, 사용자가 저장한 파일을 받고, 저장소에 넣지 못했으면 편집기에 알립니다. 저장하지 않은 수정이 있는지도 알 수 있고, 고치게 할지 보기만 하게 할지와 작성자 이름, 언어, 테마, 단위를 정합니다.

```js
import { embedEditor } from './embed.js'

embedEditor(document.querySelector('#editor'), {
  editor: 'word',
  from: 'https://office.example.com/',
  document: { name: 'report.docx', bytes },
  settings: { mode: 'editing', author: '김하늘', language: 'ko', theme: 'system' },
  onSave: async (saved) => {
    /* saved.bytes 나 saved.files 를 저장합니다. 실패하면 오류를 던집니다. */
  },
})
```

편집기를 넣어도 되는 사이트는 편집기 옆의 파일에 적습니다. 선택지 · 이벤트 · 오류는 [docs/embedding.md](docs/embedding.md)(영어)에 모두 있습니다.

## 명령줄

`clara-office` 명령은 브라우저 없이 `.docx` · `.xlsx` · `.pptx` 파일을 읽고, 고치고, 검사합니다. 편집기와 같은 코드를 씁니다. Node.js 22.12 이상만 있으면 되고, 네트워크 요청을 하지 않습니다. GenOffice의 명령줄에서 데스크톱 앱이나 웹이 필요한 부분을 뺀 것입니다.

```bash
clara-office docs read report.docx --json
clara-office sheet apply budget.xlsx --cells cells.json --out budget-2.xlsx
clara-office help
```

아직 배포한 패키지는 없습니다. `npm run build:cli` 가 `web/cli/dist` 에 만들고, `npm install --global ./cli/dist` 로 명령을 설치합니다. 자세한 것은 [web/cli/README.md](web/cli/README.md)(영어)에 있습니다.

에이전트도 쓸 수 있습니다. `clara-office mcp` 는 Claude Code 같은 MCP 클라이언트에 이 컴퓨터의 파일을 읽고 고치는 도구 23개를 줍니다:

```bash
claude mcp add clara-office -e CLARA_OFFICE_ALLOWED_ROOTS="$PWD" -- clara-office mcp
```

## 아직 안 되는 것

- 다른 형식의 파일로 워드 페이지를 시작하기. 주소는 `.docx` 로 끝나야 합니다. 편집기 안에서는 「열기」 나 창에 끌어 놓기로 `.doc` · `.dot` · `.dotx` · `.odt` · `.ott` 도 엽니다.
- 발표자 창.
- 암호가 없는 통합 문서에 암호 걸기, 암호가 걸린 프레젠테이션 · `.doc` · `.xls` · 오픈도큐먼트 파일 열기. GenOffice도 하지 못합니다.
- PDF 파일로 바로 내보내기. PDF로 내보내는 명령을 누르면 브라우저의 인쇄 창이 열리고, 거기서 PDF로 저장할 수 있습니다.
- 워드 문서의 쪽을 그림으로 내보내기. GenOffice는 문서를 PDF로 만든 뒤 그 쪽을 그림으로 그립니다. 브라우저는 인쇄 창에서 만든 PDF도, 화면을 찍은 그림도 페이지에 주지 않습니다.
- 워드 문서를 다른 파일에 연결하기. 그림, 다른 문서의 글, 하이퍼링크의 대상 파일, 연결하여 붙여넣기(`편집 > 연결…`)가 모두 해당합니다. 고르는 자리는 숨기거나 흐리게 두었습니다. 내용을 넣는 것은 됩니다.
- 열린 문서를 디스크에서 옮기거나(`파일 > 옮기기`) 이름 바꾸기(`파일 > 이름 바꾸기`), 탭을 닫은 뒤 `최근 문서`에서 로컬 파일을 다시 열기.
- 데스크톱 편집기 창을 정렬하거나 합치기, 최소화, 창 전환(`모두 정렬`, `모든 창 합치기`, `탭 전환`, `닫기`). 새 창은 새 브라우저 탭으로 열리며, 브라우저가 먼저 가져가는 단축키(`Cmd/Ctrl+N`, `W`, `T`)는 브라우저 동작을 따릅니다.
- 워드 문서 안에 포함된 HTML 조각(`altChunk`) 보이기. 화면에는 그리지 않으며 저장할 때 파일 안에 그대로 남깁니다.
- Zotero. 문서에 든 필드는 그대로 남고 탭은 숨깁니다.
- 워드의 환경 설정에서 고른 측정 단위, 사용자 지정 키보드 단축키, 저장한 템플릿(`.dotx`)과 테마(`.thmx`)는 탭을 닫으면 잊습니다. 템플릿을 저장하면 첫 쪽 썸네일 없이 `.dotx` 파일로, 테마를 저장하면 `.thmx` 파일로 내려받습니다.
- 프레젠테이션 안의 그림을 압축하거나 변환하기.
- 단독 페이지의 자동 저장. 저장할 때마다 파일을 내려받게 되기 때문입니다. 다른 앱에 넣은 편집기에서는 그 앱에 저장합니다.
- 복구용 사본은 탭을 닫으면 사라지고, 워드는 사본을 만들지 않습니다. 저장하지 않은 수정이 있으면 닫기 전에 물어봅니다.

## 빌드

Node.js 22.12 이상과 [rustup](https://rustup.rs)이 필요합니다.

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
cd web
npm ci
npm run build:engine
npm run build
npm run preview
```

`web/dist` 에 정적 파일이, `web/cli/dist` 에 명령줄이 생기고, 미리보기는 `http://localhost:5180/docs.html`, `/sheets.html`, `/slides.html` 에서 뜹니다. `?file=` 로 같은 사이트의 파일을 열며, 없으면 새 문서로 시작합니다.

## 넣지 않은 것

- PDF · 마크다운 · HTML 편집과 한글(`.hwp`) 문서. GenOffice에는 있지만 이 프로젝트의 범위가 아닙니다.
- 실시간 동시 편집.
- GenOffice의 내장 AI(AI 교정 · 문법 검사 · 동의어 · 번역 포함), 로그인, 사용 통계, 업데이트, 글꼴 내려받기. 페이지와 워커가 다른 사이트에 닿지 않으므로 여기서는 동작하지 않습니다.
- GenOffice 자체에도 없는 기능: OLE 개체 삽입, 온라인 그림, 받아쓰기, 화면 캡처.

## GenOffice와의 관계

문서 엔진과 편집기는 GenOffice가 만든 것입니다. 이 저장소는 GenOffice의 git 이력을 이어받고, 새 버전을 병합해 따라가며, 직접 쓴 코드는 [`web/`](web/)에 둡니다. 바꾼 내용은 [MODIFICATIONS.md](MODIFICATIONS.md)에 있습니다. 데스크톱 앱이나 AI 기능이 필요하면 [GenOffice](https://github.com/genspark-ai/genoffice)를 쓰세요.

## 기여

[CONTRIBUTING.md](CONTRIBUTING.md)를 봐 주세요. 보안 문제는 [SECURITY.md](SECURITY.md)에 적은 대로 비공개로 알려 주세요.

## 라이선스

GenOffice와 같은 [Apache License 2.0](LICENSE)입니다. 고지는 [NOTICE](NOTICE)에 있습니다. 한국어 맞춤법 사전(빌드의 `spelling/ko.*`)은 GPL-3.0을 따르는 별개의 저작물이고, 소스 주소는 빌드의 `THIRD-PARTY-NOTICES.txt` 에 있습니다.
