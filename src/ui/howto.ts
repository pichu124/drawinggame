import { drawingSteps, type Part } from '../synth/drawing'
import { nextIdea } from './ideas'
import { drawByHand } from './pencil'
import { penIcon } from './pens'
import { speak } from './voice'

const $ = (id: string) => document.getElementById(id)!

const WORDS: Record<Part, { pen: string; say: string }> = {
  frame: { pen: 'black', say: 'Take the black pen. Draw a square in the top left corner.' },
  hero: { pen: 'black', say: 'Draw your hero inside the square. It can be anyone. Don’t touch the sides!' },
  ground: { pen: 'black', say: 'Black is ground. Draw a long line at the bottom. Add some steps, as high as your finger.' },
  treasure: { pen: 'blue', say: 'Blue is treasure. Put some on the steps.' },
  monster: { pen: 'red', say: 'Red is a monster. Draw it as small as your thumb. On the ground it walks. In the sky it flies!' },
  spring: { pen: 'green', say: 'Green is a spring. Draw a zigzag on the ground, or in a gap.' },
}
const LAST = 'All done! Put your page flat on a table. Take a photo of the whole page.'

/** Shows how to draw a page, one pen at a time. */
export class HowTo {
  private steps = drawingSteps()
  private at = 0
  private finish = () => {}
  private art = $('draw-art') as HTMLCanvasElement

  constructor() {
    $('draw-next').onclick = () => this.show(this.at + 1)
    $('draw-back').onclick = () => this.show(this.at - 1)
    $('draw-say').onclick = () => speak($('draw-caption').textContent!)
    $('idea').onclick = () => {
      const { hero, treasure, monster, spring } = nextIdea()
      const rows: [string, string, string][] = [['black', 'You are', hero], ['blue', 'Find', treasure], ['red', 'Look out for', monster], ['green', 'Bounce on', spring]]
      $('idea-card').replaceChildren(
        ...rows.map(([css, lead, what]) => {
          const p = document.createElement('p')
          p.className = css
          const b = document.createElement('b')
          b.textContent = what
          p.append(`${lead} `, b)
          return p
        }),
      )
      $('idea-card').hidden = false
      $('idea').textContent = 'Another idea'
      speak(rows.map(([, lead, what]) => `${lead} ${what}.`).join(' '))
    }
  }

  open() {
    $('idea-card').hidden = true
    $('idea').textContent = 'Give me an idea'
    this.show(0)
  }

  private show(n: number) {
    this.finish()
    const back = n < this.at || n === 0
    this.at = n
    const end = n >= this.steps.length
    if (back) {
      // Start from clean paper and put down everything before this step.
      this.art.width = 1200
      this.art.height = 849
      drawByHand(this.art, this.steps.slice(0, n).flatMap((s) => s.strokes), 1)()
    }
    this.finish = end ? () => {} : drawByHand(this.art, this.steps[n].strokes, 1300)

    const words = end ? null : WORDS[this.steps[n].part]
    $('draw-caption').textContent = words?.say ?? LAST
    $('draw-pen').innerHTML = words ? penIcon(words.pen) : ''
    $('draw-count').textContent = end ? '' : `Step ${n + 1} of ${this.steps.length}`
    $('draw-back').hidden = n === 0
    $('draw-next').hidden = end
    $('draw-photo').hidden = !end
    speak($('draw-caption').textContent!)
  }
}
