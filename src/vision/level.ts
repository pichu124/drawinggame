import { BLACK, BLUE, GREEN, NONE, RED, clamp, makeImg, type Img, type Rect } from './image'
import { NEAR, turnInk, type InkPage } from './ink'
import { blobs, filled, spreadMask, where } from './morph'

export type Kind = 'monster' | 'spring' | 'treasure'

export interface Cutout {
  box: Rect
  /** Filled outline, box.w x box.h. */
  mask: Uint8Array
  sprite: Img
}

export interface Thing extends Cutout {
  kind: Kind
}

export interface Level {
  /** The page this was built from, set upright. */
  ink: InkPage
  w: number
  h: number
  cell: number
  cols: number
  rows: number
  /** Ground and platforms, one entry per cell. */
  solid: Uint8Array
  hero: Cutout | null
  frame: Rect | null
  things: Thing[]
}

export const CELL = 6
const KINDS: [number, Kind][] = [[RED, 'monster'], [GREEN, 'spring'], [BLUE, 'treasure']]

/**
 * Turn a page of ink into a level. If the hero's frame is in some other corner,
 * the photo was taken sideways or upside down, so the page is turned first,
 * unless someone has already turned it by hand (`turn: false`).
 * `heroBox` is a box someone drew around the hero by hand.
 */
