import sharp from 'sharp'
import { z } from 'zod'
import { composeFrame } from '../core/doc.ts'
import { encodePng } from '../core/png.ts'
import { renderRGBA } from '../core/preview.ts'
import { buildMannequin } from '../core/rig/mannequin.ts'
import { deriveFarSide, type PreparedRig, prepareRig } from '../core/rig/parts.ts'
import { RIG_SCALE, type RigJobResult, type RigSpec, type RigTemplate } from '../shared/rig.ts'
import type { PixelDoc } from '../shared/types.ts'
import { artArg, artSlug, artStore } from './common.ts'
import { loadTemplate } from './rig-assets.ts'
import {
  formatReport,
  readRigSpec,
  renderAndCommit,
  rigRunner,
  runRigJob,
  writeRigSpec,
} from './rig-pipeline.ts'
import { defineTool, type ToolContext, type ToolDef, ToolError, type ToolImage } from './types.ts'

const rigPreviewArg = z
  .number()
  .int()
  .min(0)
  .max(512)
  .default(0)
  .describe('Size (px, longest side) of a sprite-sheet preview; 0 = none (default).')

function prepare(doc: PixelDoc, template: RigTemplate, keep?: Parameters<typeof prepareRig>[2]): PreparedRig {
  try {
    return prepareRig(doc, template, keep)
  } catch (e) {
    throw new ToolError('INVALID', (e as Error).message)
  }
}

const hexOrNull = (prepared: PreparedRig, id: string) => {
  const o = prepared.parts.find((p) => p.id === id)?.outline
  return o === null || o === undefined ? null : prepared.palette[o].slice(0, 7)
}

/** Joints from Blender and the action list, merged into the spec: hand-made or hand-edited actions are marked. */
export function syncSpec(spec: RigSpec, result: RigJobResult, partsVersion: string): RigSpec {
  const animations = result.actions.map((a) => {
    const known = spec.animations.find((x) => x.name === a.name)
    if (!known)
      return { name: a.name, motion: null, speed: 1, amplitude: 1, edited: true, keyHash: a.keyHash }
    if (known.keyHash && known.keyHash !== a.keyHash) return { ...known, edited: true, keyHash: a.keyHash }
    return { ...known, keyHash: a.keyHash }
  })
  return { ...spec, joints: { ...spec.joints, ...result.joints }, animations, partsVersion }
}

async function sheetPreview(doc: PixelDoc, size: number): Promise<ToolImage[]> {
  if (size <= 0) return []
  const n = doc.frames.length
  const cols = Math.ceil(Math.sqrt(n))
  const rows = Math.ceil(n / cols)
  const W = cols * doc.width
  const H = rows * doc.height
  const data = new Uint8ClampedArray(W * H * 4)
  doc.frames.forEach((f, i) => {
    const px = composeFrame(doc, f.id)
    const ox = (i % cols) * doc.width
    const oy = Math.floor(i / cols) * doc.height
    for (let y = 0; y < doc.height; y++)
      data.set(px.subarray(y * doc.width * 4, (y + 1) * doc.width * 4), ((oy + y) * W + ox) * 4)
  })
  let r = renderRGBA({ data, width: W, height: H }, { maxSide: size })
  if (Math.max(r.width, r.height) > size) {
    const k = size / Math.max(r.width, r.height)
    const w = Math.max(1, Math.round(r.width * k))
    const h = Math.max(1, Math.round(r.height * k))
    const buf = await sharp(Buffer.from(r.data.buffer), {
      raw: { width: r.width, height: r.height, channels: 4 },
    })
      .resize(w, h, { kernel: 'nearest' })
      .raw()
      .toBuffer()
    r = { data: new Uint8ClampedArray(buf), width: w, height: h }
  }
  return [{ png: encodePng(r), alt: `${n} frames, ${doc.width}×${doc.height} each` }]
}

/** Render every action in rig.blend into the sprites art. Shared by rig_render and rig_animate. */
export async function renderRig(
  ctx: ToolContext,
  slug: string,
  spec: RigSpec,
  o: { preview: number; render?: string[] },
): Promise<{ text: string; images: ToolImage[]; spec: RigSpec }> {
  const template = loadTemplate(spec.template)
  const head = await artStore(ctx).readHead(slug)
  const prepared = prepare(head.doc, template, {
    offset: spec.offset,
    canvas: spec.canvas,
    joints: spec.joints,
  })
  const partsChanged = head.versionId !== spec.partsVersion
  const result = await runRigJob(
    ctx,
    slug,
    {
      canvas: spec.canvas,
      scale: RIG_SCALE,
      root: prepared.root,
      ...(partsChanged ? { sockets: prepared.sockets } : {}),
      render: { actions: o.render },
    },
    { save: partsChanged, prepared: partsChanged ? prepared : undefined },
  )
  const synced = syncSpec(spec, result, head.versionId)
  await writeRigSpec(ctx, slug, synced)
  const report = await renderAndCommit(ctx, synced, prepared, result, result.outDir)
  if (!report) return { text: 'Nothing to render: add a motion with rig_animate.', images: [], spec: synced }
  const sprites = await artStore(ctx).readHead(synced.sprites)
  return {
    text: formatReport(synced.sprites, report),
    images: await sheetPreview(sprites.doc, o.preview),
    spec: synced,
  }
}

