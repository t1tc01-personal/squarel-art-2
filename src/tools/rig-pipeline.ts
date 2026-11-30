import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { celKey } from '../core/codec.ts'
import { addLayer, createDoc, ensureColor, normalizeCels } from '../core/doc.ts'
import { decodePng, encodePng } from '../core/png.ts'
import { rootMotionPerFrame } from '../core/rig/motion.ts'
import type { PreparedRig } from '../core/rig/parts.ts'
import { blinkPixels, composeRigFrame, dedupeFrames, frameStats } from '../core/rig/post.ts'
import {
  RENDER_LAYER,
  RIG_HISTORY_KEEP,
  RIG_SCALE,
  type RigJob,
  type RigJobResult,
  type RigMeta,
  type RigRunner,
  type RigSpec,
  RigSpecSchema,
} from '../shared/rig.ts'
import type { PixelDoc } from '../shared/types.ts'
import { artStore } from './common.ts'
import { findMotion } from './rig-assets.ts'
import { type ToolContext, ToolError } from './types.ts'

export const BLENDER_MISSING =
  'Blender not found: install Blender 4.2 or newer (Squarel Art Launcher → Blender → Cài đặt), or set BLENDER_PATH. Tell the user this; rig_template_write and rig_split work without it.'

const rigPath = (ctx: ToolContext, slug: string, ...rest: string[]) =>
  artStore(ctx).projectPath(slug, 'rig', ...rest)

/** Project motions of a parts art: `<parts art>/rig/motions/*.json`. */
export const projectMotionDirs = (ctx: ToolContext, slug: string): string[] => [rigPath(ctx, slug, 'motions')]

export async function readRigSpec(ctx: ToolContext, slug: string): Promise<RigSpec | undefined> {
  const file = rigPath(ctx, slug, 'rig.json')
  if (!existsSync(file)) return undefined
  const r = RigSpecSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  if (!r.success) throw new ToolError('INVALID', `${slug}/rig/rig.json: ${r.error.issues[0]?.message}`)
  return r.data
}

export async function writeRigSpec(ctx: ToolContext, slug: string, spec: RigSpec): Promise<void> {
  await artStore(ctx).writeProjectFile(
    slug,
    'rig/rig.json',
    `${JSON.stringify(RigSpecSchema.parse(spec), null, 2)}\n`,
  )
}

/** What rig_split decided for a parts art: its skeleton and the joints the AI placed (art coords). */
export const SplitSchema = z.object({
  template: z.string().min(1),
  /** The picture this parts art was cut from: rig_split only ever updates its own parts art. */
  from: z.string().optional(),
  joints: z.record(z.string(), z.tuple([z.number(), z.number()])),
})
export type SplitInfo = z.infer<typeof SplitSchema>

export async function readSplit(ctx: ToolContext, slug: string): Promise<SplitInfo | undefined> {
  const file = rigPath(ctx, slug, 'split.json')
  if (!existsSync(file)) return undefined
  const r = SplitSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
  if (!r.success) throw new ToolError('INVALID', `${slug}/rig/split.json: ${r.error.issues[0]?.message}`)
  return r.data
}

export async function writeSplit(ctx: ToolContext, slug: string, info: SplitInfo): Promise<void> {
  await artStore(ctx).writeProjectFile(
    slug,
    'rig/split.json',
    `${JSON.stringify(SplitSchema.parse(info), null, 2)}\n`,
  )
}

export function rigRunner(ctx: ToolContext): RigRunner {
  if (!ctx.rig) throw new ToolError('UNAVAILABLE', BLENDER_MISSING)
  return ctx.rig
}

