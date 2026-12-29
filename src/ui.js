// Original white-on-alpha pictograms are tinted with the text color.
const icons = {
  Pack: 'Big_Pack',
  Upload: 'Big_Upload',
  Globe: 'Big_Globe',
  Star: 'Big_Star',
  StarFill: 'Big_StarFill',
  Check: 'Big_Check',
  Trash: 'Big_Trash',
  ZoomIn: 'Big_Search',
  Mic: 'Icon_Voice',
  Puppet: 'Icon_Puppet',
  Pencil: 'Big_Edit',
  Users: 'Big_People',
  UserRoundPlus: 'Big_Invite',
  Plus: 'Big_Plus',
  Minus: 'Big_Plus',
  Volume2: 'Icon_Audio',
  VolumeX: 'Icon_Audio',
  ChevronRight: 'Big_Next',
  ArrowRight: 'Icon_Arrow',
  Bot: 'Big_Bot',
  BookOpen: 'Big_Help',
  DoorOpen: 'Big_Enter',
  X: 'Big_Cross',
  Copy: 'Big_Copy',
  LogOut: 'Big_Leave',
  Settings2: 'Icon_Gear',
  Trophy: 'Big_Crown',
  RotateCcw: 'Big_Rounds',
  Lightbulb: 'Big_Star',
  SkipForward: 'Icon_Arrow',
  MessageCircleQuestion: 'Big_Talk',
  Timer: 'Big_Timer',
  Crown: 'Big_Crown',
  ChevronLeft: 'Big_Prev',
  Home: 'Big_Leave',
  Play: 'Felt_Marker',
  Target: 'Icon_Glasses',
}
export function i(name) {
  if (name === 'Heart') return '<img class="glyph life" src="/ui/Balloon.webp" alt="ชีวิต">'
  const src = '/ui/' + icons[name] + '.webp'
  if (name === 'Play') return '<img class="glyph" src="' + src + '" alt="">'
  return (
    '<span aria-hidden="true" class="glyph tint ' +
    name +
    '" style="--glyph:url(' +
    src +
    ')"></span>'
  )
}
export const e = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const act = (id, body, cls = '', attributes = '') =>
  '<button type="button" data-do="' +
  id +
  '" class="' +
  cls +
  '" ' +
  attributes +
  '>' +
  body +
  '</button>'
export const iconBtn = (id, icon, label, cls = '') =>
  act(id, i(icon), 'round ' + cls, 'aria-label="' + label + '" title="' + label + '"')
export const face = (n) => '<img class="face" src="/friends/' + n + '.webp" alt="">'
export const art = (key, name = '') =>
  '<img class="art" draggable="false" alt="' + e(name) + '" src="/cards/' + key + '.webp">'
export const row = (t, text) => '<div class="pair">' + i(t) + '<span>' + text + '</span></div>'
export const options = (key, items, selected, disabled = false) =>
  '<div class="choices">' +
  items
    .map((v) =>
      act('opt:' + key + ':' + v, v, v === selected ? 'active' : '', disabled ? 'disabled' : ''),
    )
    .join('') +
  '</div>'
export function bar(leading, sound, extra = '') {
  return (
    '<header>' +
    leading +
    '<div class="tools">' +
    extra +
    iconBtn('preferences', 'Settings2', 'ตั้งค่า') +
    act('how', i('BookOpen') + '<span>วิธีเล่น</span>', 'help', 'aria-label="วิธีเล่น"') +
    iconBtn('sound', sound ? 'Volume2' : 'VolumeX', sound ? 'ปิดเสียง' : 'เปิดเสียง') +
    '</div></header>'
  )
}
const workshopButton = () =>
  act(
    'workshop',
    i('Pack') + '<span>Workshop</span>',
    'help workshop-btn',
    'aria-label="Workshop Manager" title="Workshop Manager"',
  )
