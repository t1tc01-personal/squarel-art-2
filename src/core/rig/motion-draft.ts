// Checks and previews for motions written by an AI client (rig_motion_write): 2D forward kinematics
// over a prepared rig, the same picture-plane rules Blender applies, without running Blender.
import { groundOf, type Motion, type RigTemplate } from '../../shared/rig.ts'
import { drawText, type Raster } from '../preview.ts'
import { buildMannequin } from './mannequin.ts'
import { type PreparedRig, prepareRig } from './parts.ts'

type Pt = [number, number]
export interface Pose {
  rot: Record<string, number>
  bob: number
}
/** a b c d e f: x' = a·x + c·y + e, y' = b·x + d·y + f */
type Affine = [number, number, number, number, number, number]

const LIMIT_SLACK = 10
const MAX_TURN = 180
const BOB_SHARE = 0.25
const SINK_PX = 1
const AIR_PX = 1
const AIR_FRAMES = 4
const SLIDE_PX = 2
const LOOP_POP = 45
const CELL = 160
const PAD = 6
const LABEL = 14
const PER_ROW = 8

/** The 64 px grey stand-in, for arts that have no rig yet. */
export function mannequinRig(template: RigTemplate): PreparedRig {
  return prepareRig(buildMannequin(template, 64), template)
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** One pose per frame: angles interpolate linearly between the keys that list a part; bob is a step. */
export function motionFrames(m: Motion, parts: string[]): Pose[] {
  const keys = [...m.keys].sort((a, b) => a.f - b.f)
  const first = keys[0]
  const track = (part: string) => keys.filter((k) => part in k.rot).map((k) => [k.f, k.rot[part]] as Pt)
  const tracks = new Map(parts.map((p) => [p, track(p)]))
  const frames: Pose[] = []
  let bob = 0
  for (let f = 0; f < m.length; f++) {
    for (const k of keys) if (k.f === f && k.bob !== undefined) bob = k.bob
    const rot: Record<string, number> = {}
    for (const [part, t] of tracks) {
      if (!t.length) {
        rot[part] = 0
        continue
      }
      const next = t.findIndex(([kf]) => kf > f)
      if (next === 0) rot[part] = t[0][1]
      else if (next > 0) {
        const [f0, v0] = t[next - 1]
        const [f1, v1] = t[next]
        rot[part] = lerp(v0, v1, (f - f0) / (f1 - f0))
      } else {
        const [f0, v0] = t[t.length - 1]
        const wrap = first.rot[part]
        rot[part] =
          m.loop && wrap !== undefined && f0 < m.length ? lerp(v0, wrap, (f - f0) / (m.length - f0)) : v0
      }
    }
    frames.push({ rot, bob })
  }
  return frames
}

const mul = (p: Affine, q: Affine): Affine => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
]
const apply = (m: Affine, [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
/** Clockwise on a y-down canvas, about `j`. */
function turn(deg: number, [jx, jy]: Pt): Affine {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return [c, s, -s, c, jx - c * jx + s * jy, jy - s * jx - c * jy]
}
const tidy = (v: number) => Math.round(v * 1e6) / 1e6

function transforms(rig: PreparedRig, pose: Pose): Map<string, Affine> {
  const parentOf = new Map(rig.parts.map((p) => [p.id, p.parent]))
  const out = new Map<string, Affine>()
  const lift: Affine = [1, 0, 0, 1, 0, -pose.bob]
  const still = new Set(rig.parts.filter((p) => p.static).map((p) => p.id))
  const of = (id: string): Affine => {
    const known = out.get(id)
    if (known) return known
    // A static part (a shadow) stays on the ground: no lift, no turn.
    if (still.has(id)) {
      const m: Affine = [1, 0, 0, 1, 0, 0]
      out.set(id, m)
      return m
    }
    const parent = parentOf.get(id)
    const base = parent && parentOf.has(parent) ? of(parent) : lift
    const m = mul(base, turn(pose.rot[id] ?? 0, rig.joints[id]))
    out.set(id, m)
    return m
  }
  for (const p of rig.parts) of(p.id)
  return out
}

/** Joint and box corners of every part in canvas coords, for one pose. */
export function posePart(rig: PreparedRig, pose: Pose): Record<string, { joint: Pt; corners: Pt[] }> {
  const ms = transforms(rig, pose)
  const out: Record<string, { joint: Pt; corners: Pt[] }> = {}
  for (const p of rig.parts) {
    const m = ms.get(p.id)!
    const fix = (q: Pt): Pt => {
      const [x, y] = apply(m, q)
      return [tidy(x), tidy(y)]
    }
    const corners: Pt[] = [
      [p.x, p.y],
      [p.x + p.w, p.y],
      [p.x + p.w, p.y + p.h],
      [p.x, p.y + p.h],
    ]
    out[p.id] = { joint: fix(rig.joints[p.id]), corners: corners.map(fix) }
  }
  return out
}

const round1 = (v: number) => Math.round(v * 10) / 10

/**
 * Feet and hips of a skeleton: its ground parts that hold no other ground part (feet) and the ground
 * parts whose parent is not one (hips). humanoid-side: leg_*_lower and leg_*_upper.
 */
function legsOf(rig: PreparedRig): { feet: string[]; hips: string[] } {
  const ground = new Set(groundOf(rig.template).filter((id) => rig.parts.some((p) => p.id === id)))
  const parentOf = new Map(rig.parts.map((p) => [p.id, p.parent]))
  const feet = [...ground].filter((id) => ![...ground].some((o) => parentOf.get(o) === id))
  const hips = [...ground].filter((id) => !ground.has(parentOf.get(id) ?? ''))
  return { feet, hips }
}

/** Rest ground (bottom of the feet) and figure height, optional and static parts left out. */
function restFrame(rig: PreparedRig) {
  const skip = new Set([
    ...rig.template.parts.filter((p) => p.optional).map((p) => p.id),
    ...rig.parts.filter((p) => p.static).map((p) => p.id),
  ])
  const rest = posePart(rig, { rot: {}, bob: 0 })
  const legs = legsOf(rig)
  // No feet (a flying creature): the lowest moving part stands for them.
  const feet = legs.feet.length ? legs.feet : Object.keys(rest).filter((id) => !skip.has(id))
  const ground = Math.max(...feet.flatMap((f) => rest[f].corners.map((c) => c[1])))
  const top = Math.min(
    ...Object.entries(rest)
      .filter(([id]) => !skip.has(id))
      .flatMap(([, v]) => v.corners.map((c) => c[1])),
  )
  const hips = legs.hips.map((h) => rest[h].joint[1])
  const hipHeight = hips.length ? ground - Math.min(...hips) : ground - top
  return { ground, height: ground - top, hipHeight, feet }
}

const isJump = (m: Motion) => /jump|nhảy/i.test(`${m.id} ${m.name} ${m.description}`)

export function checkMotion(
  m: Motion,
  rig: PreparedRig,
): { errors: string[]; warnings: string[]; flagged: number[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const flagged = new Set<number>()
  const flag = (...fs: number[]) => {
    for (const f of fs) flagged.add(f)
  }
  const keys = [...m.keys].sort((a, b) => a.f - b.f)
  const limits = rig.template.limits ?? {}
  const { ground, height, hipHeight, feet } = restFrame(rig)
  const present = new Set(rig.parts.map((p) => p.id))

  for (const k of keys) {
    for (const [part, deg] of Object.entries(k.rot)) {
      const lim = limits[part]
      if (lim && (deg < lim[0] - LIMIT_SLACK || deg > lim[1] + LIMIT_SLACK)) {
        errors.push(`frame ${k.f}: ${part} at ${deg}° is outside ${lim[0]}..${lim[1]}`)
        flag(k.f)
      }
    }
    // Up: a quarter of the height. Down: the body may sink until the hips reach the ground
    // (kneel, sit, lie down), since the legs hang off the same root.
    const maxUp = Math.floor(height * BOB_SHARE)
    const maxDown = Math.floor(hipHeight)
    if (k.bob !== undefined && k.bob > maxUp) {
      errors.push(`frame ${k.f}: bob ${k.bob} is more than 25% of the height (${maxUp} px)`)
      flag(k.f)
    }
    if (k.bob !== undefined && -k.bob > maxDown) {
      errors.push(`frame ${k.f}: bob ${k.bob} drops the hips below the ground (${maxDown} px at most)`)
      flag(k.f)
    }
  }
  const parts = new Set(keys.flatMap((k) => Object.keys(k.rot)).filter((p) => present.has(p)))
  for (const part of parts) {
    const t = keys.filter((k) => part in k.rot)
    const pairs = t.slice(1).map((k, i) => [t[i], k])
    if (m.loop && t.length > 1 && part in keys[0].rot) pairs.push([t[t.length - 1], keys[0]])
    for (const [a, b] of pairs) {
      const d = round1(Math.abs((b.rot[part] ?? 0) - a.rot[part]))
      if (d > MAX_TURN) {
        errors.push(`frames ${a.f}→${b.f}: ${part} turns ${d}° between keys (more than 180°)`)
        flag(a.f, b.f)
      }
    }
  }

  const frames = motionFrames(
    m,
    rig.parts.map((p) => p.id),
  )
  const lows = frames.map((pose) => {
    const p = posePart(rig, pose)
    return feet.map((foot) => {
      const cs = [...p[foot].corners].sort((a, b) => b[1] - a[1])
      return { foot, y: cs[0][1], x: (cs[0][0] + cs[1][0]) / 2 }
    })
  })
  lows.forEach((fs, f) => {
    const deepest = fs.reduce((a, b) => (b.y > a.y ? b : a))
    const sink = deepest.y - ground
    if (sink > SINK_PX) {
      warnings.push(`frame ${f}: ${deepest.foot} sinks ${Math.round(sink)} px below the ground`)
      flag(f)
    }
  })
  if (!isJump(m)) {
    let start = -1
    for (let f = 0; f <= frames.length; f++) {
      const air = f < frames.length && lows[f].every((l) => ground - l.y > AIR_PX)
      if (air && start < 0) start = f
      if (!air && start >= 0) {
        if (f - start > AIR_FRAMES) {
          warnings.push(`frames ${start}–${f - 1}: both feet are off the ground`)
          for (let i = start; i < f; i++) flag(i)
        }
        start = -1
      }
    }
  }
  if (m.rootMotion) {
    const expected = -m.rootMotion.dx / m.length
    for (let f = 0; f + 1 < frames.length; f++)
      feet.forEach((foot, i) => {
        const a = lows[f][i]
        const b = lows[f + 1][i]
        if (Math.abs(a.y - ground) > SINK_PX || Math.abs(b.y - ground) > SINK_PX) return
        const slide = Math.abs(b.x - a.x - expected)
        if (slide > SLIDE_PX) {
          warnings.push(`frame ${f}: ${foot} slides ${Math.round(slide)} px while on the ground`)
          flag(f)
        }
      })
  }
  const last = keys[keys.length - 1]
  if (m.loop && last.f === m.length - 1 && last !== keys[0])
    for (const [part, deg] of Object.entries(last.rot)) {
      const d = round1(Math.abs(deg - (keys[0].rot[part] ?? 0)))
      if (d > LOOP_POP) {
        warnings.push(`loop: frame ${last.f} → 0 jumps ${d}° on ${part}`)
        flag(last.f, 0)
      }
    }
  return { errors, warnings, flagged: [...flagged].sort((a, b) => a - b) }
}

function rgbaOf(hex: string): [number, number, number, number] {
  const h = hex.replace('#', '')
  const v = (i: number) => Number.parseInt(h.slice(i, i + 2), 16)
  return [v(0), v(2), v(4), h.length >= 8 ? v(6) : 255]
}

function invert(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2]
  const a = m[3] / det
  const b = -m[1] / det
  const c = -m[2] / det
  const d = m[0] / det
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]
}

/** One frame of the character itself, posed: parts back to front, nearest neighbour. */
function drawPose(rig: PreparedRig, pose: Pose, ground: number): Raster {
  const n = rig.canvas
  const r: Raster = { width: n, height: n, data: new Uint8ClampedArray(n * n * 4) }
  for (let i = 0; i < n * n; i++) r.data.set([236, 238, 242, 255], i * 4)
  const gy = Math.round(ground)
  if (gy >= 0 && gy < n) for (let x = 0; x < n; x++) r.data.set([128, 128, 128, 255], (gy * n + x) * 4)
  const ms = transforms(rig, pose)
  const colors = rig.palette.map(rgbaOf)
  for (const p of [...rig.parts].sort((a, b) => a.order - b.order)) {
    const inv = invert(ms.get(p.id)!)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const [rx, ry] = apply(inv, [x + 0.5, y + 0.5])
        const px = Math.floor(rx - p.x)
        const py = Math.floor(ry - p.y)
        if (px < 0 || py < 0 || px >= p.w || py >= p.h) continue
        const v = p.px[py * p.w + px]
        if (!v || colors[v][3] === 0) continue
        const [cr, cg, cb] = colors[v]
        r.data.set([cr, cg, cb, 255], (y * n + x) * 4)
      }
  }
  return r
}

