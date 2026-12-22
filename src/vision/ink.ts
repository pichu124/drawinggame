import { BLACK, BLUE, GREEN, NONE, RED, clamp, makeImg, type Img, type Ink } from './image'
import { blobs, spread, spreadMask, where } from './morph'
import { turnImg } from './warp'

/** The page after the pen colours have been read. */
export interface InkPage {
  w: number
  h: number
  /** NONE, BLACK, RED, GREEN or BLUE for every pixel. */
  label: Uint8Array
  /** The child's drawing with the lamp's colour and the shadows taken out. */
  clean: Img
}

const EDGE = 6
const WEAK = 0.17
const STRONG = 0.3
/** Parts of one shape closer than this belong together, such as the two halves of a star. */
export const NEAR = 9

/**
 * Sort every pixel into paper or one of four pens.
 *
 * The colour of blank paper is measured all over this very photo, and every
 * pixel is compared with the paper around it. A yellow lamp tints the paper and
 * the ink alike, so dividing one by the other removes the lamp.
 */
export function readInk(page: Img): InkPage {
  const { w, h } = page
  const n = w * h
  const clean = flatten(page)
  const px = clean.data

  // How much light the ink takes away, smoothed a little to calm camera noise.
  const take = [0, 1, 2].map((c) => {
    const a = new Float32Array(n)
    for (let i = 0; i < n; i++) a[i] = 1 - px[i * 4 + c] / 255
    return blur(a, w, h, 1)
  })
  const amount = new Float32Array(n)
  const hue = new Float32Array(n)
  const vivid = new Float32Array(n)
  const mask = new Uint8Array(n)
  const tally = new Float32Array(360)
  for (let y = EDGE; y < h - EDGE; y++)
    for (let x = EDGE; x < w - EDGE; x++) {
      const i = y * w + x
      const r = take[0][i]
      const g = take[1][i]
      const b = take[2][i]
      const hi = Math.max(r, g, b)
      if (hi < WEAK) continue
      mask[i] = 1
      amount[i] = hi
      const lo = Math.min(r, g, b)
      vivid[i] = (hi - lo) / hi
      hue[i] = hueOf(1 - r, 1 - g, 1 - b)
      if (vivid[i] > 0.35 && hi > STRONG) tally[hue[i] | 0] += hi
    }

  const split = greenBlueSplit(tally)
  const label = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (mask[i]) label[i] = penOf(hue[i], vivid[i], split)

  // Drop faint smudges, dust, and slivers of table along the edge of the page.
  const { ids, list } = blobs(mask, w, h)
  const peak = new Float32Array(list.length + 1)
  for (let i = 0; i < n; i++) if (ids[i] && amount[i] > peak[ids[i]]) peak[ids[i]] = amount[i]
  const keep = list.map((b) => {
    const rim = b.x1 < 18 || b.y1 < 18 || b.x0 > w - 19 || b.y0 > h - 19
    return b.area >= 40 && peak[b.id] >= STRONG && !rim
  })
  for (let i = 0; i < n; i++) if (ids[i] && !keep[ids[i] - 1]) label[i] = NONE

  settle(label, amount, w, h)
  return { w, h, label, clean }
}

/** Turn a shape into another colour. Returns what it was, or NONE if nothing is there. */
export function recolor(ink: InkPage, x: number, y: number, to: Ink): Ink {
  const { w, h, label } = ink
  const at = nearestInk(ink, x, y, 26)
  if (at < 0) return NONE
  const from = label[at] as Ink
  const same = where(label, from)
  const { ids } = blobs(from === BLACK ? same : spreadMask(same, w, h, NEAR, 1), w, h)
  const id = ids[at]
  const shape = new Uint8Array(w * h)
  for (let i = 0; i < label.length; i++) if (same[i] && ids[i] === id) (label[i] = to), (shape[i] = 1)
  if (to === NONE) {
    const wide = spreadMask(shape, w, h, 4, 1)
    for (let i = 0; i < wide.length; i++) if (wide[i] && !label[i]) ink.clean.data.fill(255, i * 4, i * 4 + 4)
  }
  return from
}

