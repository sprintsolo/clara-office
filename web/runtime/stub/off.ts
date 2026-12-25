/** Built-in AI, accounts, proxies, and updates are off in the browser build. */
const off = (name: string) => (): never => {
  throw new Error(`${name} is off in the browser build`)
}
const no = () => false
const nothing = (): void => {}
export const shutdownCodexAppServers = nothing
export const listCodexModels = async () => []
export const setGskProxyUrl = nothing
export const setGenofficeLoginOpener = nothing
export const noteGskCallFailure = nothing
export const ensureGenofficeLogin = off('login')
export const hasGskAuth = no
export const gskApiKey = () => null
export const gskLoginInfo = () => null
export const webSearchTool = off('web search')
export const testSearchProvider = off('web search')
export const imageSearchTool = off('image search')
export const generateImageTool = off('image generation')
export const analyzeMediaTool = off('media analysis')
export const localMediaRoots = () => []
export const documentMediaRoots = () => []
export const isLocalMediaPathAllowed = no
export const createMainProcessProxyDispatcher = () => null
export const parseFileToText = async () => ({ ok: false, error: 'not available' })
export const docxToText = off('docxToText')
export class Agent {}
export const fetch = off('fetch')
export const getGlobalDispatcher = () => null
export const setGlobalDispatcher = nothing
export const autoUpdater = null
