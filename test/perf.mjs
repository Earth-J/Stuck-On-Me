// Production-build benchmark. A local WebSocket fixture fixes the seats and board.
// Run by itself with Chrome in the foreground. Results depend on the GPU and refresh rate.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { startServer } from './server.mjs'
import { Room } from '../server/game.js'
import catalog from '../server/catalog.json' with { type: 'json' }
import { mkdirSync, writeFileSync } from 'node:fs'
const server = await startServer(3226)
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const tablet = process.argv.includes('--tablet')
const phone = process.argv.includes('--phone')
const viewport = phone
  ? { width: 844, height: 390 }
  : tablet
    ? process.argv.includes('--landscape')
      ? { width: 1180, height: 820 }
      : { width: 820, height: 1180 }
    : { width: 1280, height: 720 }
const page = await browser.newPage({
  viewport,
  hasTouch: phone || tablet,
  deviceScaleFactor: phone || tablet ? 2 : 1,
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push(m.text())
})
const room = new Room('654321', 'web')
for (const [i, look] of [6, 3, 5, 4, 2, 7, 8, 1].entries())
  room.add({ name: 'Seat ' + (i + 1), look })
let socket
const send = (msg) => socket.send(JSON.stringify(msg))
const report = () => send({ type: 'state', state: room.view(room.players[0]) })
const results = []
const cdp = await page.context().newCDPSession(page)
await cdp.send('Performance.enable')
const metrics = async () =>
  Object.fromEntries(
    (await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]),
  )
