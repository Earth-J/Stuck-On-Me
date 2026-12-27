// Keep the input surface separate from the transient DOM that is rebuilt on turns.
export function tableInput(canvas, { look, center, zoom, notify }) {
  const body = document.body
  let root,
    reticle,
    hint,
    slider,
    target,
    drag,
    latch = false,
    pending = false
  const locked = () => document.pointerLockElement === canvas
  const aiming = () => locked() || latch
  const enabled = () =>
    root?.isConnected &&
    !document.hidden &&
    !document.querySelector('dialog[open]') &&
    body.classList.contains('immersive') &&
    !document.getElementById('app').inert
  const world = (e) =>
    !e.target.closest('dialog, input, .zoom-rail, button:not(.tile,.their-card,[data-cap])')
  const touch = matchMedia('(pointer: coarse)')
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
  function updateCursor() {
    body.classList.toggle('free-look', !!root && aiming())
    body.classList.toggle('touch-look', !!root && touch.matches)
  }
  function release() {
    right = null
    edgeX = edgeY = 0
    drag = null
    latch = pending = false
    if (locked()) document.exitPointerLock()
    updateCursor()
  }
  function fallback() {
    if (!pending || !enabled()) return
    pending = false
    latch = true
    updateCursor()
    notify('ใช้เมาส์เล็งในหน้าต่าง • เลื่อนไปชิดขอบเพื่อหมุนต่อ • Esc เพื่อปล่อย')
  }
  function lock() {
    if (!enabled() || aiming() || pending) return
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
    if (locked() && (!pending || !enabled())) return release()
    latch = pending = false
    drag = null
    updateCursor()
  })
  window.addEventListener('blur', release)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release()
  })
  touch.addEventListener('change', updateCursor)
  new MutationObserver(() => {
    if (!enabled() && (drag || pending || aiming())) release()
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open', 'inert'] })

  let edgeX = 0,
    edgeY = 0
  window.addEventListener('mousemove', (e) => {
    if (!aiming() || !enabled()) return
    look(e.movementX, e.movementY, false)
    if (latch) {
      edgeX = e.clientX < 12 ? -1 : e.clientX > innerWidth - 12 ? 1 : 0
      edgeY = e.clientY < 12 ? -1 : e.clientY > innerHeight - 12 ? 1 : 0
    }
  })
  window.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) edgeX = edgeY = 0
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
        (!aiming() && performance.now() > suppressUntil)
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true,
  )
  window.addEventListener('pointerdown', (e) => {
    if (!enabled()) return
    suppressUntil = 0
    if (e.pointerType === 'mouse' && (aiming() || world(e)) && e.button === 1) {
      e.preventDefault()
      changeZoom(magnification > 1.01 ? 1 : 2)
      return
    }
    if (e.button !== 0) return
    const finger = e.pointerType !== 'mouse'
    if (aiming() && !finger) {
      e.preventDefault()
      suppressUntil = performance.now() + 500
      fire()
      return
    }
    if (!world(e)) return
    if (finger && e.clientX >= innerWidth / 2) {
      e.preventDefault()
      right = { id: e.pointerId, x: e.clientX, y: e.clientY }
      return
    }
    if (drag) return
    drag = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      finger,
      moved: false,
      blank: !e.target.closest('button'),
      first:
        !finger &&
        !body.classList.contains('selecting') &&
        e.target.closest('.tile:not(:disabled)'),
    }
  })
  let right
  window.addEventListener('pointermove', (e) => {
    if (right?.id === e.pointerId && Math.hypot(e.clientX - right.x, e.clientY - right.y) > 18)
      right = null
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
    if (e.pointerType !== 'mouse' && root && world(e)) {
      suppressUntil = performance.now() + 650
      if (right?.id === e.pointerId) fire()
    }
    if (right?.id === e.pointerId) right = null
    if (drag?.id !== e.pointerId) return
    const { moved, blank, finger } = drag
    drag = null
    if (moved) suppressUntil = performance.now() + 500
    else if (!finger && blank && e.button === 0) lock()
  })
  window.addEventListener('pointercancel', (e) => {
    if (drag?.id === e.pointerId) drag = null
    if (right?.id === e.pointerId) right = null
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
    if (e.code === 'KeyL' && !e.repeat) aiming() ? release() : lock()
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
    mount(el, cinematic) {
      setTarget(null)
      drag = right = null
      root = el
      if (!el && !cinematic) release()
      reticle = el?.querySelector('.reticle')
      hint = reticle?.querySelector('span')
      slider = el?.querySelector('.zoom-rail input')
      if (slider) {
        changeZoom(magnification)
        slider.oninput = () => changeZoom(Number(slider.value))
      } else if (!cinematic) changeZoom(1)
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
      if (latch && (edgeX || edgeY) && enabled()) {
        const speed = (Math.min(dt, 36) * innerHeight) / 850
        look(edgeX * speed, edgeY * speed, true)
      }
    },
  }
}
