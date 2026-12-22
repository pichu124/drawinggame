import type { Img, Quad } from '../vision/image'
import { clamp } from '../vision/image'
import { upright } from '../vision/sheet'
import { toCanvas } from './canvas'

const $ = (id: string) => document.getElementById(id)!

/** Let a person drag the four corners into place. Resolves when they press the button. */
export function askCorners(photo: Img, from: Quad | null, done: (q: Quad) => void) {
  const art = $('corner-art') as HTMLCanvasElement
  const src = toCanvas(photo)
  art.width = src.width
  art.height = src.height
  art.getContext('2d')!.drawImage(src, 0, 0)

  const x = photo.w * 0.1
  const y = photo.h * 0.1
  const pts = (from ?? [{ x, y }, { x: photo.w - x, y }, { x: photo.w - x, y: photo.h - y }, { x, y: photo.h - y }]).map((p) => ({ ...p }))
  const box = $('corner-box')
  const lines = $('corner-lines')
  lines.setAttribute('viewBox', `0 0 ${photo.w} ${photo.h}`)
  const shape = lines.querySelector('polygon')!
  shape.setAttribute('vector-effect', 'non-scaling-stroke')
  box.querySelectorAll('.dot').forEach((d) => d.remove())

  const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
  const dots = pts.map((p, i) => {
    const d = document.createElement('button')
    d.type = 'button'
    d.className = 'dot'
    d.setAttribute('aria-label', `${names[i]} corner. Use the arrow keys to move it.`)
    const move = (nx: number, ny: number) => {
      p.x = clamp(nx, 0, photo.w)
      p.y = clamp(ny, 0, photo.h)
      draw()
    }
    d.onpointerdown = (e) => d.setPointerCapture(e.pointerId)
    d.onpointermove = (e) => {
      if (!d.hasPointerCapture(e.pointerId)) return
      const r = art.getBoundingClientRect()
      move(((e.clientX - r.left) / r.width) * photo.w, ((e.clientY - r.top) / r.height) * photo.h)
    }
    d.onkeydown = (e) => {
      const by = photo.w / 150
      const go = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key]
      if (!go) return
      e.preventDefault()
      move(p.x + go[0], p.y + go[1])
    }
    box.append(d)
    return d
  })
  const draw = () => {
    dots.forEach((d, i) => {
      d.style.left = `${(pts[i].x / photo.w) * 100}%`
      d.style.top = `${(pts[i].y / photo.h) * 100}%`
    })
    shape.setAttribute('points', pts.map((p) => `${p.x},${p.y}`).join(' '))
  }
  draw()
  $('corners-ok').onclick = () => done(upright(pts))
}
