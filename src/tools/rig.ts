import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { composeFrame } from '../core/doc.ts'
import { encodePng } from '../core/png.ts'
import { renderRGBA } from '../core/preview.ts'
import { buildMannequin } from '../core/rig/mannequin.ts'
import { resolveMotion } from '../core/rig/motion.ts'
import { checkMotion, mannequinRig, renderPoseSheet } from '../core/rig/motion-draft.ts'
import { deriveFarSide, type PreparedRig, prepareRig } from '../core/rig/parts.ts'
import { splitParts } from '../core/rig/split.ts'
import { checkTemplate } from '../core/rig/template-check.ts'
import {
  groundOf,
  type Motion,
  MotionSchema,
  RIG_SCALE,
  type RigAnimation,
  type RigJobAction,
  type RigJobResult,
  type RigSpec,
  type RigTemplate,
  rootOf,
  TemplateSchema,
} from '../shared/rig.ts'
import type { PixelDoc } from '../shared/types.ts'
import { withLock } from '../store/fsutil.ts'
import { slugify } from '../store/store.ts'
import { artArg, artSlug, artStore, NO_PROJECT_TEXT } from './common.ts'
import {
  findMotion,
  isBuiltinTemplate,
  listMotions,
  listTemplateItems,
  loadTemplate,
  projectTemplateFiles,
  projectTemplatesDir,
} from './rig-assets.ts'
import {
  blenderOpen,
  formatReport,
  markBlenderOpen,
  projectMotionDirs,
  readRigSpec,
  readSplit,
  renderAndCommit,
  rigRunner,
  runRigJob,
  writeRigSpec,
  writeSplit,
} from './rig-pipeline.ts'
import { defineTool, type ToolContext, type ToolDef, ToolError, type ToolImage } from './types.ts'

/** Skeleton whose library motions serve as format examples for any other skeleton. */
const EXAMPLE_TEMPLATE = 'humanoid-side'

/** This project's own skeletons (rig_template_write), when there is a project. */
const tplDir = (ctx: ToolContext) =>
  ctx.session.workspace ? projectTemplatesDir(ctx.session.workspace.home) : undefined

const rigPreviewArg = z
  .number()
  .int()
  .min(0)
  .max(512)
  .default(0)
  .describe('Size (px, longest side) of a sprite-sheet preview; 0 = none (default).')

