import { describe, expect, test } from 'vitest'
import { CLASSIC, randomDrawing, type Drawing, type RGB, type Stroke } from '../src/synth/drawing'
import { DAYLIGHT, photograph, randomShot, toImg } from '../src/synth/photo'
import { clamp, makeImg, type Img, type Pt, type Quad } from '../src/vision/image'
import { readInk, turnInk } from '../src/vision/ink'
import { background, buildLevel, type Level } from '../src/vision/level'
import { scan } from '../src/vision/scan'
import { mistakes } from './scan-check'

/** Things that go wrong when real people take the photo, one group for each. */

const WOOD: RGB = [0.42, 0.27, 0.16]
const stroke = (color: RGB, width: number, pts: number[][]): Stroke => ({ color, width, pts: pts.map(([x, y]) => ({ x, y })) })
const ring = (color: RGB, cx: number, cy: number, r: number) =>
  stroke(color, 10, Array.from({ length: 25 }, (_, i) => [cx + Math.cos(i / 3.8) * r, cy + Math.sin(i / 3.8) * r]))
const block = (color: RGB, x: number, y: number, w: number, h: number) =>
  stroke(color, 14, Array.from({ length: Math.ceil(h / 10) * 2 }, (_, i) => [i % 4 === 0 || i % 4 === 3 ? x : x + w, y + Math.floor(i / 2) * 10]))
const draw = (seed: number, ...more: Stroke[]): Drawing => {
  const d = randomDrawing(seed)
  return { ...d, strokes: [...d.strokes, ...more] }
}
/** Everything wrong with a page that should be read right: what is on it, its ground and its hero. */
function wrong(d: Drawing, l: Level): string[] {
  const out = mistakes(d, l)
  // The ground and the three platforms of these drawings come to about this many cells.
  const ground = l.solid.reduce((a, b) => a + b, 0)
  if (ground < 600 || ground > 1150) out.push(`${ground} cells of ground`)
  if (l.hero && l.hero.box.w > d.frame.w - 20) out.push(`hero ${l.hero.box.w} wide`)
  return out
}

/** Paint over a photo: `fn` says how much light is left, or the colour of what lies there. */
function over(photo: Img, fn: (x: number, y: number) => number | RGB | null): Img {
  const out = makeImg(photo.w, photo.h)
  out.data.set(photo.data)
  for (let y = 0; y < photo.h; y++)
    for (let x = 0; x < photo.w; x++) {
      const v = fn(x, y)
      if (v === null) continue
      for (let c = 0; c < 3; c++) out.data[(y * photo.w + x) * 4 + c] = typeof v === 'number' ? photo.data[(y * photo.w + x) * 4 + c] * v : v[c] * 255
    }
  return out
}

describe('corners set by hand, a little outside the paper', () => {
  for (const [seed, by] of [[1, 8], [5, 12]])
    test(`${by} px outside, drawing ${seed}`, () => {
      const d = randomDrawing(seed)
      const shot = randomShot(seed, DAYLIGHT, { desk: WOOD })
      const away = [[-by, -by], [by, -by], [by, by], [-by, by]]
      const corners = shot.quad.map((p, i) => ({ x: p.x + away[i][0], y: p.y + away[i][1] })) as Quad
      const { level } = scan(photograph(d, shot), corners)!
      expect(wrong(d, level)).toEqual([])
    })

  test('red lava along the edge of the page is not table', () => {
    const d = draw(3, stroke(CLASSIC.red, 30, [[300, 834], [600, 834]]))
    d.truth.push({ role: 'red', x: 450, y: 834 })
    expect(mistakes(d, buildLevel(readInk(toImg(d))))).toEqual([])
  })
})

describe('a shadow with a clear edge across the page', () => {
  // How much light is left, and the way the shadow lies: from the right, the bottom, the left.
  for (const [seed, left, turn] of [[3, 0.5, 0.3], [4, 0.6, 1.2], [6, 0.5, 3.4], [7, 0.75, -0.2]])
    test(`${left} of the light left, drawing ${seed}`, () => {
      const d = randomDrawing(seed)
      const photo = over(photograph(d, randomShot(seed, DAYLIGHT)), (x, y) =>
        1 - (1 - left) * clamp(0.5 + ((x - 760) * Math.cos(turn) + (y - 560) * Math.sin(turn)) / 12, 0, 1))
      const got = scan(photo)!
      expect(wrong(d, got.level)).toEqual([])
      expect(got.doubt).toBeUndefined()
    })

  test('an ordinary photo raises no doubt', () => {
    expect(scan(photograph(randomDrawing(2), randomShot(2, DAYLIGHT)))!.doubt).toBeUndefined()
  })
})

describe('a page without a box for the hero', () => {
  const house = (x: number, y: number, s: number) => [
    stroke(CLASSIC.black, 9, [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]),
    stroke(CLASSIC.black, 9, [[x - 20, y], [x + s / 2, y - 75], [x + s + 20, y]]),
  ]
  const bare = (x: number, y: number) => {
    const d = randomDrawing(2)
    return { ...d, strokes: [...d.strokes.slice(9), ...house(x, y, 170)] }
  }
  for (const [x, y] of [[960, 560], [80, 560], [950, 110]])
    test(`is not turned by a house at ${x},${y}`, () => {
      const ink = readInk(toImg(bare(x, y)))
      const level = buildLevel(ink)
      expect(level.ink === ink).toBe(true)
      expect(level.hero === null).toBe(true)
    })

  test('a photo taken sideways or upside down is still set upright', () => {
    const d = randomDrawing(2)
    let ink = readInk(toImg(d))
    for (let k = 0; k < 3; k++) {
      ink = turnInk(ink)
      expect(mistakes(d, buildLevel(ink))).toEqual([])
    }
  })

  test('a later page is never turned', () => {
    const d = randomDrawing(2)
    const shot = randomShot(2, DAYLIGHT)
    const quad = [2, 3, 0, 1].map((i) => shot.quad[i]) as Quad
    const photo = photograph(d, { ...shot, quad })
    expect(!!scan(photo)!.level.hero).toBe(true)
    expect(!!scan(photo, undefined, { turn: false })!.level.hero).toBe(false)
  })
})

