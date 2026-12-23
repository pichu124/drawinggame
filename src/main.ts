import './ui/style.css'
import { playLevel, type Running } from './game/scene'
import type { Input } from './game/physics'
import { seconds, type Tape } from './game/tape'
import { setSound, soundOn, wakeSound } from './game/sound'
import { sampleDrawing, type Drawing } from './synth/drawing'
import { LESSONS } from './synth/lessons'
import { toImg } from './synth/photo'
import type { Img, Quad } from './vision/image'
import { readInk } from './vision/ink'
import { buildLevel, type Level } from './vision/level'
import { scan } from './vision/scan'
import { askCorners } from './ui/corners'
import { loadPhoto, toCanvas } from './ui/canvas'
import { canFilm, Film, readyToSave, saveFilm } from './ui/film'
import { HowTo } from './ui/howto'
import { forgetPhoto, watchForUpdates } from './ui/phone'
import { drawByHand } from './ui/pencil'
import { pickMission, type Mission } from './ui/missions'
import { PENS, penHtml, penIcon } from './ui/pens'
import { Review } from './ui/review'
import { setUpLog } from './ui/testlog'
import { hush, speak } from './ui/voice'

type ScreenName = 'home' | 'draw' | 'work' | 'corners' | 'review' | 'play' | 'test-log'

const $ = (id: string) => document.getElementById(id)!
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))

const review = new Review()
const howTo = new HowTo()
/** Kept only while the corners can still be fixed. Never stored, never sent. */
let photo: ({ img: Img; quad: Quad | null } & Purpose) | null = null
/** What a photo is for. Without a `page` it starts a new book. */
interface Purpose {
  page?: number | 'new'
  mission?: Mission
  before?: Level
}
/** Pages that are played one after the other, and which of them is being looked at. */
let book: Level[] = []
let at = 0
const MOST_PAGES = 6
/** What to draw next, offered after a win. */
let mission: Mission | undefined
let running: Running | null = null
/** The pages being played, and which one we are on. */
let pages: Level[] = []
let pageAt = 0
/** The winning run on each page, this time round. */
let reel: Tape[] = []
/** The fastest run on each page, to race against. */
const fastest = new WeakMap<Level, { tape: Tape; exit: boolean }>()
/** Only a run that ended in the same place is worth racing. */
const rival = (l: Level, exit: boolean) => {
  const f = fastest.get(l)
  return f?.exit === exit ? f.tape : undefined
}
const hasMonster = (l: Level) => l.things.some((t) => t.kind === 'monster')
const hasTreasure = (l: Level) => l.things.some((t) => t.kind === 'treasure')
const endsAtSide = (n: number) => n + 1 < pages.length || (pages.length > 1 && !hasTreasure(pages[n]))
/** The fastest time for all these pages together. */
let record: { pages: Level[]; time: number } | null = null
/** Being made while the winning run is played back. */
let film: Film | null = null
let filmed: Blob | null = null
/** Lives lost on the pages before this one. */
let lostBefore = 0
let backTo: ScreenName = 'home'
let cheer = 0

function go(name: ScreenName) {
  review.quiet()
  hush()
  clearTimeout(cheer)
  clearTimeout(coachTimer)
  if (name !== 'play') {
    running?.stop()
    running = null
    void film?.stop()
    film = null
    letGo()
    dropFilm()
  }
  if (name === 'home' || name === 'test-log') photo = null
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.hidden = s.id !== name
  scrollTo(0, 0)
}

// ---- photo to level

async function open(file: File | undefined, purpose: Purpose = {}) {
  if (!file) return
  $('home-error').hidden = true
  // Big photos take a moment, and nothing should be tapped meanwhile.
  const art = $('work-art') as HTMLCanvasElement
  art.width = 480
  art.height = 340
  go('work')
  let img: Img
  try {
    img = await loadPhoto(file)
  } catch {
    return sorry('That file didn’t open as a picture. Try a JPEG or PNG photo.', purpose)
  } finally {
    forgetPhoto()
  }
  photo = { img, quad: null, ...purpose }
  await read()
}