async function sample(label, ms) {
  const before = await metrics()
  await page.evaluate(() => window.begin())
  await page.waitForTimeout(ms)
  const result = await page.evaluate(() => window.finish())
  const after = await metrics()
  const cost = (...keys) =>
    Math.round((10000 * keys.reduce((t, key) => t + after[key] - before[key], 0)) / result.frames) /
    10
  result.layoutMs = cost('LayoutDuration', 'RecalcStyleDuration')
  result.scriptMs = cost('ScriptDuration')
  result.layouts = after.LayoutCount - before.LayoutCount
  assert.ok(result.frames > 3, label + ' insufficient frames')
  results.push({ label, ...result })
  console.log(label, JSON.stringify(result))
}
try {
  await page.addInitScript(() => {
    let list = [],
      curr,
      uploads = 0,
      buffers = 0
    const proto = WebGL2RenderingContext.prototype
    let gpu
    for (const key of [
      'clear',
      'drawArrays',
      'drawElements',
      'drawElementsInstanced',
      'drawArraysInstanced',
      'texSubImage2D',
      'createBuffer',
    ]) {
      const fn = proto[key]
      proto[key] = function (...a) {
        if (key === 'clear' && this.canvas.classList?.contains('room-canvas')) {
          if (!gpu) {
            const info = this.getExtension('WEBGL_debug_renderer_info')
            gpu = info ? this.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
          }
          curr = {
            at: performance.now(),
            calls: 0,
            tri: 0,
            width: this.drawingBufferWidth,
            height: this.drawingBufferHeight,
          }
          list.push(curr)
        } else if (key === 'createBuffer') buffers++
        else if (key === 'texSubImage2D') uploads++
        else if (curr && key.startsWith('draw')) {
          curr.calls++
          if (a[0] === 4)
            curr.tri +=
              ((key.startsWith('drawArrays') ? a[2] : a[1]) *
                (key.endsWith('Instanced') ? a.at(-1) : 1)) /
              3
        }
        return fn.apply(this, a)
      }
    }
    window.begin = () => {
      list = []
      uploads = buffers = 0
    }
    window.finish = () => {
      const round = (n) => Math.round(n * 10) / 10
      const n = list.length
      const gaps = list
        .slice(1)
        .map((f, i) => f.at - list[i].at)
        .sort((a, b) => a - b)
      return {
        frames: n,
        fps: round((1000 * (n - 1)) / (list.at(-1).at - list[0].at)),
        p95ms: round(gaps[Math.floor(gaps.length * 0.95)]),
        calls: round(list.reduce((s, f) => s + f.calls, 0) / n),
        tri: Math.round(list.reduce((s, f) => s + f.tri, 0) / n),
        resolution: [...new Set(list.map((f) => f.width + 'x' + f.height))],
        uploads,
        buffers,
      }
    }
    window.gpu = () => gpu
  })
  await page.routeWebSocket('**/ws', (ws) => {
    socket = ws
    ws.onMessage((raw) => {
      if (JSON.parse(raw).type !== 'create') return
      room.deal(Date.now())
      room.deck = catalog.packs[0].keys.slice(0, 24)
      room.players.forEach((p, i) => (p.card = room.deck[i]))
      room.advance(Date.now(), 4)
      send({ type: 'session', value: 'test' })
      report()
    })
  })
  await page.goto(server.url)
  await page.locator('.hero.ready').waitFor({ state: 'attached' })
  await page.waitForTimeout(700)
  const gpu = await page.evaluate(() => window.gpu())
  console.log(gpu)
  await sample('menu', 1500)
  await page.locator('[data-do="create"]').first().dispatchEvent('click')
  await page.locator('.play .cast.ready').waitFor({ state: 'attached' })
  await sample('deal', 4950)
  await page.waitForTimeout(650)
  room.tick(Date.now())
  report()
  await page.locator('.play:not(.opening)').waitFor({ state: 'attached' })
  await page.waitForTimeout(850)
  await sample('table', 4000)
  if (phone || tablet) {
    // Sweep the reticle over the rack with one finger, including a zoomed pass.
    for (const factor of [1, 1.75]) {
      const tile = page.locator('.tile').nth(viewport.width < viewport.height ? 8 : 11)
      const initial = await tile.boundingBox()
      await page.evaluate((factor) => {
        const slider = document.querySelector('.zoom-rail input')
        slider.value = factor
        slider.dispatchEvent(new Event('input'))
        const pad = document.querySelector('#look-pad')
        const event = (type, x, y) =>
          pad.dispatchEvent(
            new PointerEvent(type, {
              pointerType: 'touch',
              pointerId: 15,
              bubbles: true,
              clientX: innerWidth * 0.76 + innerHeight * x,
              clientY: innerHeight * (0.68 + y),
            }),
          )
        const start = performance.now()
        event('pointerdown', 0, 0)
        function sweep(t) {
          const s = (t - start) / 1000
          event('pointermove', 0.13 * Math.sin(s * 4), -0.16 - 0.06 * Math.cos(s * 3))
          window.move = requestAnimationFrame(sweep)
        }
        window.move = requestAnimationFrame(sweep)
        window.stopSweep = () => {
          cancelAnimationFrame(window.move)
          event('pointercancel', 0, 0)
        }
      }, factor)
      await page.waitForTimeout(500)
      const moved = await tile.boundingBox()
      assert.ok(
        moved && Math.hypot(moved.x - initial.x, moved.y - initial.y) > 10,
        'camera did not pan over cards',
      )
      await sample('cards-' + factor, 3500)
      await page.evaluate(() => window.stopSweep())
      await page.keyboard.press('Home')
      await page.waitForTimeout(400)
    }
  }
  await page.evaluate(() => {
    const btn = (key) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    let n = 0
    window.panTimer = setInterval(() => {
      btn(['ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowRight'][n++ % 4])
    }, 390)
  })
  await sample('pan', 3300)
  await page.evaluate(() => {
    clearInterval(window.panTimer)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
  })
  await page.waitForTimeout(300)
  const wrong = room.deck[8]
  room.guess(room.active, wrong, Date.now())
  report()
  await page.locator('.locked').waitFor({ state: 'attached' })
  await sample('guess', 5000)
  room.tick(room.deadline)
  report()
  await page.locator('.miss').waitFor({ state: 'attached' })
  await sample('miss', 2450)
  assert.deepEqual(errors, [])
  mkdirSync('.check', { recursive: true })
  writeFileSync(
    '.check/perf-' + viewport.width + '.json',
    JSON.stringify({ gpu, viewport, results }, null, 2),
  )
} finally {
  await browser.close()
  server.stop()
}
