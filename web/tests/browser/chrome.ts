import { fileURLToPath } from 'node:url'

/**
 * Chrome asks macOS for a pause of App Nap as it starts, and sometimes waits for the answer without
 * end. It does not ask when App Nap is off for it. Playwright refuses the argument for that, because
 * a part of it has no dash.
 */
export const steadyChrome =
  process.platform === 'darwin' && process.env.BROWSER_CHANNEL === 'chrome'
    ? { executablePath: fileURLToPath(new URL('chrome-without-app-nap.sh', import.meta.url)) }
    : {}
