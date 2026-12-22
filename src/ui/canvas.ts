import type { Img } from '../vision/image'

export function toCanvas(img: Img): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.w
  c.height = img.h
  c.getContext('2d')!.putImageData(new ImageData(img.data, img.w, img.h), 0, 0)
  return c
}

/** Open a picture file at a size that is quick to work on. */
export async function loadPhoto(file: Blob, longSide = 1600): Promise<Img> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, longSide / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, c.width, c.height)
    const d = g.getImageData(0, 0, c.width, c.height)
    return { w: d.width, h: d.height, data: d.data as Img['data'] }
  } finally {
    URL.revokeObjectURL(url)
  }
}
