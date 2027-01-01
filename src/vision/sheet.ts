import type { Img, Pt, Quad } from './image'
import { spread, spreadMask } from './morph'

const SMALL = 360

/**
 * Find the four corners of the paper, or null when unsure.
 *
 * Pen strokes are wiped out first, so the paper becomes one smooth patch with a
 * step at its edge. We then try several ways to pick out that patch (brightness
 * levels, and spreading out from the middle until a step), fit four straight
 * sides to each, and keep the one that looks most like a sheet on a table.
 */
export function findSheet(photo: Img): Quad | null {
  return findPage(photo)?.quad ?? null
}

/** The same, and whether one side may be the edge of a shadow that lies across the paper. */
export function findPage(photo: Img): { quad: Quad; shadow: boolean } | null {
  const scale = Math.min(1, SMALL / Math.max(photo.w, photo.h))
  const w = Math.max(8, Math.round(photo.w * scale))
  const h = Math.max(8, Math.round(photo.h * scale))
  const small = shrink(photo, w, h)
  const flat = small.map((ch) => spread(spread(ch, w, h, 4, true), w, h, 4, false))
  const lum = new Float32Array(w * h)
  for (let i = 0; i < lum.length; i++) lum[i] = 0.3 * flat[0][i] + 0.59 * flat[1][i] + 0.11 * flat[2][i]

  const masks: Uint8Array[] = []
  const sorted = Float32Array.from(lum).sort()
  const lo = sorted[Math.floor(sorted.length * 0.02)]
  const hi = sorted[Math.floor(sorted.length * 0.98)]
  for (let k = 1; k < 9; k++) {
    const t = lo + ((hi - lo) * k) / 9
    const m = new Uint8Array(w * h)
    for (let i = 0; i < m.length; i++) if (lum[i] > t) m[i] = 1
    masks.push(m)
  }
  const blobs = masks.map((m) => biggestBlob(m, w, h))
  for (const [sx, sy] of [[0.5, 0.5], [0.4, 0.4], [0.6, 0.6]])
    for (const t of [3, 5, 8, 12, 18]) blobs.push(grow(flat, w, h, Math.floor(w * sx), Math.floor(h * sy), t))
  blobs.push(...pairs(flat, w, h))
  for (const t of [0.03, 0.06, 0.1, 0.16]) blobs.push(biggestBlob(sameTint(flat, lum, w, h, t), w, h))

  const found: { quad: Pt[]; area: number; score: number }[] = []
  const tried = new Set<string>()
  for (const blob of blobs) {
    if (!blob) continue
    let area = 0
    let sum = 0
    for (let i = 0; i < blob.length; i++) if (blob[i]) area++, (sum += i)
    // Many ways of looking find the very same patch.
    if (area < w * h * 0.1 || tried.has(`${area} ${sum}`)) continue
    tried.add(`${area} ${sum}`)
    fillHoles(blob, w, h)
    const solid = spreadMask(spreadMask(blob, w, h, 3, 0), w, h, 3, 1)
    const quad = fitQuad(solid, w, h)
    if (!quad) continue
    const iou = overlap(solid, w, h, quad)
    if (iou < 0.9 || roughness(lum, solid, w, h) > 8) continue
    found.push({ quad, area, score: iou * iou * (0.4 + 0.6 * edgeContrast(flat, lum, w, h, quad)) })
  }
  if (!found.length) return null
  let best = found.reduce((a, b) => (b.score > a.score ? b : a))
  // One much larger that looks about as good is the better guess: the smaller may end at a shadow.
  for (const f of found) if (f.area > best.area * 1.2 && f.score > best.score * 0.97) best = f
  const { quad, shadow } = reachPastInk(best.quad, flat, w, h)
  return { quad: upright(quad.map((p) => ({ x: (p.x * photo.w) / w, y: (p.y * photo.h) / h }))), shadow }
}

/**
 * The clear edge of a shadow cuts the paper in two, and the table with it. So
 * join every two of the largest smooth patches: one such pair is all the paper.
 */
