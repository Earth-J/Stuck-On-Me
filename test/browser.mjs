import { chromium, webkit } from 'playwright'
import { WebSocket } from 'ws'
import { once } from 'node:events'
const isWebKit = process.env.BROWSER_CHANNEL === 'webkit'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { startServer } from './server.mjs'
const server = await startServer(3209)
let browser
const errors = []
const click = (page, cmd) =>
  page
    .locator('[data-do="' + cmd + '"]')
    .first()
    .click()
// Aim with pointer-only drags even when the WebView advertises Touch Events,
// then use a real tap on the pad. No direct clicks through the touch surface.
async function selectOnPad(page, cmd) {
  if (!(await page.locator('#look-pad').isVisible())) return click(page, cmd)
  const button = page.locator('[data-do="' + cmd + '"]').first()
  await page.keyboard.press('Home')
  await button.waitFor()
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(260)
    if (await button.evaluate((el) => el.matches('.aimed'))) break
    await button.evaluate((el) => {
      const pad = document.getElementById('look-pad')
      const box = el.getBoundingClientRect()
      const x = innerWidth * 0.8,
        y = innerHeight * 0.6
      const dx = (box.left + box.width / 2 - innerWidth / 2) * 0.82
      const dy = (box.top + box.height / 2 - innerHeight / 2) * 0.73
      const send = (type, clientX, clientY) =>
        pad.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerType: 'touch',
            pointerId: 7,
            clientX,
            clientY,
          }),
        )
      send('pointerdown', x, y)
      send('pointermove', x + dx, y + dy)
      send('pointerup', x + dx, y + dy)
    })
  }
  await page.locator('[data-do="' + cmd + '"].aimed').waitFor()
  await page.touchscreen.tap(740, 194)
}
const watch = (page) => {
  page.setDefaultTimeout(isWebKit ? 30000 : 12000)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /shader|webgl/i.test(msg.text())) errors.push(msg.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
}
async function screens(page, name) {
  for (const [width, height] of [
    [1366, 768],
    [1024, 768],
    [820, 1180],
    [390, 844],
    [320, 568],
    [844, 390],
    [667, 375],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(340)
    const info = await page.evaluate(() => {
      const all = [
        ...document.querySelectorAll(
          'header button,nav button,.controls button,.look-controls button',
        ),
      ].filter((el) => el.offsetWidth)
      const blocked = all.filter((b) => {
        const rect = b.getBoundingClientRect()
        return !b.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
        )
      })
      return {
        width: document.documentElement.scrollWidth,
        blocked: blocked.map((b) => b.dataset.do),
      }
    })
    await page.screenshot({
      path: '.check/' + (isWebKit ? 'webkit-' : '') + name + width + '.png',
      fullPage: true,
    })
    assert.ok(info.width <= width, name + ' overflows at ' + width)
    assert.deepEqual(info.blocked, [], name + ' buttons blocked at ' + width)
  }
  console.log('PASS ' + name + ' at 7 viewport sizes')
}
try {
  mkdirSync('.check', { recursive: true })
  browser = isWebKit
    ? await webkit.launch()
    : await chromium.launch({
        channel: process.env.BROWSER_CHANNEL || 'chrome',
        args: ['--enable-unsafe-swiftshader'],
      })
  const a = await browser.newPage()
  const b = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  })
  watch(a)
  watch(b)
  const peerPoses = [],
    peerEmotes = []
  for (const p of [a, b])
    await p.addInitScript(() => {
      window.shots = []
      new MutationObserver(() => {
        const key = document.querySelector('.spotlight')?.classList[1]
        if (key && key !== window.shots.at(-1)) window.shots.push(key)
      }).observe(document, { childList: true, subtree: true })
    })
  b.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload)
      if (message.type === 'pose') peerPoses.push(message)
      if (message.type === 'emote') peerEmotes.push(message)
    }),
  )
  if (!isWebKit) {
    // Hold an off-screen character. The hero alone must not dismiss the splash.
    const lastModel = Promise.withResolvers()
    await a.route(
      '**/friends/8.glb*',
      async (route) => {
        await lastModel.promise
        await route.continue()
      },
      { times: 1 },
    )
    const request = a.waitForRequest('**/friends/8.glb*')
    await a.goto(server.url, { waitUntil: 'domcontentloaded' })
    await request
    await a.waitForSelector('.splash:not(.leaving)')
    assert.ok(await a.locator('#app').evaluate((el) => el.inert))
    assert.equal(
      await a.locator('.splash img').evaluate((img) => getComputedStyle(img).animationName),
      'splash-float',
    )
    await a.evaluate(() => {
      document.addEventListener('animationstart', (e) => {
        if (e.animationName === 'splash-fade') {
          window.readyOnFade =
            !!document.querySelector('body.immersive .hero.ready') &&
            document.querySelector('#app').inert
        }
      })
    })
    lastModel.resolve()
  } else await a.goto(server.url)
  await a.locator('.splash').waitFor({ state: 'detached' })
  if (!isWebKit) assert.ok(await a.evaluate(() => window.readyOnFade))
  assert.equal(await a.locator('#app').evaluate((el) => el.inert), false)
  console.log('PASS splash waits for the cast and fades over the ready menu')
  await a.waitForSelector(isWebKit ? '.hero' : '.hero.ready', { state: 'attached' })
  await screens(a, 'home')
  await a.setViewportSize({ width: 1366, height: 768 })
  await click(a, 'preferences')
  await a.locator('#look-speed').press('ArrowRight')
  assert.equal(await a.locator('.look-settings output').textContent(), '105%')
  await click(a, 'close')
  await a.reload()
  await click(a, 'preferences')
  assert.equal(await a.locator('#look-speed').inputValue(), '105')
  await click(a, 'defaultSpeed')
  assert.equal(await a.locator('#look-speed').inputValue(), '100')
  await click(a, 'close')
  console.log('PASS look speed persists locally and resets')
  await click(a, 'profile')
  await a.fill('#name', 'ผู้เล่นทดสอบ')
  await click(a, 'look:5')
  await a.locator('#profile .primary').click()
  await click(a, 'create')
  await a.waitForSelector('.lobby', { state: 'attached' })
  const code = await a.locator('.code b').innerText()
  await b.goto(server.url)
  await b.waitForSelector('#rotate-phone')
  await b.screenshot({ path: '.check/phone-portrait.png' })
  assert.equal(await b.locator('#app').isVisible(), false)
  await b.setViewportSize({ width: 844, height: 390 })
  await b.tap('[data-do=join]')
  await b.fill('#code', code)
  await b.tap('#join .primary')
  await b.waitForSelector('.lobby', { state: 'attached' })
  await a.waitForTimeout(600)
  if (await a.locator('.open-setup').isVisible()) await click(a, 'setup')
  await click(a, 'decks')
  await a.locator('[data-w="preview:animals"]').click()
  await a.locator('[data-w="use"]').click()
  await click(a, 'opt:rounds:1')
  await b.waitForSelector('[data-do="opt:rounds:1"].active', { state: 'attached' })
  await click(a, 'start')
  await b.waitForSelector('.play', { state: 'attached' })
  await b.setViewportSize({ width: 390, height: 844 })
  await b.waitForSelector('#rotate-phone')
  assert.equal(await b.locator('.room-canvas').isVisible(), false)
  await b.setViewportSize({ width: 844, height: 390 })
  await b.waitForSelector('#app')
  console.log('PASS phone rotation gate, returning to the same table')
  await a.waitForSelector('.my-turn')
  assert.equal(await b.locator('.my-turn').count(), 0)
  await a.waitForTimeout(430)
  await a.screenshot({ path: '.check/your-turn.png' })
  await a.getByText('ถามเพื่อนในห้องเสียง Discord', { exact: true }).waitFor()
  await b.getByText('ตอบเพื่อนในห้องเสียง Discord', { exact: true }).waitFor()
  for (const p of [a, b])
    assert.equal(await p.locator('[data-do=ask],.vote,#text,[data-do=clues]').count(), 0)
  await a.waitForTimeout(350)
  await a.screenshot({ path: '.check/multiplayer.png' })
  if (await a.locator('body.immersive').count()) {
    const left = await a.locator('[data-cap=pass]').boundingBox()
    const right = await a.locator('[data-cap=guess]').boundingBox()
    assert.ok(left.x + left.width < right.x)
    // No click in the 3D scene is needed after the host starts the game.
    await a.waitForSelector('body.free-look')
    assert.equal(
      await a
        .locator('.tile')
        .first()
        .evaluate((el) => getComputedStyle(el).cursor),
      'none',
    )
    console.log(
      'PASS automatic free look and hidden cursor on entry, native capture',
      await a.evaluate(() => !!document.pointerLockElement),
    )
    if (!isWebKit) assert.ok(await a.evaluate(() => !!document.pointerLockElement))
    await a.keyboard.press('Escape')
    await a.waitForSelector('body.free-look', { state: 'detached' })
    await a.mouse.move(300, 150)
    await a.mouse.down()
    await a.mouse.move(810, 290, { steps: 9 })
    await a.mouse.up()
    await b.waitForTimeout(1200)
    assert.ok(peerPoses.some((m) => m.yaw < -0.6 && m.pitch > 0.1))
    await b.screenshot({ path: '.check/peer-looking.png' })
    await a.keyboard.press('Home')
    await b.waitForTimeout(450)
    assert.equal(peerPoses.at(-1).yaw, 0)
    assert.equal(peerPoses.at(-1).pitch, 0)
    console.log('PASS pass and guess cap positions, peer receives head yaw, pitch and reset')
  }
  if (!isWebKit) {
    if (await b.locator('body.immersive').count()) {
      const touch = await b.context().newCDPSession(b)
      // A right-side swipe used to cancel a tap without moving the lens.
      const right = (type, x, y) =>
        touch.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: x == null ? [] : [{ x, y }],
        })
      await right('touchStart', 695, 220)
      await right('touchMove', 340, 202)
      await right('touchEnd')
      await b.waitForSelector('.opponent[data-edge]')
      assert.equal(await b.locator('.tile.down').count(), 0)
      await b.keyboard.press('Home')
      await b.waitForTimeout(420)
      console.log('PASS dragging on the right pad turns without a click')
      const center = () =>
        b
          .locator('.tile')
          .nth(11)
          .evaluate((el) => el.getBoundingClientRect().x)
      const swipe = async (dx) => {
        await right('touchStart', 700, 204)
        await right('touchMove', 700 + dx, 204)
        await right('touchEnd')
        await b.waitForTimeout(420)
      }
      const initial = await center()
      // As the camera looks left, the stationary rack moves right on screen.
      await swipe(-42)
      const normal = (await center()) - initial
      assert.ok(normal > 15, 'swipe left looks left')
      await b.keyboard.press('Home')
      await b.waitForTimeout(350)
      await swipe(42)
      assert.ok((await center()) < initial - 15, 'swipe right looks right')
      assert.equal(await b.locator('.tile.down').count(), 0)
      console.log('PASS touch turns left and right in the direction of the swipe')
      await b.keyboard.press('Home')
      await b.tap('[data-do="preferences"]')
      assert.equal(await b.locator('.look-settings [data-do="reset"]').count(), 0)
      await b.locator('#look-speed').press('End')
      assert.equal(await b.locator('.look-settings output').textContent(), '250%')
      await b.locator('.look-settings [data-do="close"]').tap()
      await swipe(-42)
      assert.ok((await center()) - initial > normal * 1.9)
      await b.tap('[data-do="preferences"]')
      await b.tap('[data-do="defaultSpeed"]')
      await b.tap('.look-settings [data-do="close"]')
      await b.keyboard.press('Home')
      await b.waitForTimeout(350)
      console.log('PASS guest touch sensitivity changes camera travel independently of zoom')
      const cardY = () =>
        b
          .locator('.tile')
          .nth(11)
          .evaluate((el) => el.getBoundingClientRect().y)
      const initialY = await cardY()
      await right('touchStart', 642, 245)
      await right('touchMove', 642, 215)
      await right('touchEnd')
      await b.waitForTimeout(420)
      assert.ok((await cardY()) > initialY + 10, 'swipe up looks above the rack')
      await b.keyboard.press('Home')
      await b.waitForTimeout(350)
      await right('touchStart', 642, 213)
      await right('touchMove', 663, 260)
      await right('touchEnd')
      await b.waitForTimeout(440)
      assert.ok((await cardY()) < initialY - 10, 'swipe down looks at the rack')
      const card = b.locator('.tile.aimed')
      await card.waitFor()
      assert.equal(
        await b.locator('.reticle span').textContent(),
        await card.locator('.card-name').textContent(),
      )
      await b.touchscreen.tap(744, 194)
      await b.waitForSelector('.tile.down')
      await b.waitForTimeout(430)
      assert.equal(await b.locator('.tile.down').count(), 1)
      await b.screenshot({ path: '.check/aim-touch.png' })
      await b.touchscreen.tap(712, 248)
      await b.waitForSelector('.tile.down', { state: 'detached' })
      const slider = b.locator('.zoom-rail input')
      assert.equal(await slider.inputValue(), '1')
      const bounds = await slider.boundingBox()
      await b.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.25)
      await b.waitForTimeout(240)
      assert.ok(Number(await slider.inputValue()) > 1.5)
      await slider.evaluate((el) => el.blur())
      await b.keyboard.press('Home')
      await touch.detach()
      console.log('PASS touch swipe, reticle tooltip and right-hand tap')
    }
    if (await a.locator('body.immersive').count()) {
      await a.bringToFront()
      await a.mouse.click(260, 170)
      await a.waitForSelector('body.free-look')
      console.log('Native pointer lock', await a.evaluate(() => !!document.pointerLockElement))
      await a.evaluate(() =>
        window.dispatchEvent(
          new MouseEvent('mousemove', {
            movementX: 32,
            movementY: 72,
            bubbles: true,
            clientX: 260,
            clientY: 170,
          }),
        ),
      )
      await a.waitForTimeout(550)
      const tile = a.locator('.tile.aimed')
      await tile.waitFor()
      assert.equal(
        await a.locator('.reticle span').textContent(),
        await tile.locator('.card-name').textContent(),
      )
      await a.screenshot({ path: '.check/aim-pc.png' })
      await a.mouse.down()
      await a.mouse.up()
      await a.waitForSelector('.tile.down')
      await a.waitForTimeout(390)
      await a.mouse.down()
      await a.mouse.up()
      await a.waitForSelector('.tile.down', { state: 'detached' })
      await a.mouse.down({ button: 'middle' })
      await a.mouse.up({ button: 'middle' })
      await a.waitForTimeout(500)
      assert.equal(await a.locator('.zoom-rail input').inputValue(), '2')
      await a.keyboard.press('KeyL')
      await a.waitForSelector('body.free-look', { state: 'detached' })
      await a.keyboard.press('Home')
      await a.waitForTimeout(550)
      console.log('PASS desktop free look, targeted flip, zoom and release')
    }
    await click(a, 'emotes')
    assert.equal(await a.locator('.gestures button').count(), 7)
    await click(a, 'gesture:3')
    await b.waitForTimeout(500)
    assert.equal(peerEmotes.at(-1)?.value, 3)
    await Promise.all([
      a.screenshot({ path: '.check/own-clap.png' }),
      b.screenshot({ path: '.check/peer-clap.png' }),
    ])
    console.log('PASS server-timed gesture, self view and peer')
  }
  const secretA = await b.locator('.their-card').getAttribute('data-do')
  const secretB = await a.locator('.their-card').getAttribute('data-do')
  assert.notEqual(secretA, secretB)
  const peerTile = b.locator('.tile').last()
  const peerName = await peerTile.locator('.card-name').textContent()
  const peerList = a.locator('.peer-folds li')
  const peerStatus = a.locator('.peer-folds b')
  await click(a, secretB)
  assert.equal(await peerList.count(), 0)
  assert.match(await peerStatus.textContent(), /ยังไม่ได้พับการ์ด/)
  await peerTile.evaluate((el) => el.click())
  await a.waitForFunction(() => document.querySelector('.peer-folds b')?.textContent?.includes('พับไว้ 1 จาก'))
  assert.equal(await a.locator('.their-card').getAttribute('data-folded'), '1')
  assert.equal(await peerList.count(), 0)
  assert.ok(!(await a.locator('.peer-folds').textContent()).includes(peerName))
  assert.equal(await a.locator('.tile.down').count(), 0)
  await peerTile.evaluate((el) => el.click())
  await a.waitForFunction(() => document.querySelector('.peer-folds b')?.textContent?.includes('ยังไม่ได้พับการ์ด'))
  assert.equal(await peerList.count(), 0)
  assert.equal(await a.locator('.their-card').getAttribute('data-folded'), '0')
  await click(a, 'close')
  const tile = secretB.replace('see:', 'card:')
  await click(a, tile)
  await a.waitForSelector('.tile.down')
  const foldedName = await a.locator('.tile.down .card-name').textContent()
  assert.equal(await b.locator('.tile.down').count(), 0)
  await b.reload()
  await b.waitForSelector('.play', { state: 'attached' })
  await b.locator('.splash').waitFor({ state: 'detached' })
  await b.locator('.their-card').evaluate((el) => el.click())
  assert.equal(await b.locator('.their-card').getAttribute('data-folded'), '1')
  assert.match(await b.locator('.peer-folds b').textContent(), /พับไว้ 1 จาก/)
  assert.equal(await b.locator('.peer-folds li').count(), 0)
  assert.ok(!(await b.locator('.peer-folds').textContent()).includes(foldedName))
  assert.equal(await b.locator('.tile.down').count(), 0)
  await click(b, 'close')
  console.log('PASS peer folds, reversals and rejoining keep each rack independent')
  await click(a, 'guess')
  await click(a, secretA.replace('see:', 'card:'))
  await click(a, secretA.replace('see:', 'submit:'))
  if (!isWebKit) {
    await b.waitForSelector('.spotlight.locked')
    await a.waitForSelector('.spotlight.locked')
    await b.waitForTimeout(1630)
    await Promise.all([
      b.screenshot({ path: '.check/suspense.png' }),
      a.screenshot({ path: '.check/own-guess.png' }),
    ])
    await b.waitForSelector('.spotlight.hit')
    await b.waitForTimeout(480)
    await b.screenshot({ path: '.check/guess-win.png' })
    await a.waitForSelector('.personal-result')
    await a.waitForTimeout(570)
    await a.screenshot({ path: '.check/personal-win.png' })
    assert.equal(await b.locator('.personal-result').count(), 0)
  }
  await b.waitForSelector('[data-do="guess"]')
  await selectOnPad(b, 'guess')
  await selectOnPad(b, secretA.replace('see:', 'card:'))
  await click(b, secretA.replace('see:', 'submit:'))
  if (!isWebKit) {
    await a.waitForSelector('.spotlight.locked')
    await a.waitForSelector('.spotlight.miss')
    await b.waitForSelector('.personal-result')
    await b.waitForTimeout(1110)
    assert.equal(await a.locator('.personal-result').count(), 0)
    await Promise.all([
      a.screenshot({ path: '.check/guess-miss.png' }),
      b.screenshot({ path: '.check/own-miss.png' }),
    ])
  }
  await a.waitForSelector('.results')
  await b.waitForSelector('.results')
  await a.waitForTimeout(550)
  await a.screenshot({ path: '.check/tally-pc.png' })
  await b.screenshot({ path: '.check/tally-phone.png' })
  for (const p of [a, b])
    assert.deepEqual(await p.evaluate(() => window.shots), ['locked', 'hit', 'locked', 'miss'])
  assert.equal(await a.locator('.rank .player').first().locator('b').last().innerText(), '7')
  console.log('PASS two players, Discord voice only, secret cards, reconnect, scoring')
  await b.close()
  await click(a, 'reset')
  await a.waitForSelector('.lobby', { state: 'attached' })
  await click(a, 'leave')
  await click(a, 'solo')
  await a.waitForSelector(isWebKit ? '.cast' : '.cast.ready', { state: 'attached' })
  await a.waitForSelector('.play:not(.opening)')
  if (await a.locator('body.immersive').count()) {
    await a.waitForSelector('body.free-look')
    await a.keyboard.press('Escape')
    await a.waitForSelector('body.free-look', { state: 'detached' })
  }
  await screens(a, 'play')
  if (await a.locator('body.immersive').count()) {
    const verifyCards = async () => {
      const bad = await a.evaluate(() =>
        [...document.querySelectorAll('.tile')]
          .map((b, index) => {
            const r = b.getBoundingClientRect()
            return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
              ? 0
              : index + 1
          })
          .filter(Boolean),
      )
      assert.deepEqual(bad, [], 'all 24 card centers reachable')
      const names = a.locator('.tile .card-name:visible')
      assert.equal(await names.count(), 24)
      assert.ok(
        await names.evaluateAll((all) =>
          all.every((n) => parseFloat(getComputedStyle(n).fontSize) >= 10),
        ),
      )
    }
    await verifyCards()
    await a.mouse.wheel(0, -95)
    await a.waitForTimeout(320)
    await a.screenshot({ path: '.check/zoom.png' })
    await a.keyboard.press('Home')
    await a.waitForTimeout(200)
    await verifyCards()
    const tile = a.locator('.tile').first()
    await tile.hover()
    await a.locator('.card-peek').waitFor()
    assert.equal(
      await a.locator('.card-peek').textContent(),
      await tile.locator('.card-name').textContent(),
    )
    await a.mouse.move(60, 120)
    await a.locator('.card-peek').waitFor({ state: 'detached' })
    console.log('PASS card captions and full name on hover')
    await tile.click()
    await a.waitForSelector('.tile.down')
    assert.equal(await tile.locator('.card-name').isVisible(), false)
    await a.waitForTimeout(430)
    await tile.click()
    await a.waitForSelector('.tile.down', { state: 'detached' })
    await a.keyboard.press('Home')
    const row = a.locator('.tile')
    const sweep = async () => {
      const from = await row.nth(0).boundingBox(),
        to = await row.nth(2).boundingBox()
      await a.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await a.mouse.down()
      await a.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
      await a.mouse.up()
      await a.waitForTimeout(380)
    }
    await sweep()
    assert.equal(await a.locator('.tile.down').count(), 3)
    await sweep()
    assert.equal(await a.locator('.tile.down').count(), 0)
    await a.mouse.move(180, 115)
    await a.mouse.down()
    await a.mouse.move(430, 148, { steps: 6 })
    await a.mouse.up()
    await a.waitForTimeout(380)
    assert.ok((await a.locator('.opponent[data-edge]').count()) > 0)
    await a.keyboard.press('Home')
    await a.waitForTimeout(240)
    await verifyCards()
    console.log('PASS 24 board targets, zoom, hinge, pan, off-screen labels and re-center')
  }
  await click(a, 'ask')
  await a.locator('.prompts button').first().click()
  await a.waitForSelector('.verdict')
  await click(a, 'pass')
  await a.waitForSelector('.opponent.asking')
  console.log('PASS practice with bots')
  if (!isWebKit && (await a.locator('body.immersive').count())) {
    // A resumed session enters play without the host's Start click, as a
    // guest joining from Discord would. L must capture without firing.
    // A small desktop window on a touchscreen PC still uses a fine pointer.
    await a.addInitScript(() => {
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 10 })
      // Playwright's own DOM queries can grant transient activation during
      // the fade. Model a reload with no gesture until the real key press.
      Object.defineProperty(navigator, 'userActivation', { value: { isActive: false } })
    })
    await a.reload()
    assert.equal(await a.locator('html.phone').count(), 0)
    await a.locator('.splash').waitFor({ state: 'detached' })
    await a.waitForSelector('body.free-look.needs-lock .cast.ready', { state: 'attached' })
    assert.equal(await a.evaluate(() => !!document.pointerLockElement), false)
    await a.keyboard.press('KeyL')
    await a.waitForFunction(() => document.pointerLockElement?.matches('.room-canvas'))
    assert.equal(await a.locator('.tile.down').count(), 0)
    console.log('PASS native capture with L on a session entered without a click')
  }
  await a.close()
  const host = await browser.newPage()
  watch(host)
  let instance = 'i-tests'
  // Simulate Discord's parent only. The iframe runs the real production SDK.
  await host.route('**/test-frame', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `
    <script>
      window.subs=[]
      window.voice=(evt,id,channel='456')=>document.querySelector('iframe').contentWindow.postMessage([1,{
        cmd:'DISPATCH',evt,nonce:null,data:{user_id:id,channel_id:channel}
      }],location.origin)
      window.addEventListener('message',ev=>{
        const [op,p]=ev.data
        if(op===0)ev.source.postMessage([1,{cmd:'DISPATCH',evt:'READY',nonce:null,data:{v:1,config:{api_endpoint:'//discord.com/api',environment:'test'}}}],ev.origin)
        if(op!==1)return
        if(p.cmd==='AUTHORIZE') window.scope=p.args.scope
        if(p.cmd==='OPEN_EXTERNAL_LINK') window.link=p.args.url
        if(p.cmd==='SUBSCRIBE')window.subs.push([p.evt,p.args.channel_id])
        const data=p.cmd==='SUBSCRIBE'?{evt:p.evt}:p.cmd==='AUTHORIZE'?{code:'100'}:p.cmd==='AUTHENTICATE'?{
          access_token:'local-100',user:{username:'Player100',id:'100',discriminator:'0',public_flags:0},
          scopes:['identify','rpc.voice.read'],expires:'2031-01-01T00:00:00Z',application:{id:'111222333444555666',name:'Test',description:'test'}
        }:{}
        ev.source.postMessage([1,{cmd:p.cmd,nonce:p.nonce,evt:null,data}],ev.origin)
      })
    </script>
    <iframe width="1050" height="690" src="/?frame_id=frame1&instance_id=${instance}&platform=desktop&guild_id=123&channel_id=456"></iframe>`,
    }),
  )
  const frame = host.frameLocator('iframe')
  const joinPeer = async () => {
    const auth = await fetch(server.url + '/api/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: '101', instance }),
    }).then((r) => r.json())
    const peer = new WebSocket(server.url.replace('http', 'ws') + '/ws')
    await once(peer, 'open')
    const joined = once(peer, 'message')
    peer.send(JSON.stringify({ type: 'discord', ticket: auth.ticket, look: 5 }))
    await joined
    return peer
  }
  if (!isWebKit) {
    const canvasLocked = () =>
      frame.locator('.room-canvas').evaluate((el) => document.pointerLockElement === el)
    const lockedClick = async (cmd) => {
      await frame.locator('[data-do="' + cmd + '"]').evaluate((button) => {
        const from = document.querySelector('#lobby-pointer').getBoundingClientRect()
        const to = button.getBoundingClientRect()
        window.dispatchEvent(
          new MouseEvent('mousemove', {
            movementX: to.x + to.width / 2 - from.x - from.width / 2,
            movementY: to.y + to.height / 2 - from.y - from.height / 2,
          }),
        )
      })
      await frame.locator('.lobby-hover[data-do="' + cmd + '"]').waitFor()
      await host.mouse.down()
      await host.mouse.up()
    }
    for (const role of ['host', 'guest']) {
      instance = 'lock-' + role
      const owner = role === 'guest' ? await joinPeer() : null
      await host.goto(server.url + '/test-frame')
      await click(frame, 'discord')
      await frame.locator('#lobby-pointer').waitFor()
      assert.ok(await canvasLocked())
      if (owner) {
        // Only the other client interacts after the guest's Start click.
        await host.waitForTimeout(5200)
        assert.ok(await canvasLocked())
        owner.send(JSON.stringify({ type: 'start' }))
      } else {
        await lockedClick('add')
        await frame.locator('.roster .player').nth(1).waitFor()
        await lockedClick('start')
      }
      await frame.locator('.play:not(.opening)').waitFor({ state: 'attached' })
      assert.ok(await canvasLocked())
      assert.equal(await frame.locator('#lobby-pointer').isVisible(), false)
      await host.keyboard.press('Escape')
      await frame.locator('body.free-look').waitFor({ state: 'detached' })
      assert.equal(await canvasLocked(), false)
      owner?.close()
      console.log('PASS Discord Start keeps native lock through lobby and deal for', role)
    }
    instance = 'i-tests'
  }
  let connections = 0
  host.on('websocket', () => connections++)
  // Hold the SDK setup until we can inspect the initial screen deterministically.
  const configGate = Promise.withResolvers()
  await host.route(
    '**/api/config',
    async (route) => {
      await configGate.promise
      await route.continue()
    },
    { times: 1 },
  )
  const configRequest = host.waitForRequest('**/api/config')
  await host.goto(server.url + '/test-frame')
  await configRequest
  const splash = frame.getByRole('status', { name: 'กำลังโหลดเกม' })
  await splash.waitFor()
  await splash.getByRole('img', { name: 'Stuck On Me' }).evaluate((img) => img.decode())
  assert.equal((await splash.textContent()).trim(), 'Port by Earth')
  assert.equal(await frame.locator('[data-do="discord"]').count(), 0)
  await host.locator('iframe').screenshot({ path: '.check/discord-splash.png' })
  configGate.resolve()
  await splash.waitFor({ state: 'detached' })
  await frame.getByRole('button', { name: 'เริ่มเกม', exact: true }).waitFor()
  console.log('PASS branded loading screen during Discord sign-in')
  await frame.getByText('Player100', { exact: true }).waitFor()
  assert.equal(connections, 0)
  assert.equal(await frame.locator('.lobby,.play').count(), 0)
  await host.locator('iframe').screenshot({ path: '.check/discord-menu.png' })
  if (await frame.locator('.room-canvas').count()) {
    await frame.locator('.room-canvas').evaluate((canvas) => {
      canvas.requestPointerLock = () => Promise.reject(new DOMException('Denied', 'SecurityError'))
    })
  }
  await click(frame, 'discord')
  await frame.locator('.lobby').waitFor({ state: 'attached' })
  assert.equal(connections, 1)
  console.log('PASS Discord opens on the main menu and waits for Start')
  assert.ok((await frame.locator('.roster').innerText()).includes('Player100'))
  assert.equal(await frame.locator('.code b').count(), 0)
  await click(frame, 'workshop')
  await frame.locator('.ws-card').first().waitFor()
  await frame.locator('[data-w="steam"]').click()
  await host.waitForFunction(
    () => window.link === 'https://steamcommunity.com/app/5589670/workshop/',
  )
  await click(frame, 'close')
  console.log('PASS Workshop within the Discord iframe and SDK openExternalLink')
  assert.deepEqual(await host.evaluate(() => window.scope), ['identify', 'rpc.voice.read'])
  await host.waitForFunction(() => window.subs.length === 2)
  assert.deepEqual(await host.evaluate(() => window.subs), [
    ['SPEAKING_STOP', '456'],
    ['SPEAKING_START', '456'],
  ])
  const peer = await joinPeer()
  await frame.locator('.roster .player').nth(1).waitFor()
  await click(frame, 'start')
  await frame.locator('.opponent').waitFor()
  if ((await frame.locator('body.immersive').count()) || !isWebKit) {
    await frame.locator('.cast.ready').waitFor({ state: 'attached' })
    await host.evaluate(() => window.voice('SPEAKING_START', '101', '999'))
    await host.waitForTimeout(500)
    assert.equal(await frame.locator('.opponent.speaking').count(), 0)
    await host.evaluate(() => window.voice('SPEAKING_START', '101'))
    await frame.locator('.opponent.speaking').waitFor()
    await host.evaluate(() => window.voice('SPEAKING_START', '100'))
    await frame.locator('.boardtitle .Mic').waitFor()
    await host.waitForTimeout(520)
    await host.locator('iframe').screenshot({ path: '.check/voice-on.png' })
    await host.evaluate(() => window.voice('SPEAKING_STOP', '101'))
    await host.evaluate(() => window.voice('SPEAKING_STOP', '100'))
    await frame.locator('.boardtitle .Mic').waitFor({ state: 'hidden' })
    await frame.locator('.opponent.speaking').waitFor({ state: 'detached' })
    await host.waitForTimeout(520)
    await host.locator('iframe').screenshot({ path: '.check/voice-off.png' })
    console.log('PASS Discord speaking subscription, channel filter, start and stop')
    // A sandboxed Activity host can deny Pointer Lock. The fallback still
    // needs to track movement and release before a menu is clicked.
    await frame.locator('.play:not(.opening)').waitFor({ state: 'attached' })
    await frame.locator('body.free-look.lock-denied').waitFor()
    assert.equal(await frame.locator('body').evaluate((el) => getComputedStyle(el).cursor), 'none')
    await frame.locator('body').evaluate(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 60, clientY: 200 }))
      window.dispatchEvent(
        new MouseEvent('mousemove', { movementX: 550, clientX: 500, clientY: 200 }),
      )
    })
    await frame.locator('.opponent[data-edge]').first().waitFor()
    await frame.locator('body').press('Escape')
    await frame.locator('body.free-look').waitFor({ state: 'detached' })
    await frame.locator('body').press('Home')
    console.log('PASS blocked Pointer Lock in an Activity iframe')
  }
  await click(frame, 'preferences')
  await click(frame, 'reset')
  await click(frame, 'resetYes')
  await frame.locator('.lobby').waitFor({ state: 'attached' })
  peer.send(JSON.stringify({ type: 'leave' }))
  peer.close()
  await frame.locator('.roster .player').nth(1).waitFor({ state: 'detached' })
  for (let n = 1; n <= 7; n++) {
    await click(frame, 'add')
    await frame.locator('.roster .player').nth(n).waitFor()
  }
  await host.waitForTimeout(1000)
  await host.locator('iframe').screenshot({ path: '.check/lobby.png' })
  await click(frame, 'start')
  await frame.locator('[data-do="guess"]').waitFor()
  assert.equal(await frame.locator('[data-do="ask"],.vote,input:not([type=range])').count(), 0)
  await frame.getByText('ถามเพื่อนในห้องเสียง Discord', { exact: true }).waitFor()
  await host.waitForTimeout(1400)
  await host.locator('iframe').screenshot({ path: '.check/discord.png' })
  await host.setViewportSize({ width: 1610, height: 920 })
  await host.locator('iframe').evaluate((el) => {
    el.width = 1584
    el.height = 891
    el.style.border = 'none'
  })
  await host.waitForTimeout(750)
  await host.locator('iframe').screenshot({ path: '.check/wide.png' })
  console.log('PASS SDK handshake, mocked OAuth and Discord voice-only table')
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.stop()
}
