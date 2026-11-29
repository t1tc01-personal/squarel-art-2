import { describe, expect, it } from 'vitest'
import { removeBackgroundRGBA } from '../src/core/normalize.ts'

const W = 96
const H = 64

/** Deterministic noise in -amp..amp, like JPEG grain after downscaling. */
function rng(seed = 7) {
  let s = seed
  return (amp: number) => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return Math.round(((s / 0x7fffffff) * 2 - 1) * amp)
  }
}

function image(paint: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...paint(x, y), 255], (y * W + x) * 4)
  return { data, width: W, height: H }
}

const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * t)
const alpha = (img: { data: Uint8ClampedArray }, x: number, y: number) => img.data[(y * W + x) * 4 + 3]
/** A cat-like blob: dark body touching the right edge. */
const inSubject = (x: number, y: number) => (x - 80) ** 2 / 30 ** 2 + (y - 40) ** 2 / 18 ** 2 < 1

describe('removeBackgroundRGBA', () => {
  it('removes a plain background that fades from light to dark pink', () => {
    const noise = rng()
    const img = image((x, y) => {
      if (inSubject(x, y)) return [20 + noise(4), 18 + noise(4), 20 + noise(4)]
      const t = y / (H - 1)
      return [lerp(251, 232, t) + noise(3), lerp(198, 146, t) + noise(3), lerp(200, 152, t) + noise(3)]
    })
    expect(removeBackgroundRGBA(img)).toBe(true)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) expect(alpha(img, x, y), `(${x}, ${y})`).toBe(inSubject(x, y) ? 255 : 0)
  })

  it('keeps a subject that is close in color but separated by an edge', () => {
    const noise = rng(3)
    const img = image((x, y) => {
      if (inSubject(x, y)) return [200 + noise(2), 200 + noise(2), 205 + noise(2)]
      return [242 + noise(2), 242 + noise(2), 242 + noise(2)]
    })
    expect(removeBackgroundRGBA(img)).toBe(true)
    expect(alpha(img, 80, 40)).toBe(255)
    expect(alpha(img, 70, 40)).toBe(255)
    expect(alpha(img, 5, 5)).toBe(0)
  })

  it('drops the half-blended fringe between subject and background', () => {
    const noise = rng(9)
    const fringe = (x: number, y: number) => {
      // one pixel wide: outside the subject, touching it
      const touches = inSubject(x - 1, y) || inSubject(x + 1, y) || inSubject(x, y - 1) || inSubject(x, y + 1)
      return !inSubject(x, y) && touches
    }
    const img = image((x, y) => {
      if (inSubject(x, y)) return [20 + noise(3), 18 + noise(3), 20 + noise(3)]
      // fringe: 80% background, 20% subject — what a downscale leaves at a soft edge
      if (fringe(x, y)) return [205, 162, 165]
      return [250 + noise(2), 200 + noise(2), 203 + noise(2)]
    })
    expect(removeBackgroundRGBA(img)).toBe(true)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (fringe(x, y)) expect(alpha(img, x, y), `(${x}, ${y})`).toBe(0)
    expect(alpha(img, 80, 40)).toBe(255)
  })

  it('drops small specks left in the background', () => {
    const noise = rng(13)
    const speck = (x: number, y: number) => x >= 10 && x < 12 && y >= 10 && y < 12
    const img = image((x, y) => {
      if (inSubject(x, y)) return [20 + noise(3), 18 + noise(3), 20 + noise(3)]
      if (speck(x, y)) return [120, 120, 200] // a stray blue speck, not background-colored
      return [245 + noise(2), 245 + noise(2), 245 + noise(2)]
    })
    expect(removeBackgroundRGBA(img)).toBe(true)
    expect(alpha(img, 10, 10)).toBe(0)
    expect(alpha(img, 80, 40)).toBe(255)
  })

  it('leaves a busy background alone', () => {
    const noise = rng(11)
    const blocks = Array.from({ length: 64 }, () => [128 + noise(120), 128 + noise(120), 128 + noise(120)])
    const img = image(
      (x, y) => blocks[(Math.floor(y / 8) * 12 + Math.floor(x / 8)) % 64] as [number, number, number],
    )
    const before = img.data.slice()
    expect(removeBackgroundRGBA(img)).toBe(false)
    expect(img.data).toEqual(before)
  })

  it('leaves a landscape alone: a smooth sky that only covers the top is not a background', () => {
    const noise = rng(5)
    const img = image((_x, y) => {
      if (y < H * 0.3) return [lerp(225, 190, y / (H * 0.3)) + noise(2), lerp(235, 215, y / (H * 0.3)), 245]
      // foliage: strong pixel-to-pixel contrast, like real leaves
      return [60 + noise(40), 90 + noise(45), 50 + noise(35)]
    })
    const before = img.data.slice()
    expect(removeBackgroundRGBA(img)).toBe(false)
    expect(img.data).toEqual(before)
  })
})