function pairs(ch: Float32Array[], w: number, h: number): Uint8Array[] {
  const seen = new Uint8Array(w * h)
  const patches: { size: number; mask: Uint8Array }[] = []
  for (let y = 4; y < h; y += 8)
    for (let x = 4; x < w; x += 8) {
      if (seen[y * w + x]) continue
      const mask = grow(ch, w, h, x, y, 4)
      let size = 0
      for (let i = 0; i < mask.length; i++) if (mask[i]) (seen[i] = 1), size++
      if (size > w * h * 0.03) patches.push({ size, mask })
    }
  patches.sort((a, b) => b.size - a.size)
  const out: Uint8Array[] = []
  for (let a = 0; a < Math.min(5, patches.length); a++)
    for (let b = 0; b < a; b++) {
      const both = patches[a].mask.map((v, i) => v | patches[b].mask[i])
      out.push(spreadMask(spreadMask(both, w, h, 4, 1), w, h, 4, 0))
    }
  return out
}

/** A shadow makes paper darker but hardly changes its tint. This is everything of the paper's tint, lit or not. */
function sameTint(ch: Float32Array[], lum: Float32Array, w: number, h: number, t: number): Uint8Array {
  const out = new Uint8Array(w * h)
  // The middle of the photo is paper, and the brightest part of it is lit paper.
  let m = 0
  for (let y = h >> 2; y < h - (h >> 2); y++)
    for (let x = w >> 2; x < w - (w >> 2); x++) if (!m || lum[y * w + x] > lum[m]) m = y * w + x
  const r = ch[0][m] / ch[1][m]
  const b = ch[2][m] / ch[1][m]
  for (let i = 0; i < out.length; i++)
    if (lum[i] > lum[m] * 0.35 && Math.abs(ch[0][i] / ch[1][i] / r - 1) < t && Math.abs(ch[2][i] / ch[1][i] / b - 1) < t) out[i] = 1
  return out
}

/** Put corners in order starting from the one nearest the top left. */
export function upright(pts: Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4
  const round = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
  let first = 0
  round.forEach((p, i) => {
    if (p.x + p.y < round[first].x + round[first].y) first = i
  })
  return [0, 1, 2, 3].map((i) => round[(first + i) % 4]) as Quad
}

function shrink(img: Img, w: number, h: number): Float32Array[] {
  const out = [0, 1, 2].map(() => new Float32Array(w * h))
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * img.h) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.h) / h))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * img.w) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.w) / w))
      let r = 0
      let g = 0
      let b = 0
      for (let v = y0; v < y1; v++)
        for (let u = x0; u < x1; u++) {
          const i = (v * img.w + u) * 4
          r += img.data[i]
          g += img.data[i + 1]
          b += img.data[i + 2]
        }
      const n = (y1 - y0) * (x1 - x0)
      out[0][y * w + x] = r / n
      out[1][y * w + x] = g / n
      out[2][y * w + x] = b / n
    }
  }
  return out
}

function flood(w: number, h: number, start: number[], ok: (from: number, to: number) => boolean): Uint8Array {
  const seen = new Uint8Array(w * h)
  const stack = start.slice()
  for (const i of start) seen[i] = 1
  while (stack.length) {
    const i = stack.pop()!
    const x = i % w
    if (x > 0 && !seen[i - 1] && ok(i, i - 1)) (seen[i - 1] = 1), stack.push(i - 1)
    if (x < w - 1 && !seen[i + 1] && ok(i, i + 1)) (seen[i + 1] = 1), stack.push(i + 1)
    if (i >= w && !seen[i - w] && ok(i, i - w)) (seen[i - w] = 1), stack.push(i - w)
    if (i < w * (h - 1) && !seen[i + w] && ok(i, i + w)) (seen[i + w] = 1), stack.push(i + w)
  }
  return seen
}

