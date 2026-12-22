import { clamp, makeImg, type Img, type Quad } from './image'

/** The 3x3 perspective map (last entry fixed at 1) that takes each `from` corner to its `to` corner. */
export function solveHomography(from: Quad, to: Quad): number[] {
  const a: number[][] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]
    const { x: u, y: v } = to[i]
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let c = 0; c < 8; c++) {
    let p = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    ;[a[c], a[p]] = [a[p], a[c]]
    const d = a[c][c] || 1e-12
    for (let k = c; k < 9; k++) a[c][k] /= d
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const f = a[r][c]
      if (f) for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k]
    }
  }
  return [...a.map((row) => row[8]), 1]
}

/** Width divided by height of the real page, judged from its corners. Close to A4 counts as A4. */
export function quadAspect([tl, tr, br, bl]: Quad): number {
  const len = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
  const w = len(tl, tr) + len(bl, br)
  const h = len(tl, bl) + len(tr, br)
  const ratio = clamp(w / Math.max(h, 1), 0.5, 2)
  for (const a4 of [Math.SQRT2, Math.SQRT1_2]) if (Math.abs(ratio / a4 - 1) < 0.13) return a4
  return ratio
}

/** Cut the page out of the photo and lay it flat. */
export function warpSheet(src: Img, quad: Quad, longSide: number): Img {
  const aspect = quadAspect(quad)
  const w = Math.round(aspect >= 1 ? longSide : longSide * aspect)
  const h = Math.round(aspect >= 1 ? longSide / aspect : longSide)
  const m = solveHomography([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], quad)
  const out = makeImg(w, h)
  const s = src.data
  const maxX = src.w - 1.001
  const maxY = src.h - 1.001
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = x + 0.5
      const py = y + 0.5
      const q = m[6] * px + m[7] * py + 1
      const u = clamp((m[0] * px + m[1] * py + m[2]) / q - 0.5, 0, maxX)
      const v = clamp((m[3] * px + m[4] * py + m[5]) / q - 0.5, 0, maxY)
      const x0 = u | 0
      const y0 = v | 0
      const fx = u - x0
      const fy = v - y0
      const i = (y0 * src.w + x0) * 4
      const j = i + src.w * 4
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++)
        out.data[o + c] =
          (s[i + c] * (1 - fx) + s[i + 4 + c] * fx) * (1 - fy) + (s[j + c] * (1 - fx) + s[j + 4 + c] * fx) * fy
      out.data[o + 3] = 255
    }
  return out
}

/** Quarter turn clockwise. */
export function turnImg(src: Img): Img {
  const out = makeImg(src.h, src.w)
  const from = new Uint32Array(src.data.buffer)
  const to = new Uint32Array(out.data.buffer)
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) to[x * out.w + (src.h - 1 - y)] = from[y * src.w + x]
  return out
}
