import '@fontsource/mitr/thai-400.css'
import '@fontsource/mitr/thai-500.css'
import '@fontsource/mitr/thai-600.css'
import '@fontsource/mitr/latin-500.css'
import '@fontsource/mitr/latin-600.css'
import './style.css'
import './room.css'
import './table.css'
import { embedded, identify, connect, invite, speakers } from './connection.js'
import {
  home,
  how,
  i,
  e,
  art,
  face,
  act,
  iconBtn,
  lobby,
  play,
  results,
  ranking,
  boardHint,
  foldedCards,
} from './ui.js'
import { workshop } from './workshop.js'

const $ = (s) => document.querySelector(s)
const app = $('#app'),
  splash = $('.splash'),
  modal = $('#modal')
let manager
modal.addEventListener('cancel', (event) => {
  event.preventDefault()
  close()
})
const upright = matchMedia('(orientation:portrait)')
function updateOrientation() {
  const blocked = document.documentElement.classList.contains('phone') && upright.matches
  if (blocked && modal.open) close()
  app.inert = blocked || splash.isConnected
}
upright.addEventListener('change', updateOrientation)
updateOrientation()
async function revealMenu() {
  if (!splash.isConnected || splash.classList.contains('leaving')) return
  // Give the canvas a paint before fading. Only wait for the overlay's
  // own animation, never its looping children. Reduced motion has no fade.
  await new Promise(requestAnimationFrame)
  splash.classList.add('leaving')
  await Promise.allSettled(splash.getAnimations().map((animation) => animation.finished))
  splash.remove()
  updateOrientation()
}
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
const save = (key, val) => {
  try {
    localStorage.setItem(key, JSON.stringify(val))
  } catch {}
}
let profile = read('player', { name: 'ผู้เล่น' + Math.floor(100 + Math.random() * 900), look: 1 })
const savedSpeed = read('look-speed', 100)
let lookSpeed =
  Number.isInteger(savedSpeed) && savedSpeed >= 25 && savedSpeed <= 250 ? savedSpeed : 100
let sound = read('audio', true),
  state,
  packs = [],
  selecting = false,
  clockOffset = 0,
  toastTimer,
  selectedLook
