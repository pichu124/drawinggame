import { AUTO, Game, Scale, Scene, type GameObjects } from 'phaser'
import { background, type Cutout, type Level, type Thing } from '../vision/level'
import { PENS } from '../ui/pens'
import { toCanvas } from '../ui/canvas'
import { DT, hop, makeWorld, shift, start, step, type Event, type Input, type State, type World } from './physics'
import { play } from './sound'
import { newTape, playback, record, type Tape } from './tape'

const PEN = { red: 0xe0252f, green: 0x178a43, blue: 0x1c5fd4, black: 0x1f1c26 }

export interface Report {
  collected: number
  total: number
  tries: number
  won: boolean
  /** This try, from its first tick. */
  tape: Tape
}

/** What the hero is up to when nobody is steering. */
export type Mood = 'waking' | 'playing' | 'looking' | 'scared' | 'dancing'

/** Seconds the hero takes to wake up, stretch and hop out of the frame. */
const WAKE = 1.3

export interface Running {
  /** From the top. `counted` adds to the number of tries instead of starting at one. */
  restart(counted?: boolean): void
  stop(): void
  /** A tap by the second player, in page pixels. */
  tap(x: number, y: number): void
  /** For tests: where the hero is now. */
  peek(): { x: number; y: number; status: string; mood: Mood; monsters: { x: number; y: number }[]; ghost: number | null }
}

export interface Setup {
  onReport: (r: Report) => void
  onEvent?: (e: Event) => void
  /** Monsters stay where they were drawn. */
  still?: boolean
  /** Somebody else can tap monsters to make them hop. */
  twoPlayers?: boolean
  /** The hero of the page before, for a page without one. */
  hero?: Cutout | null
  /** The page ends at its right side. */
  exit?: boolean
  /** Another page follows, so there is no party yet. */
  more?: boolean
  /** An earlier run to race against. */
  ghost?: Tape
  /** Play this run back instead of listening to the buttons. */
  tape?: Tape
  /** Called after every picture, while it can still be copied. */
  onFrame?: (canvas: HTMLCanvasElement) => void
}

/** Play a level inside `parent`. `input` is read on every tick. */
export function playLevel(
  parent: HTMLElement,
  level: Level,
  input: Input,
  setup: Setup,
): Running {
  const scene = new PageScene(level, input, setup)
  const game = new Game({
    type: AUTO,
    parent,
    width: level.w,
    height: level.h,
    backgroundColor: '#ffffff',
    scale: { mode: Scale.NONE },
    audio: { noAudio: true },
    banner: false,
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scene,
  })
  return { restart: (counted) => scene.again(counted ? scene.tries + 1 : 1), stop: () => end(game), peek: () => scene.peek(), tap: (x, y) => scene.tap(x, y) }
}

/** Phaser never lets go of a game that is over, so at least hand back its graphics memory. */
function end(game: Game) {
  const { canvas } = game
  const gl = (game.renderer as { gl?: WebGLRenderingContext } | null)?.gl
  game.events.once('destroy', () =>
    setTimeout(() => {
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.width = canvas.height = 1
    }),
  )
  game.destroy(true)
}

class PageScene extends Scene {
  private world: World
  private things: Thing[]
  private state: State
  private hero!: GameObjects.Image
  private art: GameObjects.Image[] = []
  private left = 0
  private clock = 0
  /** Seconds since the last treasure, or since the start. */
  private searching = 0
  private arrow!: GameObjects.Image
  private rings!: GameObjects.Graphics
  /** Signs over monsters and springs, for those who cannot tell red from green. */
  private signs: (GameObjects.Image | null)[] = []
  /** Seconds since this try began. */
  private since = 0
  private stride = 0
  private squash = 0
  private waking = 0
  private idle = 0
  private mood: Mood = 'playing'
  private wonAt = 0
  private tick = 0
  private tape = newTape(false)
  private ghost?: { image: GameObjects.Image; state: State; tick: number }
  tries = 1
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(
    private level: Level,
    private keys: Input,
    private setup: Setup,
  ) {
    super('page')
    this.world = makeWorld(level, setup)
    // Big monsters may have been made smaller.
    this.things = level.things.map((t, i) => ({ ...t, box: this.world.things[i].box }))
    this.state = start(this.world)
    if (setup.tape) this.state.held = setup.tape.held
  }

