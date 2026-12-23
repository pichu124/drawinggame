import { DT, hop, step, type Event, type Input, type State, type World } from './physics'

/**
 * Which buttons were down at every tick. The rules have no chance in them, so
 * playing a tape back gives the same run again: for the race against yourself
 * and for the film.
 */
export interface Tape {
  /** Was jump already held at the start? */
  held: boolean
  keys: number[]
  /** Monsters the second player tapped: the tick and the thing. */
  hops: [number, number][]
}

export const newTape = (held: boolean): Tape => ({ held, keys: [], hops: [] })
export const seconds = (t: Tape) => t.keys.length * DT

export function record(t: Tape, k: Input) {
  t.keys.push((k.left ? 1 : 0) | (k.right ? 2 : 0) | (k.jump ? 4 : 0))
}

/** Tick number `n` of the tape. */
export function playback(t: Tape, n: number, world: World, s: State): Event[] {
  for (const [at, thing] of t.hops) if (at === n) hop(world, s, thing)
  const k = t.keys[n] ?? 0
  return step(world, s, { left: !!(k & 1), right: !!(k & 2), jump: !!(k & 4) })
}
