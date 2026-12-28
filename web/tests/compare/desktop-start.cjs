const { app, ipcMain, session } = require('electron')

const { width, height, left, top, preload } = JSON.parse(process.env.COMPARE_START)

app.on('browser-window-created', (_, window) => {
  window.setPosition(left, top)
  window.setContentSize(width, height)
})
app.once('ready', () => {
  if (preload) session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload })
  try {
    ipcMain.handle('app:get-ai-panel-prefs', () => ({ showAiSidebar: false }))
  } catch {
    // Already registered by the application.
  }
})