function sorry(text: string, purpose: Purpose) {
  if (purpose.page !== undefined) {
    showPage()
    return review.tell(text)
  }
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
  const mine = photo
  go('work')
  await nextFrame()
  if (photo !== mine) return
  const got = scan(mine.img, corners)
  if (!got) return fixCorners()
  mine.quad = got.quad
  if (mine.page === undefined) book = []
  at = mine.page === 'new' ? book.length : (mine.page ?? 0)
  if (mine.page === 'new') mine.page = at
  book[at] = got.level
  const { mission: asked, before } = mine
  showPage(
    asked && before
      ? asked.done(before, got.level)
        ? 'I can see it! Your page got bigger. Now try to win.'
        : 'I can’t see anything new yet. Is a colour wrong? Tap it. Or just play!'
      : at
        ? got.level.hero
          ? `Page ${at + 1} has a hero of its own!`
          : `This is page ${at + 1}. Your hero walks in from page ${at}.`
        : '',
  )
  $('fix-corners').hidden = false
}

/** Put the page at `at` on the review screen. */
function showPage(note = '') {
  go('review')
  const many = book.length > 1
  review.open(book[at], { note, guest: at > 0, inBook: many })
  $('fix-corners').hidden = true
  $('add-page').hidden = book.length >= MOST_PAGES
  $('drop-page').hidden = !many
  $('new-photo').hidden = many
  $('pages').hidden = !many
  $('pages').replaceChildren(
    ...book.map((_, i) => {
      const b = document.createElement('button')
      b.textContent = `Page ${i + 1}`
      b.setAttribute('aria-pressed', String(i === at))
      b.onclick = () => {
        keep()
        at = i
        showPage(`This is page ${i + 1}.`)
      }
      return b
    }),
  )
}

/** Corrections make a new level, so put it back in the book. */
function keep() {
  if (book.length) book[at] = review.level
}

function fixCorners() {
  if (!photo) return
  keep()
  go('corners')
  askCorners(photo.img, photo.quad, (q) => void read(q))
}

function onPhoto(id: string, then: (file: File | undefined) => void) {
  const input = $(id) as HTMLInputElement
  input.onchange = () => {
    const file = input.files?.[0]
    input.value = '' // so the same picture can be chosen twice
    then(file)
  }
}
for (const id of ['snap', 'snap2', 'pick']) onPhoto(id, (file) => void open(file))
onPhoto('snap-more', (file) => void open(file, { page: at, mission, before: book[at] }))
onPhoto('snap-page', (file) => {
  keep()
  void open(file, { page: 'new' })
})
$('drop-page').onclick = () => {
  book.splice(at, 1)
  at = Math.min(at, book.length - 1)
  showPage(`This is page ${at + 1} now.`)
}
$('corners-back').onclick = () => {
  if (photo?.page === undefined) go('home')
  else showPage()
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
  if (down) used(key)
}
function letGo() {
  for (const k of Object.keys(held) as Key[]) {
    held[k].clear()
    input[k] = false
    $(k).classList.remove('down')
  }
}

// ---- coaching: say what to do, and make the right buttons glow

let coachTimer = 0
let lesson = -1
/** One steers the hero, the other taps the monsters. */
let twoPlayers = false
/** What this child has already done, so nobody is told twice. */
const knows = { walk: false, jump: false }
const warned = { monster: 0, fell: 0 }

function coach(text: string, keys: Key[] = [], seconds = 0) {
  clearTimeout(coachTimer)
  $('coach').textContent = text
  $('coach').hidden = !text
  for (const k of Object.keys(held) as Key[]) $(k).classList.toggle('hint', keys.includes(k))
  if (!text) return
  speak(text)
  if (seconds) coachTimer = window.setTimeout(() => coach(''), seconds * 1000)
}