  create() {
    const { level, world } = this
    const { onFrame } = this.setup
    if (onFrame) this.game.events.on('postrender', () => onFrame(this.game.canvas))
    this.textures.addCanvas('page', toCanvas(background(level)))
    this.add.image(0, 0, 'page').setOrigin(0)
    this.art = this.things.map((t, i) => {
      this.textures.addCanvas(`thing${i}`, sized(toCanvas(t.sprite), t.box))
      // Monsters and springs sit on the ground, so they stretch from the bottom.
      const low = t.kind !== 'treasure'
      return this.add
        .image(t.box.x + t.box.w / 2, t.box.y + (low ? t.box.h : t.box.h / 2), `thing${i}`)
        .setOrigin(0.5, low ? 1 : 0.5)
    })
    const who = level.hero ?? this.setup.hero
    this.textures.addCanvas('hero', who ? toCanvas(who.sprite) : stickFigure())
    if (this.setup.ghost) {
      const image = this.add.image(0, 0, 'hero').setOrigin(0.5, 1).setDisplaySize(world.hero.w, world.hero.h).setVisible(false)
      this.ghost = { image, state: start(world), tick: 0 }
      this.resetGhost()
    }
    this.hero = this.add.image(0, 0, 'hero').setOrigin(0.5, 1).setDisplaySize(world.hero.w, world.hero.h)

    const dot = document.createElement('canvas')
    dot.width = dot.height = 16
    const g = dot.getContext('2d')!
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(8, 8, 7, 0, 7)
    g.fill()
    this.textures.addCanvas('dot', dot)
    this.rings = this.add.graphics()
    this.textures.addCanvas('arrow', downArrow())
    this.arrow = this.add.image(0, 0, 'arrow').setOrigin(0.5, 1).setVisible(false)
    for (const kind of ['monster', 'spring'] as const) this.textures.addCanvas(`sign-${kind}`, sign(kind === 'monster' ? 'red' : 'green'))
    this.signs = this.things.map(({ kind }) => (kind === 'treasure' || this.setup.tape ? null : this.add.image(0, 0, `sign-${kind}`).setOrigin(0.5, 1).setVisible(false)))
    if (level.hero && !this.calm) {
      this.waking = WAKE
      play('wake')
    }
    this.report()
  }

  peek() {
    return { x: this.state.x, y: this.state.y, status: this.state.status, mood: this.mood, ghost: this.ghost?.image.visible ? this.ghost.state.x : null, monsters: this.world.things.flatMap((t, i) => (t.kind === 'monster' ? [this.middle(i)] : [])) }
  }

  tap(x: number, y: number) {
    if (!this.setup.twoPlayers || this.waking || this.setup.tape) return
    let best = -1
    let near = 80
    this.world.things.forEach((t, i) => {
      if (t.kind !== 'monster') return
      const m = this.middle(i)
      const d = Math.hypot(m.x - x, m.y - y) - Math.max(t.box.w, t.box.h) / 2
      if (d < near) (near = d), (best = i)
    })
    if (best < 0 || !hop(this.world, this.state, best)) return
    this.tape.hops.push([this.tape.keys.length, best])
    play('hop')
  }

  private resetGhost() {
    if (!this.ghost) return
    this.ghost.state = start(this.world)
    this.ghost.state.held = this.setup.ghost!.held
    this.ghost.tick = 0
  }

  /** The pale hero: the fastest run so far, from the same moment. */
  private haunt() {
    const { ghost: g, state } = this
    if (!g) return
    const { state: s, image } = g
    image.setVisible(state.status === 'play' && s.status === 'play').setAlpha(0.28)
    const run = s.grounded ? Math.abs(s.vx) / 300 : 0
    image.setPosition(s.x, s.y + 2 - Math.abs(Math.sin(s.x * 0.06)) * 7 * run).setFlipX(s.face < 0)
  }

  /** Start over from the frame. */
  again(tries = 1) {
    if (!this.hero) return // still being set up, so already at the start
    this.tries = tries
    this.state = start(this.world)
    // Do not jump at once because a finger is still on the button.
    this.state.held = this.keys.jump
    this.tape = newTape(this.keys.jump)
    this.resetGhost()
    this.left = 0
    this.waking = 0
    this.idle = 0
    this.searching = 0
    this.since = 0
    this.tweens.killAll()
    this.time.removeAllEvents()
    this.hero.setAlpha(1).setRotation(0)
    this.art.forEach((a, i) => {
      const t = this.things[i]
      a.setVisible(true).setAlpha(1).setScale(1).setPosition(t.box.x + t.box.w / 2, t.box.y + (t.kind === 'treasure' ? t.box.h / 2 : t.box.h))
    })
    this.report()
  }

