import { describe, expect, test } from 'vitest'
import { readInk, recolor } from '../src/vision/ink'
import { background, buildLevel, type Level } from '../src/vision/level'
import { BLACK, BLUE, GREEN, NONE, RED, makeImg, type Img } from '../src/vision/image'
import { sampleDrawing, CLASSIC, type Drawing, type Stroke } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { mistakes } from './scan-check'

const line = (role: keyof typeof CLASSIC, pts: number[][], width = 12): Stroke => ({
  color: CLASSIC[role],
  width,
  pts: pts.map(([x, y]) => ({ x, y })),
})
const box = (role: keyof typeof CLASSIC, x: number, y: number, w: number, h: number, width = 12) =>
  line(role, [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], width)
const page = (strokes: Stroke[]): Drawing => ({ w: 1200, h: 849, strokes, truth: [], frame: { x: 0, y: 0, w: 0, h: 0 } })
const read = (d: Drawing) => {
  const ink = readInk(toImg(d))
  return { ink, level: buildLevel(ink) }
}
const solidAt = (l: Level, x: number, y: number) => {
  for (let dy = -2; dy <= 2; dy++) if (l.solid[(Math.floor(y / l.cell) + dy) * l.cols + Math.floor(x / l.cell)]) return true
  return false
}
const opaque = (s: Img) => {
  let n = 0
  for (let i = 3; i < s.data.length; i += 4) if (s.data[i] > 200) n++
  return n / (s.w * s.h)
}

describe('the sample sheet', () => {
  const d = sampleDrawing()
  const { level } = read(d)

  test('has every hero, monster, spring and treasure', () => expect(mistakes(d, level)).toEqual([]))

  test('takes the hero out of the frame without the frame', () => {
    const h = level.hero!
    expect(h.box.x).toBeGreaterThan(d.frame.x + 8)
    expect(h.box.x + h.box.w).toBeLessThan(d.frame.x + d.frame.w - 8)
    expect(h.box.h).toBeGreaterThan(160)
    expect(h.box.h).toBeLessThan(215)
  })

  test('makes ground and platforms solid but not the frame', () => {
    expect(solidAt(level, 200, 750)).toBe(true)
    expect(solidAt(level, 490, 556)).toBe(true)
    expect(solidAt(level, 620, 700)).toBe(false)
    expect(solidAt(level, d.frame.x + d.frame.w / 2, d.frame.y + d.frame.h)).toBe(false)
  })

  test('fills the inside of outlined shapes so sprites are not see-through', () => {
    for (const t of level.things.filter((t) => t.kind === 'treasure')) expect(opaque(t.sprite)).toBeGreaterThan(0.3)
  })

  test('lifts the moving things off the page', () => {
    const bg = background(level)
    for (const t of [...level.things, level.hero!]) {
      const i = (Math.round(t.box.y + t.box.h / 2) * bg.w + Math.round(t.box.x + t.box.w / 2)) * 4
      expect(Math.min(...bg.data.slice(i, i + 3))).toBeGreaterThan(235)
    }
  })
})

