import type { PixelDoc } from '../../shared/types.ts'
import { celKey } from '../codec.ts'
import { createDoc } from '../doc.ts'

// The knight from the Blender spike (docs/superpowers/specs/2026-11-26-blender-spike/knight_rig.py),
// assembled at rest into a parts art: one layer per humanoid-side part, hip at (24, 26).

const HEX: Record<string, string> = {
  k: '#1a1c2c',
  v: '#29366f',
  w: '#f4f4f4',
  l: '#94b0c2',
  m: '#566c86',
  d: '#333c57',
  r: '#b13e53',
  R: '#5d275d',
  g: '#ffcd75',
  o: '#ef7d57',
  b: '#5d275d',
}
/** Far-side limbs are one shade darker. */
const DARKER: Record<string, string> = { w: 'l', l: 'm', m: 'd', r: 'R', g: 'o' }

const ART: Record<string, string[]> = {
  head: [
    '....rrr.....',
    '...rRRrr....',
    '...kkkkkk...',
    '..kllwwllk..',
    '.klllwlllk..',
    '.kllllllllk.',
    '.klllkkkkkk.',
    '.klllkvvvvk.',
    '.kmlllkkkkk.',
    '.kmmllllllk.',
    '..kmmmmmmk..',
    '...kkkkkk...',
  ],
  torso: [
    '..kkkkkk..',
    '.kllwlllk.',
    'kllwllllmk',
    'klwlllllmk',
    'kllllllmmk',
    'kRrrrrrrRk',
    'kRrrgrrrRk',
    'kRrrrrrrRk',
    'kkkkkkkkkk',
    'kdddgddddk',
    'kRrrrrrrRk',
    '.kkkkkkkk.',
  ],
  uarm: ['.kkk.', 'kwllk', 'kllmk', 'kllmk', 'kllmk', 'kllmk', '.kkk.'],
  farm: ['.kkk.', 'klllk', 'kllmk', 'kllmk', 'kmmdk', 'kkkkk', 'kllmk', '.kkk.'],
  thigh: ['.kkkk.', 'kllllk', 'kwllmk', 'kllllk', 'kllmmk', 'kllmmk', 'kllmmk', '.kkkk.'],
  shin: [
    '.kkkk...',
    'kllllk..',
    'kllmmk..',
    'kllmmk..',
    'kwllmk..',
    'kllmmk..',
    'kllmmkk.',
    'klllllmk',
    'kddddddk',
    '.kkkkkk.',
  ],
  sword: [
    '..kk..',
    ...Array<string>(11).fill('.kwlk.'),
    'kggggk',
    '.kbbk.',
    '.kbbk.',
    '.kbbk.',
    '.kggk.',
    '..kk..',
  ],
}

/** Expected joints in doc coords (also what computeJoints must find). */
export const KNIGHT_JOINTS: Record<string, [number, number]> = {
  torso: [24, 26],
  head: [25, 18],
  arm_f_upper: [25, 20],
  arm_f_lower: [25, 25],
  weapon: [25, 30],
  arm_b_upper: [22, 20],
  arm_b_lower: [22, 25],
  leg_f_upper: [25, 26],
  leg_f_lower: [25, 32],
  leg_b_upper: [23, 26],
  leg_b_lower: [23, 32],
}

/** part, art, pivot (px, py) inside the image, draw order, far side. */
const PARTS: [string, string, [number, number], number, boolean][] = [
  ['torso', 'torso', [5, 9], 7, false],
  ['head', 'head', [6, 12], 8, false],
  ['arm_f_upper', 'uarm', [2, 1], 11, false],
  ['arm_f_lower', 'farm', [2, 1], 10, false],
  ['weapon', 'sword', [3, 15], 9, false],
  ['arm_b_upper', 'uarm', [2, 1], 2, true],
  ['arm_b_lower', 'farm', [2, 1], 1, true],
  ['leg_f_upper', 'thigh', [3, 1], 6, false],
  ['leg_f_lower', 'shin', [3, 1], 5, false],
  ['leg_b_upper', 'thigh', [3, 1], 4, true],
  ['leg_b_lower', 'shin', [3, 1], 3, true],
]

export function knightDoc(): PixelDoc {
  const keys = Object.keys(HEX)
  const doc = createDoc({ width: 48, height: 48, purpose: 'game', palette: keys.map((k) => HEX[k]) })
  const index = (ch: string) => doc.palette.indexOf(`${HEX[ch]}ff`)
  const frame = doc.frames[0].id
  const sorted = [...PARTS].sort((a, b) => a[3] - b[3])
  doc.layers = sorted.map(([id]) => ({ id: `l-${id}`, name: id, visible: true, opacity: 255, locked: false }))
  doc.cels = {}
  for (const [id, art, [px, py], , far] of sorted) {
    const cel = new Uint8Array(48 * 48)
    const [jx, jy] = KNIGHT_JOINTS[id]
    const x0 = jx - px
    const y0 = jy - py
    ART[art].forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const ch = far ? (DARKER[row[x]] ?? row[x]) : row[x]
        if (ch !== '.') cel[(y0 + y) * 48 + x0 + x] = index(ch)
      }
    })
    doc.cels[celKey(`l-${id}`, frame)] = cel
  }
  return doc
}