  update(_: number, ms: number) {
    const dt = Math.min(0.05, ms / 1000)
    this.clock += dt
    this.label(dt)
    if (this.waking > 0) {
      // A child in a hurry can cut this short.
      if (!this.setup.tape && (this.keys.left || this.keys.right || this.keys.jump)) this.waking = 0
      else return this.wake(dt)
    }
    this.left += dt
    while (this.left >= DT) {
      this.left -= DT
      if (this.ghost && this.state.status === 'play') playback(this.setup.ghost!, this.ghost.tick++, this.world, this.ghost.state)
      const { tape } = this.setup
      if (tape) {
        for (const e of playback(tape, this.tick++, this.world, this.state)) this.show(e)
        continue
      }
      if (this.state.status === 'play') record(this.tape, this.keys)
      for (const e of step(this.world, this.state, this.keys)) this.show(e)
    }
    this.haunt()
    this.pose(dt)
    this.point(dt)
  }

  /** What each thing is, shown for a moment at the start of every try. */
  private label(dt: number) {
    this.since += dt
    const show = this.since < 4 && this.state.status === 'play'
    this.signs.forEach((sign, i) => {
      if (!sign) return
      const { box } = this.things[i]
      const m = this.middle(i)
      const top = m.y - box.h / 2 - 10
      sign.setVisible(show).setPosition(m.x, top > sign.height ? top : m.y + box.h / 2 + 10 + sign.height)
    })
  }

  /** The drawing stirs, stretches, and hops out of its frame. */
  private wake(dt: number) {
    this.waking = Math.max(0, this.waking - dt)
    this.mood = 'waking'
    const { hero, world } = this
    const { box } = this.level.hero!
    const t = 1 - this.waking / WAKE
    const x = box.x + box.w / 2
    const y = box.y + box.h
    if (t < 0.55) {
      const k = 1 + Math.sin(t * 24) * 0.07
      hero.setPosition(x, y).setDisplaySize(box.w * (2 - k), box.h * k).setRotation(Math.sin(t * 34) * 0.09)
      return
    }
    const u = (t - 0.55) / 0.45
    const mix = (a: number, b: number) => a + (b - a) * u
    hero
      .setPosition(mix(x, world.spawn.x), mix(y, world.spawn.y) - Math.sin(u * Math.PI) * 46)
      .setDisplaySize(mix(box.w, world.hero.w), mix(box.h, world.hero.h))
      .setRotation(Math.sin(u * Math.PI) * 0.2)
  }

  /** The middle of a thing, wherever it is by now. */
  private middle(i: number) {
    const { box } = this.world.things[i]
    const by = shift(this.world, this.state, i)
    return { x: box.x + box.w / 2 + by.x, y: box.y + box.h / 2 + by.y }
  }

  /** The nearest thing of a kind that is still there, and how far away its middle is. */
  private nearest(kind: Thing['kind']) {
    const { state: s, world } = this
    let best = -1
    let far = Infinity
    world.things.forEach((t, i) => {
      if (t.kind !== kind || s.taken[i]) return
      const d = Math.hypot(this.middle(i).x - s.x, this.middle(i).y - (s.y - world.tall / 2)) - Math.max(t.box.w, t.box.h) / 2
      if (d < far) (far = d), (best = i)
    })
    return { i: best, far }
  }

  /** Point at the nearest treasure: at the start, and again when nothing was found for a while. */
  private point(dt: number) {
    const { state: s, world } = this
    this.searching += dt
    const best = this.nearest('treasure').i
    this.arrow.setRotation(0)
    if (world.exit && best < 0 && s.status === 'play') {
      // Everything is found: the way on is to the right.
      const nod = this.calm ? 0 : Math.abs(Math.sin(this.clock * 4)) * 18
      this.arrow.setVisible(true).setFlipY(false).setRotation(-Math.PI / 2)
      this.arrow.setPosition(world.w - 26 - nod, Math.min(world.h - 60, Math.max(60, s.y - world.tall / 2)))
      return
    }
    const show = best >= 0 && s.status === 'play' && (this.searching < 5 || this.searching > 12)
    this.arrow.setVisible(show)
    if (!show) return
    const { box } = world.things[best]
    const bob = this.calm ? 0 : Math.abs(Math.sin(this.clock * 4)) * 16
    const above = box.y - 12 - bob > this.arrow.height
    this.arrow.setFlipY(!above).setPosition(box.x + box.w / 2, above ? box.y - 12 - bob : box.y + box.h + 12 + bob + this.arrow.height)
  }

  private report() {
    const { things } = this.world
    this.setup.onReport({
      collected: things.filter((t, i) => t.kind === 'treasure' && this.state.taken[i]).length,
      total: things.filter((t) => t.kind === 'treasure').length,
      tries: this.tries,
      won: this.state.status === 'won',
      tape: this.tape,
    })
  }

