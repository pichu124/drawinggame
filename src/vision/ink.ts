import { BLACK, BLUE, GREEN, NONE, RED, clamp, makeImg, type Img, type Ink } from './image'
import { blobs, filled, spread, spreadMask, where, type Blob } from './morph'
import { turnImg } from './warp'

/** The page after the pen colours have been read. */
export interface InkPage {
  w: number
  h: number
  /** NONE, BLACK, RED, GREEN or BLUE for every pixel. */
  label: Uint8Array
  /** The child's drawing with the lamp's colour and the shadows taken out. */
  clean: Img
  /** Printed squares, or something else that covers the page, are still in the way. */
  lines?: boolean
  /** Yellow: part of the picture, but of no pen. Missing when the page has none. */
  yellow?: Uint8Array
}

const EDGE = 6
/** How far on to the page a strip of table may reach, and a finger. */
const STRIP = 30
const TIP = 300
/** Printed lines darker than this look too much like pen. */
const TOO_DARK = 0.6
/** Only used while a page is being read. */
const YELLOW = 5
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
  for (let i = 0; i < n; i++) amount[i] = Math.max(take[0][i], take[1][i], take[2][i])
  const print = printed(amount, w, h)
  const weak = Math.max(WEAK, print * 1.1)
  const strong = Math.max(STRONG, print * 1.3)
  const hue = new Float32Array(n)
  const vivid = new Float32Array(n)
  const mask = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const r = take[0][i]
    const g = take[1][i]
    const b = take[2][i]
    const hi = amount[i]
    if (hi < weak) continue
    mask[i] = 1
    const lo = Math.min(r, g, b)
    vivid[i] = (hi - lo) / hi
    hue[i] = hueOf(1 - r, 1 - g, 1 - b)
  }
  const strips = tableStrips(mask.map((m, i) => (m && (vivid[i] < 0.75 || amount[i] < 0.6) ? 1 : 0)), w, h)
  wipe(clean, mask, strips)
  wipe(clean, mask, fingertips(mask, hue, vivid, amount, w, h, strips ? STRIP : 0))

  const tally = new Float32Array(360)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (x < EDGE || y < EDGE || x >= w - EDGE || y >= h - EDGE) mask[i] = 0
      else if (mask[i] && vivid[i] > 0.35 && amount[i] > STRONG) tally[hue[i] | 0] += amount[i]
    }
  const split = greenBlueSplit(tally)
  const label = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (mask[i]) label[i] = penOf(hue[i], vivid[i], split)

  // Drop faint smudges, dust, and slivers of table along the edge of the page.
  const { ids, list } = blobs(mask, w, h)
  const peak = new Float32Array(list.length + 1)
  const black = new Int32Array(list.length + 1)
  for (let i = 0; i < n; i++) {
    if (!ids[i]) continue
    if (amount[i] > peak[ids[i]]) peak[ids[i]] = amount[i]
    if (label[i] === BLACK) black[ids[i]]++
  }
  const keep = list.map((b) => {
    const rim = b.x1 < 18 || b.y1 < 18 || b.x0 > w - 19 || b.y0 > h - 19 || (isScrap(b, w, h) && black[b.id] > b.area / 2)
    return b.area >= 40 && peak[b.id] >= strong && !rim
  })
  for (let i = 0; i < n; i++) if (ids[i] && !keep[ids[i] - 1]) label[i] = NONE

  settle(label, amount, w, h)
  // Yellow is no pen: a sun or a lamp is only there to look at.
  const yellow = where(label, YELLOW)
  const ink: InkPage = { w, h, label, clean }
  if (print > TOO_DARK) ink.lines = true
  if (!yellow.includes(1)) return ink
  for (let i = 0; i < n; i++) if (yellow[i]) label[i] = NONE
  return { ...ink, yellow }
}

/**
 * How dark the lines printed on this paper are, or 0 for plain paper. A drawing
 * leaves much of the page empty; squares and ruled lines leave no part of it so.
 */
function printed(amount: Float32Array, w: number, h: number): number {
  const S = 48
  const LEVELS = 50
  const tw = Math.floor(w / S)
  const th = Math.floor(h / S)
  const tally = new Uint16Array(tw * th * LEVELS)
  for (let y = 0; y < th * S; y++)
    for (let x = 0; x < tw * S; x++) tally[(((y / S) | 0) * tw + ((x / S) | 0)) * LEVELS + Math.min(LEVELS - 1, (amount[y * w + x] * LEVELS) | 0)]++
  const darkest: number[] = []
  for (let t = 0; t < tw * th; t++) {
    // The darkest hundredth, so that no speck of dust counts.
    let k = LEVELS
    for (let sum = 0; sum < (S * S) / 100; sum += tally[t * LEVELS + --k]);
    darkest.push((k + 1) / LEVELS)
  }
  darkest.sort((a, b) => a - b)
  return darkest[Math.floor(darkest.length * 0.3)] > WEAK ? darkest[darkest.length >> 1] : 0
}