/** The next thing worth saying on a page of the child's own. */
function nextTip() {
  if (pages[pageAt] && rival(pages[pageAt], endsAtSide(pageAt)) && !twoPlayers) coach('The pale one is your fastest run. Can you beat it?', [], 5)
  else if (!knows.walk) coach('Hold an arrow to walk.', ['left', 'right'])
  else if (!knows.jump) coach('Press the big arrow to jump.', ['jump'])
  else if (twoPlayers && hasMonster(pages[pageAt])) coach('Player two: tap a red monster to make it hop!', [], 7)
  else coach('Get all the blue treasure!', [], 4)
}

function used(key: Key) {
  $(key).classList.remove('hint')
  const skill = key === 'jump' ? 'jump' : 'walk'
  if (knows[skill]) return
  knows[skill] = true
  if (lesson < 0 && running && running.peek().status !== 'won') {
    clearTimeout(coachTimer)
    coachTimer = window.setTimeout(nextTip, 900)
  }
}

function lost(how: 'monster' | 'fell') {
  const l = LESSONS[lesson]
  if (l) return coach(l.oops ?? l.say, l.keys)
  if (++warned[how] > 2) return
  coach(how === 'monster' ? 'Ouch! Red hurts. Jump over it.' : 'Oops! Don’t fall off the page.', [], 4)
}

const readDrawing = (d: Drawing) => buildLevel(readInk(toImg(d)))

/** Play one lesson. Winning it leads to the next. */
async function teach(n: number) {
  $('won').hidden = true
  await nextFrame()
  start(readDrawing(LESSONS[n].drawing()), 'home', { asLesson: n })
}

function start(what: Level | Level[], back: ScreenName, { asLesson = -1, two = false } = {}) {
  wakeSound()
  pages = Array.isArray(what) ? [...what] : [what]
  backTo = back
  go('play')
  photo = null // the drawing is all we need from here on
  lesson = asLesson
  twoPlayers = two
  lostBefore = 0
  reel = []
  void film?.stop()
  film = null
  dropFilm()
  playPage(0)
  const l = LESSONS[lesson]
  if (l) coach(l.say, l.keys)
  else nextTip()
}

function playPage(n: number) {
  running?.stop()
  pageAt = n
  const level = pages[n]
  const more = n + 1 < pages.length
  const exit = endsAtSide(n)
  $('won').hidden = true
  $('play').style.setProperty('--ar', String(level.w / level.h))
  // Turn the page.
  const sheet = $('stage').parentElement!
  sheet.classList.remove('turn')
  void sheet.offsetWidth
  sheet.classList.toggle('turn', n > 0)
  running = playLevel($('stage'), level, input, {
    still: lesson >= 0,
    twoPlayers,
    hero: pages.slice(0, n).reverse().find((p) => p.hero)?.hero,
    exit,
    more,
    tape: film ? reel[n] : undefined,
    onFrame: film ? (c) => film?.frame(c) : undefined,
    ghost: film || twoPlayers || lesson >= 0 ? undefined : rival(level, exit),
    onReport: (r) => {
      const l = LESSONS[lesson]
      const found = r.total ? `Treasure ${r.collected} of ${r.total}` : 'No treasure on this page'
      $('score').textContent = l ? `Lesson ${lesson + 1} of ${LESSONS.length}` : pages.length > 1 ? `Page ${n + 1} of ${pages.length}. ${found}` : found
      if (!r.won) return
      clearTimeout(cheer) // the last treasure reports twice: collected, then won
      if (film) {
        cheer = window.setTimeout(more ? () => playPage(n + 1) : () => void wrap(), more ? 250 : 2300)
        return
      }
      reel[n] = r.tape
      const old = rival(level, exit)
      if (!l && !twoPlayers && (!old || seconds(r.tape) < seconds(old))) fastest.set(level, { tape: r.tape, exit })
      if (l && lesson + 1 < LESSONS.length) {
        coach('Great!')
        cheer = window.setTimeout(() => void teach(lesson + 1), 1300)
        return
      }
      if (more) {
        coach('')
        lostBefore += r.tries - 1
        cheer = window.setTimeout(() => playPage(n + 1), 250)
        return
      }
      coach('')
      cheer = window.setTimeout(() => finish(lostBefore + r.tries), 2100) // time for the page to dance
    },
    onEvent: (e) => {
      if (film) return
      if (e.type === 'lost') lost(e.how)
      if (e.type === 'open') coach('You found it all! Run to the next page!', ['right'])
    },
  })
  if (import.meta.env.DEV) Object.assign(window, { running })
}

