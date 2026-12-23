import type { Pt } from '../vision/image'

/**
 * Made-up marker drawings. Used for the built-in sample level and for testing
 * the scanner. They stand in for real drawings; they do not replace them.
 */
export type RGB = [number, number, number]
export type Role = 'black' | 'red' | 'green' | 'blue'

export type Part = 'frame' | 'hero' | 'ground' | 'treasure' | 'monster' | 'spring'

export interface Stroke {
  part?: Part
  color: RGB
  width: number
  pts: Pt[]
}

export interface Drawing {
  w: number
  h: number
  strokes: Stroke[]
  /** Where things really are, for checking the scanner. */
  truth: { role: Exclude<Role, 'black'>; x: number; y: number }[]
  frame: { x: number; y: number; w: number; h: number }
}

export type Pens = Record<Role, RGB>

export const CLASSIC: Pens = {
  black: [0.1, 0.1, 0.11],
  red: [0.85, 0.1, 0.13],
  green: [0.05, 0.55, 0.22],
  blue: [0.08, 0.28, 0.78],
}

/** Pens that are harder to tell apart: pale green, sky blue, orange-red, washed-out black. */
export const TRICKY: Pens = {
  black: [0.2, 0.19, 0.22],
  red: [0.92, 0.27, 0.16],
  green: [0.3, 0.7, 0.25],
  blue: [0.08, 0.5, 0.85],
}

export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const W = 1200
const H = 849

export class Pad {
  part: Part = 'ground'
  strokes: Stroke[] = []
  truth: Drawing['truth'] = []
  constructor(
    private rand: () => number,
    private pens: Pens,
    private wobble: number,
  ) {}

  line(role: Role, pts: number[][], width = 11, closed = false) {
    const all = closed ? [...pts, pts[0]] : pts
    const out: Pt[] = []
    let ox = 0
    let oy = 0
    for (let i = 0; i + 1 < all.length; i++) {
      const [ax, ay] = all[i]
      const [bx, by] = all[i + 1]
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 14))
      for (let k = 0; k <= n; k++) {
        const t = k / n
        ox = ox * 0.8 + (this.rand() - 0.5) * this.wobble
        oy = oy * 0.8 + (this.rand() - 0.5) * this.wobble
        out.push({ x: ax + (bx - ax) * t + ox, y: ay + (by - ay) * t + oy })
      }
    }
    this.strokes.push({ part: this.part, color: this.pens[role], width, pts: out })
  }

  circle(role: Role, cx: number, cy: number, r: number, width = 9) {
    const pts = Array.from({ length: 19 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2.05
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
    })
    this.line(role, pts, width)
  }

  dot(role: Role, x: number, y: number, width = 10) {
    this.strokes.push({ part: this.part, color: this.pens[role], width, pts: [{ x, y }] })
  }

  hero(role: Role, cx: number, top: number, h: number) {
    const r = h * 0.19
    const neck = top + r * 2
    const hip = top + h * 0.66
    this.circle(role, cx, top + r, r)
    this.line(role, [[cx, neck], [cx, hip]], 9)
    this.line(role, [[cx, neck + h * 0.08], [cx - h * 0.24, neck + h * 0.02]], 9)
    this.line(role, [[cx, neck + h * 0.08], [cx + h * 0.24, neck]], 9)
    this.line(role, [[cx, hip], [cx - h * 0.18, top + h]], 9)
    this.line(role, [[cx, hip], [cx + h * 0.18, top + h]], 9)
    this.dot(role, cx - r * 0.35, top + r * 0.85, 7)
    this.dot(role, cx + r * 0.35, top + r * 0.85, 7)
  }

  star(cx: number, cy: number, r: number) {
    const pts = Array.from({ length: 10 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const rr = i % 2 ? r * 0.45 : r
      return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]
    })
    this.line('blue', pts, 8, true)
    this.truth.push({ role: 'blue', x: cx, y: cy })
  }

  gem(cx: number, cy: number, r: number) {
    this.line('blue', [[cx, cy - r], [cx + r * 0.8, cy], [cx, cy + r], [cx - r * 0.8, cy]], 9, true)
    this.line('blue', [[cx - r * 0.7, cy], [cx + r * 0.7, cy]], 7)
    this.truth.push({ role: 'blue', x: cx, y: cy })
  }

  monster(cx: number, bottom: number, s: number) {
    const t = bottom - s
    this.line(
      'red',
      [
        [cx - s * 0.5, bottom], [cx - s * 0.62, t + s * 0.35], [cx - s * 0.34, t + s * 0.5],
        [cx - s * 0.15, t], [cx + s * 0.08, t + s * 0.42], [cx + s * 0.35, t],
        [cx + s * 0.42, t + s * 0.5], [cx + s * 0.62, t + s * 0.35], [cx + s * 0.5, bottom],
      ],
      10,
      true,
    )
    this.dot('red', cx - s * 0.18, bottom - s * 0.28, 9)
    this.dot('red', cx + s * 0.18, bottom - s * 0.28, 9)
    this.truth.push({ role: 'red', x: cx, y: bottom - s * 0.4 })
  }

  spikes(cx: number, bottom: number, s: number) {
    const pts = Array.from({ length: 7 }, (_, i) => [cx - s + (i * s) / 3, i % 2 ? bottom - s * 0.8 : bottom])
    this.line('red', pts, 11)
    this.truth.push({ role: 'red', x: cx, y: bottom - s * 0.4 })
  }

  spring(cx: number, bottom: number, w = 110, h = 48) {
    const pts = Array.from({ length: 8 }, (_, i) => [cx - w / 2 + (i * w) / 7, i % 2 ? bottom - h : bottom])
    this.line('green', pts, 11)
    this.truth.push({ role: 'green', x: cx, y: bottom - h / 2 })
  }

  frame(x: number, y: number, w: number, h: number) {
    this.line('black', [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], 9, true)
  }
}