function biggestBlob(mask: Uint8Array, w: number, h: number): Uint8Array | null {
  const label = new Int32Array(w * h)
  const stack = new Int32Array(w * h)
  let best = 0
  let size = 0
  let next = 0
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue
    label[s] = ++next
    let top = 0
    let n = 0
    stack[top++] = s
    while (top) {
      const i = stack[--top]
      const x = i % w
      n++
      if (x > 0 && mask[i - 1] && !label[i - 1]) (label[i - 1] = next), (stack[top++] = i - 1)
      if (x < w - 1 && mask[i + 1] && !label[i + 1]) (label[i + 1] = next), (stack[top++] = i + 1)
      if (i >= w && mask[i - w] && !label[i - w]) (label[i - w] = next), (stack[top++] = i - w)
      if (i < w * (h - 1) && mask[i + w] && !label[i + w]) (label[i + w] = next), (stack[top++] = i + w)
    }
    if (n > size) (size = n), (best = next)
  }
  if (!best) return null
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = label[i] === best ? 1 : 0
  return out
}

function grow(ch: Float32Array[], w: number, h: number, x: number, y: number, t: number): Uint8Array {
  return flood(
    w,
    h,
    [y * w + x],
    (a, b) => Math.max(Math.abs(ch[0][a] - ch[0][b]), Math.abs(ch[1][a] - ch[1][b]), Math.abs(ch[2][a] - ch[2][b])) < t,
  )
}

function fillHoles(mask: Uint8Array, w: number, h: number) {
  const rim: number[] = []
  for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (!mask[i]) rim.push(i)
  for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (!mask[i]) rim.push(i)
  const outside = flood(w, h, rim, (_, to) => !mask[to])
  for (let i = 0; i < mask.length; i++) if (!outside[i]) mask[i] = 1
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

function hull(pts: Pt[]): Pt[] {
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: Pt[]) => {
    const out: Pt[] = []
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(s), ...half(s.reverse())]
}

function fitQuad(mask: Uint8Array, w: number, h: number): Pt[] | null {
  const edge: Pt[] = []
  for (let y = 0; y < h; y++) {
    let a = -1
    let b = -1
    for (let x = 0; x < w; x++) if (mask[y * w + x]) (a = a < 0 ? x : a), (b = x)
    if (a >= 0) edge.push({ x: a, y }, { x: b + 1, y }, { x: a, y: y + 1 }, { x: b + 1, y: y + 1 })
  }
  if (edge.length < 16) return null
  let ring = hull(edge)
  // Keep the corners that matter most: drop the vertex that changes the area least.
  while (ring.length > 24) {
    let k = 0
    let least = Infinity
    ring.forEach((p, i) => {
      const a = Math.abs(cross(ring[(i + ring.length - 1) % ring.length], p, ring[(i + 1) % ring.length]))
      if (a < least) (least = a), (k = i)
    })
    ring = ring.filter((_, i) => i !== k)
  }
  const n = ring.length
  if (n < 4) return null
  let best = 0
  let quad: Pt[] = []
  for (let a = 0; a < n - 3; a++)
    for (let c = a + 2; c < n - 1; c++) {
      let left = 0
      let right = 0
      let b = 0
      let d = 0
      for (let i = a + 1; i < c; i++) {
        const v = Math.abs(cross(ring[a], ring[c], ring[i]))
        if (v > left) (left = v), (b = i)
      }
      for (let i = c + 1; i < n; i++) {
        const v = Math.abs(cross(ring[a], ring[c], ring[i]))
        if (v > right) (right = v), (d = i)
      }
      if (left && right && left + right > best) (best = left + right), (quad = [ring[a], ring[b], ring[c], ring[d]])
    }
  if (!best) return null
  return straighten(quad, edgeOf(mask, w, h), w, h)
}

function edgeOf(mask: Uint8Array, w: number, h: number): Pt[] {
  const pts: Pt[] = []
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x])
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue
      if (!at(x - 1, y)) pts.push({ x, y: y + 0.5 })
      if (!at(x + 1, y)) pts.push({ x: x + 1, y: y + 0.5 })
      if (!at(x, y - 1)) pts.push({ x: x + 0.5, y })
      if (!at(x, y + 1)) pts.push({ x: x + 0.5, y: y + 1 })
    }
  return pts
}

