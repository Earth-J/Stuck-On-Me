import * as T from 'three'
import { smooth, unit } from './motion.js'

const pi = Math.PI
const tones = [0xce372a, 0xe49a14, 0x9360ba, 0x329b90, 0x3459ad, 0xc34977, 0x718c2f, 0x964b28]
const easeOut = (v) => 1 - (1 - unit(v)) ** 3
export function flight(age, i, count) {
  // Last card lands at 4.04 s regardless of board size.
  return unit((age - 1.85 - (1.67 * i) / (count - 1)) / 0.52)
}

export async function envelope(loader, scene, back) {
  const source = await loader.loadAsync('/room/envelope.glb')
  const packet = source.scene
  const strip = packet.getObjectByName('Strip')
  const body = packet.getObjectByName('Body')
  const foil = new T.MeshStandardMaterial({
    roughness: 0.43,
    metalness: 0.16,
    vertexColors: true,
    side: T.DoubleSide,
  })
  packet.traverse((o) => {
    if (!o.isMesh) return
    o.material =
      o.material.name === 'M_Salon_Vertex'
        ? new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
        : foil
  })
  strip.position.set(-0.04, 0.039, 0)
  const seam = strip.geometry.attributes.position
  const rest = new Float32Array(3 * seam.count)
  for (let i = 0; i < seam.count; i++) rest.set([seam.getX(i), seam.getY(i), seam.getZ(i)], i * 3)
  // Bend the strip progressively along its authored left-hand pivot.
  const peel = (u) => {
    for (let i = 0; i < seam.count; i++) {
      const x = rest[3 * i],
        y = rest[3 * i + 1],
        z = rest[3 * i + 2]
      const lifted = Math.max(0, x - 0.08 * (1 - u))
      const curl = Math.sin(u * pi) * lifted * lifted * 8
      seam.setXYZ(i, x - curl * 0.42, y + curl, z + curl * 0.42)
    }
    seam.needsUpdate = true
  }
  const paper = document.createElement('canvas')
  paper.width = 512
  paper.height = 548
  const ctx = paper.getContext('2d')
  const face = new T.CanvasTexture(paper)
  face.colorSpace = T.SRGBColorSpace
  face.anisotropy = 4
  const label = new T.Mesh(
    new T.PlaneGeometry(0.064, 0.069),
    new T.MeshBasicMaterial({ map: face }),
  )
  label.position.set(0, -0.005, 0.0079)
  body.add(label)
  packet.visible = false
  scene.add(packet)
  let lastPack
  function cover(wrapper, viewer) {
    foil.color.set(tones[viewer % 8])
    foil.emissive.copy(foil.color)
    const id = wrapper.id
    if (lastPack === id) return
    lastPack = id
    ctx.fillStyle = '#fff1cb'
    ctx.fillRect(0, 0, 512, 548)
    ctx.strokeStyle = '#ab6039'
    ctx.lineWidth = 4
    ctx.setLineDash([10, 7])
    ctx.strokeRect(14, 14, 484, 520)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#492418'
    ctx.font = '500 61px Mitr,sans-serif'
    ctx.fillText(wrapper.name, 256, 458, 440)
    face.needsUpdate = true
    const img = new Image()
    img.onload = () => {
      if (lastPack !== id) return
      ctx.drawImage(img, 80, 40, 352, 352)
      face.needsUpdate = true
    }
    img.src = '/cards/' + wrapper.image + '.webp'
  }

  // A single instanced pass for all 168 possible remote cards. The backs carry
  // no private information and are replaced by the static racks after landing.
  const remote = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshLambertMaterial({ map: back, color: 0xffd4a1, side: T.DoubleSide }),
    168,
  )
  const temp = new T.Object3D()
  remote.instanceMatrix.setUsage(T.DynamicDrawUsage)
  remote.frustumCulled = false
  remote.visible = false
  scene.add(remote)
  const slots = []
  let settled = false
  function slot(rail, x, y, z, w, h, i) {
    const origin = rail.localToWorld(new T.Vector3(x, y + h / 2, z))
    slots.push({ origin, w, h, i, angle: rail.rotation.y + pi })
  }
  function frame(age, state, viewer, tiles, rackZ, portrait, reduced) {
    const playing = state?.dealAt != null
    remote.visible = playing
    packet.visible = playing && !reduced && age < 1.94
    if (!playing) return
    if (reduced) age = 5.5
    if (packet.visible) {
      cover(state.wrapper, viewer)
      const up = easeOut(age / 0.56),
        rip = smooth((age - 0.77) / 0.35)
      const eject = unit((age - 1.08) / 0.76)
      const fly = unit((age - 1.23) / 0.67)
      foil.emissiveIntensity = 0.27 + 0.17 * Math.sin(age * 6)
      const tilt = Math.sin(rip * pi)
      packet.position.set(
        -0.025 * tilt + 0.33 * fly * fly,
        0.51 - 0.65 * (1 - up) - 0.79 * fly * fly,
        0.015 * tilt + 1.285,
      )
      packet.rotation.set(
        -0.25 - 0.24 * (1 - up) + fly * 0.61,
        0.23 * Math.sin(6 * age) - 0.84 * (1 - up),
        -0.055 + 0.2 * tilt - 0.69 * fly,
        'YXZ',
      )
      packet.scale.setScalar((portrait ? 2.39 : 2.72) * (1 + 0.035 * Math.sin(age * 10)))
      strip.position.set(
        -0.04 + 0.28 * eject,
        0.039 + 0.105 * eject - 0.28 * eject * eject,
        0.03 * eject,
      )
      strip.rotation.set(0.16 * tilt + eject * 4, -0.12 * tilt, 0.24 * rip + eject * 5.4)
      peel(rip)
    }
    const count = tiles.length
    const pop = easeOut((age - 1.14) / 0.61)
    const fan = smooth((age - 1.48) / 0.38)
    const stackWidth = portrait ? 0.105 : 0.218
    for (let i = 0; i < count; i++) {
      const { pivot, slot } = tiles[i]
      pivot.visible = age >= 1.14
      if (!pivot.visible) continue
      const t = flight(age, i, count),
        u = smooth(t),
        arc = 4 * t * (1 - t)
      const order = i / (count - 1) - 0.5
      const x = order * stackWidth * fan
      // The stack emerges behind the foil, then turns in the air about
      // each card's centre. The final hinge is at its base on the rack.
      const fromY = 0.427 + 0.15 * pop - 0.202 * fan - 0.04 * Math.abs(order) * fan
      const z = 1.235 - 0.00085 * i - 0.118 * fan
      const size = (1 - u) * (1.26 + 0.24 * pop) + u
      pivot.scale.setScalar(size)
      pivot.rotation.set(
        -0.22 + 0.155 * u + 0.44 * arc,
        pi * (1 - u),
        -order * 0.8 * fan * (1 - u) + 0.19 * arc,
        'YXZ',
      )
      pivot.position.set(
        x * (1 - u) + u * slot.x,
        fromY * (1 - u) + u * slot.y + 0.18 * arc,
        (z - rackZ) * (1 - u) + u * slot.z,
      )
      if (t === 1) {
        const restTime = age - 2.37 - (1.67 * i) / (count - 1)
        pivot.rotation.x -= 0.16 * Math.exp(-16 * restTime) * Math.sin(36 * restTime)
      }
    }
    // Once the last card has landed, the matrices stay unchanged while
    // the stickers and spinner finish their animations.
    if (age >= 4.04 && settled) return
    settled = age >= 4.04
    remote.count = 0
    for (const s of slots) {
      const t = flight(age, s.i, count)
      if (!t) continue
      temp.position.copy(s.origin)
      temp.position.y += 0.57 * (1 - t * t)
      temp.rotation.set(-0.065 + (1 - t) * 1.09, s.angle, 0.37 * (1 - t), 'YXZ')
      temp.scale.set(s.w, s.h, 1)
      temp.updateMatrix()
      remote.setMatrixAt(remote.count++, temp.matrix)
    }
    remote.instanceMatrix.needsUpdate = true
  }
  return {
    slot,
    frame,
    clear: () => {
      settled = false
      slots.length = 0
    },
  }
}
