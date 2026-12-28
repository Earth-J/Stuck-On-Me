// Keep the input surface separate from the transient DOM that is rebuilt on turns.
export function tableInput(canvas, { look, center, zoom, notify }) {
  const body = document.body
  const app = document.getElementById('app')
  const modal = document.getElementById('modal')
  let root,
    reticle,
    hint,
    slider,
    target,
    drag,
    cinematic = false,
    latch = false,
    pending = false
  const locked = () => document.pointerLockElement === canvas
  const aiming = () => locked() || latch
  const enabled = () => !cinematic && available() && body.classList.contains('immersive')
  const world = (e) =>
    !e.target.closest('dialog, input, .zoom-rail, button:not(.tile,.their-card,[data-cap])')
  const touch = matchMedia('(pointer: coarse)')
  let usingTouch =
    touch.matches ||
    new URLSearchParams(location.search).get('platform') === 'mobile' ||
    document.documentElement.classList.contains('phone') ||
    (navigator.maxTouchPoints > 1 && /Mac|iPad/.test(navigator.platform))
  const dragLimit = 6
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
  // Enter free look on the first play snapshot, even for guests who have no
  // recent user activation. Only the host browser can grant native capture.
  let auto = false,
    captured = false,
    denied = false
  let edgeX = 0,
    edgeY = 0,
    lastX,
    lastY
  const fingers = new Map()
  const available = () => root?.isConnected && !document.hidden && !modal.open && !app.inert
  function updateCursor() {
    body.classList.toggle('free-look', !!root && aiming())
    body.classList.toggle('touch-look', !!root && usingTouch)
  }
  function clearMotion() {
    drag = lastX = lastY = null
    fingers.clear()
    edgeX = edgeY = 0
  }
  function release(resume = false) {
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
    if (latch && available()) notify('เลื่อนเมาส์ชิดขอบเพื่อหมุนต่อ · Esc เพื่อใช้เมนู')
  }
  function lock(gesture = true) {
    if (!available()) return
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
  document.addEventListener('pointerlockerror', fallback)
  document.addEventListener('pointerlockchange', () => {
    pending = false
    if (locked()) {
      if (!auto || !available()) return release()
      captured = true
      edgeX = edgeY = 0
    } else if (captured) {
      // A native Escape can leave pointer lock without sending a keydown.
      release()
    }
  })
  function syncFocus() {
    if (!available()) {
      if (drag || fingers.size || aiming() || pending) release(true)
    } else if (auto && !aiming()) lock(false)
  }
  window.addEventListener('blur', () => release(true))
  window.addEventListener('focus', syncFocus)
  document.addEventListener('visibilitychange', syncFocus)
  touch.addEventListener('change', () => {
    usingTouch = touch.matches
    if (usingTouch) release()
    updateCursor()
  })
  const focusObserver = new MutationObserver(syncFocus)
  focusObserver.observe(modal, { attributeFilter: ['open'] })
  focusObserver.observe(app, { attributeFilter: ['inert'] })

  window.addEventListener('mousemove', (e) => {
    if (!aiming() || !enabled()) return
    const x = e.clientX,
      y = e.clientY
    if (locked()) look(e.movementX, e.movementY, false)
    else {
      const dx = e.movementX || (lastX != null ? x - lastX : 0)
      const dy = e.movementY || (lastY != null ? y - lastY : 0)
      lastX = x
      lastY = y
      look(dx, dy, false)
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
  // A swipe can start on either side, even on a card. A short right tap
  // fires on release, so changing from a tap to a swipe never flips a card.
  function beginFinger(id, x, y) {
    if (!usingTouch || aiming()) {
      usingTouch = true
      release()
    }
    fingers.set(id, { x, y, tap: x >= innerWidth / 2, moving: false })
  }
  function moveFinger(id, x, y) {
    const f = fingers.get(id)
    if (!f || !enabled()) return
    const dx = x - f.x,
      dy = y - f.y
    if (!f.moving && Math.hypot(dx, dy) < 8) return
    f.moving = true
    f.x = x
    f.y = y
    look(-dx, -dy, true)
  }
  function endFinger(id, cancel) {
    const f = fingers.get(id)
    if (!f) return
    fingers.delete(id)
    suppressUntil = performance.now() + 500
    if (!cancel && !f.moving && f.tap) fire()
  }
  // On iOS and Discord WebViews a scroll recognizer can cancel a pointer
  // stream. Claim only game-surface touches, leaving controls and dialogs native.
  const nativeTouches = 'ontouchstart' in window
  function onTouch(e) {
    if (e.type === 'touchstart' && (!enabled() || !world(e))) return
    for (const point of e.changedTouches) {
      const { identifier: id, clientX: x, clientY: y } = point
      if (e.type === 'touchstart') beginFinger(id, x, y)
      else if (!fingers.has(id)) continue
      else if (e.type === 'touchmove') moveFinger(id, x, y)
      else endFinger(id, e.type === 'touchcancel')
      if (e.cancelable) e.preventDefault()
    }
  }
  if (nativeTouches) {
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'])
      window.addEventListener(type, onTouch, { capture: true, passive: false })
  }
  window.addEventListener('pointerdown', (e) => {
    if (!enabled()) return
    suppressUntil = 0
    if (e.pointerType !== 'mouse') {
      if (nativeTouches && e.pointerType === 'touch') return
      if (!world(e)) return
      e.preventDefault()
      beginFinger(e.pointerId, e.clientX, e.clientY)
      if (e.target.hasPointerCapture?.(e.pointerId) === false && e.isTrusted)
        e.target.setPointerCapture(e.pointerId)
      return
    }
    if (aiming() && !locked()) lock()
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
    if (e.pointerType !== 'mouse') {
      if (!nativeTouches || e.pointerType !== 'touch') moveFinger(e.pointerId, e.clientX, e.clientY)
      return
    }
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
    } else look(-dx, -dy, true)
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') {
      if (!nativeTouches || e.pointerType !== 'touch') endFinger(e.pointerId, false)
      return
    }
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
    if (!nativeTouches || e.pointerType !== 'touch') endFinger(e.pointerId, true)
  })
  window.addEventListener(
    'wheel',
    (e) => {
      if (!enabled() || e.ctrlKey || !world(e) || !e.deltaY) return
      e.preventDefault()
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 240 : 1)
      changeZoom(magnification * Math.exp(-Math.max(-200, Math.min(200, dy)) * 0.0018))
    },
    { passive: false },
  )
  window.addEventListener('keydown', (e) => {
    if ((e.key === 'Escape' || e.key === 'Alt') && aiming()) release()
    if (!enabled() || e.target.matches?.('input,textarea') || e.ctrlKey || e.metaKey) return
    if (e.code === 'KeyL' && !e.repeat) {
      denied = false
      aiming() ? release() : lock()
    }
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
      const entering = el && !root
      if (entering || playingAnimation || !el) clearMotion()
      root = el
      cinematic = playingAnimation
      if (!el) release()
      else if (entering && !usingTouch) {
        denied = false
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
        look(edgeX * speed, edgeY * speed, true)
      }
    },
  }
}