export function buildLevel(ink: InkPage, { heroBox, turn = true }: { heroBox?: Rect; turn?: boolean } = {}): Level {
  let frame = heroBox ? null : findFrame(ink)
  if (!heroBox && !frame && turn) {
    let turned = ink
    for (let k = 0; k < 3 && !frame; k++) {
      turned = turnInk(turned)
      frame = findFrame(turned)
      if (frame) ink = turned
    }
  }
  const { w, h, label } = ink
  const left = label.slice() // ink not yet spoken for

  let hero: Cutout | null = null
  if (heroBox) {
    const own = new Uint8Array(w * h)
    each(heroBox, w, h, (i) => {
      if (label[i]) own[i] = 1
      left[i] = NONE
    })
    hero = cutout(ink, own, heroBox)
  } else if (frame) {
    const own = heroInk(ink, frame)
    hero = cutout(ink, own, grow(frame, 16))
    each(grow(frame, 14), w, h, (i) => (left[i] = NONE))
  }

  const blackMask = where(left, BLACK)
  const black = blobs(blackMask, w, h)
  const taken = new Set<number>()
  const things: Thing[] = []
  const own = new Uint8Array(w * h)
  for (const [color, kind] of KINDS) {
    const mask = where(left, color)
    const near = blobs(spreadMask(mask, w, h, NEAR, 1), w, h)
    const area = new Int32Array(near.list.length + 1)
    for (let i = 0; i < mask.length; i++) if (mask[i]) area[near.ids[i]]++
    for (const b of near.list) {
      if (area[b.id] < 130) continue
      own.fill(0)
      each({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, w, h, (i) => {
        if (mask[i] && near.ids[i] === b.id) own[i] = 1
      })
      // Black outlines and black eyes are part of the thing, not ground.
      const reachX = (b.x1 - b.x0) * 0.25 + 6
      const reachY = (b.y1 - b.y0) * 0.25 + 6
      for (const k of black.list) {
        if (taken.has(k.id)) continue
        if (k.x0 < b.x0 - reachX || k.x1 > b.x1 + reachX || k.y0 < b.y0 - reachY || k.y1 > b.y1 + reachY) continue
        if (k.x1 < b.x0 || k.x0 > b.x1 || k.y1 < b.y0 || k.y0 > b.y1) continue
        taken.add(k.id)
        each({ x: k.x0, y: k.y0, w: k.x1 - k.x0 + 1, h: k.y1 - k.y0 + 1 }, w, h, (i) => {
          if (black.ids[i] === k.id) own[i] = 1
        })
      }
      const pad = Math.ceil(Math.max(reachX, reachY)) + 1
      const c = cutout(ink, own, grow({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, pad))
      if (c) things.push({ kind, ...c })
    }
  }
  for (let i = 0; i < left.length; i++) if (black.ids[i] && taken.has(black.ids[i])) blackMask[i] = 0
  for (const b of black.list)
    if (b.area < 60) each({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, w, h, (i) => {
      if (black.ids[i] === b.id) blackMask[i] = 0
    })

  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  return { ink, w, h, cell: CELL, cols, rows, solid: grid(blackMask, w, h, cols, rows), hero, frame, things }
}

/** The page with everything that moves lifted off it. The empty frame stays, faintly. */
export function background(level: Level): Img {
  const { w, h, clean, label } = level.ink
  const out = makeImg(w, h)
  out.data.set(clean.data)
  const wipe = new Uint8Array(w * h)
  for (const c of level.hero ? [...level.things, level.hero] : level.things)
    for (let y = 0; y < c.box.h; y++)
      for (let x = 0; x < c.box.w; x++) if (c.mask[y * c.box.w + x]) wipe[(c.box.y + y) * w + c.box.x + x] = 1
  const soft = spreadMask(wipe, w, h, 5, 1)
  for (let i = 0; i < soft.length; i++) {
    if (!soft[i] || (label[i] === BLACK && !wipe[i] && level.solid[cellAt(level, i)])) continue
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = 255
  }
  if (level.frame)
    each(grow(level.frame, 14), w, h, (i) => {
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = 255 - (255 - out.data[i * 4 + c]) * 0.25
    })
  return out
}

const cellAt = (l: Level, i: number) => Math.floor(Math.floor(i / l.w) / CELL) * l.cols + Math.floor((i % l.w) / CELL)

const grow = (r: Rect, n: number): Rect => ({ x: r.x - n, y: r.y - n, w: r.w + n * 2, h: r.h + n * 2 })

function each(r: Rect, w: number, h: number, fn: (i: number) => void) {
  const x1 = Math.min(w, r.x + r.w)
  const y1 = Math.min(h, r.y + r.h)
  for (let y = Math.max(0, r.y); y < y1; y++) for (let x = Math.max(0, r.x); x < x1; x++) fn(y * w + x)
}

/** Which cells you can stand on. Short breaks in a line are joined. */
function grid(mask: Uint8Array, w: number, h: number, cols: number, rows: number): Uint8Array {
  const count = new Uint16Array(cols * rows)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (mask[y * w + x]) count[((y / CELL) | 0) * cols + ((x / CELL) | 0)]++
  const cells = Uint8Array.from(count, (n) => (n >= 9 ? 1 : 0))
  const out = cells.slice()
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!cells[y * cols + x]) continue
      // Join to the next cell with ink up to 5 cells right, on nearly the same row.
      for (let k = 2; k <= 5 && x + k < cols; k++)
        for (const dy of [0, -1, 1]) {
          const v = y + dy
          if (v < 0 || v >= rows || !cells[v * cols + x + k]) continue
          for (let u = 1; u < k; u++) out[(u * 2 < k ? y : v) * cols + x + u] = 1
          k = 9
          break
        }
    }
  return out
}

/** Cut the shape out of the page, inside included, with soft edges. */
function cutout(ink: InkPage, own: Uint8Array, area: Rect): Cutout | null {
  const { w, h, clean } = ink
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  each(area, w, h, (i) => {
    if (!own[i]) return
    const x = i % w
    const y = (i - x) / w
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  })
  if (x1 < 0 || x1 - x0 < 8 && y1 - y0 < 8) return null
  x0 = Math.max(0, x0 - 2)
  y0 = Math.max(0, y0 - 2)
  x1 = Math.min(w - 1, x1 + 2)
  y1 = Math.min(h - 1, y1 + 2)
  const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
  const small = new Uint8Array(box.w * box.h)
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) small[y * box.w + x] = own[(y + y0) * w + x + x0]
  const mask = filled(small, box.w, box.h, 4)
  const rim = spreadMask(mask, box.w, box.h, 2, 1)
  const sprite = makeImg(box.w, box.h)
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) {
      const i = y * box.w + x
      if (!rim[i]) continue
      const j = ((y + y0) * w + x + x0) * 4
      const r = clean.data[j]
      const g = clean.data[j + 1]
      const b = clean.data[j + 2]
      const inkiness = 1 - Math.min(r, g, b) / 255
      sprite.data.set([r, g, b, mask[i] ? 255 : clamp(inkiness * 2.5, 0, 1) * 255], i * 4)
    }
  return { box, mask, sprite }
}

