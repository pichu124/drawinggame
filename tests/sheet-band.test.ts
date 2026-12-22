import { expect, test } from 'vitest'
import { CLASSIC, type Drawing } from '../src/synth/drawing'
import { DAYLIGHT, YELLOW_LAMP, photograph, randomShot } from '../src/synth/photo'
import { findSheet } from '../src/vision/sheet'

/** A page whose ground is a thick coloured-in band. */
const band = (role: 'black' | 'green', thick: number, margin: number): Drawing => {
  const y = 849 - margin - thick / 2
  const x = thick / 2 + 4
  return {
    w: 1200, h: 849, truth: [], frame: { x: 0, y: 0, w: 0, h: 0 },
    strokes: [{ color: CLASSIC[role], width: thick, pts: [{ x, y }, { x: 1200 - x, y }] }],
  }
}

for (const [role, thick, margin, seed, light] of [
  ['black', 40, 40, 1, DAYLIGHT], ['black', 100, 30, 2, YELLOW_LAMP], ['black', 170, 20, 3, DAYLIGHT],
  ['green', 120, 30, 4, DAYLIGHT], ['black', 90, 40, 5, YELLOW_LAMP], ['black', 60, 25, 6, DAYLIGHT],
] as const)
  test(`coloured-in ${role} ground, ${thick} thick with ${margin} below, is still part of the page (shot ${seed})`, () => {
    const shot = randomShot(seed, light)
    const quad = findSheet(photograph(band(role, thick, margin), shot))
    expect(quad).not.toBeNull()
    const off = Math.max(...quad!.map((p, i) => Math.hypot(p.x - shot.quad[i].x, p.y - shot.quad[i].y)))
    expect(off).toBeLessThan(24)
  })
