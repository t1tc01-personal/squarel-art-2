import { describe, expect, it } from 'vitest'
import { celKey } from '../src/core/codec.ts'
import { createDoc } from '../src/core/doc.ts'
import {
  computeJoints,
  deriveFarSide,
  detectOutline,
  extractParts,
  fitCanvas,
  normalizePartName,
  type PartImage,
  peelOutline,
  prepareRig,
} from '../src/core/rig/parts.ts'
import { KNIGHT_JOINTS, knightDoc } from '../src/core/rig/samples.ts'
import { TemplateSchema } from '../src/shared/rig.ts'
import type { PixelDoc } from '../src/shared/types.ts'
import { loadTemplate } from '../src/tools/rig-assets.ts'

const T = loadTemplate('humanoid-side')

function without(doc: PixelDoc, pred: (name: string) => boolean): PixelDoc {
  const gone = doc.layers.filter((l) => pred(l.name)).map((l) => l.id)
  doc.layers = doc.layers.filter((l) => !gone.includes(l.id))
  for (const k of Object.keys(doc.cels)) if (gone.some((id) => k.startsWith(`${id}:`))) delete doc.cels[k]
  return doc
}
const cel = (doc: PixelDoc, name: string) =>
  doc.cels[celKey(doc.layers.find((l) => l.name === name)!.id, doc.frames[0].id)]
const colorAt = (doc: PixelDoc, name: string, x: number, y: number) =>
  doc.palette[cel(doc, name)[y * doc.width + x]]

describe('extractParts', () => {
  it('normalizes layer names', () => {
    expect(normalizePartName(' Arm F-Upper ')).toBe('arm_f_upper')
    const d = knightDoc()
    d.layers.find((l) => l.name === 'arm_f_upper')!.name = 'Arm F Upper'
    d.layers.find((l) => l.name === 'head')!.name = 'head '
    expect(extractParts(d, T).parts.map((p) => p.id)).toContain('arm_f_upper')
  })

  it('lists expected names when torso is missing', () =>
    expect(() =>
      extractParts(
        without(knightDoc(), (n) => n === 'torso'),
        T,
      ),
    ).toThrow(/needs layers: torso; got: /))

  it('rejects an empty required layer', () => {
    const d = knightDoc()
    cel(d, 'head').fill(0)
    expect(() => extractParts(d, T)).toThrow(/needs layers: head/)
  })

  it('allows the optional weapon and far-side parts to be missing', () => {
    const d = without(knightDoc(), (n) => n === 'weapon' || n.includes('_b_'))
    expect(extractParts(d, T).parts).toHaveLength(6)
  })

  it('treats semi-transparent palette entries as solid or empty and warns once', () => {
    const d = knightDoc()
    d.palette.push('#ff000040', '#00ff00c0')
    const c = cel(d, 'torso')
    c[0] = d.palette.length - 2 // alpha 0x40: empty
    c[1] = d.palette.length - 1 // alpha 0xc0: solid
    c[2] = d.palette.length - 1
    const r = extractParts(d, T)
    const torso = r.parts.find((p) => p.id === 'torso')!
    expect(torso.y).toBe(0) // pixel at (1, 0) counts
    expect(torso.x).toBe(1)
    expect(r.warnings.filter((w) => w.includes('semi-transparent'))).toHaveLength(1)
  })
})

describe('joints and canvas', () => {
  const parts = extractParts(knightDoc(), T).parts
  const joints = computeJoints(parts, T)

  it('knight joints match the spike', () => expect(joints).toEqual(KNIGHT_JOINTS))

  it('knight canvas is 72 with hip centred', () =>
    expect(fitCanvas(parts, joints, T)).toMatchObject({ canvas: 72, offset: [12, 10], pivot: [36, 51] }))

  it('clamps a 300 px tall character to 256 and warns', () => {
    const tall = parts.map((p) => (p.id === 'leg_f_lower' ? { ...p, h: p.h + 300 } : p))
    const tallParts: PartImage[] = tall.map((p) => {
      if (p.id !== 'leg_f_lower') return p
      const px = new Uint8Array(p.w * p.h).fill(1)
      return { ...p, px }
    })
    const r = fitCanvas(tallParts, joints, T)
    expect(r.canvas).toBe(256)
    expect(r.warnings.join()).toMatch(/larger than 256/)
  })
})