/** Slide each side to the straight line that best follows the paper's edge. */
function straighten(quad: Pt[], edge: Pt[], w: number, h: number): Pt[] {
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4]
    let len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    let nx = -(b.y - a.y) / len
    let ny = (b.x - a.x) / len
    let c = nx * a.x + ny * a.y
    for (const reach of [5, 2.5, 1.5]) {
      const near = edge.filter((p) => {
        const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)
        return t > 0.06 && t < 0.94 && Math.abs(nx * p.x + ny * p.y - c) < reach
      })
      if (near.length < 12) break
      const mx = near.reduce((s, p) => s + p.x, 0) / near.length
      const my = near.reduce((s, p) => s + p.y, 0) / near.length
      let xx = 0
      let xy = 0
      let yy = 0
      for (const p of near) {
        xx += (p.x - mx) ** 2
        xy += (p.x - mx) * (p.y - my)
        yy += (p.y - my) ** 2
      }
      const ang = 0.5 * Math.atan2(2 * xy, xx - yy)
      nx = -Math.sin(ang)
      ny = Math.cos(ang)
      c = nx * mx + ny * my
    }
    return { nx, ny, c }
  })
  return quad.map((p, i) => {
    const a = lines[(i + 3) % 4]
    const b = lines[i]
    const det = a.nx * b.ny - b.nx * a.ny
    if (Math.abs(det) < 0.2) return p
    const q = { x: (a.c * b.ny - b.c * a.ny) / det, y: (a.nx * b.c - b.nx * a.c) / det }
    if (Math.hypot(q.x - p.x, q.y - p.y) > 25) return p
    return { x: Math.min(w, Math.max(0, q.x)), y: Math.min(h, Math.max(0, q.y)) }
  })
}

function overlap(mask: Uint8Array, w: number, h: number, quad: Pt[]): number {
  const turn = Math.sign(cross(quad[0], quad[1], quad[2]))
  const sides = quad.map((a, i) => {
    const b = quad[(i + 1) % 4]
    return [-(b.y - a.y) * turn, (b.x - a.x) * turn, ((b.y - a.y) * a.x - (b.x - a.x) * a.y) * turn]
  })
  const [[a0, b0, c0], [a1, b1, c1], [a2, b2, c2], [a3, b3, c3]] = sides
  let both = 0
  let any = 0
  for (let v = 0; v < h; v++)
    for (let u = 0; u < w; u++) {
      const x = u + 0.5
      const y = v + 0.5
      const inside =
        a0 * x + b0 * y + c0 >= 0 && a1 * x + b1 * y + c1 >= 0 && a2 * x + b2 * y + c2 >= 0 && a3 * x + b3 * y + c3 >= 0
      const m = mask[v * w + u] === 1
      if (inside && m) both++
      if (inside || m) any++
    }
  return both / Math.max(1, any)
}

/**
 * Paper is smooth once the pen strokes are gone; a patterned cloth or a busy
 * room is not. The middle value is used, so big coloured-in shapes do not count.
 */
function roughness(lum: Float32Array, solid: Uint8Array, w: number, h: number): number {
  const steps: number[] = []
  for (let y = 4; y < h - 4; y += 3)
    for (let x = 4; x < w - 4; x += 3) {
      const i = y * w + x
      if (!solid[i - 4 * w - 4] || !solid[i + 4 * w + 4] || !solid[i + 4 * w - 4] || !solid[i - 4 * w + 4]) continue
      steps.push(Math.abs(lum[i + 4] - lum[i - 4]) + Math.abs(lum[i + 4 * w] - lum[i - 4 * w]))
    }
  return steps.length ? steps.sort((a, b) => a - b)[steps.length >> 1] : Infinity
}

/**
 * A coloured-in band right across the page looks like the end of the paper. Walk
 * on along the two neighbouring sides: while there is still an edge on both of
 * them, there is still paper.
 */
