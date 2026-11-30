import { describe, expect, it } from 'vitest'
import { celKey } from '../src/core/codec.ts'
import { buildMannequin } from '../src/core/rig/mannequin.ts'
import { prepareRig } from '../src/core/rig/parts.ts'
import { loadTemplate } from '../src/tools/rig-assets.ts'

const T = loadTemplate('humanoid-side')

describe.each([32, 48, 64])('mannequin %i', (height) => {
  const doc = buildMannequin(T, height)
  const cel = (name: string) =>
    doc.cels[celKey(doc.layers.find((l) => l.name === name)!.id, doc.frames[0].id)]

  it('has one layer per non-optional part, ordered by order', () => {
    const want = T.parts
      .filter((p) => !p.optional)
      .sort((a, b) => a.order - b.order)
      .map((p) => p.id)
    expect(doc.layers.map((l) => l.name)).toEqual(want)
  })

  it('fills every layer', () => {
    for (const l of doc.layers) expect(cel(l.name).some((v) => v > 0)).toBe(true)
  })

  it(`stands ${height} px tall (±1)`, () => {
    let top = doc.height
    let bottom = -1
    for (const l of doc.layers)
      cel(l.name).forEach((v, i) => {
        if (!v) return
        const y = Math.floor(i / doc.width)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      })
    expect(Math.abs(bottom - top + 1 - height)).toBeLessThanOrEqual(1)
  })

  it('prepares without warnings about parts or the canvas', () => {
    const r = prepareRig(doc, T)
    expect(r.warnings.filter((w) => /layers|256|share/.test(w))).toEqual([])
  })

  it('puts every joint within 1 px of its parent', () => {
    const r = prepareRig(doc, T)
    const [ox, oy] = r.offset
    for (const p of r.parts) {
      const parent = p.parent ?? (p.id === 'torso' ? null : 'torso')
      if (!parent) continue
      const [jx, jy] = r.joints[p.id]
      const c = cel(parent)
      let near = false
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = jx - ox + dx
          const y = jy - oy + dy
          if (x >= 0 && y >= 0 && x < doc.width && y < doc.height && c[y * doc.width + x]) near = true
        }
      expect(near, `${p.id} joint near ${parent}`).toBe(true)
    }
  })

  it('uses the mannequin palette', () => {
    const m = T.mannequin!.palette
    const want = [m.outline, ...m.skin, ...m.cloth, ...m.metal].map((h) => `${h}ff`)
    expect(doc.palette).toHaveLength(8)
    expect(doc.palette.slice(1).sort()).toEqual(want.sort())
  })
})

it('rejects a height the template does not offer', () =>
  expect(() => buildMannequin(T, 40)).toThrow(/height/))
