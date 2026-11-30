import { groundOf, type RigTemplate, rootOf } from '../../shared/rig.ts'
import type { PixelDoc } from '../../shared/types.ts'
import { celKey } from '../codec.ts'
import { hexToLab, type Lab, oklabToRgb, parseHex, toHex } from '../color.ts'
import { sameColorOverlaps } from './post.ts'

/** Opaque bounding box of one part layer, palette indices (0 = empty). Doc coords. */
export interface PartImage {
  id: string
  x: number
  y: number
  w: number
  h: number
  px: Uint8Array
}

/** x, y are canvas coords (doc coords + PreparedRig.offset). */
export interface PreparedPart extends PartImage {
  parent: string | null
  order: number
  outline: number | null
  idColor: [number, number, number]
  peeled: Uint8Array
  /** Stays on the ground: never turns or bobs (template part `static`). */
  static: boolean
}

/** joints, root, sockets, pivot and part x/y are canvas coords. */
export interface PreparedRig {
  template: RigTemplate
  parts: PreparedPart[]
  joints: Record<string, [number, number]>
  root: [number, number]
  canvas: number
  offset: [number, number]
  pivot: [number, number]
  sockets: { name: string; part: string; at: [number, number] }[]
  palette: string[]
  warnings: string[]
}

type Pt = [number, number]

const MAX_CANVAS = 256
const SEMI_WARNING = 'semi-transparent colors are treated as solid or empty'

export function normalizePartName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

const alphaOf = (hex: string) => parseHex(hex)[3]
const solidMask = (palette: string[]) => palette.map((c, i) => i > 0 && alphaOf(c) >= 0x80)

function crop(id: string, cel: Uint8Array, width: number, solid: boolean[]): PartImage | null {
  const height = cel.length / width
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (solid[cel[y * width + x]]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  const px = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = cel[(y0 + y) * width + x0 + x]
      if (solid[v]) px[y * w + x] = v
    }
  return { id, x: x0, y: y0, w, h, px }
}

export function extractParts(
  doc: PixelDoc,
  template: RigTemplate,
): { parts: PartImage[]; warnings: string[] } {
  const warnings: string[] = []
  const solid = solidMask(doc.palette)
  const frame = doc.frames[0].id
  const known = new Set(template.parts.map((p) => p.id))
  const found = new Map<string, PartImage | null>()
  let semi = false
  for (const layer of doc.layers) {
    const id = normalizePartName(layer.name)
    if (!known.has(id) || found.get(id)) continue
    const cel = doc.cels[celKey(layer.id, frame)]
    if (!cel) continue
    for (const v of cel) {
      const a = v > 0 ? alphaOf(doc.palette[v]) : 0
      if (a > 0 && a < 0xff) semi = true
    }
    found.set(id, crop(id, cel, doc.width, solid))
  }
  if (semi) warnings.push(SEMI_WARNING)
  const missing = template.parts
    .filter((p) => !p.optional && !p.farSideOf && !found.get(p.id))
    .map((p) => p.id)
  if (missing.length)
    throw new Error(
      `parts art needs layers: ${missing.join(', ')}; got: ${doc.layers.map((l) => l.name).join(', ')}`,
    )
  const parts = template.parts.map((p) => found.get(p.id)).filter((p): p is PartImage => !!p)
  return { parts, warnings }
}

const isEdge = (p: PartImage, x: number, y: number) =>
  x === 0 ||
  y === 0 ||
  x === p.w - 1 ||
  y === p.h - 1 ||
  !p.px[y * p.w + x - 1] ||
  !p.px[y * p.w + x + 1] ||
  !p.px[(y - 1) * p.w + x] ||
  !p.px[(y + 1) * p.w + x]

/** Most common edge color when it covers ≥ 60% of the edge pixels and is not also the inner fill. */
export function detectOutline(part: PartImage): number | null {
  const counts = new Map<number, number>()
  let total = 0
  const inner = new Map<number, number>()
  let innerTotal = 0
  for (let y = 0; y < part.h; y++)
    for (let x = 0; x < part.w; x++) {
      const v = part.px[y * part.w + x]
      if (!v) continue
      if (!isEdge(part, x, y)) {
        inner.set(v, (inner.get(v) ?? 0) + 1)
        innerTotal++
        continue
      }
      counts.set(v, (counts.get(v) ?? 0) + 1)
      total++
    }
  // Nothing inside the edge (a part 1–2 px thick): peeling an outline would erase the whole part.
  if (innerTotal === 0) return null
  let best: number | null = null
  let n = 0
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c]
  if (best === null || n < 0.6 * total) return null
  // The fill of a one-color part is not an outline.
  if (innerTotal > 0 && (inner.get(best) ?? 0) >= 0.5 * innerTotal) return null
  return best
}