function partPngs(prepared: PreparedRig, dir: string): NonNullable<RigJob['parts']> {
  mkdirSync(dir, { recursive: true })
  const rgba = prepared.palette.map((h) => [1, 3, 5, 7].map((o) => Number.parseInt(h.slice(o, o + 2), 16)))
  return prepared.parts.map((p) => {
    const data = new Uint8ClampedArray(p.w * p.h * 4)
    p.peeled.forEach((v, i) => {
      if (v) data.set([...rgba[v].slice(0, 3), 255], i * 4)
    })
    const png = join(dir, `${p.id}.png`)
    writeFileSync(png, encodePng({ data, width: p.w, height: p.h }))
    return {
      id: p.id,
      parent: p.parent,
      order: p.order,
      png,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      joint: prepared.joints[p.id],
      idColor: p.idColor,
      // The bone points from the joint toward the part (cosmetic in Blender: rotations stay in plane).
      up: p.y + p.h / 2 < prepared.joints[p.id][1],
      ...(p.static ? { static: true } : {}),
    }
  })
}

const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function backupBlend(ctx: ToolContext, slug: string): void {
  const blend = rigPath(ctx, slug, 'rig.blend')
  if (!existsSync(blend)) return
  const dir = rigPath(ctx, slug, 'history')
  mkdirSync(dir, { recursive: true })
  let name = `rig-${stamp()}.blend`
  for (let n = 2; existsSync(join(dir, name)); n++) name = `rig-${stamp()}-${n}.blend`
  copyFileSync(blend, join(dir, name))
  const all = readdirSync(dir)
    .filter((f) => /^rig-\d{8}-\d{6}(-\d+)?\.blend$/.test(f))
    .sort()
  for (const old of all.slice(0, Math.max(0, all.length - RIG_HISTORY_KEEP))) rmSync(join(dir, old))
}

/**
 * Run one Blender job against `rig/rig.blend`. Blender writes `rig/.rig.blend.tmp`; only a successful job with
 * `save` backs the old blend up to `rig/history/` and renames the tmp file over it. Renders land in the
 * returned `outDir` (`rig/renders/<job id>/`), which the caller deletes; without a render it is gone already.
 */
export const BLENDER_OPEN_FILE = '.blender-open.json'
export const LAST_WRITE_FILE = '.last-write.json'
export const BLEND_OPEN_REFUSAL =
  'rig.blend is open in Blender: save and close Blender, then try again (if Blender is already closed, delete rig/.blender-open.json)'

/** Image name of a running process (Windows), to tell a reused pid from the Blender rig_open started. */
function imageOf(pid: number): string | undefined {
  if (process.platform !== 'win32') return undefined
  try {
    const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    })
    return /^"([^"]+)"/m.exec(out)?.[1]?.toLowerCase()
  } catch {
    return undefined
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The Blender window rig_open started on this rig, if it is still running; a stale marker is removed. */
export function blenderOpen(
  ctx: ToolContext,
  slug: string,
): { pid: number; at: string; image?: string } | undefined {
  const file = rigPath(ctx, slug, BLENDER_OPEN_FILE)
  if (!existsSync(file)) return undefined
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as { pid: number; at: string; image?: string }
    if (Number.isInteger(m.pid) && m.pid > 0 && alive(m.pid)) {
      // After a reboot the pid may belong to another program: on Windows, the image name must match.
      const image = m.image ? imageOf(m.pid) : undefined
      if (!m.image || process.platform !== 'win32' || image === undefined || image === m.image) return m
    }
  } catch {
    // unreadable marker: treat as stale
  }
  rmSync(file, { force: true })
  return undefined
}

export function markBlenderOpen(ctx: ToolContext, slug: string, pid: number, image: string): void {
  writeFileSync(
    rigPath(ctx, slug, BLENDER_OPEN_FILE),
    JSON.stringify({ pid, image, at: new Date().toISOString() }),
  )
}

/** What rig.blend looked like after Squarel's own last save, so a watcher can ignore that write. */
function stampWrite(ctx: ToolContext, slug: string): void {
  const st = statSync(rigPath(ctx, slug, 'rig.blend'))
  writeFileSync(rigPath(ctx, slug, LAST_WRITE_FILE), JSON.stringify({ mtimeMs: st.mtimeMs, size: st.size }))
}