function reachPastInk(quad: Pt[], ch: Float32Array[], w: number, h: number): { quad: Pt[]; shadow: boolean } {
  const out = quad.map((p) => ({ ...p }))
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4
  const cy = quad.reduce((s, p) => s + p.y, 0) / 4
  /** How far the side from `a` to `b` carries on past `b`. */
  const reach = (a: Pt, b: Pt) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const dx = (b.x - a.x) / len
    const dy = (b.y - a.y) / len
    let nx = -dy
    let ny = dx
    if (nx * (cx - b.x) + ny * (cy - b.y) < 0) (nx = -nx), (ny = -ny)
    let last = 0
    let miss = 0
    for (let d = 1; d < len * 0.5; d++) {
      const x = b.x + dx * d
      const y = b.y + dy * d
      let step = 0
      // The line is a guess this far out, so look a little to either side of it.
      for (const off of [-2, 0, 2]) {
        const ix = Math.floor(x + nx * (off + 4))
        const iy = Math.floor(y + ny * (off + 4))
        const ox = Math.floor(x + nx * (off - 4))
        const oy = Math.floor(y + ny * (off - 4))
        if (Math.min(ix, iy, ox, oy) < 0 || Math.max(ix, ox) >= w || Math.max(iy, oy) >= h) continue
        for (const c of ch) step = Math.max(step, Math.abs(c[iy * w + ix] - c[oy * w + ox]))
      }
      if (step > 16) (last = d), (miss = 0)
      else if (++miss > 4) break
    }
    return { d: last, x: b.x + dx * last, y: b.y + dy * last }
  }
  let shadow = false
  for (let i = 0; i < 4; i++) {
    const b = quad[i]
    const c = quad[(i + 1) % 4]
    const p = reach(quad[(i + 3) % 4], b)
    const q = reach(quad[(i + 2) % 4], c)
    if (Math.min(p.d, q.d) < 5) continue
    if (Math.abs(p.d - q.d) > 6 + Math.max(p.d, q.d) * 0.25) {
      if (Math.min(p.d, q.d) > 15) shadow = true
      continue
    }
    out[i] = { x: p.x, y: p.y }
    out[(i + 1) % 4] = { x: q.x, y: q.y }
  }
  return { quad: out, shadow }
}

/** 0 to 1: how clearly the paper stands out from what is just past each side. */
function edgeContrast(ch: Float32Array[], lum: Float32Array, w: number, h: number, quad: Pt[]): number {
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4
  const cy = quad.reduce((s, p) => s + p.y, 0) / 4
  let total = 0
  for (let i = 0; i < 4; i++) {
    const a = quad[i]
    const b = quad[(i + 1) % 4]
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    let nx = -(b.y - a.y) / len
    let ny = (b.x - a.x) / len
    if (nx * (cx - a.x) + ny * (cy - a.y) > 0) (nx = -nx), (ny = -ny)
    let side = 0
    let n = 0
    for (let t = 0.1; t < 0.95; t += 0.05) {
      const x = a.x + (b.x - a.x) * t
      const y = a.y + (b.y - a.y) * t
      const ix = Math.floor(x - nx * 6)
      const iy = Math.floor(y - ny * 6)
      const ox = Math.floor(x + nx * 6)
      const oy = Math.floor(y + ny * 6)
      n++
      if (ox < 0 || oy < 0 || ox >= w || oy >= h || ix < 0 || iy < 0 || ix >= w || iy >= h) {
        side += 0.3 // the photo ends here, so we cannot tell
        continue
      }
      const p = iy * w + ix
      const q = oy * w + ox
      const diff = Math.max(Math.abs(ch[0][p] - ch[0][q]), Math.abs(ch[1][p] - ch[1][q]), Math.abs(ch[2][p] - ch[2][q]))
      side += Math.min(shady(ch, p, q) ? 0.45 : 1, diff / 30) * (lum[p] > lum[q] ? 1 : 0.4)
    }
    total += side / n
  }
  return total / 4
}

/** Whether `q` has the tint of `p`, only darker, as paper has in a shadow. */
function shady(ch: Float32Array[], p: number, q: number): boolean {
  const left = ch.map((c) => c[q] / Math.max(1, c[p]))
  const lo = Math.min(...left)
  const hi = Math.max(...left)
  return hi < 0.93 && lo > 0.35 && lo > hi * 0.8
}
