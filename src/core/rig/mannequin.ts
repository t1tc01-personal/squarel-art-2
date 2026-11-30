import type { RigTemplate } from '../../shared/rig.ts'
import type { PixelDoc } from '../../shared/types.ts'
import { celKey } from '../codec.ts'
import { createDoc } from '../doc.ts'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const ceil8 = (n: number) => Math.ceil(n / 8) * 8

/**
 * A grey stand-in parts art: one rounded box per non-optional part, laid out side-on (faces right),
 * feet on the bottom, exactly `height` px from the top of the head to the feet.
 */
export function buildMannequin(template: RigTemplate, height: number, title?: string): PixelDoc {
  const m = template.mannequin
  if (!m)
    throw new Error(
      `rig template "${template.id}" has no mannequin: rig a parts art instead (rig_split makes one from any picture)`,
    )
  if (!m.heights.includes(height))
    throw new Error(`mannequin height must be one of ${m.heights.join(', ')} (got ${height})`)
  const side = ceil8(height * 1.25)
  const pal = m.palette
  const doc = createDoc({
    width: side,
    height: side,
    purpose: 'game',
    palette: [pal.outline, ...pal.skin, ...pal.cloth, ...pal.metal],
    title,
  })
  const index = (hex: string) => doc.palette.indexOf(`${hex.toLowerCase()}ff`)
  const size = (id: string) => {
    const s = m.parts[id]
    if (!s) throw new Error(`template mannequin has no size for part "${id}"`)
    return { w: Math.max(3, Math.round(s.w * height)), h: Math.max(3, Math.round(s.h * height)) }
  }

  const cx = side / 2
  const feet = Math.floor((side - height) / 2) + height // first row below the feet
  const boxes: Record<string, Box> = {}
  const at = (id: string, centerX: number, y: number) => {
    const { w, h } = size(id)
    boxes[id] = { x: Math.round(centerX - w / 2), y, w, h }
  }
  // Legs from the feet up; each upper leg overlaps its lower leg by 2 rows so the knee joint sits inside it.
  const ll = size('leg_f_lower')
  const lu = size('leg_f_upper')
  const lowerY = feet - ll.h
  const upperY = lowerY - lu.h + 2
  at('leg_f_lower', cx + 1, lowerY)
  at('leg_f_upper', cx + 1, upperY)
  at('leg_b_lower', cx - 1, lowerY)
  at('leg_b_upper', cx - 1, upperY)
  // Torso: its hip row (y + round(0.75 h)) is the legs' top joint (upperY + 1).
  const t = size('torso')
  const torsoY = upperY + 1 - Math.round(0.75 * t.h)
  at('torso', cx, torsoY)
  // Head on top, so the whole figure is `height` tall; it overlaps the torso by at least 1 row.
  const hd = size('head')
  at('head', cx + 1, Math.max(feet - height, torsoY - hd.h + 1))
  // Arms hang from the shoulder row.
  const ua = size('arm_f_upper')
  const armY = torsoY + 1
  at('arm_f_upper', cx + 1, armY)
  at('arm_f_lower', cx + 1, armY + ua.h - 2)
  at('arm_b_upper', cx - 2, armY)
  at('arm_b_lower', cx - 2, armY + ua.h - 2)

  const parts = template.parts.filter((p) => !p.optional).sort((a, b) => a.order - b.order)
  const frame = doc.frames[0].id
  doc.layers = parts.map((p) => ({ id: `l-${p.id}`, name: p.id, visible: true, opacity: 255, locked: false }))
  doc.cels = {}
  for (const p of parts) {
    const b = boxes[p.id]
    if (!b) throw new Error(`mannequin layout has no box for part "${p.id}"`)
    const [light, dark] = pal[m.parts[p.id].zone]
    const cel = new Uint8Array(side * side)
    for (let y = 0; y < b.h; y++)
      for (let x = 0; x < b.w; x++) {
        const corner = (x === 0 || x === b.w - 1) && (y === 0 || y === b.h - 1)
        if (corner) continue
        const border = x === 0 || y === 0 || x === b.w - 1 || y === b.h - 1
        const c = border ? pal.outline : x === b.w - 2 ? dark : light
        cel[(b.y + y) * side + b.x + x] = index(c)
      }
    doc.cels[celKey(`l-${p.id}`, frame)] = cel
  }
  return doc
}
