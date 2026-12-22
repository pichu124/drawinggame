import './ui/style.css'
import { playLevel, type Running } from './game/scene'
import type { Input } from './game/physics'
import { setSound, soundOn, wakeSound } from './game/sound'
import { sampleDrawing } from './synth/drawing'
import { toImg } from './synth/photo'
import type { Img, Quad } from './vision/image'
import { readInk } from './vision/ink'
import { buildLevel, type Level } from './vision/level'
import { scan } from './vision/scan'
import { askCorners } from './ui/corners'
import { loadPhoto, toCanvas } from './ui/canvas'
import { PENS, penHtml } from './ui/pens'
import { Review } from './ui/review'
import { setUpLog } from './ui/testlog'

type ScreenName = 'home' | 'work' | 'corners' | 'review' | 'play' | 'test-log'

const $ = (id: string) => document.getElementById(id)!
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))

const review = new Review()
/** Kept only while the corners can still be fixed. Never stored, never sent. */
let photo: { img: Img; quad: Quad | null } | null = null
let running: Running | null = null
let backTo: ScreenName = 'home'
let cheer = 0

function go(name: ScreenName) {
  review.quiet()
  clearTimeout(cheer)
  if (name !== 'play') {
    running?.stop()
    running = null
    letGo()
  }
  if (name === 'home' || name === 'test-log') photo = null
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.hidden = s.id !== name
  scrollTo(0, 0)
}

// ---- photo to level

async function open(file: File | undefined) {
  if (!file) return
  $('home-error').hidden = true
  let img: Img
  try {
    img = await loadPhoto(file)
  } catch {
    return sorry('That file didn’t open as a picture. Try a JPEG or PNG photo.')
  }
  photo = { img, quad: null }
  await read()
}

function sorry(text: string) {
  go('home')
  $('home-error').textContent = text
  $('home-error').hidden = false
}

async function read(corners?: Quad) {
  if (!photo) return
  const art = $('work-art') as HTMLCanvasElement
  const small = toCanvas(photo.img)
  art.width = 480
  art.height = Math.round((480 * photo.img.h) / photo.img.w)
  art.getContext('2d')!.drawImage(small, 0, 0, art.width, art.height)
  const current = photo
  go('work')
  await nextFrame()
  if (photo !== current) return
  const got = scan(current.img, corners)
  if (!got) return fixCorners()
  current.quad = got.quad
  go('review')
  $('fix-corners').hidden = false
  review.open(got.level)
}

function fixCorners() {
  if (!photo) return
  go('corners')
  askCorners(photo.img, photo.quad, (q) => void read(q))
}

for (const id of ['snap', 'pick']) {
  const input = $(id) as HTMLInputElement
  input.onchange = () => {
    const file = input.files?.[0]
    input.value = '' // so the same picture can be chosen twice
    void open(file)
  }
}
$('fix-corners').onclick = fixCorners
for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => go(b.dataset.go as ScreenName)

// ---- playing

const input: Input = { left: false, right: false, jump: false }
const held = { left: new Set<unknown>(), right: new Set<unknown>(), jump: new Set<unknown>() }
type Key = keyof typeof held

function press(key: Key, by: unknown, down: boolean) {
  if (down) held[key].add(by)
  else held[key].delete(by)
  input[key] = held[key].size > 0
  $(key).classList.toggle('down', input[key])
}
function letGo() {
  for (const k of Object.keys(held) as Key[]) {
    held[k].clear()
    input[k] = false
    $(k).classList.remove('down')
  }
}

function start(level: Level, back: ScreenName) {
  wakeSound()
  running?.stop()
  backTo = back
  go('play')
  photo = null // the drawing is all we need from here on
  $('won').hidden = true
  $('play').style.setProperty('--ar', String(level.w / level.h))
  running = playLevel($('stage'), level, input, (r) => {
    $('score').textContent = r.total ? `Treasure ${r.collected} of ${r.total}` : 'No treasure on this page'
    if (!r.won) return
    $('won-tries').textContent = r.tries === 1 ? 'You won on your first try.' : `It took ${r.tries} tries.`
    clearTimeout(cheer) // the last treasure reports twice: collected, then won
    cheer = window.setTimeout(() => {
      $('won').hidden = false
      $('replay').focus()
    }, 700)
  })
  if (import.meta.env.DEV) Object.assign(window, { running })
}

