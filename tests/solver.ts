import { shift, start, step, type Input, type State, type World } from '../src/game/physics'

const MOVES: Input[] = [
  { left: false, right: true, jump: false },
  { left: false, right: true, jump: true },
  { left: true, right: false, jump: false },
  { left: true, right: false, jump: true },
  { left: false, right: false, jump: true },
  { left: false, right: false, jump: false },
]

/** Where the monsters close by are, since waiting for one to pass is a move too. */
function near(world: World, s: State): string {
  let out = ''
  world.things.forEach((t, i) => {
    if (!t.move || Math.abs(t.box.x + t.box.w / 2 - s.x) > 260) return
    const by = shift(world, s, i)
    out += `,${Math.round(by.x / 25)},${Math.round(by.y / 25)}`
  })
  return out
}

/** Try button presses until every treasure is collected. Test-only: slow and thorough. */
export function canWin(world: World, budget = 60_000): boolean {
  const first = start(world)
  for (let i = 0; i < 180; i++) step(world, first, MOVES[5])
  let taken = 0
  // Go for one more treasure at a time from wherever the last one left us.
  let from = first
  while (from.status === 'play') {
    const seen = new Set<string>()
    const queue: State[] = [from]
    let next: State | null = null
    for (let i = 0; i < queue.length && i < budget && !next; i++)
      for (const m of MOVES) {
        const s: State = { ...queue[i], taken: [...queue[i].taken], held: false }
        for (let k = 0; k < 16 && s.status === 'play'; k++) step(world, s, m)
        if (s.status === 'lost') continue
        const n = s.taken.filter(Boolean).length
        if (n > taken) {
          next = s
          break
        }
        const key = `${Math.round(s.x / 14)},${Math.round(s.y / 14)},${Math.round(s.vy / 300)},${s.grounded}${near(world, s)}`
        if (!seen.has(key)) seen.add(key), queue.push(s)
      }
    if (!next) return false
    from = next
    taken = from.taken.filter(Boolean).length
  }
  return from.status === 'won'
}
