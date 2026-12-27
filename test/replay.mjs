// Offline cinematic regression fixture. Uses the production client and Room
// with a repeatable deal, no production endpoints or hidden debug controls.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { Room } from '../server/game.js'
import catalog from '../server/catalog.json' with { type: 'json' }
import { startServer } from './server.mjs'

const frames = process.argv.includes('--frames')
const intro = process.argv.includes('--opening')
const dir =
  (process.argv.includes('--compare') ? '.check/compare/' : '.check/') +
  (intro ? 'opening' : 'replay')
mkdirSync(dir, { recursive: true })
const server = await startServer(3217)
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const room = new Room('654321', 'web')
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const origin = 1800000000000
let socket
const send = (msg) => socket.send(JSON.stringify(msg))
let viewer = 0
const report = (ms) =>
  send({ type: 'state', state: { ...room.view(room.players[viewer]), now: origin + ms } })
const cast = ['Sam', 'Zoë', 'Lukas', 'Amara', 'Theo', 'Kenji', 'Mila', 'Nora']
const looks = [6, 3, 5, 4, 2, 7, 8, 1]
const deck =
  'Guitar Ghost Teapot Robot Dragon Umbrella Flamingo Octopus Banana Penguin Corn Pizza Rocket Cactus Toaster Cheese Mango Apple Castle Dice Crab Fish Cat Tree'.split(
    ' ',
  )
