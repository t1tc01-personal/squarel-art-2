import { describe, expect, it } from 'vitest'
import type { Raster } from '../src/core/preview.ts'
import {
  checkMotion,
  mannequinRig,
  motionFrames,
  posePart,
  renderPoseSheet,
} from '../src/core/rig/motion-draft.ts'
import { prepareRig } from '../src/core/rig/parts.ts'
import { CREATURE_TEMPLATE, creatureDoc } from '../src/core/rig/samples.ts'
import { type Motion, type MotionKey, TemplateSchema } from '../src/shared/rig.ts'
import { findMotion, loadTemplate } from '../src/tools/rig-assets.ts'

const rig = mannequinRig(loadTemplate('humanoid-side'))
const ids = rig.parts.map((p) => p.id)
const lib = (id: string): Motion => {
  const item = findMotion('humanoid-side', id)
  if (!item) throw new Error(`no library motion ${id}`)
  return item.motion
}
/** A valid 8-frame motion whose first key holds every part at 0. */
function withKeys(keys: MotionKey[], extra: Partial<Motion> = {}): Motion {
  return {
    schema: 1,
    id: 'test',
    template: 'humanoid-side',
    name: 'Test',
    description: 'test motion',
    loop: false,
    fps: 12,
    length: 8,
    params: { speed: [0.5, 2], amplitude: [0.5, 1.5] },
    keys: [{ f: 0, rot: Object.fromEntries(ids.map((p) => [p, 0])), bob: 0 }, ...keys],
    ...extra,
  }
}
const hasRed = (r: Raster) => {
  for (let i = 0; i < r.data.length; i += 4)
    if (r.data[i] === 255 && r.data[i + 1] === 0 && r.data[i + 2] === 0) return true
  return false
}

describe('motionFrames', () => {
  it('interpolates angles per frame and steps bob (idle loop wraps to key 0)', () => {
    const idle = lib('idle') // keys at 0 and 3, length 6, loop
    const fr = motionFrames(idle, ids)
    expect(fr).toHaveLength(6)
    const t0 = idle.keys[0].rot.torso
    const t3 = idle.keys[1].rot.torso
    expect(fr[1].rot.torso).toBeCloseTo(t0 + (t3 - t0) / 3)
    expect(fr[4].rot.torso).toBeCloseTo(t3 + (t0 - t3) / 3)
    expect(fr[4].bob).toBe(-1)
  })
})

describe('posePart', () => {
  it('rest pose puts every joint where the rig has it', () => {
    const p = posePart(rig, { rot: {}, bob: 0 })
    for (const id of Object.keys(rig.joints)) expect(p[id].joint).toEqual(rig.joints[id])
  })
  it('turns clockwise: +90° on an upper leg sends the knee behind the hip; bob lifts everything', () => {
    const p = posePart(rig, { rot: { leg_f_upper: 90 }, bob: 0 })
    expect(p.leg_f_lower.joint[0]).toBeLessThan(rig.joints.leg_f_upper[0])
    expect(Math.abs(p.leg_f_lower.joint[1] - rig.joints.leg_f_upper[1])).toBeLessThan(1)
    const up = posePart(rig, { rot: {}, bob: 2 })
    expect(up.head.joint[1]).toBe(rig.joints.head[1] - 2)
  })
})

