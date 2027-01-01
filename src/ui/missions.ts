import { makeWorld } from '../game/physics'
import type { Kind, Level } from '../vision/level'

/** Something to draw onto the same sheet of paper after winning, so the page grows. */
export interface Mission {
  id: string
  say: string
  /** Which pen to pick up. */
  pen: 'black' | 'red' | 'green' | 'blue'
  fits(page: Level): boolean
  /** Can it be seen on the new photo? */
  done(before: Level, after: Level): boolean
}

const count = (l: Level, kind: Kind) => l.things.filter((t) => t.kind === kind).length
const high = (l: Level) => l.things.filter((t) => t.kind === 'treasure' && t.box.y + t.box.h / 2 < l.h * 0.45).length
const ground = (l: Level) => l.solid.reduce((n, v) => n + v, 0) * (1000 / l.solid.length)

const flying = (l: Level) => makeWorld(l).things.filter((t) => t.move?.kind === 'fly').length
const tiny = (l: Level) => l.things.filter((t) => t.kind === 'monster' && t.box.w * t.box.h < 58 * 58).length
const fewMonsters = (l: Level) => count(l, 'monster') < 5

export const MISSIONS: Mission[] = [
  { id: 'spring', pen: 'green', say: 'Draw a green spring to bounce on!', fits: (l) => !count(l, 'spring'), done: (a, b) => count(b, 'spring') > count(a, 'spring') },
  { id: 'monster', pen: 'red', say: 'Draw one more red monster!', fits: fewMonsters, done: (a, b) => count(b, 'monster') > count(a, 'monster') },
  { id: 'flyer', pen: 'red', say: 'Draw a red monster in the sky. It will fly!', fits: fewMonsters, done: (a, b) => flying(b) > flying(a) },
  { id: 'tiny', pen: 'red', say: 'Draw a tiny red monster. Tiny ones are fast!', fits: fewMonsters, done: (a, b) => tiny(b) > tiny(a) },
  { id: 'high', pen: 'blue', say: 'Hide a blue treasure up high! Draw steps to reach it.', fits: (l) => high(l) < 4, done: (a, b) => high(b) > high(a) },
  { id: 'treasure', pen: 'blue', say: 'Draw two more blue treasures!', fits: (l) => count(l, 'treasure') < 8, done: (a, b) => count(b, 'treasure') >= count(a, 'treasure') + 2 },
  // Two photos of one page never give exactly the same ground, so ask for a clear difference.
  { id: 'step', pen: 'black', say: 'Draw one more black step to jump on!', fits: () => true, done: (a, b) => ground(b) > ground(a) + 1.1 },
]

/** `hard`: this page took many tries, so nothing that makes it harder. */
export function pickMission(page: Level, last?: Mission, hard = false): Mission {
  const can = MISSIONS.filter((m) => m !== last && m.fits(page) && !(hard && m.pen === 'red'))
  return can[Math.floor(Math.random() * can.length)] ?? last ?? MISSIONS[MISSIONS.length - 1]
}
