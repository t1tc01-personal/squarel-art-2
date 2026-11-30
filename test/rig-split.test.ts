import { describe, expect, it } from 'vitest'
import { celKey } from '../src/core/codec.ts'
import { CREATURE_TEMPLATE, creatureDoc } from '../src/core/rig/samples.ts'
import { splitParts } from '../src/core/rig/split.ts'
import { TemplateSchema } from '../src/shared/rig.ts'
import type { PixelDoc } from '../src/shared/types.ts'

const tpl = TemplateSchema.parse(CREATURE_TEMPLATE)

/** creatureDoc() flattened into one layer, like a picture an AI drew in one piece. */
function onePiece(): PixelDoc {
  const d = creatureDoc()
  const flat = new Uint8Array(32 * 32)
  for (const l of d.layers) {
    const cel = d.cels[celKey(l.id, d.frames[0].id)]
    cel.forEach((v, i) => {
      if (v) flat[i] = v
    })
  }
  d.layers = [{ id: 'l1', name: 'Layer 1', visible: true, opacity: 255, locked: false }]
  d.cels = { [celKey('l1', d.frames[0].id)]: flat }
  return d
}
const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]
const PARTS = [
  { id: 'wing', polygon: rect(14, 2, 26, 8), joint: [15, 7] as [number, number] },
  { id: 'foot', polygon: rect(12, 20, 16, 26), joint: [13, 21] as [number, number] },
  { id: 'body', polygon: rect(10, 8, 22, 20), joint: [16, 16] as [number, number] },
  { id: 'shadow', polygon: rect(8, 28, 25, 30), joint: [16, 29] as [number, number] },
]
const layer = (d: PixelDoc, name: string) => {
  const l = d.layers.find((x) => x.name === name)
  if (!l) throw new Error(`no layer ${name}`)
  return d.cels[celKey(l.id, d.frames[0].id)]
}
const count = (c: Uint8Array) => c.reduce((n, v) => n + (v ? 1 : 0), 0)

describe('splitParts', () => {
  it('puts every pixel in the first polygon that holds it, one layer per part, back to front', () => {
    const r = splitParts(onePiece(), tpl, PARTS, { overlap: 0 })
    expect(r.doc.layers.map((l) => l.name)).toEqual(['shadow', 'foot', 'body', 'wing'])
    expect(r.counts).toEqual({ wing: 12 * 6, foot: 4 * 6, body: 12 * 12, shadow: 17 * 2 })
    expect(r.unowned).toBe(0)
    expect(count(layer(r.doc, 'body'))).toBe(144)
  })

  it('gives a pixel no polygon holds to the nearest part', () => {
    // The body polygon misses its left column, which touches no other part.
    const small = PARTS.map((p) => (p.id === 'body' ? { ...p, polygon: rect(11, 8, 22, 20) } : p))
    const r = splitParts(onePiece(), tpl, small, { overlap: 0 })
    expect(r.unowned).toBe(12)
    expect(r.counts.body).toBe(144)
  })

  it('no pixel is ever lost: diagonal strokes and lone specks go to the nearest part', () => {
    const d = onePiece()
    const cel = d.cels[celKey('l1', d.frames[0].id)]
    cel[1 * 32 + 30] = 2 // a speck far from everything
    cel[20 * 32 + 22] = 2 // touches the body only by a corner
    const opaque = cel.reduce((n, v) => n + (v ? 1 : 0), 0)
    const r = splitParts(d, tpl, PARTS, { overlap: 0 })
    expect(Object.values(r.counts).reduce((a, b) => a + b, 0)).toBe(opaque)
    expect(r.unowned).toBe(2)
  })

  it('overlap: the parent also keeps the child pixels around the joint, so turning opens no hole', () => {
    const r = splitParts(onePiece(), tpl, PARTS, { overlap: 2 })
    const body = layer(r.doc, 'body')
    expect(body[7 * 32 + 15]).not.toBe(0) // wing pixel at the wing joint
    expect(body[3 * 32 + 15]).toBe(0) // far from it
    expect(layer(r.doc, 'shadow')[29 * 32 + 16]).not.toBe(0)
    // Static parts give and take nothing.
    expect(count(layer(r.doc, 'shadow'))).toBe(34)
  })

  it('refuses unknown or missing parts and parts that get no pixel', () => {
    expect(() =>
      splitParts(onePiece(), tpl, [...PARTS, { id: 'tail', polygon: rect(0, 0, 2, 2), joint: [1, 1] }]),
    ).toThrow(/"tail" is not a part of blob/)
    expect(() => splitParts(onePiece(), tpl, PARTS.slice(1))).toThrow(/missing parts: wing/)
    const empty = PARTS.map((p) => (p.id === 'wing' ? { ...p, polygon: rect(0, 0, 2, 2) } : p))
    expect(() => splitParts(onePiece(), tpl, empty, { overlap: 0 })).toThrow(/wing got no pixel/)
  })
})
