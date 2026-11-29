// Builds the README showcase images in docs/images/showcase/ (needs Blender for image 1 and 3).
// Usage: pnpm showcase
//   1. outline.png — the same Blender pose rendered straight (left) and through Squarel (right); green = edge pixels with no outline
//   2. ai-pixel.png — a real AI image (ai-knight-raw.jpg, Cloudflare Workers AI) resized to 64×64 (left) and normalized by Squarel (right)
//   3. sheet.png    — the attack as a sprite sheet with the pivot (green) and the grip / tip sockets (yellow / cyan) from its JSON
//   5. photo-pixel-more.png — more photos (photo-cat, -cat-snow, -apple, -cat-grey, -bronzino .jpg; Wikimedia Commons, see CREDITS.md) through photo_to_pixel, background kept
//   4. photo-pixel.png, photo-pixel-lake.png — photos (photo-berries.jpg, photo-lake.jpg) through photo_to_pixel at 96 px wide with its default 16 colors
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { loadConfig, REPO_ROOT } from '../src/config.ts'
import { PaletteMatcher, parseHex } from '../src/core/color.ts'
import { normalize } from '../src/core/normalize.ts'
import { decodePng, encodePng } from '../src/core/png.ts'
import type { Raster } from '../src/core/preview.ts'
import { resolveMotion } from '../src/core/rig/motion.ts'
import { type PreparedRig, prepareRig } from '../src/core/rig/parts.ts'
import { composeRigFrame } from '../src/core/rig/post.ts'
import { knightDoc } from '../src/core/rig/samples.ts'
import { createBlenderRunner, findBlender } from '../src/rig/blender.ts'
import { MotionSchema, RIG_SCALE, type RigJob, type RigJobResult } from '../src/shared/rig.ts'
import { loadTemplate } from '../src/tools/rig-assets.ts'

const OUT = join(REPO_ROOT, 'docs', 'images', 'showcase')
const MARK = [0, 200, 90]
const BG = [232, 234, 240]
type RGB = number[]

const rgbOf = (hex: string): RGB => parseHex(hex).slice(0, 3)

/** Palette-index frame → zoomed raster on a light background, with optional pixel highlights. */
function paint(
  indices: Uint8Array,
  size: number,
  palette: string[],
  crop: { x: number; y: number; w: number; h: number },
  zoom: number,
  highlight?: Set<number>,
): Raster {
  const W = crop.w * zoom
  const H = crop.h * zoom
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (crop.y + Math.floor(y / zoom)) * size + crop.x + Math.floor(x / zoom)
      const v = indices[i]
      const c = highlight?.has(i) ? MARK : v ? rgbOf(palette[v]) : BG
      data.set([...c, 255], (y * W + x) * 4)
    }
  return { data, width: W, height: H }
}

function sideBySide(panels: Raster[], gap = 24): Raster {
  const W = panels.reduce((n, p) => n + p.width, 0) + gap * (panels.length - 1)
  const H = Math.max(...panels.map((p) => p.height))
  const data = new Uint8ClampedArray(W * H * 4).fill(255)
  let ox = 0
  for (const p of panels) {
    for (let y = 0; y < p.height; y++)
      data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), (y * W + ox) * 4)
    ox += p.width + gap
  }
  return { data, width: W, height: H }
}

/** Opaque pixels touching empty space or the border that are not the outline color. */
function gapPixels(indices: Uint8Array, size: number, outline: number): Set<number> {
  const out = new Set<number>()
  indices.forEach((v, i) => {
    if (!v || v === outline) return
    const x = i % size
    const y = Math.floor(i / size)
    const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1 || !indices[i - 1] || !indices[i + 1]
    if (edge || !indices[i - size] || !indices[i + size]) out.add(i)
  })
  return out
}

function bbox(frames: Uint8Array[], size: number, pad = 2) {
  let x0 = size
  let y0 = size
  let x1 = 0
  let y1 = 0
  for (const f of frames)
    f.forEach((v, i) => {
      if (!v) return
      const x = i % size
      const y = Math.floor(i / size)
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    })
  return {
    x: Math.max(0, x0 - pad),
    y: Math.max(0, y0 - pad),
    w: Math.min(size, x1 + pad + 1) - Math.max(0, x0 - pad),
    h: Math.min(size, y1 + pad + 1) - Math.max(0, y0 - pad),
  }
}