  private show(e: Event) {
    const { state, art } = this
    if (e.type === 'collect') this.searching = 5
    this.setup.onEvent?.(e)
    if (e.type === 'jump') {
      play('jump')
      this.squash = -0.22
    } else if (e.type === 'land') {
      this.squash = 0.2
    } else if (e.type === 'bounce') {
      play('bounce')
      this.squash = -0.35
      const a = art[e.thing]
      this.tweens.add({ targets: a, scaleY: { from: 0.45, to: 1 }, scaleX: { from: 1.15, to: 1 }, duration: 420, ease: 'Elastic.easeOut' })
    } else if (e.type === 'collect') {
      play('collect')
      const a = art[e.thing]
      this.splash(a.x, a.y, PEN.blue, 12)
      this.tweens.add({ targets: a, scale: 1.6, alpha: 0, y: a.y - 50, duration: 260, ease: 'Quad.easeOut', onComplete: () => a.setVisible(false) })
      this.report()
    } else if (e.type === 'open') {
      play('open')
    } else if (e.type === 'won') {
      if (this.setup.more) {
        play('bounce')
        return this.report()
      }
      play('won')
      if (!this.calm)
        for (const [i, c] of [PEN.red, PEN.green, PEN.blue, PEN.black].entries())
          this.splash((this.level.w * (i + 1)) / 5, this.level.h * 0.35, c, 22)
      this.wonAt = this.clock
      // Everything found comes back to dance.
      this.time.delayedCall(380, () => {
        art.forEach((a, i) => {
          if (!state.taken[i]) return
          const { box } = this.things[i]
          this.tweens.killTweensOf(a)
          a.setVisible(true).setAlpha(1).setPosition(box.x + box.w / 2, box.y + box.h / 2)
        })
      })
      this.report()
    } else if (e.type === 'lost') {
      play('lost')
      if (e.how === 'monster') this.splash(state.x, state.y - this.world.tall / 2, PEN.red, 14)
      this.tweens.add({ targets: this.hero, alpha: 0, rotation: this.calm ? 0 : state.face * 2.4, y: this.hero.y - 60, duration: 480, ease: 'Quad.easeOut' })
      this.time.delayedCall(620, () => this.again(this.tries + 1))
    }
  }

  private splash(x: number, y: number, tint: number, count: number) {
    const p = this.add.particles(x, y, 'dot', {
      speed: { min: 120, max: 420 }, angle: { min: 0, max: 360 }, gravityY: 700, lifespan: 650,
      scale: { start: 0.9, end: 0.1 }, tint, emitting: false,
    })
    p.explode(count)
    this.time.delayedCall(900, () => p.destroy())
  }

