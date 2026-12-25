const { app, session } = require('electron')

const { width, height, preload } = JSON.parse(process.env.COMPARE_START)

app.on('browser-window-created', (_, window) => window.setContentSize(width, height))
app.once('ready', () => {
  if (preload) session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload })
})
