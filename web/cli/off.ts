const off = (name: string) => (): never => {
  throw new Error(`${name} is not part of clara-office`)
}
export const capabilitiesCommand = undefined
export const imageCommand = undefined
export const installCommand = undefined
export const mcpCommand = undefined
export const mediaCommand = undefined
export const openCommand = undefined
export const renderCommand = undefined
export const searchCommand = undefined
export const selectionCommand = undefined
export const skillCommand = undefined
export const whiteboardCommand = undefined

export const aiSettingsPath = off('AI settings')
export const convertHwp = off('Hancom conversion')
export const exportViaApp = off('export through the application')
export const fetchToFile = off('downloading')
export const generateImageTool = off('image generation')
export const hasGskAuth = off('sign-in')
export const imageGenerationAvailable = off('image generation')
export const imageSearchTool = off('image search')
export const isHttpUrl = off('downloading')
export const loadGeneratedImage = off('image generation')
export const localMediaRoots = off('image generation')
export const mimeOf = off('downloading')
export const normQuery = off('image search')
export const oneAtATime = off('image search')
export const outputDirectory = off('rendering')
export const parseScale = off('rendering')
export const prepareCloud = off('cloud tools')
export const readAiSettingsFile = off('AI settings')
export const renderToPngs = off('rendering')
export const resolveDeckImages = off('image search')
export const resultCount = off('web search')
export const whiteboardCatalog = () => ({
  domain: 'whiteboard',
  fingerprint: '',
  groups: [],
  ops: [],
})
export const writeContactSheets = off('image search')
/** Also the limit of an ops file. */
export const MAX_TRANSFER_BYTES = 256 * 1024 * 1024
export class PickError extends Error {}
