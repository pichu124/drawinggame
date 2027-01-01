// Shared by phone.mjs and update.mjs: drives an app on an emulator or a phone in debugging mode.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export const APP = 'com.pagejumper.trial'
export const here = new URL('.', import.meta.url).pathname
export const out = `${here}out/phone/`
mkdirSync(out, { recursive: true })

export const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 28, timeout: 90000 })
export const sh = (cmd) => {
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
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const shot = (name) => writeFileSync(`${out}${name}.png`, adb('exec-out', 'screencap', '-p'))

/** Runs something in the app's page. */
export async function page(expression) {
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

export async function until(what, ask, ms = 30000) {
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
export const on = () => page(`document.querySelector('.screen:not([hidden])').id`)
export const screen = (id, ms) => until(`screen ${id}`, async () => (await on()) === id, ms)
export const focus = () => sh('dumpsys window | grep mCurrentFocus')
export const must = (ok, what) => { if (!ok) throw new Error(what) }

/** Where a thing is on the glass, in real pixels. */
export async function place(sel) {
  const r = await page(`(() => { const e = document.querySelector('${sel}'); const t = e.matches('input') ? e.closest('label') : e; t.scrollIntoView({ block: 'center' }); const b = t.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, dpr: devicePixelRatio, w: innerWidth, h: innerHeight, seen: b.width > 0 && b.left >= -1 && b.right <= innerWidth + 1 } })()`)
  must(r.seen, `${sel} is not on the screen: ${JSON.stringify(r)}`)
  const [, W, H] = sh('dumpsys window displays | grep -o "cur=[0-9]*x[0-9]*" | head -1').match(/cur=(\d+)x(\d+)/).map(Number)
  // Whatever Android keeps for its bars or a camera hole is above and to the left.
  const spare = { x: W - r.w * r.dpr, y: H - r.h * r.dpr }
  return { x: Math.round(r.x * r.dpr + Math.max(0, spare.x)), y: Math.round(r.y * r.dpr + Math.max(0, spare.y)) }
}
export const tap = async (sel) => { const p = await place(sel); sh(`input tap ${p.x} ${p.y}`) }

/** What the log says about an app that crashed or was stopped. */
export const ends = () => sh('logcat -d -b main,system,crash').split('\n')
  .filter((l) => /Fatal signal|Abort message|Cause: | #0[0-5] pc|FATAL|lowmemorykiller: Kill|Renderer process.*(crash|gone)/.test(l) || (l.includes(APP) && /has died|Killing|Force stopping|ANR in/.test(l)) || / Updater *:/.test(l))
  .map((l) => l.replace(/^\S+ (\S+) +\d+ +\d+ /, '$1 ').slice(0, 170))

export let bad = 0
export const said = []
const tell = (line) => {
  said.push(line)
  console.log(line)
}
export async function check(name, fn) {
  try {
    const say = await fn()
    tell(`::notice title=ok::${name}${say ? ` - ${say}` : ''}`)
  } catch (e) {
    bad++
    const where = e.stack?.match(/(phone|update)\.mjs:\d+/)?.[0] ?? ''
    tell(`::error title=FAIL::${name} - ${e.message.replace(/\n/g, ' ')} (${where}; app ${sh(`pidof ${APP}`) || 'not running'}; ${ends().slice(-12).join(' | ')})`)
    try { shot(`fail-${bad}`) } catch { /* nothing to see */ }
  }
}

/** Hands the page a made-up photo, as if it had been picked. */
export async function pickPhoto() {
  const b64 = readFileSync(`${here}easy.jpg`).toString('base64')
  await page(`(() => { const bytes = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0)); const t = new DataTransfer(); t.items.add(new File([bytes], 'e.jpg', { type: 'image/jpeg' })); const i = document.querySelector('#pick'); i.files = t.files; i.dispatchEvent(new Event('change', { bubbles: true })) })()`)
}