function partsFor(rig: PreparedRig, dir: string, peeled: boolean): NonNullable<RigJob['parts']> {
  mkdirSync(dir, { recursive: true })
  return rig.parts.map((p) => {
    const src = peeled ? p.peeled : p.px
    const data = new Uint8ClampedArray(p.w * p.h * 4)
    src.forEach((v, i) => {
      if (v) data.set([...rgbOf(rig.palette[v]), 255], i * 4)
    })
    const png = join(dir, `${p.id}.png`)
    writeFileSync(png, encodePng({ data, width: p.w, height: p.h }))
    return { ...p, png, joint: rig.joints[p.id], idColor: p.idColor }
  })
}

async function blenderImages() {
  const exe = findBlender(loadConfig())
  if (!exe) throw new Error('Blender not found: install Blender 4.2+ or set BLENDER_PATH')
  const blender = createBlenderRunner(exe, { timeoutMs: 300_000 })
  const T = loadTemplate('humanoid-side')
  const rig = prepareRig(knightDoc(), T)
  const names = T.parts.map((p) => p.id)
  const fixture = (id: string) =>
    MotionSchema.parse(
      JSON.parse(readFileSync(join(REPO_ROOT, 'assets/rig/motions/humanoid-side', `${id}.json`), 'utf8')),
    )
  const actions = ['run', 'attack-slash'].map((id) =>
    resolveMotion(fixture(id), { name: id, parts: names }, T),
  )
  const tmp = mkdtempSync(join(tmpdir(), 'squarel-showcase-'))
  try {
    const base = {
      schema: 1 as const,
      canvas: rig.canvas,
      root: rig.root,
      sockets: rig.sockets,
      setActions: actions,
    }
    // A: the parts as drawn (outline included), rendered straight at 1×, colors snapped to the palette.
    const a = await blender.run(
      { ...base, scale: 1, parts: partsFor(rig, join(tmp, 'pa'), false), render: { outDir: join(tmp, 'a') } },
      {},
    )
    // B: Squarel — outline peeled, color + part-ID passes at 8×, composed per cell, outline redrawn.
    const b = await blender.run(
      {
        ...base,
        scale: RIG_SCALE,
        parts: partsFor(rig, join(tmp, 'pb'), true),
        render: { outDir: join(tmp, 'b') },
      },
      {},
    )
    const matcher = new PaletteMatcher(rig.palette)
    const straight = (r: RigJobResult, name: string) =>
      r.renders![name].map((f) => {
        const img = decodePng(readFileSync(join(tmp, 'a', f.color)))
        const out = new Uint8Array(rig.canvas * rig.canvas)
        for (let i = 0; i < out.length; i++)
          out[i] =
            img.data[i * 4 + 3] < 128
              ? 0
              : matcher.nearest(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])
        return out
      })
    const squarel = (r: RigJobResult, name: string) =>
      r.renders![name].map(
        (f) =>
          composeRigFrame(
            decodePng(readFileSync(join(tmp, 'b', f.color))),
            decodePng(readFileSync(join(tmp, 'b', f.id))),
            { canvas: rig.canvas, scale: RIG_SCALE, palette: rig.palette, parts: rig.parts },
          ).indices,
      )
    const k = rig.palette.indexOf('#1a1c2cff')
    const stats: Record<string, { straight: number; squarel: number; frames: number }> = {}
    let best = { gaps: -1, name: '', f: 0 }
    const frames: Record<string, { a: Uint8Array[]; b: Uint8Array[] }> = {}
    for (const { name } of actions) {
      const fa = straight(a, name)
      const fb = squarel(b, name)
      frames[name] = { a: fa, b: fb }
      const ga = fa.map((f) => gapPixels(f, rig.canvas, k).size)
      const gb = fb.map((f) => gapPixels(f, rig.canvas, k).size)
      stats[name] = {
        straight: ga.reduce((n, x) => n + x, 0),
        squarel: gb.reduce((n, x) => n + x, 0),
        frames: fa.length,
      }
      ga.forEach((g, f) => {
        if (g > best.gaps) best = { gaps: g, name, f }
      })
    }
    // 1. The frame with the most gaps when rendered straight, side by side.
    const fa = frames[best.name].a[best.f]
    const fb = frames[best.name].b[best.f]
    const crop = bbox([fa, fb], rig.canvas)
    const zoom = 8
    const outline = sideBySide([
      paint(fa, rig.canvas, rig.palette, crop, zoom, gapPixels(fa, rig.canvas, k)),
      paint(fb, rig.canvas, rig.palette, crop, zoom, gapPixels(fb, rig.canvas, k)),
    ])
    writeFileSync(join(OUT, 'outline.png'), encodePng(outline))

    // 3. The attack as a sheet with pivot and sockets.
    const attack = frames['attack-slash'].b
    const sockets = b.renders!['attack-slash'].map((f) => f.sockets)
    const sc = bbox(attack, rig.canvas, 3)
    const z = 4
    const panels = attack.map((f, i) => {
      const r = paint(f, rig.canvas, rig.palette, sc, z)
      const dot = (p: [number, number], c: RGB, s = 3) => {
        const cx = Math.round((p[0] - sc.x) * z)
        const cy = Math.round((p[1] - sc.y) * z)
        for (let dy = -s; dy <= s; dy++)
          for (let dx = -s; dx <= s; dx++) {
            const x = cx + dx
            const y = cy + dy
            if (x >= 0 && y >= 0 && x < r.width && y < r.height)
              r.data.set([...c, 255], (y * r.width + x) * 4)
          }
      }
      dot(rig.pivot, [46, 160, 67])
      if (sockets[i].grip) dot(sockets[i].grip, [240, 190, 40])
      if (sockets[i].tip) dot(sockets[i].tip, [40, 190, 230])
      return r
    })
    writeFileSync(join(OUT, 'sheet.png'), encodePng(sideBySide(panels, 8)))
    const first = sockets[0]
    return { best, stats, json: { pivot: rig.pivot, frame0: first } }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

async function aiImage() {
  const rawFile = join(OUT, 'ai-knight-raw.jpg')
  const { data, info } = await sharp(readFileSync(rawFile))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const raw = { data: new Uint8ClampedArray(data), width: info.width, height: info.height }
  const colors = new Set<number>()
  for (let i = 0; i < raw.data.length; i += 4)
    colors.add((raw.data[i] << 16) | (raw.data[i + 1] << 8) | raw.data[i + 2])
  // What generate_image does for a 64×64 art with max_colors: 32 (the default 16 drops the thin plume).
  const r = normalize(raw, { target: { width: 64, height: 64 }, maxColors: 32 })
  // The whole character at the art's size (64×64), each pixel shown 7×7:
  // left, the AI image simply resized down (what you get without Squarel); right, Squarel's result.
  const zoom = 7
  const naive = await sharp(readFileSync(rawFile)).resize(r.width, r.height).ensureAlpha().raw().toBuffer()
  const naiveColors = new Set<number>()
  for (let i = 0; i < naive.length; i += 4)
    naiveColors.add((naive[i] << 16) | (naive[i + 1] << 8) | naive[i + 2])
  const up = async (px: Buffer | Uint8ClampedArray, w: number, h: number): Promise<Raster> => {
    const buf = await sharp(Buffer.from(px.buffer, px.byteOffset, px.length), {
      raw: { width: w, height: h, channels: 4 },
    })
      .resize(w * zoom, h * zoom, { kernel: 'nearest' })
      .raw()
      .toBuffer()
    return { data: new Uint8ClampedArray(buf), width: w * zoom, height: h * zoom }
  }
  const result = paint(r.pixels, r.width, r.palette, { x: 0, y: 0, w: r.width, h: r.height }, 1)
  const panels = [await up(naive, r.width, r.height), await up(result.data, r.width, r.height)]
  writeFileSync(join(OUT, 'ai-pixel.png'), encodePng(sideBySide(panels)))
  return {
    source: { width: info.width, height: info.height, colors: colors.size },
    resized: { width: r.width, height: r.height, colors: naiveColors.size },
    result: {
      width: r.width,
      height: r.height,
      colors: r.palette.length - 1,
      gridFound: r.report.gridConfidence > 0,
    },
  }
}

/** 4. A photo through photo_to_pixel at 96 px wide (default 16 colors, background kept), next to the photo. */
async function photoImage(source: string, output: string) {
  const file = join(OUT, source)
  const meta = await sharp(file).metadata()
  const w = 96
  const h = Math.round((w * (meta.height ?? w)) / (meta.width ?? w))
  // Same steps as the photo_to_pixel tool.
  const { data, info } = await sharp(file)
    .rotate()
    .resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const r = normalize(
    { data: new Uint8ClampedArray(data), width: info.width, height: info.height },
    { target: { width: w, height: h }, maxColors: 16, removeBackground: false },
  )
  const zoom = 4
  const photo = await sharp(file)
    .resize(w * zoom, h * zoom)
    .ensureAlpha()
    .raw()
    .toBuffer()
  const left: Raster = { data: new Uint8ClampedArray(photo), width: w * zoom, height: h * zoom }
  const right = paint(r.pixels, w, r.palette, { x: 0, y: 0, w, h }, zoom)
  writeFileSync(join(OUT, output), encodePng(sideBySide([left, right])))
  return { width: w, height: h, colors: r.palette.length - 1 }
}

/**
 * 5. More photos through photo_to_pixel at 96 px wide with its default 16 colors, background kept.
 * Each row: the photo, then the pixel art.
 */
async function morePhotosImage(sources: string[]) {
  const zoom = 3
  const w = 96
  const rows: Raster[] = []
  const stats: Record<string, { colors: number }> = {}
  for (const source of sources) {
    const file = join(OUT, source)
    const meta = await sharp(file).metadata()
    const h = Math.round((w * (meta.height ?? w)) / (meta.width ?? w))
    const { data, info } = await sharp(file)
      .resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const r = normalize(
      { data: new Uint8ClampedArray(data), width: info.width, height: info.height },
      { target: { width: w, height: h }, maxColors: 16, removeBackground: false },
    )
    stats[source] = { colors: r.palette.length - 1 }
    const photo = await sharp(file)
      .resize(w * zoom, h * zoom)
      .ensureAlpha()
      .raw()
      .toBuffer()
    const pixel = new Uint8ClampedArray(w * zoom * h * zoom * 4)
    for (let y = 0; y < h * zoom; y++)
      for (let x = 0; x < w * zoom; x++) {
        const v = r.pixels[Math.floor(y / zoom) * w + Math.floor(x / zoom)]
        pixel.set(
          v ? [...rgbOf(r.palette[v]), 255] : [255, 255, 255, 255], // only a rounding row of padding is transparent
          (y * w * zoom + x) * 4,
        )
      }
    rows.push(
      sideBySide([
        { data: new Uint8ClampedArray(photo), width: w * zoom, height: h * zoom },
        { data: pixel, width: w * zoom, height: h * zoom },
      ]),
    )
  }
  // Stack the rows.
  const W = Math.max(...rows.map((r) => r.width))
  const gap = 16
  const H = rows.reduce((n, r) => n + r.height, 0) + gap * (rows.length - 1)
  const out = new Uint8ClampedArray(W * H * 4).fill(255)
  let oy = 0
  for (const r of rows) {
    for (let y = 0; y < r.height; y++)
      out.set(r.data.subarray(y * r.width * 4, (y + 1) * r.width * 4), (oy + y) * W * 4)
    oy += r.height + gap
  }
  writeFileSync(join(OUT, 'photo-pixel-more.png'), encodePng({ data: out, width: W, height: H }))
  return stats
}

if (process.argv[1]?.endsWith('readme-showcase.ts')) {
  mkdirSync(OUT, { recursive: true })
  const ai = await aiImage()
  const photo = await photoImage('photo-berries.jpg', 'photo-pixel.png')
  const lake = await photoImage('photo-lake.jpg', 'photo-pixel-lake.png')
  const more = await morePhotosImage([
    'photo-cat.jpg',
    'photo-cat-snow.jpg',
    'photo-apple.jpg',
    'photo-cat-grey.jpg',
    'photo-bronzino.jpg',
  ])
  const rig = await blenderImages()
  console.log(JSON.stringify({ ai, photo, lake, more, rig }, null, 2))
}
