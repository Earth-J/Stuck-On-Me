import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { seatAngle, wrap } from './seating.js'
import { tableInput } from './aim.js'
import { frameBudget } from './frame-budget.js'
import { rig, pose } from './puppet.js'
import { moment, smooth } from './motion.js'
import { envelope } from './deal.js'
import { particles } from './reveal.js'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const shirtColors = [
  '#DAAB37',
  '#3B8D8B',
  '#278D8B',
  '#C63D2B',
  '#4E6B8B',
  '#EAE0CB',
  '#E3AB38',
  '#7F9E6A',
]
const titleCard = { key: 'f067a8bafc', name: 'เห็ด' }
const models = new Map(),
  maps = new Map()
function model(n) {
  if (!models.has(n))
    models.set(
      n,
      loader.loadAsync('/friends/' + n + '.glb?v=rig4').then((g) => {
        const body = g.scene.getObjectByName('body')
        body.material.color.set(shirtColors[n - 1])
        g.scene.traverse((o) => {
          if (o.isMesh) {
            const mat = o.material
            mat.roughness = o.name.startsWith('eye') ? 0.51 : 0.87
            if (mat.normalMap) mat.normalScale.y = -Math.abs(mat.normalScale.y)
          }
        })
        return g.scene
      }),
    )
  return models.get(n)
}
function add(parent, object, x = 0, y = 0, z = 0) {
  object.position.set(x, y, z)
  parent.add(object)
  return object
}
function texture(key, draw, size = 512) {
  if (maps.has(key)) return maps.get(key)
  const surface = document.createElement('canvas')
  surface.width = surface.height = size
  const ctx = surface.getContext('2d')
  const map = new T.CanvasTexture(surface)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  draw(ctx, map)
  maps.set(key, map)
  return map
}
function shadow(parent, x, y, z, w, h) {
  const map = texture(
    'shadow',
    (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, '#11212899')
      g.addColorStop(0.6, '#12233644')
      g.addColorStop(1, '#142a3200')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    },
    128,
  )
  const mat = paint(0xffffff, map, true)
  mat.transparent = true
  mat.depthWrite = false
  const mesh = panel(parent, mat, x, y, z, w, h)
  mesh.rotation.x = -Math.PI / 2
  return mesh
}

// These branches keep their local transforms. Their world matrices still
// follow a rotated parent (for example, when the viewer changes seats).
function freezeLocal(group) {
  group.traverse((obj) => {
    obj.updateMatrix()
    obj.matrixAutoUpdate = false
  })
}

const pi = Math.PI
const clamp = T.MathUtils.clamp
const plane = new T.PlaneGeometry(),
  cube = new T.BoxGeometry()
const materials = new Map()
// Most pixels are beyond the reach of several lamps. Keep Three's original
// lighting equation within range and skip the work where falloff is zero.
// A different chunk layout simply retains Three's default loop.
const boundedLights = T.ShaderChunk.lights_fragment_begin.replace(
  /getPointLightInfo\( pointLight,[\s\S]*?RE_Direct\([^;]*;/,
  `if (any(greaterThan(pointLight.color, vec3(0.0))) &&
    (pointLight.distance <= 0.0 ||
     dot(pointLight.position - geometryPosition, pointLight.position - geometryPosition) <
       pointLight.distance * pointLight.distance)) {
    $&
  }`,
)
function limitLampWork(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_begin>',
    boundedLights,
  )
}
function prepareLighting(mesh) {
  const m = mesh.material
  if (
    (m?.isMeshStandardMaterial || m?.isMeshLambertMaterial) &&
    m.onBeforeCompile === T.Material.prototype.onBeforeCompile
  )
    m.onBeforeCompile = limitLampWork
}
const paint = (color, map, basic = false) => {
  const key = color + '|' + map?.uuid + '|' + basic
  if (!materials.has(key))
    materials.set(
      key,
      new (basic ? T.MeshBasicMaterial : T.MeshLambertMaterial)({ color, map: map || null }),
    )
  return materials.get(key)
}
const roomMap = (name) => maps.get('room/' + name)
async function loadRoomMap(name) {
  const t = await new T.TextureLoader().loadAsync('/room/' + name + '.webp')
  t.colorSpace = T.SRGBColorSpace
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 4
  maps.set('room/' + name, t)
}
function box(parent, mat, x, y, z, w, h, d) {
  const m = add(parent, new T.Mesh(cube, mat), x, y, z)
  m.scale.set(w, h, d)
  return m
}
function panel(parent, mat, x, y, z, w, h) {
  const m = add(parent, new T.Mesh(plane, mat), x, y, z)
  m.scale.set(w, h, 1)
  return m
}
// Merge static geometry sharing a material, especially all opponents' racks.
function batch(group) {
  const byMat = new Map()
  group.updateWorldMatrix(true, true)
  const inv = group.matrixWorld.clone().invert()
  group.traverse((m) => {
    if (!m.isMesh || (m.geometry !== cube && m.geometry !== plane)) return
    const list = byMat.get(m.material) ?? []
    list.push(m)
    byMat.set(m.material, list)
  })
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue
    const geos = list.map((m) =>
      m.geometry.clone().applyMatrix4(inv.clone().multiply(m.matrixWorld)),
    )
    const merged = mergeGeometries(geos)
    if (merged) {
      list.forEach((m) => m.removeFromParent())
      const m = new T.Mesh(merged, mat)
      m.userData.batched = true
      if (list[0].userData.dealt) m.userData.dealt = true
      group.add(m)
    }
    geos.forEach((g) => g.dispose())
  }
}
function disposeBatch(group) {
  group.traverse((m) => {
    if (m.userData.batched) m.geometry.dispose()
  })
  group.clear()
}
// Keep the same 256 x 320 artwork per card. The rack shares one texture,
// while the forehead cards are separate because they have a different layout.
const faceW = 256,
  faceH = 320,
  faceCols = 6
function faceTexture(tag, cards, rack, artwork) {
  if (maps.has(tag)) return maps.get(tag)
  const c = document.createElement('canvas')
  const cols = rack ? faceCols : 1
  c.width = faceW * cols
  c.height = faceH * Math.ceil(cards.length / cols)
  const ctx = c.getContext('2d')
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  maps.set(tag, t)
  let remaining = cards.length,
    scheduled
  function flush() {
    scheduled = null
    if (maps.get(tag) === t) t.needsUpdate = true
  }
  cards.forEach(({ key, name }, index) => {
    const x = (index % cols) * faceW,
      y = Math.floor(index / cols) * faceH
    ctx.fillStyle = '#69381c'
    ctx.fillRect(x, y, faceW, faceH)
    ctx.fillStyle = '#fff5d9'
    ctx.fillRect(x + 5, y + 5, 246, 310)
    const img = artwork || new Image()
    const draw = () => {
      if (maps.get(tag) !== t) return
      ctx.save()
      ctx.translate(x, y)
      ctx.beginPath()
      ctx.rect(0, 0, faceW, faceH)
      ctx.clip()
      if (img.naturalWidth) {
        if (rack) ctx.drawImage(img, 52, 10, 152, 207)
        else ctx.drawImage(img, 19, 18, 218, 218)
      }
      ctx.fillStyle = '#321509'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '500 37px Mitr, sans-serif'
      ctx.fillText(name, 128, rack ? 271 : 275, rack ? 188 : 225)
      if (rack) {
        ctx.fillStyle = '#653622'
        ctx.beginPath()
        ctx.arc(29, 29, 22, 0, pi * 2)
        ctx.fill()
        ctx.fillStyle = '#fff5d9'
        ctx.font = '600 26px Mitr,sans-serif'
        ctx.fillText(index + 1, 29, 31)
      }
      ctx.restore()
      // Coalesce image loads, but don't wait indefinitely for one slow asset.
      if (--remaining === 0) {
        clearTimeout(scheduled)
        flush()
      } else scheduled ??= setTimeout(flush, 180)
    }
    if (artwork) draw()
    else {
      img.onload = img.onerror = draw
      img.src = '/cards/' + key + '.webp'
    }
  })
  return t
}
const cardMap = (key, name, artwork) => faceTexture('face/' + key, [{ key, name }], false, artwork)

