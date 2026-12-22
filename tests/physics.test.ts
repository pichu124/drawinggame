import { describe, expect, test } from 'vitest'
import { makeWorld, start, step, type Event, type Input, type State, type World } from '../src/game/physics'
import { buildLevel, type Level } from '../src/vision/level'
import { readInk } from '../src/vision/ink'
import { CLASSIC, sampleDrawing, type Drawing, type Stroke } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { canWin } from './solver'

const line = (role: keyof typeof CLASSIC, pts: number[][], width = 13): Stroke => ({
  color: CLASSIC[role], width, pts: pts.map(([x, y]) => ({ x, y })),
})
const FRAME = [line('black', [[40, 40], [240, 40], [240, 250], [40, 250], [40, 40]], 9), line('black', [[140, 70], [140, 210]], 40)]
const GROUND = line('black', [[8, 780], [1192, 780]])
const load = (...strokes: Stroke[]): Level =>
  buildLevel(readInk(toImg({ w: 1200, h: 849, strokes: [...FRAME, ...strokes], truth: [], frame: { x: 0, y: 0, w: 0, h: 0 } } satisfies Drawing)))

const idle: Input = { left: false, right: false, jump: false }
const right: Input = { ...idle, right: true }
function run(w: World, s: State, input: Input, seconds: number): Event[] {
  const seen: Event[] = []
  for (let t = 0; t < seconds * 120; t++) seen.push(...step(w, s, input))
  return seen
}
const land = (w: World) => {
  const s = start(w)
  run(w, s, idle, 1.5)
  return s
}

describe('moving', () => {
  const w = makeWorld(load(GROUND))
  test('the hero drops out of the frame and stands on the ground', () => {
    const s = land(w)
    expect(s.grounded).toBe(true)
    expect(Math.abs(s.y - 774)).toBeLessThan(9)
    expect(Math.abs(s.x - 140)).toBeLessThan(20)
  })
  test('runs right and stops at the edge of the page', () => {
    const s = land(w)
    run(w, s, right, 0.5)
    expect(s.x).toBeGreaterThan(200)
    run(w, s, right, 6)
    expect(s.x).toBeLessThan(1200)
    expect(s.grounded).toBe(true)
  })
  test('one press is one jump, about a quarter of the page high', () => {
    const s = land(w)
    const y = s.y
    let top = y
    let jumps = 0
    for (let i = 0; i < 240; i++) {
      jumps += step(w, s, { ...idle, jump: true }).filter((e) => e.type === 'jump').length
      top = Math.min(top, s.y)
    }
    expect(jumps).toBe(1)
    expect(y - top).toBeGreaterThan(215)
    expect(y - top).toBeLessThan(290)
    expect(s.grounded).toBe(true)
  })
  test('a quick tap jumps lower than a long press', () => {
    const s = land(w)
    const y = s.y
    run(w, s, { ...idle, jump: true }, 0.05)
    let top = y
    for (let i = 0; i < 120; i++) (step(w, s, idle), (top = Math.min(top, s.y)))
    expect(y - top).toBeLessThan(190)
    expect(y - top).toBeGreaterThan(50)
  })
})

