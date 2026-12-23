// Lets the app renew itself on an emulator: 3 to 4 with a person saying yes, then 4 to 5 by itself.
// Needs e2e/out/update/{3,4,5}.apk, built as .github/workflows/android.yml does it.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { APP, adb, bad, check, focus, here, must, out, page, pickPhoto, said, screen, sh, shot, tap, until, wait } from './device.mjs'

const apk = (n) => `${here}out/update/${n}.apk`
let newest = 4
let damaged = false
createServer((ask, answer) => {
  console.log('asked for', ask.url)
  if (ask.url === '/update.json') {
    const sha256 = damaged ? '0'.repeat(64) : createHash('sha256').update(readFileSync(apk(newest))).digest('hex')
    answer.end(JSON.stringify({ code: newest, name: `0.${newest}`, apk: `http://10.0.2.2:8123/${newest}.apk`, sha256 }))
  } else answer.end(readFileSync(apk(ask.url.slice(1, 2))))
}).listen(8123)

const version = () => +(sh(`dumpsys package ${APP}`).match(/versionCode=(\d+)/)?.[1] ?? 0)
const open = async () => {
  sh(`am start -W -n ${APP}/.MainActivity`)
  await screen('home', 60000)
}
const close = () => sh(`am force-stop ${APP}`)
const heard = (what) => until(what, () => sh('logcat -d -s Updater:*').includes(what), 60000)

sh(`pm uninstall ${APP}; settings put secure immersive_mode_confirmations confirmed; logcat -c`)
adb('install', apk(3))

await check('a damaged download is thrown away', async () => {
  damaged = true
  await open()
  await heard('the download was damaged')
  must(await page(`document.querySelector('#update').hidden`), 'it was offered all the same')
  damaged = false
  close()
})

await check('a new version is offered, and put in after a yes', async () => {
  await open()
  await until('the offer', () => page(`!document.querySelector('#update').hidden`), 60000)
  await wait(1000)
  shot('u1-offer')
  await tap('#update-go')
  const did = []
  let allowed = false
  await until('version 4', async () => {
    if (version() === 4) return true
    sh('uiautomator dump /sdcard/ui.xml')
    const nodes = sh('cat /sdcard/ui.xml').match(/<node[^>]*>/g) ?? []
    const theirs = nodes.filter((n) => /package="[^"]*(packageinstaller|settings)"/.test(n))
    const find = (re) => theirs.find((n) => re.test(n.match(/ text="([^"]*)"/)?.[1] ?? ''))
    const press = (n) => {
      const [x, y, X, Y] = n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number)
      did.push(n.match(/ text="([^"]*)"/)[1])
      shot(`u2-ask-${did.length}`)
      sh(`input tap ${(x + X) >> 1} ${(y + Y) >> 1}`)
    }
    const allow = find(/^Allow from this source$/)
    const yes = find(/^(Update|Install|Settings)$/)
    if (allow && !allowed) { press(allow); allowed = true }
    else if (allow) sh('input keyevent 4')
    else if (yes) press(yes)
    await wait(1200)
    return false
  }, 120000).catch((e) => { throw new Error(`${e.message}; pressed ${did.join(', ')}; on ${focus()}; ${sh('logcat -d -s Updater:*').split('\n').slice(-4).join(' / ')}`) })
  return `pressed: ${did.join(', ')}`
})

await check('it waits while there is a drawing to lose', async () => {
  newest = 5
  sh('logcat -c')
  await open()
  must((await page(`document.querySelector('#version').textContent`)) === 'Version 0.4', 'the page shows another version')
  await heard('version 5 is ready')
  must(await page(`document.querySelector('#update').hidden`), 'it asks although it can do it alone')
  await pickPhoto()
  await screen('review', 40000)
  sh('input keyevent 3')
  await wait(15000)
  must(version() === 4, 'the drawing was lost')
  sh(`am start -W -n ${APP}/.MainActivity`)
  await screen('review')
  close()
})

await check('then it renews itself, with nobody asked', async () => {
  sh('logcat -c')
  await open()
  await heard('version 5 is ready')
  sh('input keyevent 3')
  await until('version 5', () => version() === 5, 60000).catch((e) => { throw new Error(`${e.message}; ${sh('logcat -d -s Updater:*').split('\n').slice(-4).join(' / ')}`) })
  await open()
  must((await page(`document.querySelector('#version').textContent`)) === 'Version 0.5', 'the page shows another version')
  shot('u3-after')
})

writeFileSync(`${out}update.txt`, said.join('\n') + '\n')
writeFileSync(`${out}log-update.txt`, adb('logcat', '-d'))
process.exit(bad ? 1 : 0)
