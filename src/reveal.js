import * as T from 'three'
import { noise, smooth, stuffingTime } from './motion.js'

const palette = [0xff4144, 0xffdf53, 0x41cd97, 0xff8b2c, 0x83daee, 0xfc86be, 0xfff4d1]
const clouds = [0xffefbd, 0xfff7d9, 0xffdf9a, 0xffeab1]
function tuftGeometry() {
  const g = new T.IcosahedronGeometry(1, 1)
  const pos = g.attributes.position
  for (let j = 0; j < pos.count; j++) {
    const x = pos.getX(j),
      y = pos.getY(j),
      z = pos.getZ(j)
    const r = 1 + 0.16 * Math.sin(13 * x + 5 * z) * Math.cos(8 * y - 3 * z)
    pos.setXYZ(j, r * x, r * y, r * z)
  }
  g.computeVertexNormals()
  return g
}

export function particles(scene, coarse) {
  const tmp = new T.Object3D()
  const fluff = tuftGeometry()
  const wool = new T.MeshLambertMaterial({ emissive: 0x41220d, flatShading: true })
  function pool(geometry, material, n, colors) {
    const mesh = new T.InstancedMesh(geometry, material, n)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.visible = false
    for (let i = 0; i < n; i++) mesh.setColorAt(i, new T.Color(colors[i % colors.length]))
    scene.add(mesh)
    return mesh
  }
  const paper = pool(new T.BoxGeometry(), new T.MeshBasicMaterial(), coarse ? 94 : 156, palette)
  const wisps = pool(fluff, wool, coarse ? 38 : 68, clouds)
  const tufts = pool(fluff, wool, 12 * 8, clouds)
  const data = Array.from({ length: paper.count }, (_, i) => ({
    speed: noise(i + 81),
    spread: noise(i + 23),
    size: noise(i + 1),
    a: i * 2.399963,
    spin: noise(i + 66),
  }))
  const place = (mesh, i, frame) => {
    tmp.updateMatrix()
    tmp.matrix.premultiply(frame)
    mesh.setMatrixAt(i, tmp.matrix)
  }
  return (actors, actor, cue, reduced) => {
    paper.visible = wisps.visible = tufts.visible = false
    if (reduced) return
    // A few tufts stay caught in the seams of the flattened head.
    let n = 0
    for (const a of actors) {
      if (!a.holder.visible || !(a.flat > 0.03)) continue
      a.pivot.updateWorldMatrix(true, false)
      for (let i = 0; i < 12; i++) {
        const { a: theta, size, spin } = data[i]
        const r = 0.135 + spin * 0.049
        tmp.position.set(Math.cos(theta) * r, 0.163 + size * 0.095, Math.sin(theta) * r - 0.035)
        tmp.rotation.set(theta, spin, size)
        tmp.scale.setScalar((0.026 + 0.029 * spin) * a.flat)
        place(tufts, n++, a.pivot.matrixWorld)
      }
    }
    if (n) {
      tufts.count = n
      tufts.visible = true
      tufts.instanceMatrix.needsUpdate = true
    }
    if (!actor?.holder.visible || !cue || (!cue.right && !cue.wrong)) return
    const { age, right } = cue
    const mesh = right ? paper : wisps
    mesh.visible = age < (right ? 2.15 : 2.46)
    if (!mesh.visible) return
    actor.holder.updateWorldMatrix(true, false)
    const time = right ? age : stuffingTime(age)
    for (let j = 0; j < mesh.count; j++) {
      const { speed, spread, size, a, spin } = data[j]
      const t = Math.max(0, time - spin * (right ? 0.095 : 0.025))
      const drift = (1 - Math.exp(-t * 2.2)) / 2.2
      let r, y
      if (right) {
        // A tight fountain above the card opens out, then paper flutters down.
        r = drift * (0.22 + spread * 1.38)
        y =
          0.39 +
          (1 - Math.exp(-4 * t)) * (0.34 + 0.42 * speed) -
          0.34 * t * t +
          0.032 * Math.sin(8 * t + a)
        const s = (0.018 + 0.023 * size) * smooth(t / 0.038) * smooth((2.1 - t) / 0.45)
        tmp.scale.set(s, 0.045 * s, s * (0.96 + spin))
      } else {
        r = 0.045 + drift * (0.52 + spread * 1.48)
        y = 0.245 + (0.6 + speed * 1.83) * t - 2.85 * t * t
        const floor = 0.035 + 0.036 * spin
        if (y < floor && Math.cos(a) > 0) {
          const land =
            (0.6 + speed * 1.83 + Math.sqrt((0.6 + speed * 1.83) ** 2 + 11.4 * (0.245 - floor))) /
            5.7
          y = floor + 0.085 * Math.abs(Math.sin((t - land) * 14)) * Math.exp(-5 * (t - land))
        }
        tmp.scale.setScalar((0.014 + 0.033 * size) * smooth(t / 0.02) * smooth((1.84 - t) / 0.48))
      }
      tmp.position.set(Math.sin(a) * r, y, Math.cos(a) * r + (right ? 0 : 0.116 + drift * 0.39))
      tmp.rotation.set(t * (7 + spin * 7) + j, a + t * 5, j + t * 8)
      place(mesh, j, actor.holder.matrixWorld)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
}
