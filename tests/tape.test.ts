import { describe, expect, test } from 'vitest'
import { DT, hop, makeWorld, start, step, type Input } from '../src/game/physics'
import { newTape, playback, record, seconds } from '../src/game/tape'
import { randomDrawing, sampleDrawing } from '../src/synth/drawing'
import { toImg } from '../src/synth/photo'
import { readInk } from '../src/vision/ink'
import { buildLevel } from '../src/vision/level'

describe('a recorded run', () => {
  for (const d of [sampleDrawing(), randomDrawing(2)])
    test('plays back exactly, moving monsters and hops included', () => {
      const w = makeWorld(buildLevel(readInk(toImg(d))))
      const monster = w.things.findIndex((t) => t.kind === 'monster')
      const s = start(w)
      s.held = true
      const tape = newTape(true)
      const input: Input = { left: false, right: false, jump: false }
      const seen: number[] = []
      for (let i = 0; i < 1500; i++) {
        input.right = i % 400 > 60
        input.left = i % 400 < 20
        input.jump = i % 97 < 30
        if (i % 333 === 5 && hop(w, s, monster)) tape.hops.push([tape.keys.length, monster])
        record(tape, input)
        step(w, s, input)
        seen.push(s.x, s.y)
      }
      const again = start(w)
      again.held = tape.held
      const got: number[] = []
      for (let i = 0; i < 1500; i++) {
        playback(tape, i, w, again)
        got.push(again.x, again.y)
      }
      expect(got).toEqual(seen)
      expect(again).toEqual(s)
      expect(seconds(tape)).toBeCloseTo(1500 * DT)
    })
  test('past its end nothing more is pressed', () => {
    const w = makeWorld(buildLevel(readInk(toImg(sampleDrawing()))))
    const s = start(w)
    for (let i = 0; i < 300; i++) playback(newTape(false), i, w, s)
    expect(s.x).toBe(w.spawn.x)
  })
})
