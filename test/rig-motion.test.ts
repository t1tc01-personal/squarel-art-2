import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveMotion, rootMotionPerFrame } from '../src/core/rig/motion.ts'
import { type Motion, MotionSchema } from '../src/shared/rig.ts'
import { loadTemplate } from '../src/tools/rig-assets.ts'

const T = loadTemplate('humanoid-side')
const ALL = T.parts.map((p) => p.id)
const fixture = (id: string): Motion =>
  MotionSchema.parse(
    JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/rig/motions', `${id}.json`), 'utf8')),
  )
const run = fixture('run')
const frames = (a: { keys: { f: number }[] }) => a.keys.map((k) => k.f)

describe('resolveMotion', () => {
  it('run at speed 1 has a closing key equal to the first', () => {
    const a = resolveMotion(run, { name: 'run', parts: ALL }, T)
    expect(a).toMatchObject({ name: 'run', fps: 12, length: 8, loop: true })
    expect(frames(a)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(a.keys[8]).toEqual({ ...a.keys[0], f: 8 })
    expect(a.keys[8].rot).not.toBe(a.keys[0].rot)
  })

  it('speed 2 halves the length', () =>
    expect(resolveMotion(run, { name: 'r', speed: 2, parts: ALL }, T).length).toBe(4))

  it('speed 0.5 doubles the length and spreads the keys', () => {
    const a = resolveMotion(run, { name: 'r', speed: 0.5, parts: ALL }, T)
    expect(a.length).toBe(16)
    expect(a.keys.filter((k) => Object.keys(k.rot).length > 0).map((k) => k.f)).toEqual([0, 4, 8, 12, 16])
  })

  it('amplitude scales angles and bob', () => {
    const a = resolveMotion(run, { name: 'r', amplitude: 1.5, parts: ALL }, T)
    expect(a.keys[0].rot.torso).toBe(15)
    // run key 1 has bob -1; Math.round(-1.5) is -1 in JS (rounds half toward +∞).
    expect(a.keys[1].bob).toBe(-1)
  })

  it('rejects a speed outside params', () =>
    expect(() => resolveMotion(run, { name: 'r', speed: 3, parts: ALL }, T)).toThrow(/speed/))

  it('rejects an amplitude outside params', () =>
    expect(() => resolveMotion(run, { name: 'r', amplitude: 0.1, parts: ALL }, T)).toThrow(/amplitude/))

  it('rejects an unknown part', () => {
    const m = { ...run, keys: [...run.keys, { f: 3, rot: { tail: 5 } }] }
    expect(() => resolveMotion(m, { name: 'r', parts: ALL }, T)).toThrow(/unknown part/)
  })

  it('requires the first key to list every part', () => {
    const { head: _h, ...rot } = run.keys[0].rot
    const m = { ...run, keys: [{ ...run.keys[0], rot }, ...run.keys.slice(1)] }
    expect(() => resolveMotion(m, { name: 'r', parts: ALL }, T)).toThrow(/first key/)
  })

  it('drops weapon keys when the rig has no weapon', () => {
    const a = resolveMotion(run, { name: 'r', parts: ALL.filter((p) => p !== 'weapon') }, T)
    expect(a.keys.every((k) => !('weapon' in k.rot))).toBe(true)
  })

  it('gives the first key bob 0 when it has none', () => {
    const { bob: _b, ...k0 } = run.keys[0]
    const a = resolveMotion({ ...run, keys: [k0, ...run.keys.slice(1)] }, { name: 'r', parts: ALL }, T)
    expect(a.keys[0].bob).toBe(0)
  })

  it('attack does not loop: last key at 9, no closing key', () => {
    const a = resolveMotion(fixture('attack'), { name: 'attack', parts: ALL }, T)
    expect(a.loop).toBe(false)
    expect(frames(a).at(-1)).toBe(9)
  })

  it('keeps every key below length when speed rounds a late key onto it', () => {
    const a = resolveMotion(fixture('attack'), { name: 'a', speed: 2, parts: ALL }, T)
    expect(a.length).toBe(5)
    expect(Math.max(...frames(a))).toBe(4)
  })
})

describe('rootMotionPerFrame', () => {
  it('spreads dx over the frames', () =>
    expect(rootMotionPerFrame({ ...run, rootMotion: { dx: 24 } }, 8)).toBe(3))
  it('is 0 without root motion', () => expect(rootMotionPerFrame(run, 8)).toBe(0))
})
