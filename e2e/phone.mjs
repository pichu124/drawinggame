// Plays the installed Android app on an emulator or a phone in debugging mode:
//   npm run android && node e2e/phone.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const APP = 'com.pagejumper.trial'
const here = new URL('.', import.meta.url).pathname
const out = `${here}out/phone/`
mkdirSync(out, { recursive: true })

const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 28, timeout: 90000 })
const sh = (cmd) => {
  try {
    return adb('shell', cmd).toString().trim()
  } catch (e) {
    // The emulator itself sometimes dies. That says nothing about the app, so say so and stop.
    if (e.code === 'ETIMEDOUT' || /device .*(not found|offline)|no devices/.test(String(e.stderr))) {
      console.log(`::error title=FAIL::the emulator is gone, so the rest was not tried (${cmd.slice(0, 60)})`)
      process.exit(2)
    }
    return String(e.stdout ?? '').trim()
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = (name) => writeFileSync(`${out}${name}.png`, adb('exec-out', 'screencap', '-p'))

/** Runs something in the app's page. */
async function page(expression) {
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${sh(`pidof ${APP}`)}`)
  const list = await (await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(15000) })).json()
  const ws = new WebSocket(list.find((p) => p.type === 'page').webSocketDebuggerUrl)
  try {
    return await new Promise((done, fail) => {
      setTimeout(() => fail(new Error('the page did not answer')), 20000).unref()
      ws.onerror = ws.onclose = () => fail(new Error('lost the page'))
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true, userGesture: true } }))
      ws.onmessage = (e) => {
        const { result } = JSON.parse(e.data)
        if (result?.exceptionDetails) fail(new Error(result.exceptionDetails.exception?.description ?? 'error in the page'))
        else done(result?.result?.value)
      }
    })
  } finally {
    ws.onclose = null
    ws.close()
  }
}

async function until(what, ask, ms = 30000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      last = await ask()
      if (last) return last
    } catch (e) {
      last = e.message
    }
    await wait(400)
  }
  throw new Error(`${what}: never happened (last: ${JSON.stringify(last)})`)
}
const on = () => page(`document.querySelector('.screen:not([hidden])').id`)
const screen = (id, ms) => until(`screen ${id}`, async () => (await on()) === id, ms)
const focus = () => sh('dumpsys window | grep mCurrentFocus')
const must = (ok, what) => { if (!ok) throw new Error(what) }

/** Where a thing is on the glass, in real pixels. */
async function place(sel) {
  const r = await page(`(() => { const e = document.querySelector('${sel}'); const t = e.matches('input') ? e.closest('label') : e; t.scrollIntoView({ block: 'center' }); const b = t.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, dpr: devicePixelRatio, w: innerWidth, h: innerHeight, seen: b.width > 0 && b.left >= -1 && b.right <= innerWidth + 1 } })()`)
  must(r.seen, `${sel} is not on the screen: ${JSON.stringify(r)}`)
  const [, W, H] = sh('dumpsys window displays | grep -o "cur=[0-9]*x[0-9]*" | head -1').match(/cur=(\d+)x(\d+)/).map(Number)
  // Whatever Android keeps for its bars or a camera hole is above and to the left.
  const spare = { x: W - r.w * r.dpr, y: H - r.h * r.dpr }
  return { x: Math.round(r.x * r.dpr + Math.max(0, spare.x)), y: Math.round(r.y * r.dpr + Math.max(0, spare.y)) }
}
const tap = async (sel) => { const p = await place(sel); sh(`input tap ${p.x} ${p.y}`) }

let bad = 0
async function check(name, fn) {
  try {
    const say = await fn()
    console.log(`::notice title=ok::${name}${say ? ` - ${say}` : ''}`)
  } catch (e) {
    bad++
    console.log(`::error title=FAIL::${name} - ${e.message.replace(/\n/g, ' ')}`)
    try { shot(`fail-${bad}`) } catch { /* nothing to see */ }
  }
}

adb('install', '-r', `${here}../android/app/build/outputs/apk/debug/app-debug.apk`)
sh('settings put secure immersive_mode_confirmations confirmed; settings put system screen_off_timeout 1800000; logcat -c')

await check('opens', async () => {
  sh(`am start -W -n ${APP}/.MainActivity`)
  await screen('home', 90000)
  await wait(4000)
  shot('1-home')
  const about = await page(`({ web: navigator.userAgent.match(/Chrome\\/[\\d.]+/)[0], phone: !!window.Capacitor?.Plugins?.Phone, w: innerWidth, h: innerHeight, wide: document.documentElement.scrollWidth })`)
  must(about.phone, 'the page cannot reach the phone')
  must(about.wide <= about.w, 'the page is wider than the screen')
  return JSON.stringify(about)
})

await check('asks for no permission, not even the internet', async () => {
  const asks = sh(`dumpsys package ${APP}`).match(/android\.permission\.\w+/g) ?? []
  must(!asks.includes('android.permission.INTERNET') && !asks.includes('android.permission.CAMERA'), asks.join())
})

await check('has a voice', async () => {
  const heard = () => sh('logcat -d -s Phone:I').split('\n').filter((l) => /voice/.test(l)).map((l) => l.replace(/.*Phone *: */, ''))
  const mute = () => page(`document.documentElement.classList.contains('no-voice')`)
  const end = Date.now() + 70000
  while ((await mute()) && Date.now() < end) await wait(1000)
  const { ready } = await page('Capacitor.Plugins.Phone.voice()')
  must(ready === !(await mute()), 'the page and the phone disagree about the voice')
  // Without one the words are only shown, which is right if the phone truly has none.
  const last = heard().at(-1) ?? ''
  const [, english, online, missing] = (last.match(/(\d+) English: (\d+) online, (\d+) not/) ?? [0, 0, 0, 0]).map(Number)
  must(ready || english <= online + missing, `there was a voice, but it was not used: ${last}`)
  return `${ready ? 'an offline English voice' : 'none'} after ${heard().length} tries: ${heard().join(' / ')}`
})

await check('the camera opens, and its picture comes back and is wiped', async () => {
  await tap('#snap')
  await until('the camera', () => !focus().includes(APP) && /camera/i.test(focus()), 40000)
  const cam = focus()
  await wait(5000)
  // A first run may ask about location and the like.
  for (let i = 0; i < 4 && /permission/i.test(focus()); i++) { sh('input keyevent 61; input keyevent 61; input keyevent 66'); await wait(1500) }
  shot('2-camera')
  sh('input keyevent 27')
  await wait(5000)
  shot('2-camera-taken')
  // The tick that accepts the picture has a different name in each camera app.
  sh('uiautomator dump /sdcard/ui.xml')
  const ui = sh('cat /sdcard/ui.xml')
  const ok = ui.match(/<node[^>]*(?:resource-id="[^"]*(?:done_button|shutter_button|btn_done)"|content-desc="(?:Done|OK)")[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  must(ok, `no way to accept the picture in ${cam}`)
  sh(`input tap ${(+ok[1] + +ok[3]) >> 1} ${(+ok[2] + +ok[4]) >> 1}`)
  await until('back in the app', () => focus().includes(APP), 30000)
  // The emulator's camera shows no sheet of paper, so any answer about the picture will do.
  const got = await until('an answer about the picture', async () => {
    const s = await on()
    if (s === 'corners' || s === 'review') return s
    return s === 'home' && (await page(`!document.querySelector('#home-error').hidden && document.querySelector('#home-error').textContent`))
  }, 40000)
  await wait(500)
  const left = sh(`ls /sdcard/Android/data/${APP}/files/Pictures`)
  must(!/\.jpg/.test(left), `the photo was left behind: ${left}`)
  shot('2-after-camera')
  return `ended on: ${got}`
})

await check('a drawing becomes a game, won by touch', async () => {
  sh(`am force-stop ${APP}; am start -W -n ${APP}/.MainActivity`)
  await screen('home', 60000)
  const b64 = readFileSync(`${here}easy.jpg`).toString('base64')
  await page(`(() => { const bytes = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0)); const t = new DataTransfer(); t.items.add(new File([bytes], 'e.jpg', { type: 'image/jpeg' })); const i = document.querySelector('#pick'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await screen('review', 40000)
  await wait(800)
  shot('3-review')
  await tap('#go')
  await screen('play')
  await wait(3000)
  shot('4-play')
  const p = await place('#right')
  for (let i = 0; i < 6 && (await page(`document.querySelector('#won').hidden`)); i++) sh(`input swipe ${p.x} ${p.y} ${p.x} ${p.y} 4000`)
  must(!(await page(`document.querySelector('#won').hidden`)), 'holding the right arrow did not win')
  await wait(1500)
  shot('5-won')
})

await check('the film is saved with the phone’s videos', async () => {
  await tap('#make-film')
  await until('the film', () => page(`!document.querySelector('#film').hidden`), 60000)
  const film = await page(`(async () => { const f = await (await fetch(document.querySelector('#film').src)).blob(); return { type: f.type, size: f.size } })()`)
  await tap('#save-film')
  const say = await until('an answer', () => page(`!document.querySelector('#film-say').hidden && document.querySelector('#film-say').textContent`), 40000)
  shot('6-film')
  must(/Saved/.test(say), say)
  const files = sh('ls -l "/sdcard/Movies/Page Jumper/"')
  must(files.includes(String(film.size)), `made ${film.size}, but there is: ${files}`)
  adb('pull', '/sdcard/Movies/Page Jumper', out)
  return JSON.stringify(film)
})

await check('turning the phone keeps the game', async () => {
  sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1')
  await until('a wide page', () => page('innerWidth > innerHeight'))
  await wait(1500)
  must((await on()) === 'play', 'the game was lost')
  must(!(await page('!!document.fullscreenElement')), 'the film took over the screen')
  await tap('#replay')
  await wait(3000)
  shot('7-wide')
  await place('#jump')
  must(await page(`document.querySelector('#won').hidden`), 'the card is still in the way')
  sh('settings put system user_rotation 0')
  await until('a tall page', () => page('innerWidth < innerHeight'))
})

await check('the back button goes back, then steps aside without losing the drawing', async () => {
  sh('input keyevent 4')
  await screen('review')
  sh('input keyevent 4')
  await until('out of the app', () => !focus().includes(APP))
  sh(`am start -W -n ${APP}/.MainActivity`)
  await until('back in the app', () => focus().includes(APP))
  await screen('review')
})

await check('comes back if Android stops the page', async () => {
  const app = sh(`pidof ${APP}`)
  try { adb('root') } catch { /* already */ }
  await wait(3000)
  adb('wait-for-device')
  const pid = sh("ps -A -o PID,NAME | grep webview:sandboxed | awk '{print $1}'")
  must(pid, 'found no page process')
  sh(`kill -9 ${pid.split('\n').join(' ')}`)
  await wait(3000)
  await screen('home', 40000)
  must(sh(`pidof ${APP}`) === app, 'the app itself was closed')
  shot('8-after-stop')
})

const log = adb('logcat', '-d').toString()
writeFileSync(`${out}log.txt`, log)
await check('nothing went wrong in the log', async () => {
  const wrong = log.split('\n').filter((l) => /AndroidRuntime.*FATAL|E Capacitor|Capacitor\/Console.*(Uncaught|Error)/.test(l))
  must(!wrong.length, wrong.slice(0, 5).join(' | '))
})
process.exit(bad ? 1 : 0)