/** Clear edge pixels of the outline color; inner outline pixels (a visor slit) stay. */
export function peelOutline(part: PartImage, outline: number): Uint8Array {
  const out = part.px.slice()
  for (let y = 0; y < part.h; y++)
    for (let x = 0; x < part.w; x++)
      if (part.px[y * part.w + x] === outline && isEdge(part, x, y)) out[y * part.w + x] = 0
  return out
}

function spanCenter(p: PartImage, row: number): number {
  let min = -1
  let max = -1
  for (let x = 0; x < p.w; x++)
    if (p.px[row * p.w + x]) {
      if (min < 0) min = x
      max = x
    }
  return p.x + Math.floor((min + max + 1) / 2)
}

const handPoint = (p: PartImage): Pt => [spanCenter(p, p.h - 1), p.y + p.h - 2]
const topPoint = (p: PartImage): Pt => [spanCenter(p, 0), p.y]

/** Doc coords, pixel corners. */
export function computeJoints(parts: PartImage[], template: RigTemplate): Record<string, Pt> {
  const byId = new Map(parts.map((p) => [p.id, p]))
  const joints: Record<string, Pt> = {}
  for (const t of template.parts) {
    const p = byId.get(t.id)
    if (!p) continue
    switch (t.joint) {
      case 'top':
        joints[t.id] = [spanCenter(p, 0), p.y + 1]
        break
      case 'bottom':
        joints[t.id] = [spanCenter(p, p.h - 1), p.y + p.h]
        break
      case 'hip':
        joints[t.id] = [spanCenter(p, p.h - 1), p.y + Math.round(0.75 * p.h)]
        break
      case 'parentHand': {
        const parent = t.parent ? byId.get(t.parent) : undefined
        joints[t.id] = parent ? handPoint(parent) : [spanCenter(p, 0), p.y]
        break
      }
    }
  }
  return joints
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const ceil8 = (n: number) => Math.ceil(n / 8) * 8

export function fitCanvas(
  parts: PartImage[],
  joints: Record<string, Pt>,
  template: RigTemplate,
): { canvas: number; offset: Pt; pivot: Pt; warnings: string[] } {
  const warnings: string[] = []
  const tpl = new Map(template.parts.map((p) => [p.id, p]))
  const rootId = rootOf(template)
  const torso = joints[rootId]
  if (!torso) throw new Error(`the root part "${rootId}" has no layer`)
  const chains = new Map<string, number>()
  const chain = (id: string): number => {
    const known = chains.get(id)
    if (known !== undefined) return known
    const parent = tpl.get(id)?.parent
    const c =
      id === rootId
        ? 0
        : parent && joints[parent]
          ? chain(parent) + dist(joints[id], joints[parent])
          : dist(joints[id], torso)
    chains.set(id, c)
    return c
  }
  let reach = 0
  for (const p of parts) {
    const j = joints[p.id]
    if (!j) continue
    let far = 0
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++)
        if (p.px[y * p.w + x]) far = Math.max(far, dist(j, [p.x + x + 0.5, p.y + y + 0.5]))
    reach = Math.max(reach, chain(p.id) + far)
  }
  let canvas = ceil8(2 * reach + 4)
  if (canvas > MAX_CANVAS) {
    canvas = MAX_CANVAS
    warnings.push('character is larger than 256 px; frames may be clipped')
  }
  const offset: Pt = [canvas / 2 - torso[0], canvas / 2 - torso[1]]
  return { canvas, offset, pivot: pivotOf(parts, offset, canvas, template), warnings }
}

function pivotOf(parts: PartImage[], offset: Pt, canvas: number, template: RigTemplate): Pt {
  const ground = new Set(groundOf(template))
  const legs = parts.filter((p) => ground.has(p.id))
  const feet = legs.length
    ? Math.max(...legs.map((p) => p.y + p.h))
    : Math.max(...parts.map((p) => p.y + p.h))
  return [canvas / 2, offset[1] + feet]
}

/** Darker shade: lower OKLab L, chroma differences weigh double so a hue never drifts (white must not turn yellow). */
const shadeDist = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + 4 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)

