// Keep the input surface separate from the transient DOM that is rebuilt on turns.
export function tableInput(canvas, { look, center, zoom, notify, sensitivity }) {
  const body = document.body
  const app = document.getElementById('app')
  const modal = document.getElementById('modal')
  let root,
    reticle,
    hint,
    slider,
    target,
    drag,
    lobby = false,
    cinematic = false,
    latch = false,
    pending = false
  const locked = () => document.pointerLockElement === canvas
  const aiming = () => locked() || latch
  const enabled = () => !lobby && !cinematic && available() && body.classList.contains('immersive')
  const world = (e) =>
    !e.target.closest('dialog, input, .zoom-rail, button:not(.tile,.their-card,[data-cap])')
  const touch = matchMedia('(pointer: coarse)')
  const mobile =
    new URLSearchParams(location.search).get('platform') === 'mobile' ||
    document.documentElement.classList.contains('phone') ||
    (navigator.maxTouchPoints > 1 && /Mac|iPad/.test(navigator.platform))
  let usingTouch = touch.matches || mobile
  const dragLimit = 6
  function pan(x, y, drag) {
    const gain = sensitivity()
    look(x * gain, y * gain, drag)
  }
  let magnification = 1
  function changeZoom(value) {
    magnification = Math.max(1, Math.min(2.5, value))
    if (slider) {
      slider.value = String(magnification)
      slider.setAttribute('aria-valuetext', magnification.toFixed(1) + ' เท่า')
    }
    zoom(magnification)
  }
  function reset() {
    changeZoom(1)
    center()
  }
  function setTarget(el, name) {
    if (target === el) return
    target?.classList.remove('aimed')
    target = el
    if (!reticle) return
    el?.classList.add('aimed')
    reticle.classList.toggle('over', !!el)
    hint.textContent = name || ''
  }
  // Native pointer lock can be denied by the embedding client. Keep its
  // state separate from the fallback free look used at the table.
  let auto = false,
    captured = false,
    denied = false,
    entryTimer
  let edgeX = 0,
    edgeY = 0,
    lastX,
    lastY
  let finger
  const available = () => root?.isConnected && !document.hidden && !modal.open && !app.inert
  // Keep the original lock across the lobby. While locked, the browser
  // sends mouse events to the canvas instead of the controls under it.
  const pointer = document.createElement('i')
  pointer.id = 'lobby-pointer'
  pointer.hidden = true
  pointer.setAttribute('aria-hidden', 'true')
  body.append(pointer)
  let pointerX = innerWidth / 2,
    pointerY = innerHeight / 2,
    hovered
  const underPointer = () => document.elementFromPoint(pointerX, pointerY)
  function movePointer(dx = 0, dy = 0) {
    pointerX = Math.max(0, Math.min(innerWidth - 1, pointerX + dx))
    pointerY = Math.max(0, Math.min(innerHeight - 1, pointerY + dy))
    const button = pointer.hidden ? null : underPointer()?.closest('button:enabled')
    if (hovered !== button) {
      hovered?.classList.remove('lobby-hover')
      hovered = button
      hovered?.classList.add('lobby-hover')
    }
    pointer.style.transform = `translate3d(${pointerX}px,${pointerY}px,0) translate(-50%,-50%)`
  }
  window.addEventListener('resize', () => {
    if (!pointer.hidden) movePointer()
  })
  function updateCursor() {
    const playing = !!root && !lobby
    body.classList.toggle('free-look', playing && aiming())
    body.classList.toggle('needs-lock', playing && latch && !locked() && !denied)
    body.classList.toggle('lock-denied', playing && latch && !locked() && denied)
    body.classList.toggle('touch-look', playing && usingTouch)
    pointer.hidden = !(lobby && captured && locked() && available())
    if (!pointer.hidden || hovered) movePointer()
  }
  function clearMotion() {
    drag = lastX = lastY = null
    finger = null
    edgeX = edgeY = 0
  }
  function release(resume = false) {
    clearTimeout(entryTimer)
    entryTimer = null
    clearMotion()
    if (!resume) auto = false
    latch = pending = false
    captured = false
    if (locked()) document.exitPointerLock()
    updateCursor()
  }
  function fallback() {
    if (!pending) return
    pending = false
    denied = true
    updateCursor()
    if (!lobby && latch && available()) notify('เลื่อนเมาส์ชิดขอบเพื่อหมุนต่อ · Esc เพื่อใช้เมนู')
  }
  function lock(gesture = true) {
    if (!available() && !entryTimer) return
    auto = latch = true
    updateCursor()
    if (locked() || pending || denied || !canvas.isConnected || !document.hasFocus()) return
    if (!gesture && !navigator.userActivation?.isActive) return
    pending = true
    try {
      if (!canvas.requestPointerLock) return fallback()
      canvas.requestPointerLock()?.catch(fallback)
    } catch {
      fallback()
    }
  }
  // Both host and guests click Discord Start before the server assigns
  // seats. Request lock in that gesture, before the network round trip.
  function lockOnStart(e) {
    if (
      (root && !lobby) ||
      usingTouch ||
      !e.isTrusted ||
      modal.open ||
      app.inert ||
      entryTimer ||
      locked() ||
      pending
    )
      return
    const cmd = e.target.closest?.('button[data-do]:enabled')?.dataset.do
    if (!['discord', 'start', 'solo', 'next', 'again'].includes(cmd)) return
    if (cmd === 'discord' && e.detail) {
      pointerX = e.clientX
      pointerY = e.clientY
    }
    denied = false
    entryTimer = setTimeout(() => release(), 5000)
    lock()
  }
  app.addEventListener('click', lockOnStart, true)
  document.addEventListener('pointerlockerror', fallback)
  document.addEventListener('pointerlockchange', () => {
    pending = false
    if (locked()) {
      if (!auto || (!available() && !entryTimer)) return release()
      captured = true
      edgeX = edgeY = 0
    } else if (captured) {
      // A native Escape can leave pointer lock without sending a keydown.
      release()
    }
    updateCursor()
  })
  function syncFocus() {
    if (entryTimer && !document.hidden && !modal.open && !app.inert) return
    if (!available()) {
      if (drag || finger || aiming() || pending) release(true)
    } else if (auto && !aiming()) lock(false)
  }
  window.addEventListener('blur', () => release(true))
  window.addEventListener('focus', syncFocus)
  document.addEventListener('visibilitychange', syncFocus)
  touch.addEventListener('change', () => {
    usingTouch = touch.matches || mobile
    if (usingTouch) release()
    updateCursor()
  })
  const focusObserver = new MutationObserver(syncFocus)
  focusObserver.observe(modal, { attributeFilter: ['open'] })
  focusObserver.observe(app, { attributeFilter: ['inert'] })

  window.addEventListener('mousemove', (e) => {
    if (!pointer.hidden) return movePointer(e.movementX, e.movementY)
    if (!aiming() || !enabled()) return
    const x = e.clientX,
      y = e.clientY
    if (locked()) pan(e.movementX, e.movementY, false)
    else {
      const dx = e.movementX || (lastX != null ? x - lastX : 0)
      const dy = e.movementY || (lastY != null ? y - lastY : 0)
      lastX = x
      lastY = y
      pan(dx, dy, false)
      edgeX = x < 20 ? -1 : x > innerWidth - 20 ? 1 : 0
      edgeY = y < 20 ? -1 : y > innerHeight - 20 ? 1 : 0
    }
  })
  window.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) {
      lastX = lastY = null
      edgeX = edgeY = 0
    }
  })
  const fire = () => {
    if (enabled() && target?.isConnected && !target.disabled) target.click()
  }
  // Touch activation happens on release. Ignore the browser's subsequent
  // compatibility click, even if opening a modal replaced the target.
  let suppressUntil = 0
  window.addEventListener(
    'click',
    (e) => {
      if (lobby) {
        if (!pointer.hidden && e.detail && e.target === canvas) {
          e.preventDefault()
          e.stopImmediatePropagation()
          underPointer()?.closest('button:enabled')?.click()
        }
        return
      }
      if (
        !e.detail ||
        e.target.closest?.('dialog') ||
        !root ||
        !body.classList.contains('immersive') ||
        (!aiming() && performance.now() > suppressUntil)
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true,
  )
  // A stable target keeps a drag alive across board re-renders. Some
  // WebViews expose both APIs but deliver moves through just one of them.
  const pad = document.createElement('div')
  pad.id = 'look-pad'
  pad.setAttribute('aria-hidden', 'true')
  body.append(pad)
  function beginFinger(source, id, x, y) {
    if (!enabled()) return
    if (!finger) {
      finger = { x, y, started: performance.now(), moving: false }
    } else if (finger[source] != null || Math.hypot(x - finger.x, y - finger.y) > 8) {
      return
    }
    finger[source] = id
  }
  function moveFinger(source, id, x, y) {
    const f = finger
    if (!f || f[source] !== id || !enabled() || (f.stream && f.stream !== source)) return
    const dx = x - f.x,
      dy = y - f.y
    if (!f.moving && Math.hypot(dx, dy) < 8) return
    f.stream = source
    f.moving = true
    f.x = x
    f.y = y
    pan(-dx, dy, true)
  }
  function endFinger(source, id, x, y, cancel) {
    const f = finger
    if (!f || f[source] !== id) return
    if (cancel && source === 'pointer' && f.touch != null) {
      // WebKit can cancel a pointer while continuing native touch events.
      f.pointer = f.stream = null
      f.cancelled = true
      return
    }
    if (!cancel) moveFinger(source, id, x, y)
    finger = null
    suppressUntil = performance.now() + 450
    if (!cancel && !f.cancelled && !f.moving && performance.now() - f.started <= 350) fire()
  }
  function onTouch(e) {
    if (e.cancelable) e.preventDefault()
    for (const point of e.changedTouches) {
      const { identifier: id, clientX: x, clientY: y } = point
      if (e.type === 'touchstart') beginFinger('touch', id, x, y)
      else if (e.type === 'touchmove') moveFinger('touch', id, x, y)
      else endFinger('touch', id, x, y, e.type === 'touchcancel')
    }
  }
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'])
    pad.addEventListener(type, onTouch, { passive: false })
  pad.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !enabled()) return
    e.preventDefault()
    beginFinger('pointer', e.pointerId, e.clientX, e.clientY)
    if (finger?.pointer === e.pointerId && e.isTrusted && !pad.hasPointerCapture?.(e.pointerId))
      pad.setPointerCapture?.(e.pointerId)
  })
  pad.addEventListener('pointermove', (e) => {
    moveFinger('pointer', e.pointerId, e.clientX, e.clientY)
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    pad.addEventListener(type, (e) => {
      endFinger('pointer', e.pointerId, e.clientX, e.clientY, type !== 'pointerup')
    })
  window.addEventListener('pointerdown', (e) => {
    if (e.target === pad) return
    suppressUntil = 0
    if (e.pointerType !== 'mouse') {
      if (available() && (!usingTouch || aiming())) {
        usingTouch = true
        release()
      }
      return
    }
    if (lobby) return
    if (latch && !locked() && available()) lock()
    if (!enabled()) return
    if ((aiming() || world(e)) && e.button === 1) {
      e.preventDefault()
      changeZoom(magnification > 1.01 ? 1 : 2)
      return
    }
    if (e.button !== 0) return
    if (aiming()) {
      e.preventDefault()
      suppressUntil = performance.now() + 500
      fire()
      return
    }
    if (!world(e) || drag) return
    drag = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      moved: false,
      blank: !e.target.closest('button'),
      first: !body.classList.contains('selecting') && e.target.closest('.tile:not(:disabled)'),
    }
  })
  window.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId || !enabled()) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < dragLimit) return
    drag.moved = true
    drag.x = e.clientX
    drag.y = e.clientY
    if (drag.first) {
      // A sweep sets each crossed card to the same state, once. A private
      // server acknowledgement may arrive after the pointer crosses it again.
      if (!drag.swept) {
        drag.swept = new Set([drag.first])
        drag.down = !drag.first.classList.contains('down')
        drag.first.click()
      }
      const tile = e.target.closest('.tile:not(:disabled)')
      if (tile && !drag.swept.has(tile)) {
        drag.swept.add(tile)
        if (tile.classList.contains('down') !== drag.down) tile.click()
      }
    } else pan(-dx, dy, true)
  })
  window.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return
    const { moved, blank } = drag
    drag = null
    if (moved) suppressUntil = performance.now() + 500
    else if (blank && e.button === 0) {
      denied = false
      lock()
    }
  })
  window.addEventListener('pointercancel', (e) => {
    if (drag?.id === e.pointerId) drag = null
  })
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || !e.deltaY) return
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 240 : 1)
      if (!pointer.hidden) {
        e.preventDefault()
        underPointer()?.closest('.settings, .roster, .members')?.scrollBy(0, dy)
        return
      }
      if (!enabled() || !world(e)) return
      e.preventDefault()
      changeZoom(magnification * Math.exp(-Math.max(-200, Math.min(200, dy)) * 0.0018))
    },
    { passive: false },
  )
  window.addEventListener('keydown', (e) => {
    if ((e.key === 'Escape' || e.key === 'Alt') && aiming()) release()
    if (!available() || e.target.matches?.('input,textarea') || e.ctrlKey || e.metaKey || e.altKey)
      return
    if (e.code === 'KeyL' && !e.repeat) {
      denied = false
      locked() ? release() : lock()
      return
    }
    if (!enabled()) return
    if (latch && !locked() && !e.repeat && (e.code === 'Space' || e.key.startsWith('Arrow'))) lock()
    if (e.key === 'Home') reset()
    if (e.code === 'KeyN' && !e.repeat) root.querySelector('[data-cap=pass]')?.click()
    if (e.key === 'ArrowLeft') look(-0.24 * innerHeight, 0, true)
    if (e.key === 'ArrowRight') look(0.24 * innerHeight, 0, true)
    if (e.key === 'ArrowUp') look(0, -0.09 * innerHeight, true)
    if (e.key === 'ArrowDown') look(0, 0.09 * innerHeight, true)
    if (e.code === 'Space' && (aiming() || !e.target.closest?.('button'))) {
      e.preventDefault()
      if (!e.repeat) fire()
    }
  })
  window.addEventListener('dblclick', (e) => {
    if (enabled() && world(e) && !target && !e.target.closest('button')) reset()
  })
  window.addEventListener('contextmenu', (ev) => {
    if (enabled() && world(ev)) ev.preventDefault()
  })
  return {
    mount(el, playingAnimation) {
      setTarget(null)
      const nextLobby = !!el?.classList.contains('lobby')
      const entering = el && (!root || lobby !== nextLobby)
      if (entering || playingAnimation || !el) clearMotion()
      root = el
      lobby = nextLobby
      cinematic = playingAnimation
      if (!el) release()
      else if (lobby) {
        clearTimeout(entryTimer)
        entryTimer = null
      } else if (entering && !usingTouch) {
        if (!entryTimer) denied = false
        clearTimeout(entryTimer)
        entryTimer = null
        auto = true
        lock(false)
      }
      reticle = el?.querySelector('.reticle')
      hint = reticle?.querySelector('span')
      slider = el?.querySelector('.zoom-rail input')
      if (slider) {
        changeZoom(magnification)
        slider.oninput = () => changeZoom(Number(slider.value))
      } else if (!el) changeZoom(1)
      updateCursor()
    },
    aiming,
    setTarget,
    release,
    reset,
    get dragging() {
      return !!drag?.moved
    },
    tick(dt) {
      if (latch && !locked() && (edgeX || edgeY) && enabled()) {
        const speed = (Math.min(dt, 36) * innerHeight) / 850
        pan(edgeX * speed, edgeY * speed, true)
      }
    },
  }
}
