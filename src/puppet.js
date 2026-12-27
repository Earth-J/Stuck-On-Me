import * as T from 'three'
import { gaze, rad, slump, smooth, unit } from './motion.js'
import { headPose, lookAtSeat } from './seating.js'

const clamp = T.MathUtils.clamp
const throatShape = new T.SphereGeometry(1, 16, 10)
const lining = new T.MeshBasicMaterial({ color: 0x290f0e })
const joint = (parent, x, y, z, mesh) => {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  if (mesh) g.attach(mesh)
  return g
}

// Pivot the original rigid meshes about the authored sockets. GLTF meshopt
// embeds its own scale and translation, so never animate mesh transforms.
export function rig(model) {
  const piece = (name) => model.getObjectByName(name)
  const torso = joint(model, 0, -0.24, 0, piece('body'))
  const pivot = joint(torso, 0, 0.318, 0, piece('head'))
  const jaw = joint(pivot, 0, 0.082, -0.125, piece('jaw'))
  const throat = new T.Mesh(throatShape, lining)
  pivot.add(throat)
  const arms = [],
    eyes = []
  for (const side of ['L', 'R']) {
    const dir = side === 'L' ? 1 : -1
    const pin = dir > 0 ? [0.1249, -0.1019, 0.0226] : [-0.1277, -0.1014, 0.0232]
    const upper = joint(torso, pin[0], pin[1] + 0.24, pin[2], piece('upper' + side))
    const lower = joint(
      upper,
      0.1241 * dir - pin[0],
      -0.1822 - pin[1],
      0.0451 - pin[2],
      piece('lower' + side),
    )
    arms.push({ upper, lower, dir })
    const pupil = piece('eye' + side)
    if (!pupil) continue
    const center = new T.Box3().setFromObject(pupil).getCenter(new T.Vector3())
    const { x, y, z } = center
    const lid = piece('lid' + side)
    const eye = joint(pivot, x, y - 0.078, z - 0.052, pupil)
    const cover = lid ? joint(pivot, x, y - 0.078, z - 0.052, lid) : null
    if (cover) cover.visible = false
    eyes.push({ eye, cover })
  }
  return { torso, pivot, jaw, throat, arms, eyes, yaw: 0, pitch: 0, voice: 0, accent: 0 }
}

// ESOMEmote order. Apply gestures in the puppet's own coordinate frame so
// the same nod or head shake is visible from every chair.
export function gesture(index, age) {
  const beat = 0.22 * Math.sin(age * 13) * unit(1.4 - age)
  const wave = (time, rise, fall) =>
    (1 - Math.exp(-rise * age)) * Math.exp(-fall * Math.max(0, age - time))
  const laugh = index === 0 ? wave(1.15, 9, 7) : 0
  const bravo = index === 3 ? wave(1.8, 6, 6) : 0
  const surprise = index === 4 ? unit(1 - age * 2.2) : 0
  const sigh = index === 5 ? 0.75 * wave(2.2, 4, 4) : 0
  const peek = index === 6 ? smooth((age - 0.6) / 0.4) * unit((2.25 - age) / 0.2) ** 2 : 0
  const searching =
    index === 6 && age < 0.6 ? Math.sin(age * 10.471975) * Math.sin(age * 5.235988) * 18 * rad : 0
  return {
    yaw: (index === 2 ? beat : 0) + searching,
    nod: (index === 1 ? beat : 0) + sigh * 7 * rad + peek * 0.12 - surprise * 0.29,
    lift: (bravo + laugh) * 0.04 * Math.abs(Math.sin(age * 8)) - 0.025 * surprise - 0.02 * sigh,
    jaw: Math.max(surprise, laugh * (0.54 + 0.45 * Math.sin(20 * age)), sigh * 0.17),
    peek,
    clap: bravo * (0.5 - 0.5 * Math.cos(16 * age)),
    bravo,
  }
}
const neutral = gesture(-1, 0)

