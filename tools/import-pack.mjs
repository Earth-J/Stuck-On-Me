// Local build step only. No Workshop credentials or runtime file uploads.
import {
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { convertPack } from '../server/pack.js'

export function packFile(root, path, maxSize) {
  if (
    typeof path !== 'string' ||
    !path ||
    path.includes(':') ||
    path.startsWith('/') ||
    path.startsWith('\\') ||
    path.split(/[\\/]/).includes('..')
  )
    throw Error('ต้องใช้ไฟล์ภายในโฟลเดอร์แพ็ก')
  const file = realpathSync(resolve(root, path.replaceAll('\\', '/')))
  const rel = relative(root, file)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw Error('ไฟล์อยู่นอกแพ็ก')
  const stat = statSync(file)
  if (!stat.isFile() || stat.size > maxSize) throw Error('ไฟล์ไม่ถูกต้องหรือขนาดเกินกำหนด ' + path)
  return file
}
export async function prepareDeck(folder) {
  const root = realpathSync(folder)
  const source = JSON.parse(
    readFileSync(packFile(root, 'pack.json', 1048576), 'utf8').replace(/^\uFEFF/, ''),
  )
  const result = await convertPack(source, (path) =>
    readFileSync(packFile(root, path, 12 * 1024 * 1024)),
  )
  if (source.isNew === true) result.pack.isNew = true
  return result
}
async function run() {
  if (!process.argv[2]) throw Error('npm run import-pack -- "D:\\Decks\\MyPack"')
  const path = resolve(process.argv[2])
  const folder = statSync(path).isDirectory() ? path : dirname(path)
  const { pack, entries } = await prepareDeck(folder)
  const index = 'server/custom.json'
  const catalog = JSON.parse(readFileSync(index, 'utf8'))
  if (catalog.packs.some((p) => p.id === pack.id)) {
    console.log('มีสำรับนี้อยู่แล้ว', pack.name)
    return
  }
  if (catalog.packs.some((p) => p.name === pack.name))
    throw Error('ชื่อสำรับซ้ำ กรุณาเปลี่ยนชื่อสำรับใน pack.json')
  for (const { key, name, en, bytes } of entries) {
    const dest = join('public/cards', key + '.webp')
    if (!existsSync(dest)) writeFileSync(dest, bytes, { flag: 'wx' })
    catalog.cards[key] = { name, en, pack: pack.id }
  }
  if (process.argv.includes('--new')) pack.isNew = true
  catalog.packs.push(pack)
  const tmp = index + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(catalog), { flag: 'wx' })
  renameSync(tmp, index)
  console.log(
    'เพิ่มสำรับ',
    pack.name,
    entries.length,
    'ใบแล้ว เก็บ server/custom.json และไฟล์ใหม่ใน public/cards เข้าด้วยกัน',
  )
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  run().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
