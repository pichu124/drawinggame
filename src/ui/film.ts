import { soundTrack } from '../game/sound'
import { keepFilm, phone } from './phone'

const TYPES = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
const type = typeof MediaRecorder === 'undefined' ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t))
export const canFilm = !!type && 'captureStream' in HTMLCanvasElement.prototype

const WIDE = 1080
const BAND = 84

/** Films the game as it is drawn, with a line of words under it. Everything stays on the device. */
export class Film {
  private canvas = document.createElement('canvas')
  private g = this.canvas.getContext('2d')!
  private recorder: MediaRecorder
  private parts: Blob[] = []
  private stream: MediaStream

  constructor(shape: number) {
    this.canvas.width = WIDE
    // Video needs even sizes.
    this.canvas.height = Math.round((WIDE / shape + BAND) / 2) * 2
    this.paper()
    const stream = (this.stream = this.canvas.captureStream(30))
    const sound = soundTrack()
    if (sound) stream.addTrack(sound)
    this.recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3_000_000 })
    this.recorder.ondataavailable = (e) => e.data.size && this.parts.push(e.data)
    this.recorder.start(1000)
  }

  private paper() {
    const { g, canvas } = this
    g.fillStyle = '#ffc42e'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.fillStyle = '#1f1c26'
    g.font = '800 40px Grandstander, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('I drew this game!', canvas.width / 2, canvas.height - BAND / 2 + 4)
  }

  frame(from: HTMLCanvasElement) {
    const { g, canvas } = this
    const high = canvas.height - BAND
    const k = Math.min(canvas.width / from.width, high / from.height)
    const w = from.width * k
    const h = from.height * k
    // Pages in one adventure may differ a little in shape.
    g.fillStyle = '#ffc42e'
    g.fillRect(0, 0, canvas.width, high)
    g.drawImage(from, (canvas.width - w) / 2, (high - h) / 2, w, h)
  }

  /** The finished film, or null if nothing was caught. */
  stop(): Promise<Blob | null> {
    return new Promise((done) => {
      const end = () => {
        for (const t of this.stream.getVideoTracks()) t.stop()
        done(this.parts.length ? new Blob(this.parts, { type: type!.split(';')[0] }) : null)
      }
      if (this.recorder.state === 'inactive') return end()
      this.recorder.onstop = end
      this.recorder.stop()
    })
  }
}

export const filmName = () => `page-jumper.${type?.includes('mp4') ? 'mp4' : 'webm'}`

interface Downloads {
  save(file: { filename: string; data: Blob }): Promise<unknown>
}
type Claude = { use(name: 'downloads'): Promise<Downloads | null> }
const claude = () => (window as { claude?: Claude }).claude
let downloads: Promise<Downloads | null> | undefined
/** Ask for this early: the answer can take a while, and saving should follow the tap at once. */
export function readyToSave() {
  downloads ??= claude()?.use?.('downloads').catch(() => null)
}

const asFile = (film: Blob) => new File([film], filmName(), { type: film.type })
/** In a phone's browser the film can also be sent to somebody, which is not the same as keeping it. */
export const canShare = (film: Blob) => !phone && !claude() && matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [asFile(film)] })
export async function shareFilm(film: Blob): Promise<string> {
  try {
    await navigator.share({ files: [asFile(film)] })
    return 'Shared!'
  } catch {
    return 'Not shared. The film is still here.'
  }
}

/** Keep the film, and say how it went. */
export async function saveFilm(film: Blob): Promise<string> {
  const filename = filmName()
  if (phone) return keepFilm(film, filename)
  readyToSave()
  if (downloads) {
    const d = await downloads
    if (!d) return 'Films can’t be saved from here.'
    try {
      await d.save({ filename, data: film })
      return 'Saved!'
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code === 'declined') return ''
      if (code === 'rate_limited') return 'Wait a moment, then try again.'
      if (code === 'host_unavailable') return 'This app can’t save films. Open the page in a browser.'
      return 'Films can’t be saved from here.'
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(film)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  return 'Saved!'
}
