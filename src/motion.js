// Times in seconds, in the room clock. Angles arrive from the table in radians.
// Native reference: SOMPuppet tick, som.Blink, MouthOpen and Moment* settings.
export const rad = Math.PI / 180
export const unit = (n) => Math.max(0, Math.min(1, n))
export function smooth(n) {
  const x = unit(n)
  return x * x * (3 - 2 * x)
}

// Same seed and time at every seat. No random numbers in the render loop.
export function noise(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}
export function gaze(time, seed) {
  // One blink per four-second window, spaced 2–6s apart, sometimes a double.
  const t = time + seed
  const k = Math.floor(t / 4)
  const age = t - k * 4 - 0.65 - 2 * noise(k + seed)
  const blink = (s) => unit(Math.min(s / 0.06, (0.18 - s) / 0.12))
  const closed = blink(age) + (noise(k * 7.3 + seed) < 0.15 ? blink(age - 0.35) : 0)
  const seq = Math.floor(t / 0.8)
  const phase = smooth((t - 0.8 * seq) / 0.08)
  const dart = (n) => 2 * ((1 - phase) * noise(n - 1) + phase * noise(n)) - 1
  return { closed, yaw: dart(seq + seed) * 5 * rad, pitch: dart(seq + 23 + seed) * 3 * rad }
}

export function moment(state, now, reduced) {
  const cue = state?.guessing || state?.event
  if (!cue) return null
  const result = state.event
  const age = Math.max(0, (now - cue.at) / 1000)
  const left = Math.max(0, (state.deadline - now) / 1000)
  const pressure = result ? 0 : unit(1 - left / 1.8)
  const right = !!result?.correct
  const wrong = !!result && !right
  const focus = result
    ? 1 - smooth((age - (right ? 0.83 : 0.31)) / (right ? 0.77 : 0.58))
    : smooth(age / 0.64)
  const squash = wrong ? 1 - Math.exp(-10 * age) : 0
  const rebound = result && age < 0.9 ? -0.24 * Math.exp(-6 * age) * Math.sin(26 * age) : 0
  return {
    player: cue.player,
    age,
    right,
    wrong,
    left,
    pressure: reduced ? 0 : pressure,
    focus: reduced ? 0 : focus,
    zoom: reduced ? 0 : result ? 1 - smooth(age / 0.42) : smooth(pressure),
    squash: reduced ? 0 : squash,
    scale: reduced ? 1 : 1 + 0.55 * pressure ** 2 + rebound,
    cheer: !reduced && right ? Math.sin(8 * age) * Math.exp(-2.8 * age) : 0,
    shake: reduced
      ? 0
      : result
        ? (Math.sin(age * 49) + 0.3 * Math.sin(age * 83)) *
          Math.exp(-8 * age) *
          (right ? 0.012 : 0.038)
        : pressure ** 3 * (0.0038 * Math.sin(age * 42) + 0.002 * Math.sin(age * 68)),
    light: reduced || !result ? 0 : (right ? 0.7 : -0.8) * smooth(1 - age / (right ? 0.94 : 1.28)),
  }
}

// Integral of the native .30 speed through 450 ms, then a linear 500 ms
// ramp back to real time. Works on a fresh connection halfway through a burst.
export function stuffingTime(age) {
  const ramp = unit((age - 0.45) / 0.5)
  return age * 0.3 + 0.175 * ramp * ramp + 0.7 * Math.max(0, age - 0.95)
}

export function slump(player, now) {
  if (player.missedAt == null) return 0
  const elapsed = Math.max(0, (now - player.missedAt) / 1000)
  const hold = player.status === 'out' ? 2.45 : 1.03
  return (1 - Math.exp(-6 * elapsed)) * Math.exp(-1.8 * Math.max(0, elapsed - hold))
}
