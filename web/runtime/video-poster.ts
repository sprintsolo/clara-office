/** Extracts a single PNG poster frame from a video in the browser page. */

export interface VideoPosterRequest {
  bytes: Uint8Array
  mime: string
  maxWidth: number
  maxHeight: number
}

const POSTER_TIMEOUT_MS = 8_000
const SEEK_TIMEOUT_MS = 2_000

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(null)
      void blob.arrayBuffer().then(
        (buf) => resolve(new Uint8Array(buf)),
        () => resolve(null),
      )
    }, 'image/png')
  })
}

function waitForEvent(
  target: EventTarget,
  event: string,
  timeoutMs: number,
  errorEvent = 'error',
): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      target.removeEventListener(event, onOk)
      target.removeEventListener(errorEvent, onError)
      resolve(ok)
    }
    const onOk = () => finish(true)
    const onError = () => finish(false)
    const timer = window.setTimeout(() => finish(false), timeoutMs)
    target.addEventListener(event, onOk, { once: true })
    target.addEventListener(errorEvent, onError, { once: true })
  })
}

export async function extractVideoPoster(request: VideoPosterRequest): Promise<Uint8Array | null> {
  const { bytes, mime, maxWidth, maxHeight } = request
  if (!bytes || bytes.byteLength === 0) return null
  const blob = new Blob([bytes as BlobPart], { type: mime || 'video/mp4' })
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    const loaded = waitForEvent(video, 'loadeddata', POSTER_TIMEOUT_MS)
    video.src = url
    video.load()
    const ok = await loaded
    if (!ok || video.videoWidth <= 0 || video.videoHeight <= 0) return null

    // Seek slightly past t=0 when duration allows so fade-in videos do not show a blank first frame.
    if (Number.isFinite(video.duration) && video.duration > 0.2) {
      const seekTo = Math.min(0.1, video.duration * 0.1)
      const seeked = waitForEvent(video, 'seeked', SEEK_TIMEOUT_MS)
      video.currentTime = seekTo
      await seeked
    }

    const vw = video.videoWidth
    const vh = video.videoHeight
    const scale = Math.min(1, maxWidth / vw, maxHeight / vh)
    const width = Math.max(1, Math.round(vw * scale))
    const height = Math.max(1, Math.round(vh * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, width, height)
    return await canvasToPngBytes(canvas)
  } catch {
    return null
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
