/** Plain RGBA image, so the vision code runs the same in the browser and in tests. */
export interface Img {
  w: number
  h: number
  data: Uint8ClampedArray<ArrayBuffer>
}

export interface Pt {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Corners in order: top left, top right, bottom right, bottom left. */
export type Quad = [Pt, Pt, Pt, Pt]

export function makeImg(w: number, h: number): Img {
  return { w, h, data: new Uint8ClampedArray(w * h * 4) }
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/** What each pen colour means. The numbers are stored in the label map. */
export const NONE = 0
export const BLACK = 1
export const RED = 2
export const GREEN = 3
export const BLUE = 4
export type Ink = 0 | 1 | 2 | 3 | 4