/** Every frame of the motion in a row (8 per row), 0-based frame numbers, flagged frames boxed in red. */
export function renderPoseSheet(m: Motion, rig: PreparedRig, flagged: number[]): Raster {
  const { ground } = restFrame(rig)
  const frames = motionFrames(
    m,
    rig.parts.map((p) => p.id),
  )
  const scale = Math.max(1, Math.floor(CELL / rig.canvas))
  const cell = rig.canvas * scale
  const cols = Math.min(frames.length, PER_ROW)
  const rows = Math.ceil(frames.length / PER_ROW)
  const out: Raster = {
    width: cols * (cell + PAD) + PAD,
    height: rows * (cell + PAD + LABEL) + PAD,
    data: new Uint8ClampedArray(0),
  }
  out.data = new Uint8ClampedArray(out.width * out.height * 4).fill(255)
  const bad = new Set(flagged)
  frames.forEach((pose, f) => {
    const img = drawPose(rig, pose, ground)
    const ox = PAD + (f % PER_ROW) * (cell + PAD)
    const oy = PAD + Math.floor(f / PER_ROW) * (cell + PAD + LABEL)
    drawText(out, String(f), ox, oy, 2, [20, 20, 20])
    const top = oy + LABEL
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < cell; x++) {
        const si = (Math.floor(y / scale) * img.width + Math.floor(x / scale)) * 4
        out.data.set(img.data.subarray(si, si + 4), ((top + y) * out.width + ox + x) * 4)
      }
    if (bad.has(f))
      for (let i = -1; i <= cell; i++)
        for (const [x, y] of [
          [ox + i, top - 1],
          [ox + i, top + cell],
          [ox - 1, top + i],
          [ox + cell, top + i],
        ])
          out.data.set([255, 0, 0, 255], (y * out.width + x) * 4)
  })
  return out
}
