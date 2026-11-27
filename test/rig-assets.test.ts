import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { knightDoc } from '../src/core/rig/samples.ts'
import type { Motion } from '../src/shared/rig.ts'
import { listMotions, listTemplates, loadTemplate, mergeExportedMotion } from '../src/tools/rig-assets.ts'
import { tempDir } from './helpers.ts'

let t: ReturnType<typeof tempDir> | undefined
afterEach(() => t?.cleanup())

describe('templates', () => {
  it('lists humanoid-side', () => expect(listTemplates().map((x) => x.id)).toContain('humanoid-side'))

  it('parent and farSideOf name existing parts, ids are unique', () => {
    const tpl = loadTemplate('humanoid-side')
    const ids = tpl.parts.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const p of tpl.parts) {
      if (p.parent) expect(ids).toContain(p.parent)
      if (p.farSideOf) expect(ids).toContain(p.farSideOf)
    }
    expect(tpl.sockets).toEqual({ grip: 'arm_f_lower:hand', tip: 'weapon:top' })
  })

  it('loadTemplate rejects an unknown id with NOT_FOUND', () =>
    expect(() => loadTemplate('nope')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' })))
})

describe('motions', () => {
  it('names the bad file when a project motion does not parse', () => {
    t = tempDir()
    writeFileSync(join(t.dir, 'bad.json'), '{"schema":1}')
    expect(() => listMotions('humanoid-side', [t!.dir])).toThrow(/bad\.json/)
  })

  it('marks project motions with source project', () => {
    t = tempDir()
    const m = {
      schema: 1,
      id: 'wave',
      template: 'humanoid-side',
      name: 'Wave',
      description: '',
      loop: true,
      fps: 8,
      length: 4,
      keys: [{ f: 0, rot: {} }],
    }
    writeFileSync(join(t.dir, 'wave.json'), JSON.stringify(m))
    const found = listMotions('humanoid-side', [t.dir]).find((x) => x.motion.id === 'wave')
    expect(found?.source).toBe('project')
  })

  const existing: Motion = {
    schema: 1,
    id: 'run',
    template: 'humanoid-side',
    name: 'Run',
    description: 'Run in place',
    loop: true,
    fps: 12,
    length: 8,
    params: { speed: [0.7, 1.5], amplitude: [0.5, 1.2] },
    keys: [{ f: 0, rot: { torso: 10 } }],
    rootMotion: { dx: 3 },
    reviewed: '2026-11-27',
  }
  const exported = {
    fps: 10,
    length: 6,
    keys: [
      { f: 0, rot: { torso: 5 } },
      { f: 3, rot: { torso: -5 } },
    ],
  }

  it('merge keeps the description fields, takes timing and keys, drops reviewed', () => {
    const m = mergeExportedMotion(existing, exported, 'run', 'humanoid-side')
    expect(m).toMatchObject({
      name: 'Run',
      description: 'Run in place',
      loop: true,
      params: existing.params,
      rootMotion: { dx: 3 },
      fps: 10,
      length: 6,
      keys: exported.keys,
    })
    expect(m.reviewed).toBeUndefined()
  })

  it('merge without an existing motion uses the id as name', () => {
    const m = mergeExportedMotion(undefined, exported, 'hop', 'humanoid-side')
    expect(m).toMatchObject({
      id: 'hop',
      template: 'humanoid-side',
      name: 'hop',
      description: '',
      loop: false,
    })
  })
})

describe('knightDoc', () => {
  it('is 48×48 with 11 layers named after the template parts', () => {
    const d = knightDoc()
    expect([d.width, d.height]).toEqual([48, 48])
    const names = d.layers.map((l) => l.name).sort()
    expect(names).toEqual(
      loadTemplate('humanoid-side')
        .parts.map((p) => p.id)
        .sort(),
    )
  })

  it('stacks layers bottom→top by template order', () => {
    const order = new Map(loadTemplate('humanoid-side').parts.map((p) => [p.id, p.order]))
    const orders = knightDoc().layers.map((l) => order.get(l.name)!)
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
  })
})