export function home(profile, sound, embedded) {
  const profileButton = act(
    'profile',
    face(profile.look) + '<strong>' + e(profile.name) + '</strong>' + i('Pencil'),
    'profile',
  )
  const menuButton = (id, icon, title, cls) =>
    act(id, i(icon) + '<span>' + title + '</span>' + i('ChevronRight'), 'menu-btn ' + cls)
  return (
    bar(profileButton, sound, workshopButton()) +
    '<section class="home"><div class="branding"><img class="wordmark" alt="Stuck On Me" src="/room/logo.webp"><div class="tagline">ทายการ์ดบนหน้าผากตัวเอง</div></div><div class="welcome">บนหน้าผากฉันมีอะไรอยู่เนี่ย?<small>ทุกคนเห็นหมดยกเว้นฉัน!</small></div>' +
    '<div class="hero stage" aria-label="หุ่นปาร์ตี้ติดการ์ดสามใบ"><div class="standins">' +
    [5, 3, 1].map(face).join('') +
    '</div></div>' +
    '<nav>' +
    (embedded
      ? menuButton('discord', 'Play', 'เริ่มเกม', 'yellow')
      : menuButton('create', 'Plus', 'สร้างห้อง', 'yellow') +
        menuButton('join', 'DoorOpen', 'เข้าร่วมห้อง', 'cream')) +
    menuButton('solo', 'Bot', 'เล่นกับบอท', 'mint') +
    '</nav></section>'
  )
}
export function how() {
  return (
    '<div class="steps">' +
    [
      [
        '48735c4fae',
        'ดูการ์ดของเพื่อน',
        'เล็งที่เพื่อนแล้วกดเพื่อดูการ์ดที่เขาพับไว้ ทุกคนเห็นการพับการ์ดของกันและกัน กด L เพื่อล็อกเมาส์ กด Esc เพื่อใช้เมนู หมุนหรือกดลูกกลิ้งเพื่อซูม บนจอสัมผัสให้ลากฝั่งขวาเพื่อหันกล้อง แตะสั้น ๆ เพื่อเลือกที่เป้า ใช้แถบซ้ายเพื่อซูม ปรับความไวได้ที่ปุ่มเฟือง',
      ],
      [
        'f12958816a',
        'ถามได้ตาละหนึ่งข้อ',
        'คุยกันในห้องเสียง Discord ถามเพื่อนหนึ่งข้อให้ตอบใช่หรือไม่ แล้วทายหรือผ่านตา เฉพาะโหมดฝึกคนเดียวจะมีคำถามให้เลือก',
      ],
      [
        'a7c7b3a28a',
        'ทายให้ได้ก่อนใคร',
        'กด “ทายการ์ด” เลือกใบที่คิดว่าใช่แล้วยืนยัน ถ้ายังไม่แน่ใจให้ผ่าน ทายผิดเสียหนึ่งชีวิต หมดแล้วช่วยตอบเพื่อนได้',
      ],
    ]
      .map(([k, t, b]) => '<div>' + art(k) + '<div><b>' + t + '</b><p>' + b + '</p></div></div>')
      .join('') +
    '</div><p>คนแรกที่ทายถูกได้ 5 แต้ม คนที่สองได้ 3 แต้ม คนถัดไปได้ 2 แต้ม ถ้าผ่านหรือหมดเวลารวมกันไม่เกิน 6 ครั้งในรอบนั้นจะได้เพิ่ม 2 แต้ม เมื่อเหลือคนเดียวจะทายได้อีกครั้งเดียว ถ้าผ่านหรือหมดเวลาจะจบรอบ</p>' +
    act('close', 'เข้าใจแล้ว', 'primary yellow')
  )
}
function settings(s, packs, host) {
  const opt = (t, k, vs) => '<label>' + t + '</label>' + options(k, vs, s.config[k], !host)
  const pack = packs.find((p) => p.id === s.config.pack)
  return (
    '<div class="settings"><label>สำรับการ์ด</label>' +
    act(
      'decks',
      (pack ? art(pack.image) : '') +
        '<span>' +
        e(pack?.name || 'โหลดสำรับ…') +
        '<small>' +
        (pack?.count || 0) +
        ' ใบ</small></span>' +
        i('ChevronRight') +
        (pack?.isNew ? '<em class="new-badge">ใหม่</em>' : ''),
      'deck-btn' + (pack?.isNew ? ' is-new' : ''),
    ) +
    opt('จำนวนรอบ', 'rounds', [1, 3, 5]) +
    opt('เวลาต่อตา (วินาที)', 'seconds', [30, 60, 90]) +
    opt('การ์ดบนกระดาน', 'size', [12, 18, 24]) +
    opt('ชีวิตต่อรอบ', 'lives', [1, 3]) +
    '</div>'
  )
}
export function lobby(s, packs, sound) {
  const host = s.host === s.me,
    bots = s.players.filter((p) => p.bot).length
  const discord = s.kind === 'discord'
  const users = s.players
    .map(
      (p) =>
        '<div class="player" data-seat="' +
        p.seat +
        '">' +
        face(p.look) +
        '<span>' +
        e(p.name) +
        (p.id === s.me ? ' (คุณ)' : '') +
        '</span>' +
        (!p.online
          ? '<small>ออฟไลน์</small>'
          : p.id === s.host
            ? i('Crown')
            : p.bot
              ? i('Bot')
              : '') +
        '</div>',
    )
    .join('')
  const ready = s.players.length >= 2 && s.players.every((p) => p.online)
  return (
    bar(act('leave', i('ChevronLeft') + 'กลับ', 'help'), sound, workshopButton()) +
    '<section class="screen lobby"><div class="lobby-main"><div class="lobby-title"><h2>ห้องรอ</h2>' +
    (s.code
      ? act('copy', '<span>รหัสห้อง</span><b>' + s.code + '</b>' + i('Copy'), 'code yellow')
      : discord
        ? act('invite', i('UserRoundPlus') + ' ชวนเพื่อน', 'code yellow')
        : '<b>โต๊ะฝึกซ้อม</b>') +
    '</div><div class="stage cast">' +
    s.players.map((p) => face(p.look)).join('') +
    '</div><div class="paper members"><div class="between"><b>ผู้เล่น ' +
    s.players.length +
    ' / 8</b>' +
    (host
      ? '<div class="bot-count">บอท ' +
        iconBtn('remove', 'Minus', 'ลดบอท') +
        bots +
        iconBtn('add', 'Plus', 'เพิ่มบอท') +
        '</div>'
      : '') +
    '</div><div class="roster">' +
    users +
    '</div></div></div><div class="paper config"><h3>' +
    i('Settings2') +
    ' ตั้งค่าเกม</h3>' +
    act('setup', i('Settings2') + ' ตั้งค่าเกม', 'open-setup cream help') +
    settings(s, packs, host) +
    (host
      ? act('start', i('Play') + ' แจกการ์ด', 'primary yellow', ready ? '' : 'disabled')
      : '<p>รอเจ้าห้องเริ่มเกม…</p>') +
    (host && !ready ? '<p>ชวนเพื่อนหรือเพิ่มบอทให้ครบ 2 คน</p>' : '') +
    '</div></section>'
  )
}
function revealHud(s, asker, mine) {
  const result = s.event
  const guess = s.deck.find((c) => c.key === (s.guessing || result).key)
  const card = s.deck.find((c) => c.key === asker.card)
  const who = e(mine ? 'คุณ' : asker.name)
  const bubble =
    '<div class="guess-bubble">' + art(guess.key) + '<strong>' + e(guess.name) + '?</strong></div>'
  if (!result) {
    return (
      '<div class="spotlight locked" role="status" style="--elapsed:-' +
      Math.max(0, s.now - s.guessing.at) +
      'ms"><div class="guess-name">' +
      who +
      (card ? '<small>' + e(card.name) + '</small>' : '') +
      '</div>' +
      '<div class="guess-bubble"><div class="pending-guess" aria-label="กำลังลุ้น"><b>?</b><i></i><i></i><i></i></div><div class="spoken-guess">' +
      art(guess.key) +
      '<strong>' +
      e(guess.name) +
      '?</strong></div></div></div>'
    )
  }
  const hit = result.correct
  const placement =
    result.finish === 1 ? 'ทายถูกคนแรก' : result.finish === 2 ? 'ทายถูกคนที่สอง' : 'ทายถูก'
  const breakdown = hit
    ? placement +
      ' +' +
      (result.gained - result.bonus) +
      (result.bonus ? ' · ตอบไว +' + result.bonus : '')
    : ''
  const details = hit
    ? 'การ์ด ' + e(guess.name) + ' · +' + result.gained + ' คะแนน'
    : (card ? 'การ์ด ' + e(card.name) : 'เหลือ ' + asker.lives + ' ชีวิต') + ' · ทาย ' + e(guess.name)
  // The server withholds the true card when the local player can still guess.
  const elapsed = Math.max(0, s.now - result.at)
  const personal =
    '<div class="personal-result">' +
    '<b>' +
    (hit ? 'ถูกต้อง!' : 'ยังไม่ใช่รอบนี้') +
    '</b>' +
    (card
      ? '<div class="answer-card">' +
        art(card.key) +
        '<span>การ์ดของเธอ' +
        '&#58; ' +
        e(card.name) +
        '</span></div>'
      : '') +
    '<div>' +
    (hit
      ? breakdown
      : card
        ? asker.lives
          ? 'หมดโอกาสทายแล้ว จบรอบนี้'
          : 'ลูกโป่งแตก! รอบนี้เธอตอบได้อย่างเดียว'
        : 'เธอเสียลูกโป่งไป 1 ลูก · เหลือ ' + asker.lives + ' ชีวิต') +
    '</div>' +
    (hit ? '' : '<small>คุณทายว่า&#58; ' + e(guess.name) + '</small>') +
    '</div>'
  const news =
    art(card?.key ?? guess.key) +
    '<div><b>' +
    who +
    (hit ? ' ทายถูก!' : ' ทายผิด!') +
    '</b><small>' +
    details +
    '</small></div>'
  return (
    '<div class="spotlight ' +
    (hit ? 'hit' : 'miss') +
    '" role="status" style="--elapsed:-' +
    elapsed +
    'ms">' +
    (hit ? '<div class="point-pop">+' + result.gained + ' คะแนน</div>' : bubble) +
    '<div class="outcome">' +
    (mine ? personal : news) +
    '</div></div>'
  )
}