describe('checkMotion', () => {
  it.each(['idle', 'walk', 'run', 'jump', 'attack-slash', 'hurt'])(
    'library motion %s has no errors',
    (id) => {
      expect(checkMotion(lib(id), rig).errors).toEqual([])
    },
  )
  it('errors on a knee bent backwards, naming frame and part', () => {
    const r = checkMotion(withKeys([{ f: 2, rot: { leg_f_lower: -40 } }]), rig)
    expect(r.errors).toContain('frame 2: leg_f_lower at -40° is outside -5..150')
    expect(r.flagged).toContain(2)
  })
  it('errors on a windmill turn between keys', () => {
    const r = checkMotion(
      withKeys([
        { f: 1, rot: { arm_f_upper: -200 } },
        { f: 2, rot: { arm_f_upper: 10 } },
      ]),
      rig,
    )
    expect(r.errors.some((e) => e.startsWith('frames 1→2: arm_f_upper turns 210°'))).toBe(true)
  })
  it('errors on a bob over a quarter of the height', () => {
    expect(checkMotion(withKeys([{ f: 1, rot: {}, bob: 30 }]), rig).errors[0]).toMatch(
      /^frame 1: bob 30 is more than 25%/,
    )
  })
  it('lets the body drop as low as the hips (kneel, sit, lie down) but not below the ground', () => {
    expect(checkMotion(withKeys([{ f: 1, rot: {}, bob: -20 }]), rig).errors).toEqual([])
    expect(checkMotion(withKeys([{ f: 1, rot: {}, bob: -40 }]), rig).errors[0]).toMatch(
      /^frame 1: bob -40 drops the hips below the ground/,
    )
  })
  it('ignores turns of parts the rig does not have', () => {
    const m = withKeys(
      [
        { f: 3, rot: { weapon: 200 } },
        { f: 5, rot: { weapon: 190 } },
      ],
      { loop: true },
    )
    expect(checkMotion(m, rig).errors).toEqual([])
  })
  it('warns when a foot sinks below the ground', () => {
    const r = checkMotion(withKeys([{ f: 1, rot: {}, bob: -4 }]), rig)
    expect(r.warnings.some((w) => /sinks \d+ px/.test(w))).toBe(true)
    expect(r.errors).toEqual([])
  })
  it('warns when both feet float for more than 4 frames, unless it is a jump', () => {
    const float = withKeys([
      { f: 1, rot: {}, bob: 6 },
      { f: 7, rot: {}, bob: 0 },
    ])
    expect(checkMotion(float, rig).warnings.some((w) => w.includes('both feet are off the ground'))).toBe(
      true,
    )
    const jump = { ...float, id: 'jump-high' }
    expect(checkMotion(jump, rig).warnings.some((w) => w.includes('off the ground'))).toBe(false)
  })
  it('warns when a planted foot slides against the root motion', () => {
    const slide = withKeys([], { rootMotion: { dx: 32 } }) // 4 px per frame, over the 2 px threshold
    expect(checkMotion(slide, rig).warnings.some((w) => w.includes('slides'))).toBe(true)
    expect(checkMotion(withKeys([]), rig).warnings).toEqual([])
  })
  it('warns about a loop that pops back to key 0', () => {
    const m = withKeys([{ f: 7, rot: { torso: 60 } }], { loop: true })
    expect(checkMotion(m, rig).warnings).toContain('loop: frame 7 → 0 jumps 60° on torso')
  })
})

describe('a creature skeleton (not a humanoid)', () => {
  const tpl = TemplateSchema.parse(CREATURE_TEMPLATE)
  const c = prepareRig(creatureDoc(), tpl, undefined, { wing: [15, 7] })
  const flap = (bob: number, wing: number): Motion => ({
    ...withKeys([{ f: 0, rot: { body: 0, wing: 0, foot: 0, shadow: 0 }, bob: 0 }]),
    template: 'blob',
    keys: [
      { f: 0, rot: { body: 0, wing: 0, foot: 0, shadow: 0 }, bob: 0 },
      { f: 4, rot: { wing, shadow: 30 }, bob },
    ],
  })

  it('a static part never turns or bobs; the others do', () => {
    const rest = posePart(c, { rot: {}, bob: 0 })
    const up = posePart(c, { rot: { wing: -30, shadow: 45 }, bob: 3 })
    expect(up.shadow).toEqual(rest.shadow)
    expect(up.body.joint[1]).toBe(rest.body.joint[1] - 3)
    expect(up.wing.corners).not.toEqual(rest.wing.corners)
  })

  it("checks with the skeleton's own feet and limits", () => {
    expect(checkMotion(flap(2, -30), c)).toMatchObject({ errors: [], warnings: [] })
    expect(checkMotion(flap(0, -90), c).errors).toEqual(['frame 4: wing at -90° is outside -60..60'])
    // The foot hangs from the root's lift like a leg: the body may not drop below the foot's top.
    // foot: top joint at y 21, bottom at 26 → 5 px of "leg".
    expect(checkMotion(flap(-9, 0), c).errors[0]).toMatch(/drops the hips below the ground \(5 px at most\)/)
  })
})

describe('renderPoseSheet', () => {
  it('draws one cell per frame and marks flagged frames in red', () => {
    const walk = lib('walk')
    const plain = renderPoseSheet(walk, rig, [])
    expect(plain.width).toBeGreaterThan(rig.canvas)
    expect(hasRed(plain)).toBe(false)
    expect(hasRed(renderPoseSheet(walk, rig, [3]))).toBe(true)
  })
})
