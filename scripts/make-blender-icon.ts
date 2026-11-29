// Draws integrations/blender/icon.png: Squarel's own 16 px pixel cube for Blender (not Blender's logo).
// Usage: node scripts/make-blender-icon.ts
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePng } from '../src/core/png.ts'

const ROWS = [
  '................',
  '.......##.......',
  '.....##TT##.....',
  '...##TTTTTT##...',
  '.##TTTTTTTTTT##.',
  '.#LLTTTTTTTTRR#.',
  '.#LLLLTTTTRRRR#.',
  '.#LLLLLLRRRRRR#.',
  '.#LLLLLLRRRRRR#.',
  '.#LLLLLLRRRRRR#.',
  '.#LLLLLLRRRRRR#.',
  '.#LLLLLLRRRRRR#.',
  '.##LLLLLRRRRR##.',
  '...##LLLRRR##...',
  '.....##LR##.....',
  '.......##.......',
]
const COLORS: Record<string, [number, number, number]> = {
  '#': [0x1a, 0x1c, 0x2c],
  T: [0xff, 0xb3, 0x5c],
  L: [0xf2, 0x8c, 0x28],
  R: [0xb8, 0x5e, 0x14],
}

export function blenderIcon(): Uint8Array {
  const data = new Uint8ClampedArray(16 * 16 * 4)
  ROWS.forEach((row, y) => {
    for (let x = 0; x < 16; x++) {
      const c = COLORS[row[x]]
      if (c) data.set([...c, 255], (y * 16 + x) * 4)
    }
  })
  return encodePng({ data, width: 16, height: 16 })
}

if (process.argv[1]?.endsWith('make-blender-icon.ts')) {
  const out = join(import.meta.dirname, '..', 'integrations', 'blender', 'icon.png')
  writeFileSync(out, blenderIcon())
  console.log(`Wrote ${out}`)
}
