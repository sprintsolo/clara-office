import { askFileName, showMessage, type Filter } from './dialog'
import { isEmbedded } from './embedded'
import { forgetEverything, isKeptByApplication, readKeptFiles } from './kept'
import { KEPT_FOLDERS, nameOfKeptFile, USER_DATA, type KeptFolder } from './kept-names'
import { inChosenLanguage } from './language'

const LABELS = {
  en: {
    title: 'Save as',
    save: 'Save',
    asFile: 'Save as File',
    cancel: 'Cancel',
    replace: 'Replace',
    exists: 'There is one with this name already. Replace it?',
    forgetTitle: 'Forget everything you set up?',
    forgetDetail:
      'This deletes your keyboard shortcuts, dictionary, templates, themes, AutoText, signatures and options in Word, Excel, PowerPoint and PDF. Documents do not change. An open editor shows all of it when it is opened again.',
    forget: 'Forget',
    notForgotten: 'Not everything could be deleted',
  },
  ko: {
    title: '다른 이름으로 저장',
    save: '저장',
    asFile: '파일로 저장',
    cancel: '취소',
    replace: '바꾸기',
    exists: '같은 이름이 이미 있습니다. 바꿀까요?',
    forgetTitle: '설정한 것을 모두 지울까요?',
    forgetDetail:
      'Word, Excel, PowerPoint, PDF에서 설정한 단축키, 사전, 템플릿, 테마, 상용구, 서명, 옵션을 지웁니다. 문서는 바뀌지 않습니다. 열려 있는 편집기에는 다시 열 때 모두 반영됩니다.',
    forget: '지우기',
    notForgotten: '일부를 지우지 못했습니다',
  },
}
const labels = inChosenLanguage(LABELS)

/** An embedded editor shows no gallery of templates, so one that only the browser keeps would be out of reach. */
const isOutOfReach = (folder: KeptFolder): boolean =>
  folder === 'Templates' && isEmbedded && !isKeptByApplication()

/** GenOffice suggests the folder of the last save for the next one, whatever is saved then. */
const folderOf = (path: string): KeptFolder | undefined => {
  const name = nameOfKeptFile(path)
  return KEPT_FOLDERS.find((folder) => name?.startsWith(`${folder}/`) && !isOutOfReach(folder))
}

async function mayTakeName(folder: KeptFolder, name: string): Promise<boolean> {
  const files = await readKeptFiles(`${folder}/`).catch((error: unknown) => {
    console.error(error)
    return []
  })
  if (!files.some((file) => file.name === `${folder}/${name}`)) return true
  const buttons = [labels.cancel, labels.replace]
  const question = { message: name, detail: labels.exists, buttons, defaultId: 1, cancelId: 0 }
  return (await showMessage(question)).response === 1
}

/** Where on the in-memory disk to save. What lands in `/work` is handed to the user. */
export async function askWhereToSave(
  defaultPath: string,
  filters: Filter[],
): Promise<string | null> {
  const folder = folderOf(defaultPath)
  let suggested = defaultPath.split('/').pop() ?? ''
  for (;;) {
    const chosen = await askFileName(suggested, filters, labels, folder && labels.asFile)
    if (!chosen) return null
    const { name, inOtherWay } = chosen
    if (!folder || inOtherWay) return `/work/${name}`
    if (await mayTakeName(folder, name)) return `${USER_DATA}/${folder}/${name}`
    suggested = name
  }
}

export async function askToForgetEverything(): Promise<void> {
  const { response } = await showMessage({
    message: labels.forgetTitle,
    detail: labels.forgetDetail,
    buttons: [labels.cancel, labels.forget],
    defaultId: 0,
    cancelId: 0,
  })
  if (response !== 1) return
  try {
    await forgetEverything()
  } catch (error) {
    await showMessage({ message: labels.notForgotten, detail: String(error) })
  }
}
