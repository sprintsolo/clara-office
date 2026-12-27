/** Captures a single PNG screenshot frame from the browser's own display picker. */

export type DisplayCaptureResult =
  | { status: 'ok'; base64: string; width: number; height: number }
  | { status: 'canceled' }
  | { status: 'denied' }
  | { status: 'failed' }

const FRAME_TIMEOUT_MS = 5_000
const MAX_PNG_BYTES = 20 * 1024 * 1024

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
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

async function waitForPaintedFrame(video: HTMLVideoElement): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeEventListener('loadeddata', onLoaded)
      video.removeEventListener('error', onError)
      resolve(ok)
    }
    const checkFrame = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) finish(true)
    }
    const onLoaded = () => checkFrame()
    const onError = () => finish(false)
    const timer = window.setTimeout(() => {
      finish(video.videoWidth > 0 && video.videoHeight > 0)
    }, FRAME_TIMEOUT_MS)
    video.addEventListener('loadeddata', onLoaded)
    video.addEventListener('error', onError)
    if (video.readyState >= 2) checkFrame()
  })
}

export async function captureDisplayFrame(): Promise<DisplayCaptureResult> {
  if (!navigator.mediaDevices?.getDisplayMedia) return { status: 'failed' }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  } catch (error) {
    const err = error as { name?: string; message?: string } | null
    if (err?.name === 'AbortError') return { status: 'canceled' }
    if (err?.name === 'NotAllowedError') {
      if (typeof err.message === 'string' && /system/i.test(err.message))
        return { status: 'denied' }
      return { status: 'canceled' }
    }
    return { status: 'failed' }
  }

  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  try {
    video.srcObject = stream
    const ready = waitForPaintedFrame(video)
    await video.play().catch(() => {})
    if (!(await ready) || video.videoWidth <= 0 || video.videoHeight <= 0)
      return { status: 'failed' }

    let width = video.videoWidth
    let height = video.videoHeight
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return { status: 'failed' }
    ctx.drawImage(video, 0, 0, width, height)
    let png = await canvasToPng(canvas)
    if (!png || png.byteLength === 0) return { status: 'failed' }

    if (png.byteLength > MAX_PNG_BYTES) {
      width = Math.max(1, Math.round(width / 2))
      height = Math.max(1, Math.round(height / 2))
      const smaller = document.createElement('canvas')
      smaller.width = width
      smaller.height = height
      const sctx = smaller.getContext('2d')
      if (!sctx) return { status: 'failed' }
      sctx.drawImage(canvas, 0, 0, width, height)
      png = await canvasToPng(smaller)
      if (!png || png.byteLength === 0) return { status: 'failed' }
    }

    return { status: 'ok', base64: bytesToBase64(png), width, height }
  } catch {
    return { status: 'failed' }
  } finally {
    video.pause()
    video.srcObject = null
    for (const track of stream.getTracks()) track.stop()
  }
}