/** Take something that is not a drawing off the page. */
function wipe(clean: Img, mask: Uint8Array, what: Uint8Array | null) {
  if (!what) return
  for (let i = 0; i < mask.length; i++) if (what[i]) (mask[i] = 0), clean.data.fill(255, i * 4, i * 4 + 4)
}

/**
 * Corners set a little outside the paper leave a strip of table along the edge.
 * Such a strip starts right at the edge and is about as wide all along, so only
 * that much is taken, and lines that run on into the page stay. So does anything
 * as vivid as a pen: lava drawn along the edge, say.
 */
function tableStrips(mask: Uint8Array, w: number, h: number): Uint8Array | null {
  const AROUND = 75
  let out: Uint8Array | null = null
  for (const [start, along, inward, len] of [[0, 1, w, w], [(h - 1) * w, 1, -w, w], [0, w, 1, h], [w - 1, w, -1, h]]) {
    const deep = new Uint8Array(len)
    for (let t = 0; t < len; t++) while (deep[t] <= STRIP && mask[start + t * along + deep[t] * inward]) deep[t]++
    const tally = new Int32Array(STRIP + 2)
    const strip = new Uint8Array(len)
    let long = 0
    for (let t = -AROUND; t < len; t++) {
      if (t + AROUND < len) tally[deep[t + AROUND]]++
      if (t > AROUND) tally[deep[t - AROUND - 1]]--
      if (t < 0) continue
      const all = Math.min(len - 1, t + AROUND) - Math.max(0, t - AROUND) + 1
      const shallow = all - tally[STRIP + 1]
      if (shallow < all * 0.3) continue
      let d = 0
      for (let sum = tally[0]; sum < shallow * 0.6; sum += tally[++d]);
      if (d < 3) continue
      // The edge of the paper is straight. The edge of a line drawn by hand is not.
      let even = 0
      for (let k = d - 2; k <= Math.min(STRIP, d + 2); k++) even += tally[k]
      if (even < shallow * 0.7) continue
      strip[t] = d + 4
      long++
    }
    // One side of the hero's box, cut by the edge of the photo, is shorter.
    if (long < len * 0.35) continue
    out ??= new Uint8Array(w * h)
    for (let t = 0; t < len; t++) for (let k = 0; k < strip[t]; k++) out[start + t * along + k * inward] = 1
  }
  return out
}

/** A finger that holds the paper down: a solid patch of skin that comes in over the edge, or to within `gap` of it. */
function fingertips(
  mask: Uint8Array, hue: Float32Array, vivid: Float32Array, amount: Float32Array, w: number, h: number, gap: number,
): Uint8Array | null {
  const S = 4
  const sw = Math.ceil(w / S)
  const sh = Math.ceil(h / S)
  const count = new Uint8Array(sw * sh)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      // Skin is duller than a red or orange pen, or else much paler.
      if (mask[i] && hue[i] > 5 && hue[i] < 45 && vivid[i] > 0.28 && (vivid[i] < 0.85 || amount[i] < 0.5)) count[((y / S) | 0) * sw + ((x / S) | 0)]++
    }
  const skin = filled(Uint8Array.from(count, (c) => (c >= 8 ? 1 : 0)), sw, sh, 1)
  const THIN = 3
  const thick = spreadMask(skin, sw, sh, THIN, 0)
  const { ids, list } = blobs(thick, sw, sh)
  const tip = list.map((b) => {
    const off = [b.x0, b.y0, sw - 1 - b.x1, sh - 1 - b.y1]
    const wide = Math.min(b.x1 - b.x0, b.y1 - b.y0) * S
    return Math.min(...off) * S <= gap + (THIN + 1) * S && wide < 150 && Math.max(b.x1 - b.x0, b.y1 - b.y0) * S < TIP
  })
  if (!tip.includes(true)) return null
  const near = spreadMask(Uint8Array.from(ids, (id) => (id && tip[id - 1] ? 1 : 0)), sw, sh, THIN * 2, 1)
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = near[((y / S) | 0) * sw + ((x / S) | 0)]
  return out
}

/** A crumb that comes in over the edge, such as a corner of a shadow. */
const isScrap = (b: Blob, w: number, h: number) =>
  (b.x0 <= EDGE || b.y0 <= EDGE || b.x1 >= w - 1 - EDGE || b.y1 >= h - 1 - EDGE) && Math.max(b.x1 - b.x0, b.y1 - b.y0) < 32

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
  let yellow: Uint8Array | undefined
  if (ink.yellow) {
    yellow = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) yellow[x * h + (h - 1 - y)] = ink.yellow[y * w + x]
  }
  return { w: h, h: w, label, clean: turnImg(ink.clean), yellow }
}

