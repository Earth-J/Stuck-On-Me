import { randomInt, randomUUID } from 'node:crypto'
import catalog from './catalog.json' with { type: 'json' }

import custom from './custom.json' with { type: 'json' }

const cards = { ...catalog.cards, ...custom.cards }
const packs = [...catalog.packs, ...custom.packs]
const summary = (p) => ({
  id: p.id,
  name: p.name,
  count: p.keys.length,
  image: p.keys[0],
  ...(p.isNew ? { isNew: true } : {}),
})
export const menu = packs.map(summary)
export function packPreview(id, room) {
  const pack = packs.find((p) => p.id === id) ?? room?.workshop.get(id)
  if (!pack) return
  const index = pack.cards || cards
  return pack.keys.map((key) => ({ key, name: index[key].name }))
}
const options = {
  pack: packs.map((p) => p.id),
  rounds: [1, 3, 5],
  seconds: [30, 60, 90],
  lives: [1, 3],
  size: [12, 18, 24],
}
const botNames = ['มะเขือเทศ', 'กัมมี่', 'เจ้าลูกสน', 'ขนมปัง', 'บ๊อบบี้', 'พุดดิ้ง', 'คาราเมล', 'ช็อกโก้']
const botLooks = [7, 6, 4, 2, 8, 5, 3, 1]
export const clean = (s, n) =>
  typeof s === 'string'
    ? Array.from(s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim())
        .slice(0, n)
        .join('')
    : ''
