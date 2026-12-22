import { expect } from 'vitest'
import { scan } from '../src/vision/scan'
import { CLASSIC, TRICKY, randomDrawing, type Drawing } from '../src/synth/drawing'
import { photograph, randomShot } from '../src/synth/photo'
import type { RGB } from '../src/synth/drawing'
import type { Level } from '../src/vision/level'

const KIND = { red: 'monster', green: 'spring', blue: 'treasure' } as const

/** Everything the scanner got wrong on this drawing. Empty means a perfect read. */
export function mistakes(d: Drawing, level: Level): string[] {
  const k = level.w / d.w
  const out: string[] = []
  const left = [...level.things]
  for (const t of d.truth) {
    const i = left.findIndex(
      (g) => g.kind === KIND[t.role] && Math.hypot(g.box.x + g.box.w / 2 - t.x * k, g.box.y + g.box.h / 2 - t.y * k) < 40,
    )
    if (i < 0) out.push(`missed ${KIND[t.role]} at ${Math.round(t.x)},${Math.round(t.y)}`)
    else left.splice(i, 1)
  }
  for (const g of left) out.push(`extra ${g.kind} at ${Math.round(g.box.x)},${Math.round(g.box.y)}`)
  if (!level.hero) out.push('no hero')
  return out
}

/** Read 8 drawings under one kind of light, with ordinary pens or with pens that look alike. */
export function checkLight(light: RGB, name: 'classic' | 'tricky') {
  const report: string[] = []
  const pens = name === 'tricky' ? TRICKY : CLASSIC
  for (let seed = 1; seed <= 8; seed++) {
    const d = randomDrawing(seed + (name === 'tricky' ? 100 : 0), pens)
    const got = scan(photograph(d, randomShot(seed, light)))
    const m = got ? mistakes(d, got.level) : ['no sheet']
    if (m.length) report.push(`${name} ${seed}: ${m.join('; ')}`)
  }
  expect(report).toEqual([])
}
