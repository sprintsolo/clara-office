const { app, dialog, ipcMain, session } = require('electron')

const config = JSON.parse(process.env.COMPARE_COMMANDS_START || '{}')
const width = config.width || 1280
const height = config.height || 720

const state = {
  openQueue: [],
  saveQueue: [],
  messageResponse: 0,
  events: [],
  extraWindows: [],
}

globalThis.__compareDesktopState = state

function wrapDialog() {
  dialog.showOpenDialog = async (_win, options) => {
    const opts = options || _win || {}
    const next = state.openQueue.shift()
    state.events.push({
      kind: 'native-open',
      title: opts.title || 'Open',
      filters: (opts.filters || []).map((f) => f.extensions).flat(),
      returned: next || null,
    })
    if (!next) return { canceled: true, filePaths: [] }
    return { canceled: false, filePaths: Array.isArray(next) ? next : [next] }
  }
  dialog.showOpenDialogSync = (_win, options) => {
    const opts = options || _win || {}
    const next = state.openQueue.shift()
    state.events.push({
      kind: 'native-open',
      title: opts.title || 'Open',
      returned: next || null,
    })
    if (!next) return undefined
    return Array.isArray(next) ? next : [next]
  }
  dialog.showSaveDialog = async (_win, options) => {
    const opts = options || _win || {}
    const next = state.saveQueue.shift()
    state.events.push({
      kind: 'native-save',
      title: opts.title || 'Save',
      defaultPath: opts.defaultPath || '',
      returned: next || null,
    })
    if (!next) return { canceled: true, filePath: undefined }
    return { canceled: false, filePath: next }
  }
  dialog.showSaveDialogSync = (_win, options) => {
    const opts = options || _win || {}
    const next = state.saveQueue.shift()
    state.events.push({
      kind: 'native-save',
      title: opts.title || 'Save',
      returned: next || null,
    })
    return next || undefined
  }
  dialog.showMessageBox = async (_win, options) => {
    const opts = options || _win || {}
    const buttons = opts.buttons || ['OK']
    const response =
      typeof state.messageResponse === 'function'
        ? state.messageResponse(opts)
        : Math.min(state.messageResponse, Math.max(0, buttons.length - 1))
    state.events.push({
      kind: 'native-message',
      title: opts.title || '',
      message: opts.message || '',
      detail: opts.detail || '',
      buttons,
      response,
    })
    return { response, checkboxChecked: false }
  }
  dialog.showMessageBoxSync = (_win, options) => {
    const opts = options || _win || {}
    const buttons = opts.buttons || ['OK']
    const response = Math.min(Number(state.messageResponse) || 0, Math.max(0, buttons.length - 1))
    state.events.push({
      kind: 'native-message',
      title: opts.title || '',
      message: opts.message || '',
      detail: opts.detail || '',
      buttons,
      response,
    })
    return response
  }
  dialog.showErrorBox = (title, content) => {
    state.events.push({
      kind: 'native-error',
      title: title || '',
      message: content || '',
    })
  }
}

let primaryWindow = null

app.on('browser-window-created', (_event, win) => {
  win.setContentSize(width, height)
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.setContentSize(width, height)
  })
  if (!primaryWindow) {
    primaryWindow = win
  } else {
    state.extraWindows.push(win)
    state.events.push({ kind: 'new-window', id: win.id })
  }
  const wc = win.webContents
  wc.print = (_options, callback) => {
    state.events.push({ kind: 'print' })
    if (typeof callback === 'function') callback(true, '')
  }
  const origPrintToPDF = wc.printToPDF.bind(wc)
  wc.printToPDF = async (options) => {
    state.events.push({ kind: 'print-to-pdf' })
    return origPrintToPDF(options)
  }
})

app.once('ready', () => {
  wrapDialog()
  try {
    session.defaultSession.setSpellCheckerEnabled(true)
    session.defaultSession.setSpellCheckerLanguages(['en-US'])
  } catch {
    // Ignore on platforms that manage spellchecker languages via OS settings.
  }
  if (config.preload) {
    session.defaultSession.registerPreloadScript({ type: 'frame', filePath: config.preload })
  }
  try {
    ipcMain.handle('app:get-ai-panel-prefs', () => ({ showAiSidebar: false }))
  } catch {}
  try {
    ipcMain.handle('app:get-measurement-unit', () => ({ unit: 'in', explicit: false }))
    ipcMain.handle('app:set-measurement-unit', (_event, unit) => ({
      unit: unit || 'in',
      explicit: Boolean(unit),
    }))
  } catch {}
})
