import type { Motion, RigJobAction, RigTemplate } from '../../shared/rig.ts'

type Key = RigJobAction['keys'][number]

/** Motion + speed/amplitude → the action Blender keys. Angles stay sparse: only listed parts are keyed. */
export function resolveMotion(
  m: Motion,
  o: { name: string; speed?: number; amplitude?: number; parts: string[] },
  template: RigTemplate,
): RigJobAction {
  const speed = o.speed ?? 1
  const amplitude = o.amplitude ?? 1
  const [s0, s1] = m.params.speed
  const [a0, a1] = m.params.amplitude
  if (speed < s0 || speed > s1) throw new Error(`speed ${speed} is outside ${s0}..${s1} for motion "${m.id}"`)
  if (amplitude < a0 || amplitude > a1)
    throw new Error(`amplitude ${amplitude} is outside ${a0}..${a1} for motion "${m.id}"`)
  const known = new Set(template.parts.map((p) => p.id))
  const present = new Set(o.parts)
  const sorted = [...m.keys].sort((a, b) => a.f - b.f)
  for (const k of sorted)
    for (const p of Object.keys(k.rot))
      if (!known.has(p)) throw new Error(`motion "${m.id}" key ${k.f}: unknown part "${p}"`)
  const first = sorted[0]
  const unlisted = o.parts.filter((p) => !(p in first.rot))
  if (first.f !== 0 || unlisted.length)
    throw new Error(
      `motion "${m.id}": the first key must be at frame 0 and list every part (missing: ${unlisted.join(', ')})`,
    )

  const length = Math.max(1, Math.round(m.length / speed))
  const byFrame = new Map<number, Key>()
  sorted.forEach((k, i) => {
    const f = Math.min(Math.round(k.f / speed), length - 1)
    const rot: Record<string, number> = {}
    for (const [p, deg] of Object.entries(k.rot)) if (present.has(p)) rot[p] = deg * amplitude
    const bob = k.bob ?? (i === 0 ? 0 : undefined)
    const key: Key = { f, rot }
    if (bob !== undefined) key.bob = Math.round(bob * amplitude)
    // Keys that land on the same frame merge; the later one wins per part.
    const prev = byFrame.get(f)
    byFrame.set(f, prev ? { ...prev, ...key, rot: { ...prev.rot, ...rot } } : key)
  })
  const keys = [...byFrame.values()].sort((a, b) => a.f - b.f)
  if (m.loop) keys.push({ ...structuredClone(keys[0]), f: length })
  return { name: o.name, fps: m.fps, length, loop: m.loop, keys }
}

export function rootMotionPerFrame(m: Motion, length: number): number {
  return (m.rootMotion?.dx ?? 0) / length
}