/** Touch buttons. A thumb may slide from one button of a group to the next without lifting. */
function touchPad(box: HTMLElement, keyAt: (x: number) => Key) {
  const aim = (e: PointerEvent, on: boolean) => {
    const now = on ? keyAt(e.clientX) : null
    for (const k of Object.keys(held) as Key[]) if (k === now || held[k].has(e.pointerId)) press(k, e.pointerId, k === now)
  }
  box.onpointerdown = (e) => {
    if (!(e.target as Element).closest('.key')) return
    e.preventDefault()
    box.setPointerCapture(e.pointerId)
    aim(e, true)
  }
  box.onpointermove = (e) => {
    if (box.hasPointerCapture(e.pointerId)) aim(e, true)
  }
  box.onpointerup = box.onpointercancel = box.onlostpointercapture = (e) => aim(e, false)
  box.oncontextmenu = (e) => e.preventDefault()
}
touchPad($('move'), (x) => (x < ($('left').getBoundingClientRect().right + $('right').getBoundingClientRect().left) / 2 ? 'left' : 'right'))
touchPad($('jump').parentElement!, () => 'jump')
const KEYS: Record<string, Key> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
}
addEventListener('keydown', (e) => {
  const key = KEYS[e.code]
  if (!running || !key || !$('won').hidden) return
  e.preventDefault()
  press(key, e.code, true)
})
addEventListener('keyup', (e) => {
  if (KEYS[e.code]) press(KEYS[e.code], e.code, false)
})
addEventListener('blur', letGo)

$('go').onclick = () => start(review.level, 'review')
$('leave').onclick = () => {
  go(backTo)
  if (backTo === 'review') {
    $('fix-corners').hidden = true
    review.resume()
  }
}
$('replay').onclick = () => {
  $('won').hidden = true
  running?.restart()
}
$('again').onclick = () => {
  if (!$('won').hidden) return
  clearTimeout(cheer)
  running?.restart(true)
}
$('another').onclick = () => go(backTo === 'test-log' ? 'test-log' : 'home')
$('sound').onclick = () => {
  setSound(!soundOn())
  $('sound').textContent = soundOn() ? 'Sound on' : 'Sound off'
  $('sound').setAttribute('aria-pressed', String(soundOn()))
}

// ---- home

$('legend').innerHTML = PENS.map((p) => penHtml(p, 'div')).join('')

/** The sample page draws itself, once. */
function drawSample() {
  const g = ($('sample-art') as HTMLCanvasElement).getContext('2d')!
  const { strokes } = sampleDrawing()
  const all = strokes.reduce((n, s) => n + s.pts.length, 0)
  g.lineCap = g.lineJoin = 'round'
  const css = (c: number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join()})`
  let done = 0
  const upTo = (limit: number) => {
    let seen = 0
    for (const s of strokes) {
      for (let i = 0; i < s.pts.length; i++, seen++) {
        if (seen < done) continue
        if (seen >= limit) return
        const a = s.pts[Math.max(0, i - 1)]
        g.strokeStyle = css(s.color)
        g.lineWidth = s.width
        g.beginPath()
        g.moveTo(a.x, a.y)
        g.lineTo(s.pts[i].x + 0.01, s.pts[i].y)
        g.stroke()
        done = seen + 1
      }
    }
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return upTo(all)
  const t0 = performance.now()
  const tick = () => {
    upTo(((performance.now() - t0) / 2400) * all)
    if (done < all) requestAnimationFrame(tick)
  }
  tick()
}
drawSample()

$('sample').onclick = async () => {
  wakeSound()
  await nextFrame()
  start(buildLevel(readInk(toImg(sampleDrawing()))), 'home')
}

setUpLog((level) => start(level, 'test-log'))
const route = () => {
  if (location.hash === '#test-log') go('test-log')
  else if (!$('test-log').hidden) go('home')
}
addEventListener('hashchange', route)
route()
