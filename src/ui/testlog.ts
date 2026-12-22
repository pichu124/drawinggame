import type { Level } from '../vision/level'
import { scan } from '../vision/scan'
import { loadPhoto, toCanvas } from './canvas'

const $ = (id: string) => document.getElementById(id)!
const GOAL = 16
const OF = 20

export interface Entry {
  file: string
  light: string
  ms: number
  hero: boolean
  monsters: number
  springs: number
  treasures: number
  paper: boolean
  playable: '' | 'yes' | 'no'
  note: string
}

export function toCsv(entries: Entry[]): string {
  const cols: (keyof Entry)[] = ['file', 'light', 'ms', 'paper', 'hero', 'monsters', 'springs', 'treasures', 'playable', 'note']
  const cell = (v: unknown) => {
    let s = String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // spreadsheets would run it as a formula
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return [cols.join(','), ...entries.map((e) => cols.map((c) => cell(e[c])).join(','))].join('\n')
}

export function tally(entries: Entry[]): string {
  if (!entries.length) return `Goal: ${GOAL} of ${OF} drawings playable with no fixing.`
  const yes = entries.filter((e) => e.playable === 'yes').length
  const left = entries.filter((e) => !e.playable).length
  return `${yes} of ${entries.length} playable with no fixing. Goal: ${GOAL} of ${OF}.${left ? ` ${left} still to judge.` : ''}`
}

/** For a grown-up with a stack of real drawings: read them all, play each, keep score. */
export function setUpLog(play: (level: Level) => void) {
  const entries: Entry[] = []
  const refresh = () => {
    $('tally').textContent = tally(entries)
    const box = $('csv') as HTMLTextAreaElement
    if (!box.hidden) box.value = toCsv(entries)
  }
  refresh()

  const input = $('batch') as HTMLInputElement
  input.onchange = async () => {
    const files = [...(input.files ?? [])]
    input.value = ''
    for (const [i, file] of files.entries()) {
      $('tally').textContent = `Reading ${i + 1} of ${files.length}…`
      await new Promise((r) => setTimeout(r, 30))
      await add(file)
    }
    refresh()
  }

  async function add(file: File) {
    const t = performance.now()
    let level: Level | null = null
    let opened = true
    try {
      level = scan(await loadPhoto(file))?.level ?? null
    } catch {
      opened = false
    }
    const count = (k: string) => level?.things.filter((x) => x.kind === k).length ?? 0
    const e: Entry = {
      file: file.name, light: 'daylight', ms: Math.round(performance.now() - t), paper: !!level, hero: !!level?.hero,
      monsters: count('monster'), springs: count('spring'), treasures: count('treasure'), playable: level ? '' : 'no', note: '',
    }
    entries.push(e)

    const row = document.createElement('article')
    row.className = 'row'
    const pic = document.createElement('div')
    if (level) {
      const small = document.createElement('canvas')
      small.width = 380
      small.height = Math.round((380 * level.h) / level.w)
      small.getContext('2d')!.drawImage(toCanvas(level.ink.clean), 0, 0, small.width, small.height)
      pic.append(small)
    }
    const info = document.createElement('div')
    const name = document.createElement('strong')
    name.textContent = file.name
    const found = document.createElement('p')
    found.textContent = level
      ? `${e.hero ? 'Hero found' : 'No hero found'}, monsters ${e.monsters}, springs ${e.springs}, treasures ${e.treasures}. Read in ${(e.ms / 1000).toFixed(1)} s.`
      : opened
        ? 'The paper was not found.'
        : 'This file could not be opened as a picture.'
    const fields = document.createElement('div')
    fields.className = 'fields'
    const pickOne = (label: string, options: [string, string][], value: string, set: (v: string) => void) => {
      const s = document.createElement('select')
      s.setAttribute('aria-label', `${label} for ${file.name}`)
      for (const [v, text] of options) s.add(new Option(text, v, false, v === value))
      s.onchange = () => (set(s.value), refresh())
      return s
    }
    const note = document.createElement('input')
    note.placeholder = 'What was read wrong?'
    note.setAttribute('aria-label', `Note for ${file.name}`)
    note.oninput = () => ((e.note = note.value), refresh())
    if (level) {
      const b = document.createElement('button')
      b.className = 'btn'
      b.textContent = 'Play'
      // Read the photo again rather than keep twenty full pages in memory.
      b.onclick = async () => {
        b.disabled = true
        try {
          const again = scan(await loadPhoto(file))
          if (again) play(again.level)
        } finally {
          b.disabled = false
        }
      }
      fields.append(b)
    }
    fields.append(
      pickOne('Light', [['daylight', 'Daylight'], ['white lamp', 'White lamp'], ['yellow lamp', 'Yellow lamp']], e.light, (v) => (e.light = v)),
      pickOne('Playable', [['', 'Playable?'], ['yes', 'Playable, no fixing'], ['no', 'Not playable']], e.playable, (v) => (e.playable = v as Entry['playable'])),
      note,
    )
    info.append(name, found, fields)
    row.append(pic, info)
    $('rows').append(row)
  }

  $('copy').onclick = async () => {
    const box = $('csv') as HTMLTextAreaElement
    box.value = toCsv(entries)
    try {
      await navigator.clipboard.writeText(box.value)
      $('copy').textContent = 'Copied'
      setTimeout(() => ($('copy').textContent = 'Copy as CSV'), 1500)
    } catch {
      // Copying is blocked here, so show the text to copy by hand.
      box.hidden = false
      box.focus()
      box.select()
    }
  }
}
