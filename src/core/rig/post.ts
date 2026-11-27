import { PaletteMatcher } from '../color.ts'
import type { Raster } from '../preview.ts'
import type { PreparedPart } from './parts.ts'

/** Part number = array index + 1; 0 = empty. */
export interface RigPartInfo {
  order: number
  idColor: [number, number, number]
  outline: number | null
}

/** canvas² palette indices, and which part each pixel belongs to (0 = empty). */
export interface ComposedFrame {
  indices: Uint8Array
  owner: Uint8Array
}

const N4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

/**
 * Color + ID passes rendered at canvas × scale → one pixel per cell:
 * majority part (tie → nearer part), majority color within that part, then a 1 px outline drawn from depth.
 */
export function composeRigFrame(
  color: Raster,
  id: Raster,
  o: { canvas: number; scale: number; palette: string[]; parts: RigPartInfo[] },
): ComposedFrame {
  const { canvas: N, scale: S, parts } = o
  const W = N * S
  const matcher = new PaletteMatcher(o.palette)
  const idCache = new Map<number, number>()
  const partOf = (i: number): number => {
    if (id.data[i + 3] < 128) return 0
    const key = (id.data[i] << 16) | (id.data[i + 1] << 8) | id.data[i + 2]
    let p = idCache.get(key)
    if (p === undefined) {
      let best = Number.POSITIVE_INFINITY
      p = 0
      parts.forEach((part, k) => {
        const d =
          (part.idColor[0] - id.data[i]) ** 2 +
          (part.idColor[1] - id.data[i + 1]) ** 2 +
          (part.idColor[2] - id.data[i + 2]) ** 2
        if (d < best) [best, p] = [d, k + 1]
      })
      idCache.set(key, p)
    }
    return p
  }
  const depthOfPart = (p: number) => (p ? parts[p - 1].order : 0)
  const owner = new Uint8Array(N * N)
  const cellColor = new Uint8Array(N * N)
  const votes = new Map<number, number>()
  const colors = new Map<number, Map<number, number>>()
  for (let cy = 0; cy < N; cy++)
    for (let cx = 0; cx < N; cx++) {
      votes.clear()
      colors.clear()
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const i = ((cy * S + y) * W + cx * S + x) * 4
          const p = partOf(i)
          votes.set(p, (votes.get(p) ?? 0) + 1)
          if (!p) continue
          const k = matcher.nearest(color.data[i], color.data[i + 1], color.data[i + 2])
          let m = colors.get(p)
          if (!m) {
            m = new Map()
            colors.set(p, m)
          }
          m.set(k, (m.get(k) ?? 0) + 1)
        }
      let win = 0
      let wv = -1
      for (const [p, v] of votes)
        if (v > wv || (v === wv && depthOfPart(p) > depthOfPart(win))) [win, wv] = [p, v]
      const c = cy * N + cx
      owner[c] = win
      if (win) {
        let best = 0
        let bn = -1
        for (const [k, n] of colors.get(win)!) if (n > bn) [best, bn] = [k, n]
        cellColor[c] = best
      }
    }
  const indices = cellColor.slice()
  const finalOwner = owner.slice()
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const c = y * N + x
      let top = 0
      let topDepth = depthOfPart(owner[c])
      for (const [dx, dy] of N4) {
        const X = x + dx
        const Y = y + dy
        if (X < 0 || Y < 0 || X >= N || Y >= N) continue
        const p = owner[Y * N + X]
        if (depthOfPart(p) > topDepth) [top, topDepth] = [p, depthOfPart(p)]
      }
      const outline = top ? parts[top - 1].outline : null
      if (outline !== null) {
        indices[c] = outline
        finalOwner[c] = top
      }
    }
  return { indices, owner: finalOwner }
}

export function frameStats(
  f: ComposedFrame,
  o: { canvas: number; parts: RigPartInfo[] },
): { outlineGaps: number; clipped: boolean; orphanPixels: number } {
  const N = o.canvas
  const { indices, owner } = f
  let outlineGaps = 0
  let clipped = false
  let orphanPixels = 0
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const v = indices[y * N + x]
      if (!v) continue
      if (x === 0 || y === 0 || x === N - 1 || y === N - 1) clipped = true
      const outline = owner[y * N + x] ? o.parts[owner[y * N + x] - 1].outline : null
      if (outline !== null && v !== outline) {
        const edge = N4.some(([dx, dy]) => {
          const X = x + dx
          const Y = y + dy
          return X < 0 || Y < 0 || X >= N || Y >= N || !indices[Y * N + X]
        })
        if (edge) outlineGaps++
      }
      let alone = true
      for (let dy = -1; dy <= 1 && alone; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const X = x + dx
          const Y = y + dy
          if (X >= 0 && Y >= 0 && X < N && Y < N && indices[Y * N + X] === v) {
            alone = false
            break
          }
        }
      if (alone) orphanPixels++
    }
  return { outlineGaps, clipped, orphanPixels }
}

/** Pixels that change at frame t and change back at t+1 (frames t-1 and t+1 agree). */
export function blinkPixels(frames: Uint8Array[], cyclic: boolean): number {
  const L = frames.length
  let n = 0
  for (let t = 0; t < L; t++) {
    if (!cyclic && (t === 0 || t === L - 1)) continue
    const a = frames[(t - 1 + L) % L]
    const b = frames[t]
    const c = frames[(t + 1) % L]
    for (let i = 0; i < b.length; i++) if (a[i] === c[i] && b[i] !== a[i]) n++
  }
  return n
}

const sameIndices = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

/** Merge consecutive identical frames (durations add up); the last frame never folds into the first. */
export function dedupeFrames<T extends { indices: Uint8Array; durationMs: number }>(frames: T[]): T[] {
  const out: T[] = []
  for (const f of frames) {
    const prev = out.at(-1)
    if (prev && sameIndices(prev.indices, f.indices)) prev.durationMs += f.durationMs
    else out.push({ ...f })
  }
  return out
}

function mainColor(p: PreparedPart): number {
  const counts = new Map<number, number>()
  for (const v of p.px) if (v && v !== p.outline) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best = 0
  let n = 0
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c]
  return best
}

/** Overlapping parts with the same main color, where the front one has no outline to separate them. */
export function sameColorOverlaps(parts: PreparedPart[], palette: string[]): string[] {
  const out: string[] = []
  const sorted = [...parts].sort((a, b) => a.order - b.order)
  const main = new Map(sorted.map((p) => [p, mainColor(p)]))
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]
      const b = sorted[j]
      const c = main.get(a)!
      // A front part with an outline stays readable: post-processing draws that outline over the back part.
      if (!c || c !== main.get(b) || b.outline !== null) continue
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      if (overlap)
        out.push(`${a.id} and ${b.id} share ${palette[c].slice(0, 7)}: hard to tell apart where they overlap`)
    }
  return out
}
