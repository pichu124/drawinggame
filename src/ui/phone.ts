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
  /** Ready means a new version is here and a person has to say yes to it. */
  update(): Promise<{ version: string; ready: boolean; failed: boolean }>
  installUpdate(): Promise<void>
}

export const phone = (window as { Capacitor?: { Plugins?: { Phone?: Phone } } }).Capacitor?.Plugins?.Phone

/** The camera leaves its picture in a file. Once it is read, that file goes. */
export function forgetPhoto() {
  void phone?.forgetPhoto().catch(() => {})
}

/** The trial app renews itself. The first time, a grown-up has to agree. */
export function watchForUpdates() {
  if (!phone) return
  const $ = (id: string) => document.getElementById(id)!
  const look = () =>
    phone!.update().then(({ version, ready, failed }) => {
      $('version').textContent = `Version ${version}`
      $('update').hidden = !ready
      $('update-say').textContent = failed ? 'The new version could not be put in. Try again later.' : 'A new version of the game is ready.'
    }, () => {})
  $('update-go').onclick = () => {
    $('update-say').textContent = 'Say yes when the phone asks. The game will close, then open it again.'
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