// ---- the film of the winning run

/** Longer runs would make a very big file, and nobody would watch it all. */
const FILM_MAX = 150

function makeFilm() {
  dropFilm()
  readyToSave()
  $('won').hidden = true
  $('play').classList.add('filming')
  film = new Film(pages[0].w / pages[0].h)
  playPage(0)
  coach('Watch! I’m making your film.')
}

/** The end of the film: show it on the card. */
async function wrap() {
  const mine = film
  const got = (await mine?.stop()) ?? null
  if (film !== mine) return // left in the middle
  film = null
  coach('')
  $('play').classList.remove('filming')
  $('won').hidden = false
  filmed = got
  $('film-say').hidden = !!got
  $('film-say').textContent = got ? '' : 'That didn’t work. Try again?'
  $('make-film').hidden = !!got
  $('save-film').hidden = $('film').hidden = !got
  if (!got) return
  const video = $('film') as HTMLVideoElement
  // No browser controls: with them, Android fills the screen with the film when the phone is turned.
  video.onclick = () => void (video.paused ? video.play().catch(() => {}) : video.pause())
  video.onkeydown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    video.click()
  }
  video.onerror = () => (video.hidden = true) // it can still be saved
  video.src = URL.createObjectURL(got)
  video.scrollIntoView({ block: 'nearest' })
  void video.play().catch(() => {})
}

function dropFilm() {
  const video = $('film') as HTMLVideoElement
  if (filmed) URL.revokeObjectURL(video.src)
  filmed = null
  video.pause()
  video.removeAttribute('src')
  video.load() // lets go of the film
  video.hidden = $('save-film').hidden = $('film-say').hidden = true
  $('play').classList.remove('filming')
}

/** How long it took, next to the best time for the same pages. */
function timing(): string {
  const time = reel.reduce((n, t) => n + seconds(t), 0)
  const say = (t: number) => `${t.toFixed(1)} seconds`
  if (twoPlayers) return `${say(time)} against a second player!`
  const old = record && record.pages.length === pages.length && record.pages.every((p, i) => p === pages[i]) ? record.time : null
  if (old === null || time < old) record = { pages, time }
  if (old === null) return `${say(time)}. Play again to race yourself!`
  return time < old ? `${say(time)}. Your fastest yet!` : `${say(time)}. Your fastest is ${say(old)}.`
}

/** The message after a win. After the lessons it points to the next step instead. */
function finish(tries: number) {
  coach('')
  const learned = lesson >= 0
  $('won-title').textContent = learned ? 'You can play!' : 'You did it!'
  $('won-tries').textContent = learned
    ? 'Now draw a page of your own.'
    : tries === 1
      ? 'You won on your first try.'
      : `It took ${tries} tries.`
  $('won-time').hidden = learned
  $('make-film').hidden = learned || !canFilm || reel.reduce((n, t) => n + seconds(t), 0) > FILM_MAX
  $('won-time').textContent = learned ? '' : timing()
  $('replay').textContent = learned ? 'See how to draw' : 'Play again'
  $('another').textContent = learned ? 'Play a whole page' : 'Draw another one'
  $('won').hidden = false
  // Only a page made of paper can be drawn on.
  mission = undefined
  $('mission').hidden = backTo !== 'review'
  $('two-again').hidden = learned || !pages.some(hasMonster)
  $('two-again').textContent = twoPlayers ? 'One player' : 'Two players'
  const next = backTo === 'review' ? newMission() : ''
  $('won').scrollTop = 0
  $('won-title').focus()
  if (learned) nextStep('how')
  speak(`${$('won-title').textContent} ${learned ? $('won-tries').textContent : next}`)
}