describe('outline', () => {
  const d = knightDoc()
  const parts = extractParts(d, T).parts
  const k = d.palette.indexOf('#1a1c2cff')

  it('torso outline is #1a1c2c', () => expect(detectOutline(parts.find((p) => p.id === 'torso')!)).toBe(k))

  it('a part whose edge is 50% outline has none', () => {
    // 2×2 block: two outline pixels, two of another color, all on the edge.
    const p: PartImage = { id: 'x', x: 0, y: 0, w: 2, h: 2, px: Uint8Array.from([k, k, 3, 3]) }
    expect(detectOutline(p)).toBeNull()
  })

  it('a one-color part has no outline', () => {
    const p: PartImage = { id: 'x', x: 0, y: 0, w: 3, h: 3, px: new Uint8Array(9).fill(k) }
    expect(detectOutline(p)).toBeNull()
  })

  it('a part only 1–2 px thick has no outline: peeling it would erase it (a shadow, a tail tip)', () => {
    const shadow: PartImage = { id: 'shadow', x: 0, y: 0, w: 17, h: 2, px: new Uint8Array(34).fill(k) }
    expect(detectOutline(shadow)).toBeNull()
  })

  it('peel keeps the helmet visor slit', () => {
    const head = parts.find((p) => p.id === 'head')!
    const peeled = peelOutline(head, k)
    // head art row 6 ".klllkkkkkk." — the inner k at column 5 is not on the edge.
    const row = 6 - (head.y - (18 - 12))
    const col = 5 - (head.x - (25 - 6))
    expect(peeled[row * head.w + col]).toBe(k)
    expect(peeled[row * head.w + col - 4]).toBe(0) // the outer k at column 1 is peeled
  })
})

describe('deriveFarSide', () => {
  it('derives far-side limbs: #94b0c2 → #566c86, #f4f4f4 → #94b0c2', () => {
    const d = without(knightDoc(), (n) => n.includes('_b_'))
    const r = deriveFarSide(d, T, 256)
    expect(r.layers.sort()).toEqual(['arm_b_lower', 'arm_b_upper', 'leg_b_lower', 'leg_b_upper'])
    expect(r.added).toEqual([])
    // uarm art row 1 "kwllk": (1,1) is w, (2,1) is l. Front upper arm top-left is (23, 19).
    expect(colorAt(d, 'arm_b_upper', 24, 20)).toBe('#94b0c2ff')
    expect(colorAt(d, 'arm_b_upper', 25, 20)).toBe('#566c86ff')
    expect(colorAt(d, 'arm_b_upper', 23, 20)).toBe('#1a1c2cff') // the outline stays
  })

  it('adds a darker color when none exists and the palette has room; warns when full', () => {
    const mk = () => {
      // 3×3 checkerboard of two equally light reds: no outline (each covers half the edge), no darker color.
      const d = createDoc({ width: 8, height: 8, purpose: 'game', palette: ['#ff0000', '#ff0400'] })
      d.layers[0].name = 'arm_f_upper'
      const c = d.cels[celKey(d.layers[0].id, d.frames[0].id)]
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) c[(y + 1) * 8 + x + 1] = (x + y) % 2 ? 2 : 1
      return d
    }
    const roomy = mk()
    const r = deriveFarSide(roomy, T, 256)
    expect(r.added).toHaveLength(1) // the second red reuses the shade added for the first
    expect(roomy.palette).toHaveLength(4)

    const full = mk()
    const r2 = deriveFarSide(full, T, 3)
    expect(r2.added).toEqual([])
    expect(r2.warnings.join()).toMatch(/palette/)
    expect(colorAt(full, 'arm_b_upper', 1, 1)).toBe('#ff0000ff')
  })
})

