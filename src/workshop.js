import { e, i, art, iconBtn } from './ui.js'
import { openSteam, workshopUrl, workshopRequest } from './connection.js'
import './workshop.css'

const local = (id) => id.startsWith('room-')
const source = (id) => (local(id) ? 'เฉพาะห้องนี้' : id.startsWith('custom-') ? 'แพ็กเสริม' : 'แพ็กหลัก')
const button = (cmd, label, cls = '', title = '') =>
  '<button type="button" data-w="' +
  cmd +
  '" class="' +
  cls +
  '"' +
  (title ? ' aria-label="' + title + '" title="' + title + '"' : '') +
  '>' +
  label +
  '</button>'
const limit = 12 * 1024 * 1024

// Only send the selected manifest and the artwork it references, never the rest
// of the Steam folder. Load the ZIP writer on demand, outside the game loop.
async function folderZip(files) {
  const list = new Map(
    files.map((file) => [file.webkitRelativePath.split('/').slice(1).join('/'), file]),
  )
  const manifest = list.get('pack.json')
  if (!manifest || manifest.size > 1048576) throw Error('เลือกโฟลเดอร์ที่มี pack.json อยู่ด้านใน')
  const data = await manifest.arrayBuffer()
  const { items } = JSON.parse(new TextDecoder().decode(data))
  if (!Array.isArray(items) || items.length < 24 || items.length > 60)
    throw Error('ต้องมีการ์ด 24–60 ใบ')
  const content = Object.create(null)
  content['pack.json'] = new Uint8Array(data)
  let size = data.byteLength
  for (const item of items) {
    const path = String(item?.image || '')
      .replaceAll('\\', '/')
      .replace(/^\.\//, '')
    const file = list.get(path)
    if (!file || !/\.(jpe?g|png|webp)$/i.test(path)) throw Error('ตรวจชื่อไฟล์ภาพใน pack.json')
    if (content[path]) continue
    size += file.size
    if (size > limit) throw Error('แพ็กใหญ่เกิน 12 MB')
    content[path] = new Uint8Array(await file.arrayBuffer())
  }
  const { zipSync } = await import('fflate')
  return zipSync(content, { level: 0 })
}

export function workshop(modal, { click, choose, read, save }) {
  const controller = new AbortController()
  const { signal } = controller
  const $ = (s) => modal.querySelector(s)
  const stored = read('workshop-stars', [])
  const stars = new Set(Array.isArray(stored) ? stored : [])
  let state,
    packs = [],
    visible = [],
    selected,
    cards,
    file,
    pendingId,
    request
  let tab = 'all',
    page = 0,
    importing = false,
    removing = false,
    busy = false
  const host = () => state && state.host === state.me
  const current = () => state?.config.pack
  const canUpload = () => host() && state.uploads !== false
  const showStatus = (text) => {
    $('#ws-status').textContent = text
  }
  modal.classList.add('workshop')
  modal.setAttribute('aria-labelledby', 'ws-title')
  modal.innerHTML =
    '<div class="ws-head"><h3 id="ws-title">' +
    i('Pack') +
    'Workshop Manager</h3>' +
    button('steam', i('Globe') + 'Steam<span> Workshop</span>', 'ws-steam', 'เปิด Steam Workshop') +
    button('import', i('Upload') + 'นำเข้าแพ็ก', 'ws-action') +
    iconBtn('close', 'X', 'ปิด') +
    '</div>' +
    '<div class="ws-body"><div class="ws-sidebar"><div class="ws-search">' +
    i('ZoomIn') +
    '<input type="search" id="ws-search" placeholder="ค้นหาแพ็ก" aria-label="ค้นหาแพ็ก" maxlength="60" autocomplete="off"></div>' +
    '<div class="ws-tabs">' +
    button('all', 'ทั้งหมด') +
    button('extras', 'เสริม') +
    button('stars', i('StarFill'), '', 'รายการโปรด') +
    '</div><div class="ws-list"></div></div>' +
    '<div class="ws-panel"><div id="ws-content"></div><div id="ws-status" role="status"></div></div></div>'
  modal.showModal()
  $('.ws-head [data-do="close"]').focus({ preventScroll: true })

  function list() {
    const query = $('#ws-search').value.trim().toLowerCase()
    const rank = (p) => (local(p.id) ? 0 : p.id === 'mixed' ? 1 : p.isNew ? 2 : 3)
    visible = packs
      .filter(
        (p) =>
          p.name.toLowerCase().includes(query) &&
          (tab === 'all' ||
            (tab === 'stars' ? stars.has(p.id) : local(p.id) || p.id.startsWith('custom-'))),
      )
      .sort((a, b) => rank(a) - rank(b))
    for (const b of modal.querySelectorAll('.ws-tabs button'))
      b.setAttribute('aria-pressed', b.dataset.w === tab)
    $('.ws-list').innerHTML =
      visible
        .map((p) =>
          button(
            'preview:' + p.id,
            art(p.image) +
              '<span>' +
              e(p.name) +
              '<small>' +
              p.count +
              ' ใบ' +
              (local(p.id) ? ' · ในห้อง' : '') +
              '</small></span>' +
              (current() === p.id ? i('Check') : stars.has(p.id) ? i('StarFill') : '') +
              (p.isNew ? '<em class="new-badge">ใหม่</em>' : ''),
            'ws-item' +
              (p.isNew ? ' is-new' : '') +
              (!importing && selected?.id === p.id ? ' chosen' : ''),
          ),
        )
        .join('') ||
      '<p>' +
        (query
          ? 'ไม่พบแพ็กที่ค้นหา'
          : tab === 'stars'
            ? 'กดดาวที่ชื่อแพ็กเพื่อเก็บไว้ที่นี่'
            : tab === 'extras'
              ? 'ยังไม่มีแพ็กเสริม'
              : 'ยังไม่มีแพ็ก') +
        '</p>'
  }
  function gallery(detail) {
    if (!selected || importing) return
    const { name, count, id } = selected
    const last = Math.ceil(count / 12)
    const active = id === current()
    const star = stars.has(id)
    const tools =
      (host() && local(id) ? button('remove', i('Trash'), 'round', 'ลบแพ็กจากห้อง') : '') +
      button(
        'star',
        i(star ? 'StarFill' : 'Star'),
        'round',
        star ? 'เอาออกจากรายการโปรด' : 'เพิ่มในรายการโปรด',
      )
    const pager =
      button('prev', i('ChevronLeft'), 'round', 'หน้าก่อน') +
      '<span>' +
      (page + 1) +
      ' / ' +
      last +
      '</span>' +
      button('next', i('ChevronRight'), 'round', 'หน้าถัดไป')
    const use =
      state && !host()
        ? '<span class="ws-hint">' + (active ? 'เลือกใช้ในห้องแล้ว' : 'เจ้าห้องเป็นคนเลือกแพ็ก') + '</span>'
        : button(
            'use',
            i(active ? 'Check' : 'Play') + (active ? 'ใช้อยู่' : state ? 'ใช้กับห้องนี้' : 'เล่นกับบอท'),
            'ws-action' + (active ? ' ws-active' : ''),
          )
    const grid = detail
      ? button(
          'grid',
          art(detail.key) + '<span>' + e(detail.name) + '</span>',
          'ws-detail',
          'กลับไปดูทั้งหน้า',
        )
      : cards
        ? cards
            .slice(page * 12, page * 12 + 12)
            .map((c, index) =>
              button(
                'card:' + (page * 12 + index),
                art(c.key) + '<span>' + e(c.name) + '</span>',
                'ws-card',
                e(c.name),
              ),
            )
            .join('')
        : '<p>กำลังโหลดการ์ด…</p>'
    $('#ws-content').innerHTML =
      '<div class="ws-title"><div><strong title="' +
      e(name) +
      '">' +
      e(name) +
      '</strong><small>' +
      source(id) +
      ' · ' +
      count +
      ' ใบ' +
      (selected.isNew ? '<em class="new-badge inline">ใหม่</em>' : '') +
      '</small></div>' +
      tools +
      '</div>' +
      (removing
        ? '<div class="ws-prompt"><p>ลบแพ็กนี้ออกจากห้องของทุกคน?' +
          (active ? ' ห้องจะกลับไปใช้ชุลมุนปนเป' : '') +
          '</p><div>' +
          button('cancel', 'ยกเลิก', 'ws-soft') +
          button('delete', 'ลบจากห้อง', 'ws-action') +
          '</div></div>'
        : '<div class="ws-grid">' +
          grid +
          '</div><div class="ws-foot"><div class="ws-pager">' +
          pager +
          '</div>' +
          use +
          '</div>')
    if (!removing) {
      $('[data-w="prev"]').disabled = !page
      $('[data-w="next"]').disabled = page + 1 >= last
      if ($('[data-w="use"]')) $('[data-w="use"]').disabled = active
    }
  }
  function preview(pack) {
    request?.abort()
    selected = pack
    importing = removing = false
    file = cards = null
    page = 0
    showStatus('')
    list()
    if (!pack) {
      $('#ws-content').innerHTML = '<p>เลือกแพ็กจากรายการเพื่อดูการ์ด</p>'
      return
    }
    gallery()
    request = new AbortController()
    const { signal } = request
    workshopRequest('packs/' + pack.id, 'GET', null, signal)
      .then((data) => {
        if (signal.aborted) return
        cards = data
        gallery()
      })
      .catch((err) => {
        if (signal.aborted) return
        cards = []
        gallery()
        showStatus(err.message)
      })
  }
  function importer() {
    importing = true
    list()
    showStatus('')
    const folder = 'webkitdirectory' in document.createElement('input')
    const info = !state
      ? 'สร้างห้องก่อน แล้วเปิด Workshop ในห้องรอเพื่อนำเข้าแพ็ก'
      : !host()
        ? 'ให้เจ้าห้องนำเข้าแพ็ก ทุกคนจะเห็นแพ็กพร้อมกัน'
        : state.uploads === false
          ? 'เซิร์ฟเวอร์ปิดการนำเข้าไฟล์'
          : 'แพ็กจะแชร์กับทุกคนในห้องและหายเมื่อปิดห้อง ใช้เฉพาะภาพที่แชร์ได้'
    $('#ws-content').innerHTML =
      '<div class="ws-import"><h3>นำเข้าแพ็กการ์ด</h3>' +
      '<p>กด Subscribe ใน Steam แล้วรอให้ดาวน์โหลดเสร็จ เลือกโฟลเดอร์ที่มี <b>pack.json</b> พร้อมภาพ หรือบีบอัดเป็น ZIP</p>' +
      '<code>steamapps/workshop/content/5589670/</code><p>24–60 ใบ · PNG, JPG, WebP · ไม่เกิน 12 MB</p>' +
      '<p>' +
      info +
      '</p>' +
      (canUpload()
        ? '<div class="ws-files">' +
          button('zip', i('Upload') + 'เลือก ZIP', 'ws-soft') +
          (folder ? button('folder', i('Pack') + 'เลือกโฟลเดอร์', 'ws-soft') : '') +
          '<input type="file" id="ws-zip" accept=".zip,application/zip" hidden><input type="file" id="ws-folder" webkitdirectory multiple hidden></div>' +
          '<small id="ws-file">ในห้อง ' +
          (state.workshop?.length || 0) +
          ' / 5 แพ็ก</small>'
        : '') +
      '<div class="ws-files">' +
      button('back', 'กลับ', 'ws-soft') +
      (canUpload() ? button('upload', 'เพิ่มเข้าห้อง', 'ws-action') : '') +
      '</div></div>'
    if (canUpload()) $('[data-w="upload"]').disabled = true
  }
  modal.addEventListener(
    'change',
    (ev) => {
      if (!ev.target.files?.length || busy) return
      file = ev.target.id === 'ws-folder' ? [...ev.target.files] : ev.target.files[0]
      $('#ws-file').textContent = file.name || file[0].webkitRelativePath.split('/')[0]
      $('[data-w="upload"]').disabled = false
      showStatus('')
    },
    { signal },
  )
  $('#ws-search').addEventListener(
    'input',
    () => {
      list()
      if (!busy && !visible.some((p) => p.id === selected?.id)) preview(visible[0])
    },
    { signal },
  )
  let start
  modal.addEventListener(
    'touchstart',
    (ev) => {
      start = ev.target.closest('.ws-grid') && ev.touches.length === 1 ? ev.touches[0] : null
    },
    { signal, passive: true },
  )
  modal.addEventListener(
    'touchend',
    (ev) => {
      if (!start || !$('.ws-grid')) return
      const end = ev.changedTouches[0]
      const dx = end.clientX - start.clientX
      if (Math.abs(dx) > Math.max(35, Math.abs(end.clientY - start.clientY) * 1.5))
        $(dx > 0 ? '[data-w="prev"]' : '[data-w="next"]').click()
      start = null
    },
    { signal, passive: true },
  )

  function revealAdded() {
    const pack = packs.find((p) => p.id === pendingId)
    if (!pack) return
    pendingId = null
    tab = 'all'
    $('#ws-search').value = ''
    preview(pack)
    $('.ws-list').scrollTop = 0
  }
  async function changePack(remove) {
    busy = true
    showStatus(remove ? 'กำลังลบ…' : 'กำลังตรวจสอบและเตรียมภาพ…')
    try {
      if (remove) {
        await workshopRequest('workshop/' + selected.id, 'DELETE', null, signal)
      } else {
        const body = Array.isArray(file) ? await folderZip(file) : file
        if ((body.size ?? body.byteLength) > limit) throw Error('แพ็กใหญ่เกิน 12 MB')
        const { id } = await workshopRequest('workshop', 'POST', body, signal)
        if (signal.aborted) return
        pendingId = id
        revealAdded()
      }
    } catch (err) {
      if (!signal.aborted)
        showStatus(err instanceof SyntaxError ? 'ตรวจรูปแบบ pack.json' : err.message)
    } finally {
      busy = false
    }
  }
  modal.addEventListener(
    'click',
    async (ev) => {
      const b = ev.target.closest('button[data-w]')
      if (!b || b.disabled || busy) return
      click()
      const [cmd, id] = b.dataset.w.split(':')
      if (cmd === 'steam') {
        try {
          if (await openSteam()) return
        } catch {}
        if (!signal.aborted) showStatus(workshopUrl)
      } else if (['all', 'extras', 'stars'].includes(cmd)) {
        tab = cmd
        list()
        if (visible.length) preview(visible[0])
        else if (cmd === 'extras') importer()
        else preview(null)
        $('.ws-list').scrollTop = 0
      } else if (cmd === 'preview') preview(packs.find((p) => p.id === id))
      else if (cmd === 'card') gallery(cards[Number(id)])
      else if (cmd === 'import') {
        file = null
        importer()
      } else if (cmd === 'zip' || cmd === 'folder') $('#ws-' + cmd).click()
      else if (cmd === 'upload' && file && canUpload()) await changePack(false)
      else if (cmd === 'back') preview(selected || visible[0])
      else if (cmd === 'use' && selected && (!state || host())) choose(selected.id)
      else if (cmd === 'delete' && removing && host() && local(selected.id)) await changePack(true)
      else if (cmd === 'star') {
        if (stars.has(selected.id)) stars.delete(selected.id)
        else stars.add(selected.id)
        save(
          'workshop-stars',
          [...stars].filter((id) => !local(id)),
        )
        list()
        if (tab === 'stars' && !stars.has(selected.id)) preview(visible[0])
        else gallery()
      } else if (selected) {
        if (cmd === 'prev') page--
        if (cmd === 'next') page++
        removing = cmd === 'remove'
        gallery()
      }
    },
    { signal },
  )
  return {
    update(library, next) {
      const wasHost = host()
      state = next
      packs = library
      if (pendingId) return revealAdded()
      if (importing && selected && !packs.some((p) => p.id === selected.id)) selected = null
      if (importing && wasHost !== host()) importer()
      else if (!importing && !packs.some((p) => p.id === selected?.id)) {
        preview(packs.find((p) => p.id === current()) || packs[0])
        $('.chosen')?.scrollIntoView({ block: 'nearest' })
      } else {
        if (!host()) removing = false
        list()
        gallery()
      }
    },
    dispose() {
      request?.abort()
      controller.abort()
      modal.classList.remove('workshop')
      modal.removeAttribute('aria-labelledby')
    },
  }
}
