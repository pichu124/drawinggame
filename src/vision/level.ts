import { BLACK, BLUE, GREEN, NONE, RED, clamp, makeImg, type Img, type Rect } from './image'
import { NEAR, turnInk, type InkPage } from './ink'
import { blobs, filled, spreadMask, where, type Blob } from './morph'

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
  /** The box someone drew around the hero by hand, if they did. */
  picked?: Rect
}

export const CELL = 6
/** How far a hat, a foot or a crooked frame may stick out of the frame's box. */
const POKE = 60
const KINDS: [number, Kind][] = [[RED, 'monster'], [GREEN, 'spring'], [BLUE, 'treasure']]

/**
 * Turn a page of ink into a level. If the hero's frame is in some other corner,
 * and the ground lies flat at the bottom that way up, the photo was taken sideways
 * or upside down, so the page is turned first. With `turn: false` it never is:
 * someone has turned it by hand, or it is a later page, which needs no frame.
 * `heroBox` is a box someone drew around the hero by hand.
 */
export function buildLevel(ink: InkPage, { heroBox, turn = true }: { heroBox?: Rect; turn?: boolean } = {}): Level {
  let frame = findFrame(ink)
  if (!heroBox && !frame && turn) {
    let turned = ink
    for (let k = 0; k < 3 && !frame; k++) {
      turned = turnInk(turned)
      frame = findFrame(turned)
      // A house or a window is a box too, so the ground has the last word.
      if (frame && !groundBelow(turned, frame)) frame = null
      if (frame) ink = turned
    }
  }
  const { w, h, label } = ink
  const left = label.slice() // ink not yet spoken for

  const inked = new Uint8Array(w * h)
  for (let i = 0; i < inked.length; i++) if (label[i] || ink.yellow?.[i]) inked[i] = 1
  const shapes = blobs(inked, w, h)
  let hero: Cutout | null = null
  if (heroBox) {
    // Any drawn frame around the picked hero must not become walls.
    const cx = heroBox.x + heroBox.w / 2
    const cy = heroBox.y + heroBox.h / 2
    if (!frame || !holds(frame, cx, cy)) frame = shapeAround(shapes.list, heroBox, w * h)
    const own = new Uint8Array(w * h)
    const inFrame = frame && heroInk(ink, inked, frame, shapes)
    let any = false
    if (inFrame) each(heroBox, w, h, (i) => {
      if (inFrame[i]) own[i] = 1, any = true
    })
    if (!any) each(heroBox, w, h, (i) => (own[i] = inked[i]))
    hero = cutout(ink, own, heroBox)
    each(heroBox, w, h, (i) => (left[i] = NONE))
  } else if (frame) {
    hero = cutout(ink, heroInk(ink, inked, frame, shapes), grow(frame, POKE))
  }
  if (frame) {
    each(grow(frame, 14), w, h, (i) => (left[i] = NONE))
    const own = ownShapes(shapes.list, frame)
    each(grow(frame, POKE), w, h, (i) => {
      if (own.has(shapes.ids[i])) left[i] = NONE
    })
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
      // Nothing a child draws goes all round the page. That is the table, or printed lines.
      if (b.x1 - b.x0 > w * 0.85 && b.y1 - b.y0 > h * 0.85) continue
      own.fill(0)
      each({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, w, h, (i) => {
        if (mask[i] && near.ids[i] === b.id) own[i] = 1
      })
      // Black outlines and black eyes are part of the thing, not ground.
      // A line it merely stands on stays ground.
      const reachX = (b.x1 - b.x0) * 0.25 + 6
      const reachY = (b.y1 - b.y0) * 0.25 + 6
      const x0 = b.x0 + NEAR
      const x1 = b.x1 - NEAR
      const y0 = b.y0 + NEAR
      const y1 = b.y1 - NEAR
      for (const k of black.list) {
        if (taken.has(k.id)) continue
        const inside = k.x0 >= x0 - 3 && k.x1 <= x1 + 3 && k.y0 >= y0 - 3 && k.y1 <= y1 + 3
        const around =
          k.x0 <= x0 + 4 && k.x1 >= x1 - 4 && k.y0 <= y0 + 4 && k.y1 >= y1 - 4 &&
          k.x0 >= b.x0 - reachX && k.x1 <= b.x1 + reachX && k.y0 >= b.y0 - reachY && k.y1 <= b.y1 + reachY
        if (!inside && !around) continue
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
  return { ink, w, h, cell: CELL, cols, rows, solid: grid(blackMask, w, h, cols, rows), hero, frame, things, picked: heroBox }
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

const holds = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h

/** Shapes that start inside the frame's box and end not far outside it. */
function ownShapes(list: Blob[], frame: Rect): Set<number> {
  const far = grow(frame, POKE)
  const own = new Set<number>()
  for (const b of list) {
    if (b.x0 < far.x || b.y0 < far.y || b.x1 >= far.x + far.w || b.y1 >= far.y + far.h) continue
    if (b.x1 < frame.x + 4 || b.y1 < frame.y + 4 || b.x0 >= frame.x + frame.w - 4 || b.y0 >= frame.y + frame.h - 4) continue
    own.add(b.id)
  }
  return own
}

/** The smallest drawn shape that goes all the way round a box, if it is not half the page. */
function shapeAround(list: Blob[], r: Rect, pageArea: number): Rect | null {
  let best: Rect | null = null
  for (const b of list) {
    const box = { x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }
    if (box.x > r.x || box.y > r.y || b.x1 < r.x + r.w || b.y1 < r.y + r.h) continue
    if (box.w * box.h < pageArea * 0.5 && (!best || box.w * box.h < best.w * best.h)) best = box
  }
  return best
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
function findFrame({ w, h, label, yellow }: InkPage): Rect | null {
  const S = 8
  const cw = Math.floor(w / S)
  const ch = Math.floor(h / S)
  const long = Math.max(cw, ch)
  const mark = new Uint8Array(cw * ch)
  for (let y = 0; y < ch * S; y++)
    for (let x = 0; x < cw * S; x++) if (label[y * w + x] || yellow?.[y * w + x]) mark[((y / S) | 0) * cw + ((x / S) | 0)] = 1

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

/** Whether the longest black lines on this page, the frame left out, lie flat and in the lower half. */
function groundBelow({ w, h, label }: InkPage, frame: Rect): boolean {
  const S = 8
  const cw = Math.floor(w / S)
  const ch = Math.floor(h / S)
  const mark = new Uint8Array(cw * ch)
  for (let y = 0; y < ch * S; y++)
    for (let x = 0; x < cw * S; x++) if (label[y * w + x] === BLACK) mark[((y / S) | 0) * cw + ((x / S) | 0)] = 1
  const own = grow(frame, 16)
  each({ x: Math.floor(own.x / S), y: Math.floor(own.y / S), w: Math.ceil(own.w / S), h: Math.ceil(own.h / S) }, cw, ch, (i) => (mark[i] = 0))

  /** How long a line has run when it gets to each cell. It may drift a little to either side. */
  const runs = (lines: number, len: number, step: number, jump: number) => {
    const run = new Uint16Array(cw * ch)
    for (let k = 0; k < len; k++)
      for (let l = 0; l < lines; l++) {
        const i = k * step + l * jump
        if (!mark[i]) continue
        let before = 0
        if (k) for (let d = -1; d <= 1; d++) if (l + d >= 0 && l + d < lines) before = Math.max(before, run[i - step + d * jump])
        run[i] = before + 1
      }
    return run
  }
  const flat = runs(ch, cw, 1, cw)
  const long = Math.max(...flat)
  const tall = Math.max(...runs(cw, ch, cw, 1))
  if (Math.max(long, tall) < 12) return true // no ground to go by
  let low = flat.length - 1
  while (flat[low] < long * 0.8) low--
  return long >= tall && low >= (cw * ch) / 2
}

/** The ink inside the frame that is the hero, not the frame itself. */
function heroInk({ w, h, label }: InkPage, inked: Uint8Array, frame: Rect, shapes: { ids: Int32Array; list: Blob[] }): Uint8Array {
  const area = grow(frame, POKE)
  const close = grow(frame, 16)
  const mine = ownShapes(shapes.list, frame)
  const near = new Uint8Array(w * h)
  each(area, w, h, (i) => {
    if (inked[i] && (mine.has(shapes.ids[i]) || holds(close, i % w, Math.floor(i / w)))) near[i] = 1
  })
  const line = frameLine(near, w, h, frame)
  const BAND = 20
  const inBand = (i: number) => {
    const x = i % w
    const y = (i - x) / w
    return line[i] || x < frame.x + BAND || y < frame.y + BAND || x >= frame.x + frame.w - BAND || y >= frame.y + frame.h - BAND
  }
  const { ids, list } = blobs(near, w, h)
  const band = new Int32Array(list.length + 1)
  each(area, w, h, (i) => {
    if (ids[i] && inBand(i)) band[ids[i]]++
  })
  // Whichever colour fills most of the band is the frame's.
  const tally = [0, 0, 0, 0, 0]
  each(close, w, h, (i) => {
    if (label[i] && inBand(i)) tally[label[i]]++
  })
  const frameColor = tally.indexOf(Math.max(...tally))
  const own = new Uint8Array(w * h)
  each(area, w, h, (i) => {
    const b = list[ids[i] - 1]
    if (!b) return
    const share = band[b.id] / b.area
    if (share > 0.85) return
    const spans = b.x1 - b.x0 > frame.w * 0.9 || b.y1 - b.y0 > frame.h * 0.9
    // The hero touches the frame: cut there, unless the hero is another colour.
    if (share > 0.2 && spans && inBand(i) && label[i] === frameColor) return
    own[i] = 1
  })
  return own
}

/** A frame's line that is too thick for a fixed band: what comes first on the way in from each side. */
function frameLine(near: Uint8Array, w: number, h: number, f: Rect): Uint8Array {
  const out = new Uint8Array(w * h)
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && near[y * w + x] === 1
  const sides = [
    { x: f.x - 16, y: f.y, along: [0, 1], inward: [1, 0], len: f.h },
    { x: f.x + f.w + 15, y: f.y, along: [0, 1], inward: [-1, 0], len: f.h },
    { x: f.x, y: f.y - 16, along: [1, 0], inward: [0, 1], len: f.w },
    { x: f.x, y: f.y + f.h + 15, along: [1, 0], inward: [0, -1], len: f.w },
  ]
  for (const { x, y, along: [ax, ay], inward: [dx, dy], len } of sides) {
    const runs: [number, number][] = []
    for (let t = 0; t < len; t++) {
      const go = (d: number) => at(x + ax * t + dx * d, y + ay * t + dy * d)
      let from = 0
      while (from < 40 && !go(from)) from++
      let to = from
      while (to < 120 && go(to)) to++
      runs.push([from, to])
    }
    const thick = runs.map(([a, b]) => b - a).sort((a, b) => a - b)[len >> 1]
    if (thick < 14) continue
    // Where the hero touches the frame the run is too long: cut it at the usual thickness.
    runs.forEach(([a, b], t) => {
      const end = b - a > thick * 1.5 + 4 ? a + thick + 2 : b
      for (let d = a; d < end; d++) out[(y + ay * t + dy * d) * w + x + ax * t + dx * d] = 1
    })
  }
  return out
}
