import { randomBytes } from 'node:crypto'
import { buffer } from 'node:stream/consumers'
import { crc32 } from 'node:zlib'
import express from 'express'
import { fromBufferPromise } from 'yauzl'
import { menu, packPreview } from './game.js'
import { convertPack } from './pack.js'

const MB = 1024 * 1024
const limit = 12 * MB
const token = () => randomBytes(16).toString('hex')

// No extraction to disk. Accept either a flat ZIP or a single wrapping directory.
export async function readArchive(bytes) {
  if (!bytes?.length || bytes.length > limit) throw Error('ขนาด ZIP ไม่ถูกต้อง')
  const zip = await fromBufferPromise(bytes)
  const files = new Map()
  let total = 0
  if (zip.entryCount > 256) throw Error('มีไฟล์มากเกินไปใน ZIP')
  for await (const entry of zip.eachEntry()) {
    const path = entry.fileName.normalize('NFC')
    total += entry.uncompressedSize
    if (entry.isEncrypted() || path.length > 512 || total > 32 * MB || files.has(path))
      throw Error('ZIP มีไฟล์ซ้ำ ใหญ่เกินไป หรือใส่รหัสผ่านไว้')
    if (!path.endsWith('/') && !path.startsWith('__MACOSX/')) files.set(path, entry)
  }
  const manifests = [...files.keys()].filter((path) => /^(?:[^/]+\/)?pack\.json$/.test(path))
  if (manifests.length !== 1) throw Error('ZIP ต้องมี pack.json หนึ่งไฟล์')
  const root = manifests[0].slice(0, -'pack.json'.length)
  async function read(path, max) {
    if (typeof path !== 'string' || /(^|[\\/])\.\.([\\/]|$)|^[\\/]|[:\x00]/.test(path))
      throw Error('ต้องใช้ไฟล์ภายในแพ็ก')
    const entry = files.get(root + path.replaceAll('\\', '/').replace(/^\.\//, '').normalize('NFC'))
    if (!entry || entry.uncompressedSize > max) throw Error('ไม่พบไฟล์หรือไฟล์ใหญ่เกินไป')
    const data = await buffer(await zip.openReadStreamPromise(entry))
    if (data.length !== entry.uncompressedSize || crc32(data) !== entry.crc32)
      throw Error('ไฟล์เสียหาย')
    return data
  }
  const source = JSON.parse((await read('pack.json', MB)).toString('utf8').replace(/^\uFEFF/, ''))
  let budget = 32 * MB
  return convertPack(source, async (path) => {
    const data = await read(path, Math.min(budget, limit))
    budget -= data.length
    return data
  })
}

export function installWorkshop(app, sessions, broadcast) {
  // URLs are random capabilities for the existing <img> and Three.js loaders.
  // Only re-encoded WebP bytes survive the request. Revoke URLs when the room ends.
  const images = new Map()
  let used = 0,
    pending = 0
  const uploading = new Set()
  const enabled = process.env.WORKSHOP_UPLOADS !== 'false'
  function session(req) {
    const auth = req.get('authorization')
    if (!auth?.startsWith('Bearer ')) return
    const entry = sessions.get(auth.slice(7))
    if (entry?.player.online && entry.room.players.includes(entry.player)) return entry
  }
  function allowed(entry) {
    return entry && entry.room.phase === 'lobby' && entry.player.id === entry.room.host
  }
  function remove(room, id) {
    const pack = room.workshop.get(id)
    for (const key of pack.keys) {
      used -= images.get(key).length
      images.delete(key)
    }
    room.workshop.delete(id)
    if (room.config.pack === id) room.config.pack = 'mixed'
  }
  app.get('/api/packs/:id', (req, res) => {
    const preview = packPreview(req.params.id, session(req)?.room)
    res.set('Cache-Control', 'private, no-store')
    if (!preview) return res.sendStatus(404)
    res.json(preview)
  })
  app.get(/^\/cards\/(w[a-f0-9]{32})\.webp$/, (req, res) => {
    const bytes = images.get(req.params[0])
    res.set('Cache-Control', 'private, no-store')
    if (!bytes) return res.sendStatus(404)
    res.type('image/webp').send(bytes)
  })
  app.delete('/api/workshop/:id', (req, res) => {
    const entry = session(req)
    if (!allowed(entry)) return res.sendStatus(403)
    if (!entry.room.workshop.has(req.params.id)) return res.sendStatus(404)
    remove(entry.room, req.params.id)
    broadcast(entry.room)
    res.sendStatus(204)
  })
  const readZip = express.raw({ type: 'application/zip', limit, inflate: false })
  app.post('/api/workshop', async (req, res) => {
    const entry = session(req)
    const fail = (status, error) => res.status(status).json({ error })
    if (!enabled) return fail(403, 'เซิร์ฟเวอร์ปิดการนำเข้าไฟล์')
    if (!allowed(entry)) return fail(403, 'เฉพาะเจ้าห้องที่อยู่ในห้องรอเท่านั้น')
    if (!req.is('application/zip')) return fail(415, 'เลือกไฟล์ ZIP')
    const { room } = entry
    if (room.workshop.size >= 5) return fail(409, 'ห้องนี้มีครบ 5 แพ็กแล้ว ลบแพ็กเก่าก่อน')
    if (pending >= 2 || uploading.has(room) || Date.now() < room.nextUpload)
      return fail(429, 'กำลังประมวลผลแพ็ก ลองใหม่อีกสักครู่')
    pending++
    uploading.add(room)
    room.nextUpload = Date.now() + 2000
    try {
      await new Promise((resolve, reject) =>
        readZip(req, res, (err) => (err ? reject(err) : resolve())),
      )
      const { pack, entries } = await readArchive(req.body)
      if (res.destroyed || session(req) !== entry || !allowed(entry))
        return fail(409, 'สถานะห้องเปลี่ยนไป ลองใหม่ในห้องรอ')
      if ([...menu, ...room.workshop.values()].some((p) => p.name === pack.name))
        return fail(409, 'มีแพ็กชื่อนี้อยู่แล้ว')
      const size = entries.reduce((sum, card) => sum + card.bytes.length, 0)
      if (used + size > 64 * MB || images.size + entries.length > 6000)
        return fail(503, 'พื้นที่แพ็กชั่วคราวเต็ม ลองอีกครั้งภายหลัง')
      const id = 'room-' + token()
      const cards = {}
      for (const { name, en, bytes } of entries) {
        const key = 'w' + token()
        cards[key] = { name, en }
        images.set(key, bytes)
      }
      used += size
      room.workshop.set(id, { id, name: pack.name, keys: Object.keys(cards), cards })
      broadcast(room)
      res.status(201).json({ id })
    } catch (err) {
      if (err.status === 413) return fail(413, 'ZIP ต้องไม่เกิน 12 MB')
      fail(
        400,
        /^[ก-๙]/.test(err.message) ? err.message : 'อ่านแพ็กไม่ได้ ตรวจ ZIP, pack.json และไฟล์ภาพ',
      )
    } finally {
      pending--
      uploading.delete(room)
    }
  })
  return (room) => {
    for (const id of room.workshop.keys()) remove(room, id)
  }
}