function clearCardTextures() {
  for (const [tag, t] of maps)
    if (tag.startsWith('face/')) {
      for (const [k, m] of materials)
        if (m.map === t) {
          m.dispose()
          materials.delete(k)
        }
      t.dispose()
      maps.delete(tag)
    }
}
function backs(highlight = false) {
  return texture(
    highlight ? 'lit-back' : 'back',
    (ctx) => {
      ctx.fillStyle = highlight ? '#fffbdb' : '#4d2210'
      ctx.fillRect(0, 0, 256, 256)
      ctx.fillStyle = '#efb766'
      const edge = highlight ? 11 : 4
      ctx.fillRect(edge, edge, 256 - edge * 2, 256 - edge * 2)
      ctx.strokeStyle = '#763716'
      ctx.lineWidth = 4
      ctx.strokeRect(13, 13, 230, 230)
      ctx.fillStyle = '#421b0a'
      ctx.font = 'bold 175px Georgia'
      ctx.fillText('?', 86, 193)
    },
    256,
  )
}
// Invisible planes keep Three's existing ray tests and per-card hinges.
const hitPlane = new T.MeshBasicMaterial({ visible: false })
function hingedCard(group, card, index, x, y, z, width, height) {
  const pivot = add(group, new T.Group(), x, y, z)
  const front = panel(pivot, hitPlane, 0, height * 0.5, 0, width, height)
  const back = panel(pivot, paint(0xffdbac, backs()), 0, height * 0.5, -0.001, width, height)
  back.rotation.y = pi
  front.renderOrder = back.renderOrder = -2
  freezeLocal(front)
  freezeLocal(back)
  return {
    pivot,
    front,
    back,
    normalBack: back.material,
    key: card.key,
    height,
    width,
    index,
    name: card.name,
  }
}
// All visible card fronts use one draw. Only a deal or moving hinge
// changes vertex positions. Panning the camera never uploads this buffer.
function rackFaces(group, deck) {
  const positions = new T.BufferAttribute(new Float32Array(deck.length * 12), 3)
  const colors = new T.BufferAttribute(new Float32Array(deck.length * 12).fill(1), 3)
  const uv = new T.BufferAttribute(new Float32Array(deck.length * 8), 2)
  const indices = []
  const rows = Math.ceil(deck.length / faceCols)
  for (let i = 0; i < deck.length; i++) {
    const left = i % faceCols
    const bottom = rows - 1 - Math.floor(i / faceCols)
    for (let j = 0; j < 4; j++)
      uv.setXY(
        i * 4 + j,
        (left + plane.attributes.uv.getX(j)) / faceCols,
        (bottom + plane.attributes.uv.getY(j)) / rows,
      )
    for (const n of plane.index.array) indices.push(i * 4 + n)
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('color', colors)
  const material = paint(0xffffff, faceTexture('face/rack', deck, true), true)
  material.vertexColors = true
  const mesh = add(group, new T.Mesh(geometry, material))
  mesh.userData.batched = true
  mesh.renderOrder = -2
  mesh.frustumCulled = false
  const matrix = new T.Matrix4(),
    point = new T.Vector3(),
    tint = new T.Color()
  return {
    tint(card, color) {
      if (card.tint === color) return
      const index = card.index
      card.tint = color
      tint.set(color)
      for (let j = 0; j < 4; j++) colors.setXYZ(index * 4 + j, tint.r, tint.g, tint.b)
      colors.needsUpdate = true
    },
    place({ index, pivot, front }) {
      pivot.updateMatrix()
      matrix.multiplyMatrices(pivot.matrix, front.matrix)
      for (let j = 0; j < 4; j++) {
        point.fromBufferAttribute(plane.attributes.position, j).applyMatrix4(matrix)
        positions.setXYZ(index * 4 + j, point.x, point.y, point.z)
      }
      positions.needsUpdate = true
    },
  }
}
function rack(group, rows, cols, width, depth, rise, filled) {
  const wood = roomMap('wood')
  const w = width * cols + 0.035
  for (let row = 0; row < rows; row++) {
    const high = (rows - row) * rise
    box(group, paint(0x73362b, wood), 0, high / 2, depth * (row + 0.5), w, high, depth + 0.001)
    box(
      group,
      paint(0xffd272, null, true),
      0,
      high - 0.004,
      depth * (row + 1),
      w - 0.012,
      0.006,
      0.006,
    )
    if (filled)
      for (let j = 0; j < cols; j++) {
        const x = (j - (cols - 1) / 2) * width
        const mat = paint(0xf4c594, backs())
        mat.side = T.DoubleSide
        panel(group, mat, x, high + 0.045, depth * row + 0.016, width * 0.9, 0.09)
      }
  }
}
// The high edge is at the center of the table. Each successive step
// descends towards its owner, with the question mark facing the other seats.
function opponentRack(rail, seats, size, playing, name, opening) {
  const cols = size === 24 ? 8 : 6
  const rows = size === 12 ? 2 : 3
  const wood = paint(0x713126, roomMap('wood'))
  const lip = paint(0xffce5a, null, true)
  const back = paint(0xeab676, backs())
  const slope = Math.tan(pi / Math.max(5, seats))
  const span = Math.min(0.78, 1.46 * slope)
  box(rail, wood, 0, 0.101, 0.002, span, 0.202, 0.022)
  const label = texture('face/seat/' + name, (ctx) => {
    ctx.fillStyle = '#f8cf77'
    ctx.textAlign = 'center'
    ctx.font = '500 44px Mitr'
    ctx.fillText(name, 256, 270, 425)
  })
  const engraved = paint(0xffdc88, label, true)
  engraved.alphaTest = 0.28
  panel(rail, engraved, 0, 0.145, -0.011, 0.32, 0.32).rotation.y = pi
  for (let row = 0; row < rows; row++) {
    const z = row * 0.156
    const high = 0.164 - row * 0.048
    const width = Math.min(0.88, 0.6 + row * 0.097 + (8 - seats) * 0.046)
    box(rail, wood, 0, high / 2, z + 0.078, width, high, 0.156)
    box(rail, lip, 0, high - 0.004, z + 0.156, width - 0.006, 0.005, 0.005)
    if (playing)
      for (let j = 0; j < cols; j++) {
        const x = ((j - (cols - 1) / 2) * width) / cols
        const cw = Math.min(0.094, (width / cols) * 0.9)
        const ch = Math.min(0.112, cw * 1.32)
        opening?.slot(rail, x, high + 0.002, z + 0.024, cw, ch, row * cols + j)
        const card = add(rail, new T.Group(), x, high + 0.002, z + 0.024)
        card.rotation.x = -0.065
        const reverse = panel(card, back, 0, ch / 2, 0, cw, ch)
        reverse.rotation.y = pi
        reverse.userData.dealt = true
        panel(card, paint(0xffefce, backs(), true), 0, ch / 2, 0.001, cw, ch).userData.dealt = true
      }
  }
  shadow(rail, 0, 0.002, 0.27, 1, 0.85)
}
async function room(scene) {
  const [props] = await Promise.all([
    loader.loadAsync('/room/props.glb?v=salon3'),
    ...['wood', 'wall', 'cloth', 'pass', 'guess'].map(loadRoomMap),
  ])
  const propScene = props.scene
  function prop(g, name, x, y, z, rot = 0, scale = 1) {
    const template = propScene.getObjectByName(name)
    if (!template) return
    const obj = add(g, new T.Group(), x, y, z)
    obj.add(template.clone())
    obj.rotation.y = rot
    obj.scale.setScalar(scale)
    return obj
  }
  const shell = add(scene, new T.Group())
  const wood = roomMap('wood'),
    wallpaper = roomMap('wall')
  wallpaper.repeat.set(10, 3.5)
  const oak = paint(0xb06848, wood),
    gold = paint(0xffbd54),
    dark = paint(0x723a2b, wood)
  box(shell, paint(0xbc866a, wood), 0, -0.815, 0, 9, 0.06, 8)
  box(shell, paint(0x915741, wood), 0, 2.02, 0, 9, 0.05, 8)
  for (const dir of [0, pi / 2, -pi / 2, pi]) {
    const wall = add(shell, new T.Group())
    wall.rotation.y = dir
    box(wall, paint(0xffe39c, wallpaper), 0, 0.66, -3.64, 7.4, 2.85, 0.1)
    box(wall, dark, 0, -0.27, -3.53, 7.36, 1.04, 0.12)
    box(wall, oak, 0, 0.25, -3.46, 7.3, 0.082, 0.1)
    for (let i = -5; i <= 5; i++) box(wall, oak, i * 0.68, -0.27, -3.45, 0.042, 1.03, 0.045)
    for (let i = -2; i <= 2; i++) box(wall, oak, i * 1.65, 0.64, -3.51, 0.115, 2.8, 0.135)
    box(wall, dark, 0, 1.84, -3.46, 7.23, 0.15, 0.2)
  }
  for (let n = -4; n <= 4; n++) box(shell, oak, n * 0.77, 1.91, 0, 0.12, 0.15, 7.08)
  box(shell, dark, 0, 1.85, -1.5, 7.2, 0.2, 0.15)
  const door = add(shell, new T.Group(), -1.06, -0.78, -3.36)
  box(door, dark, 0, 1.13, 0, 1.17, 2.26, 0.11)
  box(door, oak, 0, 1.09, 0.067, 0.97, 2.18, 0.04)
  for (const y of [0.55, 1.57]) {
    box(door, dark, 0, y, 0.096, 0.78, 0.87, 0.035)
    box(door, oak, 0, y, 0.122, 0.71, 0.79, 0.04)
  }
  add(door, new T.Mesh(new T.SphereGeometry(0.057, 14, 9), gold), 0.398, 1.07, 0.141)
  prop(shell, 'Salon_BookshelfFull', -2.63, -0.77, -2.76, 0.37, 0.88)
  prop(shell, 'Salon_Sofa', -3.05, -0.76, -0.4, 1.57, 1.1)
  prop(shell, 'Salon_Plant', -1.83, -0.77, -2.18, 0.4, 1.1)
  prop(shell, 'Salon_Plant', 2.86, -0.77, -1.35, -0.3, 1.12)
  prop(shell, 'Salon_WallClock', 0.81, 0.95, -3.46, 0, 1.5)
  for (const [a, l] of [
    [-0.56, 0.133],
    [1.18, 0.211],
  ]) {
    box(
      shell,
      dark,
      0.81 - Math.sin(a) * l * 0.5,
      1.25 + Math.cos(a) * l * 0.5,
      -3.35,
      0.018,
      l,
      0.014,
    ).rotation.z = a
  }
  prop(shell, 'Salon_RecordCabinet', 1.68, -0.77, -2.74, -0.15, 1.6)
  prop(shell, 'Salon_RecordCrate', 1.36, 0.63, -2.75, -0.23, 0.83)
  prop(shell, 'Salon_RecordCabinet', 3.13, -0.77, 0.3, -1.58, 1.43)
  prop(shell, 'Salon_Chair', 0.15, -0.76, -2.91, 0.2, 1.2)
  // The wall behind seat zero becomes the backdrop for the opposite player.
  prop(shell, 'Salon_Console', 0.92, -0.78, 3.03, pi, 1.19)
  prop(shell, 'Salon_RecordPlayer', 1.3, 0.35, 3.04, pi, 1.73)
  prop(shell, 'Salon_FrameLarge', 0.82, 0.68, 3.44, pi, 1.16)
  prop(shell, 'Salon_Curtain', -2.31, -0.76, 3.42, pi, 1.09)
  prop(shell, 'Salon_Curtain', -1.32, -0.76, 3.42, pi, 1.09)
  prop(shell, 'Salon_FloorLamp', -1.86, -0.77, 2.74, pi, 1.32)
  prop(shell, 'Salon_SnackTable', 3.03, -0.76, 2.26, -pi / 2, 1.15)
  prop(shell, 'Salon_Mirror', 3.39, 0.33, 2.21, -pi / 2, 1.35)
  prop(shell, 'Salon_TV', -2.8, -0.78, 1.78, 1.92, 1.22)
  prop(shell, 'Salon_Plant', 2.31, -0.76, 2.99, pi, 1.27)
  const lightGlow = texture(
    'glow',
    (c) => {
      const g = c.createRadialGradient(64, 64, 1, 64, 64, 64)
      g.addColorStop(0, '#ffdb9688')
      g.addColorStop(0.28, '#ff9e402f')
      g.addColorStop(1, '#ff832100')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    },
    128,
  )
  function lamp(x, y, z) {
    prop(shell, 'Salon_TableLamp', x, y, z, 0, 1.76)
    const glow = add(
      shell,
      new T.Sprite(
        new T.SpriteMaterial({
          map: lightGlow,
          transparent: true,
          blending: T.AdditiveBlending,
          depthWrite: false,
        }),
      ),
      x,
      y + 0.45,
      z + 0.24,
    )
    glow.scale.setScalar(1.5)
    add(scene, new T.PointLight(0xffa042, 2.3, 2.65, 1.65), x, y + 0.45, z + 0.18)
  }
  lamp(1.96, 0.626, -2.65)
  lamp(3.06, 0.472, 0.24)
  prop(shell, 'Salon_SideTable', -2.34, -0.76, -1.42, 0, 1.27)
  lamp(-2.34, 0.07, -1.42)
  lamp(0.32, 0.352, 3)
  // Contact shadows share one texture and batch. No live shadow maps.
  for (const [x, z, w, d] of [
    [-2.63, -2.76, 2.6, 1.3],
    [-3.05, -0.4, 1.5, 3.7],
    [-1.83, -2.18, 1, 1],
    [2.86, -1.35, 1.2, 1],
    [1.68, -2.74, 2.3, 1.4],
    [3.13, 0.3, 1.2, 2.5],
    [0.15, -2.91, 1.4, 1.4],
    [0.92, 3.03, 2.8, 1.2],
    [-1.86, 2.74, 1, 1],
    [3.03, 2.26, 1.3, 1.3],
    [-2.8, 1.78, 1.6, 1.5],
    [2.31, 2.99, 1.2, 1.1],
    [-2.34, -1.42, 1.2, 1.2],
  ]) {
    shadow(shell, x, -0.782, z, w, d)
  }
  batch(shell)
  // Let the table and actors fill the depth buffer before shading the walls.
  shell.traverse((m) => {
    if (m.isMesh && !m.material.transparent) m.renderOrder = 5
  })
  const desk = add(scene, new T.Group())
  // Every camera stays above the five overlapping tabletop disks. Draw
  // the high surfaces first so depth testing rejects the covered ones.
  const disk = (r, h, y, mat) => {
    const layer = add(desk, new T.Mesh(new T.CylinderGeometry(r, r, h, 80), mat), 0, y, 0)
    layer.renderOrder = 3 - y
  }
  disk(1.55, 0.105, -0.07, dark)
  disk(1.56, 0.018, -0.024, gold)
  disk(1.553, 0.018, -0.009, paint(0x854638, wood))
  disk(0.932, 0.084, 0.042, paint(0x682d22, wood))
  disk(0.931, 0.008, 0.084, paint(0x984e32, wood))
  const center = add(desk, new T.Group(), 0, 0.088, 0)
  panel(
    center,
    new T.MeshLambertMaterial({ map: roomMap('cloth'), transparent: true, depthWrite: false }),
    0,
    0.003,
    0,
    0.65,
    0.65,
  ).rotation.x = -pi / 2
  const arrow = prop(center, 'Gag_SpinnerArrow', 0, 0.01, 0, 0.35, 0.89)
  prop(center, 'Gag_PopcornBowl', 0.38, 0.003, -0.175, 0, 0.86)
  prop(center, 'Gag_PopcornHeap', 0.38, 0.03, -0.175, 0, 0.92)
  shadow(center, 0.38, 0.005, -0.16, 0.39, 0.35)
  shadow(center, 0, 0.005, 0, 0.55, 0.52)
  const deskLamp = add(scene, new T.PointLight(0xff922b, 0, 1.75, 1.45), 1, 0.56, -1.69)
  freezeLocal(scene)
  arrow.matrixAutoUpdate = true
  return { desk, prop, arrow, deskLamp }
}

export async function initStage(canvas, sendPose, speakers, notify, sensitivity = () => 1) {
  const ctx = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    powerPreference: 'low-power',
  })
  if (!ctx) throw Error('WebGL2 unavailable')
  const renderer = new T.WebGLRenderer({ canvas, context: ctx, alpha: false, antialias: true })
  renderer.setClearColor(0x452213)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(53, 1, 0.025, 16)
  scene.matrixAutoUpdate = false
  scene.fog = new T.FogExp2(0x481a0c, 0.087)
  scene.add(new T.HemisphereLight(0xffce90, 0xa84740, 0.87))
  const light = add(scene, new T.PointLight(0xffd289, 7.9, 5.6, 1.6), 0, 1.63, 0.05)
  const world = add(scene, new T.Group())
  const fill = add(world, new T.DirectionalLight(0xffdec7, 0.86), -1, 2, 2)
  // Load the cast in parallel with the room and Discord sign-in. Reuse the
  // decoded models for subsequent seats, but only draw the current cast.
  const [set, opening, titleArt] = await Promise.all([
    room(world),
    envelope(loader, scene, backs()).catch(() => null),
    new T.ImageLoader().loadAsync('/cards/' + titleCard.key + '.webp').catch(() => null),
    ...shirtColors.map((_, i) =>
      model(i + 1).catch((err) => {
        // A missing alternate outfit should not prevent the menu from opening.
        models.delete(i + 1)
        console.warn('Character preload failed', i + 1, err)
      }),
    ),
  ])
  let markRendered
  const firstFrame = new Promise((resolve) => {
    markRendered = resolve
  })
  const cast = add(scene, new T.Group()),
    rails = add(scene, new T.Group()),
    rackGroup = add(scene, new T.Group())
  cast.matrixAutoUpdate = rails.matrixAutoUpdate = rackGroup.matrixAutoUpdate = false
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const controls3D = add(scene, new T.Group())
  const buttons = []
  let viewer = 0,
    offset = 0,
    spin = 0,
    spinStart = 0,
    spinEnd = 0,
    spinFrom = 0
  let sentYaw,
    sentPitch,
    lastPose = -Infinity
  function publishPose(time) {
    if (!me || me.kind === 'solo' || time - lastPose < 80) return
    const yaw = Math.round(clamp(wrap(turn), -1.2, 1.2) * 1000) / 1000
    const up = Math.round(clamp(pitch, -0.36, 0.51) * 1000) / 1000
    if (sentYaw === yaw && sentPitch === up) return
    sentYaw = yaw
    sentPitch = up
    lastPose = time
    sendPose(yaw, up)
  }
  const upright = matchMedia('(orientation:portrait)')
  const blocked = () => document.documentElement.classList.contains('phone') && upright.matches
  const coarse = matchMedia('(pointer:coarse)').matches
  let mode,
    me,
    people = [],
    deck = [],
    actors = [],
    builtFor,
    faces,
    tiles = [],
    current,
    signature = '',
    generation = 0
  const budget = frameBudget()
  let w,
    h,
    portrait = false,
    frame,
    last = 0,
    nextDraw = 0,
    shift = 0,
    tilt = 0,
    turn = 0,
    pitch = 0,
    zoom = 1,
    targetZoom = 1
  const input = tableInput(canvas, {
    sensitivity,
    center,
    notify,
    zoom(value) {
      targetZoom = value
    },
    look(dx, dy, drag) {
      const speed = (drag ? 1.38 : 1.65) / (h * zoom)
      shift += dx * speed
      tilt = clamp(tilt + dy * speed, -1.48, 1.14)
    },
  })
  const projected = new T.Vector3()
  const type = document.createElement('canvas').getContext('2d')
  type.font = '500 100px Mitr, sans-serif'
  // Keep the live caption in screen pixels. Its anchor is the lower edge of
  // the projected card, not the centre of the (larger) tap rectangle.
  function placeTile(tile, a, b, c, d, x1, y1, x2, y2) {
    const width = c.x - a.x
    const height = y2 - y1
    const boxWidth = x2 - x1
    const boxHeight = Math.max(15, height)
    const readable =
      !me.guessing && !me.event && Math.abs(wrap(turn)) < 0.85 && width >= 26 && height >= 26
    Object.assign(tile.el.style, {
      left: x1 + 'px',
      top: y1 + 'px',
      width: boxWidth + 'px',
      height: boxHeight + 'px',
    })
    tile.el.classList.toggle('captioned', readable)
    if (!readable) return
    const label = tile.label
    tile.el.classList.toggle('folding', tile.pivot.rotation.x > 0.06)
    // Follow the taper of the cards at the sides, especially when zoomed in.
    const inset = (b.x + d.x - a.x - c.x) * 0.09
    const space = Math.round(width - Math.abs(inset)) - 2
    tile.em ??= type.measureText(tile.name).width / 100
    const ideal = clamp(Math.round(Math.min(height * 0.22, width * 0.218)), 11, 22)
    const fit = Math.floor((space - 3) / tile.em)
    const min = Math.max(10, Math.round(ideal * 0.77))
    const size = clamp(fit, min, ideal)
    label.classList.toggle('single', height < (zoom > 1.05 ? 41 : 46) || size <= fit)
    Object.assign(label.style, {
      left: Math.round(a.x + (width - space) / 2 + inset) - x1 + 'px',
      bottom: y2 - Math.round((a.y + c.y) / 2 - 1) + 'px',
      width: space + 'px',
      minHeight: Math.round(height * 0.27) + 'px',
      fontSize: size + 'px',
      rotate: Math.atan2(c.y - a.y, width) + 'rad',
    })
  }
  function buildControls() {
    const stand = set.prop(controls3D, 'Table_ButtonStand', 0, -0.01, 0, pi / 2, 1.04)
    stand.traverse((o) => {
      if (o.isMesh) o.material = paint(0x56291f, roomMap('wood'))
    })
    for (const [i, key] of ['pass', 'guess'].entries()) {
      const socket = add(controls3D, new T.Group(), i ? 0.08 : -0.08, 0.075, 0.013)
      socket.rotation.x = 0.91
      socket.scale.setScalar(1.1)
      const base = set.prop(socket, 'Table_ButtonBase', 0, 0, 0)
      const cap = set.prop(socket, 'Table_ButtonCap', 0, 0.014, 0)
      const glaze = new T.MeshStandardMaterial({ color: 0x88482c, roughness: 0.58 })
      const brass = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 })
      cap.traverse((o) => {
        if (o.isMesh) o.material = glaze
      })
      base.traverse((o) => {
        if (o.isMesh) o.material = brass
      })
      const label = new T.MeshBasicMaterial({ map: roomMap(key), alphaTest: 0.4, color: 0xfff3d9 })
      panel(cap, label, 0, 0.022, 0, 0.056, 0.056).rotation.x = -pi / 2
      buttons.push({ key, socket, cap, glaze, brass, label, pressed: 0 })
    }
  }
  function animateButtons(time, blend) {
    for (const b of buttons) {
      const hover =
        b.el?.matches('.aimed,:focus-visible') ||
        (!input.aiming() && !coarse && b.el?.matches(':hover'))
      const pressed = b.el?.matches(':active') || time < b.pressed
      const active = !!b.el || mode === 'lobby'
      const goal = pressed ? 0.003 : hover ? 0.019 : 0.014
      b.cap.position.y += (goal - b.cap.position.y) * Math.min(1, blend * 2.2)
      if (b.active === active && b.hover === hover && b.down === pressed) continue
      b.active = active
      b.hover = hover
      b.down = pressed
      b.glaze.color.set(!active ? 0x543329 : pressed ? 0x8c421c : hover ? 0xbb6232 : 0x955736)
      b.brass.emissive.set(hover ? 0x884510 : active ? 0x452003 : 0x080300)
      b.label.color.set(active ? 0xfff8e1 : 0xb4926a)
    }
  }
  document.addEventListener(
    'click',
    (e) => {
      const b = buttons.find((b) => b.el?.contains(e.target))
      if (b) b.pressed = performance.now() + 125
    },
    true,
  )
  const rectFor = (obj, x, y, z) => {
    projected.set(x, y, z).applyMatrix4(obj.matrixWorld).project(camera)
    return {
      x: ((projected.x + 1) * w) / 2,
      y: ((1 - projected.y) * h) / 2,
      front: projected.z >= -1 && projected.z < 1,
    }
  }
  const rackClip = new T.Matrix4()
  const corners = Array.from({ length: 4 }, () => new T.Vector3())
  function corner(index, x, y, z) {
    const v = corners[index].set(x, y, z).applyMatrix4(rackClip)
    v.x = ((v.x + 1) * w) / 2
    v.y = ((1 - v.y) * h) / 2
    v.front = v.z >= -1 && v.z < 1
    return v
  }
  // Free look rotates around a fixed eye. Every card therefore has the
  // same screen-to-screen projection, even though the rows differ in depth.
  // Reuse one composited layer during a swipe, re-typeset at rest or after
  // a large turn or zoom. The hit test still uses the current 3D camera.
  const screen = new T.Matrix4(),
    fromBase = new T.Matrix4(),
    delta = new T.Matrix4()
  let baseBoard, baseYaw, basePitch, baseZoom
  function moveBoard(board, moving) {
    if (!board || !document.body.classList.contains('touch-look')) {
      if (baseBoard) baseBoard.style.transform = ''
      baseBoard = null
      return false
    }
    screen.set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 1, 0, 0, 0, 0, 1).multiply(rackClip)
    if (
      !moving ||
      board !== baseBoard ||
      Math.abs(zoom / baseZoom - 1) > 0.17 ||
      Math.max(Math.abs(turn - baseYaw), Math.abs(pitch - basePitch)) * zoom > 0.2 ||
      Math.abs(wrap(turn)) < 0.85 !== Math.abs(wrap(baseYaw)) < 0.85
    ) {
      board.style.transform = ''
      baseBoard = board
      baseYaw = turn
      basePitch = pitch
      baseZoom = zoom
      fromBase.copy(screen).invert()
      return false
    }
    const m = delta.multiplyMatrices(screen, fromBase).elements
    // DOM points are at z=0. Keep their CSS stacking order, including the reticle.
    m[2] = m[6] = m[8] = m[9] = m[11] = m[14] = 0
    m[10] = 1
    board.style.transform = 'matrix3d(' + m.join(',') + ')'
    return true
  }
  function placeControls(moving = false) {
    if (mode !== 'play' || me.guessing || me.event || me.dealAt != null) return
    dismissName()
    camera.updateMatrixWorld()
    for (const b of buttons) {
      if (!b.el) continue
      const p = rectFor(b.socket, 0, 0.033, 0)
      const edge = rectFor(b.socket, 0.052, 0.033, 0)
      const radius = Math.max(21, Math.abs(edge.x - p.x))
      const visible = p.front && p.y < h && p.x > 0 && p.x < w
      b.el.style.visibility = visible ? 'visible' : 'hidden'
      if (visible)
        b.el.style.transform =
          'translate(' + (p.x - 21) + 'px,' + (p.y - 21) + 'px) scale(' + radius / 21 + ')'
    }
    rackClip
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(rackGroup.matrixWorld)
    const sliding = moveBoard(tiles[0]?.el?.parentElement, moving)
    const margin = baseBoard ? h * 0.28 : 0
    for (const t of tiles) {
      if (!t.el) continue
      const { pivot, height, width } = t
      // Keep the original slot tappable when a folded card is behind the next row.
      const { x, y, z } = pivot.position
      const left = x - width / 2,
        right = x + width / 2
      const top = y + height * 0.998,
        far = z - height * 0.065
      const a = corner(0, left, y, z),
        b = corner(1, right, top, far)
      const c = corner(2, right, y, z),
        d = corner(3, left, top, far)
      const x1 = Math.floor(Math.min(a.x, b.x, c.x, d.x)),
        x2 = Math.ceil(Math.max(a.x, b.x, c.x, d.x))
      const y1 = Math.floor(Math.min(a.y, b.y, c.y, d.y)),
        y2 = Math.ceil(Math.max(a.y, b.y, c.y, d.y))
      t.underReticle =
        a.front &&
        b.front &&
        c.front &&
        d.front &&
        x1 <= w / 2 &&
        x2 >= w / 2 &&
        y1 <= h / 2 &&
        y2 >= h / 2
      if (sliding) continue
      // Lay out a narrow margin beyond the viewport before the next swipe.
      const visible =
        a.front &&
        b.front &&
        c.front &&
        d.front &&
        x1 < w + margin &&
        x2 > -margin &&
        y1 < h + margin &&
        y2 > -margin
      if (visible !== t.onScreen) {
        t.onScreen = visible
        t.el.style.visibility = visible ? 'visible' : 'hidden'
      }
      if (visible) placeTile(t, a, b, c, d, x1, y1, x2, y2)
    }
    const edges = { left: [], right: [], top: [], bottom: [] }
    const names = []
    for (const a of actors) {
      if (!a.label) continue
      const p = rectFor(a.holder, 0, 0.008, 0.1)
      const head = rectFor(a.holder, 0, 0.2, 0.1)
      const size = Math.min(155, Math.max(66, (w / Math.max(people.length, 3)) * 0.89))
      const angle = wrap(
        Math.atan2(a.holder.position.x, camera.position.z - a.holder.position.z) - turn,
      )
      let side = ''
      if (!p.front || p.x < 0 || p.x > w) side = angle < 0 ? 'left' : 'right'
      else if (p.y < h * 0.085 || head.y < 0) side = 'top'
      else if (p.y > h * 0.95) side = 'bottom'
      if (side) edges[side].push({ a, angle })
      else {
        const x = clamp(p.x, size * 0.5, w - size * 0.5)
        names.push({ x, y: p.y, size })
        if (a.label.dataset.edge) delete a.label.dataset.edge
        a.label.style.width = size + 'px'
        a.label.style.translate = x + 'px ' + p.y + 'px'
      }
    }
    // Keep seat order stable, with the nearest off-screen neighbor first.
    for (const [side, list] of Object.entries(edges)) {
      const rail = side === 'left' || side === 'right'
      const n = list.length
      if (!n) continue
      const span = Math.min(w * 0.85, n * 155)
      const width = rail ? Math.min(154, w * 0.19) : span / n - 3
      list.sort((a, b) => (rail ? Math.abs(a.angle) - Math.abs(b.angle) : a.angle - b.angle))
      // Reserve the visible names along each side before packing off-screen seats.
      const spacing = Math.min(64, (h * 0.6) / n)
      const xRail = side === 'left' ? width / 2 + 6 : w - width / 2 - 6
      let start = h * 0.44 - ((n - 1) * spacing) / 2
      if (rail) {
        const slots = names.filter(
          (p) => Math.abs(p.x - xRail) < (p.size + width) / 2 + (coarse ? 46 : 4),
        )
        const offset = Math.min(56, Math.max(36, h * 0.078))
        for (const p of slots) {
          if (start - offset < p.y && start + (n - 1) * spacing + offset > p.y) {
            const above = p.y - offset - (n - 1) * spacing
            const below = p.y + offset
            start =
              above >= h * 0.155 &&
              (below + (n - 1) * spacing > h * 0.81 ||
                Math.abs(above - start) < Math.abs(below - start))
                ? above
                : below
          }
        }
        start = clamp(start, h * 0.155, h * 0.81 - (n - 1) * spacing)
      }
      list.forEach(({ a }, i) => {
        if (a.label.dataset.edge !== side) a.label.dataset.edge = side
        const x = rail ? xRail : w / 2 + ((i - (n - 1) / 2) * span) / n
        const y = rail ? start + i * spacing : h * (side === 'top' ? 0.243 : 0.76)
        a.label.style.width = width + 'px'
        a.label.style.translate = x + 'px ' + y + 'px'
      })
    }
  }
  const aimRay = new T.Raycaster()
  const aimCenter = new T.Vector2()
  const hits = []
  function aimAtTable() {
    if (mode !== 'play' || me.dealAt != null || me.event || me.guessing) return
    aimRay.setFromCamera(aimCenter, camera)
    let target,
      name,
      nearest = Infinity
    // Only test the visible sides. Screen rectangles overlap on slanted rows.
    for (const tile of tiles) {
      if (!tile.el || !tile.pivot.visible) continue
      // The standing card is inside its projected bounds. A folded or moving
      // card can protrude, so always test that face against the ray.
      if (!tile.underReticle && tile.pivot.rotation.x <= -0.064) continue
      hits.length = 0
      aimRay.intersectObject(tile.front.visible ? tile.front : tile.back, false, hits)
      if (!hits.length || hits[0].distance >= nearest) continue
      target = tile.el
      name = tile.name
      nearest = hits[0].distance
    }
    // Also let the reticle reopen the empty space left by a folded card.
    if (!target) {
      for (const t of tiles) {
        if (!t.el?.classList.contains('down')) continue
        const p = rectFor(
          rackGroup,
          t.slot.x,
          t.slot.y + t.height * 0.5,
          t.slot.z - t.height * 0.032,
        )
        if (!p.front) continue
        const edge = rectFor(
          rackGroup,
          t.slot.x + t.width * 0.5,
          t.slot.y + t.height,
          t.slot.z - t.height * 0.065,
        )
        if (
          Math.abs(p.x - w / 2) < Math.abs(p.x - edge.x) &&
          Math.abs(p.y - h / 2) < Math.abs(p.y - edge.y)
        ) {
          target = t.el
          name = t.name
          break
        }
      }
    }
    for (const b of buttons) {
      if (!b.el) continue
      const p = rectFor(b.socket, 0, 0.033, 0)
      if (!p.front) continue
      const edge = rectFor(b.socket, 0.052, 0.033, 0)
      if (Math.hypot(p.x - w / 2, p.y - h / 2) < Math.max(15, Math.abs(edge.x - p.x))) {
        target = b.el
        name = b.el.title
      }
    }
    if (!target) {
      for (const a of actors) {
        if (!a.label || a.label.dataset.edge) continue
        const p = rectFor(a.holder, 0, 0.14, 0.06)
        const edge = rectFor(a.holder, 0, 0.375, 0.06)
        if (p.front && Math.hypot(p.x - w / 2, p.y - h / 2) < Math.abs(p.y - edge.y)) {
          target = a.label.querySelector('.their-card')
          name = target?.textContent
          break
        }
      }
    }
    for (const t of tiles) {
      t.back.material =
        target === t.el && t.el?.classList.contains('down')
          ? paint(0xffffff, backs(true), true)
          : t.normalBack
    }
    input.setTarget(target, name)
  }
  function positionCamera() {
    if (mode === 'home') {
      camera.position.set(portrait ? 0 : -0.055, portrait ? 0.44 : 0.566, portrait ? 0.45 : 0.234)
      camera.fov = portrait ? 54 : 39
      camera.rotation.set((portrait ? -0.03 : -0.078) - tilt * 0.3, shift * 0.23, 0, 'YXZ')
      camera.setViewOffset(w, h, 0, portrait ? -h * 0.02 : 0, w, h)
    } else {
      if (camera.view?.enabled) camera.clearViewOffset()
      camera.position.set(0, 0.685, 1.93)
      camera.fov = portrait ? 63 : 55 + clamp((1.7 - w / h) * 20, 0, 6)
      camera.rotation.set(-(portrait ? 0.295 : 0.27) - pitch, -turn, 0, 'YXZ')
      camera.fov = (360 / pi) * Math.atan(Math.tan((camera.fov * pi) / 360) / zoom)
    }
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  function resizeBuffer() {
    // Scale the capped buffer, not the native DPR. The DOM labels and the
    // aiming coordinates stay in CSS pixels regardless of GPU workload.
    const limit = Math.min(devicePixelRatio, coarse ? 1.35 : 1.7, Math.sqrt(1750000 / (w * h)))
    const dpr = Math.max(w * h < 550000 ? 1 : 0, limit * budget.scale)
    const pw = Math.round(w * dpr),
      ph = Math.round(h * dpr)
    if (canvas.width !== pw || canvas.height !== ph) renderer.setSize(pw, ph, false)
  }
  function rackWidth() {
    return portrait ? Math.min(0.88, (1.07 * w) / h) : Math.min(1.3, (0.79 * w) / h)
  }
  function layout() {
    if (!mode || !current || blocked()) return
    w = innerWidth
    h = innerHeight
    portrait = w / h < 1.02
    resizeBuffer()
    controls3D.position.set(0, 0, portrait ? 1.232 : 1.143)
    controls3D.scale.setScalar(portrait ? clamp((w / h) * 1.16, 0.53, 0.84) : 0.94)
    controls3D.updateMatrix()
    controls3D.matrixAutoUpdate = false
    positionCamera()
    // A screen rotation only changes the owner's grid. The surrounding
    // racks and chairs keep the same world coordinates across resizes.
    const updateRails = builtFor !== actors || mode === 'home'
    if (updateRails) {
      opening?.clear()
      disposeBatch(rails)
      builtFor = actors
    }
    disposeBatch(rackGroup)
    tiles = []
    faces = null
    renderedTiles = tileState = null
    const title = mode === 'home'
    set.desk.visible = !title
    light.position.set(title ? 0.34 : 0, title ? 1.03 : 1.62, title ? -0.62 : 0.05)
    light.intensity = title ? 1.85 : 6.95
    fill.intensity = title ? 1.14 : 0.61
    controls3D.visible = !title
    if (!buttons.length) buildControls()
    for (const b of buttons) b.el = current.querySelector('[data-cap="' + b.key + '"]')
    const count = me?.seatCount || 1
    viewer = me?.players.find((p) => p.id === me.me)?.seat ?? 0
    world.rotation.y = (viewer * 2 * pi) / count
    world.updateMatrix()
    set.deskLamp.intensity = title ? 1.24 : 0
    actors.forEach((a) => {
      const angle = title ? 0 : seatAngle(a.player.seat, viewer, count)
      const r = 1.626
      const x = title ? (portrait ? 0 : Math.max(0.03, (w / h) * 0.071)) : r * Math.sin(angle)
      const z = title ? -1.37 : -r * Math.cos(angle)
      a.holder.position.set(x, title ? (portrait ? 0.25 : 0.188) : 0.264, z)
      a.holder.rotation.y = title ? -0.14 : -angle
      a.holder.scale.setScalar(title ? (portrait ? 1.22 : 1.21) : 1.24)
      a.angle = angle
      if (updateRails && !title && a.player.id !== me.me) {
        set.prop(
          rails,
          'Salon_Chair',
          1.766 * Math.sin(angle),
          -0.77,
          -1.766 * Math.cos(angle),
          -angle,
          1.23,
        )
        // Keep the inside corner of each adjacent stand outside the widest
        // local rack. Chairs and head directions still use their seat angles.
        const railX = Math.sin(angle) * 0.94
        const clearance = 0.68 + 0.32 * Math.abs(Math.cos(angle))
        const adjacent = Math.cos(angle) < -0.4 && Math.abs(railX) > 0.1
        const rail = add(
          rails,
          new T.Group(),
          adjacent ? Math.sign(railX) * Math.max(Math.abs(railX), clearance) : railX,
          0,
          -Math.cos(angle) * 0.94,
        )
        rail.rotation.y = pi - angle
        opponentRack(
          rail,
          count,
          deck.length || me.config.size,
          mode === 'play',
          a.player.name,
          me.dealAt != null ? opening : null,
        )
      }
    })
    if (title) {
      const menu = add(rails, new T.Group(), portrait ? 0 : 0.15, 0.021, -1.1)
      set.prop(rails, 'Salon_RecordCabinet', 1.01, -0.74, -1.9, 0, 1.12)
      set.prop(rails, 'Salon_TableLamp', 0.975, 0.245, -1.84, 0, 1.05)
      box(menu, paint(0x97593b, roomMap('wood')), 0, -0.075, 0, 3, 0.15, 0.42)
      rack(menu, 1, 8, 0.114, 0.125, 0.035, true)
      set.prop(menu, 'Drink_Mug', 0.65, 0.003, 0.04, 0, 1.64)
    } else {
      // Mugs sit in the gaps between chairs, in shared world coordinates.
      if (updateRails)
        for (let n = 0; n < count; n++) {
          const angle = seatAngle(n + 0.5, viewer, count)
          const mug = add(rails, new T.Group(), 1.25 * Math.sin(angle), 0, -1.25 * Math.cos(angle))
          if (mug.position.z > 1 && Math.abs(mug.position.x) < 0.74)
            mug.position.x = Math.sign(mug.position.x) * 0.74
          mug.rotation.y = -angle
          set.prop(mug, 'Drink_Coaster', 0, 0.004, 0, 0, 1.1)
          set.prop(mug, n % 2 ? 'Drink_Teacup' : 'Drink_Mug', 0, 0.012, 0, pi / 2, 1.27)
          shadow(mug, 0, 0.004, 0, 0.29, 0.29)
        }
      const n = deck.length || me.config.size
      let cols = portrait ? (n === 12 ? 4 : n === 18 ? 5 : 6) : n === 24 ? 8 : 6
      const rows = Math.ceil(n / cols)
      const fullWidth = rackWidth()
      const step = fullWidth / cols
      const depth = rows === 2 ? 0.185 : 0.48 / rows
      const rise = rows === 2 ? 0.094 : rows === 3 ? 0.068 : 0.048
      rackGroup.position.set(0, 0, rows === 2 ? 0.741 : 0.66)
      rackGroup.updateMatrix()
      rack(rackGroup, rows, cols, step, depth, rise, false)
      shadow(rackGroup, 0, 0.002, 0.21, fullWidth * 1.56, 0.9)
      // Batch the static wooden steps before attaching individual hinges.
      batch(rackGroup)
      freezeLocal(rackGroup)
      const targets = current.querySelectorAll('.tile')
      if (mode === 'play') {
        faces = rackFaces(rackGroup, deck)
        deck.forEach((card, j) => {
          const r = Math.floor(j / cols),
            col = j % cols
          const cw = Math.min(step * 0.915, depth * 1.05)
          const ch = Math.min(depth * (r === 0 ? 0.91 : r === 1 ? 0.735 : 0.81), cw * 1.36)
          const t = hingedCard(
            rackGroup,
            card,
            j,
            (col - (cols - 1) / 2) * step,
            (rows - r) * rise + 0.003,
            depth * r + 0.017,
            cw,
            ch,
          )
          t.pivot.rotation.x = me.hidden.includes(card.key) ? pi / 2 : -0.065
          t.slot = t.pivot.position.clone()
          t.el = targets[j]
          t.label = t.el?.querySelector('.card-name')
          tiles.push(t)
        })
      }
    }
    if (updateRails) {
      batch(rails)
      // Merged panels leave an empty transform at each hinge. Do not traverse
      // those 168 empty groups every time the puppets move.
      rails.traverse((rail) => {
        if (!rail.isGroup) return
        for (let i = rail.children.length - 1; i >= 0; i--) {
          const obj = rail.children[i]
          if (obj.isGroup && !obj.children.length) rail.remove(obj)
        }
      })
      freezeLocal(rails)
    }
    for (const m of rails.children) if (m.userData.dealt) m.visible = me?.dealAt == null || !opening
    scene.traverse(prepareLighting)
    scene.updateMatrixWorld()
    placeControls()
    animateTable(performance.now(), 0.36)
    renderer.render(scene, camera)
    markRendered()
    aimAtTable()
    start()
  }
  const updateParticles = particles(scene, coarse)
  let bubble,
    award,
    guessName,
    tileState,
    renderedTiles,
    aimDirty = true
  function shot(cue, actor) {
    if (mode !== 'play') return
    light.intensity = 6.95 * (1 + (cue?.light || 0) * 0.72)
    fill.intensity = 0.61 * (1 + (cue?.light || 0) * 0.54)
    if (!cue || !actor) return
    positionCamera()
    const self = actor.player.id === me.me
    // The local player normally sits behind the lens. Cut to the other
    // side of the table while guessing, with the secret side facing away.
    const cut = self && !motion.matches && (me.event ? cue.focus > 0.04 : cue.age > 0.3)
    actor.holder.visible = !self || !!cut
    let weight = cue.focus
    if (cut) {
      camera.position.set(0, 0.63, -0.46)
      camera.rotation.set(-0.084, Math.PI, 0, 'YXZ')
      camera.fov = 52
    } else if (self) weight = 0
    const { x, z } = actor.holder.position
    const d = Math.hypot(x, camera.position.z - z)
    const aim = cut ? Math.PI : -Math.atan2(x, camera.position.z - z)
    const aimHeight = 0.49 + cue.zoom * 0.09 - (cue.wrong ? 0.066 * cue.squash : 0)
    const frameHeight =
      (1.85 - 0.44 * cue.zoom + (actor.player.look === 1 ? 0.14 : 0)) * (portrait ? 1.13 : 1)
    // Frame by distance so the sticker stays visible even in adjacent seats.
    const targetFov = (360 / pi) * Math.atan(frameHeight / (2 * d))
    camera.rotation.y += wrap(aim - camera.rotation.y) * weight
    camera.rotation.x +=
      (-Math.atan2(camera.position.y - aimHeight, d) - camera.rotation.x) * weight
    camera.fov += (targetFov - camera.fov) * weight
    // A brief punch at the reveal and a damped return to the player's view.
    if (!motion.matches && me.event)
      camera.fov *=
        1 - (cue.right ? 0.038 : 0.075) * Math.exp(-6 * cue.age) * Math.sin(22 * cue.age)
    camera.rotation.z = cue.shake
    camera.rotation.y += 0.46 * cue.shake
    camera.position.y += cue.shake * 0.48
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    // Project the bubble and score from the puppet, including during the slump.
    actor.pivot.updateWorldMatrix(true, false)
    const crown = rectFor(
      actor.pivot,
      0,
      [1, 3, 5, 7].includes(actor.player.look) ? 0.43 : 0.39,
      0.03,
    )
    const chin = rectFor(actor.pivot, 0, 0.14, 0.04)
    if (bubble && actor.holder.visible && !motion.matches && !portrait) {
      const margin = Math.min(w * 0.18, h * (0.194 + 0.091 * cue.pressure ** 2))
      bubble.style.left = clamp(chin.x + margin, w * 0.55, w * 0.7) + 'px'
      bubble.style.top = clamp(chin.y - h * 0.17, h * 0.16, h * 0.68) + 'px'
    }
    if (guessName && actor.holder.visible && !motion.matches) {
      guessName.style.top = clamp(crown.y - 0.027 * h, h * 0.135, h * 0.31) + 'px'
    }
    if (award && actor.holder.visible && !motion.matches) {
      award.style.left = clamp(crown.x, w * 0.09, w * 0.91) + 'px'
      award.style.top = clamp(crown.y, h * 0.26, h * 0.67) + 'px'
      award.style.opacity = smooth((1.26 - cue.age) / 0.35)
    }
  }
  function animateTable(time, blend) {
    const now = time + offset
    const age = me?.dealAt != null ? Math.max(0, (now - me.dealAt) / 1000) : 5.5
    opening?.frame(age, me, viewer, tiles, rackGroup.position.z, portrait, motion.matches)
    const cue = moment(me, now, motion.matches)
    const actor = cue && actors.find((a) => a.player.id === cue.player)
    const asker = me?.players.find((p) => p.id === me.asker)
    const speaker = me?.players.find((p) => p.online && speakers.has(p.discordId))
    const target = cue ? asker : speaker || asker
    for (const a of actors) {
      const p = a.player
      a.holder.visible = p.id !== me?.me
      if (!a.holder.visible && a !== actor && !(now - a.emoteAt < 3000)) continue
      const talking = p.bot
        ? p.id === me.asker &&
          me.dealAt == null &&
          !cue &&
          (me.kind !== 'solo' || !!me.question) &&
          me.deadline - now > 510
        : !!p.online && speakers.has(p.discordId)
      pose(a, me, cue, now, blend * 0.104, talking, target, motion.matches)
      const deal = motion.matches ? 1 : clamp((age - 4.1 - 0.028 * p.seat) / 0.39, 0, 1)
      if (a.sign && a.lastDeal !== deal) {
        a.lastDeal = deal
        a.sign.visible = deal > 0
        a.sign.position.set(0, (1 - deal) ** 2 * 0.42, (1 - deal) * 0.42)
        a.sign.rotation.x = -1.3 * (1 - deal)
        a.sign.scale.setScalar(Math.max(0.001, 1 - (1 - deal) ** 3))
      }
      if (a.label && a.talking !== talking) {
        a.label.classList.toggle('speaking', talking)
        a.talking = talking
        a.label.setAttribute('data-speaking', talking ? 'true' : 'false')
      }
    }
    shot(cue, actor)
    updateParticles(actors, actor, cue, motion.matches)
    if (mode === 'home') return
    if (set.arrow) {
      const fraction = motion.matches ? 1 : clamp((time - spinStart) / (spin ? 970 : 525), 0, 1)
      set.arrow.rotation.y =
        spinFrom + (spinEnd - spinFrom) * (1 - (1 - fraction) ** 3) + Math.sin(pi * fraction) * 0.14
    }
    animateButtons(time, blend)
    const dealing = me.dealAt != null
    // Only snapshots or a rebuilt rack can change the destination of a card.
    if (!dealing && (tileState !== me || renderedTiles !== tiles)) {
      tileState = me
      renderedTiles = tiles
      const own = me.players.find((p) => p.id === me.me)
      const resolved = mode === 'play' && own?.card && own.status !== 'playing'
      for (const card of tiles) {
        const solved = resolved && own.card === card.key
        faces.tint(card, !resolved ? 0xfffcf0 : solved ? 0xa6f783 : 0x957f70)
        card.dest = !solved && me.hidden.includes(card.key) ? pi / 2 : -0.065
      }
    }
    const eyeZ = camera.position.z - rackGroup.position.z
    const eyeY = camera.position.y
    for (const card of tiles) {
      const { pivot, front, back } = card
      if (!pivot.visible) continue
      if (!dealing) {
        const diff = card.dest - pivot.rotation.x
        if (Math.abs(diff) > 0.0005) {
          aimDirty = true
          pivot.rotation.x += diff * Math.min(1, blend * 1.52)
          card.el?.classList.toggle('folding', pivot.rotation.x > 0.06)
        } else if (card.eyeZ === eyeZ && card.eyeY === eyeY) continue
        card.eyeZ = eyeZ
        card.eyeY = eyeY
      }
      faces.place(card)
      // Dot eye-to-plane with the normal in rack space, including the YXZ
      // spin during flight. The reverse sits 1 mm behind the face.
      const { x, y } = pivot.rotation
      const depth = (eyeZ - pivot.position.z) * Math.cos(y) - pivot.position.x * Math.sin(y)
      const side = depth * Math.cos(x) - (eyeY - pivot.position.y) * Math.sin(x)
      front.visible = side >= -1e-5
      back.visible = side <= -0.001 * pivot.scale.z + 1e-5
    }
  }
  // Small self view during an emote. One WebGL context and no extra render
  // pass outside the gesture. The secret sticker uses the question-mark back.
  const mirror = new T.Scene()
  mirror.background = new T.Color(0x48251a)
  mirror.add(new T.HemisphereLight(0xffdda1, 0xcd6a4a, 1.5))
  add(mirror, new T.DirectionalLight(0xffdea6, 2.3), 1, 2, 2)
  const mirrorCamera = new T.PerspectiveCamera(42, 1, 0.02, 3)
  mirrorCamera.position.set(0, 0.15, 1.29)
  function previewEmote(time) {
    if (mode !== 'play' || me.guessing || me.event) return
    const a = actors.find((o) => o.player.id === me.me)
    const age = time + offset - a?.emoteAt
    if (!(age >= 0 && age < [1700, 1400, 1400, 2100, 830, 2700, 2350][a.emote])) return
    const size = Math.round(canvas.width * Math.min(0.2, (h * 0.27) / w))
    const x = Math.round(canvas.width * 0.025),
      y = Math.round(canvas.height * 0.28)
    const model = a.holder.children[0]
    mirror.add(model)
    renderer.setScissorTest(true)
    renderer.setScissor(x, y, size, size)
    renderer.setViewport(x, y, size, size)
    renderer.render(mirror, mirrorCamera)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, canvas.width, canvas.height)
    a.holder.add(model)
  }
  // A narrow viewport can completely cull the two adjacent seats. Let the
  // GPU clip one extra puppet per frame during the deal, so its geometry and
  // fabric textures are resident before the first swipe in either direction.
  const warmQueue = []
  const warmMeshes = []
  function warmSeat() {
    const seat = warmQueue.pop()
    if (!seat?.visible) return
    seat.traverseVisible((mesh) => {
      if (mesh.isMesh && mesh.frustumCulled) {
        mesh.frustumCulled = false
        warmMeshes.push(mesh)
      }
    })
  }
  let settling = false
  function draw(time) {
    frame = 0
    if (!current || document.hidden || !mode || blocked()) return
    const dt = time - last
    const moving =
      Math.abs(shift - turn) + Math.abs(tilt - pitch) + Math.abs(targetZoom - zoom) > 0.0001
    // Pace against a deadline so 60 Hz displays do not lose every other
    // refresh. Keep the cap on 90/120/144 Hz screens and skip missed frames.
    const step = motion.matches && !moving ? 96 : 1000 / 60
    if (time >= nextDraw - 1 || (moving && dt >= step - 1)) {
      input.tick(dt)
      nextDraw = nextDraw && time - nextDraw < step ? nextDraw + step : time + step
      if (moving && nextDraw > time + step) nextDraw = time + step
      if (!motion.matches && mode === 'play' && budget.sample(dt)) resizeBuffer()
      last = time
      const blend = motion.matches ? 1 : Math.min(1, dt / 104)
      const follow = motion.matches ? 1 : 1 - Math.exp(-dt / 35)
      turn += (shift - turn) * follow
      pitch += (tilt - pitch) * follow
      zoom += (targetZoom - zoom) * (motion.matches ? 1 : 1 - Math.exp(-dt / 80))
      if (moving) positionCamera()
      publishPose(time)
      animateTable(time, blend)
      if (warmQueue.length && !moving) warmSeat()
      renderer.render(scene, camera)
      for (const mesh of warmMeshes) mesh.frustumCulled = true
      warmMeshes.length = 0
      previewEmote(time)
      if (moving || settling) placeControls(moving)
      settling = moving
      if (moving || aimDirty) {
        aimAtTable()
        aimDirty = false
      }
    }
    start()
  }
  function start() {
    if (!frame && current && !document.hidden && !blocked()) frame = requestAnimationFrame(draw)
  }
  function center() {
    zoom = targetZoom = 1
    turn = pitch = shift = tilt = 0
    positionCamera()
    placeControls()
    aimDirty = true
  }
  const controls = {
    emote({ id, at, value }) {
      const a = actors.find((actor) => actor.player.id === id)
      if (!a || mode !== 'play') return
      a.emoteAt = at
      a.emote = value
    },
    reach(id, at) {
      const a = actors.find((actor) => actor.player.id === id)
      if (a && mode === 'play') {
        a.reachAt = at
        a.reachSide = at % 2 === 0 ? 1 : -1
      }
    },
    resync() {
      sentYaw = sentPitch = undefined
    },
    center: input.reset,
    release: input.release,
    update(state) {
      me = state
      for (const a of actors) a.player = state.players.find((p) => p.id === a.player.id) ?? a.player
    },
  }
  // Orientation and resize events often arrive together, or many times
  // while the activity panel is being dragged.
  let resizeFrame
  function requestLayout() {
    if (!current || resizeFrame) return
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0
      if (!current || blocked()) return
      layout()
    })
  }
  window.addEventListener('resize', requestLayout)
  upright.addEventListener('change', requestLayout)
  document.addEventListener('visibilitychange', start)
  let peek, peekTimer
  function dismissName() {
    clearTimeout(peekTimer)
    peek?.remove()
    peek = null
  }
  function readName(ev, delay) {
    const tile = ev.target.closest('.tile')
    if (!tile || mode !== 'play' || me.event || me.guessing) return
    dismissName()
    peekTimer = setTimeout(() => {
      if (
        !tile.isConnected ||
        input.aiming() ||
        input.dragging ||
        document.querySelector('dialog[open]')
      )
        return
      const rect = tile.getBoundingClientRect()
      peek = document.createElement('div')
      peek.className = 'card-peek'
      peek.setAttribute('aria-hidden', 'true')
      peek.append(
        tile.querySelector('img').cloneNode(),
        tile.querySelector('.card-name').textContent,
      )
      tile.closest('.play').append(peek)
      const width = peek.offsetWidth
      const height = peek.offsetHeight
      const y = rect.top - height - 10
      peek.style.left =
        Math.round(clamp(rect.x + (rect.width - width) / 2, 8, w - width - 8)) + 'px'
      peek.style.top = Math.round(clamp(y > 8 ? y : rect.bottom + 10, 8, h - height - 8)) + 'px'
    }, delay)
  }
  window.addEventListener('pointerover', (ev) => {
    if (ev.pointerType === 'mouse' && !input.aiming()) readName(ev, 190)
  })
  window.addEventListener('pointerout', (ev) => {
    if (ev.pointerType === 'mouse' && ev.target.closest('.tile')) dismissName()
  })
  window.addEventListener('focusin', (ev) => {
    if (ev.target.matches('.tile:focus-visible')) readName(ev, 0)
  })
  window.addEventListener('pointerdown', dismissName)
  window.addEventListener('focusout', dismissName)
  window.addEventListener('blur', dismissName)
  document.addEventListener('pointerlockchange', dismissName)
  canvas.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault()
    input.release()
    document.body.classList.remove('immersive')
  })
  canvas.addEventListener('webglcontextrestored', () => {
    layout()
    document.body.classList.add('immersive')
  })
  async function mount(el, state) {
    const serial = ++generation
    current = el
    baseBoard = null
    const cinematic = !!(state?.guessing || state?.event)
    const surface = state?.kind === 'discord' ? '.play, .lobby' : '.play'
    input.mount(el?.querySelector(surface), cinematic || state?.dealAt != null)
    aimDirty = true
    if (!el) {
      document.body.classList.remove('immersive')
      canvas.hidden = state?.phase !== 'results' && state?.phase !== 'final'
      return
    }
    const nextMode = state?.phase || 'home'
    const group =
      nextMode === 'home'
        ? [{ id: 'hero', look: 2, seat: 0, yaw: 0, pitch: 0, card: titleCard.key }]
        : state.players.filter((p) => p.id !== state.me)
    if (nextMode === 'play') group.push(state.players.find((p) => p.id === state.me))
    const nextDeck = state?.deck || [titleCard]
    const key =
      nextMode +
      (state?.round ?? 0) +
      (state?.config.size ?? 0) +
      group.map((p) => p.id + p.look + (p.id === state?.me ? 'self' : p.card)).join('/') +
      nextDeck.map((c) => c.key).join('/')
    const rebuild = signature !== key || !document.body.classList.contains('immersive')
    const deal = nextMode === 'play' && (mode !== 'play' || state.round !== me?.round)
    const aim = nextMode === 'play' && (deal || state.turn !== me?.turn)
    if (signature !== key) {
      const [models] = await Promise.all([
        Promise.all(group.map((p) => model(p.look))),
        document.fonts.load('500 32px Mitr', 'ภาษาไทย Aa'),
        document.fonts.load('600 26px Mitr', '0123456789'),
      ])
      if (serial !== generation) return
      // A player leaving rebuilds the cast without changing the board.
      const sameDeck =
        nextMode === 'play' &&
        deck.length === nextDeck.length &&
        deck.every((card, i) => card.key === nextDeck[i].key && card.name === nextDeck[i].name)
      if (deal || !sameDeck || me?.me !== state?.me) clearCardTextures()
      cast.clear()
      warmQueue.length = 0
      actors = []
      signature = key
      mode = nextMode
      people = group.filter((p) => p.id !== state?.me)
      deck = nextDeck
      if (deal || mode === 'home' || me?.me !== state?.me) {
        shift = turn = pitch = tilt = 0
        zoom = targetZoom = 1
      }
      group.forEach((p, i) => {
        const holder = add(cast, new T.Group())
        if (mode !== 'home' && p.id !== state.me) warmQueue.push(holder)
        const model = models[i].clone()
        holder.add(model)
        const joints = rig(model)
        // Only sockets move; their GLTF mesh transforms never change.
        model.traverse((o) => {
          if (o.isMesh && o !== joints.throat) freezeLocal(o)
        })
        const { pivot } = joints
        let sticker, paper
        if (p.card || p.id === state?.me) {
          sticker = add(pivot, new T.Group())
          const data = deck.find((c) => c.key === p.card)
          const map = data
            ? cardMap(data.key, data.name, mode === 'home' ? titleArt : null)
            : backs()
          const m = paint(0xffedc2, map, true)
          const high = [1, 3, 5, 7].includes(p.look)
          const sign = panel(
            sticker,
            m,
            0,
            (p.look === 5 ? 0.386 : high ? 0.363 : 0.319) - 0.078,
            high || p.look === 6 ? 0.218 : 0.192,
            0.119,
            0.148,
          )
          paper = sign
          sign.rotation.z = p.seat % 2 ? 0.085 : -0.066
          sign.rotation.x = -0.22
          panel(
            sticker,
            paint(0xf3cf85),
            0,
            sign.position.y + 0.073,
            sign.position.z - 0.013,
            0.088,
            0.023,
          ).rotation.z = sign.rotation.z
        }
        actors.push({
          holder,
          ...joints,
          paper,
          sign: sticker,
          player: p,
          seed: p.seat * 1.7 + 2,
          angle: 0,
        })
      })
    }
    // Swap the flying backs for the already batched racks without rebuilding
    // the scene or uploading 24 card faces at the start of the first turn.
    if (!rebuild && me?.dealAt != null && state?.dealAt == null) {
      for (const m of rails.children) if (m.userData.dealt) m.visible = true
      for (const { pivot, slot } of tiles) {
        pivot.visible = true
        pivot.position.copy(slot)
        pivot.rotation.set(-0.065, 0, 0)
        pivot.scale.setScalar(1)
      }
    }
    me = state
    if (state) offset = state.now - state.received
    dismissName()
    if (aim) {
      const player = state.players.find((p) => p.id === state.asker)
      spin = deal
      spinStart = me.dealAt != null ? me.dealAt - offset + 4290 : performance.now()
      spinFrom = wrap(set.arrow.rotation.y)
      spinEnd =
        spinFrom + wrap((-player.seat * 2 * pi) / state.seatCount - spinFrom) + (deal ? 2 * pi : 0)
    }
    canvas.hidden = false
    bubble = el.querySelector('.guess-bubble')
    award = el.querySelector('.point-pop')
    guessName = el.querySelector('.guess-name')
    const captions = el.querySelectorAll('.opponent')
    actors.forEach((a, i) => {
      a.player = group[i]
      if (a.player.id === state?.me) {
        const data = deck.find((c) => c.key === a.player.card)
        a.paper.material = paint(0xffedc2, data ? cardMap(data.key, data.name) : backs(), true)
      }
      a.label = captions[i] || el.querySelector('.roster [data-seat="' + a.player.seat + '"]')
      a.talking = null
    })
    document.body.classList.add('immersive')
    el.querySelector('.stage')?.classList.add('ready')
    if (rebuild || w !== innerWidth || h !== innerHeight) layout()
    else if (!blocked()) {
      // Turn and HUD changes only replace DOM nodes, not the GPU buffers.
      const elements = el.querySelectorAll('.tile')
      tiles.forEach((t, i) => {
        t.back.material = t.normalBack
        t.el = elements[i]
        t.onScreen = undefined
        t.label = t.el?.querySelector('.card-name')
      })
      for (const b of buttons) b.el = el.querySelector('[data-cap="' + b.key + '"]')
      positionCamera()
      scene.updateMatrixWorld()
      placeControls()
      animateTable(performance.now(), 0.36)
      start()
    }
    // On phones opened upright, layout waits for the first landscape resize.
    return firstFrame
  }
  return { mount, ...controls }
}
