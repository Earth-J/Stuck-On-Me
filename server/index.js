import express from 'express'
import compression from 'compression'
import { createServer } from 'node:http'
import { randomInt, randomBytes } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import { Room, clean, validLook, menu } from './game.js'
import { getTicket, installAuth } from './discord.js'
import { installWorkshop } from './workshop.js'

const app = express(),
  server = createServer(app)
const rooms = new Map(),
  sessions = new Map()
const web = process.env.DISCORD_ONLY !== 'true'
app.disable('x-powered-by')
app.use(
  compression({ filter: (req, res) => req.path.endsWith('.glb') || compression.filter(req, res) }),
)
app.use(express.json({ limit: '3kb' }))
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' })
  next()
})
app.get('/health', (_req, res) => res.json({ ok: true }))
app.get('/api/packs', (_req, res) => res.json(menu))
const clearWorkshop = installWorkshop(app, sessions, broadcast)
installAuth(app)
if (process.argv.includes('--dev')) {
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({ server: { middlewareMode: true, hmr: false }, appType: 'spa' })
  app.use(vite.middlewares)
} else {
  app.use(
    express.static('dist', {
      setHeaders: (res, file) => {
        if (file.endsWith('.html')) res.set('Cache-Control', 'no-cache')
        else
          res.set(
            'Cache-Control',
            file.match(/[\\/]assets[\\/]/)
              ? 'public,max-age=31536000,immutable'
              : 'public,max-age=86400',
          )
      },
    }),
  )
}
function destroyRoom(room) {
  clearWorkshop(room)
  rooms.delete(room.code)
}
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws') {
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws))
})
function write(ws, json) {
  if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 262144) ws.send(json)
}
function send(ws, data) {
  write(ws, JSON.stringify(data))
}
// Encode shared gestures and rack positions once. Full state is viewer-specific.
function gesture(room, data, exclude) {
  const json = JSON.stringify(data)
  for (const p of room.players) if (p !== exclude && p.online && !p.bot) write(p.ws, json)
}
function snapshot(r, p) {
  const state = r.view(p)
  if (r.phase === 'lobby') state.uploads = process.env.WORKSHOP_UPLOADS !== 'false'
  send(p.ws, { type: 'state', state })
}
function broadcast(r) {
  for (const p of r.humans) snapshot(r, p)
}
function bind(ws, room, player) {
  if (player.ws && player.ws !== ws) player.ws.close(4001, 'Replaced')
  player.ws = ws
  player.yaw = player.pitch = 0
  player.online = true
  ws.room = room
  ws.player = player
  player.session ??= randomBytes(32).toString('hex')
  sessions.set(player.session, { room, player })
  send(ws, { type: 'session', value: player.session })
  broadcast(room)
}
function join(ws, msg) {
  if (msg.type === 'resume') {
    const entry = sessions.get(msg.value)
    if (!entry || !entry.room.players.includes(entry.player))
      throw Error('เซสชันหมดอายุ กรุณาเข้าห้องใหม่')
    bind(ws, entry.room, entry.player)
    return
  }
  const pass = getTicket(msg.ticket)
  if (!pass && (!web || msg.type === 'discord')) throw Error('กรุณาเปิดผ่าน Discord และเข้าสู่ระบบใหม่')
  const profile = {
    name: pass?.name || clean(msg.name, 18) || 'เพื่อนใหม่',
    look: validLook(msg.look) ? msg.look : 1,
    identity: pass?.identity,
  }
  let room
  if (msg.type === 'discord') {
    const key = 'd:' + pass.instance
    room = rooms.get(key) ?? new Room(key, 'discord')
  } else if (msg.type === 'join' && web) {
    const code = clean(msg.code, 6)
    if (!/^\d{6}$/.test(code) || !rooms.has(code)) throw Error('ไม่พบห้องนี้ ลองตรวจรหัส 6 หลักอีกครั้ง')
    room = rooms.get(code)
  } else if (msg.type === 'solo' || (msg.type === 'create' && web)) {
    let key
    do {
      key = String(randomInt(100000, 1000000))
    } while (rooms.has(key))
    room = new Room(msg.type === 'solo' ? 's:' + key : key, msg.type === 'solo' ? 'solo' : 'web')
    if (menu.some((p) => p.id === msg.pack)) room.config.pack = msg.pack
  } else throw Error('ไม่สามารถเปิดห้องได้')
  const player = room.add(profile)
  rooms.set(room.code, room)
  if (room.kind === 'solo') {
    room.bots(7)
    room.deal()
  }
  bind(ws, room, player)
}
function detach(ws, leaving) {
  const { room, player } = ws
  if (!room || player.ws !== ws) return
  room.disconnect(player, leaving)
  ws.room = null
  player.ws = null
  if (leaving) {
    sessions.delete(player.session)
    send(ws, { type: 'left' })
  }
  if (!room.players.some((p) => !p.bot)) destroyRoom(room)
  else broadcast(room)
}
wss.on('connection', (ws) => {
  ws.alive = true
  ws.on('error', () => ws.terminate())
  ws.on('pong', () => (ws.alive = true))
  let allowance = 40,
    last = Date.now()
  ws.on('message', (raw) => {
    const now = Date.now()
    allowance = Math.min(40, allowance + (now - last) / 50)
    last = now
    if (allowance < 1) return
    allowance--
    let msg
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (!msg || typeof msg.type !== 'string' || Array.isArray(msg)) return
    const { room, player } = ws
    if (!room) {
      try {
        join(ws, msg)
      } catch (e) {
        send(ws, { type: 'error', text: e.message })
      }
      return
    }
    if (player.ws !== ws) return
    if (msg.type === 'emote') {
      if (
        room.phase !== 'play' ||
        room.dealAt != null ||
        msg.turn !== room.turn ||
        room.guessing ||
        room.event ||
        !Number.isInteger(msg.value) ||
        msg.value < 0 ||
        msg.value > 6 ||
        now - (player.emoteAt || 0) < 1100
      )
        return
      player.emoteAt = now
      gesture(room, { type: 'emote', id: player.id, at: now, value: msg.value })
      return
    }
    if (msg.type === 'pose') {
      if (!Number.isFinite(msg.yaw) || !Number.isFinite(msg.pitch)) return
      if (room.phase !== 'play' && room.phase !== 'lobby') return
      const yaw = Math.max(-1.2, Math.min(1.2, msg.yaw))
      const pitch = Math.max(-0.36, Math.min(0.51, msg.pitch))
      if (yaw === player.yaw && pitch === player.pitch) return
      Object.assign(player, { yaw, pitch })
      gesture(room, { type: 'pose', id: player.id, yaw, pitch }, player)
      return
    }
    if (msg.type === 'leave') {
      detach(ws, true)
      return
    }
    const result = room.action(player, msg, now)
    if (result === 'board') {
      // The owner uses card keys. Other seats only need the rack positions.
      // Existing tabs without compact support still receive a snapshot.
      if (msg.compact === true)
        send(ws, { type: 'board', turn: room.turn, hidden: [...player.hidden] })
      else snapshot(room, player)
      gesture(
        room,
        { type: 'reach', id: player.id, at: now, turn: room.turn, folded: room.foldedMask(player) },
        player,
      )
    } else if (result) broadcast(room)
  })
  ws.on('close', () => detach(ws, false))
})
setInterval(() => {
  for (const r of rooms.values()) {
    if (r.tick()) broadcast(r)
    if (!r.players.some((p) => !p.bot)) destroyRoom(r)
  }
  for (const [s, { room, player }] of sessions)
    if (!room.players.includes(player)) sessions.delete(s)
}, 80).unref()
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) ws.terminate()
    else {
      ws.alive = false
      ws.ping()
    }
  }
}, 20000).unref()
server.listen(
  Number(process.env.PORT) || 3000,
  process.argv.includes('--dev') || process.argv.includes('--local') ? '127.0.0.1' : '0.0.0.0',
  () => console.log('Listening on port', server.address().port),
)