export function boardHint(s, selecting) {
  const action = selecting
    ? 'แตะเพื่อทาย'
    : globalThis.matchMedia?.('(pointer: coarse)').matches
      ? 'ฝั่งขวา · ลากเล็ง แตะเลือก'
      : 'กด L หรือคลิกโต๊ะเพื่อเล็ง'
  return action + ' · ' + (s.deck.length - s.hidden.length) + ' ใบ'
}
export function foldedCount(player) {
  let mask = player?.folded ?? 0
  let count = 0
  while (mask) {
    mask &= mask - 1
    count++
  }
  return count
}
export function play(s, sound, selecting) {
  const me = s.players.find((p) => p.id === s.me)
  const mine = s.me === s.asker,
    asker = s.players.find((p) => p.id === s.asker)
  const people = s.players.filter((p) => p !== me)
  const active = me.status === 'playing'
  const show = s.guessing || s.event
  const stage =
    '<div class="others" style="--players:' +
    people.length +
    '"><div class="stage cast">' +
    people.map((p) => face(p.look)).join('') +
    '</div><div class="opponents">' +
    people
      .map((p) => {
        const c = s.deck.find((c) => c.key === p.card)
        const count = foldedCount(p)
        return (
          '<div class="opponent ' +
          (s.asker === p.id ? 'asking' : '') +
          '" data-seat="' +
          p.seat +
          '">' +
          act(
            'see:' + p.card,
            art(p.card) + '<span>' + e(c.name) + '</span>',
            'their-card',
            'title="ดูการ์ดของเพื่อน" data-folded="' + count + '"',
          ) +
          '<small>' +
          (p.bot ? '' : i('Mic')) +
          e(p.name) +
          (p.status === 'won' ? ' ✓' : p.status === 'out' ? ' ×' : '') +
          '</small></div>'
        )
      })
      .join('') +
    '</div></div>'
  const head =
    '<div class="gamehead">' +
    iconBtn('leave', 'LogOut', 'ออกจากห้อง') +
    act('scores', i('Trophy') + ' รอบ ' + s.round + ' / ' + s.config.rounds, 'help') +
    '</div>'
  if (s.dealAt != null) {
    return (
      bar(head, sound) +
      '<section class="play opening">' +
      stage +
      '<div class="turn" role="status"><b>แจกการ์ด</b><div class="question"><span>' +
      e(s.wrapper.name) +
      ' · ' +
      s.deck.length +
      ' ใบ</span></div></div></section>'
    )
  }
  const solo = s.kind === 'solo'
  const q = solo ? s.question : null
  const line = q
    ? '<span>' +
      e(q.text) +
      '</span><b class="verdict ' +
      (q.answer ? 'good' : 'bad') +
      '">' +
      (q.answer ? 'ใช่' : 'ไม่ใช่') +
      '</b>'
    : s.lastChance && mine
      ? 'โอกาสสุดท้าย · ผ่านแล้วจบรอบ'
      : solo
        ? mine
          ? 'เลือกคำถามหรือทายการ์ด'
          : 'รอบอทเลือกคำถาม'
        : asker.bot
          ? 'บอทกำลังคิด…'
          : mine
            ? 'ถามเพื่อนในห้องเสียง Discord'
            : 'ตอบเพื่อนในห้องเสียง Discord'
  const age = s.now - (s.deadline - s.config.seconds * 1000)
  const announce =
    mine && !selecting && !q && age >= 0 && age < 2200
      ? '<div class="my-turn" role="status" style="--elapsed:-' +
        age +
        'ms"><b>' +
        (s.lastChance ? 'โอกาสสุดท้าย' : 'ตาเล่นของคุณ') +
        '</b><span>' +
        (s.lastChance ? 'ทายได้ครั้งเดียว ถ้าผ่านหรือหมดเวลาจะจบรอบ' : 'ถามคำถามตอบว่าใช่หรือไม่ เพียง 1 ข้อ') +
        '</span></div>'
      : ''
  const turn =
    announce +
    '<div class="turn"><b>' +
    (mine ? 'ตาคุณ' : asker.bot && !solo ? 'ตาของ ' + e(asker.name) : e(asker.name) + ' กำลังถาม') +
    '</b><div class="question">' +
    (q ? line : '<span>' + line + '</span>') +
    '</div><div class="time">' +
    i('Timer') +
    '<strong id="count"></strong></div></div>'
  const board =
    '<div class="tray"><div class="board n' +
    s.deck.length +
    '">' +
    s.deck
      .map(({ key, name }, idx) => {
        const solved = !active && me.card === key
        const hidden = !solved && s.hidden.includes(key)
        return act(
          'card:' + key,
          '<small>' +
            (idx + 1) +
            '</small>' +
            art(key) +
            '<span class="card-name">' +
            e(name) +
            '</span>' +
            i('RotateCcw'),
          'tile' +
            (hidden ? ' down' : '') +
            (solved ? ' solved' : !active && me.card ? ' dimmed' : ''),
          (show || s.tried.includes(key) || !active || (hidden && selecting) ? 'disabled ' : '') +
            'aria-label="' +
            (idx + 1) +
            ' ' +
            e(name) +
            '" aria-pressed="' +
            hidden +
            '"',
        )
      })
      .join('') +
    '</div></div>'
  const controls = show
    ? ''
    : selecting
      ? '<b>เลือกการ์ดที่ต้องการทาย</b>' + act('cancelGuess', i('X') + 'ยกเลิก', 'cream')
      : (solo
          ? act(
              'clues',
              i('Lightbulb') + '<span>คำใบ้</span> ' + s.clues.length,
              'cream',
              'aria-label="ดูคำใบ้"',
            )
          : '') +
        (!active
          ? '<b>' +
            (me.status === 'won' ? 'ทายถูกแล้ว +' + me.gained : 'หมดชีวิตแล้ว') +
            ' · ช่วยตอบเพื่อนได้</b>'
          : mine
            ? (!solo || q ? '' : act('ask', i('MessageCircleQuestion') + 'ถาม', 'mint')) +
              act(
                'pass',
                i('SkipForward') + 'ผ่าน',
                'cream',
                'data-cap="pass" title="ผ่านตา" aria-label="ผ่านตา"',
              ) +
              act(
                'guess',
                i('Target') + 'ทายการ์ด',
                'yellow',
                'data-cap="guess" title="ทายการ์ด · +' + s.stake + ' แต้ม" aria-label="ทายการ์ด"',
              )
            : '<b>คว่ำการ์ดที่ตัดออกได้เลย</b>')
  return (
    bar(head, sound) +
    '<section class="play">' +
    stage +
    (show ? revealHud(s, asker, mine) : turn) +
    '<div class="look-controls">' +
    iconBtn('emotes', 'Puppet', 'แสดงท่าทาง') +
    '</div><div class="reticle" aria-hidden="true"><i></i><span></span></div>' +
    '<label class="zoom-rail"><b>+</b><input aria-label="ซูมกล้อง" type="range" min="1" max="2.5" step="0.01" value="1"><b>−</b></label>' +
    '<div class="boardtitle"><span>' +
    (s.kind === 'discord' ? i('Mic') : '') +
    i('Heart') +
    ' ' +
    me.lives +
    ' &nbsp; <img class="glyph" alt="" src="/ui/Coin.webp"> ' +
    me.score +
    ' คะแนน</span><span class="control-hint">' +
    boardHint(s, selecting) +
    '</span></div>' +
    board +
    '<div class="controls' +
    (solo ? ' practice' : '') +
    '">' +
    controls +
    '</div></section>'
  )
}
export function ranking(s, reveal = false) {
  return (
    '<div class="rank">' +
    [...s.players]
      .sort((a, b) => b.score - a.score)
      .map(
        (p, j) =>
          '<div class="player"><b>' +
          (j + 1) +
          '</b>' +
          face(p.look) +
          '<span>' +
          e(p.name) +
          (s.me === p.id ? ' (คุณ)' : '') +
          '</span>' +
          (reveal
            ? art(p.card) + '<small>' + e(s.deck.find((c) => c.key === p.card)?.name) + '</small>'
            : '') +
          '<b>' +
          p.score +
          '</b></div>',
      )
      .join('') +
    '</div>'
  )
}
export function results(s, sound) {
  const last = s.phase === 'final'
  const byScore = [...s.players].sort(
    (a, b) => b.score - a.score || b.gained - a.gained || (a.finish ?? 99) - (b.finish ?? 99),
  )
  const won = byScore.filter((p) => p.status === 'won')
  const first = won.find((p) => p.finish === 1)
  const fewest = [...won].sort((a, b) => a.questions - b.questions)[0]
  const winner = [...won].sort((a, b) => b.gained - a.gained || a.finish - b.finish)[0]
  const winners = byScore.filter((p) => p.score && p.score === byScore[0].score)
  const title = last
    ? winners.length
      ? winners.map((p) => e(p.name)).join(' และ ') + ' ชนะเกมนี้'
      : 'ไม่มีใครทายถูกเลย'
    : winner
      ? e(winner.name) + ' ชนะรอบนี้'
      : 'ไม่มีใครทายถูกเลย'
  const name = (key) => e(s.deck.find((c) => c.key === key)?.name)
  const rows = byScore
    .map((p, j) => {
      const badge = last ? winners.includes(p) : p === winner
      const outcome =
        p.status === 'won'
          ? 'ทายถูก'
          : p.status === 'passed'
            ? 'ผ่าน'
            : p.lastGuess
              ? 'ทายว่า ' + name(p.lastGuess)
              : 'ไม่ได้ทาย'
      return (
        '<div class="player' +
        (badge ? ' champion' : '') +
        '" style="--order:' +
        j +
        '"><em>' +
        (j + 1) +
        '</em>' +
        art(p.card) +
        '<div><strong>' +
        e(p.name) +
        (badge ? i('Crown') : '') +
        '</strong><small>' +
        name(p.card) +
        ' · ' +
        outcome +
        '</small></div><span>' +
        (p.gained ? '+' + p.gained : '') +
        '</span><b>' +
        p.score +
        '</b><small>แต้ม</small></div>'
      )
    })
    .join('')
  return (
    bar(act('leave', i('Home') + ' เมนู', 'help'), sound) +
    '<section class="results tally"><div class="tally-title"><div><h2>' +
    (last ? 'คะแนนสุดท้าย' : 'รอบ ' + s.round + '/' + s.config.rounds) +
    '</h2><p>' +
    title +
    '</p></div>' +
    '<div class="awards"><span>' +
    i('Timer') +
    'ทายเร็วที่สุด · ' +
    (first ? e(first.name) : 'ไม่มี') +
    '</span><span>' +
    i('Mic') +
    'ถามคำถามน้อยที่สุด · ' +
    (fewest ? e(fewest.name) + ' · ' + fewest.questions + ' คำถาม' : 'ไม่มี') +
    '</span></div></div><div class="rank" tabindex="0">' +
    rows +
    '</div>' +
    (s.host === s.me
      ? '<div class="actions">' +
        act('reset', 'ห้องรอ', 'primary cream') +
        act(
          last ? 'again' : 'next',
          i('ChevronRight') + (last ? 'เล่นอีกครั้ง' : 'รอบถัดไป'),
          'primary yellow',
        ) +
        '</div>'
      : '<p class="waiting">รอเจ้าห้องเริ่ม' + (last ? 'เกมใหม่' : 'รอบถัดไป') + '…</p>') +
    '</section>'
  )
}