function prepare(
  doc: PixelDoc,
  template: RigTemplate,
  keep?: Parameters<typeof prepareRig>[2],
  given?: Parameters<typeof prepareRig>[3],
): PreparedRig {
  try {
    return prepareRig(doc, template, keep, given)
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
async function prepareHead(
  ctx: ToolContext,
  slug: string,
  spec: RigSpec,
): Promise<{ prepared: PreparedRig; versionId: string }> {
  const head = await artStore(ctx).readHead(slug)
  const keep = { offset: spec.offset, canvas: spec.canvas, joints: spec.joints }
  return {
    prepared: prepare(head.doc, loadTemplate(spec.template, tplDir(ctx)), keep),
    versionId: head.versionId,
  }
}

async function requireSpec(ctx: ToolContext, slug: string): Promise<RigSpec> {
  const spec = await readRigSpec(ctx, slug)
  if (!spec) throw new ToolError('NOT_FOUND', `no rig for ${slug}: run rig_create`)
  return spec
}

export async function renderRig(
  ctx: ToolContext,
  slug: string,
  spec: RigSpec,
  o: {
    preview: number
    setActions?: RigJobAction[]
    removeActions?: string[]
    prepared?: { prepared: PreparedRig; versionId: string }
  },
): Promise<{ text: string; images: ToolImage[]; spec: RigSpec }> {
  const head = o.prepared ?? (await prepareHead(ctx, slug, spec))
  const { prepared } = head
  const partsChanged = head.versionId !== spec.partsVersion
  const edits = !!(o.setActions?.length || o.removeActions?.length)
  if (partsChanged && blenderOpen(ctx, slug))
    throw new ToolError(
      'CONFLICT',
      'The parts art changed since rig.blend was last updated, and Blender has rig.blend open: close Blender, then run rig_render (if Blender is already closed, delete rig/.blender-open.json).',
    )
  const result = await runRigJob(
    ctx,
    slug,
    {
      canvas: spec.canvas,
      scale: RIG_SCALE,
      root: prepared.root,
      ...(partsChanged ? { sockets: prepared.sockets } : {}),
      ...(o.setActions?.length ? { setActions: o.setActions } : {}),
      ...(o.removeActions?.length ? { removeActions: o.removeActions } : {}),
      render: {},
    },
    { save: partsChanged || edits, prepared: partsChanged ? prepared : undefined },
  )
  const synced = syncSpec(spec, result, head.versionId)
  await writeRigSpec(ctx, slug, synced)
  const report = await renderAndCommit(ctx, synced, prepared, result, result.outDir)
  if (!report) return { text: 'Nothing to render: add a motion with rig_animate.', images: [], spec: synced }
  // The Launcher's "Lần render gần nhất" reads this; Claude's renders and Blender-save renders both land here.
  writeFileSync(
    artStore(ctx).projectPath(slug, 'rig', 'last-render.json'),
    `${JSON.stringify({
      versionId: report.versionId,
      at: new Date().toISOString(),
      sprites: synced.sprites,
      frames: report.animations.reduce((n, a) => n + a.frames, 0),
      animations: report.animations.map((a) => ({ name: a.name, frames: a.frames })),
      outlineGaps: report.outlineGaps,
      warnings: report.warnings,
    })}
`,
  )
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
      'Rig a parts art (one layer per part, named like its skeleton: torso, head, arm_f_upper… for humanoid-side) in Blender, or start from a grey mannequin. A picture drawn in one piece: rig_split it first (any skeleton from rig_template_write). Far-side limbs are derived when missing. Needs Blender 4.2+.',
    input: z.object({
      art: artArg,
      mannequin: z
        .object({
          height: z.union([z.literal(32), z.literal(48), z.literal(64)]),
          name: z.string().min(1).max(60).optional(),
        })
        .optional()
        .describe('Create a new grey mannequin parts art of this height instead of using `art`.'),
      template: z
        .string()
        .optional()
        .describe(
          'Skeleton (rig_templates lists them). Default: the one rig_split used, else humanoid-side.',
        ),
      rebuild: z
        .boolean()
        .optional()
        .describe('Rebuild an existing rig from scratch (the old rig.blend goes to rig/history/).'),
    }),
    async handler(ctx, i) {
      rigRunner(ctx)
      const store = artStore(ctx)
      let slug: string
      let template: RigTemplate
      let split: Awaited<ReturnType<typeof readSplit>>
      if (i.mannequin) {
        template = loadTemplate(i.template ?? 'humanoid-side', tplDir(ctx))
        const name = i.mannequin.name ?? 'character'
        const doc = buildMannequin(template, i.mannequin.height, name)
        slug = (await store.createProject({ name, doc, source: ctx.source })).slug
      } else {
        slug = await artSlug(ctx, i.art)
        split = await readSplit(ctx, slug)
        template = loadTemplate(i.template ?? split?.template ?? 'humanoid-side', tplDir(ctx))
      }
      return withRigLock(ctx, slug, async () => {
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
        const prepared = prepare(head.doc, template, undefined, split?.joints)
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
      })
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
      return withRigLock(ctx, slug, async () => {
        const spec = await requireSpec(ctx, slug)
        const r = await renderRig(ctx, slug, spec, { preview: i.preview })
        return { text: r.text, images: r.images, data: { art: slug, sprites: spec.sprites } }
      })
    },
  }),
  defineTool({
    name: 'rig_animate',
    title: 'Animate the rig',
    description:
      'Add motions written for this art (rig_motion_write; listed by rig_motions) to the rig, change their speed/amplitude, or remove animations; then re-render the sprites. Animations edited by hand in Blender are protected unless overwrite is true.',
    input: z.object({
      art: artArg,
      add: z
        .array(
          z.object({
            motion: z.string().describe('Motion id from rig_motions'),
            name: z
              .string()
              .regex(/^[a-z][a-z0-9_-]{0,31}$/)
              .optional()
              .describe('Animation name (default: the motion id)'),
            speed: z.number().positive().optional(),
            amplitude: z.number().positive().optional(),
          }),
        )
        .optional(),
      remove: z.array(z.string()).optional().describe('Animation names to delete'),
      set: z
        .array(
          z.object({
            name: z.string(),
            speed: z.number().positive().optional(),
            amplitude: z.number().positive().optional(),
          }),
        )
        .optional()
        .describe('Change speed/amplitude of existing animations'),
      overwrite: z.boolean().optional().describe('Allow set to replace an animation edited in Blender'),
      preview: rigPreviewArg,
    }),
    async handler(ctx, i) {
      if (!i.add?.length && !i.remove?.length && !i.set?.length)
        throw new ToolError('INVALID', 'nothing to do: give add, remove or set')
      const slug = await artSlug(ctx, i.art)
      return withRigLock(ctx, slug, async () => {
        let spec = await requireSpec(ctx, slug)
        const head = await prepareHead(ctx, slug, spec)
        const parts = head.prepared.parts.map((p) => p.id)
        const extra = projectMotionDirs(ctx, slug)
        if (i.set?.length) {
          // Hand edits saved in Blender since the last job only show up in a read-back.
          const peek = await runRigJob(
            ctx,
            slug,
            { canvas: spec.canvas, scale: RIG_SCALE, root: head.prepared.root },
            { save: false },
          )
          spec = syncSpec(spec, peek, spec.partsVersion)
          await writeRigSpec(ctx, slug, spec)
        }
        const motionOf = (id: string): Motion => {
          const item = findMotion(spec.template, id, extra)
          if (!item) throw new ToolError('NOT_FOUND', `motion "${id}" not found (see rig_motions)`)
          if (item.source === 'library')
            throw new ToolError(
              'INVALID',
              `"${id}" is an example motion: write it for this art with rig_motion_write (example: "${id}")`,
            )
          return item.motion
        }
        const resolve = (m: Motion, a: Pick<RigAnimation, 'name' | 'speed' | 'amplitude'>) => {
          try {
            const o = { name: a.name, speed: a.speed, amplitude: a.amplitude, parts }
            return resolveMotion(m, o, head.prepared.template)
          } catch (e) {
            throw new ToolError('INVALID', (e as Error).message)
          }
        }
        for (const name of i.remove ?? [])
          if (!spec.animations.some((a) => a.name === name))
            throw new ToolError('NOT_FOUND', `no animation "${name}"`)
        const animations = spec.animations.filter((a) => !i.remove?.includes(a.name))
        const setActions: RigJobAction[] = []
        for (const s of i.set ?? []) {
          const at = animations.findIndex((a) => a.name === s.name)
          if (at < 0) throw new ToolError('NOT_FOUND', `no animation "${s.name}"`)
          const a = animations[at]
          if (a.edited && !i.overwrite)
            throw new ToolError(
              'CONFLICT',
              `${a.name} was edited in Blender: pass overwrite: true to replace it`,
            )
          if (!a.motion)
            throw new ToolError('INVALID', `${a.name} was made in Blender and has no motion to re-apply`)
          const next: RigAnimation = {
            ...a,
            speed: s.speed ?? a.speed,
            amplitude: s.amplitude ?? a.amplitude,
            edited: false,
            keyHash: undefined,
          }
          setActions.push(resolve(motionOf(a.motion), next))
          animations[at] = next
        }
        for (const add of i.add ?? []) {
          const name = add.name ?? add.motion
          if (animations.some((a) => a.name === name))
            throw new ToolError('CONFLICT', `animation "${name}" exists: pick another name or use set`)
          const next: RigAnimation = {
            name,
            motion: add.motion,
            speed: add.speed ?? 1,
            amplitude: add.amplitude ?? 1,
            edited: false,
          }
          setActions.push(resolve(motionOf(add.motion), next))
          animations.push(next)
        }
        const r = await renderRig(
          ctx,
          slug,
          { ...spec, animations },
          { preview: i.preview, setActions, removeActions: i.remove, prepared: head },
        )
        return { text: r.text, images: r.images, data: { art: slug, sprites: spec.sprites } }
      })
    },
  }),
  defineTool({
    name: 'rig_motions',
    title: 'List rig motions',
    description:
      "List this art's own motions (rig/motions/*.json, usable with rig_animate) and the example motions (read them with rig_motion_write example) for a rig template.",
    input: z.object({ template: z.string().optional(), art: artArg }),
    annotations: { readOnly: true },
    async handler(ctx, i) {
      let template = i.template
      let dirs: string[] = []
      const slug = i.art ?? ctx.session.activeProject
      if (slug && ctx.arts && (await ctx.arts.hasProject(slug))) {
        template ??= (await readRigSpec(ctx, slug))?.template ?? (await readSplit(ctx, slug))?.template
        dirs = projectMotionDirs(ctx, slug)
      }
      template ??= 'humanoid-side'
      loadTemplate(template, tplDir(ctx))
      const items = listMotions(template, dirs)
      const line = ({ motion: m }: (typeof items)[number]) =>
        `${m.id}: ${m.description} (${m.length} frames @${m.fps} fps${m.loop ? ', loop' : ''})`
      const own = items.filter((m) => m.source === 'project')
      let examples = items.filter((m) => m.source === 'library')
      const lines = own.length ? own.map(line) : [`No motions written for this art yet (${template}).`]
      if (examples.length) lines.push('Examples (read with rig_motion_write example):', ...examples.map(line))
      else if (template !== EXAMPLE_TEMPLATE) {
        // A skeleton the AI wrote has no examples of its own: the humanoid ones still show the format.
        examples = listMotions(EXAMPLE_TEMPLATE)
        lines.push(
          `Examples from ${EXAMPLE_TEMPLATE} (read with rig_motion_write example):`,
          ...examples.map(line),
        )
      }
      return { text: lines.join('\n'), data: items.map((m) => ({ id: m.motion.id, source: m.source })) }
    },
  }),
  defineTool({
    name: 'rig_motion_write',
    title: 'Write a rig motion',
    description:
      "Write a motion for this art's rig from the user's request (every motion rig_animate uses comes from here), or with `example` read an example motion (walk, run, idle, jump, attack-slash, hurt) to learn the format; for a standard move, start from the example and adapt it. Angles are degrees in the picture plane, clockwise positive; the character faces right; rest pose = as drawn, limbs hanging down. Upper arm/leg negative = forward; knees ≥ 0, elbows ≤ 0. Limits: knee -5..150, elbow -150..5, head ±45, torso ±90, upper leg -120..90, upper arm -230..130. `bob` lifts the body in px. Key frame 0 must list every part; 12 fps; 4–12 keys: block the extreme poses first, then breakdowns, with anticipation and follow-through. A loop ends near its first pose. Read the pose sheet and warnings, fix and write again (at most 3 rounds), then apply it with rig_animate right away and show the result. Another skeleton (rig_template_write): key its own part ids within its limits; wings flap about ±20–35°, tails sway ±10°.",
    input: z.object({
      art: artArg,
      example: z.string().optional().describe('Motion id to read as an example (library or this art)'),
      prompt: z.string().min(1).max(500).optional().describe("The user's request, stored with the motion"),
      motion: z
        .object({
          id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
          name: z.string().min(1),
          description: z.string(),
          loop: z.boolean(),
          fps: z.number().int().min(1).max(60),
          length: z.number().int().min(1).max(120),
          keys: z.array(
            z.object({
              f: z.number().int().min(0),
              rot: z.record(z.string(), z.number()).default({}),
              bob: z.number().int().optional(),
              note: z.string().optional(),
            }),
          ),
          rootMotion: z.object({ dx: z.number() }).optional(),
        })
        .optional(),
      overwrite: z.boolean().optional().describe('Replace a motion made by hand with the same id'),
    }),
    async handler(ctx, i) {
      if (!i.example === !i.motion) throw new ToolError('INVALID', 'give either example or motion')
      if (i.example) {
        let template = 'humanoid-side'
        let dirs: string[] = []
        const slug = i.art ?? ctx.session.activeProject
        if (slug && ctx.arts && (await ctx.arts.hasProject(slug))) {
          template =
            (await readRigSpec(ctx, slug))?.template ?? (await readSplit(ctx, slug))?.template ?? template
          dirs = projectMotionDirs(ctx, slug)
        }
        const own = findMotion(template, i.example, dirs)
        // A skeleton the AI wrote has no examples of its own: the humanoid ones still show the format.
        const borrowed = own ? undefined : findMotion(EXAMPLE_TEMPLATE, i.example)
        const item = own ?? borrowed
        if (!item) {
          const known = [...listMotions(template, dirs), ...listMotions(EXAMPLE_TEMPLATE)].map(
            (m) => m.motion.id,
          )
          throw new ToolError(
            'NOT_FOUND',
            `no motion "${i.example}"; known: ${[...new Set(known)].join(', ')}`,
          )
        }
        const note = borrowed
          ? `\n(example from ${EXAMPLE_TEMPLATE}: rename the parts to this skeleton)`
          : item.source === 'library'
            ? '\n(example)'
            : ''
        return { text: JSON.stringify(item.motion, null, 2) + note, data: { id: item.motion.id } }
      }
      const motion = i.motion!
      if (!i.prompt) throw new ToolError('INVALID', "motion needs prompt: the user's request")
      const slug = await artSlug(ctx, i.art)
      return withRigLock(ctx, slug, async () => {
        const spec = await readRigSpec(ctx, slug)
        const template = loadTemplate(
          spec?.template ?? (await readSplit(ctx, slug))?.template ?? 'humanoid-side',
          tplDir(ctx),
        )
        const rig = spec
          ? (await prepareHead(ctx, slug, spec)).prepared
          : await unriggedFigure(ctx, slug, template)
        // Far-side limbs a rig_create would derive must be keyed too.
        const have = new Set(rig.parts.map((p) => p.id))
        const parts = template.parts
          .filter((t) => have.has(t.id) || (t.farSideOf && have.has(t.farSideOf)))
          .map((t) => t.id)
        const parsed = MotionSchema.safeParse({
          schema: 1,
          template: template.id,
          ...motion,
          generated: { by: 'ai', prompt: i.prompt, at: new Date().toISOString() },
        })
        if (!parsed.success) {
          const issue = parsed.error.issues[0]
          throw new ToolError('INVALID', `motion ${issue?.path.join('.')}: ${issue?.message}`)
        }
        const m = parsed.data
        try {
          resolveMotion(m, { name: m.id, parts }, template)
        } catch (e) {
          throw new ToolError('INVALID', (e as Error).message)
        }
        const dir = projectMotionDirs(ctx, slug)[0]
        const file = join(dir, `${m.id}.json`)
        // rig_animate finds motions by id, so another file holding this id would shadow (or be shadowed by) this one.
        const twin = listMotions(template.id, [dir]).find(
          (x) => x.source === 'project' && x.motion.id === m.id && resolve(x.file) !== resolve(file),
        )
        if (twin)
          throw new ToolError(
            'CONFLICT',
            `rig/motions/${basename(twin.file)} already defines motion "${m.id}": choose another id`,
          )
        if (existsSync(file) && !i.overwrite) {
          const old = JSON.parse(readFileSync(file, 'utf8')) as { generated?: unknown }
          if (!old.generated)
            throw new ToolError(
              'CONFLICT',
              `rig/motions/${m.id}.json was made by hand: pass overwrite to replace it`,
            )
        }
        const check = checkMotion(m, rig)
        if (check.errors.length)
          throw new ToolError('INVALID', `motion not saved:\n- ${check.errors.join('\n- ')}`)
        mkdirSync(dir, { recursive: true })
        writeFileSync(file, `${JSON.stringify(m, null, 2)}\n`)
        const using = spec?.animations.find((a) => a.motion === m.id)
        const next = !spec
          ? `Run rig_create first, then rig_animate add [{ motion: "${m.id}" }].`
          : using
            ? `rig_animate set [{ name: "${using.name}" }] re-applies it.`
            : `Apply it now: rig_animate add [{ motion: "${m.id}" }], then show the result.`
        const lines = [`Saved ${m.id} (${m.length} frames @ ${m.fps} fps) to rig/motions/${m.id}.json.`]
        if (check.warnings.length) lines.push('Warnings:', ...check.warnings.map((w) => `- ${w}`))
        lines.push(next)
        const png = encodePng(renderPoseSheet(m, rig, check.flagged))
        return {
          text: lines.join('\n'),
          images: [{ png, alt: 'pose sheet' }],
          data: { file: `rig/motions/${m.id}.json`, warnings: check.warnings },
        }
      })
    },
  }),
  defineTool({
    name: 'rig_open',
    title: 'Open the rig in Blender',
    description:
      "Open this art's rig.blend in the Blender window (a sprites art opens its parts rig), optionally on one animation, to pose by hand. Saving in Blender re-renders the sprites; while it is open, rig changes from Squarel that would save rig.blend are refused.",
    input: z.object({
      art: artArg,
      animation: z.string().optional().describe('Animation to show (default: whatever the file had)'),
    }),
    async handler(ctx, i) {
      let slug = await artSlug(ctx, i.art)
      let spec = await readRigSpec(ctx, slug)
      if (!spec) {
        const parts = (await artStore(ctx).readHead(slug)).doc.meta.rig?.parts
        if (parts && (await artStore(ctx).hasProject(parts))) {
          slug = parts
          spec = await readRigSpec(ctx, slug)
        }
      }
      if (!spec) throw new ToolError('NOT_FOUND', `no rig for ${slug}: run rig_create`)
      // Saving in Blender re-renders and writes this art: refuse before opening a window.
      await artStore(ctx).assertArtWritable(slug)
      const names = spec.animations.map((a) => a.name)
      if (i.animation && !names.includes(i.animation))
        throw new ToolError(
          'NOT_FOUND',
          `no animation "${i.animation}"; the rig has: ${names.join(', ') || 'none'}`,
        )
      const open = blenderOpen(ctx, slug)
      if (open) return { text: `rig.blend of ${slug} is already open in Blender (pid ${open.pid}).` }
      return withRigLock(ctx, slug, async () => {
        const blend = artStore(ctx).projectPath(slug, 'rig', 'rig.blend')
        let opened: { pid: number; image: string }
        try {
          opened = await rigRunner(ctx).openGui(blend, { animation: i.animation })
        } catch (e) {
          throw new ToolError('UNAVAILABLE', (e as Error).message)
        }
        const { pid } = opened
        markBlenderOpen(ctx, slug, pid, opened.image)
        return {
          text: `Opened ${slug}/rig/rig.blend in Blender${i.animation ? ` on ${i.animation}` : ''}. Save there (Ctrl+S) and the sprites re-render; while it is open, rig changes from Squarel are refused.`,
          data: { art: slug, pid },
        }
      })
    },
  }),
  defineTool({
    name: 'rig_templates',
    title: 'List rig templates',
    description: 'List rig templates and the layer names a parts art needs for each.',
    input: z.object({}),
    annotations: { readOnly: true },
    async handler(ctx) {
      const lines = listTemplateItems(tplDir(ctx)).map(({ template: t, source }) => {
        const required = t.parts.filter((p) => !p.optional && !p.farSideOf).map((p) => p.id)
        const optional = t.parts.filter((p) => p.optional).map((p) => p.id)
        const far = t.parts.filter((p) => p.farSideOf).map((p) => p.id)
        const opt = optional.length ? ` (optional: ${optional.join(', ')})` : ''
        const gen = far.length ? ` Generated if missing: ${far.join(', ')}.` : ''
        const own = source === 'project' ? ' (project)' : ''
        return `${t.id}: ${t.name}${own}. Layers: ${required.join(', ')}${opt}.${gen}`
      })
      for (const b of projectTemplateFiles(tplDir(ctx)))
        if ('error' in b)
          lines.push(`${b.id}: (invalid: ${b.error}) — fix it with rig_template_write overwrite`)
      lines.push('Any other creature: write its skeleton with rig_template_write.')
      return { text: lines.join('\n') }
    },
  }),
  defineTool({
    name: 'rig_template_write',
    title: 'Write a rig skeleton',
    description: [
      'Write the skeleton (rig template) for any creature: dragon, horse, slime, bird… Then rig_split cuts the art into these parts and rig_create rigs it. With `example` read a built-in skeleton to learn the format.',
      'Each part: id (lowercase, a-z0-9_), parent (null = hangs from the root), joint rule (top/bottom/hip; rig_split gives the real joint points), order (draw order, higher = in front), static: true for a shadow or anything that must stay on the ground.',
      '`root`: the body part everything hangs from. `ground`: the parts that touch the ground (feet; they set the pivot). `limits`: degrees each part may turn, relative to its parent.',
      'Name parts by role: torso, neck, head, jaw, wing_f/wing_b (near/far side), leg_f/leg_b, tail_1..tail_3, shadow. A front view (S/N) usually needs its own skeleton with left/right parts (wing_l, wing_r).',
      'Saved in the project (.squarel/rig-templates/<id>.json) and shared by every view of the creature. Decide the parts yourself from the picture.',
    ].join(' '),
    input: z.object({
      example: z.string().optional().describe('Built-in skeleton id to read as an example'),
      template: z.record(z.string(), z.unknown()).optional().describe('The skeleton, schema 1'),
      overwrite: z.boolean().optional().describe("Replace this project's skeleton with the same id"),
    }),
    async handler(ctx, i) {
      if (!i.example === !i.template) throw new ToolError('INVALID', 'give either example or template')
      if (i.example) {
        const t = loadTemplate(i.example, tplDir(ctx))
        const { mannequin: _m, ...shown } = t
        return { text: `${JSON.stringify(shown, null, 2)}\n(example)`, data: { id: t.id } }
      }
      const dir = tplDir(ctx)
      if (!dir) throw new ToolError('NO_PROJECT', NO_PROJECT_TEXT)
      artStore(ctx).assertWritable()
      const parsed = TemplateSchema.safeParse({ schema: 1, ...i.template })
      if (!parsed.success) {
        const issue = parsed.error.issues[0]
        throw new ToolError('INVALID', `skeleton ${issue?.path.join('.')}: ${issue?.message}`)
      }
      const t = parsed.data
      const errors = checkTemplate(t)
      if (errors.length) throw new ToolError('INVALID', `skeleton not saved:\n- ${errors.join('\n- ')}`)
      if (isBuiltinTemplate(t.id))
        throw new ToolError('CONFLICT', `"${t.id}" is a built-in skeleton: choose another id`)
      const file = join(dir, `${t.id}.json`)
      if (existsSync(file) && !i.overwrite)
        throw new ToolError(
          'CONFLICT',
          `skeleton "${t.id}" exists in this project: pass overwrite to replace it`,
        )
      const replacing = existsSync(file)
      mkdirSync(dir, { recursive: true })
      writeFileSync(file, `${JSON.stringify(t, null, 2)}\n`)
      const ground = groundOf(t)
      // Rigs keep the bones they were built with: name the ones this new skeleton leaves behind.
      const rigs: string[] = []
      if (replacing)
        for (const p of await artStore(ctx).listProjects())
          if ((await readRigSpec(ctx, p.slug).catch(() => undefined))?.template === t.id) rigs.push(p.slug)
      return {
        text: [
          `Saved skeleton "${t.id}" (${t.parts.length} parts, root ${rootOf(t)}, ground ${ground.join(', ') || 'none'}) to .squarel/rig-templates/${t.id}.json.`,
          ...(rigs.length
            ? [`Rigs built from it: ${rigs.join(', ')}. Rebuild each with rig_create { rebuild: true }.`]
            : []),
          `Next: canvas_view with coords, then rig_split { art, template: "${t.id}", parts: [{ id, polygon, joint }] } (front-most part first).`,
        ].join('\n'),
        data: { id: t.id, file },
      }
    },
  }),
]

