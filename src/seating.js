const tau = 2 * Math.PI
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

// Each screen is the same table rotated about its center. Local +Z points
// toward the viewer. A puppet's unrotated face points along its local +Z.
export function seatAngle(seat, viewer, seats) {
  return wrap(Math.PI + (tau * (seat - viewer)) / seats)
}

export function lookAtSeat(seat, target, seats) {
  if (seat === target) return 0
  const delta = (tau * (target - seat)) / seats
  return Math.atan2(Math.sin(delta), 1 - Math.cos(delta))
}

export function headPose(player, target, seats, time, seed) {
  if (!player.bot) return { horizontal: -player.yaw, vertical: player.pitch }
  const attention = target == null || target === player.seat ? 0 : lookAtSeat(player.seat, target, seats)
  // Stagger glances instead of turning the whole group to face the asker.
  const glance = 0.08 + 0.72 * Math.max(0, Math.sin(time * 1.4 + seed)) ** 8
  return {
    horizontal: attention * glance + 0.115 * Math.sin(time * 1.8 + seed),
    vertical: 0.04 + 0.06 * Math.sin(time * 1.4 + seed),
  }
}
