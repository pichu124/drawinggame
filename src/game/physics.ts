import type { Rect } from '../vision/image'
import type { Cutout, Kind, Level } from '../vision/level'

/** The rules of the game, with no graphics, so they can be tested. Units are page pixels and seconds. */
export const DT = 1 / 120

const RUN = 300
const ACCEL = 2600
const GRAVITY = 2700
const JUMP = 1170
/** A little less than the highest jump. */
const JUMP_REACH = 225
const SPRING = 1620
const FALL_MAX = 1300
const COYOTE = 0.1
const BUFFER = 0.13
const STEP_UP = 24
const STEP_DOWN = 16
const WALL_CELLS = 6
const HERO_H = 92
const HERO_W = 112

export interface Input {
  left: boolean
  right: boolean
  jump: boolean
}

/**
 * How a monster moves. It depends only on the time, so a run can be played back exactly.
 * Walkers go between `lo` and `hi`, `lift` being the ground's height at each step.
 */
export type Move =
  | { kind: 'walk'; lo: number; hi: number; speed: number; lift: Float32Array }
  | { kind: 'fly'; up: number; down: number; speed: number }

export interface Body {
  kind: Kind
  box: Rect
  mask: Uint8Array
  move?: Move
  /** Monsters: how far a hop goes, down for those in the air. */
  hop: number
}

export interface World {
  w: number
  h: number
  cell: number
  cols: number
  rows: number
  solid: Uint8Array
  /** Cells in tall, solid stretches: these block from the side and from below. */
  wall: Uint8Array
  things: Body[]
  /** Size the hero is drawn at. */
  hero: { w: number; h: number }
  half: number
  tall: number
  spawn: { x: number; y: number }
  /** True when the bottom of the paper holds the hero up. */
  floor: boolean
  /** The page ends at its right side, not at the last treasure. */
  exit: boolean
}

export interface State {
  /** Seconds since the start. */
  t: number
  x: number
  /** Where the feet are. */
  y: number
  vx: number
  vy: number
  grounded: boolean
  coyote: number
  buffer: number
  held: boolean
  rising: boolean
  face: 1 | -1
  taken: boolean[]
  /** For each thing, seconds until it can hop again. */
  hops: number[]
  /** Seconds since the way out opened, or -1. Nothing hurts any more by then. */
  open: number
  status: 'play' | 'lost' | 'won'
}

export type Event =
  | { type: 'jump' | 'land' | 'open' | 'won' }
  | { type: 'lost'; how: 'monster' | 'fell' }
  | { type: 'bounce' | 'collect'; thing: number }

export interface Options {
  /** Monsters stay where they were drawn. */
  still?: boolean
  /** Used when this page has no hero of its own. */
  hero?: Cutout | null
  /** Another page follows, or there is nothing to find: walk off the right side. */
  exit?: boolean
}

/** If the way out cannot be reached, move on anyway after this long. */
const OPEN_MAX = 9
/** The same for a page with nothing to find. */
const BARE_MAX = 60

export function makeWorld(level: Level, { still, hero: guest, exit = false }: Options = {}): World {
  const { w, h, cell, cols, rows, solid } = level
  const wall = new Uint8Array(cols * rows)
  for (let x = 0; x < cols; x++)
    for (let y = 0; y < rows; ) {
      let n = 0
      while (y + n < rows && solid[(y + n) * cols + x]) n++
      if (n >= WALL_CELLS) for (let k = 0; k < n; k++) wall[(y + k) * cols + x] = 1
      y += n + 1
    }

  const art = (level.hero ?? guest)?.box ?? { w: 60, h: 92 }
  const scale = Math.min(HERO_H / art.h, HERO_W / art.w)
  const hero = { w: art.w * scale, h: art.h * scale }
  const world: World = {
    w, h, cell, cols, rows, solid, wall, hero,
    things: level.things.map(({ kind, box, mask }) => ({ kind, box, mask, hop: 0 })),
    half: Math.min(24, Math.max(12, hero.w * 0.3)),
    tall: Math.max(46, hero.h * 0.92),
    spawn: { x: 0, y: 0 },
    floor: paperIsFloor(level), exit,
  }
  for (const t of world.things) if (t.kind === 'monster') shrink(world, t)
  world.spawn = findSpawn(world, level.frame ?? level.hero?.box ?? { x: w * 0.04, y: 0, w: w * 0.1, h: h * 0.14 })
  for (const t of world.things) {
    if (t.kind !== 'monster') continue
    if (!still) t.move = moveFor(world, t)
    const foot = t.box.y + t.box.h
    const drop = (surface(world, t.box.x + t.box.w / 2, foot - 30, h) ?? h) - foot - (t.move?.kind === 'fly' ? t.move.down : 0) - 12
    t.hop = drop > 40 ? Math.min(HOP_HIGH, drop) : -Math.min(HOP_HIGH, Math.max(16, roomAbove(world, t.box) - 12))
  }
  return world
}

