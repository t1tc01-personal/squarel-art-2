// Throwaway spike post-processing: Blender renders -> pixel frames, metrics, comparison GIF, dev sheet.
// Usage: node post.mjs <outDir> <squarelRepoDir>
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const [OUT, REPO] = process.argv.slice(2)
const require = createRequire(join(REPO, 'package.json'))
const { decode, encode } = require('fast-png')
const { GIFEncoder } = require('gifenc')

const meta = JSON.parse(readFileSync(join(OUT, 'meta.json'), 'utf8'))
const N = meta.canvas
const S = meta.scale
const hex = (h) => [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16))
const PAL = meta.palette.map(hex) // index i+1 in frames; 0 = transparent
const K = meta.palette.indexOf(meta.outline) + 1
const IDS = meta.parts.map((p) => p.id)
const ORDER = meta.parts.map((p) => p.order)

const nearest = (list, r, g, b) => {
  let best = 0
  let bd = Infinity
  list.forEach(([R, G, B], i) => {
    const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2
    if (d < bd) [bd, best] = [d, i]
  })
  return best
}
const load = (tag, f) => decode(readFileSync(join(OUT, tag, `f${String(f).padStart(3, '0')}.png`)))
const px = (im, i) => {
  const c = im.channels
  return [im.data[i * c], im.data[i * c + 1], im.data[i * c + 2], c === 4 ? im.data[i * c + 3] : 255]
}

/** A: the parts as drawn, rendered straight at 1x (point sampling). */
function frameA(f) {
  const im = load('A', f)
  const out = new Uint8Array(N * N)
  for (let i = 0; i < N * N; i++) {
    const [r, g, b, a] = px(im, i)
    out[i] = a < 128 ? 0 : nearest(PAL, r, g, b) + 1
  }
  return out
}

/** B: 8x color + part-ID renders -> majority per cell -> clean 1px outline from part depth. */
function frameB(f) {
  const c = load('Bc', f)
  const id = load('Bi', f)
  const W = N * S
  const part = new Uint8Array(N * N) // 0 = empty, else part index + 1
  const col = new Uint8Array(N * N)
  for (let cy = 0; cy < N; cy++)
    for (let cx = 0; cx < N; cx++) {
      const votes = new Map()
      const colorsByPart = new Map()
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const i = (cy * S + y) * W + cx * S + x
          const [ir, ig, ib, ia] = px(id, i)
          const p = ia < 128 ? 0 : nearest(IDS, ir, ig, ib) + 1
          votes.set(p, (votes.get(p) ?? 0) + 1)
          if (p) {
            const [r, g, b] = px(c, i)
            const k = nearest(PAL, r, g, b) + 1
            const m = colorsByPart.get(p) ?? new Map()
            m.set(k, (m.get(k) ?? 0) + 1)
            colorsByPart.set(p, m)
          }
        }
      let win = 0
      let wv = -1
      for (const [p, v] of votes) {
        const depth = p ? ORDER[p - 1] : 0
        const wd = win ? ORDER[win - 1] : 0
        if (v > wv || (v === wv && depth > wd)) [win, wv] = [p, v]
      }
      const o = cy * N + cx
      part[o] = win
      if (win) col[o] = [...colorsByPart.get(win)].sort((a, b) => b[1] - a[1])[0][0]
    }
  const depth = (o) => (part[o] ? ORDER[part[o] - 1] : 0)
  const out = col.slice()
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const o = y * N + x
      const d = depth(o)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx
        const Y = y + dy
        if (X < 0 || Y < 0 || X >= N || Y >= N) continue
        if (depth(Y * N + X) > d) {
          out[o] = K
          break
        }
      }
    }
  return out
}

// ---------- metrics (text only: this is what Claude would read instead of images) ----------
function blinks(frames, cyclic) {
  let n = 0
  const L = frames.length
  for (let t = 0; t < L; t++) {
    if (!cyclic && (t === 0 || t === L - 1)) continue
    const a = frames[(t - 1 + L) % L]
    const b = frames[t]
    const c = frames[(t + 1) % L]
    for (let i = 0; i < N * N; i++) if (a[i] === c[i] && b[i] !== a[i]) n++
  }
  return n
}
function orphans(fr) {
  let n = 0
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const v = fr[y * N + x]
      if (!v) continue
      let alone = true
      for (let dy = -1; dy <= 1 && alone; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const X = x + dx
          const Y = y + dy
          if (X >= 0 && Y >= 0 && X < N && Y < N && fr[Y * N + X] === v) {
            alone = false
            break
          }
        }
      if (alone) n++
    }
  return n
}
/** Outline breaks: opaque pixels on the silhouette edge (next to empty) that are not outline color. */
function leaks(fr) {
  let n = 0
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const v = fr[y * N + x]
      if (!v || v === K) continue
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx
        const Y = y + dy
        if (X < 0 || Y < 0 || X >= N || Y >= N || !fr[Y * N + X]) {
          n++
          break
        }
      }
    }
  return n
}

const anims = Object.entries(meta.anims)
const A = {}
const B = {}
for (const [name, { frames }] of anims) {
  A[name] = frames.map(frameA)
  B[name] = frames.map(frameB)
}
const report = {}
for (const [name] of anims) {
  const cyc = name === 'run'
  const sum = (arr, fn) => arr.reduce((s, f) => s + fn(f), 0)
  report[name] = {
    blinkPixels: { A: blinks(A[name], cyc), B: blinks(B[name], cyc) },
    orphanPixels: { A: sum(A[name], orphans), B: sum(B[name], orphans) },
    outlineGaps: { A: sum(A[name], leaks), B: sum(B[name], leaks) },
  }
}