/** Look for a hand-drawn box near the top left. Wobbly sides and open corners are fine. */
function findFrame({ w, h, label }: InkPage): Rect | null {
  const S = 8
  const cw = Math.floor(w / S)
  const ch = Math.floor(h / S)
  const long = Math.max(cw, ch)
  const mark = new Uint8Array(cw * ch)
  for (let y = 0; y < ch * S; y++)
    for (let x = 0; x < cw * S; x++) if (label[y * w + x]) mark[((y / S) | 0) * cw + ((x / S) | 0)] = 1

  // Running totals of ink within `slack` cells of each row and column.
  const sums = (slack: number) => {
    const row = new Int32Array((cw + 1) * ch)
    const col = new Int32Array(cw * (ch + 1))
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        let a = 0
        let b = 0
        for (let k = -slack; k <= slack; k++) {
          if (y + k >= 0 && y + k < ch) a |= mark[(y + k) * cw + x]
          if (x + k >= 0 && x + k < cw) b |= mark[y * cw + x + k]
        }
        row[y * (cw + 1) + x + 1] = row[y * (cw + 1) + x] + a
        col[(y + 1) * cw + x] = col[y * cw + x] + b
      }
    const across = (y: number, a: number, b: number) =>
      y < 0 || y >= ch ? 0 : (row[y * (cw + 1) + b + 1] - row[y * (cw + 1) + a]) / (b - a + 1)
    const down = (x: number, a: number, b: number) =>
      x < 0 || x >= cw ? 0 : (col[(b + 1) * cw + x] - col[a * cw + x]) / (b - a + 1)
    return { across, down }
  }
  const loose = sums(2)
  const tight = sums(0)
  const min = Math.round(long * 0.08)
  const max = Math.round(long * 0.42)
  let best = 0
  let found: Rect | null = null
  for (let x0 = 0; x0 < cw * 0.35; x0++)
    for (let x1 = x0 + min; x1 <= Math.min(cw - 1, x0 + max); x1++) {
      if ((x0 + x1) / 2 > cw * 0.42) break
      const tops: number[] = []
      for (let y = 0; y < ch * 0.62; y++) if (loose.across(y, x0, x1) >= 0.78) tops.push(y)
      for (const y0 of tops) {
        if (y0 > ch * 0.3) break
        for (const y1 of tops) {
          const wide = x1 - x0
          const tall = y1 - y0
          if (tall < min || tall > max || tall > wide * 2.2 || wide > tall * 2.2) continue
          const l = loose.down(x0, y0, y1)
          const r = loose.down(x1, y0, y1)
          if (l < 0.78 || r < 0.78) continue
          const mean = (l + r + loose.across(y0, x0, x1) + loose.across(y1, x0, x1)) / 4
          const crisp =
            (tight.down(x0, y0, y1) + tight.down(x1, y0, y1) + tight.across(y0, x0, x1) + tight.across(y1, x0, x1)) / 4
          const ring =
            (tight.down(x0 + 4, y0 + 4, y1 - 4) + tight.down(x1 - 4, y0 + 4, y1 - 4) +
              tight.across(y0 + 4, x0 + 4, x1 - 4) + tight.across(y1 - 4, x0 + 4, x1 - 4)) / 4
          if (ring > 0.45) continue
          // A stout hero can pass for a side of the frame, so the larger box wins.
          const score = mean + crisp * 0.5 - ring * 0.4 + ((wide + tall) / (2 * max)) * 1.5
          if (score > best) {
            best = score
            found = { x: x0 * S, y: y0 * S, w: (wide + 1) * S, h: (tall + 1) * S }
          }
        }
      }
    }
  return found
}

/** The ink inside the frame that is the hero, not the frame itself. */
function heroInk({ w, h, label }: InkPage, frame: Rect): Uint8Array {
  const area = grow(frame, 16)
  const near = new Uint8Array(w * h)
  each(area, w, h, (i) => {
    if (label[i]) near[i] = 1
  })
  const BAND = 20
  const inBand = (i: number) => {
    const x = i % w
    const y = (i - x) / w
    return x < frame.x + BAND || y < frame.y + BAND || x >= frame.x + frame.w - BAND || y >= frame.y + frame.h - BAND
  }
  const { ids, list } = blobs(near, w, h)
  const band = new Int32Array(list.length + 1)
  each(area, w, h, (i) => {
    if (ids[i] && inBand(i)) band[ids[i]]++
  })
  const own = new Uint8Array(w * h)
  each(area, w, h, (i) => {
    const b = list[ids[i] - 1]
    if (!b) return
    const share = band[b.id] / b.area
    if (share > 0.85) return
    const spans = b.x1 - b.x0 > frame.w * 0.9 || b.y1 - b.y0 > frame.h * 0.9
    if (share > 0.2 && spans && inBand(i)) return // the hero touches the frame: cut there
    own[i] = 1
  })
  return own
}