export function start(world: World): State {
  return {
    t: 0, ...world.spawn, vx: 0, vy: 0, grounded: false, coyote: 0, buffer: 0, held: false, rising: false, face: 1,
    taken: world.things.map(() => false), hops: world.things.map(() => 0), open: -1, status: 'play',
  }
}

/** Advance by DT. Changes `s` and reports what happened. */
export function step(world: World, s: State, input: Input): Event[] {
  if (s.status !== 'play') return []
  const events: Event[] = []
  s.t += DT
  if (s.hops.some(Boolean)) s.hops = s.hops.map((v) => Math.max(0, v - DT))

  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0)
  if (dir) s.face = dir as 1 | -1
  const goal = dir * RUN
  const change = ACCEL * DT * (s.grounded ? 1 : 0.7)
  s.vx += Math.max(-change, Math.min(change, goal - s.vx))

  s.buffer = input.jump && !s.held ? BUFFER : Math.max(0, s.buffer - DT)
  s.held = input.jump
  s.coyote = s.grounded ? COYOTE : Math.max(0, s.coyote - DT)
  if (s.buffer > 0 && s.coyote > 0) {
    s.vy = -JUMP
    s.grounded = false
    s.rising = true
    s.buffer = s.coyote = 0
    events.push({ type: 'jump' })
  }
  if (s.rising && !input.jump && s.vy < -JUMP * 0.55) s.vy = -JUMP * 0.55
  if (s.vy >= 0) s.rising = false

  moveAcross(world, s, s.vx * DT)
  if (s.grounded) {
    const top = surface(world, s.x, s.y - STEP_UP, s.y + STEP_DOWN)
    if (top !== null) s.y = top
    else if (!(world.floor && s.y >= world.h - 3)) s.grounded = false
  }
  if (!s.grounded) {
    s.vy = Math.min(FALL_MAX, s.vy + GRAVITY * DT)
    moveDown(world, s, s.vy * DT, events)
  }

  for (let i = 0; i < world.things.length; i++) {
    if (s.taken[i]) continue
    const t = world.things[i]
    const by = shift(world, s, i)
    if (t.kind === 'treasure') {
      if (touches(world, s, t, by, 1.15, 0, 1) < 1) continue
      s.taken[i] = true
      events.push({ type: 'collect', thing: i })
      if (world.things.every((o, k) => o.kind !== 'treasure' || s.taken[k])) {
        if (world.exit) {
          s.open = 0
          events.push({ type: 'open' })
          continue
        }
        s.status = 'won'
        events.push({ type: 'won' })
        return events
      }
    } else if (t.kind === 'monster') {
      if (s.open >= 0 || touches(world, s, t, by, 0.75, 0.04, 0.9) < 6) continue
      s.status = 'lost'
      events.push({ type: 'lost', how: 'monster' })
      return events
    } else if (s.vy >= 0 && touches(world, s, t, by, 0.8, 0, 0.4) >= 4) {
      s.vy = -SPRING
      s.grounded = false
      s.rising = false
      s.coyote = 0
      events.push({ type: 'bounce', thing: i })
    }
  }

  if (world.exit) {
    if (s.open >= 0) s.open += DT
    const bare = !world.things.some((t) => t.kind === 'treasure')
    const out = s.x >= world.w - world.half - 2 && (s.open >= 0 || bare)
    if (out || s.open > OPEN_MAX || (s.open >= 0 && s.y > world.h + 60) || (bare && s.t > BARE_MAX)) {
      s.status = 'won'
      events.push({ type: 'won' })
      return events
    }
  }
  if (s.y > world.h + 60) {
    s.status = 'lost'
    events.push({ type: 'lost', how: 'fell' })
  }
  return events
}

