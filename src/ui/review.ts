import { NONE, RED, GREEN, type Ink, type Rect } from '../vision/image'
import { nearestInk, recolor, turnInk, type InkPage } from '../vision/ink'
import { buildLevel, type Level } from '../vision/level'
import { toCanvas } from './canvas'
import { PENS, penHtml } from './pens'
import { speak } from './voice'

const $ = (id: string) => document.getElementById(id)!

/** Shows what was read, one colour at a time, and lets anyone put mistakes right. */
export class Review {
  level!: Level
  private art = $('review-art') as HTMLCanvasElement
  private lit: Ink = NONE
  private heroBox: Rect | undefined
  private picking = false
  private guest = false
  private tapped: { x: number; y: number } | null = null
  /** The page before the last change, to put it back. */
  private before: { ink: InkPage; box: Rect | undefined } | null = null
  /** The thing chosen with the keyboard. */
  private chosen = -1
  private timers: number[] = []

  constructor() {
    $('show').innerHTML = PENS.map((p) => penHtml(p, 'button')).join('')
    $('swatches').innerHTML =
      PENS.map((p) => `<button type="button" class="${p.css}" data-to="${p.ink}">${p.name}</button>`).join('') +
      `<button type="button" class="rub" data-to="${NONE}">Rub it out</button>`

    for (const b of $('show').querySelectorAll<HTMLElement>('[data-ink]'))
      b.onclick = () => {
        this.quiet()
        const ink = Number(b.dataset.ink) as Ink
        this.light(this.lit === ink ? NONE : ink)
      }
    for (const b of $('swatches').querySelectorAll<HTMLElement>('[data-to]'))
      b.onclick = () => {
        if (this.tapped) {
          const { ink } = this.level
          this.remember({ ink: { ...ink, label: ink.label.slice(), clean: { ...ink.clean, data: ink.clean.data.slice() as typeof ink.clean.data } }, box: this.heroBox })
          recolor(this.level.ink, this.tapped.x, this.tapped.y, Number(b.dataset.to) as Ink)
        }
        this.rebuild(this.level.ink)
      }
    $('undo').onclick = () => {
      if (!this.before) return
      const { ink, box } = this.before
      this.heroBox = box
      this.remember(null)
      this.rebuild(ink)
    }
    $('turn').onclick = () => {
      this.heroBox = undefined
      this.remember(null)
      this.rebuild(turnInk(this.level.ink))
      this.art.scrollIntoView({ block: 'nearest' })
      this.pick(!this.level.hero && !this.guest)
    }
    $('pick-hero').onclick = () => this.pick(!this.picking)

    let from: { x: number; y: number } | null = null
    let down: { x: number; y: number } | null = null
    const at = (e: PointerEvent) => {
      const r = this.art.getBoundingClientRect()
      return { x: ((e.clientX - r.left) / r.width) * this.level.w, y: ((e.clientY - r.top) / r.height) * this.level.h }
    }
    const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
      x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)),
      w: Math.round(Math.abs(a.x - b.x)), h: Math.round(Math.abs(a.y - b.y)),
    })
    this.art.onpointerdown = (e) => {
      this.quiet()
      // A finger that goes on to scroll the page is not a tap.
      if (!this.picking) return void (down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null)
      this.art.setPointerCapture(e.pointerId)
      from = at(e)
    }
    this.art.onpointermove = (e) => {
      if (from && this.picking) this.paint(boxOf(from, at(e)))
    }
    this.art.onpointerup = (e) => {
      if (!this.picking) {
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) this.tap(at(e))
        down = null
        return
      }
      if (!from) return
      const box = boxOf(from, at(e))
      from = null
      if (box.w < 30 || box.h < 30) return this.paint()
      this.choose(box)
    }
    this.art.onpointercancel = () => (from = down = null)
    this.art.onkeydown = (e) => this.key(e)
  }

  /** `note` is said in place of the tour of the colours. `guest`: the hero comes from an earlier page. */
  open(level: Level, { note = '', guest = false } = {}) {
    this.level = level
    this.guest = guest
    this.remember(null)
    this.chosen = -1
    this.heroBox = level.picked
    this.picking = false
    $('caption').textContent = ''
    this.pick(false)
    this.closeChange()
    if (!level.hero && !guest) {
      this.light(NONE)
      this.pick(true)
      if (note) this.say(`${note} Drag a box around the hero.`)
      return
    }
    this.light(NONE)
    if (note) return this.say(note)
    // Light up each colour once, in the order of the pens.
    this.say('Here’s your hero!')
    PENS.forEach((p, i) => this.timers.push(window.setTimeout(() => this.light(p.ink), 1800 + i * 2900)))
    this.timers.push(window.setTimeout(() => this.rest(), 1800 + PENS.length * 2900))
  }

  /** Back from playing: keep every correction that was made. */
  resume() {
    this.pick(false)
    this.rest()
  }

  /** Stop the colour tour. */
  quiet() {
    this.timers.forEach(clearTimeout)
    this.timers = []
  }

  private rest() {
    this.light(NONE)
    this.say(
      this.count(4) ? 'Ready? Tap a shape first if its colour is wrong.' : 'No blue treasure here. Tap a shape to make it blue, or just get to the right side!',
    )
  }

  private remember(before: typeof this.before) {
    this.before = before
    $('undo').hidden = !before
  }

  /** Without a finger or a mouse: the arrow keys go from shape to shape, Enter chooses. */
  private key(e: KeyboardEvent) {
    const { things, ink } = this.level
    const go = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!things.length || (!go && e.key !== 'Enter')) return
    e.preventDefault()
    this.quiet()
    if (go) {
      this.chosen = (this.chosen + go + things.length) % things.length
      const { kind, box } = things[this.chosen]
      this.lit = NONE
      this.paint(box)
      const pen = PENS.find((p) => p.ink === (kind === 'monster' ? RED : kind === 'spring' ? GREEN : 4))!
      return this.say(`${pen.name}, ${this.chosen + 1} of ${things.length}. Press Enter to choose it.`)
    }
    const t = things[this.chosen]
    if (!t) return
    if (this.picking) return this.choose({ ...t.box })
    const i = t.mask.findIndex((v, k) => !!v && !!ink.label[(t.box.y + Math.floor(k / t.box.w)) * ink.w + t.box.x + (k % t.box.w)])
    if (i < 0) return
    this.tap({ x: t.box.x + (i % t.box.w), y: t.box.y + Math.floor(i / t.box.w) })
    $('swatches').querySelector('button')!.focus()
  }

  /** The hero is in this box. */
  private choose(box: Rect) {
    this.heroBox = box
    this.pick(false)
    this.rebuild(this.level.ink)
    if (!this.level.hero) {
      this.heroBox = undefined
      this.rebuild(this.level.ink)
      this.pick(true)
    } else this.say('That’s the hero!')
  }

  private pick(on: boolean) {
    this.quiet()
    this.picking = on
    this.closeChange()
    document.querySelector('.review-page')!.classList.toggle('picking', on)
    $('pick-hero').textContent = on ? 'Never mind' : 'Pick the hero'
    if (on) this.say(this.level.hero ? 'Drag a box around the hero.' : 'Which one is the hero? Drag a box around it.')
    this.lit = NONE
    if (this.level) this.paint()
    if (on) this.art.scrollIntoView({ block: 'nearest' }) // the button may be far below it
    if (!on && this.level?.hero) this.say('Ready? Tap a shape first if its colour is wrong.')
  }

  private rebuild(ink: InkPage) {
    this.quiet()
    this.level = buildLevel(ink, { heroBox: this.heroBox, turn: false })
    this.chosen = -1
    this.closeChange()
    this.rest()
  }

  private tap(p: { x: number; y: number }) {
    const i = nearestInk(this.level.ink, p.x, p.y, 26)
    if (i < 0) {
      this.closeChange()
      return this.light(NONE)
    }
    const pen = PENS.find((k) => k.ink === this.level.ink.label[i])!
    this.tapped = p
    this.light(pen.ink)
    $('change-title').textContent = `This is ${pen.name.toLowerCase()}. Change it to:`
    $('change').hidden = false
    $('change').scrollIntoView({ block: 'nearest' })
  }

  private closeChange() {
    this.tapped = null
    $('change').hidden = true
  }

  private count(ink: Ink): number {
    if (ink === 1) return this.level.solid.some(Boolean) ? 1 : 0
    const kind = ({ 2: 'monster', 3: 'spring', 4: 'treasure' } as const)[ink as 2 | 3 | 4]
    return this.level.things.filter((t) => t.kind === kind).length
  }

  /** Say something from outside, instead of the tour. */
  tell(text: string) {
    if (this.picking) this.pick(false)
    this.quiet()
    this.say(text)
  }

  private say(text: string) {
    if ($('caption').textContent !== text) speak(text)
    $('caption').textContent = text
  }

  private light(ink: Ink) {
    this.lit = ink
    for (const b of $('show').querySelectorAll<HTMLElement>('[data-ink]')) b.setAttribute('aria-pressed', String(Number(b.dataset.ink) === ink))
    const pen = PENS.find((p) => p.ink === ink)
    if (pen) this.say(pen.found(this.count(ink)))
    this.paint()
  }

  private paint(box?: Rect) {
    const { ink, hero, w, h } = this.level
    const page = toCanvas(ink.clean)
    const g = page.getContext('2d')!
    if (this.lit) {
      const d = g.getImageData(0, 0, w, h)
      for (let i = 0; i < ink.label.length; i++)
        if (ink.label[i] !== this.lit) for (let c = 0; c < 3; c++) d.data[i * 4 + c] = 255 - (255 - d.data[i * 4 + c]) * 0.16
      g.putImageData(d, 0, 0)
    }
    const mark = box ?? (this.lit ? null : hero?.box)
    if (mark) {
      g.strokeStyle = '#1f1c26'
      g.lineWidth = 7
      g.lineCap = 'round'
      g.setLineDash([4, 18])
      g.strokeRect(mark.x - 8, mark.y - 8, mark.w + 16, mark.h + 16)
    }
    this.art.width = w
    this.art.height = h
    this.art.getContext('2d')!.drawImage(page, 0, 0)
    document.getElementById('review')!.style.setProperty('--ar', String(w / h))
  }
}
