import type { Rect } from '../vision/image'
import type { Kind, Level } from '../vision/level'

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

export interface Body {
  kind: Kind
  box: Rect
  mask: Uint8Array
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
}

export interface State {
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
  status: 'play' | 'lost' | 'won'
}

export type Event =
  | { type: 'jump' | 'land' | 'won' }
  | { type: 'lost'; how: 'monster' | 'fell' }
  | { type: 'bounce' | 'collect'; thing: number }

export function makeWorld(level: Level): World {
  const { w, h, cell, cols, rows, solid } = level
  const wall = new Uint8Array(cols * rows)
  for (let x = 0; x < cols; x++)
    for (let y = 0; y < rows; ) {
      let n = 0
      while (y + n < rows && solid[(y + n) * cols + x]) n++
      if (n >= WALL_CELLS) for (let k = 0; k < n; k++) wall[(y + k) * cols + x] = 1
      y += n + 1
    }

  const art = level.hero?.box ?? { w: 60, h: 92 }
  const scale = Math.min(HERO_H / art.h, HERO_W / art.w)
  const hero = { w: art.w * scale, h: art.h * scale }
  const world: World = {
    w, h, cell, cols, rows, solid, wall, hero,
    things: level.things.map(({ kind, box, mask }) => ({ kind, box, mask })),
    half: Math.min(24, Math.max(12, hero.w * 0.3)),
    tall: Math.max(46, hero.h * 0.92),
    spawn: { x: 0, y: 0 },
    floor: paperIsFloor(level),
  }
  world.spawn = findSpawn(world, level.frame ?? level.hero?.box ?? { x: w * 0.04, y: 0, w: w * 0.1, h: h * 0.14 })
  return world
}

export function start(world: World): State {
  return {
    ...world.spawn, vx: 0, vy: 0, grounded: false, coyote: 0, buffer: 0, held: false, rising: false, face: 1,
    taken: world.things.map(() => false), status: 'play',
  }
}

/** Advance by DT. Changes `s` and reports what happened. */
export function step(world: World, s: State, input: Input): Event[] {
  if (s.status !== 'play') return []
  const events: Event[] = []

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
    if (t.kind === 'treasure') {
      if (touches(world, s, t, 1.15, 0, 1) < 1) continue
      s.taken[i] = true
      events.push({ type: 'collect', thing: i })
      if (world.things.every((o, k) => o.kind !== 'treasure' || s.taken[k])) {
        s.status = 'won'
        events.push({ type: 'won' })
        return events
      }
    } else if (t.kind === 'monster') {
      if (touches(world, s, t, 0.75, 0.04, 0.9) < 6) continue
      s.status = 'lost'
      events.push({ type: 'lost', how: 'monster' })
      return events
    } else if (s.vy >= 0 && touches(world, s, t, 0.8, 0, 0.4) >= 4) {
      s.vy = -SPRING
      s.grounded = false
      s.rising = false
      s.coyote = 0
      events.push({ type: 'bounce', thing: i })
    }
  }

  if (s.y > world.h + 60) {
    s.status = 'lost'
    events.push({ type: 'lost', how: 'fell' })
  }
  return events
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
function touches(world: World, s: State, t: Body, widen: number, low: number, high: number): number {
  const x0 = Math.max(t.box.x, s.x - world.half * widen)
  const x1 = Math.min(t.box.x + t.box.w - 1, s.x + world.half * widen)
  const y0 = Math.max(t.box.y, s.y - world.tall * high)
  const y1 = Math.min(t.box.y + t.box.h - 1, s.y - world.tall * low)
  let n = 0
  for (let y = y0; y <= y1; y += 3)
    for (let x = x0; x <= x1; x += 3) n += t.mask[Math.floor(y - t.box.y) * t.box.w + Math.floor(x - t.box.x)]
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
