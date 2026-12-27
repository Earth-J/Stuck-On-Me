import test from 'node:test'
import { gaze, moment, slump, stuffingTime } from '../src/motion.js'
import { play } from '../src/ui.js'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { gesture } from '../src/puppet.js'
import custom from '../server/custom.json' with { type: 'json' }
import { packFile, prepareDeck } from '../tools/import-pack.mjs'
import {
  mkdtempSync,
  copyFileSync,
  realpathSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Room, menu } from '../server/game.js'
import catalog from '../server/catalog.json' with { type: 'json' }
import { seatAngle, wrap, headPose, lookAtSeat } from '../src/seating.js'

test('All eight puppets have matching head, jaw, arm and eye parts', () => {
  for (let i = 1; i <= 8; i++) {
    const glb = readFileSync(new URL('../public/friends/' + i + '.glb', import.meta.url))
    assert.equal(glb.toString('ascii', 0, 4), 'glTF')
    const scene = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
    const names = scene.nodes.filter((n) => n.mesh != null).map((n) => n.name)
    const expected = ['head', 'body', 'jaw', 'upperL', 'upperR', 'lowerL', 'lowerR']
    if ([1, 3, 4, 5, 7].includes(i)) expected.push('eyeL', 'eyeR')
    if ([1, 3, 5, 7].includes(i)) expected.push('lidL', 'lidR')
    for (const part of expected)
      assert.ok(names.includes(part), 'Missing ' + part + ' on puppet ' + i)
  }
})
test('Each emote moves the intended joints and settles after playback', () => {
  assert.ok(gesture(0, 0.4).jaw > 0.5)
  assert.ok(gesture(1, 0.1).nod > 0 && gesture(1, 0.35).nod < 0)
  assert.ok(gesture(2, 0.1).yaw > 0 && gesture(2, 0.35).yaw < 0)
  assert.ok(gesture(3, 0.59).clap > 0.9 && gesture(3, 0.78).clap < 0.05)
  assert.ok(gesture(4, 0.05).jaw > 0.8)
  assert.ok(gesture(5, 1).lift < 0)
  assert.equal(gesture(6, 1.2).peek, 1)
  for (let index = 0; index < 7; index++) {
    for (const value of Object.values(gesture(index, 3))) assert.ok(Math.abs(value) < 0.01)
  }
})
test('Reveal timing, slow motion and reduced movement use the shared room clock', () => {
  const state = { guessing: { at: 0, player: 'A' }, deadline: 3000 }
  assert.equal(moment(state, 1200, false).scale, 1)
  assert.equal(moment(state, 2100, false).scale, 1.1375)
  assert.equal(moment(state, 3000, false).scale, 1.55)
  assert.equal(moment(state, 3000, true).scale, 1)
  assert.deepEqual(gaze(485.25, 3), gaze(485.25, 3))
  assert.ok(Math.abs(stuffingTime(0.45) - 0.135) < 1e-8)
  assert.ok(Math.abs(stuffingTime(0.95) - 0.46) < 1e-8)
  assert.ok(Math.abs(stuffingTime(1.95) - 1.46) < 1e-8)
  const loser = { missedAt: 3000, status: 'out' }
  assert.equal(slump(loser, 3000), 0)
  assert.ok(slump(loser, 3700) > 0.97)
  assert.ok(slump(loser, 9000) < 0.01)
  const wrong = { event: { player: 'A', at: 3000, correct: false }, deadline: 5600 }
  assert.equal(moment(wrong, 4450, false).focus, 0)
  assert.equal(moment(wrong, 3500, true).shake, 0)
  assert.equal(moment(wrong, 3500, true).squash, 0)
})
test('The reveal never discloses a still playable card after losing a life', () => {
  const { room, host, guest, move } = setup()
  move(host, 'option', 3, 'lives')
  move(host, 'start')
  move(host, 'guess', null, guest.card)
  room.tick(room.deadline)
  const mine = room.view(host)
  const theirs = room.view(guest)
  const banner = (s) =>
    play(s, false, false).split('class="outcome"')[1].split('class="look-controls"')[0]
  assert.equal(mine.players[0].card, null)
  assert.equal(mine.event.key, guest.card)
  assert.ok(!banner(mine).includes(host.card))
  assert.ok(banner(mine).includes('เหลือ 2 ชีวิต'))
  assert.ok(banner(theirs).includes(host.card))
  assert.equal(mine.players[0].missedAt, theirs.players[0].missedAt)
  assert.equal(mine.players[0].missedAt, mine.event.at)
})
test('Every observer sees the same seat, inward torso and target after rotation', () => {
  for (let n = 2; n <= 8; n++)
    for (let eye = 0; eye < n; eye++)
      for (let seat = 0; seat < n; seat++) {
        const a = seatAngle(seat, eye, n)
        assert.ok(Math.abs(wrap(a + (eye * 2 * Math.PI) / n - seatAngle(seat, 0, n))) < 1e-8)
        assert.ok(Math.abs(Math.sin(a) + Math.sin(-a)) < 1e-8)
        for (let target = 0; target < n; target++)
          if (target !== seat) {
            const b = seatAngle(target, eye, n)
            const toward = Math.atan2(Math.sin(b) - Math.sin(a), Math.cos(a) - Math.cos(b))
            assert.ok(Math.abs(wrap(toward - (-a + lookAtSeat(seat, target, n)))) < 1e-8)
          }
      }
  assert.deepEqual(headPose({ yaw: 0.5, pitch: -0.2 }, null, 8, 0, 3), {
    horizontal: -0.5,
    vertical: -0.2,
  })
})
test('Leaving during a game leaves an empty seat until the next deal', () => {
  const { room, host, guest } = setup()
  const c = room.add({ name: 'c', look: 4 })
  room.deal()
  room.disconnect(guest, true)
  const s = room.view(c)
  assert.equal(s.seatCount, 3)
  assert.deepEqual(
    s.players.map((p) => p.seat),
    [0, 2],
  )
  assert.equal(s.asker, host.id)
})