function hueOf(r: number, g: number, b: number): number {
  const hi = Math.max(r, g, b)
  const d = hi - Math.min(r, g, b)
  if (d <= 0) return 0
  const t = hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return Math.min(359.9, (t * 60 + 360) % 360)
}

function penOf(hue: number, vivid: number, split: number): number {
  // Dull brown stands for earth and wood. A red or orange pen is far more vivid.
  if (vivid < (hue > 12 && hue < 48 ? 0.58 : 0.28)) return BLACK
  if (hue > 41 && hue < 68) return YELLOW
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
  const guess = slope(paper, sw, sh)
  for (let i = 0; i < sw * sh; i++) {
    const left = paper.map((p, c) => p[i] / guess[c][i])
    const lo = Math.min(...left)
    // A shadow takes about the same share of every colour, blue the least, and never as much as black ink does.
    const shade = lo > Math.max(...left) * (left[2] > left[0] ? 0.65 : 0.78)
    if (lo < (shade ? 0.38 : 0.75)) paper.forEach((p, c) => (p[i] = guess[c][i]))
  }
  // Smooth, but never much lighter than what was measured, or a shadow would get a dark rim.
  const soft = paper.map((p) => blur(blur(p, sw, sh, 5), sw, sh, 5).map((v, i) => Math.min(v, p[i] * 1.03)))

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

/** Least-squares fit of 1, x, y, x², xy, y² to each colour, ignoring places where any of them is dark. */
function slope(paper: Float32Array[], w: number, h: number): Float32Array[] {
  const basis = (x: number, y: number) => {
    const u = x / w - 0.5
    const v = y / h - 0.5
    return [1, u, v, u * u, u * v, v * v]
  }
  const at = (k: number[], b: number[]) => b[0] * k[0] + b[1] * k[1] + b[2] * k[2] + b[3] * k[3] + b[4] * k[4] + b[5] * k[5]
  let fit = paper.map((p) => [Float32Array.from(p).sort()[Math.floor(p.length * 0.7)], 0, 0, 0, 0, 0])
  for (let round = 0; round < 3; round++) {
    const a = Array.from({ length: 6 }, () => new Array<number>(9).fill(0))
    for (let y = 0; y < h; y += 4)
      for (let x = 0; x < w; x += 4) {
        const b = basis(x, y)
        const i = y * w + x
        if (paper.some((p, c) => p[i] < at(fit[c], b) * 0.7)) continue
        for (let r = 0; r < 6; r++) {
          for (let c = 0; c < 6; c++) a[r][c] += b[r] * b[c]
          for (let c = 0; c < 3; c++) a[r][6 + c] += b[r] * paper[c][i]
        }
      }
    for (let i = 0; i < 6; i++) a[i][i] += 1e-3
    for (let c = 0; c < 6; c++) {
      const d = a[c][c]
      for (let j = c; j < 9; j++) a[c][j] /= d
      for (let r = 0; r < 6; r++) if (r !== c) for (let j = 8; j >= c; j--) a[r][j] -= a[r][c] * a[c][j]
    }
    fit = fit.map((_, c) => a.map((r) => r[6 + c]))
  }
  return fit.map((k) => {
    const out = new Float32Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.max(1, at(k, basis(x, y)))
    return out
  })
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
  const vote = [0, 0, 0, 0, 0, 0]
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      if (!src[i] || !mixed[i]) continue
      vote.fill(0)
      for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) vote[src[i + v * w + u]] += amount[i + v * w + u]
      let best = src[i]
      for (let c = 1; c < 6; c++) if (vote[c] > vote[best]) best = c
      label[i] = best
    }
  for (const color of [BLACK, RED, GREEN, BLUE, YELLOW]) {
    const { ids, list } = blobs(where(label, color), w, h)
    const small = list.map((b) => b.area < 160)
    const votes = new Map<number, number[]>()
    for (let i = w; i < label.length - w; i++) {
      const id = ids[i]
      if (!id || !small[id - 1]) continue
      let v = votes.get(id)
      if (!v) votes.set(id, (v = [0, 0, 0, 0, 0, 0]))
      for (const j of [i - 1, i + 1, i - w, i + w]) if (label[j] !== color) v[label[j]]++
    }
    const next = new Map<number, number>()
    for (const [id, v] of votes) {
      const inkSides = v[1] + v[2] + v[3] + v[4] + v[5]
      if (inkSides > v[0] * 0.35) next.set(id, v.indexOf(Math.max(v[1], v[2], v[3], v[4], v[5]), 1))
    }
    if (next.size) for (let i = 0; i < label.length; i++) if (next.has(ids[i])) label[i] = next.get(ids[i])!
  }
}
