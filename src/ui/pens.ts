import { BLACK, BLUE, GREEN, RED, type Ink } from '../vision/image'

export interface Pen {
  ink: Ink
  name: string
  css: string
  short: string
  /** Said while that colour lights up on the review page. */
  found: (n: number) => string
  art: string
}

const many = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`)

export const PENS: Pen[] = [
  {
    ink: BLACK, name: 'Black', css: 'black', short: 'Ground to stand on',
    found: (n) => (n ? 'Black is ground. Stand on it.' : 'No black ground here. If it got cut off, fix the corners.'),
    art: '<path d="M2 20q5-3 10-1t12-1M5 10h9"/>',
  },
  {
    ink: RED, name: 'Red', css: 'red', short: 'Monsters. Don’t touch!',
    found: (n) => (n ? `Red is ${many(n, 'monster', 'monsters')}. Don’t touch!` : 'No red monsters on this page.'),
    art: '<path d="M4 22 3 11l5 4 3-10 3 8 5-8 2 10 3-2-2 9zM10 18h.01M16 18h.01"/>',
  },
  {
    ink: GREEN, name: 'Green', css: 'green', short: 'Springs to bounce on',
    found: (n) => (n ? `Green is ${many(n, 'spring', 'springs')}. Bounce!` : 'No green springs on this page.'),
    art: '<path d="M2 21 6 9l4 12 4-12 4 12 4-12 2 6"/>',
  },
  {
    ink: BLUE, name: 'Blue', css: 'blue', short: 'Treasure. Get it all!',
    found: (n) => (n ? `Blue is ${many(n, 'treasure', 'treasures')}. Get them all to win!` : 'No blue treasure here. Just get to the right side!'),
    art: '<path d="m13 3 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z"/>',
  },
]

export function penHtml(p: Pen, tag: 'div' | 'button'): string {
  const attrs = tag === 'button' ? ` type="button" data-ink="${p.ink}" aria-pressed="false"` : ''
  return `<${tag} class="pen ${p.css}"${attrs}><span class="art"><svg viewBox="0 0 26 26" aria-hidden="true">${p.art}</svg></span><span class="txt"><span><b>${p.name}</b> ${p.short}</span></span><span class="cap"></span><span class="tip"></span></${tag}>`
}

/** A pen held as if writing, in the colour to pick up. */
export function penIcon(css: string): string {
  const name = PENS.find((p) => p.css === css)!.name
  return `<svg class="${css}" viewBox="0 0 120 40" role="img" aria-label="${name} pen"><path d="M4 20 22 12v16z"/><path d="M22 8h26v24H22z"/><path class="barrel" d="M48 6h62a6 6 0 0 1 6 6v16a6 6 0 0 1-6 6H48z"/></svg>`
}
