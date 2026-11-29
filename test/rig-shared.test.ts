import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDoc, validateDoc } from '../src/core/index.ts'
import { MotionSchema, RigSpecSchema, TemplateSchema } from '../src/shared/rig.ts'
import { loadTemplate, RIG_ASSETS } from '../src/tools/rig-assets.ts'

const base = {
  schema: 1,
  id: 'run',
  template: 'humanoid-side',
  name: 'Run',
  description: 'Run in place',
  loop: true,
  fps: 12,
  length: 8,
  keys: [{ f: 0, rot: { torso: 10 } }],
}

const spec = {
  schema: 1,
  template: 'humanoid-side',
  parts: 'knight',
  sprites: 'knight-sprites',
  canvas: 72,
  offset: [12, 10],
  pivot: [36, 51],
  joints: { torso: [36, 36] },
  outline: { torso: '#000000ff' },
  animations: [{ name: 'run', motion: 'run' }],
  partsVersion: 'v1',
}

describe('rig schemas', () => {
  it('motion fills param defaults', () =>
    expect(MotionSchema.parse(base).params).toEqual({ speed: [0.5, 2], amplitude: [0.5, 1.5] }))
  it('motion rejects a key at or past length', () =>
    expect(() => MotionSchema.parse({ ...base, keys: [{ f: 8, rot: {} }] })).toThrow())
  it('rig spec accepts canvas 72 and fills animation defaults', () => {
    const s = RigSpecSchema.parse(spec)
    expect(s.animations[0]).toEqual({ name: 'run', motion: 'run', speed: 1, amplitude: 1, edited: false })
  })
  it('rig spec rejects canvas 70 and 264', () => {
    expect(() => RigSpecSchema.parse({ ...spec, canvas: 70 })).toThrow()
    expect(() => RigSpecSchema.parse({ ...spec, canvas: 264 })).toThrow()
  })
})

describe('meta.rig', () => {
  it('validateDoc accepts meta.rig with pivot [36, 51]', () => {
    const d = createDoc({ width: 8, height: 8, purpose: 'game' })
    d.meta.rig = { parts: 'knight', pivot: [36, 51], sockets: { grip: { 'r-run-0': [1, 2] } } }
    expect(() => validateDoc(d)).not.toThrow()
  })
  it('validateDoc rejects meta.rig.pivot of length 1', () => {
    const d = createDoc({ width: 8, height: 8, purpose: 'game' })
    d.meta.rig = { parts: 'knight', pivot: [36] as unknown as [number, number] }
    expect(() => validateDoc(d)).toThrow(/meta\.rig/)
  })
  it('validateDoc rejects a non-pair rootMotion value', () => {
    const d = createDoc({ width: 8, height: 8, purpose: 'game' })
    d.meta.rig = {
      parts: 'knight',
      pivot: [1, 2],
      rootMotion: { 'r-run-0': [1] as unknown as [number, number] },
    }
    expect(() => validateDoc(d)).toThrow(/meta\.rig/)
  })
})

describe('joint limits and the generated stamp', () => {
  const humanoidJson = JSON.parse(
    readFileSync(join(RIG_ASSETS, 'templates', 'humanoid-side', 'template.json'), 'utf8'),
  )
  it('loads joint limits from the humanoid template', () => {
    const t = loadTemplate('humanoid-side')
    expect(t.limits?.leg_f_lower).toEqual([-5, 150])
    expect(t.limits?.arm_f_upper).toEqual([-230, 130])
    expect(t.limits?.weapon).toBeUndefined()
  })
  it('keeps the generated stamp on a motion', () => {
    const m = MotionSchema.parse({
      ...base,
      generated: { by: 'ai', prompt: 'vẫy tay', at: '2026-11-30T00:00:00.000Z' },
    })
    expect(m.generated?.prompt).toBe('vẫy tay')
  })
  it('rejects a limit whose min is above its max', () => {
    expect(TemplateSchema.safeParse({ ...humanoidJson, limits: { head: [10, -10] } }).success).toBe(false)
  })
})