const HOP_HIGH = 125
const HOP_TIME = 0.75
const HOP_REST = 0.6

/** A second player's move: make a monster jump. False when it cannot just now. */
export function hop(world: World, s: State, i: number): boolean {
  if (s.status !== 'play' || world.things[i]?.kind !== 'monster' || s.hops[i]) return false
  s.hops = s.hops.map((v, k) => (k === i ? HOP_TIME + HOP_REST : v))
  return true
}

const spot = { x: 0, y: 0 }
/** How far a thing has moved from where it was drawn. The answer is reused by the next call. */
export function shift(world: World, s: State, i: number): { x: number; y: number } {
  spot.x = spot.y = 0
  const m = world.things[i].move
  if (m?.kind === 'walk') {
    // To and fro at a steady pace, starting from the drawn place.
    const span = m.hi - m.lo
    const d = (s.t * m.speed - m.lo) % (span * 2)
    const along = d < span ? d : span * 2 - d
    spot.x = m.lo + along
    const a = Math.floor(along)
    spot.y = m.lift[a] + ((m.lift[a + 1] ?? m.lift[a]) - m.lift[a]) * (along - a)
  } else if (m?.kind === 'fly') {
    const mid = (m.down - m.up) / 2
    const reach = (m.down + m.up) / 2
    spot.y = mid + reach * Math.sin((s.t * m.speed) / reach - Math.asin(mid / reach))
  }
  const p = 1 - (s.hops[i] - HOP_REST) / HOP_TIME
  if (p > 0 && p < 1) spot.y += world.things[i].hop * 4 * p * (1 - p)
  return spot
}

/** How far a thing can rise before it meets something drawn, or the top of the page. */
function roomAbove(world: World, box: Rect): number {
  const { cell } = world
  const c1 = Math.floor((box.x + box.w) / cell)
  // Ground it stands on may poke into the lower half of its box.
  for (let row = Math.floor((box.y + box.h / 2) / cell); row >= 0; row--)
    for (let col = Math.floor(box.x / cell); col <= c1; col++) if (isSet(world, world.solid, col, row)) return Math.max(0, box.y - (row + 1) * cell)
  return box.y
}

/** How wide a thing of this height can be and still be jumped over, with a little to spare. */
function jumpable(world: World, high: number): number {
  const rise = JUMP * JUMP - 2 * GRAVITY * high
  return rise > 0 ? ((RUN * 2 * Math.sqrt(rise)) / GRAVITY - world.half * 1.5 - 20) / 0.85 : 0
}