// ---------- comparison GIF: A (left) | B (right), 4x ----------
const Z = 4
const GAP = 12
const W = N * Z * 2 + GAP * 3
const H = N * Z + GAP * 2
const BG = [0xe6, 0xea, 0xf0]
const LINE = [0xc8, 0xcf, 0xda]
const gifPal = [BG, LINE, ...PAL] // frame index v -> gif index v+1 (v=0 -> BG)
function compose(left, right) {
  const img = new Uint8Array(W * H)
  for (let x = 0; x < W; x++) img[(GAP + N * Z - 1 - 12) * W + x] = 1 // ground line hint
  const blit = (fr, ox) => {
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const v = fr[y * N + x]
        if (!v) continue
        for (let yy = 0; yy < Z; yy++)
          for (let xx = 0; xx < Z; xx++) img[(GAP + y * Z + yy) * W + ox + x * Z + xx] = v + 1
      }
  }
  blit(left, GAP)
  blit(right, GAP * 2 + N * Z)
  return img
}
const gif = GIFEncoder()
const seq = [
  ...Array(3).fill('run'),
  ...Array(2).fill('attack'),
]
for (const name of seq) {
  const ms = meta.anims[name].ms
  A[name].forEach((fa, i) => {
    const delay = name === 'attack' && i === A[name].length - 1 ? ms[i] + 400 : ms[i]
    gif.writeFrame(compose(fa, B[name][i]), W, H, { palette: gifPal, delay })
  })
}
gif.finish()
writeFileSync(join(OUT, 'compare.gif'), gif.bytes())

// ---------- contact sheet for review: rows A-run, B-run, A-attack, B-attack at 2x ----------
const CZ = 2
const cols = Math.max(...anims.map(([, a]) => a.frames.length))
const CW = cols * (N * CZ + 4)
const rows = [A.run, B.run, A.attack, B.attack]
const CH = rows.length * (N * CZ + 4)
const sheet = new Uint8Array(CW * CH * 4)
for (let i = 0; i < CW * CH; i++) sheet.set([...BG, 255], i * 4)
rows.forEach((frames, r) =>
  frames.forEach((fr, c) => {
    for (let y = 0; y < N * CZ; y++)
      for (let x = 0; x < N * CZ; x++) {
        const v = fr[Math.floor(y / CZ) * N + Math.floor(x / CZ)]
        if (!v) continue
        const o = ((r * (N * CZ + 4) + y) * CW + c * (N * CZ + 4) + x) * 4
        sheet.set([...PAL[v - 1], 255], o)
      }
  }),
)
writeFileSync(join(OUT, 'contact.png'), encode({ width: CW, height: CH, data: sheet, channels: 4, depth: 8 }))

// ---------- zoom: A (top) vs B (bottom) for a few rotated frames, cropped to the body, 4x ----------
{
  const pick = [A.run[1], A.run[3], A.attack[4], A.attack[5]].map((a, i) => [a, [B.run[1], B.run[3], B.attack[4], B.attack[5]][i]])
  const [x0, y0, cw, ch] = [6, 4, 52, 60]
  const ZZ = 4
  const ZW = pick.length * (cw * ZZ + 8)
  const ZH = 2 * (ch * ZZ + 8)
  const z = new Uint8Array(ZW * ZH * 4)
  for (let i = 0; i < ZW * ZH; i++) z.set([...BG, 255], i * 4)
  pick.forEach((pair, c) =>
    pair.forEach((fr, r) => {
      for (let y = 0; y < ch * ZZ; y++)
        for (let x = 0; x < cw * ZZ; x++) {
          const v = fr[(y0 + Math.floor(y / ZZ)) * N + x0 + Math.floor(x / ZZ)]
          if (!v) continue
          z.set([...PAL[v - 1], 255], ((r * (ch * ZZ + 8) + y) * ZW + c * (cw * ZZ + 8) + x) * 4)
        }
    }),
  )
  writeFileSync(join(OUT, 'zoom.png'), encode({ width: ZW, height: ZH, data: z, channels: 4, depth: 8 }))
}

// ---------- dev export: B sprite sheet (1x) + Aseprite-style JSON with sockets ----------
const all = [...B.run, ...B.attack]
const allFrames = [...meta.anims.run.frames, ...meta.anims.attack.frames]
const allMs = [...meta.anims.run.ms, ...meta.anims.attack.ms]
const SW = N * all.length
const sp = new Uint8Array(SW * N * 4)
all.forEach((fr, n) => {
  for (let i = 0; i < N * N; i++) {
    const v = fr[i]
    if (!v) continue
    const o = (Math.floor(i / N) * SW + n * N + (i % N)) * 4
    sp.set([...PAL[v - 1], 255], o)
  }
})
writeFileSync(join(OUT, 'knight-sheet.png'), encode({ width: SW, height: N, data: sp, channels: 4, depth: 8 }))
writeFileSync(
  join(OUT, 'knight-sheet.json'),
  JSON.stringify(
    {
      frames: all.map((_, n) => ({
        filename: `knight ${n}.png`,
        frame: { x: n * N, y: 0, w: N, h: N },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: N, h: N },
        sourceSize: { w: N, h: N },
        duration: allMs[n],
        sockets: meta.sockets[allFrames[n]],
      })),
      meta: {
        app: 'squarel blender spike',
        image: 'knight-sheet.png',
        format: 'RGBA8888',
        size: { w: SW, h: N },
        scale: '1',
        pivot: { x: meta.pivot[0], y: meta.pivot[1] },
        frameTags: [
          { name: 'run', from: 0, to: 7, direction: 'forward' },
          { name: 'attack', from: 8, to: 17, direction: 'forward' },
        ],
      },
    },
    null,
    1,
  ),
)
console.log(JSON.stringify({ blender: meta.blender, engine: meta.engine, renderSeconds: meta.renderSeconds, report }, null, 1))
