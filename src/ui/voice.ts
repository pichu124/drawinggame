import { soundOn } from '../game/sound'
import { phone } from './phone'

/**
 * Reads short lines aloud for children who cannot read yet. Only voices built
 * into the device are used, because some browsers offer ones that send the
 * words to a server.
 */
const synth: SpeechSynthesis | undefined = window.speechSynthesis
let voice: SpeechSynthesisVoice | null = null
let phoneVoice = false

function choose() {
  try {
    const all = synth?.getVoices().filter((v) => v.localService && /^en\b/i.test(v.lang)) ?? []
    voice = all.find((v) => v.default) ?? all.find((v) => /^en[-_]US/i.test(v.lang)) ?? all[0] ?? null
  } catch {
    voice = null
  }
  document.documentElement.classList.toggle('no-voice', !voice && !phoneVoice)
}
choose()
synth?.addEventListener?.('voiceschanged', choose)
function askPhone() {
  phone?.voice().then(({ ready }) => {
    phoneVoice = ready
    choose()
  }, () => {})
}
askPhone()
// The phone may only find its voice a little later.
window.addEventListener('phonevoice', askPhone)

export function speak(text: string) {
  hush()
  if (phoneVoice && soundOn()) return void phone!.speak({ text }).catch(() => {})
  if (!synth || !voice || !soundOn()) return
  const line = new SpeechSynthesisUtterance(text)
  line.voice = voice
  line.lang = voice.lang
  line.rate = 0.9
  line.pitch = 1.1
  synth.speak(line)
}

export function hush() {
  synth?.cancel()
  if (phoneVoice) void phone!.hush().catch(() => {})
}
