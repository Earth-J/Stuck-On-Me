// Offline import. The server and Docker build only need the prepared output.
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  copyFileSync,
  existsSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { shade } from './shade.mjs'
import sharp from 'sharp'
import { NodeIO, Document } from '@gltf-transform/core'
import {
  mergeDocuments,
  dedup,
  prune,
  weld,
  simplify,
  unpartition,
} from '@gltf-transform/functions'
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer'
import { meshopt } from '@gltf-transform/functions'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'

const ue = '../Assets_UE5_Exported/StuckOnMe/Content'
const loose = '../Assets_Loose/StuckOnMe/Content'
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const lang = json(loose + '/Lang/th.json')
for (const folder of ['cards', 'friends', 'sfx']) mkdirSync('public/' + folder, { recursive: true })
mkdirSync('public/room', { recursive: true })
await import('./foil.mjs')
const packs = [],
  cards = {},
  tasks = new Map()
for (const id of readdirSync(loose + '/Packs')) {
  const folder = loose + '/Packs/' + id
  const pack = json(folder + '/pack.json')
  const keys = []
  for (const item of pack.items) {
    const file = folder + '/' + item.image
    const name = item.name.en
    const key = createHash('sha256').update(name).digest('hex').slice(0, 10)
    if (!lang.cards[name] || !existsSync(file)) throw Error(name)
    if (!cards[key] || id !== 'mixed') {
      cards[key] = { name: lang.cards[name], en: name, pack: id }
      tasks.set(key, file)
    }
    if (!keys.includes(key)) keys.push(key)
  }
  packs.push({ id, name: lang.titles[pack.title.en], keys })
}
packs.unshift(
  ...packs.splice(
    packs.findIndex((p) => p.id === 'mixed'),
    1,
  ),
)
writeFileSync('server/catalog.json', JSON.stringify({ cards, packs }))
console.log(packs.length, tasks.size, 'cards')
const queue = [...tasks]
await Promise.all(
  Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const [key, path] = queue.shift()
      const dst = 'public/cards/' + key + '.webp'
      if (!existsSync(dst)) await sharp(path).resize(224, 224).webp({ quality: 84 }).toFile(dst)
    }
  }),
)
const audio = '../Audio_WAV/StuckOnMe/Content/Audio/SFX/'
for (const [key, src] of Object.entries({
  click: 'UI/SFX_UI_Click',
  turn: 'UI/SFX_UI_YourTurn',
  flip: 'Table/SFX_CardFall_01',
  raise: 'Table/SFX_CardRise',
  press: 'Table/SFX_LockTick',
  slap: 'Table/SFX_CardSlap_01',
  roll: 'Table/SFX_Guess_Drumroll',
  pop: 'Lives/SFX_Balloon_Pop',
  tension: 'Gags/SFX_Gag_BurstTension',
  burst: 'Gags/SFX_Gag_Burst_01',
  burst2: 'Gags/SFX_Gag_Burst_02',
  burst3: 'Gags/SFX_Gag_Burst_03',
  ...Object.fromEntries(
    ['Laugh', 'Yes', 'No', 'Bravo', 'Surprise', 'Sigh', 'Peek'].map((name) => [
      'emote-' + name,
      'Emotes/SFX_Emote_' + name + '_01',
    ]),
  ),
  deal: 'Table/SFX_CardShuffle',
  yes: 'Table/SFX_RevealCorrect',
  no: 'Table/SFX_RevealWrong',
})) {
  copyFileSync(audio + src + '.wav', 'public/sfx/' + key + '.wav')
}

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
await MeshoptEncoder.ready
await MeshoptSimplifier.ready
for (let n = 1; n <= 8; n++) {
  const code = 'C0' + n,
    base = ue + '/Puppets/Parts/' + code + '/'
  const doc = new Document()
  const scene = doc.createScene()
  doc.getRoot().setDefaultScene(scene)
  const materials = {}
  for (const suffix of ['', 'U']) {
    const tex = doc
      .createTexture()
      .setImage(
        await sharp(base + 'T_Puppet_' + code + suffix + '_D.png')
          .resize(suffix ? 256 : 512)
          .png({ palette: true, quality: 90 })
          .toBuffer(),
      )
      .setMimeType('image/png')
    materials[suffix] = doc
      .createMaterial()
      .setBaseColorTexture(tex)
      .setMetallicFactor(0)
      .setRoughnessFactor(1)
  }
  const relief = doc
    .createTexture()
    .setImage(
      await sharp(base + 'T_Puppet_' + code + '_N.png')
        .resize(512)
        .removeAlpha()
        .png({ palette: true, colours: 128, dither: 0 })
        .toBuffer(),
    )
    .setMimeType('image/png')
  materials[''].setNormalTexture(relief).setNormalScale(0.72)
  // The puppet uses rigid parts, not a skinned animation. Shoulder and elbow
  // offsets in metres match the same vertices on the assembled U mesh.
  const parts = {
    '': ['head'],
    M: ['jaw'],
    _EyeL: ['eyeL'],
    _EyeR: ['eyeR'],
    _LidL: ['lidL'],
    _LidR: ['lidR'],
    U_Bare: ['body', 0, 0, 0],
    U_ArmUL: ['upperL', 0.1249, 0.2881, 0.0226],
    U_ArmUR: ['upperR', -0.1277, 0.2886, 0.0232],
    U_ArmLL: ['lowerL', 0.1241, 0.2078, 0.0451],
    U_ArmLR: ['lowerR', -0.1241, 0.2078, 0.0451],
  }
  for (const [suffix, [name, x, y, z]] of Object.entries(parts)) {
    const path = base + 'SM_Puppet_' + code + suffix + '.glb'
    if (!existsSync(path)) continue
    const part = await io.read(path)
    const node = part.getRoot().listNodes()[0]
    const map = mergeDocuments(doc, part)
    const obj = map.get(node)
    obj.setName(name)
    const shirt = suffix.startsWith('U')
    if (shirt) obj.setTranslation([x, y - 0.39, z])
    for (const prim of obj.getMesh().listPrimitives()) {
      for (const attr of prim.listSemantics())
        if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(attr)) prim.setAttribute(attr, null)
      prim.setMaterial(shirt ? materials.U : materials[''])
    }
    scene.addChild(obj)
  }
  doc
    .getRoot()
    .listScenes()
    .slice(1)
    .forEach((s) => s.dispose())
  await doc.transform(
    prune(),
    dedup(),
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.28, error: 0.004 }),
    prune(),
    unpartition(),
  )
  shade(doc)
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  const bytes = await io.writeBinary(doc)
  writeFileSync('public/friends/' + n + '.glb', bytes)
  console.log(code, bytes.length)
}