export const validLook = (n) => Number.isInteger(n) && n >= 1 && n <= 8
function shuffle(list) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
const quickBonus = (questions) => (questions < 7 ? 2 : 0)
export function pointsFor(place, questions) {
  const base = place === 1 ? 5 : place === 2 ? 3 : 2
  return base + quickBonus(questions)
}
function seat(profile, bot = false) {
  return {
    id: randomUUID(),
    name: profile.name,
    look: profile.look,
    bot,
    score: 0,
    online: true,
    yaw: 0,
    pitch: 0,
    identity: profile.identity,
    status: 'waiting',
    lives: 0,
    hidden: new Set(),
    rackOrder: [],
    clues: [],
    tried: [],
  }
}
const animals = new Set(
  packs.filter((p) => ['animals', 'bugs'].includes(p.id)).flatMap((p) => p.keys),
)
const food = new Set(packs.find((p) => p.id === 'fruitveg').keys)
const flying = new Set('Owl Butterfly Bee Flamingo Parrot Bat Ladybug Eagle'.split(' '))
const water = new Set(
  'Fish Frog Octopus Turtle Whale Crab Crocodile Shark Jellyfish Hippo Seal Dolphin Seahorse'.split(
    ' ',
  ),
)
// Every automatic question describes a public property of the board. Only the
// server evaluates the secret. Positional questions allow every deck to be solved.
function questions(deck, cards) {
  const all = [
    ['เป็นสัตว์หรือแมลงไหม?', (k) => animals.has(k)],
    ['เป็นผักหรือผลไม้ไหม?', (k) => food.has(k)],
    ['เป็นสัตว์ที่อยู่ในน้ำหรือครึ่งบกครึ่งน้ำไหม?', (k) => water.has(cards[k].en)],
    ['เป็นสัตว์บินได้ไหม?', (k) => flying.has(cards[k].en)],
    ['ชื่อภาษาอังกฤษยาวเกิน 5 ตัวไหม?', (k) => cards[k].en.length > 5],
    ['ชื่ออังกฤษขึ้นต้นด้วย A ถึง M ไหม?', (k) => /^[a-m]/i.test(cards[k].en)],
    ['ชื่อภาษาไทยมีสระ า ไหม?', (k) => cards[k].name.includes('า')],
  ].filter((_, i) => {
    if (i === 2 || i === 3) return deck.every((k) => packs[1].keys.includes(k))
    if (i === 4 || i === 5) return deck.every((k) => !!cards[k].en)
    return true
  })
  for (let step = 1; step < deck.length; step *= 2) {
    const indices = deck.map((_, i) => i + 1).filter((i) => ((i - 1) & step) === 0)
    all.push([
      step === 1 ? 'อยู่บนการ์ดเลขคี่ไหม?' : 'อยู่ในกลุ่มเลข ' + indices.join(', ') + ' ไหม?',
      (k) => indices.includes(deck.indexOf(k) + 1),
    ])
  }
  return all
    .map(([label, test], i) => ({ id: i, label, yes: deck.filter((k) => test(k)) }))
    .filter((q) => q.yes.length && q.yes.length < deck.length)
}
export class Room {
  constructor(code, kind) {
    this.code = code
    this.kind = kind
    this.phase = 'lobby'
    this.players = []
    this.deck = []
    this.workshop = new Map()
    this.cardIndex = cards
    this.round = 0
    this.turn = 0
    this.config = { pack: 'mixed', rounds: 3, seconds: 60, lives: 1, size: 24 }
  }
  get humans() {
    return this.players.filter((p) => !p.bot && p.online)
  }
  get active() {
    return this.players.find((p) => p.id === this.asker)
  }
  add(profile) {
    const previous = this.players.find((p) => profile.identity && profile.identity === p.identity)
    if (previous) {
      previous.online = true
      previous.since = null
      return previous
    }
    if (this.phase !== 'lobby') throw Error('เกมเริ่มแล้ว รอให้เพื่อนกลับไปที่ห้องก่อน')
    if (this.players.length >= 8) throw Error('ห้องนี้เต็มแล้ว')
    const player = seat(profile)
    this.players.push(player)
    if (!this.host || this.humans.length === 1) this.host = player.id
    return player
  }
  disconnect(p, leaving = false, now = Date.now()) {
    p.online = false
    p.yaw = p.pitch = 0
    p.since = now
    if (this.host === p.id && this.humans.length) this.host = this.humans[0].id
    if (!leaving) return
    const next = this.players.indexOf(p)
    this.players = this.players.filter((q) => q !== p)
    if (this.host === p.id) this.host = this.humans[0]?.id
    if (this.phase !== 'lobby' && this.players.length < 2) this.reset()
    else if (this.phase === 'play') {
      if (this.asker === p.id) this.advance(now, next)
      else if (!this.event && !this.guessing) this.lastChance = this.contenders().length === 1
    }
  }
  bots(n) {
    this.players = this.players.filter((p) => !p.bot)
    const count = Math.min(8 - this.players.length, n)
    for (let i = 0; i < count; i++) {
      this.players.push(seat({ name: botNames[i], look: botLooks[i] }, true))
    }
  }
  reset() {
    this.phase = 'lobby'
    this.lastChance = false
    this.deck = []
    this.cardIndex = cards
    this.round = this.played = 0
    this.asker = this.event = this.question = null
    this.guessing = null
    this.deadline = null
    this.dealAt = null
    for (const p of this.players)
      Object.assign(p, {
        score: 0,
        gained: 0,
        questions: 0,
        finish: null,
        turns: 0,
        missedAt: null,
        status: 'waiting',
        card: null,
        hidden: new Set(),
        rackOrder: [],
        clues: [],
        tried: [],
        lives: 0,
      })
  }
  deal(now = Date.now()) {
    // Lock the compass for the whole round, including any vacated places.
    this.seatCount = this.players.length
    const pack = this.workshop.get(this.config.pack) ?? packs.find((p) => p.id === this.config.pack)
    this.cardIndex = pack.cards || cards
    this.deck = shuffle(pack.keys).slice(0, this.config.size)
    this.prompts = questions(this.deck, this.cardIndex)
    const draw = shuffle(this.deck)
    this.players.forEach((p, i) => {
      Object.assign(p, {
        card: draw[i],
        seat: i,
        lives: this.config.lives,
        status: 'playing',
        hidden: new Set(),
        rackOrder: shuffle(this.deck.map((_, index) => index)),
        tried: [],
        clues: [],
        gained: 0,
        missedAt: null,
        turns: 0,
        finish: null,
        questions: 0,
      })
    })
    this.dealAt = now
    this.round++
    this.lastChance = false
    this.played = 0
    this.phase = 'play'
    this.event = null
    this.asker = null
    this.advance(now, this.round - 1)
  }
  contenders() {
    return this.players.filter((p) => p.status === 'playing')
  }
  advance(now, start) {
    this.guessing = this.event = null
    this.question = null
    this.turn++
    const left = this.contenders()
    this.lastChance = left.length === 1
    if (!left.length) {
      this.phase = this.round >= this.config.rounds ? 'final' : 'results'
      this.deadline = this.asker = null
      return
    }
    const index = start ?? this.players.indexOf(this.active) + 1
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[(index + i) % this.players.length]
      if (p.status !== 'playing') continue
      this.asker = p.id
      p.turns++
      this.deadline =
        Math.max(now, (this.dealAt ?? -Infinity) + 5500) +
        (p.bot ? 3200 : this.config.seconds * 1000)
      this.botThinking = p.bot
      break
    }
  }
  guess(p, key, now) {
    // The active guess handler uses a five-second lock. Do not publish results
    // until the lock has expired, even on the final guess of a round.
    this.guessing = { player: p.id, key, at: now }
    this.question = null
    this.deadline = now + 5000
  }
  reveal(p, now) {
    const { key } = this.guessing
    this.guessing = null
    const correct = key === p.card
    if (correct) {
      p.status = 'won'
      p.finish = ++this.played
      p.gained = pointsFor(p.finish, p.questions)
      p.score += p.gained
    } else {
      p.missedAt = now
      p.tried.push(key)
      p.hidden.add(key)
      // The final seat gets a single guess, even on a multiple-life table.
      if (--p.lives === 0 || this.lastChance) p.status = 'out'
    }
    this.event = {
      id: randomUUID(),
      at: now,
      name: p.name,
      correct,
      key,
      gained: p.gained,
      bonus: correct ? quickBonus(p.questions) : 0,
      finish: p.finish,
      player: p.id,
    }
    const lastMiss = !correct && p.lives > 0 && this.lastChance
    this.deadline = now + (correct ? 4600 : lastMiss ? 4000 : p.lives ? 2600 : 5600)
  }
  pass(p, now) {
    // Count completed passes and timeouts, not speech, card flips or guesses.
    p.questions++
    if (this.lastChance) p.status = 'passed'
    this.advance(now)
  }
  ask(p, prompt) {
    const answer = prompt.yes.includes(p.card)
    p.clues.push({ id: prompt.id, answer })
    if (this.kind === 'solo') this.question = { text: prompt.label, answer }
  }
  tick(now = Date.now()) {
    let changed = false
    for (const p of this.players.slice())
      if (!p.online && now - p.since >= 45000) {
        this.disconnect(p, true, now)
        changed = true
      }
    if (this.phase !== 'play' || !this.humans.length) return changed
    if (this.dealAt != null) {
      if (now < this.dealAt + 5500) return changed
      this.dealAt = null
      changed = true
    }
    const p = this.active
    if (this.guessing || this.event) {
      if (now < this.deadline) return changed
      if (this.guessing) this.reveal(p, now)
      else this.advance(now)
      return true
    }
    if (p.bot && this.botThinking && now >= this.deadline - 2600) {
      this.botThinking = false
      const list = this.availablePrompts(p)
      if (list.length) this.ask(p, list[randomInt(Math.min(4, list.length))])
      return true
    }
    if (now < this.deadline) return changed
    if (p.bot) {
      // Guess only among cards consistent with the clues seen by this bot.
      const possible = this.possible(p)
      if (possible.length === 1 || p.turns >= 3 || this.lastChance) {
        this.guess(p, possible[randomInt(possible.length)], now)
        return true
      }
    }
    this.pass(p, now)
    return true
  }
  possible(p) {
    const known = new Set(this.players.filter((q) => q !== p).map((q) => q.card))
    return this.deck.filter(
      (k) =>
        !known.has(k) &&
        !p.tried.includes(k) &&
        p.clues.every((c) => {
          const prompt = this.prompts.find((q) => q.id === c.id)
          return prompt.yes.includes(k) === c.answer
        }),
    )
  }
  availablePrompts(p) {
    const choices = this.possible(p)
    return this.prompts.filter(
      (q) => choices.some((k) => q.yes.includes(k)) && choices.some((k) => !q.yes.includes(k)),
    )
  }
  action(p, msg, now = Date.now()) {
    const { type, key, value } = msg
    const host = p.id === this.host
    if (host && type === 'reset') {
      this.reset()
      return true
    }
    if (this.players.length < 2 && (type === 'next' || type === 'again')) return false
    if (host && type === 'next' && this.phase === 'results') {
      this.deal(now)
      return true
    }
    if (host && type === 'again' && this.phase === 'final') {
      this.reset()
      this.deal(now)
      return true
    }
    if (this.phase === 'lobby') {
      if (type === 'look' && validLook(value)) {
        p.look = value
        return true
      }
      if (!host) return false
      if (
        type === 'option' &&
        typeof key === 'string' &&
        Object.hasOwn(options, key) &&
        (options[key].includes(value) || (key === 'pack' && this.workshop.has(value)))
      ) {
        this.config[key] = value
      } else if (type === 'bots' && Number.isInteger(value) && value >= 0 && value <= 7) {
        this.bots(value)
      } else if (
        type === 'start' &&
        this.players.length > 1 &&
        this.players.every((q) => q.online)
      ) {
        this.deal(now)
      } else return false
      return true
    }
    if (
      this.phase !== 'play' ||
      this.dealAt != null ||
      msg.turn !== this.turn ||
      now >= this.deadline ||
      this.guessing ||
      this.event
    )
      return false
    if (p.status !== 'playing') return false
    if (type === 'hide' && this.deck.includes(key) && !p.tried.includes(key)) {
      if (value) p.hidden.add(key)
      else p.hidden.delete(key)
      return 'board'
    }
    if (p !== this.active) return false
    // Voice tables never accept text or automatic question/answer commands.
    if (type === 'ask' && this.kind === 'solo' && !this.question && Number.isInteger(value)) {
      const prompt = this.availablePrompts(p).find((q) => q.id === value)
      if (!prompt) return false
      this.ask(p, prompt)
    } else if (type === 'pass') this.pass(p, now)
    else if (type === 'guess' && this.deck.includes(key) && !p.hidden.has(key)) {
      this.guess(p, key, now)
    } else return false
    return true
  }
  // Map each folded card through the player's secret per-round slot order so
  // peers see accurate 3D rack counts and reversals without learning which
  // cards were folded.
  foldedMask(player) {
    let mask = 0
    for (let i = 0; i < this.deck.length; i++) {
      const key = this.deck[i]
      if (!player.hidden.has(key)) continue
      // The owner's rack lifts the answer once it has been revealed.
      if (player.status !== 'playing' && player.card === key) continue
      const slot = player.rackOrder?.[i] ?? i
      mask |= 1 << slot
    }
    return mask
  }
  view(me) {
    const { phase, round, turn, config, host, asker, deadline, event, question } = this
    const reveal = phase === 'results' || phase === 'final'
    return {
      phase,
      round,
      turn,
      config,
      host,
      asker,
      deadline,
      lastChance: phase === 'play' && this.lastChance,
      stake: phase === 'play' && !event ? pointsFor(this.played + 1, me.questions) : undefined,
      event,
      guessing: this.guessing,
      dealAt: phase === 'play' ? this.dealAt : null,
      workshop: phase === 'lobby' ? Array.from(this.workshop.values(), summary) : undefined,
      wrapper:
        this.dealAt != null
          ? this.workshop.has(config.pack)
            ? summary(this.workshop.get(config.pack))
            : menu.find((p) => p.id === config.pack)
          : undefined,
      question,
      now: Date.now(),
      code: this.kind === 'web' ? this.code : null,
      kind: this.kind,
      me: me.id,
      deck: this.deck.map((key) => ({ key, name: this.cardIndex[key].name })),
      seatCount: phase === 'lobby' ? this.players.length : this.seatCount,
      players: this.players.map((p, index) => ({
        id: p.id,
        seat: phase === 'lobby' ? index : p.seat,
        yaw: p.yaw,
        pitch: p.pitch,
        discordId: this.kind === 'discord' ? p.identity?.slice('discord:'.length) : undefined,
        name: p.name,
        look: p.look,
        score: p.score,
        gained: p.gained,
        finish: reveal ? p.finish : undefined,
        questions: reveal ? p.questions : undefined,
        lastGuess: reveal ? p.tried.at(-1) : undefined,
        missedAt: phase === 'play' ? p.missedAt : undefined,
        online: p.online,
        bot: p.bot,
        lives: p.lives,
        status: p.status,
        folded: phase === 'play' && p !== me ? this.foldedMask(p) : undefined,
        card: reveal || me !== p || p.status !== 'playing' ? p.card : null,
      })),
      hidden: [...me.hidden],
      tried: me.tried,
      prompts:
        this.kind === 'solo' && this.active === me && !question && !event && !this.guessing
          ? this.availablePrompts(me)
              .slice(0, 6)
              .map(({ id, label }) => ({ id, label }))
          : [],
      clues: me.clues.map((c) => {
        const q = this.prompts.find((q) => q.id === c.id)
        return {
          label: q.label,
          answer: c.answer,
          exclude: this.deck.filter((k) => q.yes.includes(k) !== c.answer),
        }
      }),
    }
  }
}
