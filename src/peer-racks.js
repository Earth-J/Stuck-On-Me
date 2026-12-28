import { InstancedMesh, Matrix4, PlaneGeometry, Vector3, DynamicDrawUsage } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Both sides share a hinge at the bottom edge. The two material groups
// cost two draws for the entire table, even when 168 hinges are moving.
const panel = mergeGeometries(
  [
    new PlaneGeometry().rotateY(Math.PI).translate(0, 0.5, 0),
    new PlaneGeometry().translate(0, 0.5, 0.001),
  ],
  true,
)
const angle = (mask, index) => (mask & (1 << index) ? Math.PI / 2 : -0.065)

export function peerRacks(capacity, back, front) {
  const mesh = new InstancedMesh(panel, [back, front], capacity)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.count = 0
  mesh.frustumCulled = false
  const seats = new Map()
  const moving = new Set()
  const transform = new Matrix4()
  function place(card) {
    transform.makeRotationX(card.angle).scale(card.scale).premultiply(card.hinge)
    mesh.setMatrixAt(card.instance, transform)
  }
  return {
    mesh,
    slot(player, rail, index, x, y, z, width, height) {
      const mask = player.folded ?? 0
      if (!seats.has(player.id)) seats.set(player.id, { mask, cards: [] })
      const card = {
        instance: mesh.count++,
        hinge: new Matrix4().makeTranslation(x, y, z).premultiply(rail.matrix),
        scale: new Vector3(width, height, 1),
        angle: angle(mask, index),
      }
      seats.get(player.id).cards[index] = card
      place(card)
    },
    sync(player) {
      const seat = seats.get(player.id)
      const mask = player.folded ?? 0
      if (!seat || seat.mask === mask) return
      const changed = seat.mask ^ mask
      seat.mask = mask
      for (let i = 0; i < seat.cards.length; i++) {
        if (!(changed & (1 << i))) continue
        const card = seat.cards[i]
        card.target = angle(mask, i)
        moving.add(card)
      }
    },
    tick(blend) {
      if (!moving.size) return
      const speed = Math.min(1, blend * 1.52)
      for (const card of moving) {
        card.angle += (card.target - card.angle) * speed
        if (Math.abs(card.target - card.angle) < 0.0005) {
          card.angle = card.target
          moving.delete(card)
        }
        place(card)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
