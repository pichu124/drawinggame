/** Mark every pixel that holds this value. */
export function where(src: Uint8Array, value: number): Uint8Array {
  const out = new Uint8Array(src.length)
  for (let i = 0; i < src.length; i++) if (src[i] === value) out[i] = 1
  return out
}

/** Grow the bright (or, with max = false, the dark) areas by r pixels. */
export function spread(src: Float32Array, w: number, h: number, r: number, max: boolean): Float32Array {
  const sign = max ? 1 : -1
  const a = src.map((v) => v * sign)
  const b = new Float32Array(a.length)
  for (let pass = 0; pass < r; pass++) {
    for (let y = 0; y < h; y++)
      for (let x = 0, i = y * w; x < w; x++, i++) {
        let v = a[i]
        if (x > 0 && a[i - 1] > v) v = a[i - 1]
        if (x < w - 1 && a[i + 1] > v) v = a[i + 1]
        b[i] = v
      }
    for (let i = 0; i < b.length; i++) {
      let v = b[i]
      if (i >= w && b[i - w] > v) v = b[i - w]
      if (i + w < b.length && b[i + w] > v) v = b[i + w]
      a[i] = v
    }
  }
  if (!max) for (let i = 0; i < a.length; i++) a[i] = -a[i]
  return a
}

/** Same for a yes/no mask: every pixel within r of a `value` pixel becomes `value`. */
export function spreadMask(src: Uint8Array, w: number, h: number, r: number, value: 0 | 1): Uint8Array {
  const pass = (from: Uint8Array, lines: number, len: number, step: number, jump: number) => {
    const to = from.slice()
    for (let l = 0; l < lines; l++) {
      const s = l * jump
      let last = -Infinity
      for (let k = 0; k < len; k++) {
        if (from[s + k * step] === value) last = k
        else if (k - last <= r) to[s + k * step] = value
      }
      last = Infinity
      for (let k = len - 1; k >= 0; k--) {
        if (from[s + k * step] === value) last = k
        else if (last - k <= r) to[s + k * step] = value
      }
    }
    return to
  }
  return pass(pass(src, h, w, 1, w), w, h, w, 1)
}

export interface Blob {
  id: number
  area: number
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Number every connected shape in the mask. Diagonal neighbours count as connected. */
export function blobs(mask: Uint8Array, w: number, h: number): { ids: Int32Array; list: Blob[] } {
  const ids = new Int32Array(w * h)
  const stack = new Int32Array(w * h)
  const list: Blob[] = []
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || ids[s]) continue
    const b: Blob = { id: list.length + 1, area: 0, x0: w, y0: h, x1: 0, y1: 0 }
    let top = 0
    ids[s] = b.id
    stack[top++] = s
    while (top) {
      const i = stack[--top]
      const x = i % w
      const y = (i - x) / w
      b.area++
      if (x < b.x0) b.x0 = x
      if (x > b.x1) b.x1 = x
      if (y < b.y0) b.y0 = y
      if (y > b.y1) b.y1 = y
      for (let v = y > 0 ? y - 1 : 0; v <= y + 1 && v < h; v++)
        for (let u = x > 0 ? x - 1 : 0; u <= x + 1 && u < w; u++) {
          const j = v * w + u
          if (mask[j] && !ids[j]) (ids[j] = b.id), (stack[top++] = j)
        }
    }
    list.push(b)
  }
  return { ids, list }
}

/** The mask plus everything it encloses. Small openings in an outline are treated as closed. */
export function filled(mask: Uint8Array, w: number, h: number, gap: number): Uint8Array {
  const p = gap + 2
  const W = w + p * 2
  const H = h + p * 2
  const big = new Uint8Array(W * H)
  for (let y = 0; y < h; y++) big.set(mask.subarray(y * w, y * w + w), (y + p) * W + p)
  const shut = spreadMask(big, W, H, gap, 1)
  const stack = [0]
  const out = new Uint8Array(W * H)
  out[0] = 1
  while (stack.length) {
    const i = stack.pop()!
    const x = i % W
    if (x > 0 && !out[i - 1] && !shut[i - 1]) (out[i - 1] = 1), stack.push(i - 1)
    if (x < W - 1 && !out[i + 1] && !shut[i + 1]) (out[i + 1] = 1), stack.push(i + 1)
    if (i >= W && !out[i - W] && !shut[i - W]) (out[i - W] = 1), stack.push(i - W)
    if (i < W * (H - 1) && !out[i + W] && !shut[i + W]) (out[i + W] = 1), stack.push(i + W)
  }
  const outside = spreadMask(out, W, H, gap, 1)
  const res = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) res[y * w + x] = mask[y * w + x] || !outside[(y + p) * W + x + p] ? 1 : 0
  return res
}