export function nearestInk({ w, h, label }: InkPage, x: number, y: number, reach: number): number {
  let best = -1
  let near = reach * reach
  for (let v = Math.max(0, Math.floor(y - reach)); v <= Math.min(h - 1, y + reach); v++)
    for (let u = Math.max(0, Math.floor(x - reach)); u <= Math.min(w - 1, x + reach); u++) {
      if (!label[v * w + u]) continue
      const d = (u - x) ** 2 + (v - y) ** 2
      if (d < near) (near = d), (best = v * w + u)
    }
  return best
}

/** Quarter turn clockwise. */
export function turnInk(ink: InkPage): InkPage {
  const { w, h } = ink
  const label = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) label[x * h + (h - 1 - y)] = ink.label[y * w + x]
  return { w: h, h: w, label, clean: turnImg(ink.clean) }
}

function hueOf(r: number, g: number, b: number): number {
  const hi = Math.max(r, g, b)
  const d = hi - Math.min(r, g, b)
  if (d <= 0) return 0
  const t = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return Math.min(359.9, (t * 60 + 360) % 360)
}

function penOf(hue: number, vivid: number, split: number): Ink {
  if (vivid < 0.28) return BLACK
  if (hue < 48 || hue > 292) return RED
  return hue < split ? GREEN : BLUE
}

/**
 * Green and blue pens differ from box to box. Look for the emptiest hue between
 * them on this page, and stay near the usual border when the page does not say.
 */
function greenBlueSplit(tally: Float32Array): number {
  const smooth = (h: number) => {
    let s = 0
    for (let k = -8; k <= 8; k++) s += tally[h + k] * (9 - Math.abs(k))
    return s
  }
  let peak = 0
  for (let h = 80; h < 280; h++) peak = Math.max(peak, smooth(h))
  let best = 175
  let least = Infinity
  for (let h = 150; h <= 198; h++) {
    const cost = smooth(h) + (peak * Math.abs(h - 175)) / 250
    if (cost < least) (least = cost), (best = h)
  }
  return best
}

/** Divide the page by its own paper colour, so blank paper comes out white everywhere. */
function flatten(page: Img): Img {
  const { w, h } = page
  const S = 4
  const sw = Math.ceil(w / S)
  const sh = Math.ceil(h / S)
  const paper = [0, 1, 2].map((c) => {
    const small = new Float32Array(sw * sh)
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        let sum = 0
        let n = 0
        for (let v = y * S; v < Math.min(h, y * S + S); v++)
          for (let u = x * S; u < Math.min(w, x * S + S); u++) (sum += page.data[(v * w + u) * 4 + c]), n++
        small[y * sw + x] = sum / n
      }
    return spread(spread(small, sw, sh, 9, true), sw, sh, 9, false)
  })
  // Inside big coloured-in areas no paper is left to measure. Fit a gentle slope
  // of light over the whole page and use that wherever the paper looks too dark.
  const guess = paper.map((p) => slope(p, sw, sh))
  for (let i = 0; i < sw * sh; i++)
    if (paper.some((p, c) => p[i] < guess[c][i] * 0.6)) paper.forEach((p, c) => (p[i] = guess[c][i]))
  const soft = paper.map((p) => blur(blur(p, sw, sh, 5), sw, sh, 5))

  const out = makeImg(w, h)
  for (let y = 0; y < h; y++) {
    const v = clamp((y + 0.5) / S - 0.5, 0, sh - 1.001)
    const y0 = v | 0
    const fy = v - y0
    for (let x = 0; x < w; x++) {
      const u = clamp((x + 0.5) / S - 0.5, 0, sw - 1.001)
      const x0 = u | 0
      const fx = u - x0
      const i = y0 * sw + x0
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) {
        const p = soft[c]
        const white = (p[i] * (1 - fx) + p[i + 1] * fx) * (1 - fy) + (p[i + sw] * (1 - fx) + p[i + sw + 1] * fx) * fy
        out.data[o + c] = (page.data[o + c] / Math.max(8, white)) * 262
      }
      out.data[o + 3] = 255
    }
  }
  return out
}

