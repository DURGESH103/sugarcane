import { MAX_DOCUMENT_BYTES } from './constants'

const IMAGE_TYPES = ['image/jpeg', 'image/png']
/** Longest side sent to the server; it re-encodes to at most 2400px anyway. */
export const MAX_IMAGE_SIDE = 2000
/** Photos below this size and side are sent unchanged. */
const RESIZE_ABOVE_BYTES = 1.5 * 1024 * 1024

export class UploadError extends Error {}

/** Scales (width, height) down so the longer side is at most `max`, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Rejects files the server will not accept, before they are uploaded on a slow connection. */
export function checkDocument(file: File): void {
  const type = file.type.toLowerCase()
  if (type === 'image/heic' || type === 'image/heif' || /\.hei[cf]$/i.test(file.name)) {
    throw new UploadError('HEIC photos are not supported. Set your camera to "Most compatible" (JPG) or take the photo from this page.')
  }
  if (!IMAGE_TYPES.includes(type) && type !== 'application/pdf') {
    throw new UploadError('Upload a JPG or PNG photo, or a PDF file.')
  }
  if (type === 'application/pdf' && file.size > MAX_DOCUMENT_BYTES) {
    throw new UploadError(`This PDF is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_DOCUMENT_BYTES)}.`)
  }
}

/**
 * Makes phone photos small enough to upload quickly: large images are scaled down to
 * MAX_IMAGE_SIDE and re-encoded as JPEG (which also drops location data). PDFs pass through.
 */
export async function prepareDocument(file: File): Promise<File> {
  checkDocument(file)
  if (!IMAGE_TYPES.includes(file.type.toLowerCase())) return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new UploadError('This image could not be read. Take the photo again or choose another file.')
  }
  try {
    const target = fitWithin(bitmap.width, bitmap.height, MAX_IMAGE_SIDE)
    const needsResize = target.width !== bitmap.width || file.size > RESIZE_ABOVE_BYTES
    if (!needsResize) return file
    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height
    const context = canvas.getContext('2d')
    if (!context) return file
    context.fillStyle = '#fff' // transparent PNG areas become white, not black
    context.fillRect(0, 0, target.width, target.height)
    context.drawImage(bitmap, 0, 0, target.width, target.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) return file
    const name = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return new File([blob], `${name}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
  } finally {
    bitmap.close()
  }
}
