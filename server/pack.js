import { createHash } from 'node:crypto'
import sharp from 'sharp'

const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 20)
const clean = (value) =>
  typeof value === 'string'
    ? value
        .normalize('NFC')
        .trim()
        .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ')
    : ''
function label(text, lang) {
  const name =
    typeof text === 'string'
      ? clean(text)
      : [text?.th, text?.['th-TH'], text?.en, text?.[lang], ...Object.values(text || {})]
          .map(clean)
          .find(Boolean)
  if (!name || Array.from(name).length > 60) throw Error('ชื่อสำรับและชื่อการ์ดต้องมี 1–60 ตัวอักษร')
  return name
}

// Both importers decode and re-encode only the images referenced in pack.json.
export async function convertPack(source, readImage) {
  const name = label(source?.title, source?.language)
  if (!Array.isArray(source.items) || source.items.length < 24 || source.items.length > 60)
    throw Error('ต้องมีการ์ด 24–60 ใบ')
  const names = new Set()
  const entries = []
  for (const item of source.items) {
    const title = label(item?.name, source.language)
    const lower = title.toLowerCase()
    if (names.has(lower)) throw Error('ชื่อการ์ดซ้ำ ' + title)
    names.add(lower)
    const data = await readImage(item.image)
    if (!(
      (data.toString('ascii', 1, 4) === 'PNG' && data[0] === 137) ||
      (data[0] === 255 && data[1] === 216 && data[2] === 255) ||
      (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP')
    ))
      throw Error('ใช้รูป PNG, JPG หรือ WebP เท่านั้น')
    const image = sharp(data, { limitInputPixels: 16777216, failOn: 'warning' })
    const meta = await image.metadata()
    if (!['png', 'jpeg', 'webp'].includes(meta.format) || meta.pages > 1)
      throw Error('ใช้ภาพนิ่ง PNG, JPG หรือ WebP เท่านั้น')
    const bytes = await image
      .rotate()
      .resize(224, 224, { fit: 'contain', background: '#fff5d9' })
      .webp({ quality: 86 })
      .toBuffer()
    const en = clean(item.name?.en).slice(0, 120)
    const key = 'c' + hash(JSON.stringify([name, title, en, hash(bytes)]))
    entries.push({ key, name: title, en, bytes })
  }
  const id = 'custom-' + hash(JSON.stringify([name, entries.map((c) => c.key)]))
  return { pack: { id, name, keys: entries.map((c) => c.key) }, entries }
}
