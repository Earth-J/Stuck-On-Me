// Bake diffuse occlusion in the neutral pose. Each view rasterizes all parts
// into a shared depth buffer so hats, noses and sleeves shade nearby fabric.
// The runtime only interpolates a vertex colour (no per-frame shadow pass).
export function shade(doc) {
  const size = 320,
    views = 64
  const parts = []
  let count = 0
  for (const node of doc.getRoot().getDefaultScene().listChildren()) {
    if (node.getName().startsWith('lid')) continue
    for (const prim of node.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const n = pos.getCount()
      const start = count
      const origin = node.getTranslation()
      const points = new Float32Array(n * 3)
      const v = []
      for (let i = 0; i < n; ++i) {
        pos.getElement(i, v)
        for (let k = 0; k < 3; ++k) points[3 * i + k] = (origin[k] + v[k]) * size * 0.83
      }
      parts.push({ prim, points, start, n, indices: prim.getIndices().getArray() })
      count += n
    }
  }
  const x = new Float32Array(count),
    y = new Float32Array(count),
    z = new Float32Array(count)
  const depth = new Float32Array(size * size)
  const occ = new Float32Array(count),
    weight = new Float32Array(count)
  const normal = []
  for (let t = 0; t < views; t++) {
    depth.fill(-Infinity)
    const az = t * 2.39996323,
      c = Math.cos(az),
      s = Math.sin(az)
    const h = ((t + 0.5) * 2) / views - 1,
      r = Math.sqrt(1 - h * h)
    for (const { points, start, n, indices } of parts) {
      for (let i = 0; i < n; i++) {
        const a = points[3 * i],
          b = points[3 * i + 1],
          d = points[3 * i + 2]
        const j = i + start
        x[j] = size / 2 + a * c - d * s
        y[j] = size / 2 + b * r - h * (a * s + d * c)
        z[j] = b * h + r * (a * s + d * c)
      }
      for (let f = 0; f < indices.length; f += 3) {
        const p = start + indices[f],
          q = start + indices[f + 1],
          u = start + indices[f + 2]
        const ax = x[q] - x[p],
          ay = y[q] - y[p],
          bx = x[u] - x[p],
          by = y[u] - y[p]
        const det = ax * by - ay * bx
        if (Math.abs(det) < 0.0001) continue
        const l = Math.max(0, Math.ceil(Math.min(x[p], x[q], x[u]))),
          right = Math.min(size - 1, Math.max(x[p], x[q], x[u]))
        const top = Math.max(0, Math.ceil(Math.min(y[p], y[q], y[u]))),
          bottom = Math.min(size - 1, Math.max(y[p], y[q], y[u]))
        for (let j = top; j <= bottom; j++)
          for (let i = l; i <= right; i++) {
            const w = ((i - x[p]) * by - (j - y[p]) * bx) / det
            const v = ((j - y[p]) * ax - (i - x[p]) * ay) / det
            if (w < 0 || v < 0 || w + v > 1) continue
            const k = j * size + i
            depth[k] = Math.max(depth[k], z[p] + w * (z[q] - z[p]) + v * (z[u] - z[p]))
          }
      }
    }
    for (const { prim, start, n } of parts) {
      const normals = prim.getAttribute('NORMAL')
      for (let i = 0; i < n; i++) {
        const j = start + i
        normals.getElement(i, normal)
        const w = Math.max(0, normal[0] * s * r + normal[1] * h + normal[2] * c * r)
        if (!w) continue
        weight[j] += w
        const dz = depth[Math.round(y[j]) * size + Math.round(x[j])] - z[j]
        if (dz > 1.45) occ[j] += w * Math.max(0, 1 - dz / (size * 0.35))
      }
    }
  }
  for (const { prim, start, n } of parts) {
    const colors = new Uint8Array(3 * n)
    for (let i = 0; i < n; i++) {
      const shade = Math.min(0.68, (1.15 * occ[start + i]) / (weight[start + i] || 1))
      colors.set([255 - 223 * shade, 255 - 255 * shade, 255 - 248 * shade], 3 * i)
    }
    prim.setAttribute(
      'COLOR_0',
      doc
        .createAccessor()
        .setType('VEC3')
        .setArray(colors)
        .setNormalized(true)
        .setBuffer(doc.getRoot().listBuffers()[0]),
    )
  }
}
