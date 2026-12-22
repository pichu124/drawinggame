import { clamp, makeImg, type Img, type Quad } from '../vision/image'
import { solveHomography } from '../vision/warp'
import { rng, type Drawing, type RGB } from './drawing'

/** Draw marker strokes onto white paper. Values are how much light the page reflects. */
export function rasterize(d: Drawing): { w: number; h: number; data: Float32Array } {
  const { w, h } = d
  const data = new Float32Array(w * h * 3).fill(0.97)
  const cover = new Float32Array(w * h)
  for (const s of d.strokes) {
    cover.fill(0)
    const r = s.width / 2
    const stamp = (cx: number, cy: number) => {
      for (let y = Math.max(0, Math.floor(cy - r - 1)); y <= Math.min(h - 1, cy + r + 1); y++)
        for (let x = Math.max(0, Math.floor(cx - r - 1)); x <= Math.min(w - 1, cx + r + 1); x++) {
          const a = clamp(r + 0.5 - Math.hypot(x - cx, y - cy), 0, 1)
          if (a > cover[y * w + x]) cover[y * w + x] = a
        }
    }
    if (s.pts.length === 1) stamp(s.pts[0].x, s.pts[0].y)
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i]
      const b = s.pts[i + 1]
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2))
      for (let k = 0; k <= n; k++) stamp(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n)
    }
    for (let i = 0; i < w * h; i++) {
      const a = cover[i] * 0.96
      if (a) for (let c = 0; c < 3; c++) data[i * 3 + c] *= 1 - a + a * s.color[c]
    }
  }
  return { w, h, data }
}

/** A clean scan of the drawing: no camera, no lamp. */
export function toImg(d: Drawing): Img {
  const r = rasterize(d)
  const out = makeImg(r.w, r.h)
  for (let i = 0; i < r.w * r.h; i++) {
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = r.data[i * 3 + c] * 255
    out.data[i * 4 + 3] = 255
  }
  return out
}

export interface Shot {
  w: number
  h: number
  quad: Quad
  /** Colour of the light, as red, green, blue gains. */
  light: RGB
  /** 0 = even light, 0.5 = far corner is half as bright. */
  falloff: number
  /** Soft shadow of a hand or phone across the page. */
  shadow: number
  desk: RGB
  noise: number
  seed: number
}

export const DAYLIGHT: RGB = [0.93, 0.95, 0.97]
export const WHITE_LAMP: RGB = [0.8, 0.83, 0.8]
export const YELLOW_LAMP: RGB = [0.92, 0.72, 0.42]

/** Photograph the page: perspective, lamp colour, uneven light, blur, noise, chroma loss. */
export function photograph(d: Drawing, o: Shot): Img {
  const page = rasterize(d)
  const rand = rng(o.seed)
  const corners: Quad = [
    { x: 0, y: 0 },
    { x: page.w, y: 0 },
    { x: page.w, y: page.h },
    { x: 0, y: page.h },
  ]
  const m = solveHomography(o.quad, corners)
  const buf = new Float32Array(o.w * o.h * 3)
  const sx = rand() * o.w
  const sy = rand() * o.h
  for (let y = 0; y < o.h; y++)
    for (let x = 0; x < o.w; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let k = 0.25; k < 1; k += 0.5) {
        const px = x + k
        const py = y + k
        const q = m[6] * px + m[7] * py + 1
        const u = (m[0] * px + m[1] * py + m[2]) / q
        const v = (m[3] * px + m[4] * py + m[5]) / q
        if (u >= 0 && v >= 0 && u < page.w && v < page.h) {
          const i = ((v | 0) * page.w + (u | 0)) * 3
          r += page.data[i] / 2
          g += page.data[i + 1] / 2
          b += page.data[i + 2] / 2
        } else {
          const grain = 1 + 0.08 * Math.sin(y * 0.09 + Math.sin(x * 0.01) * 3)
          r += (o.desk[0] * grain) / 2
          g += (o.desk[1] * grain) / 2
          b += (o.desk[2] * grain) / 2
        }
      }
      const far = Math.hypot(x / o.w, y / o.h) / Math.SQRT2
      let e = 1 - o.falloff * far
      if (o.shadow) {
        const t = (Math.hypot(x - sx, (y - sy) * 1.4) - o.w * 0.28) / (o.w * 0.08)
        e *= 1 - o.shadow * clamp(0.5 - t / 2, 0, 1)
      }
      const j = (y * o.w + x) * 3
      buf[j] = r * e * o.light[0]
      buf[j + 1] = g * e * o.light[1]
      buf[j + 2] = b * e * o.light[2]
    }
  // Sensor noise, then keep only one colour sample per 2x2 block, as JPEG does.
  const out = makeImg(o.w, o.h)
  const curve = Float32Array.from({ length: 4097 }, (_, i) => 255 * Math.pow(i / 4096, 1 / 1.15))
  const gamma = (v: number) => curve[(clamp(v, 0, 1) * 4096) | 0]
  for (let i = 0; i < buf.length; i++) buf[i] = gamma(buf[i] + (rand() + rand() - 1) * o.noise)
  const cells: number[] = []
  for (let y = 0; y < o.h; y += 2)
    for (let x = 0; x < o.w; x += 2) {
      let cr = 0
      let cb = 0
      let n = 0
      cells.length = 0
      for (let dy = 0; dy < 2 && y + dy < o.h; dy++)
        for (let dx = 0; dx < 2 && x + dx < o.w; dx++) {
          const j = ((y + dy) * o.w + x + dx) * 3
          const l = 0.3 * buf[j] + 0.59 * buf[j + 1] + 0.11 * buf[j + 2]
          cr += buf[j] - l
          cb += buf[j + 2] - l
          n++
          cells.push((y + dy) * o.w + x + dx, l)
        }
      cr /= n
      cb /= n
      for (let k = 0; k < cells.length; k += 2) {
        const i = cells[k] * 4
        const l = cells[k + 1]
        out.data[i] = l + cr
        out.data[i + 1] = l - (0.3 * cr + 0.11 * cb) / 0.59
        out.data[i + 2] = l + cb
        out.data[i + 3] = 255
      }
    }
  return out
}

/** A believable hand-held shot, different for every seed. */
export function randomShot(seed: number, light: RGB, over: Partial<Shot> = {}): Shot {
  const r = rng(seed * 7919 + 13)
  const w = 1440
  const h = 1080
  const j = (n: number) => (r() - 0.5) * 2 * n
  const mx = 90 + r() * 70
  const my = 90 + r() * 50
  const lean = r() * 70
  const desks: RGB[] = [[0.42, 0.27, 0.16], [0.25, 0.27, 0.3], [0.62, 0.45, 0.3], [0.2, 0.33, 0.4], [0.68, 0.66, 0.62]]
  return {
    w,
    h,
    quad: [
      { x: mx + lean + j(25), y: my + j(25) },
      { x: w - mx - lean + j(25), y: my + j(25) },
      { x: w - mx + j(25), y: h - my + j(25) },
      { x: mx + j(25), y: h - my + j(25) },
    ],
    light,
    falloff: 0.1 + r() * 0.3,
    shadow: r() < 0.5 ? 0.15 + r() * 0.2 : 0,
    desk: desks[Math.floor(r() * desks.length)],
    noise: 0.025,
    seed,
    ...over,
  }
}
