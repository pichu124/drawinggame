import { AUTO, Game, Scale, Scene, type GameObjects } from 'phaser'
import { background, type Level } from '../vision/level'
import { toCanvas } from '../ui/canvas'
import { DT, makeWorld, start, step, type Event, type Input, type State, type World } from './physics'
import { play } from './sound'

const PEN = { red: 0xe0252f, green: 0x178a43, blue: 0x1c5fd4, black: 0x1f1c26 }

export interface Report {
  collected: number
  total: number
  tries: number
  won: boolean
}

export interface Running {
  /** From the top. `counted` adds to the number of tries instead of starting at one. */
  restart(counted?: boolean): void
  stop(): void
  /** For tests: where the hero is now. */
  peek(): { x: number; y: number; status: string }
}

/** Play a level inside `parent`. `input` is read on every tick. */
export function playLevel(
  parent: HTMLElement,
  level: Level,
  input: Input,
  onReport: (r: Report) => void,
  onEvent: (e: Event) => void = () => {},
): Running {
  const scene = new PageScene(level, input, onReport, onEvent)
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
  return { restart: (counted) => scene.again(counted ? scene.tries + 1 : 1), stop: () => game.destroy(true), peek: () => scene.peek() }
}

class PageScene extends Scene {
  private world: World
  private state: State
  private hero!: GameObjects.Image
  private art: GameObjects.Image[] = []
  private left = 0
  private clock = 0
  /** Seconds since the last treasure, or since the start. */
  private searching = 0
  private arrow!: GameObjects.Image
  private stride = 0
  private squash = 0
  tries = 1
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(
    private level: Level,
    private keys: Input,
    private onReport: (r: Report) => void,
    private onEvent: (e: Event) => void,
  ) {
    super('page')
    this.world = makeWorld(level)
    this.state = start(this.world)
  }

  create() {
    const { level, world } = this
    this.textures.addCanvas('page', toCanvas(background(level)))
    this.add.image(0, 0, 'page').setOrigin(0)
    this.art = level.things.map((t, i) => {
      this.textures.addCanvas(`thing${i}`, toCanvas(t.sprite))
      // Monsters and springs sit on the ground, so they stretch from the bottom.
      const low = t.kind !== 'treasure'
      return this.add
        .image(t.box.x + t.box.w / 2, t.box.y + (low ? t.box.h : t.box.h / 2), `thing${i}`)
        .setOrigin(0.5, low ? 1 : 0.5)
    })
    this.textures.addCanvas('hero', level.hero ? toCanvas(level.hero.sprite) : stickFigure())
    this.hero = this.add.image(0, 0, 'hero').setOrigin(0.5, 1).setDisplaySize(world.hero.w, world.hero.h)

    const dot = document.createElement('canvas')
    dot.width = dot.height = 16
    const g = dot.getContext('2d')!
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(8, 8, 7, 0, 7)
    g.fill()
    this.textures.addCanvas('dot', dot)
    this.textures.addCanvas('arrow', downArrow())
    this.arrow = this.add.image(0, 0, 'arrow').setOrigin(0.5, 1).setVisible(false)
    this.report()
  }

  peek() {
    return { x: this.state.x, y: this.state.y, status: this.state.status }
  }

  /** Start over from the frame. */
  again(tries = 1) {
    this.tries = tries
    this.state = start(this.world)
    // Do not jump at once because a finger is still on the button.
    this.state.held = this.keys.jump
    this.left = 0
    this.searching = 0
    this.tweens.killAll()
    this.time.removeAllEvents()
    this.hero.setAlpha(1).setRotation(0)
    this.art.forEach((a, i) => {
      const t = this.level.things[i]
      a.setVisible(true).setAlpha(1).setScale(1).setPosition(t.box.x + t.box.w / 2, t.box.y + (t.kind === 'treasure' ? t.box.h / 2 : t.box.h))
    })
    this.report()
  }

  update(_: number, ms: number) {
    const dt = Math.min(0.05, ms / 1000)
    this.clock += dt
    this.left += dt
    while (this.left >= DT) {
      this.left -= DT
      for (const e of step(this.world, this.state, this.keys)) this.show(e)
    }
    this.pose(dt)
    this.point(dt)
  }

  /** Point at the nearest treasure: at the start, and again when nothing was found for a while. */
  private point(dt: number) {
    const { state: s, world } = this
    this.searching += dt
    let best = -1
    let near = Infinity
    world.things.forEach((t, i) => {
      if (t.kind !== 'treasure' || s.taken[i]) return
      const d = Math.hypot(t.box.x + t.box.w / 2 - s.x, t.box.y + t.box.h / 2 - s.y)
      if (d < near) (near = d), (best = i)
    })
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
    this.onReport({
      collected: things.filter((t, i) => t.kind === 'treasure' && this.state.taken[i]).length,
      total: things.filter((t) => t.kind === 'treasure').length,
      tries: this.tries,
      won: this.state.status === 'won',
    })
  }

  private show(e: Event) {
    const { state, art } = this
    if (e.type === 'collect') this.searching = 5
    this.onEvent(e)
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
    } else if (e.type === 'won') {
      play('won')
      if (!this.calm)
        for (const [i, c] of [PEN.red, PEN.green, PEN.blue, PEN.black].entries())
          this.splash((this.level.w * (i + 1)) / 5, this.level.h * 0.35, c, 22)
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
    if (s.status !== 'lost') {
      const run = s.grounded ? Math.abs(s.vx) / 300 : 0
      this.stride += dt * 17 * run
      this.squash += -this.squash * Math.min(1, dt * 11)
      const breathe = this.calm || run ? 0 : Math.sin(this.clock * 4) * 0.02
      const k = 1 - this.squash + breathe
      const hop = Math.abs(Math.sin(this.stride)) * 7 * run
      hero.setPosition(s.x, s.y + 2 - hop)
      hero.setDisplaySize(world.hero.w * (2 - k), world.hero.h * k)
      hero.setFlipX(s.face < 0)
      hero.setRotation(s.grounded ? Math.sin(this.stride) * 0.13 * run : s.vx * 0.00035)
    }
    if (this.calm) return
    this.art.forEach((a, i) => {
      const kind = this.level.things[i].kind
      if (s.taken[i] || this.tweens.isTweening(a)) return
      const t = this.clock * 3 + i * 1.7
      if (kind === 'treasure') a.setRotation(Math.sin(t) * 0.09).setScale(1 + Math.sin(t * 1.3) * 0.04)
      if (kind === 'monster') a.setScale(1 - Math.sin(t * 1.6) * 0.03, 1 + Math.sin(t * 1.6) * 0.06)
    })
  }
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
