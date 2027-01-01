/**
 * What the Android app adds to the page: a voice, a place to keep films, the
 * back button, and wiping the camera's file. In a browser there is no phone.
 */
interface Phone {
  voice(): Promise<{ ready: boolean }>
  speak(line: { text: string }): Promise<void>
  hush(): Promise<void>
  /** Films cross over in pieces, because one long one would not fit in memory as text. */
  film(piece: { data: string; first: boolean }): Promise<void>
  keepFilm(file: { name: string; type: string }): Promise<void>
  forgetPhoto(): Promise<void>
  /** Ready means there is a new version and a person has to say yes to it. */
  update(): Promise<{ version: string; ready: boolean; failed: boolean }>
  installUpdate(): Promise<void>
}

export const phone = (window as { Capacitor?: { Plugins?: { Phone?: Phone } } }).Capacitor?.Plugins?.Phone

/** The camera leaves its picture in a file. Once it is read, that file goes. */
export function forgetPhoto() {
  void phone?.forgetPhoto().catch(() => {})
}

/** The trial app renews itself. The first time, a grown-up has to agree: a small sum keeps children out. */
export function watchForUpdates() {
  if (!phone) return
  const $ = (id: string) => document.getElementById(id)!
  const answer = $('update-answer') as HTMLInputElement
  let product = 0
  const ask = () => {
    const a = 6 + Math.floor(Math.random() * 4)
    const b = 6 + Math.floor(Math.random() * 4)
    product = a * b
    $('update-ask').textContent = `${a} × ${b}`
    answer.value = ''
  }
  const look = () =>
    phone!.update().then(({ version, ready, failed }) => {
      $('version').textContent = `Version ${version}. The app goes online only to look for a newer one.`
      if ($('update').hidden && ready) ask()
      $('update').hidden = !ready
      $('update-sum').hidden = false
      $('update-say').textContent = failed ? 'The new version could not be put in. Try again later.' : 'A new version is ready.'
    }, () => {})
  $('update').onsubmit = (e) => {
    e.preventDefault()
    if (Number(answer.value) !== product) {
      ask()
      $('update-say').textContent = 'That is not right. Please ask a grown-up.'
      return
    }
    answer.blur()
    $('update-say').textContent = 'The phone will now ask if this app may put in its new version. Afterwards the game closes. Just open it again.'
    void phone!.installUpdate().catch(() => {})
  }
  window.addEventListener('phoneupdate', look)
  void look()
}

/** A multiple of three, so the pieces join up without padding between them. */
const PIECE = 3 * 256 * 1024

export async function keepFilm(film: Blob, name: string): Promise<string> {
  try {
    for (let at = 0; at < film.size; at += PIECE)
      await phone!.film({ data: await base64(film.slice(at, at + PIECE)), first: at === 0 })
    await phone!.keepFilm({ name, type: film.type })
    return 'Saved! Look in your photos and videos.'
  } catch {
    return 'The film could not be saved on this phone.'
  }
}

function base64(part: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader()
    r.onload = () => done((r.result as string).split(',')[1])
    r.onerror = () => fail(r.error)
    r.readAsDataURL(part)
  })
}
