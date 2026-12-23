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

export const MISSIONS: Mission[] = [
  { id: 'spring', pen: 'green', say: 'Draw a green spring to bounce on!', fits: (l) => !count(l, 'spring'), done: (a, b) => count(b, 'spring') > count(a, 'spring') },
  { id: 'monster', pen: 'red', say: 'Too easy? Draw one more red monster!', fits: (l) => count(l, 'monster') < 5, done: (a, b) => count(b, 'monster') > count(a, 'monster') },
  { id: 'high', pen: 'blue', say: 'Hide a blue treasure up high! Draw steps to reach it.', fits: (l) => high(l) < 4, done: (a, b) => high(b) > high(a) },
  { id: 'treasure', pen: 'blue', say: 'Draw two more blue treasures!', fits: (l) => count(l, 'treasure') < 8, done: (a, b) => count(b, 'treasure') >= count(a, 'treasure') + 2 },
  // Two photos of one page never give exactly the same ground, so ask for a clear difference.
  { id: 'step', pen: 'black', say: 'Draw one more black step to jump on!', fits: () => true, done: (a, b) => ground(b) > ground(a) + 0.5 },
]

export function pickMission(page: Level, last?: Mission): Mission {
  const can = MISSIONS.filter((m) => m !== last && m.fits(page))
  return can[Math.floor(Math.random() * can.length)]
}
