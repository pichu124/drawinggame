/** Small synthesised sounds, so there is nothing to download. */
export type Sound = 'wake' | 'hop' | 'open' | 'jump' | 'bounce' | 'collect' | 'lost' | 'won'

let ctx: AudioContext | null = null
let on = true
let tap: MediaStreamAudioDestinationNode | null = null

export const soundOn = () => on
export function setSound(value: boolean) {
  on = value
}

/** Browsers only allow sound after a tap, so call this from one. */
export function wakeSound() {
  try {
    ctx ??= new AudioContext()
    void ctx.resume().catch(() => {})
  } catch {
    ctx = null
  }
}

/** Everything that is played from now on, for a film. */
export function soundTrack(): MediaStreamTrack | null {
  if (!on || !ctx || ctx.state !== 'running') return null
  tap ??= ctx.createMediaStreamDestination()
  return tap.stream.getAudioTracks()[0]
}

/** Each note: start time, length, start pitch, end pitch, wave. */
const NOTES: Record<Sound, [number, number, number, number, OscillatorType][]> = {
  wake: [[0, 0.09, 420, 620, 'triangle'], [0.14, 0.09, 520, 760, 'triangle'], [0.62, 0.2, 340, 720, 'triangle']],
  hop: [[0, 0.16, 160, 330, 'square']],
  open: [[0, 0.1, 587, 587, 'triangle'], [0.1, 0.1, 784, 784, 'triangle'], [0.2, 0.22, 988, 988, 'triangle']],
  jump: [[0, 0.13, 300, 560, 'triangle']],
  bounce: [[0, 0.24, 200, 900, 'triangle']],
  collect: [[0, 0.08, 784, 784, 'triangle'], [0.07, 0.16, 1175, 1175, 'triangle']],
  lost: [[0, 0.3, 330, 110, 'square']],
  won: [[0, 0.12, 523, 523, 'triangle'], [0.12, 0.12, 659, 659, 'triangle'], [0.24, 0.12, 784, 784, 'triangle'], [0.36, 0.4, 1047, 1047, 'triangle']],
}

export function play(sound: Sound) {
  if (!on || !ctx || ctx.state !== 'running') return
  for (const [at, len, from, to, wave] of NOTES[sound]) {
    const t = ctx.currentTime + at
    const osc = ctx.createOscillator()
    const vol = ctx.createGain()
    osc.type = wave
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(to, t + len)
    vol.gain.setValueAtTime(wave === 'square' ? 0.05 : 0.16, t)
    vol.gain.exponentialRampToValueAtTime(0.001, t + len)
    osc.connect(vol).connect(ctx.destination)
    if (tap) vol.connect(tap)
    osc.start(t)
    osc.stop(t + len + 0.02)
  }
}
