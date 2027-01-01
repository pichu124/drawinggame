import { describe, expect, test } from 'vitest'
import { MISSIONS, pickMission } from '../src/ui/missions'
import { sampleDrawing, CLASSIC, type Stroke } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { readInk } from '../src/vision/ink'
import { buildLevel } from '../src/vision/level'

const line = (role: keyof typeof CLASSIC, pts: number[][], width = 13): Stroke => ({ color: CLASSIC[role], width, pts: pts.map(([x, y]) => ({ x, y })) })
const page = (add: Stroke[] = [], leaveOut?: string) => {
  const d = sampleDrawing()
  return buildLevel(readInk(toImg({ ...d, strokes: [...d.strokes.filter((s) => s.part !== leaveOut), ...add] })))
}
const mission = (id: string) => MISSIONS.find((m) => m.id === id)!
const before = page()

describe('missions after a win', () => {
  test('are not done when nothing was drawn', () => {
    const same = page()
    for (const m of MISSIONS) expect(m.done(before, same), m.id).toBe(false)
  })
  test('a new monster counts, a new treasure does not', () => {
    expect(mission('monster').done(before, page([line('red', [[330, 720], [330, 730]], 50)]))).toBe(true)
    expect(mission('monster').done(before, page([line('blue', [[330, 720], [330, 730]], 50)]))).toBe(false)
  })
  test('a treasure must be high to count as up high', () => {
    expect(mission('high').done(before, page([line('blue', [[600, 200], [600, 210]], 50)]))).toBe(true)
    expect(mission('high').done(before, page([line('blue', [[330, 700], [330, 710]], 50)]))).toBe(false)
  })
  test('a monster in the sky flies, one on the ground does not', () => {
    expect(mission('flyer').done(before, page([line('red', [[330, 380], [330, 390]], 50)]))).toBe(true)
    expect(mission('flyer').done(before, page([line('red', [[330, 725], [330, 735]], 50)]))).toBe(false)
  })
  test('only a small monster counts as tiny', () => {
    expect(mission('tiny').done(before, page([line('red', [[330, 740], [330, 742]], 30)]))).toBe(true)
    expect(mission('tiny').done(before, page([line('red', [[330, 700], [330, 710]], 90)]))).toBe(false)
  })
  test('a new step counts', () => expect(mission('step').done(before, page([line('black', [[330, 420], [480, 420]])]))).toBe(true))
  test('a spring is only asked for when there is none', () => {
    const bare = page([], 'spring')
    expect(mission('spring').fits(before)).toBe(false)
    expect(mission('spring').fits(bare)).toBe(true)
    expect(mission('spring').done(bare, before)).toBe(true)
  })
  test('there is always something to ask', () => {
    const full = page([
      ...[300, 420, 540, 660].map((x) => line('red', [[x, 700], [x, 710]], 50)),
      ...[300, 420, 540, 660, 780, 900].map((x) => line('blue', [[x, 150], [x, 160]], 50)),
    ])
    const step = mission('step')
    expect(MISSIONS.filter((m) => m.fits(full))).toEqual([step])
    expect(pickMission(full, step)).toBe(step)
  })
  test('asking again gives another one', () => {
    let last = pickMission(before)
    for (let i = 0; i < 20; i++) {
      const next = pickMission(before, last)
      expect(next.id).not.toBe(last.id)
      last = next
    }
  })
  test('after a hard win nothing is asked for that makes it harder', () => {
    for (let i = 0; i < 60; i++) expect(pickMission(before, undefined, true).pen).not.toBe('red')
  })
})