function newMission() {
  mission = pickMission(book[at], mission)
  $('mission-say').textContent = book.length > 1 ? `Page ${at + 1}: ${mission.say}` : mission.say
  $('mission-pen').innerHTML = penIcon(mission.pen)
  return mission.say
}

/** Light up the step on the first page that comes next. */
function nextStep(id: string) {
  for (const li of document.querySelectorAll('.path li')) li.classList.toggle('next', li.contains($(id)))
}

function openHowTo() {
  wakeSound()
  go('draw')
  howTo.open()
  nextStep('snap')
}

async function playSample() {
  wakeSound()
  await nextFrame()
  start(readDrawing(sampleDrawing()), 'home')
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

$('go').onclick = () => {
  keep()
  start(book, 'review')
}
$('two').onclick = () => {
  keep()
  if (book.some(hasMonster)) start(book, 'review', { two: true })
  else review.tell('Two players need a red monster. Draw one, or tap a shape to make it red.')
}
$('two-again').onclick = () => start(pages, backTo, { two: !twoPlayers })
$('stage').onpointerdown = (e) => {
  const r = $('stage').getBoundingClientRect()
  const page = pages[pageAt]
  running?.tap(((e.clientX - r.left) / r.width) * page.w, ((e.clientY - r.top) / r.height) * page.h)
}
$('leave').onclick = () => {
  go(backTo)
  if (backTo === 'review') {
    $('fix-corners').hidden = true
    review.resume()
  }
}
$('replay').onclick = () => {
  if (lesson >= 0) return openHowTo()
  start(pages, backTo, { two: twoPlayers })
}
$('again').onclick = () => {
  if (!$('won').hidden || film) return
  clearTimeout(cheer)
  running?.restart(true)
}
$('another').onclick = () => {
  if (lesson >= 0) return void playSample()
  if (backTo === 'test-log') go('test-log')
  else openHowTo()
}
$('learn').onclick = () => {
  wakeSound()
  void teach(0)
}
$('how').onclick = openHowTo
$('make-film').onclick = makeFilm
$('save-film').onclick = async () => {
  if (!filmed) return
  const say = await saveFilm(filmed)
  $('film-say').hidden = !say
  $('film-say').textContent = say
}
$('other-mission').onclick = () => speak(newMission())
const soundButtons = document.querySelectorAll<HTMLElement>('.sound')
for (const b of soundButtons)
  b.onclick = () => {
    setSound(!soundOn())
    if (!soundOn()) hush()
    for (const k of soundButtons) {
      k.textContent = soundOn() ? 'Sound on' : 'Sound off'
      k.setAttribute('aria-pressed', String(soundOn()))
    }
  }

// ---- home

$('legend').innerHTML = PENS.map((p) => penHtml(p, 'div')).join('')

// The sample page draws itself, once.
drawByHand($('sample-art') as HTMLCanvasElement, sampleDrawing().strokes, 2400)
/**
 * The phone's own back button. True if there was somewhere to go back to; if
 * not, the app only steps aside, so nothing drawn is lost by a stray swipe.
 */
;(window as { goBack?: () => boolean }).goBack = () => {
  const on = document.querySelector('.screen:not([hidden])')!.id
  if (on === 'play') $('leave').click()
  else if (on === 'corners') $('corners-back').click()
  else if (on === 'draw' || on === 'test-log') go('home')
  else return false
  return true
}
/** True on the first page, unless a picture is just being chosen: then the app may be renewed out of sight. */
let choosing = false
for (const input of document.querySelectorAll<HTMLInputElement>('input[type=file]')) {
  input.addEventListener('click', () => (choosing = true))
  for (const done of ['change', 'cancel']) input.addEventListener(done, () => (choosing = false))
}
;(window as { nothingToLose?: () => boolean }).nothingToLose = () => !choosing && !$('home').hidden
watchForUpdates()
$('sample').onclick = () => void playSample()

setUpLog((level) => start(level, 'test-log'))
const route = () => {
  if (location.hash === '#test-log') go('test-log')
  else if (!$('test-log').hidden) go('home')
}
addEventListener('hashchange', route)
route()
