import { describe, expect, test } from 'vitest'
import { makeWorld, start, step, type Event, type Input, type State, type World } from '../src/game/physics'
import { CLASSIC, type Drawing, type Stroke } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { readInk } from '../src/vision/ink'
import { buildLevel } from '../src/vision/level'

const line = (role: keyof typeof CLASSIC, pts: number[][], width = 13): Stroke => ({ color: CLASSIC[role], width, pts: pts.map(([x, y]) => ({ x, y })) })
const FRAME = [line('black', [[40, 40], [240, 40], [240, 250], [40, 250], [40, 40]], 9), line('black', [[140, 70], [140, 210]], 40)]
const GROUND = line('black', [[8, 780], [1192, 780]])
const load = (strokes: Stroke[]) => buildLevel(readInk(toImg({ w: 1200, h: 849, strokes, truth: [], frame: { x: 0, y: 0, w: 0, h: 0 } } satisfies Drawing)))
const idle: Input = { left: false, right: false, jump: false }
const right: Input = { ...idle, right: true }
const run = (w: World, s: State, input: Input, seconds: number) => {
  const seen: Event['type'][] = []
  for (let t = 0; t < seconds * 120; t++) seen.push(...step(w, s, input).map((e) => e.type))
  return seen
}
const gem = line('blue', [[500, 730], [500, 731]], 50)
const wall = line('red', [[800, 740], [800, 741]], 60)

describe('a page with another page after it', () => {
  test('finding everything opens the way, and walking off the right side ends the page', () => {
    const w = makeWorld(load([...FRAME, GROUND, gem]), { exit: true })
    const s = start(w)
    run(w, s, idle, 1)
    const seen = run(w, s, right, 1.6)
    expect(seen).toContain('open')
    expect(s.status).toBe('play')
    expect(run(w, s, right, 4)).toContain('won')
    expect(s.x).toBeGreaterThan(1150)
  })
  test('the right side stays shut while there is treasure left', () => {
    const w = makeWorld(load([...FRAME, GROUND, line('blue', [[1100, 200], [1100, 201]], 50)]), { exit: true })
    const s = start(w)
    run(w, s, right, 8)
    expect(s.status).toBe('play')
  })
  test('once the way is open nothing can hurt: red is harmless and falling is a short cut', () => {
    const w = makeWorld(load([...FRAME, line('black', [[8, 780], [900, 780]]), gem, wall]), { exit: true, still: true })
    const s = start(w)
    run(w, s, idle, 1)
    const seen = run(w, s, right, 6)
    expect(seen).not.toContain('lost')
    expect(s.status).toBe('won')
  })
  test('a way out that cannot be reached opens by itself after a while', () => {
    const w = makeWorld(load([...FRAME, GROUND, gem, line('black', [[900, 780], [900, 100]], 20)]), { exit: true })
    const s = start(w)
    run(w, s, idle, 1)
    run(w, s, right, 5)
    expect(s.status).toBe('play')
    run(w, s, right, 8)
    expect(s.status).toBe('won')
  })
  test('with no treasure at all, getting to the right side is enough', () => {
    const w = makeWorld(load([...FRAME, GROUND]), { exit: true })
    const s = start(w)
    run(w, s, right, 6)
    expect(s.status).toBe('won')
  })
  test('a page without a hero borrows the one from the page before', () => {
    const first = load([...FRAME, GROUND])
    const next = load([GROUND, gem])
    expect(next.hero).toBeNull()
    const w = makeWorld(next, { hero: first.hero! })
    expect(w.hero).toEqual(makeWorld(first).hero)
    const s = start(w)
    expect(s.x).toBeLessThan(200)
    run(w, s, idle, 1.5)
    expect(s.grounded).toBe(true)
  })
})