export async function runRigJob(
  ctx: ToolContext,
  slug: string,
  job: Omit<RigJob, 'schema' | 'blendOut' | 'parts' | 'render'> & { render?: { actions?: string[] } },
  o: { save: boolean; fresh?: boolean; prepared?: PreparedRig },
): Promise<RigJobResult & { outDir: string }> {
  const runner = rigRunner(ctx)
  if (o.save) await artStore(ctx).assertArtWritable(slug)
  if (o.save && blenderOpen(ctx, slug)) throw new ToolError('CONFLICT', BLEND_OPEN_REFUSAL)
  const outDir = rigPath(ctx, slug, 'renders', `${stamp()}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(outDir, { recursive: true })
  const tmp = rigPath(ctx, slug, '.rig.blend.tmp')
  const blend = rigPath(ctx, slug, 'rig.blend')
  rmSync(tmp, { force: true })
  try {
    const { render, ...rest } = job
    const full: RigJob = {
      ...rest,
      schema: 1,
      ...(o.prepared ? { parts: partPngs(o.prepared, join(outDir, '_parts')) } : {}),
      ...(o.save ? { blendOut: tmp } : {}),
      ...(render ? { render: { outDir, actions: render.actions } } : {}),
    }
    const result = await runner.run(full, {
      blend: !o.fresh && existsSync(blend) ? blend : undefined,
      signal: ctx.signal,
    })
    if (o.save) {
      if (!existsSync(tmp)) throw new Error('Blender did not save the rig')
      backupBlend(ctx, slug)
      renameSync(tmp, blend)
      stampWrite(ctx, slug)
    }
    rmSync(join(outDir, '_parts'), { recursive: true, force: true })
    if (!job.render) rmSync(outDir, { recursive: true, force: true })
    return { ...result, outDir }
  } catch (e) {
    rmSync(tmp, { force: true })
    rmSync(outDir, { recursive: true, force: true })
    if (e instanceof ToolError) throw e
    const msg = (e as Error).message.trim().split(/\r?\n/).slice(-15).join('\n')
    throw new ToolError('PROVIDER', `Blender job failed; rig.blend is unchanged.\n${msg}`)
  }
}

export interface RenderReport {
  versionId: string
  animations: { name: string; frames: number; ms: number }[]
  outlineGaps: number
  clippedFrames: number
  blinkPixels: number
  orphanPixels: number
  droppedTouchUps?: { frames: string[]; version: string }
  /** Kept frames with hand touch-ups whose rendered pose changed. */
  offPose?: { frames: string[]; version: string }
  warnings: string[]
}

interface SpriteFrame {
  id: string
  indices: Uint8Array
  durationMs: number
  sockets: Record<string, [number, number]>
  rootMotion?: [number, number]
}

/** Compose every rendered frame, then commit them to the sprites art as its `render` layer. */
export async function renderAndCommit(
  ctx: ToolContext,
  spec: RigSpec,
  prepared: PreparedRig,
  result: RigJobResult,
  outDir: string,
): Promise<RenderReport | undefined> {
  try {
    const renders = Object.entries(result.renders ?? {}).filter(([, frames]) => frames.length > 0)
    const store = artStore(ctx)
    // Nothing to render: only an existing sprites art with rendered frames needs clearing.
    if (!renders.length) {
      if (!(await store.hasProject(spec.sprites))) return undefined
      const { doc } = await store.readHead(spec.sprites)
      if (!doc.frames.some((f) => f.id.startsWith('r-'))) return undefined
    }
    const report: RenderReport = {
      versionId: '',
      animations: [],
      outlineGaps: 0,
      clippedFrames: 0,
      blinkPixels: 0,
      orphanPixels: 0,
      warnings: [...prepared.warnings],
    }
    const anims: { name: string; frames: SpriteFrame[] }[] = []
    for (const [name, frames] of renders) {
      const meta = result.actions.find((a) => a.name === name)
      const fps = meta?.fps ?? 12
      const anim = spec.animations.find((a) => a.name === name)
      const motion = anim?.motion
        ? findMotion(spec.template, anim.motion, projectMotionDirs(ctx, spec.parts))?.motion
        : undefined
      const dx = motion ? rootMotionPerFrame(motion, motion.length) * (anim?.speed ?? 1) : 0
      const composed = frames.map((f) => {
        const c = composeRigFrame(
          decodePng(readFileSync(join(outDir, f.color))),
          decodePng(readFileSync(join(outDir, f.id))),
          {
            canvas: spec.canvas,
            scale: RIG_SCALE,
            palette: prepared.palette,
            parts: prepared.parts,
          },
        )
        const s = frameStats(c, { canvas: spec.canvas, parts: prepared.parts })
        report.outlineGaps += s.outlineGaps
        report.orphanPixels += s.orphanPixels
        if (s.clipped) report.clippedFrames++
        return { c, sockets: f.sockets }
      })
      report.blinkPixels += blinkPixels(
        composed.map((x) => x.c.indices),
        meta?.loop ?? false,
      )
      const deduped = dedupeFrames(
        composed.map((x) => ({
          indices: x.c.indices,
          durationMs: Math.round(1000 / fps),
          sockets: x.sockets,
          ...(dx ? { rootMotion: [dx, 0] as [number, number] } : {}),
        })),
      ).map((f, i) => ({ ...f, id: `r-${name}-${i}` }))
      // Merged frames cover several source frames: their root motion adds up.
      if (dx)
        for (const f of deduped) f.rootMotion = [dx * Math.round(f.durationMs / Math.round(1000 / fps)), 0]
      anims.push({ name, frames: deduped })
      report.animations.push({
        name,
        frames: deduped.length,
        ms: deduped.reduce((n, f) => n + f.durationMs, 0),
      })
    }
    let versionId: string
    let changes: FrameChanges = {}
    if (!(await store.hasProject(spec.sprites))) {
      const doc = createDoc({
        width: spec.canvas,
        height: spec.canvas,
        purpose: 'game',
        palette: prepared.palette.slice(1),
      })
      applyFrames(doc, '', spec, prepared, anims)
      const info = await store.createProject({
        slug: spec.sprites,
        name: spec.sprites,
        doc,
        source: 'blender',
      })
      if (info.slug !== spec.sprites)
        throw new ToolError('CONFLICT', `art "${spec.sprites}" could not be created`)
      versionId = info.head
    } else {
      const names = anims.map((a) => a.name).join(', ') || 'no animations'
      const r = await store.withHead(spec.sprites, 'blender', `render: ${names}`, (doc, head) =>
        applyFrames(doc, head, spec, prepared, anims),
      )
      versionId = r.versionId
      changes = r.result
    }
    ctx.onCommit?.(spec.sprites, versionId)
    report.versionId = versionId
    return { ...report, ...changes }
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
}

function applyFrames(
  doc: PixelDoc,
  head: string,
  spec: RigSpec,
  prepared: PreparedRig,
  anims: { name: string; frames: SpriteFrame[] }[],
): FrameChanges {
  if (doc.width !== spec.canvas || doc.height !== spec.canvas)
    throw new ToolError(
      'CONFLICT',
      `${spec.sprites} is ${doc.width}×${doc.height}, the rig renders ${spec.canvas}×${spec.canvas}`,
    )
  const remap = new Map<number, number>()
  const map = (v: number) => {
    let m = remap.get(v)
    if (m === undefined) {
      m = v ? ensureColor(doc, prepared.palette[v]) : 0
      remap.set(v, m)
    }
    return m
  }
  let render = doc.layers.find((l) => l.name === RENDER_LAYER)
  if (!render) {
    render = addLayer(doc, { name: RENDER_LAYER })
    doc.layers = [render, ...doc.layers.filter((l) => l !== render)]
  }
  render.locked = true
  // A fresh sprites art starts with an empty "Layer 1" and one frame: drop both.
  if (doc.layers.length === 2 && doc.frames.length === 1 && !/^r-/.test(doc.frames[0].id)) {
    const other = doc.layers[1]
    if (!doc.cels[celKey(other.id, doc.frames[0].id)]?.some((v) => v)) doc.layers = [render]
  }
  const wanted = anims.flatMap((a) => a.frames)
  const ids = new Set(wanted.map((f) => f.id))
  const hasTouchUps = (frameId: string) =>
    doc.layers.some((l) => l !== render && doc.cels[celKey(l.id, frameId)]?.some((v) => v))
  const touched = doc.frames.filter((f) => !ids.has(f.id) && hasTouchUps(f.id)).map((f) => f.id)
  const before = new Map(doc.frames.map((f) => [f.id, doc.cels[celKey(render.id, f.id)]]))
  const offPose: string[] = []
  for (const f of wanted) {
    const cel = f.indices.map(map)
    const old = before.get(f.id)
    if (old && hasTouchUps(f.id) && !old.every((v, i) => v === cel[i])) offPose.push(f.id)
    doc.cels[celKey(render.id, f.id)] = cel
  }
  // With no animation left, keep one empty frame (a doc needs one).
  doc.frames = wanted.length
    ? wanted.map((f) => ({ id: f.id, durationMs: f.durationMs }))
    : [{ id: `f-${Math.random().toString(36).slice(2, 10)}`, durationMs: 100 }]
  normalizeCels(doc)
  let at = 0
  doc.meta.tags = anims.map((a) => {
    const tag = { name: a.name, from: at, to: at + a.frames.length - 1 }
    at += a.frames.length
    return tag
  })
  const sockets: NonNullable<RigMeta['sockets']> = {}
  for (const f of wanted) if (Object.keys(f.sockets).length) sockets[f.id] = f.sockets
  const rootMotion = Object.fromEntries(wanted.filter((f) => f.rootMotion).map((f) => [f.id, f.rootMotion!]))
  doc.meta.rig = {
    parts: spec.parts,
    pivot: spec.pivot,
    ...(Object.keys(sockets).length ? { sockets } : {}),
    ...(Object.keys(rootMotion).length ? { rootMotion } : {}),
  }
  return {
    ...(touched.length ? { droppedTouchUps: { frames: touched, version: head } } : {}),
    ...(offPose.length ? { offPose: { frames: offPose, version: head } } : {}),
  }
}

type FrameChanges = Pick<RenderReport, 'droppedTouchUps' | 'offPose'>

export function formatReport(spriteSlug: string, r: RenderReport): string {
  const anims = r.animations.map((a) => `${a.name} ${a.frames} frames (${a.ms} ms)`).join(', ')
  const lines = [
    r.animations.length
      ? `Rendered ${spriteSlug} ${r.versionId}: ${anims}. Outline gaps ${r.outlineGaps}, clipped frames ${r.clippedFrames}, blink ${r.blinkPixels}, orphan ${r.orphanPixels}.`
      : `No animations left: cleared the rendered frames of ${spriteSlug} (${r.versionId}).`,
    ...r.warnings.map((w) => `Warning: ${w}`),
  ]
  if (r.offPose)
    lines.push(
      `Touch-ups on ${r.offPose.frames.join(', ')} may no longer match the pose (previous: ${r.offPose.version}).`,
    )
  if (r.droppedTouchUps)
    lines.push(
      `Touch-ups on removed frames ${r.droppedTouchUps.frames.join(', ')} are in version ${r.droppedTouchUps.version} (restore_version).`,
    )
  return lines.join('\n')
}
