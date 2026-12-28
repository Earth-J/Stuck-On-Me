// Monitor rendered frames, not raw rAF callbacks on high refresh displays.
// The time windows ignore isolated stalls, tab switches and reduced-motion mode.
export function frameBudget() {
  let elapsed = 0,
    frames = 0,
    smoothWindows = 0
  let level = 0
  return {
    get scale() {
      return 1 - level * 0.09
    },
    sample(dt) {
      if (!(dt > 0 && dt < 250)) {
        elapsed = frames = smoothWindows = 0
        return false
      }
      elapsed += dt
      frames++
      if (elapsed < 1800) return false
      const average = elapsed / frames
      elapsed = frames = 0
      smoothWindows = average < 17.3 ? smoothWindows + 1 : 0
      if (average > 20 && level < 3) {
        level = Math.min(3, level + (average > 33 ? 2 : 1))
        return true
      }
      // Restore detail slowly so a single good frame won't resize the buffer.
      if (level && smoothWindows >= 6) {
        level--
        smoothWindows = 0
        return true
      }
      return false
    },
  }
}
