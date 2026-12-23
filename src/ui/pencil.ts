import type { Stroke } from '../synth/drawing'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Draws strokes onto a canvas as if by hand. Returns a function that finishes at once. */
export function drawByHand(canvas: HTMLCanvasElement, strokes: Stroke[], ms: number): () => void {
  const g = canvas.getContext('2d')!
  const all = strokes.reduce((n, s) => n + s.pts.length, 0)
  g.lineCap = g.lineJoin = 'round'
  let done = 0
  const upTo = (limit: number) => {
    let seen = 0
    for (const s of strokes)
      for (let i = 0; i < s.pts.length; i++, seen++) {
        if (seen < done) continue
        if (seen >= limit) return
        const a = s.pts[Math.max(0, i - 1)]
        g.strokeStyle = `rgb(${s.color.map((v) => Math.round(v * 255)).join()})`
        g.lineWidth = s.width
        g.beginPath()
        g.moveTo(a.x, a.y)
        g.lineTo(s.pts[i].x + 0.01, s.pts[i].y)
        g.stroke()
        done = seen + 1
      }
  }
  if (calm()) upTo(all)
  const t0 = performance.now()
  const tick = () => {
    if (done >= all) return
    upTo(((performance.now() - t0) / ms) * all)
    requestAnimationFrame(tick)
  }
  tick()
  return () => upTo(all)
}
