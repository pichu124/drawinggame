import { expect, test, describe } from 'vitest'
import { findSheet } from '../src/vision/sheet'
import { solveHomography, warpSheet, quadAspect } from '../src/vision/warp'
import { makeImg, type Quad } from '../src/vision/image'
import { randomDrawing, sampleDrawing } from '../src/synth/drawing'
import { DAYLIGHT, WHITE_LAMP, YELLOW_LAMP, photograph, randomShot, toImg } from '../src/synth/photo'

const worst = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)))

describe('solveHomography', () => {
  test('maps each source corner onto its target corner', () => {
    const from: Quad = [{ x: 10, y: 20 }, { x: 300, y: 5 }, { x: 320, y: 240 }, { x: 0, y: 200 }]
    const to: Quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }]
    const m = solveHomography(from, to)
    from.forEach((p, i) => {
      const q = m[6] * p.x + m[7] * p.y + 1
      expect((m[0] * p.x + m[1] * p.y + m[2]) / q).toBeCloseTo(to[i].x, 6)
      expect((m[3] * p.x + m[4] * p.y + m[5]) / q).toBeCloseTo(to[i].y, 6)
    })
  })
})

describe('findSheet', () => {
  for (const [name, light] of [['daylight', DAYLIGHT], ['white lamp', WHITE_LAMP], ['yellow lamp', YELLOW_LAMP]] as const)
    test(`finds the corners of hand-held photos in ${name}`, () => {
      for (let s = 1; s <= 6; s++) {
        const shot = randomShot(s, light)
        const quad = findSheet(photograph(randomDrawing(s), shot))
        expect(quad, `seed ${s}`).not.toBeNull()
        expect(worst(quad!, shot.quad), `seed ${s}`).toBeLessThan(14)
      }
    })

  test('finds a sheet that is turned well away from straight', () => {
    const quad: Quad = [{ x: 420, y: 90 }, { x: 1290, y: 420 }, { x: 1040, y: 1010 }, { x: 150, y: 640 }]
    const found = findSheet(photograph(sampleDrawing(), randomShot(3, DAYLIGHT, { quad })))
    expect(found).not.toBeNull()
    expect(worst(found!, quad)).toBeLessThan(14)
  })

  test('uses the whole picture when it is already a flat scan', () => {
    const img = toImg(sampleDrawing())
    const found = findSheet(img)
    expect(found).not.toBeNull()
    expect(worst(found!, [{ x: 0, y: 0 }, { x: img.w, y: 0 }, { x: img.w, y: img.h }, { x: 0, y: img.h }])).toBeLessThan(14)
  })

  test('says so when there is no sheet', () => {
    const img = makeImg(640, 480)
    for (let y = 0; y < 480; y++)
      for (let x = 0; x < 640; x++) {
        const v = 90 + 60 * Math.sin(x / 9) * Math.cos(y / 11)
        img.data.set([v, v * 0.7, v * 0.5, 255], (y * 640 + x) * 4)
      }
    expect(findSheet(img)).toBeNull()
  })
})

describe('warpSheet', () => {
  test('gives back an upright page with the paper at every corner', () => {
    const shot = randomShot(2, DAYLIGHT, { falloff: 0, shadow: 0, desk: [0.1, 0.1, 0.1] })
    const page = warpSheet(photograph(sampleDrawing(), shot), shot.quad, 1200)
    expect(page.w).toBe(1200)
    expect(page.w / page.h).toBeGreaterThan(1.1)
    for (const [x, y] of [[8, 8], [page.w - 9, 8], [8, page.h - 9], [page.w - 9, page.h - 9]])
      expect(page.data[(y * page.w + x) * 4]).toBeGreaterThan(190)
  })

  test('snaps nearly-A4 shapes to A4', () => {
    expect(quadAspect([{ x: 0, y: 0 }, { x: 1350, y: 0 }, { x: 1350, y: 1000 }, { x: 0, y: 1000 }])).toBeCloseTo(Math.SQRT2, 2)
    expect(quadAspect([{ x: 0, y: 0 }, { x: 1220, y: 0 }, { x: 1220, y: 1000 }, { x: 0, y: 1000 }])).toBeCloseTo(Math.SQRT2, 2)
    expect(quadAspect([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }])).toBeCloseTo(1, 2)
  })
})
