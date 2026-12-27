import { chromium } from 'playwright'
import { createServer } from 'vite'
import sharp from 'sharp'
const server = await createServer({ server: { host: '127.0.0.1', port: 5176 } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 360 } })
  page.on('pageerror', (e) => console.log(e))
  await page.goto('http://127.0.0.1:5176/tools/portraits.html')
  for (let i = 1; i <= 8; i++) {
    await page.waitForFunction(() => !!window.portrait)
    const data = await page.evaluate((i) => window.portrait(i), i)
    await sharp(Buffer.from(data.split(',')[1], 'base64'))
      .resize(192)
      .webp({ quality: 88 })
      .toFile('public/friends/' + i + '.webp')
  }
} finally {
  await browser.close()
  await server.close()
}
