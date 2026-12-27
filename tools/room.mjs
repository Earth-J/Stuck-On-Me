import { NodeIO, Document } from '@gltf-transform/core'
import { dedup, prune, mergeDocuments, unpartition, weld, meshopt } from '@gltf-transform/functions'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptEncoder } from 'meshoptimizer'
import { mkdirSync, readdirSync, copyFileSync } from 'node:fs'
import sharp from 'sharp'
const dir = '../Assets_UE5_Exported/StuckOnMe/Content/'
mkdirSync('public/room', { recursive: true })
const png = readdirSync(dir, { recursive: true }).filter((n) => n.endsWith('.png'))
mkdirSync('public/ui', { recursive: true })
copyFileSync(dir + 'UI/Common/Fonts/Font_AkayaTelivigala_Lining.ttf', 'public/ui/Akaya.ttf')
for (const file of png) {
  const id = file.match(/T_UI_(.+)\.png$/)?.[1]
  if (!id || !/^(?:Big_|Icon_|Felt_|Coin$|Balloon|Tape$|Stamp$|Paper$|PenRing$)/.test(id)) continue
  const width = id.startsWith('Felt_') ? 640 : id.startsWith('Paper') ? 384 : 144
  await sharp(dir + file)
    .resize({ width, withoutEnlargement: true })
    .webp({ lossless: true })
    .toFile('public/ui/' + id + '.webp')
}
for (const [key, base, width] of [
  ['logo', 'T_UI_Logo', 850],
  ['paper', 'T_UI_Felt_Panel_Cream', 512],
  ['btn', 'T_UI_Felt_MenuRow2_Cream', 512],
  ['sun', 'T_UI_Felt_MenuPrimary_Sun', 512],
  ['wall', 'T_Wallpaper_Green', 640],
  ['wood', 'T_Theatre_Plank', 512],
  ['cloth', 'T_Doily', 384],
  ['pass', 'T_TableCap_Pass', 128],
  ['guess', 'T_TableCap_Guess', 128],
]) {
  const name = png.find((n) => n.endsWith(base + '.png'))
  await sharp(dir + name)
    .resize(width)
    .webp({ quality: 90 })
    .toFile('public/room/' + key + '.webp')
}
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
await MeshoptEncoder.ready
const doc = new Document(),
  scene = doc.createScene()
doc.getRoot().setDefaultScene(scene)
const mat = doc.createMaterial().setMetallicFactor(0).setRoughnessFactor(1)
for (const name of [
  'Drink_Mug',
  'Drink_Coaster',
  'Drink_Teacup',
  'Gag_PopcornBowl',
  'Gag_PopcornHeap',
  'Gag_SpinnerArrow',
  'Gag_Crown',
  'Table_ButtonBase',
  'Table_ButtonCap',
  'Table_ButtonStand',
  'Salon_TableLamp',
  'Salon_RecordCabinet',
  'Salon_Plant',
  'Salon_WallClock',
  'Salon_BookshelfFull',
  'Salon_Chair',
  'Salon_Console',
  'Salon_Curtain',
  'Salon_FloorLamp',
  'Salon_FrameLarge',
  'Salon_Mirror',
  'Salon_TV',
  'Salon_RecordPlayer',
  'Salon_SnackTable',
  'Salon_Radio',
  'Salon_RecordCrate',
  'Salon_SideTable',
  'Salon_Sofa',
]) {
  const file = dir + (name.startsWith('Salon') ? 'Salon' : 'Table') + '/Meshes/SM_' + name + '.glb'
  const source = await io.read(file).catch(() => null)
  if (!source) continue
  const node = mergeDocuments(doc, source).get(source.getRoot().listNodes()[0])
  node.setName(name)
  scene.addChild(node)
  for (const p of node.getMesh().listPrimitives()) {
    const color = p.getAttribute('_UE_COLOR_0')
    if (color) {
      const a = color.getArray()
      for (let j = 0; j < a.length; j += 4) {
        for (let c = 0; c < 3; c++) a[j + c] = Math.round(Math.pow(a[j + c] / 255, 2.05) * 255)
        a[j + 3] = 255
      }
      p.setAttribute('COLOR_0', color)
    }
    p.setMaterial(mat)
    for (const attr of p.listSemantics())
      if (!['POSITION', 'NORMAL', 'COLOR_0'].includes(attr)) p.setAttribute(attr, null)
  }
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
  unpartition(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
await io.write('public/room/props.glb', doc)
