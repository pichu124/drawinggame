import { describe, expect, test } from 'vitest'
import { hop, makeWorld, shift, start, step, type Input, type World } from '../src/game/physics'
import { CLASSIC, randomDrawing, sampleDrawing, type Drawing, type Stroke } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { readInk } from '../src/vision/ink'
import { background, buildLevel } from '../src/vision/level'
import { canWin } from './solver'

const line = (role: keyof typeof CLASSIC, pts: number[][], width = 13): Stroke => ({ color: CLASSIC[role], width, pts: pts.map(([x, y]) => ({ x, y })) })
const FRAME = [line('black', [[40, 40], [240, 40], [240, 250], [40, 250], [40, 40]], 9), line('black', [[140, 70], [140, 210]], 40)]
const GROUND = line('black', [[8, 780], [1192, 780]])
const load = (...strokes: Stroke[]) => buildLevel(readInk(toImg({ w: 1200, h: 849, strokes: [...FRAME, ...strokes], truth: [], frame: { x: 0, y: 0, w: 0, h: 0 } } satisfies Drawing)))
const idle: Input = { left: false, right: false, jump: false }

/** Everywhere the first monster goes in 20 seconds. */
function roam(w: World, i = w.things.findIndex((t) => t.kind === 'monster')) {
  const s = start(w)
  const xs: number[] = []
  const ys: number[] = []
  let fastest = 0
  for (let t = 0; t < 2400; t++) {
    step(w, s, idle)
    const at = shift(w, s, i)
    if (xs.length) fastest = Math.max(fastest, Math.hypot(at.x - xs.at(-1)!, at.y - ys.at(-1)!) * 120)
    xs.push(at.x)
    ys.push(at.y)
  }
  const span = (v: number[]) => Math.max(...v) - Math.min(...v)
  return { wide: span(xs), tall: span(ys), min: Math.min(...xs), max: Math.max(...xs), fastest }
}
const blob = (x: number, y: number, size: number) => line('red', [[x, y], [x, y + 1]], size)

describe('monsters have character', () => {
  test('one standing on the ground walks to and fro', () => {
    const r = roam(makeWorld(load(GROUND, blob(700, 745, 55))))
    expect(r.wide).toBeGreaterThan(80)
    expect(r.wide).toBeLessThan(200)
    expect(r.tall).toBeLessThan(12)
  })
  test('one in the air flies up and down', () => {
    const r = roam(makeWorld(load(GROUND, blob(700, 400, 55))))
    expect(r.wide).toBeLessThan(1)
    expect(r.tall).toBeGreaterThan(50)
  })
  test('small ones are faster than big ones', () => {
    const small = roam(makeWorld(load(GROUND, blob(700, 755, 34)))).fastest
    const big = roam(makeWorld(load(GROUND, blob(700, 700, 140)))).fastest
    expect(small).toBeGreaterThan(big * 1.7)
    expect(small).toBeLessThan(130) // slower than a running hero by far
  })
  test('a wide row of spikes stays put', () => {
    const r = roam(makeWorld(load(GROUND, line('red', [[600, 760], [780, 760]], 30))))
    expect(r.wide + r.tall).toBe(0)
  })
  test('one on a step turns round before the edge', () => {
    const w = makeWorld(load(GROUND, line('black', [[600, 560], [800, 560]]), blob(700, 527, 55)))
    const { box } = w.things[0]
    const r = roam(w)
    expect(r.wide).toBeGreaterThan(20)
    expect(box.x + r.min).toBeGreaterThan(580)
    expect(box.x + box.w + r.max).toBeLessThan(820)
  })
  test('one follows the slope it stands on', () => {
    const r = roam(makeWorld(load(line('black', [[8, 780], [500, 780], [1192, 640]]), blob(800, 685, 50))))
    expect(r.tall).toBeGreaterThan(8)
  })
  test('one never walks to where the hero starts', () => {
    const w = makeWorld(load(GROUND, blob(250, 745, 55)))
    const { box } = w.things[0]
    const s = start(w)
    for (let t = 0; t < 2400; t++) step(w, s, idle)
    expect(s.status).toBe('play')
    expect(box.x + roam(w).min).toBeGreaterThan(w.spawn.x + w.half)
  })
  test('the ground stays whole where one walks away', () => {
    // Red drawn right over the line leaves no black there.
    const l = load(GROUND, blob(700, 765, 60))
    const w = makeWorld(l)
    const row = (x: number) => {
      for (let y = 760; y < 800; y += w.cell) if (w.solid[Math.floor(y / w.cell) * w.cols + Math.floor(x / w.cell)]) return true
      return false
    }
    for (let x = 640; x < 760; x += 6) expect(row(x), `ground at ${x}`).toBe(true)
    const bg = background(l)
    let dark = 0
    for (let y = 760; y < 800; y++) if (bg.data[(y * bg.w + 700) * 4] < 110) dark++
    expect(dark).toBeGreaterThan(5)
  })
  test('one below a platform never comes up through it', () => {
    const w = makeWorld(load(GROUND, line('black', [[40, 330], [300, 330]]), blob(150, 385, 55)))
    const s = start(w)
    for (let t = 0; t < 2400; t++) step(w, s, idle)
    expect(s.status).toBe('play')
  })
  test('one on the ground with no room to walk stays, it does not sink', () => {
    const w = makeWorld(load(GROUND, blob(240, 745, 55), line('red', [[330, 760], [420, 760]], 30)))
    w.things.forEach((_, i) => expect(roam(w, i).tall).toBeLessThan(5))
  })
  test('a wide bird in the sky flies, wide spikes in a pit do not', () => {
    const bird = makeWorld(load(GROUND, line('red', [[620, 380], [700, 420], [780, 380]], 14)))
    expect(bird.things[0].box.w).toBeGreaterThan(bird.things[0].box.h * 2.2)
    expect(roam(bird).tall).toBeGreaterThan(50)
    const pit = makeWorld(load(line('black', [[8, 740], [500, 740]]), line('black', [[760, 740], [1192, 740]]), line('red', [[540, 800], [720, 800]], 30)))
    expect(roam(pit).tall).toBe(0)
  })
  test('lessons can ask for monsters that stand still', () => {
    const r = roam(makeWorld(load(GROUND, blob(700, 745, 55)), { still: true }))
    expect(r.wide + r.tall).toBe(0)
  })
})

