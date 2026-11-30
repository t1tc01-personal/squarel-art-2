// rig_split: cut a picture drawn in one piece into a parts art (one layer per skeleton part) from
// polygons an AI client traced on a canvas_view with coordinates.
import { type RigTemplate, rootOf } from '../../shared/rig.ts'
import type { PixelDoc } from '../../shared/types.ts'
import { celKey } from '../codec.ts'

type Pt = [number, number]

export interface SplitPart {
  id: string
  /** Art coords (x right, y down); a pixel belongs to the part when its centre is inside. */
  polygon: Pt[]
  /** Where the part turns, art coords. */
  joint: Pt
}

export interface SplitResult {
  /** New parts art: same size and palette, one layer per part, back to front. */
  doc: PixelDoc
  /** Pixels of each part before the joint overlap was added. */
  counts: Record<string, number>
  /** Pixels no polygon held; each went to the nearest part. */
  unowned: number
  /** Part index (in `parts`) owning each pixel, -1 = empty. */
  owner: Int16Array
  warnings: string[]
}

function inside(poly: Pt[], x: number, y: number): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

/** Frame 0 of every visible layer, the upper layer winning: what the picture shows, as palette indices. */
function flatten(doc: PixelDoc): Uint8Array {
  const out = new Uint8Array(doc.width * doc.height)
  const frame = doc.frames[0].id
  for (const l of doc.layers) {
    if (!l.visible) continue
    const cel = doc.cels[celKey(l.id, frame)]
    if (!cel) continue
    cel.forEach((v, i) => {
      if (v) out[i] = v
    })
  }
  return out
}

export function splitParts(
  doc: PixelDoc,
  template: RigTemplate,
  parts: SplitPart[],
  o: { overlap?: number } = {},
): SplitResult {
  const overlap = o.overlap ?? 4
  const W = doc.width
  const H = doc.height
  const tpl = new Map(template.parts.map((p) => [p.id, p]))
  for (const p of parts) if (!tpl.has(p.id)) throw new Error(`"${p.id}" is not a part of ${template.id}`)
  const given = new Set(parts.map((p) => p.id))
  const missing = template.parts
    .filter((p) => !p.optional && !p.farSideOf && !given.has(p.id))
    .map((p) => p.id)
  if (missing.length) throw new Error(`missing parts: ${missing.join(', ')}`)
  for (const p of parts)
    if (p.polygon.length < 3) throw new Error(`${p.id}: a polygon needs at least 3 points`)

  const src = flatten(doc)
  const owner = new Int16Array(W * H).fill(-1)
  let unowned = 0
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!src[i]) continue
      owner[i] = parts.findIndex((p) => inside(p.polygon, x + 0.5, y + 0.5))
      if (owner[i] < 0) unowned++
    }
  // Pixels no polygon holds go to the nearest owned pixel's part (breadth first, 4 neighbours).
  const queue: number[] = []
  for (let i = 0; i < W * H; i++) if (owner[i] >= 0) queue.push(i)
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]
    const x = i % W
    const y = (i - x) / W
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const j = ny * W + nx
      if (src[j] && owner[j] < 0) {
        owner[j] = owner[i]
        queue.push(j)
      }
    }
  }

  // Lone specks the fill cannot reach: the part of the nearest owned pixel, so nothing is dropped.
  const owned: number[] = []
  for (let i = 0; i < W * H; i++) if (owner[i] >= 0) owned.push(i)
  for (let i = 0; i < W * H; i++) {
    if (!src[i] || owner[i] >= 0 || !owned.length) continue
    const x = i % W
    const y = (i - x) / W
    let best = owned[0]
    let bestD = Number.POSITIVE_INFINITY
    for (const j of owned) {
      const jx = j % W
      const d = (jx - x) ** 2 + ((j - jx) / W - y) ** 2
      if (d < bestD) [best, bestD] = [j, d]
    }
    owner[i] = owner[best]
  }

  const cels = parts.map(() => new Uint8Array(W * H))
  const counts: Record<string, number> = {}
  parts.forEach((p, k) => {
    counts[p.id] = 0
    for (let i = 0; i < W * H; i++)
      if (owner[i] === k) {
        cels[k][i] = src[i]
        counts[p.id]++
      }
  })
  const empty = parts.filter((p) => counts[p.id] === 0).map((p) => p.id)
  if (empty.length) throw new Error(`${empty.join(', ')} got no pixel: check the polygon coordinates`)

  // Overlap: the part a child hangs from also keeps the child's pixels near the joint, drawn behind
  // the child, so turning the child never opens a hole. Static parts (a shadow) give and take nothing.
  const warnings: string[] = []
  const index = new Map(parts.map((p, k) => [p.id, k]))
  const root = rootOf(template)
  parts.forEach((child, k) => {
    const t = tpl.get(child.id)!
    if (t.static || child.id === root) return
    const host = index.get(t.parent ?? root)
    if (host === undefined || tpl.get(parts[host].id)?.static) return
    let nearest = Number.POSITIVE_INFINITY
    for (let i = 0; i < W * H; i++) {
      if (owner[i] !== k) continue
      const x = i % W
      const y = (i - x) / W
      const d = Math.hypot(x + 0.5 - child.joint[0], y + 0.5 - child.joint[1])
      nearest = Math.min(nearest, d)
      if (d <= overlap) cels[host][i] = src[i]
    }
    if (nearest > 3)
      warnings.push(
        `${child.id}: its joint (${child.joint.join(', ')}) is ${Math.round(nearest)} px from its pixels`,
      )
  })

  const frame = doc.frames[0]
  const order = (id: string) => tpl.get(id)!.order
  const sorted = parts.map((p, k) => ({ p, k })).sort((a, b) => order(a.p.id) - order(b.p.id))
  const out: PixelDoc = {
    ...structuredClone({ ...doc, cels: {} }),
    frames: [structuredClone(frame)],
    layers: sorted.map(({ p }) => ({
      id: `l-${p.id}`,
      name: p.id,
      visible: true,
      opacity: 255,
      locked: false,
    })),
    cels: Object.fromEntries(sorted.map(({ p, k }) => [celKey(`l-${p.id}`, frame.id), cels[k]])),
  }
  return { doc: out, counts, unowned, owner, warnings }
}