export function deriveFarSide(
  doc: PixelDoc,
  template: RigTemplate,
  maxColors: number,
): { layers: string[]; added: string[]; warnings: string[] } {
  const layers: string[] = []
  const added: string[] = []
  const warnings: string[] = []
  const byName = new Map(doc.layers.map((l) => [normalizePartName(l.name), l]))
  const shade = new Map<number, number>()
  const darker = (i: number): number => {
    const cached = shade.get(i)
    if (cached !== undefined) return cached
    const solid = solidMask(doc.palette)
    const c = hexToLab(doc.palette[i])
    const target: Lab = [c[0] - 0.1, c[1], c[2]]
    let best = -1
    let bestD = Number.POSITIVE_INFINITY
    doc.palette.forEach((hex, j) => {
      if (!solid[j]) return
      const l = hexToLab(hex)
      if (l[0] > c[0] - 0.06) return
      const d = shadeDist(l, target)
      if (d < bestD) [best, bestD] = [j, d]
    })
    if (best < 0) {
      if (doc.palette.length < maxColors) {
        const [r, g, b] = oklabToRgb(...target)
        doc.palette.push(toHex(r, g, b, alphaOf(doc.palette[i])))
        best = doc.palette.length - 1
        added.push(doc.palette[best])
      } else {
        best = i
        warnings.push(`palette is full: far-side limbs keep ${doc.palette[i]}`)
      }
    }
    shade.set(i, best)
    return best
  }
  for (const t of template.parts) {
    if (!t.farSideOf || byName.has(t.id)) continue
    const src = byName.get(t.farSideOf)
    if (!src) continue
    // The outline keeps its color, like the spike: post-processing redraws it anyway.
    const srcCel = doc.cels[celKey(src.id, doc.frames[0].id)]
    const srcImg = srcCel && crop(t.farSideOf, srcCel, doc.width, solidMask(doc.palette))
    const outline = srcImg ? detectOutline(srcImg) : null
    const id = `l-${t.id}-${Math.random().toString(36).slice(2, 8)}`
    for (const f of doc.frames) {
      const from = doc.cels[celKey(src.id, f.id)] ?? new Uint8Array(doc.width * doc.height)
      doc.cels[celKey(id, f.id)] = from.map((v) => (!v || v === outline ? v : darker(v)))
    }
    doc.layers.unshift({ id, name: t.id, visible: true, opacity: 255, locked: false })
    byName.set(t.id, doc.layers[0])
    layers.push(t.id)
  }
  return { layers, added, warnings }
}

/** Evenly spaced hues at full saturation: neighbours differ by far more than 60 in RGB. */
function idColors(n: number): [number, number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const h = (i * 360) / n
    const f = (k: number) => {
      const x = (k + h / 60) % 6
      return Math.round(255 * (1 - Math.max(0, Math.min(x, 4 - x, 1))))
    }
    return [f(5), f(3), f(1)]
  })
}

/** Given joints of parts that exist, rounded to whole pixels. */
function pickGiven(parts: PartImage[], given?: Record<string, Pt>): Record<string, Pt> {
  const out: Record<string, Pt> = {}
  for (const p of parts) {
    const j = given?.[p.id]
    if (j) out[p.id] = [Math.round(j[0]), Math.round(j[1])]
  }
  return out
}

export function prepareRig(
  doc: PixelDoc,
  template: RigTemplate,
  keep?: { offset: Pt; canvas: number; joints: Record<string, Pt> },
  /** Joints chosen by hand or by the AI (rig/joints.json), doc coords; they win over computed ones. */
  given?: Record<string, Pt>,
): PreparedRig {
  const { parts, warnings } = extractParts(doc, template)
  const docJoints = { ...computeJoints(parts, template), ...pickGiven(parts, given) }
  let canvas: number
  let offset: Pt
  let pivot: Pt
  if (keep) {
    canvas = keep.canvas
    offset = keep.offset
    pivot = pivotOf(parts, offset, canvas, template)
  } else {
    const fit = fitCanvas(parts, docJoints, template)
    ;({ canvas, offset, pivot } = fit)
    warnings.push(...fit.warnings)
  }
  const toCanvas = (p: Pt): Pt => [p[0] + offset[0], p[1] + offset[1]]
  const joints: Record<string, Pt> = {}
  for (const p of parts) joints[p.id] = keep?.joints[p.id] ?? toCanvas(docJoints[p.id])
  const tpl = new Map(template.parts.map((p) => [p.id, p]))
  const colors = idColors(parts.length)
  const prepared: PreparedPart[] = parts.map((p, i) => {
    const outline = detectOutline(p)
    const t = tpl.get(p.id)!
    return {
      ...p,
      x: p.x + offset[0],
      y: p.y + offset[1],
      parent: t.parent,
      order: t.order,
      outline,
      idColor: colors[i],
      peeled: outline === null ? p.px.slice() : peelOutline(p, outline),
      static: !!t.static,
    }
  })
  const byId = new Map(parts.map((p) => [p.id, p]))
  const sockets: PreparedRig['sockets'] = []
  for (const [name, ref] of Object.entries(template.sockets)) {
    const [part, where] = ref.split(':')
    const p = byId.get(part)
    if (!p) continue
    const at =
      where === 'hand'
        ? handPoint(p)
        : where === 'top'
          ? topPoint(p)
          : ([spanCenter(p, p.h - 1), p.y + p.h] as Pt)
    sockets.push({ name, part, at: toCanvas(at) })
  }
  warnings.push(...sameColorOverlaps(prepared, doc.palette))
  return {
    template,
    parts: prepared,
    joints,
    root: joints[rootOf(template)],
    canvas,
    offset,
    pivot,
    sockets,
    palette: doc.palette,
    warnings,
  }
}
