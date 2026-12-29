import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { startServer } from './server.mjs'
import { readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { readArchive } from '../server/workshop.js'

async function openClient(t, server) {
  const ws = new WebSocket(server.url.replace('http', 'ws') + '/ws')
  t.after(() => ws.terminate())
  await once(ws, 'open')
  const messages = []
  const receive = () => new Promise((resolve) => messages.push(resolve))
  const queue = []
  ws.on('message', (b) => {
    const data = JSON.parse(b)
    if (messages.length) messages.shift()(data)
    else queue.push(data)
  })
  const next = async () => (queue.length ? queue.shift() : receive())
  const send = (data) => ws.send(JSON.stringify(data))
  const enter = async (data) => {
    send(data)
    const session = await next()
    assert.equal(session.type, 'session')
    const message = await next()
    return { state: message.state, session: session.value }
  }
  return { ws, send, next, enter }
}

function archive(image = 'img/card.webp', title = 'ชุดทดสอบ') {
  const items = Array.from({ length: 24 }, (_, i) => ({ name: 'รูป ' + i, image }))
  return Buffer.from(
    zipSync({
      '123/pack.json': strToU8(JSON.stringify({ title, items })),
      '123/img/card.webp': readFileSync('public/cards/48735c4fae.webp'),
    }),
  )
}
test('Workshop validates archives and never reads paths outside the pack', async () => {
  await assert.rejects(readArchive(Buffer.from('bad zip')))
  await assert.rejects(readArchive(archive('../img/card.webp')), /ภายในแพ็ก/)
  await assert.rejects(readArchive(archive('missing.webp')), /ไม่พบไฟล์/)
  await assert.rejects(
    readArchive(Buffer.from(zipSync({ 'pack.json': strToU8('{}'), 'B/pack.json': strToU8('{}') }))),
    /หนึ่งไฟล์/,
  )
})

test(
  'Workshop is scoped to a lobby, follows host transfer, and revokes files',
  { timeout: 20000 },
  async (t) => {
    const server = await startServer(3218)
    t.after(server.stop)
    const join = async (code) => {
      const { send, next, enter } = await openClient(t, server)
      const { session, state } = await enter(code ? { type: 'join', code } : { type: 'create' })
      const headers = { Authorization: 'Bearer ' + session, 'Content-Type': 'application/zip' }
      const api = (path, method = 'GET', body) =>
        fetch(server.url + '/api/' + path, { method, headers, body })
      return { send, next, api, code: state.code }
    }
    const host = await join(),
      peer = await join(host.code),
      other = await join()
    await host.next()
    const body = archive()
    assert.equal((await peer.api('workshop', 'POST', body)).status, 403)
    const upload = await host.api('workshop', 'POST', body)
    assert.equal(upload.status, 201)
    const { id } = await upload.json()
    const added = (await peer.next()).state.workshop[0]
    assert.deepEqual(added, (await host.next()).state.workshop[0])
    assert.equal(added.id, id)
    assert.equal(added.count, 24)
    assert.ok(!(await (await other.api('packs')).json()).some((p) => p.id === id))
    assert.equal((await other.api('packs/' + id)).status, 404)
    assert.equal((await peer.api('packs/' + id)).status, 200)
    assert.equal((await peer.api('workshop/' + id, 'DELETE')).status, 403)
    const url = server.url + '/cards/' + added.image + '.webp'
    assert.equal((await fetch(url)).headers.get('content-type'), 'image/webp')
    host.send({ type: 'option', key: 'pack', value: id })
    assert.equal((await peer.next()).state.config.pack, id)
    await host.next()
    host.send({ type: 'start' })
    const a = (await host.next()).state,
      b = (await peer.next()).state
    assert.equal(a.wrapper.id, id)
    assert.ok(a.deck.every((c) => c.name.startsWith('รูป ')))
    assert.equal(a.players[0].card, null)
    assert.ok(b.players[0].card)
    assert.equal((await host.api('workshop/' + id, 'DELETE')).status, 403)
    host.send({ type: 'reset' })
    await peer.next()
    host.send({ type: 'leave' })
    await peer.next()
    assert.equal((await peer.api('workshop/' + id, 'DELETE')).status, 204)
    assert.equal((await peer.next()).state.config.pack, 'mixed')
    assert.equal((await fetch(url)).status, 404)
    const second = await other.api('workshop', 'POST', body)
    assert.equal(second.status, 201)
    const key = (await other.next()).state.workshop[0].image
    other.send({ type: 'leave' })
    await other.next()
    assert.equal((await fetch(server.url + '/cards/' + key + '.webp')).status, 404)
  },
)
test('WebSocket play, reconnection and Discord separation', { timeout: 26000 }, async (t) => {
  const server = await startServer(3208)
  t.after(server.stop)
  const client = () => openClient(t, server)
  assert.equal((await fetch(server.url + '/health')).status, 200)
  const a = await client(),
    b = await client()
  const { state: room } = await a.enter({ type: 'create', name: 'A' })
  const { session } = await b.enter({ type: 'join', code: room.code, name: 'B' })
  assert.equal((await a.next()).state.players.length, 2)
  a.send({ type: 'start' })
  const sa = (await a.next()).state,
    sb = (await b.next()).state
  assert.equal(sa.players[0].card, null)
  assert.ok(sb.players[0].card)
  assert.equal(sb.players[1].card, null)
  assert.deepEqual(
    sa.players.map((p) => p.seat),
    [0, 1],
  )
  assert.deepEqual(
    sb.players.map((p) => p.seat),
    [0, 1],
  )
  a.send({ type: 'pose', yaw: 'bad', pitch: 0 })
  a.send({ type: 'pose', yaw: 7, pitch: -1, id: sb.me })
  assert.deepEqual(await b.next(), { type: 'pose', id: sa.me, yaw: 1.2, pitch: -0.36 })
  b.send({ type: 'pose', yaw: 0.6, pitch: 0.14 })
  assert.deepEqual(await a.next(), { type: 'pose', id: sb.me, yaw: 0.6, pitch: 0.14 })
  assert.equal(sa.dealAt, sb.dealAt)
  a.send({ type: 'pass', turn: sa.turn })
  for (const peer of [a, b]) {
    const { state } = await peer.next()
    assert.equal(state.dealAt, null)
    assert.equal(state.asker, sa.me)
    assert.ok(state.now - sa.dealAt >= 5500)
  }
  a.send({ type: 'emote', id: sb.me, value: 7, turn: sa.turn })
  a.send({ type: 'emote', id: sb.me, value: 1, turn: sa.turn })
  const nod = await a.next()
  assert.deepEqual(nod, await b.next())
  assert.equal(nod.type, 'emote')
  assert.equal(nod.id, sa.me)
  assert.equal(nod.value, 1)
  a.send({ type: 'emote', value: 2, turn: sa.turn })
  a.send({ type: 'hide', key: sa.players[1].card, value: true, turn: sa.turn })
  assert.deepEqual((await a.next()).state.hidden, [sa.players[1].card])
  const reach = await b.next()
  assert.equal(reach.type, 'reach')
  assert.equal(reach.id, sa.me)
  assert.ok(Number.isFinite(reach.at))
  const folded = reach.folded
  assert.ok(folded > 0 && (folded & (folded - 1)) === 0 && folded < 1 << sa.deck.length)
  assert.deepEqual(reach, { type: 'reach', at: reach.at, id: sa.me, turn: sa.turn, folded })
  a.send({ type: 'hide', key: sa.players[1].card, value: false, turn: sa.turn, compact: true })
  assert.deepEqual(await a.next(), { type: 'board', turn: sa.turn, hidden: [] })
  assert.equal((await b.next()).folded, 0)
  a.send({
    type: 'hide',
    key: sa.players[1].card,
    value: true,
    turn: sa.turn,
    compact: true,
    id: sb.me,
    folded: 0,
  })
  assert.deepEqual((await a.next()).hidden, [sa.players[1].card])
  const again = await b.next()
  assert.equal(again.id, sa.me)
  assert.equal(again.folded, folded)
  a.send({ type: 'guess', key: sb.players[0].card, turn: sa.turn })
  for (const client of [a, b]) {
    const { state } = await client.next()
    assert.equal(state.guessing.key, sb.players[0].card)
    assert.equal(state.event, null)
    assert.equal(state.players[0].score, 0)
  }
  assert.equal((await b.next()).state.players[0].score, 7)
  await a.next()
  assert.equal((await b.next()).state.asker, sb.me)
  await a.next()
  b.ws.close()
  const absent = (await a.next()).state.players[1]
  assert.equal(absent.online, false)
  assert.equal(absent.yaw, 0)
  const c = await client()
  const resumed = await c.enter({ type: 'resume', value: session })
  assert.equal(resumed.state.me, sb.me)
  assert.equal(resumed.state.asker, sb.me)
  assert.equal(resumed.state.players[0].yaw, 1.2)
  assert.equal(resumed.state.players[0].folded, folded)
  assert.equal(resumed.state.players[0].rackOrder, undefined)
  assert.equal(resumed.state.players[1].card, null)
  assert.deepEqual(resumed.state.hidden, [])
  const token = async (code, instance) =>
    fetch(server.url + '/api/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, instance }),
    })
  assert.equal((await token('401', 'i-one')).status, 403)
  const discord = async (id, instance) => {
    const { ticket } = await (await token(id, instance)).json()
    return (await (await client()).enter({ type: 'discord', ticket, name: 'untrusted' })).state
  }
  const d = await discord('100', 'i-one')
  assert.equal(d.players[0].name, 'Player100')
  const together = await discord('101', 'i-one')
  assert.equal(together.host, d.me)
  assert.equal(together.players.length, 2)
  assert.deepEqual(
    together.players.map((p) => p.discordId),
    ['100', '101'],
  )
  const apart = await discord('101', 'i-two')
  assert.equal(apart.players.length, 1)
  const fake = await client()
  fake.send({ type: 'discord', ticket: 'invalid' })
  assert.equal((await fake.next()).type, 'error')
})