/** The art's own figure when its layers are named after the template's parts, else the 64 px mannequin. */
async function unriggedFigure(ctx: ToolContext, slug: string, template: RigTemplate): Promise<PreparedRig> {
  const joints = (await readSplit(ctx, slug))?.joints
  try {
    return prepareRig((await artStore(ctx).readHead(slug)).doc, template, undefined, joints)
  } catch (e) {
    if (!template.mannequin) throw new ToolError('INVALID', `${slug}: ${(e as Error).message}`)
    return mannequinRig(template)
  }
}

/** Evenly spaced bright hues, one per part, for the rig_split preview. */
function partHues(n: number): [number, number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const h = (i * 360) / n
    const f = (k: number) => {
      const x = (k + h / 60) % 6
      return Math.round(255 * (1 - 0.75 * Math.max(0, Math.min(x, 4 - x, 1))))
    }
    return [f(5), f(3), f(1)]
  })
}

const pointArg = z.tuple([z.number(), z.number()])

const rigSplitTool = defineTool({
  name: 'rig_split',
  title: 'Cut a picture into rig parts',
  description: [
    'Cut a picture drawn in one piece (an AI image, a photo conversion) into a parts art with one layer per skeleton part, ready for rig_create. The picture itself is not changed; the parts art is "<art>-parts" (splitting again updates it).',
    'First look at the art with canvas_view (coords: true, size ≥ 512). For each part give a polygon around it and its joint (where it turns: shoulder of a wing, base of the neck or tail, hip of a leg), in art pixels. List parts front-most first: a pixel goes to the first polygon holding its centre; pixels no polygon holds go to the nearest part.',
    'Each parent also keeps its child pixels within `overlap` px of the joint, so turning opens no hole. Check the returned colour map yourself and split again with better polygons when a part took pixels it should not.',
  ].join(' '),
  input: z.object({
    art: artArg,
    template: z.string().describe('Skeleton id (rig_template_write / rig_templates)'),
    parts: z
      .array(
        z.object({
          id: z.string(),
          polygon: z.array(pointArg).min(3).max(64),
          joint: pointArg,
        }),
      )
      .min(1)
      .max(40),
    overlap: z.number().int().min(0).max(16).default(4),
    into: z.string().optional().describe('Name of the parts art (default "<art>-parts")'),
  }),
  async handler(ctx, i) {
    const store = artStore(ctx)
    const slug = await artSlug(ctx, i.art)
    const template = loadTemplate(i.template, tplDir(ctx))
    const { doc } = await store.readHead(slug)
    let r: ReturnType<typeof splitParts>
    try {
      r = splitParts(doc, template, i.parts, { overlap: i.overlap })
    } catch (e) {
      throw new ToolError('INVALID', `not split: ${(e as Error).message}`)
    }
    const info = await store.info(slug)
    // slugify cuts at 48 characters: build "<id>-parts" from a shortened id so it never folds back
    // onto the picture's own id.
    const target = i.into ? slugify(i.into) : `${slug.slice(0, 42)}-parts`
    if (target === slug)
      throw new ToolError('CONFLICT', `the parts art cannot be ${slug} itself: pass another into`)
    const name = i.into ?? `${info.name} · parts`
    r.doc.meta = { ...r.doc.meta, title: name }
    const existing = (await store.hasProject(target)) ? await readSplit(ctx, target) : undefined
    if ((await store.hasProject(target)) && existing?.from !== slug)
      throw new ToolError(
        'CONFLICT',
        `art "${target}" exists and was not cut from ${slug}: pass into with another name`,
      )
    if (existing) {
      const head = await store.readHead(target)
      await store.commit(target, {
        baseVersion: head.versionId,
        doc: r.doc,
        source: ctx.source,
        label: `rig_split from ${slug}`,
      })
    } else await store.createProject({ name, doc: r.doc, source: ctx.source, slug: target })
    const joints = Object.fromEntries(i.parts.map((p) => [p.id, p.joint]))
    await writeSplit(ctx, target, { template: template.id, from: slug, joints })
    const rigged = !!(await readRigSpec(ctx, target))
    ctx.session.activeProject = target

    const hues = partHues(i.parts.length)
    const rgba = new Uint8ClampedArray(doc.width * doc.height * 4)
    r.owner.forEach((k, j) => {
      if (k >= 0) rgba.set([...hues[k], 255], j * 4)
    })
    const map = renderRGBA({ data: rgba, width: doc.width, height: doc.height }, { maxSide: 512 })
    const legend = i.parts.map((p, k) => `${p.id} = rgb(${hues[k].join(',')})`).join(', ')
    const counts = i.parts.map((p) => `${p.id} ${r.counts[p.id]} px`).join(', ')
    const lines = [
      `Split ${slug} into ${target} (${i.parts.length} parts): ${counts}.`,
      ...(r.unowned ? [`${r.unowned} px no polygon held went to the nearest part.`] : []),
      ...r.warnings.map((w) => `Warning: ${w}`),
      `Colour map: ${legend}.`,
      rigged
        ? `Next: rig_create { art: "${target}", rebuild: true } (its rig still has the old parts and joints).`
        : `Next: rig_create { art: "${target}" } (skeleton ${template.id} and these joints are used).`,
    ]
    return {
      text: lines.join('\n'),
      images: [{ png: encodePng(map), alt: `parts of ${target}` }],
      data: { art: target, counts: r.counts },
    }
  },
})

/** One rig job at a time per parts art: parallel calls would race on rig.blend and rig.json. */
async function withRigLock<T>(ctx: ToolContext, slug: string, fn: () => Promise<T>): Promise<T> {
  const dir = artStore(ctx).projectPath(slug, 'rig')
  mkdirSync(dir, { recursive: true })
  // A Blender job may run for minutes: wait that long, and never break a live holder's lock early.
  return withLock(join(dir, '.lock'), fn, { staleMs: 15 * 60_000, timeoutMs: 15 * 60_000 })
}

rigTools.push(rigSplitTool)
