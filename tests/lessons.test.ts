import { describe, expect, test } from 'vitest'
import { makeWorld, start, step, type Input } from '../src/game/physics'
import { LESSONS } from '../src/synth/lessons'
import { drawingSteps, sampleDrawing } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { readInk } from '../src/vision/ink'
import { buildLevel } from '../src/vision/level'
import { canWin } from './solver'

const idle: Input = { left: false, right: false, jump: false }
const worlds = LESSONS.map((l) => makeWorld(buildLevel(readInk(toImg(l.drawing()))), { still: true }))
/** Hold the given buttons for a while and see how it ends. */
const hold = (i: number, input: Input, seconds = 6) => {
  const s = start(worlds[i])
  for (let t = 0; t < 180; t++) step(worlds[i], s, idle)
  for (let t = 0; t < seconds * 120; t++) step(worlds[i], s, input)
  return s.status
}

describe('the lessons', () => {
  test('there is one for each thing to learn', () => expect(LESSONS.map((l) => l.name)).toEqual(['walk', 'jump', 'monster', 'spring']))
  test('every lesson can be won', () => {
    for (const w of worlds) expect(canWin(w)).toBe(true)
  })
  test('walking is enough for the first', () => expect(hold(0, { ...idle, right: true })).toBe('won'))
  test('the second needs a jump', () => expect(hold(1, { ...idle, right: true })).toBe('play'))
  test('in the third, walking on hits the monster', () => expect(hold(2, { ...idle, right: true })).toBe('lost'))
  test('in the fourth, the spring does the work: just keep walking', () => expect(hold(3, { ...idle, right: true })).toBe('won'))
  test('in the fourth, the treasure is too high without the spring', () => {
    const w = { ...worlds[3], things: worlds[3].things.filter((t) => t.kind !== 'spring') }
    expect(canWin(w, 8000)).toBe(false)
  })
})

test('the drawing steps add up to the whole sample page, in a sensible order', () => {
  const steps = drawingSteps()
  expect(steps.map((s) => s.part)).toEqual(['frame', 'hero', 'ground', 'treasure', 'monster', 'spring'])
  expect(steps.every((s) => s.strokes.length > 0)).toBe(true)
  expect(steps.flatMap((s) => s.strokes)).toHaveLength(sampleDrawing().strokes.length)
})