function setup() {
  const room = new Room('123456', 'web')
  const host = room.add({ name: 'A', look: 3 })
  const guest = room.add({ name: 'B', look: 7 })
  const move = (p, type, value, key) => {
    const moved = room.action(
      p,
      { type, key, value, turn: room.turn },
      type === 'start' ? -500 : 5000,
    )
    if (moved && type === 'start') room.tick(5000)
    return moved
  }
  return { room, host, guest, move }
}
test('Intro locks the table only during the deal and preserves the entire turn', () => {
  const { room, host, guest } = setup()
  room.deal(100)
  assert.equal(room.view(host).dealAt, 100)
  assert.equal(room.view(guest).dealAt, 100)
  assert.equal(room.deadline, 65600)
  assert.equal(room.action(host, { type: 'pass', turn: room.turn }, 5599), false)
  assert.equal(room.tick(5599), false)
  assert.equal(room.tick(5600), true)
  const snapshot = { ...room.view(host), now: 5600 }
  assert.equal(snapshot.dealAt, null)
  assert.match(play(snapshot, false, false), /ตาเล่นของคุณ/)
  assert.doesNotMatch(play({ ...room.view(guest), now: 5600 }, false, false), /ตาเล่นของคุณ/)
  assert.doesNotMatch(play({ ...snapshot, now: 8800 }, false, false), /ตาเล่นของคุณ/)
  assert.ok(room.action(host, { type: 'pass', turn: room.turn }, 5601))
})
test('Offline packs use local images, unique names and language fallback', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-test-')))
  const dest = join(root, 'example.webp'),
    file = join(root, 'pack.json')
  t.after(() => {
    for (const p of [dest, file]) if (existsSync(p)) unlinkSync(p)
    rmdirSync(root)
  })
  copyFileSync('public/cards/' + catalog.packs[0].keys[0] + '.webp', dest)
  const pack = {
    title: { th: 'ชุดทดสอบ', en: 'Test' },
    items: Array.from({ length: 24 }, (_, i) => ({
      name: { en: 'Card ' + i },
      image: 'example.webp',
    })),
  }
  pack.items[0].name = { th: 'แมว' }
  const save = () => writeFileSync(file, JSON.stringify(pack))
  save()
  const prepared = await prepareDeck(root)
  assert.equal(prepared.pack.keys.length, 24)
  assert.equal(prepared.pack.name, 'ชุดทดสอบ')
  assert.equal(prepared.entries[0].name, 'แมว')
  assert.equal(prepared.entries[1].name, 'Card 1')
  assert.throws(() => packFile(root, '../example.webp', 123))
  assert.throws(() => packFile(root, 'https://example.org/file.jpg', 123))
  pack.items[1] = pack.items[0]
  save()
  await assert.rejects(prepareDeck(root), /ชื่อการ์ดซ้ำ/)
  pack.items.pop()
  save()
  await assert.rejects(prepareDeck(root), /24–60/)
})
test('All prepared decks contain usable artwork and Thai labels', () => {
  assert.equal(menu.length, 21 + custom.packs.length)
  for (const pack of custom.packs) {
    assert.ok(pack.keys.length >= 24 && pack.keys.length <= 60)
    for (const key of pack.keys)
      assert.ok(custom.cards[key]?.name && existsSync('public/cards/' + key + '.webp'))
  }
  assert.equal(Object.keys(catalog.cards).length, 730)
  for (const p of catalog.packs) {
    assert.ok(p.keys.length >= 24)
    assert.equal(new Set(p.keys.map((k) => catalog.cards[k].name)).size, p.keys.length)
    for (const k of p.keys) assert.ok(existsSync('public/cards/' + k + '.webp'))
  }
})
test('Only the host can configure the game, up to 8 seats', () => {
  const { room, host, guest, move } = setup()
  assert.equal(move(guest, 'start'), false)
  assert.equal(move(guest, 'option', 3, 'lives'), false)
  assert.equal(move(host, 'option', 31, 'rounds'), false)
  assert.equal(move(host, 'option', 24, 'size'), true)
  move(host, 'bots', 7)
  assert.equal(room.players.length, 8)
  assert.throws(() => room.add({ name: 'C' }))
  move(host, 'start')
  assert.equal(room.deck.length, 24)
  assert.equal(new Set(room.players.map((p) => p.card)).size, 8)
  assert.equal(move(host, 'option', 12, 'size'), false)
})
test('Secret cards are redacted and hidden tiles are private and reversible', () => {
  const { room, host, guest, move } = setup()
  move(host, 'start')
  assert.equal(room.view(host).players[0].card, null)
  assert.equal(room.view(guest).players[0].card, host.card)
  assert.equal(move(guest, 'guess', null, guest.card), false)
  assert.equal(move(host, 'hide', true, guest.card), 'private')
  assert.deepEqual(room.view(guest).hidden, [])
  assert.equal(move(host, 'guess', null, guest.card), false)
  move(host, 'hide', false, guest.card)
  assert.deepEqual(room.view(host).hidden, [])
  assert.equal(move(host, 'guess', null, 'missing'), false)
})
test('Discord and browser tables use voice only and reject stale game actions', () => {
  for (const kind of ['web', 'discord']) {
    const { room, host, guest, move } = setup()
    room.kind = kind
    move(host, 'start')
    const turn = room.turn
    assert.equal(move(host, 'ask', 'กินได้ไหม'), false)
    assert.equal(move(host, 'ask', 1), false)
    assert.equal(move(guest, 'reply', 'no'), false)
    assert.deepEqual(room.view(host).prompts, [])
    assert.equal(room.view(host).question, null)
    room.tick(room.deadline)
    assert.equal(room.active, guest)
    assert.equal(room.action(guest, { type: 'pass', turn }, 5000), false)
  }
})
test('Wrong guess uses exactly one life, scoring, results and rematch', () => {
  const { room, host, guest, move } = setup()
  move(host, 'option', 3, 'lives')
  move(host, 'option', 1, 'rounds')
  move(host, 'start')
  move(host, 'guess', null, guest.card)
  assert.equal(room.deadline, 8000)
  assert.equal(room.view(host).players[0].card, null)
  assert.equal(move(host, 'pass'), false)
  assert.equal(move(host, 'guess', null, host.card), false)
  assert.equal(room.tick(7999), false)
  assert.equal(host.lives, 3)
  room.tick(room.deadline)
  assert.equal(room.event.correct, false)
  assert.equal(room.active, host)
  room.tick(room.deadline)
  assert.equal(host.lives, 2)
  assert.equal(room.view(host).players[0].card, null)
  move(guest, 'guess', null, guest.card)
  assert.equal(guest.score, 0)
  room.tick(room.deadline)
  assert.equal(room.event.correct, true)
  room.tick(room.deadline)
  assert.equal(guest.score, 100)
  assert.equal(move(host, 'guess', null, guest.card), false)
  move(host, 'guess', null, host.card)
  room.tick(room.deadline)
  assert.equal(room.phase, 'play')
  room.tick(room.deadline)
  assert.equal(host.score, 85)
  assert.equal(room.phase, 'final')
  assert.equal(room.view(host).players[0].card, host.card)
  assert.ok(move(host, 'again'))
  assert.equal(room.round, 1)
  assert.equal(guest.score, 0)
  assert.equal(host.hidden.size, 0)
})
test('Solo practice has solvable questions, bot turns and three rounds', () => {
  const r = new Room('practice', 'solo')
  const me = r.add({ name: 'A', look: 1 })
  r.bots(3)
  r.deal()
  for (let n = 1; n <= 3; n++) {
    r.tick(r.dealAt + 5500)
    for (let i = 0; i < 60 && r.phase === 'play'; i++) {
      if (r.guessing || r.event) r.tick(r.deadline)
      else if (r.active.bot) {
        r.tick(r.deadline - 2100)
        r.tick(r.deadline)
      } else {
        const q = r.view(me).prompts[0]
        const guess = r.possible(me)
        assert.ok(guess.includes(me.card))
        if (guess.length === 1) r.action(me, { type: 'guess', key: guess[0], turn: r.turn })
        else {
          assert.ok(q)
          r.action(me, { type: 'ask', value: q.id, turn: r.turn })
          assert.ok(r.possible(me).length < guess.length)
          r.action(me, { type: 'pass', turn: r.turn })
        }
      }
    }
    assert.equal(me.status, 'won')
    assert.equal(r.phase, n === 3 ? 'final' : 'results')
    if (n < 3) r.action(me, { type: 'next' })
  }
})
test('Disconnected seats expire and transfer host without blocking play', () => {
  const { room, host, guest, move } = setup()
  move(host, 'start')
  room.disconnect(host, false, 5001)
  assert.equal(room.host, guest.id)
  room.tick(51000)
  assert.equal(room.players.length, 1)
  assert.equal(room.phase, 'lobby')
})
