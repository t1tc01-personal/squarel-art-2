import { describe, expect, it } from 'vitest'
import type { Raster } from '../src/core/preview.ts'
import type { PreparedPart } from '../src/core/rig/parts.ts'
import {
  blinkPixels,
  type ComposedFrame,
  composeRigFrame,
  dedupeFrames,
  frameStats,
  type RigPartInfo,
  sameColorOverlaps,
} from '../src/core/rig/post.ts'

// palette: 1 outline, 2 grey, 3 red, 4 blue
const PALETTE = ['#00000000', '#1a1c2cff', '#94b0c2ff', '#b13e53ff', '#29366fff']
const rgb = (i: number) => [1, 3, 5].map((o) => Number.parseInt(PALETTE[i].slice(o, o + 2), 16))

const PARTS: RigPartInfo[] = [
  { order: 2, idColor: [255, 0, 0], outline: 1 },
  { order: 5, idColor: [0, 255, 0], outline: 1 },
  { order: 3, idColor: [0, 0, 255], outline: null },
]

/** fill(cx, cy, sx, sy) → [part number (0 = empty), palette index]. */
function pass(
  canvas: number,
  scale: number,
  fill: (cx: number, cy: number, sx: number, sy: number) => [number, number],
) {
  const W = canvas * scale
  const color: Raster = { data: new Uint8ClampedArray(W * W * 4), width: W, height: W }
  const id: Raster = { data: new Uint8ClampedArray(W * W * 4), width: W, height: W }
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const [p, c] = fill(Math.floor(x / scale), Math.floor(y / scale), x % scale, y % scale)
      const o = (y * W + x) * 4
      if (!p) continue
      id.data.set([...PARTS[p - 1].idColor, 255], o)
      color.data.set([...rgb(c), 255], o)
    }
  return { color, id }
}
const compose = (canvas: number, r: { color: Raster; id: Raster }) =>
  composeRigFrame(r.color, r.id, { canvas, scale: 8, palette: PALETTE, parts: PARTS })
const at = (f: ComposedFrame, canvas: number, x: number, y: number) => [
  f.indices[y * canvas + x],
  f.owner[y * canvas + x],
]

describe('composeRigFrame', () => {
  it('a cell with 40 part-1 samples and 24 empty → part 1', () => {
    const f = compose(
      3,
      pass(3, 8, (cx, cy, sx, sy) => (cx === 1 && cy === 1 && sy * 8 + sx < 40 ? [1, 2] : [0, 0])),
    )
    expect(at(f, 3, 1, 1)).toEqual([2, 1])
  })

  it('a 32/32 tie between orders 2 and 5 → order 5 wins', () => {
    const f = compose(
      3,
      pass(3, 8, (cx, cy, _sx, sy) => (cx === 1 && cy === 1 ? (sy < 4 ? [1, 2] : [2, 3]) : [0, 0])),
    )
    expect(at(f, 3, 1, 1)).toEqual([3, 2])
  })

  it('the cell color comes from the winner only', () => {
    // 40 samples of part 2 (24 red + 16 blue... red wins among part 2), 24 samples of part 1 in blue.
    const f = compose(
      3,
      pass(3, 8, (cx, cy, sx, sy) => {
        if (cx !== 1 || cy !== 1) return [0, 0]
        const i = sy * 8 + sx
        return i < 24 ? [1, 4] : i < 48 ? [2, 3] : [2, 4]
      }),
    )
    expect(at(f, 3, 1, 1)).toEqual([3, 2])
  })

  it('draws the outline of a part on the empty pixels around it', () => {
    const f = compose(
      3,
      pass(3, 8, (cx, cy) => (cx === 1 && cy === 1 ? [1, 2] : [0, 0])),
    )
    expect(at(f, 3, 0, 1)).toEqual([1, 1])
    expect(at(f, 3, 0, 0)).toEqual([0, 0]) // diagonal: no outline
  })

  it('an outline-less part leaves its surroundings empty', () => {
    const f = compose(
      3,
      pass(3, 8, (cx, cy) => (cx === 1 && cy === 1 ? [3, 4] : [0, 0])),
    )
    expect(at(f, 3, 0, 1)).toEqual([0, 0])
  })

  it('a back-part pixel next to a nearer part takes the nearer part outline', () => {
    // row: part1 (order 2) at x 0..1, part2 (order 5) at x 2..3
    const f = compose(
      4,
      pass(4, 8, (cx, cy) => (cy === 1 ? (cx < 2 ? [1, 2] : [2, 3]) : [0, 0])),
    )
    expect(at(f, 4, 1, 1)).toEqual([1, 2])
    expect(at(f, 4, 0, 1)).toEqual([2, 1]) // inside part 1, away from part 2: untouched
  })
})

describe('frameStats', () => {
  it('a composed frame has no outline gaps; the border counts as clipped', () => {
    const f = compose(
      5,
      pass(5, 8, (cx, cy) => (cx === 2 && cy === 2 ? [1, 2] : [0, 0])),
    )
    expect(frameStats(f, { canvas: 5, parts: PARTS })).toEqual({
      outlineGaps: 0,
      clipped: false,
      orphanPixels: 1,
    })
    const g = compose(
      5,
      pass(5, 8, (cx, cy) => (cx === 0 && cy === 2 ? [1, 2] : [0, 0])),
    )
    const s = frameStats(g, { canvas: 5, parts: PARTS })
    expect(s.clipped).toBe(true)
    expect(s.outlineGaps).toBe(1) // the part pixel itself touches the canvas border
  })
})

describe('blinkPixels and dedupeFrames', () => {
  const A = Uint8Array.from([1, 1, 0, 0])
  const B = Uint8Array.from([1, 2, 2, 0])

  it('counts pixels that flip and flip back', () => {
    // A pixel blinks at t when frames t-1 and t+1 agree and frame t differs (spike post.mjs).
    expect(blinkPixels([A, B, A], false)).toBe(2)
    expect(blinkPixels([A, B, A], true)).toBe(2) // the wrap A→A adds nothing
    expect(blinkPixels([A, B, A, B], true)).toBe(8)
    expect(blinkPixels([A, B, A, B], false)).toBe(4)
  })

  it('merges equal consecutive frames, never the last into the first', () => {
    const r = dedupeFrames([
      { indices: A, durationMs: 80, id: 'a' },
      { indices: A.slice(), durationMs: 80, id: 'b' },
      { indices: B, durationMs: 80, id: 'c' },
      { indices: A.slice(), durationMs: 80, id: 'd' },
    ])
    expect(r.map((f) => [f.id, f.durationMs])).toEqual([
      ['a', 160],
      ['c', 80],
      ['d', 80],
    ])
  })
})

describe('sameColorOverlaps', () => {
  const part = (id: string, order: number, x: number): PreparedPart => {
    const px = new Uint8Array(16).fill(2)
    return {
      id,
      x,
      y: 0,
      w: 4,
      h: 4,
      px,
      parent: null,
      order,
      outline: null,
      idColor: [0, 0, 0],
      peeled: px,
      static: false,
    }
  }
  it('reports overlapping parts that share their main color', () =>
    expect(sameColorOverlaps([part('head', 8, 0), part('arm_f_upper', 11, 2)], PALETTE)).toEqual([
      'head and arm_f_upper share #94b0c2: hard to tell apart where they overlap',
    ]))
  it('ignores parts that do not overlap', () =>
    expect(sameColorOverlaps([part('head', 8, 0), part('arm_f_upper', 11, 9)], PALETTE)).toEqual([]))
})