describe('the drawn ground', () => {
  test('walks up and down hand-drawn slopes without jumping', () => {
    const w = makeWorld(load(line('black', [[8, 780], [400, 780], [600, 640], [800, 780], [1192, 780]])))
    const s = land(w)
    let top = s.y
    for (let i = 0; i < 120 * 5; i++) (step(w, s, right), (top = Math.min(top, s.y)))
    expect(top).toBeLessThan(660)
    expect(s.x).toBeGreaterThan(1100)
  })
  test('a tall wall stops the hero', () => {
    const w = makeWorld(load(GROUND, line('black', [[600, 780], [600, 420]])))
    const s = land(w)
    run(w, s, right, 4)
    expect(s.x).toBeLessThan(600)
  })
  test('jumps up through a thin platform and lands on top', () => {
    const w = makeWorld(load(GROUND, line('black', [[60, 600], [260, 600]])))
    const s = start(w)
    s.y = 774
    run(w, s, idle, 0.2)
    run(w, s, { ...idle, jump: true }, 1.5)
    expect(Math.abs(s.y - 594)).toBeLessThan(9)
  })
  test('falling into a gap in the ground loses', () => {
    const w = makeWorld(load(line('black', [[8, 780], [500, 780]]), line('black', [[760, 780], [1192, 780]])))
    const s = land(w)
    expect(run(w, s, right, 4).map((e) => e.type)).toContain('lost')
    expect(s.status).toBe('lost')
  })
  test('jumping at a thick block lands on it or beside it, never inside it', () => {
    const block = Array.from({ length: 27 }, (_, i) => line('black', [[508, 526 + i * 10], [1190, 526 + i * 10]], 14))
    const w = makeWorld(load(GROUND, ...block))
    let landed = 0
    for (let from = 300; from < 470; from += 5)
      for (const hold of [0.1, 0.2, 0.5]) {
        const s = land(w)
        while (s.x < from) step(w, s, right)
        run(w, s, { ...right, jump: true }, hold)
        run(w, s, right, 1.5)
        expect(s.status, `jump from ${from}, held ${hold}`).toBe('play')
        if (s.y < 540) landed++
        else expect(s.x).toBeLessThan(505)
      }
    expect(landed).toBeGreaterThan(10)
  })
  test('nobody is left stuck under ground drawn half way up the page', () => {
    const w = makeWorld(load(line('black', [[8, 560], [500, 560]]), line('black', [[760, 560], [1192, 560]])))
    const s = land(w)
    expect(Math.abs(s.y - 554)).toBeLessThan(9)
    expect(run(w, s, right, 4).map((e) => e.type)).toContain('lost')
  })
  test('with no ground drawn, the bottom of the paper is the floor', () => {
    const w = makeWorld(load(line('black', [[500, 660], [760, 660]])))
    const s = land(w)
    expect(s.grounded).toBe(true)
    run(w, s, right, 4)
    expect(s.status).toBe('play')
  })
  test('never starts on top of a monster', () => {
    const w = makeWorld(load(GROUND, line('red', [[110, 740], [170, 740]], 40)))
    const s = land(w)
    run(w, s, idle, 2)
    expect(s.status).toBe('play')
    expect(s.grounded).toBe(true)
  })
})

describe('things', () => {
  test('touching red loses', () => {
    const w = makeWorld(load(GROUND, line('red', [[600, 740], [640, 740]], 40)))
    const s = land(w)
    const e = run(w, s, right, 4)
    expect(e.filter((x) => x.type === 'lost')).toHaveLength(1)
  })
  test('green throws the hero higher than a jump', () => {
    const w = makeWorld(load(GROUND, line('green', [[400, 750], [500, 750]], 24)))
    const s = land(w)
    let top = s.y
    const seen: string[] = []
    for (let i = 0; i < 180; i++) (seen.push(...step(w, s, right).map((e) => e.type)), (top = Math.min(top, s.y)))
    expect(seen).toContain('bounce')
    expect(774 - top).toBeGreaterThan(380)
  })
  test('collecting every treasure wins, and only the last one', () => {
    const w = makeWorld(load(GROUND, line('blue', [[500, 730]], 40), line('blue', [[800, 730]], 40)))
    const s = land(w)
    const e = run(w, s, right, 1.6).map((x) => x.type)
    expect(e).toEqual(['collect'])
    expect(run(w, s, right, 3).map((x) => x.type)).toEqual(['collect', 'won'])
  })
  test('a page with no treasure can be played but not won', () => {
    const w = makeWorld(load(GROUND))
    const s = land(w)
    run(w, s, right, 5)
    expect(s.status).toBe('play')
  })
})

test('a page without a hero still has somewhere to start', () => {
  const level = buildLevel(readInk(toImg({ w: 1200, h: 849, strokes: [GROUND], truth: [], frame: { x: 0, y: 0, w: 0, h: 0 } })))
  expect(level.hero).toBeNull()
  expect(land(makeWorld(level)).grounded).toBe(true)
})

test('the sample level can be won', () => {
  expect(canWin(makeWorld(buildLevel(readInk(toImg(sampleDrawing())))))).toBe(true)
})
