import { NodeIO, Document } from '@gltf-transform/core'
import { copyFileSync } from 'node:fs'
import { mergeDocuments, prune, unpartition, weld } from '@gltf-transform/functions'

const root = '../Assets_UE5_Exported/StuckOnMe/Content/Table/Meshes/'
const io = new NodeIO(),
  out = new Document()
const scene = out.createScene('Envelope')
out.getRoot().setDefaultScene(scene)
for (const part of ['Body', 'Strip']) {
  const file = await io.read(root + 'SM_Deal_Pack' + part + '.glb')
  const node = mergeDocuments(out, file).get(file.getRoot().listNodes()[0])
  node.setName(part)
  for (const prim of node.getMesh().listPrimitives()) {
    const color = prim.getAttribute('_UE_COLOR_0')
    for (let i = 0; i < color.getCount(); i++) {
      const v = color.getElement(i, [])
      v[3] = 1
      color.setElement(i, v)
    }
    for (const key of prim.listSemantics())
      if (!['POSITION', 'NORMAL'].includes(key)) prim.setAttribute(key, null)
    prim.setAttribute('COLOR_0', color)
  }
  scene.addChild(node)
}
out
  .getRoot()
  .listScenes()
  .slice(1)
  .forEach((s) => s.dispose())
await out.transform(prune(), weld(), unpartition())
await io.write('public/room/envelope.glb', out)
copyFileSync(
  '../Audio_WAV/StuckOnMe/Content/Audio/SFX/Table/SFX_Deal_PackRip.wav',
  'public/sfx/rip.wav',
)