describe('squared paper', () => {
  /** 5 mm squares, each way in one go round the edge of the page. */
  const squares = (color: RGB, width: number) => [
    stroke(color, width, Array.from({ length: 122 }, (_, i) => [Math.floor(i / 2) * 20, i % 4 === 0 || i % 4 === 3 ? -9 : 858])),
    stroke(color, width, Array.from({ length: 86 }, (_, i) => [i % 4 === 0 || i % 4 === 3 ? -9 : 1209, Math.floor(i / 2) * 20])),
  ]
  const on = (seed: number, color: RGB, width = 2.2) => {
    const d = randomDrawing(seed)
    return scan(photograph({ ...d, strokes: [...squares(color, width), ...d.strokes] }, randomShot(seed, DAYLIGHT)))!
  }
  for (const [seed, color] of [[1, [0.6, 0.72, 0.9]], [2, [0.5, 0.65, 0.88]]] as [number, RGB][])
    test(`lines of ${color} are left out, drawing ${seed}`, () => {
      const got = on(seed, color)
      expect(wrong(randomDrawing(seed), got.level)).toEqual([])
      expect(got.doubt).toBeUndefined()
    })

  test('lines as dark as a pen are owned up to', () => expect(on(1, [0.1, 0.25, 0.7], 2.6).doubt).toBe('lines'))
})

describe('a finger on the edge of the page', () => {
  /** A fingertip `deep` px on to the page, coming in over the side from `a` to `b`. */
  const finger = (a: Pt, b: Pt, deep: number, skin: RGB) => (x: number, y: number): RGB | null => {
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const u = (-(x - (a.x + b.x) / 2) * (b.y - a.y) + (y - (a.y + b.y) / 2) * (b.x - a.x)) / len
    const v = ((x - (a.x + b.x) / 2) * (b.x - a.x) + (y - (a.y + b.y) / 2) * (b.y - a.y)) / len
    const off = u > deep - 40 ? Math.hypot(u - deep + 40, v) : Math.abs(v)
    return off > 40 ? null : (skin.map((c) => c * (1 - 0.25 * (off / 40) ** 3)) as RGB)
  }
  for (const [seed, side, skin] of [[1, 1, [0.92, 0.72, 0.62]], [2, 3, [0.78, 0.55, 0.42]], [4, 1, [0.5, 0.33, 0.24]]] as [number, number, RGB][])
    test(`skin of ${skin} is nothing at all`, () => {
      const d = randomDrawing(seed)
      const shot = randomShot(seed, DAYLIGHT)
      const { level } = scan(over(photograph(d, shot), finger(shot.quad[side], shot.quad[(side + 1) % 4], 75, skin)))!
      expect(wrong(d, level)).toEqual([])
    })

  test('red things that run off the page stay', () => {
    const d = draw(1, block(CLASSIC.red, 1140, 250, 70, 90), block([0.96, 0.5, 0.1], -5, 480, 60, 70))
    d.truth.push({ role: 'red', x: 1168, y: 290 }, { role: 'red', x: 28, y: 512 })
    expect(mistakes(d, scan(photograph(d, randomShot(1, DAYLIGHT)))!.level)).toEqual([])
  })
})

test('the box around the hero may be drawn with a thick marker', () => {
  for (const [seed, width] of [[1, 18], [2, 22], [4, 28], [6, 22]]) {
    const d = randomDrawing(seed)
    d.strokes[0].width = width
    const { hero } = buildLevel(readInk(toImg(d)))
    expect(hero!.box.w, `drawing ${seed}, ${width} wide`).toBeLessThan(d.frame.w - 50)
    expect(hero!.box.h, `drawing ${seed}, ${width} wide`).toBeGreaterThan(d.frame.h - 80)
  }
})

describe('colours that are none of the four pens', () => {
  const YELLOW: RGB = [0.98, 0.85, 0.1]
  test('a yellow sun is only there to look at', () => {
    const d = draw(1, ring(YELLOW, 1080, 110, 60), block(YELLOW, 1050, 75, 60, 70))
    const level = buildLevel(readInk(toImg(d)))
    expect(wrong(randomDrawing(1), level)).toEqual([])
    const i = (110 * level.w + 1080) * 4
    const [r, g, b] = background(level).data.slice(i, i + 3)
    expect(r).toBeGreaterThan(200)
    expect(g).toBeGreaterThan(180)
    expect(b).toBeLessThan(90)
  })

  test('a hero with yellow hair keeps it', () => {
    const d = randomDrawing(1)
    const { x, y, w } = d.frame
    d.strokes.splice(9, 0, block(YELLOW, x + w / 2 - 50, y + 30, 100, 20))
    const { hero } = buildLevel(readInk(toImg(d)))
    expect(hero!.box.w).toBeGreaterThanOrEqual(110)
  })

  test('brown earth is ground, orange is still red', () => {
    const brown = randomDrawing(3, { ...CLASSIC, black: [0.4, 0.25, 0.15] })
    expect(wrong(brown, buildLevel(readInk(toImg(brown))))).toEqual([])
    const orange = randomDrawing(3, { ...CLASSIC, red: [0.96, 0.5, 0.1] })
    expect(wrong(orange, buildLevel(readInk(toImg(orange))))).toEqual([])
  })
})
