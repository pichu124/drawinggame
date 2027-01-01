// Plays the real page in a real browser: photo in, game out.
import { mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const { chromium, devices } = createRequire('/')('playwright')
const out = new URL('./out/', import.meta.url).pathname
rmSync(out, { recursive: true, force: true }) // old pictures only confuse
mkdirSync(out, { recursive: true })

const server = await createServer({ server: { port: 5199, host: '127.0.0.1' }, logLevel: 'error' })
await server.listen()
const url = 'http://127.0.0.1:5199/'
const browser = await chromium.launch()

/** Make a photo of a made-up drawing, as JPEG bytes, using the page's own code. */
async function makePhoto(page, what) {
  const b64 = await page.evaluate(async (what) => {
    const d = await import('/src/synth/drawing.ts')
    const p = await import('/src/synth/photo.ts')
    const { toCanvas } = await import('/src/ui/canvas.ts')
    let img
    if (what === 'table') {
      img = { w: 640, h: 480, data: new Uint8ClampedArray(640 * 480 * 4) }
      for (let i = 0; i < 640 * 480; i++) {
        const v = 90 + 60 * Math.sin((i % 640) / 9) * Math.cos(i / 640 / 11)
        img.data.set([v, v * 0.7, v * 0.5, 255], i * 4)
      }
    } else {
      let drawing = d.randomDrawing(3)
      if (['easy', 'spikes', 'no frame', 'grown', 'second', 'bare'].includes(what)) {
        const line = (role, pts, width = 13) => ({ color: d.CLASSIC[role], width, pts: pts.map(([x, y]) => ({ x, y })) })
        const strokes = [line('black', [[10, 780], [1190, 780]])]
        strokes.push(what === 'bare' ? line('green', [[600, 700], [600, 701]], 50) : line('blue', [[900, 730]], 50))
        const frameless = ['no frame', 'second', 'bare'].includes(what)
        if (what !== 'second' && what !== 'bare') strokes.push(what === 'no frame' ? line('red', [[140, 100], [140, 200]], 50) : line('red', [[140, 100], [140, 190]], 50))
        if (!frameless) strokes.push(line('black', [[40, 40], [240, 40], [240, 250], [40, 250], [40, 40]], 9))
        if (what === 'grown') // every mission at once
          strokes.push(line('red', [[600, 750], [600, 760]], 40), line('red', [[1080, 330], [1080, 345]], 50), line('green', [[330, 765], [400, 765]], 30), line('blue', [[620, 200], [620, 205]], 50), line('blue', [[760, 200], [760, 205]], 50), line('black', [[500, 420], [800, 420]]))
        if (what === 'spikes') strokes.push(line('red', [[600, 750], [660, 750]], 40))
        drawing = { w: 1200, h: 849, strokes, truth: [], frame: {} }
      }
      img = p.photograph(drawing, p.randomShot(4, p.YELLOW_LAMP))
    }
    return toCanvas(img).toDataURL('image/jpeg', 0.85).split(',')[1]
  }, what)
  return { name: `${what}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }
}

// node e2e/play.mjs lessons,film  runs only the flows with one of these words in their name
const only = (process.argv[2] ?? '').split(',')
let failed = 0
// More at once than this and the games run in slow motion, so timings mean nothing.
let free = 3
const waiting = []
async function check(name, device, fn) {
  if (!only.some((word) => name.includes(word))) return
  if (free > 0) free--
  else await new Promise((r) => waiting.push(r))
  await run(name, device, fn)
  if (waiting.length) waiting.shift()()
  else free++
}

/** Stands in for the Android app: no browser voice, and a phone to ask instead. */
function pretendPhone() {
  Object.defineProperty(window, 'speechSynthesis', { value: undefined })
  const log = (window.phoneLog = { said: [], hushed: 0, forgot: 0, bytes: [], pieces: 0, kept: null })
  window.Capacitor = { Plugins: { Phone: {
    voice: async () => ({ ready: !!window.phoneReady }),
    speak: async ({ text }) => void log.said.push(text),
    hush: async () => void log.hushed++,
    forgetPhoto: async () => void log.forgot++,
    update: async () => ({ version: '0.3', ready: !!window.phoneNewer, failed: !!window.phoneRefused }),
    installUpdate: async () => void (log.installed = true),
    film: async ({ data, first }) => {
      if (first) log.bytes = []
      log.pieces++
      for (const c of atob(data)) log.bytes.push(c.charCodeAt(0))
    },
    keepFilm: async (file) => {
      if (window.phoneFull) throw new Error('full')
      log.kept = file
    },
  } } }
}

async function run(name, { phone, ...device }, fn) {
  const context = await browser.newContext(device)
  if (phone) await context.addInitScript(pretendPhone)
  const page = await context.newPage()
  const problems = []
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('request', (r) => /^(https?|wss?):/.test(r.url()) && !r.url().includes('127.0.0.1') && problems.push(`outside request: ${r.url()}`))
  const must = (ok, what) => { if (!ok) throw new Error(what) }
  const shot = (n) => page.screenshot({ path: `${out}${n}.png` })
  try {
    await page.goto(url)
    await fn({ page, must, shot })
    must(!problems.length, problems.join('\n'))
    console.log('ok  ', name)
  } catch (e) {
    failed++
    await shot(`FAILED-${name.replaceAll(' ', '-')}`)
    console.log('FAIL', name, '\n    ', String(e.message).split('\n').slice(0, 6).join('\n     '), problems.join('\n     '))
  }
  await context.close()
}

const phone = devices['Pixel 7']
const wide = devices['Pixel 7 landscape']
const desk = { viewport: { width: 1280, height: 800 } }
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
const fits = (page, sel) => page.locator(sel).evaluate((el) => {
  const r = el.getBoundingClientRect()
  return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1
})

await Promise.all([
  check('learn to play: four lessons, then on to drawing', phone, async ({ page, must, shot }) => {
    const x = () => page.evaluate(() => window.running.peek().x)
    const lesson = async (n) => {
      await page.waitForFunction((n) => document.querySelector('#score').textContent === `Lesson ${n} of 4`, n, { timeout: 15000 })
      await page.waitForFunction(() => window.running?.peek()?.status === 'play')
      await page.waitForTimeout(900)
      await shot(`lesson-${n}`)
      must(await fits(page, '#coach'), 'the words are off the screen')
      must(await page.locator('#coach').evaluate((el) => { const r = el.getBoundingClientRect(); const s = document.querySelector('#stage').getBoundingClientRect(); return (r.bottom - s.top) / s.height < 0.27 }), 'the words cover the arrow')
    }
    const hinted = () => page.locator('.key.hint').evaluateAll((k) => k.map((e) => e.id).join())
    await page.click('#learn')
    await lesson(1)
    must(/walk to the star/.test(await page.textContent('#coach')), await page.textContent('#coach'))
    must((await hinted()) === 'right', `glowing: ${await hinted()}`)
    const right = await page.locator('#right').boundingBox()
    await page.mouse.move(right.x + 20, right.y + 20)
    await page.mouse.down()
    must((await hinted()) === '', 'the button should stop glowing once used')
    await page.waitForFunction(() => window.running.peek().status === 'won', null, { timeout: 9000 })
    await page.mouse.up()
    await lesson(2)
    must((await hinted()) === 'right,jump', `glowing: ${await hinted()}`)
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().x > 420)
    await page.keyboard.down('Space')
    await page.waitForFunction(() => window.running.peek().status === 'won', null, { timeout: 9000 })
    await page.keyboard.up('Space')
    await page.keyboard.up('ArrowRight')
    await lesson(3)
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().status === 'lost')
    await page.keyboard.up('ArrowRight')
    must(/Jump just before/.test(await page.textContent('#coach')), await page.textContent('#coach'))
    await shot('lesson-3-lost')
    await page.waitForFunction(() => window.running.peek().status === 'play')
    await page.waitForTimeout(700)
    const from = await x()
    must(from < 300, 'should be back at the start')
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().x > 470)
    await page.keyboard.down('Space')
    await page.waitForFunction(() => window.running.peek().status === 'won', null, { timeout: 9000 })
    await page.keyboard.up('Space')
    await page.keyboard.up('ArrowRight')
    await lesson(4)
    await page.keyboard.down('ArrowRight')
    await page.waitForSelector('#won:not([hidden])', { timeout: 20000 })
    await page.keyboard.up('ArrowRight')
    await shot('lessons-done')
    must((await page.textContent('#won-title')) === 'You can play!', await page.textContent('#won-title'))
    await page.click('#replay')
    must(await page.isVisible('#draw'), 'should go on to how to draw')
    await page.click('[data-go=home]:visible')
    must((await page.locator('.path .next').textContent()).includes('Take a photo'), 'the next step should light up')
  }),
  check('phone upright: photo to win', phone, async ({ page, must, shot }) => {
    await page.waitForTimeout(2700)
    await shot('phone-home')
    must(await noSideScroll(page), 'home scrolls sideways')
    const t = Date.now()
    await page.setInputFiles('#snap', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    console.log('     photo to review:', Date.now() - t, 'ms, including making the photo')
    await page.getByText('Red is').waitFor({ timeout: 9000 }).catch(() => {})
    await shot('phone-review')
    must(await noSideScroll(page), 'review scrolls sideways')
    await page.click('#go')
    await page.waitForTimeout(1500)
    await shot('phone-play')
    for (const s of ['#left', '#right', '#jump', '.stage', '#leave', '#again', '#score']) must(await fits(page, s), `${s} is off the screen`)
    const right = await page.locator('#right').boundingBox()
    await page.mouse.move(right.x + 20, right.y + 20)
    await page.mouse.down()
    await page.waitForSelector('#won:not([hidden])', { timeout: 15000 })
    await page.mouse.up()
    must((await page.textContent('#won-tries')) === 'You won on your first try.', 'wrong number of tries')
    await shot('phone-won')
    must(await noSideScroll(page), 'the win card scrolls sideways')
    const asked = await page.textContent('#mission-say')
    await page.click('#other-mission')
    must((await page.textContent('#mission-say')) !== asked, 'the same mission twice')
    must(/^\d+\.\d seconds\. Play again/.test(await page.textContent('#won-time')), await page.textContent('#won-time'))
    await page.click('#replay')
    await page.waitForFunction(() => document.querySelector('#score').textContent === 'Treasure 0 of 1')
    // Race: dawdle, and the pale hero gets ahead.
    must(/pale one/.test(await page.textContent('#coach')), await page.textContent('#coach'))
    await page.waitForFunction(() => { const p = window.running.peek(); return p?.ghost > p?.x + 150 }, null, { timeout: 15000 })
    await shot('phone-ghost')
    await page.mouse.move(right.x + 20, right.y + 20)
    await page.mouse.down()
    await page.waitForSelector('#won:not([hidden])', { timeout: 15000 })
    await page.mouse.up()
    must(/Your fastest is \d+\.\d seconds/.test(await page.textContent('#won-time')), await page.textContent('#won-time'))
  }),
  check('phone sideways: lose, then see it counted', wide, async ({ page, must, shot }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'spikes'))
    await page.waitForSelector('#review:not([hidden])')
    await shot('wide-review')
    await page.click('#go')
    await page.waitForTimeout(1200)
    for (const s of ['#left', '#right', '#jump', '.stage', '#leave', '#again', '#score']) must(await fits(page, s), `${s} is off the screen`)
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().status === 'lost')
    await page.keyboard.up('ArrowRight')
    await shot('wide-lost')
    await page.waitForFunction(() => window.running.peek().status === 'play')
    // Now jump over the monster.
    await page.waitForTimeout(700)
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().x > 470)
    await page.keyboard.down('Space')
    await page.waitForSelector('#won:not([hidden])', { timeout: 15000 })
    must((await page.textContent('#won-tries')) === 'It took 2 tries.', await page.textContent('#won-tries'))
  }),
  check('desktop: random page, change a colour, play', desk, async ({ page, must, shot }) => {
    await page.waitForTimeout(2700)
    await shot('desk-home')
    await page.setInputFiles('#pick', await makePhoto(page, 'random'))
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#show .blue')
    const before = await page.textContent('#caption')
    must(/^Blue is \d treasures/.test(before), before)
    await shot('desk-review')
    // Tap a treasure and make it a monster.
    const spot = await page.evaluate(async () => {
      const { randomDrawing } = await import('/src/synth/drawing.ts')
      return randomDrawing(3).truth.findLast((t) => t.role === 'blue')
    })
    const b = await page.locator('#review-art').boundingBox()
    await page.mouse.click(b.x + (spot.x / 1200) * b.width, b.y + (spot.y / 849) * b.height)
    await page.waitForSelector('#change:not([hidden])')
    await shot('desk-change')
    await page.click('#swatches .red')
    await page.click('#show .blue')
    must((await page.textContent('#caption')) !== before, 'the treasure count did not change')
    await page.click('#go')
    await page.waitForTimeout(1200)
    await shot('desk-play')
    await page.click('#leave')
    must(await page.isVisible('#review'), 'Stop should go back to the review')
  }),
  check('no hero frame: drag a box around the hero', phone, async ({ page, must, shot }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'no frame'))
    await page.waitForSelector('#review:not([hidden])')
    must(/Drag a box/.test(await page.textContent('#caption')), 'did not ask for the hero')
    const b = await page.locator('#review-art').boundingBox()
    await page.mouse.move(b.x + b.width * 0.06, b.y + b.height * 0.06)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.33, { steps: 5 })
    await page.mouse.up()
    must((await page.textContent('#caption')) === 'That’s the hero!', await page.textContent('#caption'))
    await shot('phone-hero')
  }),
  check('hand-picked hero survives Stop, and the page can be turned while picking', phone, async ({ page, must }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'no frame'))
    await page.waitForSelector('#review:not([hidden])')
    for (let i = 0; i < 4; i++) await page.click('#turn')
    must((await page.textContent('#pick-hero')) === 'Never mind', 'turning should keep asking for the hero')
    must(/Drag a box/.test(await page.textContent('#caption')), 'turning should keep the question on screen')
    const b = await page.locator('#review-art').boundingBox()
    await page.mouse.move(b.x + b.width * 0.06, b.y + b.height * 0.06)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.33, { steps: 5 })
    await page.mouse.up()
    await page.click('#go')
    await page.waitForTimeout(500)
    await page.click('#leave')
    await page.click('#show .red')
    must(/^No red/.test(await page.textContent('#caption')), 'the hero turned into a monster')
    const c = await page.locator('#review-art').boundingBox()
    await page.mouse.click(c.x + c.width * 0.5, c.y + (c.height * 780) / 849)
    must(await fits(page, '#change'), 'the colour choices are off the screen')
    await page.click('#swatches .green')
    await page.click('#show .red')
    must(/^No red/.test(await page.textContent('#caption')), 'the hero was lost after a colour change')
  }),
  check('a thumb can slide from left to right', phone, async ({ page, must }) => {
    await page.click('#sample')
    await page.waitForSelector('#play:not([hidden])')
    await page.waitForTimeout(1500)
    const l = await page.locator('#left').boundingBox()
    const r = await page.locator('#right').boundingBox()
    await page.mouse.move(l.x + 20, l.y + 20)
    await page.mouse.down()
    await page.waitForTimeout(150)
    await page.mouse.move(r.x + 30, r.y + 20, { steps: 4 })
    await page.waitForTimeout(300)
    const x = (await page.evaluate(() => window.running.peek())).x
    await page.waitForFunction((x) => window.running.peek().x > x + 40, x, { timeout: 5000 })
    await page.mouse.up()
    must(!(await page.locator('.key.down').count()), 'a button is stuck down')
  }),
  check('a mission: draw more on the same page, and it is seen', phone, async ({ page, must, shot }) => {
    const win = async () => {
      await page.click('#go')
      await page.waitForTimeout(600)
      await page.keyboard.down('ArrowRight')
      await page.waitForSelector('#won:not([hidden])', { timeout: 15000 })
      await page.keyboard.up('ArrowRight')
    }
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    await win()
    await page.setInputFiles('#snap-more', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    must(/can’t see anything new/.test(await page.textContent('#caption')), await page.textContent('#caption'))
    await win()
    await page.setInputFiles('#snap-more', await makePhoto(page, 'grown'))
    await page.waitForSelector('#review:not([hidden])')
    must(/I can see it/.test(await page.textContent('#caption')), await page.textContent('#caption'))
    await shot('mission-seen')
  }),
  check('the drawing comes alive: wakes, looks for treasure, fears red, dances', phone, async ({ page, must, shot }) => {
    const mood = (m) => page.waitForFunction((m) => window.running?.peek()?.mood === m, m, { timeout: 20000 })
    await page.setInputFiles('#pick', await makePhoto(page, 'spikes'))
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#go')
    await mood('waking')
    await shot('alive-waking')
    await mood('looking')
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().x > 330)
    await page.keyboard.up('ArrowRight')
    // Small steps, so a slow computer cannot run into the spikes.
    for (let i = 0; i < 40 && (await page.evaluate(() => window.running.peek().mood)) !== 'scared'; i++) {
      await page.keyboard.press('ArrowRight', { delay: 40 })
      await page.waitForTimeout(120)
    }
    await mood('scared')
    await shot('alive-scared')
    await page.keyboard.down('ArrowRight')
    await page.keyboard.down('Space')
    await mood('dancing')
    await page.waitForTimeout(900)
    must(await page.isHidden('#won'), 'the message should let the page dance first')
    await shot('alive-dancing')
    await page.keyboard.up('ArrowRight')
    await page.keyboard.up('Space')
  }),
  check('two players: tap a monster and it hops', wide, async ({ page, must, shot }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#two')
    must(/need a red monster/.test(await page.textContent('#caption')), await page.textContent('#caption'))
    await page.click('#turn') // any other screen state is fine, we only need a new photo
    await page.click('#review [data-go=home]')
    await page.setInputFiles('#pick', await makePhoto(page, 'grown'))
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#two')
    await page.waitForFunction(() => window.running?.peek()?.mood === 'looking')
    await shot('two-players')
    const m = await page.evaluate(() => window.running.peek().monsters.sort((a, b) => b.y - a.y)[0])
    const b = await page.locator('#stage').boundingBox()
    await page.mouse.click(b.x + (m.x / 1200) * b.width, b.y + (m.y / 849) * b.height)
    await page.waitForFunction((y) => window.running.peek().monsters.every((k) => k.y < y - 60), m.y, { timeout: 3000 })
    await shot('two-hop')
    // Alone, the same tap does nothing.
    await page.click('#leave')
    await page.click('#go')
    await page.waitForFunction(() => window.running?.peek()?.mood === 'looking')
    const c = await page.evaluate(() => window.running.peek().monsters.sort((a, b) => b.y - a.y)[0])
    await page.mouse.click(b.x + (c.x / 1200) * b.width, b.y + (c.y / 849) * b.height)
    await page.waitForTimeout(350)
    must(Math.abs((await page.evaluate(() => window.running.peek().monsters.sort((a, b) => b.y - a.y)[0].y)) - c.y) < 20, 'hopped with only one player')
  }),
  check('two pages make one adventure', phone, async ({ page, must, shot }) => {
    const review = () => page.waitForSelector('#review:not([hidden])')
    const says = () => page.textContent('#caption')
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await review()
    must(await page.isHidden('#pages'), 'no page list for one page')
    await page.setInputFiles('#snap-page', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') })
    await page.waitForFunction(() => /can’t open/.test(document.querySelector('#caption').textContent))
    await page.setInputFiles('#snap-page', await makePhoto(page, 'second'))
    await page.waitForFunction(() => document.querySelectorAll('#pages button').length === 2)
    await review()
    must(/walks in from page 1/.test(await says()), await says())
    await shot('book-review')
    must(await noSideScroll(page), 'review scrolls sideways')
    await page.click('#pages button:first-child')
    must((await says()) === 'This is page 1.', await says())
    await page.click('#go')
    await page.waitForTimeout(600)
    must((await page.textContent('#score')) === 'Page 1 of 2. Treasure 0 of 1', await page.textContent('#score'))
    for (const s of ['#left', '#right', '#jump', '.stage', '#score']) must(await fits(page, s), `${s} is off the screen`)
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => /Run to the next page/.test(document.querySelector('#coach').textContent), null, { timeout: 12000 })
    await shot('book-open')
    await page.waitForFunction(() => /^Page 2 of 2/.test(document.querySelector('#score').textContent), null, { timeout: 12000 })
    await page.waitForTimeout(700)
    await shot('book-second')
    await page.waitForSelector('#won:not([hidden])', { timeout: 15000 })
    await page.keyboard.up('ArrowRight')
    must(/^Page 1: /.test(await page.textContent('#mission-say')), await page.textContent('#mission-say'))
    await page.click('#replay')
    await page.waitForFunction(() => /^Page 1 of 2/.test(document.querySelector('#score').textContent))
    await page.click('#leave')
    await page.click('#drop-page')
    must(await page.isHidden('#pages'), 'one page should be left')
    must(await page.isVisible('#new-photo'), 'New photo should be back')
  }),
  check('in the Android app: voice, camera file, film and back button', { ...wide, phone: true }, async ({ page, must, shot }) => {
    const log = () => page.evaluate(() => ({ ...window.phoneLog, bytes: window.phoneLog.bytes.length }))
    const back = () => page.evaluate(() => window.goBack())
    const on = () => page.evaluate(() => document.querySelector('.screen:not([hidden])').id)
    must(await page.evaluate(() => document.documentElement.classList.contains('no-voice')), 'voice buttons without a voice')
    await page.evaluate(() => { window.phoneReady = true; window.dispatchEvent(new Event('phonevoice')) })
    await page.waitForFunction(() => !document.documentElement.classList.contains('no-voice'))
    must(!(await back()), 'the first page has nowhere to go back to')
    const renew = () => page.evaluate(() => window.nothingToLose())
    must((await page.isHidden('#update')) && /^Version 0\.3\./.test(await page.textContent('#version')), 'an update out of nowhere')
    await page.evaluate(() => { window.phoneNewer = true; window.dispatchEvent(new Event('phoneupdate')) })
    await page.waitForSelector('#update:not([hidden])')
    await shot('update')
    // Only somebody who can do the sum gets further.
    await page.click('#update-go')
    must(!(await log()).installed && /grown-up/.test(await page.textContent('#update-say')), 'a child could start the update')
    const [a, b] = (await page.textContent('#update-ask')).split(' × ')
    await page.fill('#update-answer', String(a * b))
    await page.click('#update-go')
    must((await log()).installed && /open it again/.test(await page.textContent('#update-say')), 'the update button did nothing')
    await page.evaluate(() => { window.phoneRefused = true; window.dispatchEvent(new Event('phoneupdate')) })
    await page.waitForFunction(() => /could not/.test(document.querySelector('#update-say').textContent))
    must(await renew(), 'the first page has nothing to lose')
    await page.evaluate(() => document.querySelector('#snap').dispatchEvent(new Event('click')))
    must(!(await renew()), 'it would close while the camera is open')
    await page.evaluate(() => document.querySelector('#snap').dispatchEvent(new Event('cancel')))
    must(await renew(), 'it waits for ever after the camera was left')
    await page.click('#how')
    must((await log()).said.length > 0, 'nothing was read aloud')
    must((await back()) && (await on()) === 'home', 'back from how to draw')
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    must((await log()).forgot === 1, 'the camera file was left behind')
    must(!(await back()) && (await on()) === 'review', 'a stray swipe threw the drawing away')
    must(!(await renew()), 'it would close with a drawing open')
    await page.click('[data-go=home]:visible')
    must(!(await renew()), 'it would close with a drawing put by')
    await page.click('#how')
    must((await back()) && (await on()) === 'review', 'back from how to draw should be the drawing')
    await page.evaluate(() => (location.hash = '#test-log'))
    await page.waitForSelector('#test-log:not([hidden])')
    must((await back()) && (await on()) === 'home' && (await page.evaluate(() => location.hash)) === '', 'the link to the log would do nothing next time')
    await page.click('#home .my-pages')
    await page.click('#go')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    must((await back()) && (await on()) === 'review', 'back from the game')
    await page.click('#go')
    await page.waitForTimeout(400)
    await page.keyboard.down('ArrowRight')
    await page.waitForSelector('#won:not([hidden])', { timeout: 20000 })
    await page.keyboard.up('ArrowRight')
    await page.click('#make-film')
    await page.waitForSelector('#film:not([hidden])', { timeout: 40000 })
    await page.click('#save-film')
    await page.waitForFunction(() => window.phoneLog.kept)
    must(/^page-jumper\.(mp4|webm)$/.test((await log()).kept.name) && /^video\//.test((await log()).kept.type), JSON.stringify((await log()).kept))
    const same = await page.evaluate(async () => {
      const film = new Uint8Array(await (await fetch(document.querySelector('#film').src)).arrayBuffer())
      return { size: film.length, same: film.length === window.phoneLog.bytes.length && film.every((b, i) => b === window.phoneLog.bytes[i]) }
    })
    must(same.same && same.size > 10000, `the film changed on the way: ${JSON.stringify(same)}`)
    must(/Saved/.test(await page.textContent('#film-say')), await page.textContent('#film-say'))
    await page.evaluate(() => (window.phoneFull = true))
    await page.click('#save-film')
    await page.waitForFunction(() => /could not/.test(document.querySelector('#film-say').textContent))
  }),
  check('a film of the winning run, two pages long, can be saved', desk, async ({ page, must, shot }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    await page.setInputFiles('#snap-page', await makePhoto(page, 'second'))
    await page.waitForFunction(() => document.querySelectorAll('#pages button').length === 2)
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#go')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    await page.keyboard.down('ArrowRight')
    await page.waitForSelector('#won:not([hidden])', { timeout: 30000 })
    await page.keyboard.up('ArrowRight')
    await page.click('#make-film')
    await page.waitForFunction(() => window.running?.peek()?.x > 500, null, { timeout: 12000 })
    await shot('film-making')
    await page.waitForSelector('#film:not([hidden])', { timeout: 40000 })
    await page.waitForTimeout(1500)
    await shot('film-card')
    must(!(await page.evaluate(() => document.querySelector('#film').controls)), 'with controls, turning a phone fills the screen with the film')
    const about = await page.evaluate(async () => {
      const v = document.querySelector('#film')
      await new Promise((r) => (v.readyState ? r() : (v.onloadedmetadata = r)))
      const c = document.createElement('canvas')
      c.width = v.videoWidth
      c.height = v.videoHeight
      const g = c.getContext('2d')
      g.drawImage(v, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height - 90).data
      let white = 0
      let ink = 0
      for (let i = 0; i < d.length; i += 4) d[i] > 235 && d[i + 2] > 235 ? white++ : d[i] < 90 && d[i + 2] < 90 && ink++
      return { w: c.width, h: c.height, white: white / (d.length / 4), ink }
    })
    must(about.w === 1080 && about.white > 0.7 && about.ink > 500, JSON.stringify(about))
    await page.waitForFunction(() => document.querySelector('#film').ended, null, { timeout: 30000 })
    await page.click('#film')
    await page.waitForFunction(() => !document.querySelector('#film').paused)
    await page.click('#film')
    await page.waitForFunction(() => document.querySelector('#film').paused)
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save-film')])
    must(/^page-jumper\.(mp4|webm)$/.test(file.suggestedFilename()), file.suggestedFilename())
    await file.saveAs(`${out}film${file.suggestedFilename().slice(11)}`)
    await page.click('#replay')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    must(await page.isVisible('#right'), 'the buttons did not come back')
    // Stop in the middle of making a film.
    await page.keyboard.down('ArrowRight')
    await page.waitForSelector('#won:not([hidden])', { timeout: 30000 })
    await page.keyboard.up('ArrowRight')
    await page.click('#make-film')
    await page.waitForTimeout(800)
    await page.click('#leave')
    await page.click('#go')
    await page.waitForTimeout(800)
    must(await page.isVisible('#right'), 'still filming after Stop')
  }),
  check('a small phone on its side: a book fits, films hush, corrections stay', { ...wide, viewport: { width: 640, height: 340 } }, async ({ page, must, shot }) => {
    const review = () => page.waitForSelector('#review:not([hidden])')
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await review()
    // Win it alone twice over, so there is a fastest run for the page as it was.
    await page.click('#go')
    await page.keyboard.down('ArrowRight')
    await page.waitForSelector('#won:not([hidden])', { timeout: 20000 })
    await page.keyboard.up('ArrowRight')
    // A film is hushed by leaving.
    await page.click('#make-film')
    await page.waitForSelector('#film:not([hidden])', { timeout: 40000 })
    await page.setInputFiles('#snap-more', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') })
    await review()
    must(await page.evaluate(() => document.querySelector('#film').paused), 'the film plays on')
    must(await page.isHidden('#fix-corners'), 'no photo, so no corners to fix')
    await page.setInputFiles('#snap-page', await makePhoto(page, 'bare'))
    await page.waitForFunction(() => document.querySelectorAll('#pages button').length === 2)
    await review()
    await page.click('#show .blue')
    must(/right side/.test(await page.textContent('#caption')), await page.textContent('#caption'))
    // A correction survives a look at the corners.
    await page.locator('#review-art').scrollIntoViewIfNeeded()
    const c = await page.locator('#review-art').boundingBox()
    await page.mouse.click(c.x + c.width * 0.5, c.y + (c.height * 700) / 849)
    await page.click('#swatches .blue')
    await page.click('#fix-corners')
    await page.click('#corners-back')
    await page.click('#show .blue')
    must(/1 treasure/.test(await page.textContent('#caption')), await page.textContent('#caption'))
    await page.click('#go')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    must((await page.evaluate(() => window.running.peek().ghost)) === null, 'a ghost from when the page ended elsewhere')
    for (const s of ['#left', '#right', '#jump', '.stage', '#score', '#leave']) must(await fits(page, s), `${s} is off the screen`)
    await shot('small-book')
  }),
  check('winning, then quickly starting again, shows no old message', phone, async ({ page, must }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#go')
    await page.waitForTimeout(1200)
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => window.running.peek().status === 'won', null, { timeout: 15000 })
    await page.evaluate(() => { document.querySelector('#leave').click(); document.querySelector('#go').click() })
    await page.keyboard.up('ArrowRight')
    await page.waitForTimeout(2600)
    must(await page.isHidden('#won'), 'the old message covers the new game')
    must((await page.locator('#stage canvas').count()) === 1, 'more than one game is running')
  }),
  check('no paper in the photo: ask for the corners', phone, async ({ page, must, shot }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'table'))
    await page.waitForSelector('#corners:not([hidden])')
    await shot('phone-corners')
    must((await page.locator('.dot').count()) === 4, 'expected four corner dots')
    await page.click('#corners-ok')
    await page.waitForSelector('#review:not([hidden])')
  }),
  check('no tap loses a drawing', phone, async ({ page, must, shot }) => {
    const review = () => page.waitForSelector('#review:not([hidden])')
    const says = () => page.textContent('#caption')
    const blue = async () => (await page.click('#show .blue'), says())
    must(await page.isHidden('#home .my-pages'), 'there is nothing to go back to yet')
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await review()
    const easy = await blue()
    await page.click('#review [data-go=home]')
    await shot('home-with-drawing')
    await page.click('#how')
    await page.click('#draw .my-pages')
    await review()
    await page.click('#fix-corners')
    must(/four dots/.test(await page.textContent('#corners-say')), await page.textContent('#corners-say'))
    await page.click('#corners-back')
    await review()
    await page.setInputFiles('#snap-new', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') })
    await page.waitForFunction(() => /can’t open/.test(document.querySelector('#caption').textContent))
    must((await blue()) === easy, 'a bad photo took the drawing away')
    await page.setInputFiles('#snap-new', await makePhoto(page, 'grown'))
    await page.waitForSelector('#other-book:not([hidden])')
    const grown = await blue()
    must(grown !== easy, 'the new photo should be open')
    await page.click('#other-book')
    must(/old drawing/.test(await says()) && (await blue()) === easy, 'the old drawing is not back')
    await page.click('#other-book')
    must((await blue()) === grown, 'the new drawing is not back')
  }),
  check('a wrong colour: only a real tap opens it, and it can be put back', phone, async ({ page, must, shot }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    const says = () => page.textContent('#caption')
    const art = page.locator('#review-art')
    const b = await art.boundingBox()
    const spot = { clientX: b.x + b.width * 0.75, clientY: b.y + (b.height * 730) / 849, pointerId: 1, isPrimary: true, bubbles: true }
    // A finger that goes on to scroll: the browser takes it over.
    await art.dispatchEvent('pointerdown', spot)
    await art.dispatchEvent('pointercancel', spot)
    must(await page.isHidden('#change'), 'scrolling opened the colours')
    await page.touchscreen.tap(spot.clientX, spot.clientY)
    await page.waitForSelector('#change:not([hidden])')
    await page.click('#swatches .red')
    await page.click('#show .blue')
    must(/No blue/.test(await says()), await says())
    await shot('put-it-back')
    await page.click('#undo')
    await page.click('#show .blue')
    must(/1 treasure/.test(await says()) && (await page.isHidden('#undo')), await says())
    // And without any finger at all.
    await art.focus()
    await page.keyboard.press('ArrowRight')
    must(/Blue, 1 of 1/.test(await says()), await says())
    await page.keyboard.press('Enter')
    await page.waitForSelector('#change:not([hidden])')
    await page.keyboard.press('Enter')
    must(await page.isHidden('#change'), 'Enter should choose a colour')
    // Stopping in the middle of choosing the hero.
    await page.click('#pick-hero')
    await page.setInputFiles('#snap-page', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') })
    await page.waitForFunction(() => /can’t open/.test(document.querySelector('#caption').textContent))
    await page.touchscreen.tap(spot.clientX, spot.clientY)
    await page.waitForSelector('#change:not([hidden])')
  }),
  check('a page without treasure is won at its right side', phone, async ({ page, must }) => {
    await page.setInputFiles('#pick', await makePhoto(page, 'bare'))
    await page.waitForSelector('#review:not([hidden])')
    const b = await page.locator('#review-art').boundingBox()
    // Without a hero's box a person has to show it: here, an empty corner will not do but the spring will.
    await page.mouse.move(b.x + b.width * 0.44, b.y + (b.height * 660) / 849)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.56, b.y + (b.height * 738) / 849, { steps: 5 })
    await page.mouse.up()
    must(/hero/.test(await page.textContent('#caption')), await page.textContent('#caption'))
    await page.click('#go')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    await page.keyboard.down('ArrowRight')
    await page.waitForSelector('#won:not([hidden])', { timeout: 20000 })
    await page.keyboard.up('ArrowRight')
  }),
  check('the card after a win: no hasty taps, one film at a time', { ...phone, permissions: [] }, async ({ page, must, shot }) => {
    await page.addInitScript(() => {
      navigator.canShare = () => true
      navigator.share = async ({ files }) => void (window.shared = files[0].size)
    })
    await page.reload()
    await page.setInputFiles('#pick', await makePhoto(page, 'easy'))
    await page.waitForSelector('#review:not([hidden])')
    await page.click('#go')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    await page.evaluate(() => (window.graphics = document.querySelector('#stage canvas').getContext('webgl')))
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => {
      if (document.querySelector('#won').hidden) return false
      const r = document.querySelector('#replay').getBoundingClientRect()
      window.hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id
      return true
    }, null, { timeout: 20000, polling: 20 })
    await page.keyboard.up('ArrowRight')
    must((await page.evaluate(() => window.hit)) !== 'replay', 'a thumb still tapping would start again')
    must(await page.evaluate(() => document.querySelector('#leave').inert || !!document.querySelector('#leave').closest('[inert]')), 'the game behind the card can be reached')
    must(!/monster/.test(await page.textContent('#mission-say')) || (await page.textContent('#won-tries')).length > 0, 'no tries')
    await page.click('#make-film')
    await page.waitForSelector('#film:not([hidden])', { timeout: 40000 })
    await page.waitForFunction(() => document.querySelector('#film').videoWidth > 0)
    await page.waitForTimeout(300)
    must(await fits(page, '#save-film'), 'the button to save the film is off the screen')
    await shot('film-card')
    let got = 0
    page.on('download', () => got++)
    await page.evaluate(() => { document.querySelector('#save-film').click(); document.querySelector('#save-film').click() })
    await page.waitForTimeout(1500)
    must(got === 1, `${got} films came from two taps`)
    await page.click('#share-film')
    await page.waitForFunction(() => window.shared > 1000 && /Shared/.test(document.querySelector('#film-say').textContent))
    await page.click('#replay')
    await page.waitForFunction(() => window.running?.peek()?.status === 'play')
    await page.click('#leave')
    await page.waitForFunction(() => window.graphics.isContextLost())
  }),
  check('a file that is not a picture', phone, async ({ page, must }) => {
    await page.setInputFiles('#pick', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') })
    await page.waitForSelector('#home-error:not([hidden])')
    must(await page.isVisible('#home'), 'should be back on the first page')
  }),
  check('test log: read photos, judge, copy', desk, async ({ page, must, shot }) => {
    const files = [await makePhoto(page, 'easy'), await makePhoto(page, 'random'), await makePhoto(page, 'table')]
    await page.goto(`${url}#test-log`)
    await page.reload()
    await page.setInputFiles('#batch', files)
    await page.waitForFunction(() => /3 playable/.test(document.querySelector('#tally').textContent), null, { timeout: 30000 })
    await page.locator('select[aria-label^="Playable"]').first().selectOption('yes')
    must((await page.textContent('#tally')).startsWith('1 of 3'), await page.textContent('#tally'))
    await shot('log')
    await page.getByRole('button', { name: 'Play' }).first().dblclick()
    await page.waitForSelector('#play:not([hidden])')
    await page.waitForTimeout(2500)
    must((await page.locator('#stage canvas').count()) === 1, 'a double click started two games')
    await page.click('#leave')
    must((await page.locator('.row').count()) === 3, 'the log should still be there after playing')
  }),
  ...[['phone', phone], ['wide', wide], ['desk', desk]].map(([name, device]) =>
    check(`how to draw on ${name}: every step, an idea, then a photo`, device, async ({ page, must, shot }) => {
      await page.click('#how')
      for (let n = 1; n <= 6; n++) {
        must((await page.textContent('#draw-count')) === `Step ${n} of 6`, await page.textContent('#draw-count'))
        must(await fits(page, '#draw-next'), `Next is off the screen at step ${n}`)
        must(await fits(page, '#draw-caption'), `the words are off the screen at step ${n}`)
        if (n === 4) {
          await page.waitForTimeout(1500)
          await shot(`draw-${name}`)
          await page.click('#draw-back')
          await page.click('#draw-next')
        }
        await page.click('#draw-next')
      }
      must(await page.isVisible('#draw-photo'), 'the last step should offer the camera')
      await page.click('#idea')
      if (name !== 'phone') must(await fits(page, '#draw-art'), 'the idea pushed the page off the screen')
      const first = await page.textContent('#idea-card')
      await shot(`idea-${name}`)
      await page.click('#idea')
      must((await page.textContent('#idea-card')) !== first, 'the same idea twice')
      must(await noSideScroll(page), 'scrolls sideways')
      await page.setInputFiles('#snap2', await makePhoto(page, 'easy'))
      await page.waitForSelector('#review:not([hidden])')
    }),
  ),
  check('lines are read aloud by a voice on the device, and only with sound on', phone, async ({ page, must }) => {
    const pretend = (voices) => page.addInitScript((voices) => {
      window.said = []
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, speak: (u) => window.said.push(u.text), cancel() {}, addEventListener() {} } })
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    }, voices)
    await pretend([{ name: 'cloud', lang: 'en-US', localService: false }, { name: 'here', lang: 'en-GB', localService: true }])
    await page.reload()
    await page.click('#how')
    must((await page.evaluate(() => window.said.join())).startsWith('Take the black pen'), 'did not read the first step')
    must(await page.isVisible('#draw-say'), 'no way to hear it again')
    await page.click('.sound:visible')
    const n = await page.evaluate(() => window.said.length)
    await page.click('#draw-next')
    must((await page.evaluate(() => window.said.length)) === n, 'spoke with the sound off')
    await pretend([{ name: 'cloud', lang: 'en-US', localService: false }])
    await page.reload()
    await page.click('#how')
    must((await page.evaluate(() => window.said.length)) === 0, 'used a voice that sends the words away')
    must(await page.isHidden('#draw-say'), 'offers to speak without a voice')
  }),
  check('coaching on a page of your own, and an arrow to the treasure', wide, async ({ page, must, shot }) => {
    await page.click('#sample')
    await page.waitForSelector('#play:not([hidden])')
    must((await page.textContent('#coach')) === 'Hold an arrow to walk.', await page.textContent('#coach'))
    await page.waitForTimeout(1200)
    await shot('coach-walk')
    await page.keyboard.press('ArrowRight', { delay: 120 })
    await page.waitForFunction(() => /to jump/.test(document.querySelector('#coach').textContent))
    await page.keyboard.press('Space', { delay: 120 })
    await page.waitForFunction(() => /blue treasure/.test(document.querySelector('#coach').textContent))
    await page.waitForSelector('#coach', { state: 'hidden', timeout: 9000 })
    await page.click('#leave')
    await page.click('#sample')
    await page.waitForSelector('#play:not([hidden])')
    must(/blue treasure/.test(await page.textContent('#coach')), 'told the same child twice')
  }),
  check('sample drawing starts from the first page', wide, async ({ page, must, shot }) => {
    await page.click('#sample')
    await page.waitForSelector('#play:not([hidden])')
    await page.waitForTimeout(1600)
    await shot('wide-sample')
    must((await page.textContent('#score')) === 'Treasure 0 of 3', await page.textContent('#score'))
  }),
])
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