const emotes = ['Laugh', 'Yes', 'No', 'Bravo', 'Surprise', 'Sigh', 'Peek']
const labels = ['หัวเราะ', 'พยักหน้า', 'ส่ายหน้า', 'ปรบมือ', 'ตกใจ', 'ถอนหายใจ', 'แอบดู']
const sounds = {}
function effect(name, offset = 0, volume = 0.43) {
  if (!sound || app.inert) return
  const sample = (sounds[name] ??= new Audio('/sfx/' + name + '.wav'))
  sample.volume = volume
  sample.currentTime = offset
  sample.play().catch(() => {})
}
function toast(text) {
  clearTimeout(toastTimer)
  $('#toast').textContent = text
  $('#toast').classList.add('show')
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2900)
}
const dealTimers = []
function openingSounds(age) {
  for (const [ms, key, gain] of [
    [770, 'rip', 0.55],
    [1700, 'deal', 0.36],
    [2820, 'deal', 0.27],
    [3900, 'slap', 0.22],
    [4510, 'slap', 0.36],
  ]) {
    if (age > ms + 160) continue
    dealTimers.push(
      setTimeout(
        () => {
          if (state?.dealAt != null && !document.hidden) effect(key, 0, gain)
        },
        Math.max(0, ms - age),
      ),
    )
  }
}
let tensionTimer
function stopRoll() {
  for (const timer of dealTimers.splice(0)) clearTimeout(timer)
  sounds.rip?.pause()
  sounds.deal?.pause()
  clearTimeout(tensionTimer)
  sounds.roll?.pause()
  sounds.tension?.pause()
}
function close() {
  manager?.dispose()
  manager = null
  modal.close()
  modal.innerHTML = ''
}
function dialog(title, body) {
  modal.innerHTML =
    '<div class="between"><h3>' + title + '</h3>' + iconBtn('close', 'X', 'ปิด') + '</div>' + body
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
function confirm(title, copy, cmd, label = 'ยืนยัน') {
  dialog(
    title,
    '<div class="confirm">' +
      copy +
      '</div><div class="actions">' +
      act('close', 'ยกเลิก', 'cream primary') +
      act(cmd, label, 'yellow primary') +
      '</div>',
  )
}
function count() {
  const el = $('#count')
  if (!el) return
  const left = Math.max(0, Math.ceil((state.deadline - Date.now() - clockOffset) / 1000))
  if (el.textContent !== String(left)) el.textContent = left
  el.parentElement.classList.toggle('hurry', left < 8)
}
setInterval(count, 250)
const canvas = document.createElement('canvas')
canvas.className = 'room-canvas'
canvas.setAttribute('aria-hidden', 'true')
// Pointer lock needs a connected target even while the first models are loading.
document.body.prepend(canvas)
const stage = import('./stage.js')
  .then((mod) =>
    mod.initStage(
      canvas,
      (yaw, pitch) => send({ type: 'pose', yaw, pitch }),
      speakers,
      toast,
      () => lookSpeed / 100,
    ),
  )
  .catch((err) => {
    console.warn('3D fallback', err)
    return null
  })
function render() {
  updateOrientation()
  const s = state
  const mode = s?.phase || 'home'
  const library = [...(s?.workshop || []), ...packs]
  manager?.update(library, s)
  document.body.dataset.screen = mode
  if (s?.guessing || s?.event) document.body.dataset.guessing = s.asker === s.me ? 'self' : 'friend'
  else delete document.body.dataset.guessing
  const previous = $('.tray')?.scrollTop || 0
  app.innerHTML =
    mode === 'home'
      ? home(profile, sound, embedded)
      : mode === 'lobby'
        ? lobby(s, library, sound)
        : mode === 'play'
          ? play(s, sound, selecting)
          : results(s, sound)
  const thinking = $('.locked .guess-bubble')
  if (thinking) {
    const spoken = thinking.querySelector('.spoken-guess')
    spoken.classList.toggle('long', spoken.textContent.length > 18)
    const show = () => thinking.classList.add('show-word')
    const wait = 2000 - (s.now - s.guessing.at + performance.now() - s.received)
    if (wait <= 0) show()
    else setTimeout(show, wait)
  }
  const banner = $('.my-turn')
  if (banner) {
    const remaining =
      2200 - (performance.now() - s.received + s.now - (s.deadline - s.config.seconds * 1000))
    if (remaining <= 0) banner.remove()
    else setTimeout(() => banner.remove(), remaining)
  }
  if ($('.tray')) $('.tray').scrollTop = previous
  const el = $('.stage')
  document.body.classList.toggle('selecting', selecting)
  const mounted = stage
    .then((room) => {
      if (!el || el.isConnected) return room?.mount(el ? app : null, s)
    })
    .catch((err) => {
      console.warn('Using portraits', err)
      stage.then((room) => room?.release())
      document.body.classList.remove('immersive')
      el?.classList.remove('ready')
    })
  if (splash.isConnected) {
    // A saved browser session may replace the menu during startup.
    const screen = app.firstElementChild
    mounted.then(() => {
      if (screen?.isConnected) revealMenu()
    })
  }
  count()
}
function updateBoard(next) {
  state = next
  stage.then((room) => room?.update(next))
  for (const button of app.querySelectorAll('.tile')) {
    const key = button.dataset.do.slice(5)
    const hidden = state.hidden.includes(key)
    if (button.classList.contains('down') === hidden) continue
    button.classList.toggle('down', hidden)
    button.setAttribute('aria-pressed', String(hidden))
    button.disabled = state.tried.includes(key) || (hidden && selecting)
  }
  const status = $('.boardtitle span:last-child')
  if (status) status.textContent = boardHint(state, selecting)
}
function showPeerCards(player) {
  const card = state.deck.find((c) => c.key === player.card)
  const mine = state.players.find((p) => p.id === state.me)
  const toggle =
    mine.status === 'playing' && !state.tried.includes(card.key)
      ? act(
          'toggle:' + card.key,
          state.hidden.includes(card.key) ? 'เปิดคืนบนชั้นของฉัน' : 'พับบนชั้นของฉัน',
          'primary mint',
        )
      : ''
  dialog(
    'การ์ดของ ' + e(player.name),
    '<div class="peer-card">' +
      art(card.key) +
      '<div><b>' +
      e(card.name) +
      '</b>' +
      toggle +
      '</div></div><section class="peer-folds" data-seat="' +
      player.seat +
      '"><b role="status"></b><ul></ul></section>',
  )
  updatePeerCards(player)
}
function updatePeerCards(player, folded = foldedCards(state.deck, player)) {
  const panel = modal.querySelector('.peer-folds')
  if (!panel || Number(panel.dataset.seat) !== player.seat) return
  panel.querySelector('b').textContent = folded.length
    ? 'พับไว้ ' + folded.length + ' จาก ' + state.deck.length + ' ใบ'
    : 'ยังไม่ได้พับการ์ด'
  panel.querySelector('ul').innerHTML = folded
    .map((c) => '<li>' + art(c.key) + '<span>' + e(c.name) + '</span></li>')
    .join('')
}
function message(msg) {
  if (msg.type === 'emote' && emotes[msg.value]) {
    effect('emote-' + emotes[msg.value], 0, 0.33)
    stage.then((room) => {
      if (room && document.body.classList.contains('immersive')) room.emote(msg)
      else
        toast((state?.players.find((p) => p.id === msg.id)?.name || '') + ' · ' + labels[msg.value])
    })
    return
  }
  if (msg.type === 'reach') {
    if (state?.phase !== 'play' || msg.turn !== state.turn || msg.id === state.me) return
    const player = state.players.find((p) => p.id === msg.id)
    if (!player) return
    player.folded = msg.folded
    stage.then((room) => room?.reach(player, msg.at))
    const folded = foldedCards(state.deck, player)
    const label = app.querySelector('.opponent[data-seat="' + player.seat + '"] .their-card')
    if (label) label.dataset.folded = folded.length
    if (modal.open) updatePeerCards(player, folded)
    return
  }
  if (msg.type === 'pose') {
    const player = state?.players.find((p) => p.id === msg.id)
    if (player) Object.assign(player, { yaw: msg.yaw, pitch: msg.pitch })
    return
  }
  if (msg.type === 'session') {
    stage.then((room) => room?.resync())
    close()
    if ($('#toast').textContent === 'กำลังเชื่อมต่อใหม่…') $('#toast').classList.remove('show')
    return
  }
  if (msg.type === 'left' || msg.type === 'error') {
    if (manager) close()
    stopRoll()
    state = null
    selecting = false
    render()
    if (msg.text) {
      toast(msg.text)
      if (modal.open) {
        const p = $('#feedback')
        if (p) p.textContent = msg.text
      }
    }
  }
  if (msg.type === 'board') {
    if (state?.phase !== 'play' || msg.turn !== state.turn || state.guessing || state.event) return
    updateBoard({ ...state, hidden: msg.hidden })
    return
  }
  if (msg.type !== 'state') return
  const old = state
  state = msg.state
  state.received = performance.now()
  clockOffset = state.now - Date.now()
  const changed =
    state.dealAt !== old?.dealAt ||
    state.turn !== old?.turn ||
    state.phase !== old?.phase ||
    state.guessing?.at !== old?.guessing?.at ||
    state.event?.id !== old?.event?.id
  // An owner's acknowledgement only changes their own board.
  if (
    !changed &&
    state.phase === 'play' &&
    JSON.stringify(state.hidden) !== JSON.stringify(old.hidden)
  ) {
    updateBoard(state)
    return
  }
  if (changed) {
    close()
    selecting = false
    stopRoll()
    if (state.guessing) {
      const age = Math.max(0, state.now - state.guessing.at)
      effect('roll', age / 1000)
      tensionTimer = setTimeout(
        () => {
          if (state?.guessing) effect('tension', Math.max(0, age - 2600) / 1000, 0.31)
        },
        Math.max(0, 2600 - age),
      )
    } else if (state.event) {
      const age = Math.max(0, (state.now - state.event.at) / 1000)
      if (age < 1.2) {
        effect(state.event.correct ? 'yes' : 'no', age)
        if (!state.event.correct) effect(['burst', 'burst2', 'burst3'][state.turn % 3], age)
      }
    } else if (state.dealAt != null) openingSounds(state.now - state.dealAt)
    else if (
      state.asker === state.me &&
      state.deadline - state.now > state.config.seconds * 1000 - 850
    )
      effect('turn')
  }
  render()
}
const send = connect(message, toast)
const doAction = (type, value, key) => send({ type, value, key, turn: state?.turn })
const enter = (type, code, pack) => send({ type, ...profile, code, pack })
function preferences() {
  const canReset = state?.phase === 'play' && state.host === state.me
  dialog(
    'ตั้งค่า',
    '<div class="look-settings">' +
      '<label for="look-speed">ความไวในการหมุนกล้อง <output for="look-speed"></output></label>' +
      '<input id="look-speed" type="range" min="25" max="250" step="5" value="' +
      lookSpeed +
      '">' +
      '<div class="speed-scale"><span>ช้า</span><span>เร็ว</span></div>' +
      '<p>ใช้กับการลากนิ้วและเมาส์ บันทึกอัตโนมัติบนเครื่องนี้</p>' +
      '<div class="actions">' +
      act('defaultSpeed', 'คืนค่า 100%', 'primary cream') +
      act('close', 'เรียบร้อย', 'primary yellow') +
      '</div>' +
      (canReset ? act('reset', i('Home') + ' กลับห้องรอ', 'help') : '') +
      '</div>',
  )
  const slider = $('#look-speed')
  const output = modal.querySelector('output')
  const update = () => {
    lookSpeed = slider.valueAsNumber
    output.value = lookSpeed + '%'
    slider.setAttribute('aria-valuetext', output.value)
  }
  slider.oninput = update
  slider.onchange = () => save('look-speed', lookSpeed)
  update()
}
function showProfile() {
  selectedLook = profile.look
  dialog(
    'ตัวละครของคุณ',
    '<form id="profile"><label for="name">ชื่อผู้เล่น</label><input id="name" maxlength="18" required value="' +
      e(profile.name) +
      '" ' +
      (embedded ? 'readonly' : '') +
      '><div class="looks">' +
      Array.from({ length: 8 }, (_, idx) =>
        act(
          'look:' + (idx + 1),
          face(idx + 1),
          selectedLook === idx + 1 ? 'active' : '',
          'aria-label="หุ่น ' + (idx + 1) + '"',
        ),
      ).join('') +
      '</div><button class="primary yellow">บันทึก</button></form>',
  )
}
function showJoin() {
  dialog(
    'เข้าร่วมห้อง',
    '<form id="join"><label for="code">รหัสห้อง 6 หลัก</label><input placeholder="000000" type="text" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="off" id="code" required><p id="feedback"></p><button class="primary yellow">เข้าห้อง ' +
      i('ArrowRight') +
      '</button></form>',
  )
  $('#code').focus()
}
function showPacks() {
  if (state && state.phase !== 'lobby') return
  manager = workshop(modal, {
    click: () => effect('click'),
    choose(id) {
      if (state) doAction('option', id, 'pack')
      else enter('solo', undefined, id)
      close()
    },
    read,
    save,
  })
  manager.update([...(state?.workshop || []), ...packs], state)
}
function showAsk() {
  if (state.kind !== 'solo') return
  dialog(
    'ถามหนึ่งคำถาม',
    '<p>เลือกคำถามที่ระบบจะตอบให้</p><div class="prompts">' +
      (state.prompts
        .map((q) => act('prompt:' + q.id, e(q.label) + i('ChevronRight'), 'cream'))
        .join('') || 'เหลือคำตอบที่เป็นไปได้ใบเดียว ลองทายเลย!') +
      '</div>',
  )
}
function showClues() {
  const clues = state.clues
    .map(
      (c) =>
        '<div class="clue"><strong>' +
        e(c.label) +
        ' · ' +
        (c.answer ? 'ใช่' : 'ไม่ใช่') +
        '</strong><small>ตัดเลข ' +
        c.exclude.map((k) => state.deck.findIndex((d) => d.key === k) + 1).join(', ') +
        '</small></div>',
    )
    .join('')
  dialog('คำใบ้ของคุณ', clues || '<p>เลือกคำถามสำเร็จรูปในตาคุณ คำตอบจะถูกบันทึกไว้ที่นี่</p>')
}
function pick(key) {
  const me = state.players.find((p) => p.id === state.me)
  if (me.status !== 'playing') return
  if (selecting) {
    const card = state.deck.find((c) => c.key === key)
    if (state.hidden.includes(key)) return
    confirm(
      'นี่คือการ์ดของคุณ?',
      art(key) + '<b>' + e(card.name) + '</b>',
      'submit:' + key,
      'ยืนยันทาย · +' + state.stake + ' แต้ม',
    )
  } else {
    effect(state.hidden.includes(key) ? 'raise' : 'flip')
    send({ type: 'hide', key, value: !state.hidden.includes(key), turn: state.turn, compact: true })
  }
}
document.addEventListener('submit', (ev) => {
  ev.preventDefault()
  switch (ev.target.id) {
    case 'join':
      enter('join', $('#code').value)
      break
    case 'profile':
      profile = { name: $('#name').value.trim() || profile.name, look: selectedLook }
      save('player', profile)
      close()
      render()
      break
  }
})
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-do]')
  if (!btn || btn.disabled) return
  if (
    (state?.guessing || state?.event) &&
    ![
      'leave',
      'exit',
      'close',
      'sound',
      'reset',
      'resetYes',
      'how',
      'scores',
      'preferences',
      'defaultSpeed',
    ].includes(btn.dataset.do)
  )
    return
  const [cmd, key, v] = btn.dataset.do.split(':')
  if (btn.hasAttribute('data-cap')) effect('press')
  else if (cmd !== 'card' && cmd !== 'sound') effect(cmd === 'submit' ? 'slap' : 'click')
  switch (cmd) {
    case 'close':
      close()
      break
    case 'setup':
      document.body.classList.toggle('configure')
      break
    case 'emotes':
      dialog(
        'แสดงท่าทาง',
        '<div class="prompts gestures">' +
          labels.map((label, index) => act('gesture:' + index, label, 'cream')).join('') +
          '</div>',
      )
      break
    case 'gesture':
      close()
      doAction('emote', Number(key))
      break
    case 'how':
      dialog('วิธีเล่น', how())
      break
    case 'preferences':
      preferences()
      break
    case 'defaultSpeed':
      $('#look-speed').value = '100'
      $('#look-speed').dispatchEvent(new Event('input'))
      save('look-speed', lookSpeed)
      break
    case 'profile':
      showProfile()
      break
    case 'look':
      selectedLook = Number(key)
      modal
        .querySelectorAll('.looks button')
        .forEach((el) => el.classList.toggle('active', el === btn))
      break
    case 'sound':
      sound = !sound
      if (!sound) Object.values(sounds).forEach((a) => a.pause())
      save('audio', sound)
      effect('click')
      render()
      break
    case 'join':
      showJoin()
      break
    case 'create':
    case 'solo':
    case 'discord':
      enter(cmd)
      break
    case 'invite':
      try {
        await invite()
      } catch {
        toast('ชวนเพื่อนกดเข้าร่วม Activity ในช่องเสียงนี้')
      }
      break
    case 'copy':
      try {
        await navigator.clipboard.writeText(state.code)
        toast('คัดลอกรหัสห้องแล้ว')
      } catch {
        dialog('รหัสห้อง', '<input readonly value="' + state.code + '">')
        modal.querySelector('input').select()
      }
      break
    case 'leave':
      if (state.phase === 'lobby' || state.phase === 'final') doAction('leave')
      else confirm('ออกจากห้อง?', 'คุณจะออกจากเกมนี้และกลับไปหน้าเมนู', 'exit', 'ออกจากห้อง')
      break
    case 'exit':
      close()
      doAction('leave')
      break
    case 'add':
    case 'remove':
      doAction('bots', state.players.filter((p) => p.bot).length + (cmd === 'add' ? 1 : -1))
      break
    case 'decks':
    case 'workshop':
      showPacks()
      break
    case 'opt':
      doAction('option', Number(v), key)
      break
    case 'start':
    case 'next':
    case 'again':
    case 'pass':
      doAction(cmd)
      break
    case 'reset':
      if (state.phase === 'play')
        confirm('กลับห้องรอ?', 'เกมปัจจุบันจะจบสำหรับทุกคนและคะแนนจะถูกล้าง', 'resetYes', 'กลับห้องรอ')
      else doAction('reset')
      break
    case 'resetYes':
      close()
      doAction('reset')
      break
    case 'scores':
      dialog('ตารางคะแนน', ranking(state))
      break
    case 'ask':
      showAsk()
      break
    case 'clues':
      showClues()
      break
    case 'prompt':
      doAction('ask', Number(key))
      close()
      break
    case 'card':
      pick(key)
      break
    case 'see': {
      const player = state.players.find((p) => p.id !== state.me && p.card === key)
      if (player) showPeerCards(player)
      break
    }
    case 'toggle':
      close()
      selecting = false
      pick(key)
      break
    case 'guess':
    case 'cancelGuess':
      selecting = cmd === 'guess'
      render()
      break
    case 'submit':
      close()
      doAction('guess', null, key)
      break
    case 'reload':
      location.reload()
      break
  }
})
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !modal.open && selecting) {
    selecting = false
    render()
  }
})
fetch('/api/packs')
  .then((r) => r.json())
  .then((data) => {
    packs = data
    if (state?.phase === 'lobby') render()
    else if (!state) manager?.update(packs)
  })
  .catch(() => toast('โหลดสำรับไม่สำเร็จ'))
if (embedded) {
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(Error('การเชื่อมต่อ Discord หมดเวลา')), 45000),
  )
  // Install the input handlers before the first Discord Start click.
  Promise.all([Promise.race([identify(toast), timeout]), stage])
    .then(([name]) => {
      profile.name = name
      render()
    })
    .catch((err) => {
      app.innerHTML =
        '<div class="center paper"><p>' +
        e(err.message) +
        '</p>' +
        act('reload', 'ลองอีกครั้ง', 'primary yellow') +
        '</div>'
      revealMenu()
    })
} else render()