describe('things children really do', () => {
  test('a frame drawn with gaps at the corners still works', () => {
    const { level } = read(page([
      line('black', [[50, 40], [230, 44]]), line('black', [[250, 60], [246, 250]]),
      line('black', [[228, 268], [60, 262]]), line('black', [[42, 244], [46, 62]]),
      line('red', [[150, 100], [150, 200]], 30), line('black', [[10, 780], [1190, 780]]),
    ]))
    expect(level.hero).not.toBeNull()
    expect(level.hero!.box.h).toBeGreaterThan(110)
    expect(level.hero!.box.h).toBeLessThan(145)
  })

  test('a turned sheet is set upright by where the hero frame is', () => {
    const { level } = read(page([
      box('black', 940, 580, 210, 220), line('blue', [[1040, 640], [1040, 740]], 40),
      line('black', [[10, 70], [1190, 70]]),
    ]))
    expect(level.hero).not.toBeNull()
    expect(level.hero!.box.x).toBeLessThan(level.w / 2)
    expect(level.hero!.box.y).toBeLessThan(level.h / 2)
    expect(solidAt(level, 600, 779)).toBe(true)
  })

  test('a stout robot is not mistaken for a side of the frame', () => {
    const { level } = read(page([box('black', 40, 40, 200, 210, 9), box('black', 95, 70, 90, 150, 14)]))
    expect(level.frame!.w).toBeGreaterThan(185)
    expect(level.hero!.box.w).toBeGreaterThan(95)
    expect(level.hero!.box.w).toBeLessThan(120)
  })

  test('a page turned by hand is not turned back', () => {
    const ink = readInk(toImg(page([box('black', 940, 40, 210, 220), line('blue', [[1040, 100], [1040, 200]], 40)])))
    expect(buildLevel(ink, { turn: false }).ink).toBe(ink)
    expect(buildLevel(ink).w).toBe(ink.h)
  })

  test('a box drawn by hand around the hero is used when there is no frame', () => {
    const ink = readInk(toImg(page([line('red', [[700, 300], [700, 420]], 40), line('black', [[10, 780], [1190, 780]])])))
    const level = buildLevel(ink, { heroBox: { x: 640, y: 240, w: 120, h: 240 } })
    expect(level.hero!.box.h).toBeGreaterThan(150)
    expect(level.things).toEqual([])
  })

  for (const kind of ['blue', 'red', 'green'] as const)
    test(`a small platform under something ${kind} stays a platform`, () => {
      const { level } = read(page([box(kind, 600, 500, 75, 60, 10), line('black', [[582, 576], [692, 576]], 13)]))
      expect(level.things).toHaveLength(1)
      expect(level.things[0].box.w).toBeLessThan(100)
      expect(solidAt(level, 640, 576)).toBe(true)
    })

  test('a tilted coloured frame leaves nothing behind', () => {
    const c = Math.cos(0.14)
    const n = Math.sin(0.14)
    const at = (x: number, y: number) => [165 + x * c - y * n, 175 + x * n + y * c]
    const frame = line('blue', [at(-110, -110), at(110, -110), at(110, 110), at(-110, 110), at(-110, -110)], 11)
    const { level } = read(page([frame, line('black', [[165, 130], [165, 220]], 30), line('black', [[10, 780], [1190, 780]])]))
    expect(level.hero).not.toBeNull()
    expect(level.things).toEqual([])
  })

  test('a hero with a tall hat keeps the hat', () => {
    const { level } = read(page([box('black', 60, 90, 200, 200, 9), line('red', [[160, 40], [160, 240]], 30)]))
    expect(level.things).toEqual([])
    expect(level.hero!.box.h).toBeGreaterThan(200)
  })

  test('something drawn just beside the frame is not swallowed by it', () => {
    const { level } = read(page([box('black', 40, 40, 200, 210, 9), line('black', [[140, 80], [140, 200]], 30), box('blue', 275, 120, 50, 50, 9)]))
    expect(level.things.map((t) => t.kind)).toEqual(['treasure'])
  })

  test('picking the hero by hand also frees it from a frame of any size', () => {
    const ink = readInk(toImg(page([box('black', 40, 40, 330, 560, 11), line('red', [[200, 250], [200, 400]], 40), line('black', [[10, 780], [1190, 780]])])))
    const level = buildLevel(ink, { heroBox: { x: 150, y: 200, w: 100, h: 260 } })
    expect(level.hero!.box.w).toBeLessThan(60)
    expect(solidAt(level, 370, 300)).toBe(false)
    expect(solidAt(level, 200, 600)).toBe(false)
    expect(solidAt(level, 600, 780)).toBe(true)
  })

  test('no frame means no hero, not a wrong hero', () => {
    const { level } = read(page([line('black', [[10, 780], [1190, 780]]), box('blue', 600, 600, 60, 60)]))
    expect(level.hero).toBeNull()
  })

  test('a treasure coloured blue inside a black outline is a treasure, not a wall', () => {
    const { level } = read(page([box('black', 600, 600, 80, 80, 8), line('blue', [[640, 625], [640, 655]], 50)]))
    expect(level.things.map((t) => t.kind)).toEqual(['treasure'])
    expect(solidAt(level, 600, 640)).toBe(false)
    expect(level.things[0].box.w).toBeGreaterThan(75)
  })

  test('black eyes on a red monster stay on the monster', () => {
    const { level } = read(page([box('red', 500, 600, 90, 90), line('black', [[530, 640]], 14), line('black', [[565, 640]], 14)]))
    expect(level.things.map((t) => t.kind)).toEqual(['monster'])
    expect(solidAt(level, 530, 640)).toBe(false)
  })

  test('a big filled-in shape is ink all the way through', () => {
    const rows = Array.from({ length: 24 }, (_, i) => line('red', [[500, 400 + i * 10], [760, 400 + i * 10]], 16))
    const { ink } = read(page(rows))
    expect(ink.label[520 * ink.w + 630]).toBe(RED)
  })

  test('small gaps in the ground are joined, big ones are not', () => {
    const { level } = read(page([
      line('black', [[10, 780], [300, 780]]), line('black', [[330, 780], [600, 780]]), line('black', [[720, 780], [1190, 780]]),
    ]))
    expect(solidAt(level, 315, 780)).toBe(true)
    expect(solidAt(level, 660, 780)).toBe(false)
  })

  test('specks of dirt are ignored', () => {
    const { level } = read(page([line('blue', [[600, 400]], 5), line('red', [[300, 600]], 4)]))
    expect(level.things).toEqual([])
  })

  test('a blank page is an empty level', () => {
    const { level } = read(page([]))
    expect(level.things).toEqual([])
    expect(level.solid.some(Boolean)).toBe(false)
  })
})

describe('recolor', () => {
  test('changes a whole shape, and the level follows', () => {
    const d = page([box('blue', 600, 600, 60, 60), box('green', 200, 600, 60, 60)])
    const ink = readInk(toImg(d))
    expect(recolor(ink, 630, 630, RED)).toBe(BLUE)
    expect(buildLevel(ink).things.map((t) => t.kind).sort()).toEqual(['monster', 'spring'])
    expect(recolor(ink, 205, 630, NONE)).toBe(GREEN)
    expect(buildLevel(ink).things.map((t) => t.kind)).toEqual(['monster'])
  })

  test('rubbing a shape out also takes it off the page', () => {
    const ink = readInk(toImg(page([box('black', 600, 600, 60, 60)])))
    recolor(ink, 600, 630, NONE)
    const i = (630 * ink.w + 600) * 4
    expect([...ink.clean.data.slice(i, i + 3)]).toEqual([255, 255, 255])
  })

  test('tapping empty paper does nothing', () => {
    const ink = readInk(toImg(page([line('black', [[10, 780], [1190, 780]])])))
    expect(recolor(ink, 600, 300, RED)).toBe(NONE)
    expect(ink.label[780 * ink.w + 600]).toBe(BLACK)
  })
})

test('an all-black photo does not crash', () => {
  const img = makeImg(1200, 849)
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255
  expect(() => buildLevel(readInk(img))).not.toThrow()
})