/** A monster on the ground that is too big to jump over gets smaller, standing where it stood. */
function shrink(world: World, t: Body) {
  const { x, y, w, h } = t.box
  const foot = y + h
  const ground = surface(world, x + w / 2, foot - Math.min(34, h * 0.5), foot + 22) ?? (world.floor && foot + 22 >= world.h - 2 ? world.h - 2 : null)
  if (ground === null) return
  let k = 1
  while (k > 0.3 && w * k > jumpable(world, h * k)) k -= 0.02
  if (k === 1) return
  const box = { x: Math.round(x + (w * (1 - k)) / 2), y: 0, w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
  box.y = foot - box.h
  const mask = new Uint8Array(box.w * box.h)
  for (let j = 0; j < box.h; j++)
    for (let i = 0; i < box.w; i++) mask[j * box.w + i] = t.mask[Math.min(h - 1, Math.floor((j + 0.5) / k)) * w + Math.min(w - 1, Math.floor((i + 0.5) / k))]
  t.box = box
  t.mask = mask
}

const ROAM = 85
const SOAR = 85

/** The drawing decides: on the ground it walks, in the air it flies, a row of spikes stays. Small is quick, big is slow. */
function moveFor(world: World, t: Body): Move | undefined {
  const { box } = t
  const wide = box.w > box.h * 2.2
  const speed = Math.min(105, Math.max(28, 4200 / Math.sqrt(box.w * box.h)))
  const cx = box.x + box.w / 2
  const foot = box.y + box.h
  const groundAt = (x: number, from: number, to: number) => surface(world, x, from, to) ?? (world.floor && to >= world.h - 2 && from <= world.h - 2 ? world.h - 2 : null)

  const home = groundAt(cx, foot - Math.min(34, box.h * 0.5), foot + 22)
  if (home !== null) {
    if (wide) return // a row of spikes
    const others = world.things.filter((o) => o !== t && o.kind !== 'treasure')
    const feet = box.w * 0.32
    const free = (d: number, y: number) => {
      const x0 = box.x + d
      const x1 = x0 + box.w
      if (x0 < 4 || x1 > world.w - 4) return false
      if (x1 > world.spawn.x - world.half - 60 && x0 < world.spawn.x + world.half + 60) return false
      if (groundAt(cx + d - feet, y - 22, y + 22) === null || groundAt(cx + d + feet, y - 22, y + 22) === null) return false
      if (others.some((o) => x1 > o.box.x - 14 && x0 < o.box.x + o.box.w + 14 && foot > o.box.y && box.y < o.box.y + o.box.h)) return false
      const col = Math.floor((d < 0 ? x0 : x1) / world.cell)
      for (let r = Math.floor((y - box.h) / world.cell); r < Math.floor((y - STEP_UP) / world.cell); r++) if (isSet(world, world.wall, col, r)) return false
      return true
    }
    const go = (dir: 1 | -1) => {
      const lift: number[] = []
      let y = home
      for (let d = 1; d <= ROAM; d++) {
        const next = groundAt(cx + d * dir, y - 14, y + 14)
        if (next === null || !free(d * dir, next)) break
        y = next
        lift.push(y - home)
      }
      return lift
    }
    const left = go(-1)
    const right = go(1)
    if (left.length + right.length >= 24) {
      const rough = [...left.reverse(), 0, ...right]
      // The ground is made of small steps, so smooth them out.
      const lift = Float32Array.from(rough, (_, i) => {
        const near = rough.slice(Math.max(0, i - 9), i + 10)
        return near.reduce((a, b) => a + b, 0) / near.length
      })
      return { kind: 'walk', lo: -left.length, hi: right.length, speed, lift }
    }
    return // no room to walk
  }

  const ground = groundAt(cx, foot, world.h)
  if (wide && ground === null && foot > world.h * 0.75) return // spikes in a pit
  const below = ground ?? world.h
  const down = Math.max(0, Math.min(SOAR / 2, below - foot - 12))
  const up = Math.max(0, Math.min(SOAR - down, roomAbove(world, box) - 12))
  return up + down >= 30 ? { kind: 'fly', up, down, speed } : undefined
}

const isSet = (world: World, grid: Uint8Array, col: number, row: number) =>
  col >= 0 && row >= 0 && col < world.cols && row < world.rows && grid[row * world.cols + col] === 1

/** The highest place to stand between two heights, or null. */
function surface(world: World, x: number, from: number, to: number): number | null {
  const { cell } = world
  const reach = world.half * 0.6
  const c0 = Math.floor((x - reach) / cell)
  const c1 = Math.floor((x + reach) / cell)
  for (let row = Math.ceil(from / cell); row * cell <= to; row++)
    for (let col = c0; col <= c1; col++)
      if (isSet(world, world.solid, col, row) && !isSet(world, world.solid, col, row - 1)) return row * cell
  return null
}

function moveAcross(world: World, s: State, dx: number) {
  if (!dx) return
  const { cell, half } = world
  const x = Math.min(world.w - half, Math.max(half, s.x + dx))
  const col = Math.floor((x + Math.sign(dx) * half) / cell)
  const top = Math.floor((s.y - world.tall) / cell)
  const knee = Math.floor((s.y - STEP_UP - 1) / cell)
  for (let row = top; row <= knee; row++)
    if (isSet(world, world.wall, col, row)) {
      s.vx = 0
      return
    }
  if (!s.grounded) {
    // In the air the feet can catch the lip of a block: step onto it, or wait beside it.
    const feet = Math.floor((s.y - 1) / cell)
    for (let row = knee + 1; row <= feet; row++) {
      if (!isSet(world, world.wall, col, row)) continue
      if (s.vy < 0) return
      const over = Math.min(world.w - half, Math.max(half, x + Math.sign(dx) * (half * 0.4 + cell)))
      const lip = surface(world, over, s.y - STEP_UP - cell, s.y)
      if (lip === null) return
      s.x = over
      s.y = lip
      s.vy = 0
      s.grounded = true
      return
    }
  }
  if (x !== s.x + dx) s.vx = 0
  s.x = x
}

function moveDown(world: World, s: State, dy: number, events: Event[]) {
  if (dy < 0) {
    const row = Math.floor((s.y + dy - world.tall) / world.cell)
    const reach = world.half * 0.6
    for (let col = Math.floor((s.x - reach) / world.cell); col <= Math.floor((s.x + reach) / world.cell); col++)
      if (isSet(world, world.wall, col, row)) {
        s.vy = 0
        return
      }
    s.y += dy
    return
  }
  let top = surface(world, s.x, s.y - 0.5, s.y + dy)
  if (top === null && world.floor && s.y + dy >= world.h - 2) top = world.h - 2
  if (top === null) {
    s.y += dy
    return
  }
  s.y = top
  s.vy = 0
  s.grounded = true
  events.push({ type: 'land' })
}

/** How many sample points of the hero's body lie on the thing. `low` and `high` pick a slice, measured up from the feet. */
function touches(world: World, s: State, t: Body, by: { x: number; y: number }, widen: number, low: number, high: number): number {
  const left = t.box.x + by.x
  const top = t.box.y + by.y
  const x0 = Math.max(left, s.x - world.half * widen)
  const x1 = Math.min(left + t.box.w - 1, s.x + world.half * widen)
  const y0 = Math.max(top, s.y - world.tall * high)
  const y1 = Math.min(top + t.box.h - 1, s.y - world.tall * low)
  let n = 0
  for (let y = y0; y <= y1; y += 3)
    for (let x = x0; x <= x1; x += 3) n += t.mask[Math.floor(y - top) * t.box.w + Math.floor(x - left)]
  return n
}

/**
 * Does the bottom of the paper hold the hero up? Yes when no ground is drawn
 * along the bottom, unless everything drawn is too high to jump back up to.
 */
function paperIsFloor({ solid, cols, rows, cell }: Level): boolean {
  let ground = 0
  const lowest: number[] = []
  for (let x = 0; x < cols; x++)
    for (let y = rows - 1; y >= 0; y--)
      if (solid[y * cols + x]) {
        if (y >= rows * 0.7) ground++
        lowest.push(y)
        break
      }
  if (ground > cols * 0.3) return false
  if (lowest.length < 8) return true
  lowest.sort((a, b) => b - a)
  return (rows - lowest[7]) * cell < JUMP_REACH
}

/** Below the frame if that is safe, otherwise the nearest safe place to the side. */
function findSpawn(world: World, frame: Rect): { x: number; y: number } {
  const cx = frame.x + frame.w / 2
  const y = Math.max(world.tall + 4, frame.y + frame.h - 8)
  const safe = (x: number) => {
    if (x < world.half + 2 || x > world.w - world.half - 2) return false
    const land = surface(world, x, y - 1, world.h) ?? (world.floor ? world.h - 2 : null)
    if (land === null) return false
    return !world.things.some(
      (t) =>
        t.kind !== 'treasure' &&
        x + world.half + 24 > t.box.x && x - world.half - 24 < t.box.x + t.box.w &&
        t.box.y < land && t.box.y + t.box.h > y - world.tall,
    )
  }
  for (let d = 0; d < world.w; d += 8) {
    if (safe(cx + d)) return { x: cx + d, y }
    if (safe(cx - d)) return { x: cx - d, y }
  }
  world.floor = true
  return { x: Math.max(world.half + 2, cx), y }
}