  /** Move the drawing without redrawing it: lean, bob and squash only. */
  private pose(dt: number) {
    const { state: s, world, hero } = this
    const danger = this.nearest('monster')
    const goal = this.nearest('treasure')
    const resting = s.grounded && Math.abs(s.vx) < 5
    this.idle = resting ? this.idle + dt : 0
    this.mood =
      s.status === 'won' ? 'dancing' : s.status !== 'play' ? 'playing' : danger.far < 120 ? 'scared' : this.idle > 0.8 && goal.i >= 0 ? 'looking' : 'playing'
    const beat = (this.clock - this.wonAt) * 8

    if (s.status !== 'lost') {
      const run = s.grounded ? Math.abs(s.vx) / 300 : 0
      this.stride += dt * 17 * run
      this.squash += -this.squash * Math.min(1, dt * 11)
      const breathe = this.calm || run ? 0 : Math.sin(this.clock * 4) * 0.02
      let k = 1 - this.squash + breathe
      let hop = Math.abs(Math.sin(this.stride)) * 7 * run
      let turn = s.grounded ? Math.sin(this.stride) * 0.13 * run : s.vx * 0.00035
      let face: number = s.face
      let x = s.x
      if (this.mood === 'looking') {
        const { box } = world.things[goal.i]
        face = box.x + box.w / 2 < s.x ? -1 : 1
        // Lean towards it, with an eager little hop now and then.
        if (!this.calm) {
          turn = face * 0.09
          hop = Math.max(0, Math.sin(this.idle * 5) - 0.55) * 34
        }
      } else if (this.mood === 'scared' && !this.calm) {
        const away = this.middle(danger.i).x < s.x ? 1 : -1
        x += Math.sin(this.clock * 48) * 2.2
        turn += away * 0.12
        k -= 0.07
      } else if (this.mood === 'dancing' && !this.calm) {
        hop = Math.abs(Math.sin(beat)) * 40
        turn = Math.sin(beat) * 0.3
        face = Math.sin(beat / 2) < 0 ? -1 : 1
      }
      hero.setPosition(x, s.y + 2 - hop)
      hero.setDisplaySize(world.hero.w * (2 - k), world.hero.h * k)
      hero.setFlipX(face < 0)
      hero.setRotation(turn)
    }
    this.things.forEach(({ kind, box }, i) => {
      if (kind !== 'monster' || s.status === 'won') return
      const by = shift(world, s, i)
      const tremble = this.calm || i !== danger.i || danger.far > 120 ? 0 : Math.sin(this.clock * 40) * 2
      // Walkers waddle.
      const waddle = world.things[i].move?.kind === 'walk' && !this.calm ? Math.sin(by.x * 0.22) * 0.07 : 0
      this.art[i].setPosition(box.x + box.w / 2 + by.x + tremble, box.y + box.h + by.y).setRotation(waddle)
    })
    this.rings.clear()
    if (this.setup.twoPlayers && !this.setup.tape && s.status === 'play')
      world.things.forEach(({ kind, box }, i) => {
        if (kind !== 'monster' || s.hops[i]) return
        const m = this.middle(i)
        const wide = Math.max(box.w, box.h) / 2 + 16 + (this.calm ? 0 : Math.sin(this.clock * 5) * 4)
        this.rings.lineStyle(5, PEN.red, 0.45).strokeCircle(m.x, m.y, wide)
      })
    if (this.calm) return
    this.art.forEach((a, i) => {
      const { kind, box } = this.things[i]
      const x = box.x + box.w / 2
      const y = kind === 'treasure' ? box.y + box.h / 2 : box.y + box.h
      if (s.status === 'won') {
        if (this.tweens.isTweening(a)) return
        const b = beat + i * 0.9
        const by = shift(world, s, i)
        a.setPosition(x + by.x, y + by.y - Math.abs(Math.sin(b)) * 24).setRotation(Math.sin(b) * 0.22).setScale(1)
        return
      }
      if (s.taken[i] || this.tweens.isTweening(a)) return
      const t = this.clock * 3 + i * 1.7
      const close = i === (kind === 'monster' ? danger : goal).i ? 1 - Math.min(1, Math.max(0, (kind === 'monster' ? danger : goal).far - 40) / 160) : 0
      // Treasure cannot wait to be found. Monsters puff themselves up.
      if (kind === 'treasure') a.setRotation(Math.sin(t * 2) * (0.07 + close * 0.14)).setScale(1 + Math.sin(t * 1.3) * 0.04 + close * 0.12)
      if (kind === 'monster') {
        const puff = 1 + close * 0.14
        a.setScale((1 - Math.sin(t * 1.6) * 0.03) * puff, (1 + Math.sin(t * 1.6) * 0.06) * puff)
      }
    })
  }
}

function sized(from: HTMLCanvasElement, { w, h }: { w: number; h: number }): HTMLCanvasElement {
  if (from.width === w && from.height === h) return from
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(from, 0, 0, w, h)
  return c
}

/** The same little picture as on that pen. */
function sign(css: string): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 52
  const g = c.getContext('2d')!
  g.fillStyle = '#1f1c26'
  g.beginPath()
  g.arc(26, 26, 26, 0, 7)
  g.fill()
  g.translate(10, 9)
  g.scale(1.25, 1.25)
  g.strokeStyle = '#fff'
  g.lineWidth = 3
  g.lineCap = g.lineJoin = 'round'
  for (const [, d] of PENS.find((p) => p.css === css)!.art.matchAll(/d="([^"]+)"/g)) g.stroke(new Path2D(d))
  return c
}

function downArrow(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 72
  const g = c.getContext('2d')!
  g.lineCap = g.lineJoin = 'round'
  for (const [color, width] of [['#ffffff', 22], ['#1f1c26', 11]] as const) {
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    g.moveTo(32, 13)
    g.lineTo(32, 58)
    g.moveTo(14, 41)
    g.lineTo(32, 59)
    g.lineTo(50, 41)
    g.stroke()
  }
  return c
}

/** Used only when the page has no hero and nobody picked one. */
function stickFigure(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 60
  c.height = 92
  const g = c.getContext('2d')!
  g.strokeStyle = '#1f1c26'
  g.lineWidth = 6
  g.lineCap = 'round'
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(30, 21, 16, 0, 7)
  g.fill()
  g.moveTo(30, 38)
  g.lineTo(30, 62)
  g.moveTo(8, 44)
  g.lineTo(52, 44)
  g.moveTo(14, 88)
  g.lineTo(30, 62)
  g.lineTo(46, 88)
  g.stroke()
  return c
}