describe('a second player makes monsters hop', () => {
  const w = makeWorld(load(GROUND, blob(700, 745, 55), blob(700, 300, 55)), { still: true })
  const walker = w.things.findIndex((t) => t.box.y > 500)
  const bat = 1 - walker
  const watch = (i: number) => {
    const s = start(w)
    expect(hop(w, s, i)).toBe(true)
    const ys: number[] = []
    for (let t = 0; t < 120; t++) step(w, s, idle), ys.push(shift(w, s, i).y)
    return { s, ys }
  }
  test('up and back down to where it was', () => {
    const { ys } = watch(walker)
    expect(Math.min(...ys)).toBeLessThan(-90)
    expect(Math.max(...ys)).toBe(0)
    expect(ys.at(-1)).toBe(0)
  })
  test('one in the air swoops down, but not into the ground', () => {
    const { ys } = watch(bat)
    expect(Math.max(...ys)).toBeGreaterThan(90)
    expect(Math.max(...ys)).toBeLessThan(440)
    expect(ys.at(-1)).toBe(0)
  })
  test('it needs a rest between hops', () => {
    const s = start(w)
    expect(hop(w, s, walker)).toBe(true)
    expect(hop(w, s, walker)).toBe(false)
    for (let t = 0; t < 200; t++) step(w, s, idle)
    expect(hop(w, s, walker)).toBe(true)
  })
  test('only monsters hop', () => {
    const page = makeWorld(load(GROUND, line('blue', [[900, 700], [900, 701]], 50)))
    expect(hop(page, start(page), 0)).toBe(false)
  })
})

describe('pages stay winnable with moving monsters', () => {
  test('the sample', () => expect(canWin(makeWorld(buildLevel(readInk(toImg(sampleDrawing())))))).toBe(true))
  for (let seed = 1; seed <= 12; seed++)
    test(`random page ${seed}`, () => expect(canWin(makeWorld(buildLevel(readInk(toImg(randomDrawing(seed))))))).toBe(true))
})

describe('a monster on the ground can always be jumped over', () => {
  const star = line('blue', [[1080, 740], [1080, 741]], 40)
  // One centimetre of A4 paper is about 40 pixels here.
  const crown = (w: number, h: number) => line('red', [[620 - w / 2, 776], [620 - w / 2, 776 - h], [620 - w / 4, 776 - h * 0.6], [620, 776 - h], [620 + w / 4, 776 - h * 0.6], [620 + w / 2, 776 - h], [620 + w / 2, 776], [620 - w / 2, 776]])
  for (const [what, shape] of Object.entries({ 'round, 4 cm': blob(620, 700, 160), 'round, 5 cm': blob(620, 680, 200), 'round, 7 cm': blob(620, 640, 280), 'a crown of 5 by 4 cm': crown(200, 160), 'a crown of 7 by 6 cm': crown(280, 240), 'spikes of 8 cm': crown(320, 50) }))
    test(what, () => {
      const level = load(GROUND, shape, star)
      const w = makeWorld(level)
      const i = w.things.findIndex((t) => t.kind === 'monster')
      const [drawn, now] = [level.things[i].box, w.things[i].box]
      expect(Math.abs(now.y + now.h - drawn.y - drawn.h)).toBeLessThan(2)
      expect(w.things[i].mask.length).toBe(now.w * now.h)
      expect(canWin(w)).toBe(true)
    })
  test('small ones and flying ones keep their size', () => {
    for (const shape of [blob(700, 740, 75), blob(700, 300, 200)]) {
      const level = load(GROUND, shape, star)
      expect(makeWorld(level).things.map((t) => t.box)).toEqual(level.things.map((t) => t.box))
    }
  })
})