export const rigTools: ToolDef<any>[] = [
  defineTool({
    name: 'rig_create',
    title: 'Create a Blender rig',
    description:
      'Rig a parts art (one layer per body part, named like the template: torso, head, arm_f_upper…) in Blender, or start from a grey mannequin. Far-side limbs are derived when missing. Needs Blender 4.2+.',
    input: z.object({
      art: artArg,
      mannequin: z
        .object({
          height: z.union([z.literal(32), z.literal(48), z.literal(64)]),
          name: z.string().min(1).max(60).optional(),
        })
        .optional()
        .describe('Create a new grey mannequin parts art of this height instead of using `art`.'),
      template: z.string().default('humanoid-side').describe('Rig template (rig_templates lists them).'),
      rebuild: z
        .boolean()
        .optional()
        .describe('Rebuild an existing rig from scratch (the old rig.blend goes to rig/history/).'),
    }),
    async handler(ctx, i) {
      rigRunner(ctx)
      const template = loadTemplate(i.template)
      const store = artStore(ctx)
      let slug: string
      if (i.mannequin) {
        const name = i.mannequin.name ?? 'character'
        const doc = buildMannequin(template, i.mannequin.height, name)
        slug = (await store.createProject({ name, doc, source: ctx.source })).slug
      } else slug = await artSlug(ctx, i.art)
      const old = await readRigSpec(ctx, slug)
      if (old && !i.rebuild) throw new ToolError('CONFLICT', 'rig exists: use rig_render, or rebuild: true')
      const sprites = old?.sprites ?? `${slug}-sprites`
      if (await store.hasProject(sprites)) {
        const owner = (await store.readHead(sprites)).doc.meta.rig?.parts
        if (owner !== slug)
          throw new ToolError(
            'CONFLICT',
            `art "${sprites}" exists and is not the sprites of ${slug}: rename or delete it`,
          )
      }

      let head = await store.readHead(slug)
      const warnings: string[] = []
      const probe = deriveFarSide(structuredClone(head.doc), template, head.doc.meta.maxColors ?? 256)
      if (probe.layers.length) {
        let derived = probe
        head = await store.withHead(slug, ctx.source, 'rig: add far-side limbs', (doc) => {
          derived = deriveFarSide(doc, template, doc.meta.maxColors ?? 256)
        })
        ctx.onCommit?.(slug, head.versionId)
        warnings.push(
          `Added far-side limbs ${derived.layers.join(', ')} (darker copies) in ${head.versionId}.`,
        )
        warnings.push(...derived.warnings)
      }
      const prepared = prepare(head.doc, template)
      const result = await runRigJob(
        ctx,
        slug,
        { canvas: prepared.canvas, scale: RIG_SCALE, root: prepared.root, sockets: prepared.sockets },
        { save: true, fresh: true, prepared },
      )
      const spec: RigSpec = {
        schema: 1,
        template: template.id,
        parts: slug,
        sprites,
        canvas: prepared.canvas,
        offset: prepared.offset,
        pivot: prepared.pivot,
        joints: result.joints,
        outline: Object.fromEntries(prepared.parts.map((p) => [p.id, hexOrNull(prepared, p.id)])),
        animations: [],
        partsVersion: head.versionId,
      }
      await writeRigSpec(ctx, slug, spec)
      if (old?.animations.length)
        warnings.push(
          `The rebuilt rig has no animations: add them again with rig_animate (the old rig.blend is in rig/history/).`,
        )
      ctx.session.activeProject = slug
      const text = [
        `Rig ready for ${slug} (${template.id}, ${prepared.parts.length} parts, canvas ${prepared.canvas}×${prepared.canvas}). Sprites: ${sprites}. Add motions with rig_animate; list them with rig_motions.`,
        ...[...warnings, ...prepared.warnings].map((w) => `Warning: ${w}`),
      ]
      return { text: text.join('\n'), data: { art: slug, sprites, canvas: prepared.canvas } }
    },
  }),
  defineTool({
    name: 'rig_render',
    title: 'Render the rig',
    description:
      'Render every animation in the rig (including ones edited in Blender) into the sprites art: clean 1 px outline, pivot and sockets in meta. Hand touch-ups on other layers are kept.',
    input: z.object({ art: artArg, preview: rigPreviewArg }),
    async handler(ctx, i) {
      const slug = await artSlug(ctx, i.art)
      const spec = await readRigSpec(ctx, slug)
      if (!spec) throw new ToolError('NOT_FOUND', `no rig for ${slug}: run rig_create`)
      const r = await renderRig(ctx, slug, spec, { preview: i.preview })
      return { text: r.text, images: r.images, data: { art: slug, sprites: spec.sprites } }
    },
  }),
]
