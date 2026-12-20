/**
 * Admin photo uploads go through server actions, and Next.js refuses a server action body over
 * next.config.ts serverActions.bodySizeLimit (3 MB) with "Body exceeded 3mb limit". Admins may still pick
 * photos up to PHOTO_MAX_BYTES (5 MB): fitPhotoForUpload re-encodes a bigger-than-UPLOAD_MAX_BYTES photo
 * in the browser as a JPEG, at most 3200 px on its long side, that fits. Smaller photos upload unchanged.
 * Raising bodySizeLimit instead would not be enough online: Netlify functions cap a request at 6 MB, and
 * a file in it may arrive base64-encoded (a third larger).
 * loadImage / toJpeg are shared with lib/utils/panorama.ts (360° photos).
 */

/** Largest photo an admin may pick */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024
/** Under the 3 MB server action body limit, leaving room for the other form fields */
export const UPLOAD_MAX_BYTES = Math.floor(2.8 * 1024 * 1024)

const LONG_SIDES = [3200, 2560, 2048]
const QUALITIES = [0.9, 0.85, 0.8, 0.72]

export function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.src = url
  return img
    .decode()
    .then(() => img)
    .catch(() => {
      throw new Error('This file could not be read as an image.')
    })
    .finally(() => URL.revokeObjectURL(url))
}

export function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))), 'image/jpeg', quality)
  )
}

/** The photo itself when it already fits the upload limit, else a smaller JPEG of it; throws a message for the admin */
export async function fitPhotoForUpload(file: File): Promise<File> {
  if (file.size <= UPLOAD_MAX_BYTES) return file

  const img = await loadImage(file)
  const longSide = Math.max(img.naturalWidth, img.naturalHeight)
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo'

  for (const side of [...new Set(LONG_SIDES.map((s) => Math.min(s, longSide)))]) {
    const scale = side / longSide
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot prepare the photo.')
    // JPEG has no transparency: see-through parts of a PNG become white, not black
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

    for (const quality of QUALITIES) {
      const blob = await toJpeg(canvas, quality)
      if (blob.size <= UPLOAD_MAX_BYTES) return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' })
    }
  }
  throw new Error('This photo could not be made small enough to upload. Please choose a smaller one.')
}
