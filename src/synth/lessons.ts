import { CLASSIC, Pad, rng, type Drawing } from './drawing'

/** Four tiny pages that each teach one thing, by doing it. */
export interface Lesson {
  name: 'walk' | 'jump' | 'monster' | 'spring'
  /** Shown and read aloud. */
  say: string
  /** The buttons that glow. */
  keys: ('left' | 'right' | 'jump')[]
  /** Said after losing, instead of the usual words. */
  oops?: string
  drawing: () => Drawing
}

const GROUND = 752

function lessonPage(seed: number, draw: (p: Pad) => void): Drawing {
  const p = new Pad(rng(seed), CLASSIC, 3)
  const frame = { x: 38, y: 45, w: 230, h: 250 }
  p.part = 'frame'
  p.frame(frame.x, frame.y, frame.w, frame.h)
  p.part = 'hero'
  p.hero('black', 150, 78, 188)
  p.part = 'ground'
  p.line('black', [[14, GROUND], [500, GROUND - 6], [900, GROUND + 4], [1186, GROUND]], 14)
  draw(p)
  return { w: 1200, h: 849, strokes: p.strokes, truth: p.truth, frame }
}

export const LESSONS: Lesson[] = [
  {
    name: 'walk',
    say: 'This is you! Hold the arrow and walk to the star.',
    keys: ['right'],
    drawing: () => lessonPage(11, (p) => p.star(820, GROUND - 70, 44)),
  },
  {
    name: 'jump',
    say: 'The star is up high. Walk under it, then jump!',
    keys: ['right', 'jump'],
    drawing: () =>
      lessonPage(12, (p) => {
        p.line('black', [[540, 582], [660, 574], [780, 582]], 14)
        p.star(660, 510, 44)
      }),
  },
  {
    name: 'monster',
    say: 'Red is a monster. Don’t touch it! Jump over it.',
    keys: ['right', 'jump'],
    oops: 'Ouch! Jump just before the monster.',
    drawing: () =>
      lessonPage(13, (p) => {
        p.monster(620, GROUND - 16, 78)
        p.star(960, GROUND - 70, 44)
      }),
  },
  {
    name: 'spring',
    say: 'Green is a spring. Walk onto it and fly up!',
    keys: ['right'],
    drawing: () =>
      lessonPage(14, (p) => {
        p.spring(520, GROUND - 10, 130, 54)
        p.line('black', [[590, 424], [740, 416], [890, 424]], 14)
        p.star(790, 350, 44)
      }),
  },
]