const key = (name) => Object.keys(catalog.cards).find((k) => catalog.cards[k].en === name)
const cards = ['Guitar', 'Mango', 'Ghost', 'Pizza', 'Penguin', 'Banana', 'Rocket', 'Apple']
const cuts = new Map([
  [1600, 'table'],
  [3600, 'ask'],
  [6800, 'swell'],
  [7560, 'win'],
  [14640, 'question'],
  [16720, 'tense'],
  [17360, 'burst'],
  [17720, 'miss'],
  [19120, 'down'],
])
const events = new Map([
  [480, () => send({ type: 'pose', id: room.players[4].id, yaw: 0.91, pitch: 0.05 })],
  [240, () => send({ type: 'emote', id: room.players[3].id, value: 1, at: origin + 240 })],
  [800, () => send({ type: 'reach', id: room.players[5].id, at: origin + 800 })],
  [1160, () => send({ type: 'pose', id: room.players[4].id, yaw: -0.65, pitch: -0.085 })],
  [1720, () => send({ type: 'pose', id: room.players[4].id, yaw: 0, pitch: 0 })],
  [
    2000,
    (ms) => {
      room.guess(room.active, key('Penguin'), origin + ms)
      report(ms)
    },
  ],
  [
    7000,
    (ms) => {
      room.tick(origin + ms)
      report(ms)
    },
  ],
  [
    11600,
    (ms) => {
      room.tick(origin + ms)
      report(ms)
    },
  ],
  [
    12000,
    (ms) => {
      room.guess(room.active, key('Corn'), origin + ms)
      report(ms)
    },
  ],
  [
    17000,
    (ms) => {
      room.tick(origin + ms)
      report(ms)
    },
  ],
  [
    22600,
    (ms) => {
      room.tick(origin + ms)
      report(ms)
    },
  ],
])
try {
  cast.forEach((name, i) => room.add({ name, look: looks[i] }))
  room.deal(origin - (intro ? 0 : 5520))
  if (!intro) room.tick(origin)
  room.deck = deck.map(key)
  room.players.forEach((p, i) => (p.card = key(cards[i])))
  if (!intro) room.advance(origin, 4)
  assert.equal(room.active.name, intro ? 'Sam' : 'Theo')
  await page.routeWebSocket('**/ws', (ws) => {
    socket = ws
    ws.onMessage((raw) => {
      if (JSON.parse(raw).type === 'create') {
        send({ type: 'session', value: 'test' })
        report(0)
      }
    })
  })
  await page.clock.install({ time: new Date(origin - 20000) })
  await page.clock.pauseAt(new Date(origin))
  // Pin both builds to the same frame timestamps when comparing pixels.
  if (process.argv.includes('--compare')) {
    await page.addInitScript(() => {
      window.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 32)
      window.cancelAnimationFrame = clearTimeout
    })
  }
  await page.goto(server.url)
  await page.locator('.hero.ready').waitFor({ state: 'attached' })
  if (process.argv.includes('--compare'))
    await page.evaluate(async () => {
      await Promise.all([
        document.fonts.load('500 32px Mitr', 'ภาษาไทย Aa'),
        document.fonts.load('600 26px Mitr', '0123456789'),
      ])
    })
  await page.locator('[data-do="create"]').first().dispatchEvent('click')
  await page.locator('.play .cast.ready').waitFor({ state: 'attached' })
  await page.evaluate(() =>
    Promise.all([...document.images].map((i) => i.decode().catch(() => {}))),
  )
  let phase = 0
  if (intro) {
    const moments = new Map([
      [600, 'pack'],
      [960, 'tear'],
      [1480, 'pop'],
      [2000, 'fan'],
      [2880, 'deal'],
      [3640, 'drop'],
      [4600, 'sticker'],
      [6200, 'ready'],
      [14240, 'personal-win'],
      [26200, 'personal-miss'],
    ])
    for (let ms = 0; ms < 27360; ms += 40) {
      if ([5520, 8000, 13000, 17600, 20000, 25000].includes(ms)) {
        // Switch point of view for the next player to verify both private panels.
        if (ms === 17600) viewer = 1
        if (ms === 8000 || ms === 20000)
          room.guess(room.active, key(ms === 8000 ? 'Guitar' : 'Corn'), origin + ms)
        else room.tick(origin + ms)
        phase = ms
        report(ms)
        const target = room.guessing ? '.locked' : room.event ? '.personal-result' : '.my-turn'
        await page.locator(target).waitFor({ state: 'attached' })
      }
      await page.clock.runFor(40)
      if (ms >= 5520 && (frames || moments.has(ms)))
        await page.evaluate(
          (t) => {
            for (const a of document.getAnimations()) {
              if (!a.effect?.target?.closest('.spotlight, .my-turn')) continue
              a.pause()
              a.currentTime = t
            }
          },
          ms - phase + 40,
        )
      const name = moments.get(ms)
      if (name) {
        await page.screenshot({ path: dir + '/' + name + '.png' })
        console.log(name, ms)
      }
      if (frames)
        await page.screenshot({
          path: dir + '/' + String(ms / 40).padStart(4, '0') + '.jpg',
          type: 'jpeg',
          quality: 95,
        })
    }
    assert.equal(room.players[0].status, 'won')
    assert.equal(room.players[1].status, 'out')
    assert.deepEqual(errors, [])
  } else {
    for (let ms = 0; ms < 23520; ms += 40) {
      if (events.has(ms)) {
        events.get(ms)(ms)
        if (ms >= 2000) {
          phase = ms
          const cls = room.guessing
            ? '.locked'
            : room.event
              ? room.event.correct
                ? '.hit'
                : '.miss'
              : '.turn'
          await page.locator(cls).waitFor({ state: 'attached' })
        }
      }
      await page.clock.runFor(40)
      const name = cuts.get(ms)
      if (!frames && !name) continue
      await page.evaluate(
        (t) => {
          for (const a of document.getAnimations()) {
            if (!a.effect?.target?.closest('.spotlight')) continue
            a.pause()
            a.currentTime = t
          }
        },
        ms - phase + 40,
      )
      if (name) {
        await page.screenshot({ path: dir + '/' + name + '.png' })
        console.log(name, ms)
      }
      if (frames)
        await page.screenshot({
          path: dir + '/' + String(ms / 40).padStart(4, '0') + '.jpg',
          type: 'jpeg',
          quality: 95,
        })
    }
    assert.equal(room.players[4].status, 'won')
    assert.equal(room.players[5].status, 'out')
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
  server.stop()
}