export function pose(a, state, cue, now, dt, talking, target, reduced) {
  const p = a.player
  const t = now / 1000
  const seed = a.seed
  const active = cue && cue.player === p.id ? cue : null
  const watch = cue && !active && state.players.find((other) => other.id === cue.player)
  const look = headPose(p, target?.seat, state?.seatCount, t, seed)
  const press = active?.pressure || 0
  const cheer = active?.cheer || 0
  const focus = active?.focus || 0
  const down = reduced ? 0 : slump(p, now)
  const age = (now - a.emoteAt) / 1000
  const em = !reduced && !cue && age >= 0 && age < 3 ? gesture(a.emote, age) : neutral
  const flat = reduced
    ? 0
    : p.status === 'out'
      ? (active?.squash ?? 1)
      : (active?.squash || 0) * down
  a.flat = flat
  const reachAge = (now - a.reachAt) / 1000
  const reach =
    !reduced && reachAge >= 0 && reachAge < 0.62
      ? smooth(reachAge / 0.22) * smooth((0.62 - reachAge) / 0.29)
      : 0
  const attention = watch ? cue.focus : 0
  // Stagger the audience by seat, keeping the reaction in sync across clients.
  const beat = attention && !reduced ? Math.max(0, cue.age - 0.055 * (p.seat % 4)) : 0
  const flinch = beat && (cue.wrong || cue.right) ? Math.sin(beat * 10) * Math.exp(-4 * beat) : 0
  const lean = attention ? cue.pressure * attention : 0
  const yaw = attention
    ? T.MathUtils.lerp(look.horizontal, lookAtSeat(p.seat, watch.seat, state.seatCount), attention)
    : look.horizontal
  const follow = reduced ? 1 : unit(dt * (p.bot ? 5 : 8))
  const free = (1 - focus) * (1 - down)
  a.yaw += (clamp(yaw, -65 * rad, 65 * rad) * free - a.yaw) * follow
  a.pitch +=
    (clamp(look.vertical * (1 - attention) + reach * 0.35, -18 * rad, 28 * rad) * free - a.pitch) *
    follow

  const idle = reduced ? 0 : Math.sin(t * 1.1 + seed)
  const breath = reduced ? 0 : Math.sin(t * 1.6 + seed)
  const eyes = reduced ? { yaw: 0, pitch: 0, closed: 0 } : gaze(t, seed)
  const sewn = !a.eyes.length
  const shift = a.yaw * 0.17 + eyes.yaw
  for (const { eye, cover } of a.eyes) {
    eye.rotation.set(clamp(a.pitch * 0.23 + eyes.pitch, -0.15, 0.15), clamp(shift, -0.22, 0.22), 0)
    const close = Math.max(eyes.closed * (1 - press), down * 0.96, cue?.wrong ? 1.7 * flinch : 0)
    eye.scale.y = Math.max(0.02, 1 - close)
    if (cover) {
      cover.visible = close > 0.06
      cover.rotation.x = -1.6 * (1 - close)
    }
  }

  // Discord supplies speaking edges, not microphone samples. Shape syllables
  // using the native fallback envelope, retaining the 20° hinge and 1.35 gain.
  const syllable = Math.abs(Math.sin(t * 9 + seed * 3)) * (0.6 + Math.sin(t * 2.3 + seed) * 0.4)
  const voice = talking ? (reduced ? 0.45 : syllable) : 0
  a.accent = Math.max(a.accent * Math.exp(-10 * dt), voice - a.voice > 0.12 ? unit(voice * 1.2) : 0)
  a.voice += (voice - a.voice) * unit(dt * (voice > a.voice ? 40 : 16))
  const open = Math.max(em.jaw, a.voice, 0.94 * smooth(press * 2), Math.max(0, cheer) * 0.6)
  const movement = reduced ? 0 : 1
  a.jaw.rotation.x = open * 27 * rad
  a.throat.visible = open > 0.04
  a.throat.position.set(0, 0.082 - 0.024 * open, -0.026)
  a.throat.scale.set(0.139, 0.074 * open, 0.081)
  a.torso.position.set(
    0,
    -0.24 + 0.00546 * breath - 0.03 * down + 0.007 * a.accent * movement + 0.091 * cheer + em.lift,
    0.02 * down + 0.04 * reach + 0.008 * a.voice + 0.012 * lean - 0.027 * flinch,
  )
  a.torso.rotation.set(
    26 * rad * down + 0.28 * reach - 0.09 * cheer + 0.074 * lean - 0.13 * flinch,
    0.3 * a.yaw,
    idle * 1.82 * rad,
    'YXZ',
  )
  a.pivot.position.set(
    0,
    0.318 + 0.0065 * Math.sin(11 * t + seed) * a.voice * movement,
    0.008 * Math.sin(47 * t) * press,
  )
  const bounce = (active?.scale ?? 1) * (1 - open * 0.02)
  a.pivot.scale.set(
    bounce * (1 + flat * 0.12),
    (active?.scale ?? 1) * (1 - flat * 0.3) * (1 + open * 0.05),
    bounce * (1 + flat * 0.12),
  )
  const roll =
    idle * 2.979 +
    movement *
      (Math.sin(7.3 * t + seed) * open * 2.607 + Math.sin(5 * t + seed) * a.voice * 2.235) +
    Math.sin(61 * t) * press ** 2 * 6
  const glance = sewn ? 0.35 * free : 0
  a.pivot.rotation.set(
    0.7 * a.pitch +
      em.nod +
      (cue?.wrong ? -0.12 : 0.15) * flinch +
      eyes.pitch * glance +
      down * 0.45 -
      movement * (open * 9 + a.accent * 5) * rad,
    0.7 * a.yaw + em.yaw + eyes.yaw * glance + cheer * 0.55,
    roll * rad - 0.105 * down + 0.1 * cheer,
    'YXZ',
  )
  for (const { upper, lower, dir } of a.arms) {
    const arm = (a.reachSide === dir ? reach : 0) + (dir === 1 ? em.peek : 0)
    upper.rotation.set(
      -0.86 * arm - 0.4 * down - 0.35 * cheer - 0.69 * em.bravo,
      0,
      dir * (0.08 + 0.22 * arm + 0.72 * cheer),
    )
    lower.rotation.set(
      0.085 * breath - 0.66 * down + 0.37 * arm - 0.8 * cheer - 0.87 * em.bravo,
      -dir * (0.13 + 0.25 * arm + 0.97 * em.clap),
      0,
    )
  }
}
