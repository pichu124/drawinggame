// Plays the installed Android app on an emulator or a phone in debugging mode:
//   npm run android && node e2e/phone.mjs
import { writeFileSync } from 'node:fs'
import { APP, adb, bad, check, focus, here, must, on, out, page, pickPhoto, place, screen, sh, shot, tap, until, wait } from './device.mjs'

adb('install', '-r', process.env.APK ?? `${here}../android/app/build/outputs/apk/debug/app-debug.apk`)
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

await check('asks for nothing but updating itself, and the page is off the network', async () => {
  const asks = [...new Set(sh(`dumpsys package ${APP}`).match(/android\.permission\.\w+/g) ?? [])].map((p) => p.slice(19))
  const fine = ['INTERNET', 'ACCESS_NETWORK_STATE', 'REQUEST_INSTALL_PACKAGES', 'UPDATE_PACKAGES_WITHOUT_USER_ACTION', 'DUMP']
  must(asks.every((p) => fine.includes(p)), asks.join())
  const got = await page(`new Promise((done) => { const i = new Image(); i.onload = () => done('loaded'); i.onerror = () => done('blocked'); i.src = 'https://github.githubassets.com/favicons/favicon.png'; setTimeout(() => done('no answer'), 15000) })`)
  must(got === 'blocked', `a picture from the internet: ${got}`)
  const round = await page(`(async () => { try { return JSON.stringify(await window.Capacitor.Plugins.CapacitorHttp.get({ url: 'https://github.com/' })).slice(0, 80) } catch (e) { return 'blocked' } })()`)
  must(round === 'blocked', `a way round through the app: ${round}`)
  await page(`void (location.href = 'https://github.com/')`)
  await wait(2500)
  must(focus().includes(APP) && (await on()) === 'home', 'the page could open another address')
  return asks.join()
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

await check('a game can be opened and left again and again', async () => {
  sh(`am force-stop ${APP}; am start -W -n ${APP}/.MainActivity`)
  await screen('home', 60000)
  await pickPhoto()
  await screen('review', 40000)
  for (let i = 0; i < 12; i++) {
    await page(`document.querySelector('#go').click()`)
    await until('the game', () => page(`document.querySelector('#stage canvas')?.width > 300`))
    await wait(700)
    await page(`document.querySelector('#leave').click()`)
    await screen('review')
  }
  // Where the pixels are: a game that is over should leave next to nothing behind.
  return sh(`dumpsys meminfo ${APP} | grep -E "TOTAL PSS|GL mtrack|EGL mtrack"`).replace(/\s+/g, ' ')
})

await check('a drawing becomes a game, won by touch', async () => {
  sh(`am force-stop ${APP}; am start -W -n ${APP}/.MainActivity`)
  await screen('home', 60000)
  await pickPhoto()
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
  const say = await until('an answer', () => page(`!document.querySelector('#film-say').hidden && document.querySelector('#film-say').textContent.replace('Saving…', '')`), 40000)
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
  // Many times over, because this once failed one time in several runs.
  for (let i = 1; i <= 8; i++) {
    sh('input keyevent 4')
    await until(`out of the app, round ${i}`, () => !focus().includes(APP), 12000).catch((e) => {
      throw new Error(`${e.message}; focus: ${focus()}; said: ${sh('logcat -d -s Back:*').split('\n').slice(-3).join(' / ') || 'nothing'}; top: ${sh('dumpsys activity activities | grep -E "topResumedActivity|ResumedActivity:"').replace(/\s+/g, ' ')}`)
    })
    sh(`am start -W -n ${APP}/.MainActivity`)
    await until('back in the app', () => focus().includes(APP))
    await screen('review')
    await wait(i * 150)
  }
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
  const wrong = log.split('\n').filter((l) => /AndroidRuntime.*FATAL|Fatal signal.*(pagejumper|webview)|E Capacitor|Capacitor\/Console.*(Uncaught|Error)/.test(l))
  must(!wrong.length, wrong.slice(0, 5).join(' | '))
})
process.exit(bad ? 1 : 0)
