import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { zipSync, strToU8 } from 'fflate'
import catalog from '../server/catalog.json' with { type: 'json' }
import { startServer } from './server.mjs'

const isWebKit = process.env.BROWSER_CHANNEL === 'webkit'
const dir = '.check/workshop-' + (isWebKit ? 'webkit' : 'chrome')
const items = catalog.packs[1].keys
  .slice(0, 24)
  .map((key) => ({ name: catalog.cards[key].name, image: 'img/' + key + '.webp' }))
const files = Object.fromEntries(
  items.map((item) => [item.image, readFileSync('public/cards/' + item.image.slice(4))]),
)
const manifest = (title) => JSON.stringify({ title, items })
mkdirSync(dir + '/sample/img', { recursive: true })
writeFileSync(dir + '/sample/pack.json', manifest('โฟลเดอร์ทดสอบ'))
for (const [key, data] of Object.entries(files)) writeFileSync(dir + '/sample/' + key, data)
const upload = Buffer.from(
  zipSync({ 'pack.json': strToU8(manifest('ทดสอบ <b>ZIP</b>')), ...files }),
)
const server = await startServer(3227)
let browser
const errors = []
try {
  browser = isWebKit ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
  const p = await browser.newPage()
  p.setDefaultTimeout(13000)
  p.on('pageerror', (err) => errors.push(err.message))
  const press = (id) => p.locator('[data-w="' + id + '"]').click()
  const action = (id) =>
    p
      .locator('[data-do="' + id + '"]')
      .first()
      .click()
  await p.goto(server.url)
  await action('workshop')
  await p.locator('.ws-card').first().waitFor()
  // Verify top-right "ใหม่" badge appears on new custom packs right below ชุลมุนปนเป.
  const firstNew = p.locator('.ws-item.is-new').first()
  await firstNew.waitFor()
  assert.equal(await firstNew.locator('.new-badge').innerText(), 'ใหม่')
  const badgeOk = await p.locator('.ws-list').evaluate(() => {
    const items = [...document.querySelectorAll('.ws-item.is-new')]
    return (
      items.length === 32 &&
      items.every((el) => {
        const b = el.querySelector('.new-badge')
        const er = el.getBoundingClientRect()
        const br = b.getBoundingClientRect()
        return br.top >= er.top - 1 && br.right <= er.right + 1 && br.bottom <= er.bottom + 1
      })
    )
  })
  assert.ok(badgeOk, 'new badges fit cleanly inside every .ws-item')
  await p.screenshot({ path: dir + '/workshop-new-pc.png' })
  await p.setViewportSize({ width: 844, height: 390 })
  await p.waitForTimeout(200)
  await p.screenshot({ path: dir + '/workshop-new-mobile.png' })
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.locator('.ws-item.is-new').filter({ hasText: 'Vandal' }).click()
  await p.locator('.ws-title .new-badge.inline').waitFor()
  await p.locator('.ws-card').first().waitFor()
  await p.waitForTimeout(250)
  await p.screenshot({ path: dir + '/workshop-vandal-preview.png' })
  await p.fill('#ws-search', 'อาณาจักร')
  await p.locator('.ws-title strong').getByText('อาณาจักรสัตว์').waitFor()
  await press('card:0')
  await p.locator('.ws-detail').waitFor()
  await press('grid')
  assert.equal(await p.locator('.ws-item').count(), 1)
  await press('star')
  await action('close')
  await action('create')
  await p.locator('.lobby').waitFor({ state: 'attached' })
  await action('workshop')
  await p.locator('.ws-item.is-new').first().click()
  await press('use')
  await p.locator('.settings .deck-btn.is-new .new-badge').waitFor({ state: 'attached' })
  assert.equal(await p.locator('.settings .deck-btn.is-new .new-badge').textContent(), 'ใหม่')
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.waitForTimeout(300)
  if (await p.locator('.open-setup').isVisible()) await action('setup')
  await p.waitForTimeout(200)
  await p.screenshot({ path: dir + '/lobby-new-deck.png' })
  if (await p.locator('.open-setup').isVisible()) await action('setup')
  await action('workshop')
  await press('stars')
  await p.locator('.ws-card').first().waitFor()
  assert.equal(await p.locator('.ws-item').count(), 1)
  await press('next')
  assert.equal(await p.locator('.ws-pager span:not(.glyph)').innerText(), '2 / 5')
  await press('all')
  await press('preview:animals')
  await p.locator('.ws-card').last().waitFor()
  for (const [width, height] of [
    [1366, 768],
    [820, 1180],
    [844, 390],
    [667, 375],
    [568, 320],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    await p.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.querySelectorAll('.ws-card img')].map((i) => i.decode()))
    })
    await p.waitForTimeout(300)
    await p.screenshot({ path: dir + '/screen-' + width + '.png' })
    const info = await p.locator('.workshop').evaluate((el) => {
      const clipped = [
        ...el.querySelectorAll(
          '.ws-head button, .ws-foot button, .ws-title button, .ws-tabs button, #ws-search',
        ),
      ].filter((b) => {
        const rect = b.getBoundingClientRect()
        return !b.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
        )
      })
      return {
        overflow: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
        clipped: clipped.map((b) => b.dataset.w || b.id),
        art: el.querySelector('.ws-card img').offsetHeight,
      }
    })
    console.log(width, info)
    assert.ok(!info.overflow && !info.clipped.length && info.art >= 22)
  }
  await p.setViewportSize({ width: 844, height: 390 })
  await press('import')
  await p.screenshot({ path: dir + '/import.png' })
  await p
    .locator('#ws-zip')
    .setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer: upload })
  await press('upload')
  await p.locator('.ws-title strong').getByText('ทดสอบ <b>ZIP</b>').waitFor()
  assert.equal(await p.locator('.ws-title b').count(), 0)
  await press('use')
  await p
    .locator('.settings .deck-btn')
    .getByText('ทดสอบ <b>ZIP</b>')
    .waitFor({ state: 'attached' })
  await action('workshop')
  await press('remove')
  await press('delete')
  await p.locator('.ws-title strong').getByText('ชุลมุนปนเป').waitFor()
  if (!isWebKit) {
    await press('import')
    await p.locator('#ws-folder').setInputFiles(dir + '/sample')
    await p.waitForTimeout(2100)
    await press('upload')
    await p.locator('.ws-title strong').getByText('โฟลเดอร์ทดสอบ').waitFor()
    await press('use')
    await action('add')
    await action('start')
    await p
      .locator('.question')
      .getByText(/โฟลเดอร์ทดสอบ/)
      .waitFor({ state: 'attached' })
    await p.waitForSelector('.play:not(.opening)', { state: 'attached' })
    await p.waitForTimeout(400)
    await p.screenshot({ path: dir + '/playing.png' })
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS Workshop library, search, favorites, previews, ZIP, selection, removal' +
      (isWebKit ? '' : ', folder and deal'),
  )
} catch (err) {
  const p = browser?.contexts()[0]?.pages()[0]
  if (p) {
    console.error(await p.locator('#modal').textContent(), errors)
    await p.screenshot({ path: dir + '/error.png' })
  }
  throw err
} finally {
  await browser?.close()
  server.stop()
}