/** Least-squares fit of 1, x, y, x², xy, y², ignoring the dark places. */
function slope(p: Float32Array, w: number, h: number): Float32Array {
  const basis = (x: number, y: number) => {
    const u = x / w - 0.5
    const v = y / h - 0.5
    return [1, u, v, u * u, u * v, v * v]
  }
  const sorted = Float32Array.from(p).sort()
  let k = [sorted[Math.floor(sorted.length * 0.7)], 0, 0, 0, 0, 0]
  for (let round = 0; round < 3; round++) {
    const a = Array.from({ length: 6 }, () => new Array<number>(7).fill(0))
    for (let y = 0; y < h; y += 4)
      for (let x = 0; x < w; x += 4) {
        const b = basis(x, y)
        const now = b.reduce((s, v, i) => s + v * k[i], 0)
        const v = p[y * w + x]
        if (v < now * 0.7) continue
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 6; j++) a[i][j] += b[i] * b[j]
          a[i][6] += b[i] * v
        }
      }
    for (let i = 0; i < 6; i++) a[i][i] += 1e-3
    for (let c = 0; c < 6; c++) {
      const d = a[c][c]
      for (let j = c; j < 7; j++) a[c][j] /= d
      for (let r = 0; r < 6; r++) if (r !== c) for (let j = 6; j >= c; j--) a[r][j] -= a[r][c] * a[c][j]
    }
    k = a.map((r) => r[6])
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const b = basis(x, y)
      out[y * w + x] = Math.max(1, b.reduce((s, v, i) => s + v * k[i], 0))
    }
  return out
}

function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const run = (from: Float32Array, lines: number, len: number, step: number, jump: number) => {
    const to = new Float32Array(from.length)
    for (let l = 0; l < lines; l++) {
      const s = l * jump
      const at = (k: number) => from[s + clamp(k, 0, len - 1) * step]
      let sum = 0
      for (let k = -r; k <= r; k++) sum += at(k)
      for (let k = 0; k < len; k++) {
        to[s + k * step] = sum / (2 * r + 1)
        sum += at(k + r + 1) - at(k - r)
      }
    }
    return to
  }
  return run(run(src, h, w, 1, w), w, h, w, 1)
}

/**
 * Cameras smear colour along the edge of a stroke. Small patches of one colour
 * that touch a bigger patch of another take the bigger patch's colour.
 */
function settle(label: Uint8Array, amount: Float32Array, w: number, h: number) {
  const src = label.slice()
  // Only places where two colours meet can change.
  const seam = new Uint8Array(w * h)
  for (let i = 0; i < src.length - w; i++) {
    if (!src[i]) continue
    if (src[i + 1] && src[i + 1] !== src[i]) seam[i] = 1
    if (src[i + w] && src[i + w] !== src[i]) seam[i] = 1
  }
  const mixed = spreadMask(seam, w, h, 3, 1)
  const vote = [0, 0, 0, 0, 0]
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      if (!src[i] || !mixed[i]) continue
      vote.fill(0)
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) vote[src[i + v * w + u]] += amount[i + v * w + u]
      let best = src[i]
      for (let c = 1; c < 5; c++) if (vote[c] > vote[best]) best = c
      label[i] = best
    }
  for (const color of [BLACK, RED, GREEN, BLUE]) {
    const { ids, list } = blobs(where(label, color), w, h)
    const small = list.map((b) => b.area < 160)
    const votes = new Map<number, number[]>()
    for (let i = w; i < label.length - w; i++) {
      const id = ids[i]
      if (!id || !small[id - 1]) continue
      let v = votes.get(id)
      if (!v) votes.set(id, (v = [0, 0, 0, 0, 0]))
      for (const j of [i - 1, i + 1, i - w, i + w]) if (label[j] !== color) v[label[j]]++
    }
    const next = new Map<number, number>()
    for (const [id, v] of votes) {
      const inkSides = v[1] + v[2] + v[3] + v[4]
      if (inkSides > v[0] * 0.35) next.set(id, v.indexOf(Math.max(v[1], v[2], v[3], v[4]), 1))
    }
    if (next.size) for (let i = 0; i < label.length; i++) if (next.has(ids[i])) label[i] = next.get(ids[i])!
  }
}