/** The level from the plan's example sheet. */
export function sampleDrawing(): Drawing {
  const p = new Pad(rng(5), CLASSIC, 3)
  const frame = { x: 38, y: 45, w: 230, h: 250 }
  p.part = 'frame'
  p.frame(frame.x, frame.y, frame.w, frame.h)
  p.part = 'hero'
  p.hero('black', 150, 78, 188)
  p.part = 'ground'
  p.line('black', [[14, 756], [150, 744], [290, 756], [530, 750]], 14)
  p.line('black', [[712, 752], [860, 762], [980, 748], [1186, 756]], 14)
  p.line('black', [[388, 566], [490, 554], [590, 566]], 14)
  p.line('black', [[800, 470], [910, 480], [1016, 466]], 14)
  p.part = 'spring'
  p.spring(622, 792, 130, 54)
  p.part = 'monster'
  p.monster(910, 738, 84)
  p.part = 'treasure'
  p.star(490, 492, 38)
  p.star(908, 396, 38)
  p.star(1110, 676, 38)
  return { w: W, h: H, strokes: p.strokes, truth: p.truth, frame }
}

/** The sample page, one thing at a time, in the order a child should draw it. */
export function drawingSteps(): { part: Part; strokes: Stroke[] }[] {
  const { strokes } = sampleDrawing()
  const order: Part[] = ['frame', 'hero', 'ground', 'treasure', 'monster', 'spring']
  return order.map((part) => ({ part, strokes: strokes.filter((s) => s.part === part) }))
}

/** A random but playable-looking level. Same seed, same drawing. */
export function randomDrawing(seed: number, pens: Pens = CLASSIC): Drawing {
  const r = rng(seed)
  const between = (a: number, b: number) => a + r() * (b - a)
  const p = new Pad(r, pens, 4 + r() * 3)

  const frame = { x: between(25, 60), y: between(25, 55), w: between(165, 250), h: between(180, 260) }
  p.frame(frame.x, frame.y, frame.w, frame.h)
  const heroRole = (['black', 'black', 'red', 'green', 'blue'] as Role[])[Math.floor(r() * 5)]
  p.hero(heroRole, frame.x + frame.w / 2, frame.y + 32, frame.h - 64)

  const ground = between(735, 790)
  const gap = between(560, 760)
  const hasGap = r() < 0.6
  if (hasGap) {
    p.line('black', [[10, ground], [gap - 70, ground + between(-8, 8)]], 13)
    p.line('black', [[gap + 70, ground], [1190, ground + between(-8, 8)]], 13)
    if (r() < 0.5) p.spring(gap, ground + 30)
  } else {
    p.line('black', [[10, ground], [600, ground + between(-20, 10)], [1190, ground]], 13)
  }

  const plats: [number, number][] = []
  for (const [x0, x1] of [[330, 480], [600, 760], [900, 1040]]) {
    const cx = between(x0, x1)
    const y = between(470, 590)
    const half = between(75, 110)
    p.line('black', [[cx - half, y], [cx, y + between(-10, 10)], [cx + half, y]], 13)
    plats.push([cx, y])
  }
  plats.forEach(([x, y], i) => {
    if (i !== 1 || r() < 0.6) (r() < 0.5 ? p.star.bind(p) : p.gem.bind(p))(x, y - 70, between(28, 42))
  })
  if (r() < 0.7) p.monster(between(880, 960), ground - 14, between(60, 90))
  else p.spikes(between(880, 960), ground - 14, 50)
  p.star(1110, ground - 80, between(28, 40))
  return { w: W, h: H, strokes: p.strokes, truth: p.truth, frame }
}