describe('prepareRig', () => {
  it('builds the knight in canvas coords with distinct id colors', () => {
    const r = prepareRig(knightDoc(), T)
    expect(r.canvas).toBe(72)
    expect(r.joints.torso).toEqual([36, 36])
    expect(r.root).toEqual([36, 36])
    expect(r.parts).toHaveLength(11)
    for (const a of r.parts)
      for (const b of r.parts)
        if (a !== b)
          expect(Math.hypot(...a.idColor.map((v, i) => v - b.idColor[i]))).toBeGreaterThanOrEqual(60)
    expect(r.sockets.map((s) => s.name).sort()).toEqual(['grip', 'tip'])
    expect(r.sockets.find((s) => s.name === 'grip')!.at).toEqual([37, 40]) // parentHand of arm_f_lower + offset
  })

  it('warns when overlapping parts share their main color', () => {
    const d = knightDoc()
    expect(prepareRig(d, T).warnings.filter((w) => w.includes('share'))).toEqual([])
    // Repaint the front upper arm all #94b0c2, outline included: nothing separates it from the torso.
    const arm = cel(d, 'arm_f_upper')
    const l = d.palette.indexOf('#94b0c2ff')
    arm.forEach((v, i) => {
      if (v) arm[i] = l
    })
    expect(prepareRig(d, T).warnings).toContain(
      'torso and arm_f_upper share #94b0c2: hard to tell apart where they overlap',
    )
  })

  it('a creature skeleton: its own root, feet that set the pivot, AI joints, a static shadow', () => {
    // 32×32: body 10..21 × 8..19, wing above it, one foot under it, a shadow lower still.
    const d = createDoc({ width: 32, height: 32, purpose: 'game' })
    d.palette.push('#aa0000ff', '#1a1c2cff', '#333333ff')
    const [red, , grey] = [d.palette.length - 3, d.palette.length - 2, d.palette.length - 1]
    const paint = (name: string, x0: number, y0: number, x1: number, y1: number, v: number) => {
      const id = `l-${name}`
      d.layers.push({ id, name, visible: true, opacity: 255, locked: false })
      const c = new Uint8Array(32 * 32)
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c[y * 32 + x] = v
      d.cels[celKey(id, d.frames[0].id)] = c
    }
    d.layers = []
    d.cels = {}
    paint('body', 10, 8, 21, 19, red)
    paint('wing', 14, 2, 25, 7, red)
    paint('foot', 12, 20, 15, 25, red)
    paint('shadow', 8, 28, 24, 29, grey)
    const tpl = TemplateSchema.parse({
      schema: 1,
      id: 'blob',
      name: 'Blob',
      root: 'body',
      ground: ['foot'],
      parts: [
        { id: 'body', parent: null, joint: 'hip', order: 5 },
        { id: 'wing', parent: 'body', joint: 'bottom', order: 6 },
        { id: 'foot', parent: null, joint: 'top', order: 4 },
        { id: 'shadow', parent: null, joint: 'bottom', order: 1, static: true },
      ],
    })
    const r = prepareRig(d, tpl, undefined, { wing: [15, 7] })
    expect(r.root).toEqual(r.joints.body)
    expect(r.joints.body).toEqual([r.canvas / 2, r.canvas / 2])
    expect(r.joints.wing).toEqual([15 + r.offset[0], 7 + r.offset[1]])
    expect(r.pivot[1]).toBe(26 + r.offset[1]) // bottom of the foot, not of the shadow
    expect(r.parts.find((p) => p.id === 'shadow')?.static).toBe(true)
    expect(r.parts.find((p) => p.id === 'wing')?.static).toBe(false)
  })

  it('templates: mannequin and sockets are optional, root defaults to torso, a root must exist', () => {
    expect(T.root).toBeUndefined()
    const bare = {
      schema: 1,
      id: 'x',
      name: 'X',
      parts: [{ id: 'core', parent: null, joint: 'hip', order: 1 }],
    }
    expect(TemplateSchema.parse({ ...bare, root: 'core' }).sockets).toEqual({})
    expect(() => TemplateSchema.parse({ ...bare, root: 'nope' })).toThrow(/root/)
    expect(() => TemplateSchema.parse({ ...bare, root: 'core', ground: ['nope'] })).toThrow(/ground/)
  })

  it('keeps given joints for existing parts and computes new ones', () => {
    const d = without(knightDoc(), (n) => n === 'weapon')
    const first = prepareRig(d, T)
    const keepJoints = { ...first.joints, torso: [30, 30] as [number, number] }
    const again = prepareRig(knightDoc(), T, {
      offset: first.offset,
      canvas: first.canvas,
      joints: keepJoints,
    })
    expect(again.joints.torso).toEqual([30, 30])
    expect(again.joints.weapon).toEqual([25 + first.offset[0], 30 + first.offset[1]])
    expect(again.canvas).toBe(first.canvas)
  })
})
