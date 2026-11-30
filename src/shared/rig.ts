import { z } from 'zod'

/** Render scale: Blender renders at canvas × RIG_SCALE, post-processing votes per RIG_SCALE² cell. */
export const RIG_SCALE = 8
/** Name of the locked layer that every render rewrites on a sprite art. */
export const RENDER_LAYER = 'render'
/** rig.blend backups kept in rig/history/. */
export const RIG_HISTORY_KEEP = 20
export const PART_ID = /^[a-z][a-z0-9_]{0,31}$/

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/)
const PartId = z.string().regex(PART_ID)
const Int = z.number().int()
const Pair = z.tuple([Int, Int])

export const JointRule = z.enum(['top', 'bottom', 'hip', 'parentHand'])
export type JointRule = z.infer<typeof JointRule>

export const TemplatePartSchema = z.object({
  id: PartId,
  parent: PartId.nullable(),
  joint: JointRule,
  order: Int.min(1).max(99),
  optional: z.boolean().default(false),
  farSideOf: PartId.optional(),
  /** Stays on the ground: never turns and never bobs (a shadow). */
  static: z.boolean().default(false),
})
export type TemplatePart = z.infer<typeof TemplatePartSchema>

const Zone = z.enum(['skin', 'cloth', 'metal'])
export const MannequinSchema = z.object({
  heights: z.array(z.number().int().positive()).min(1),
  palette: z.object({
    outline: Hex,
    skin: z.tuple([Hex, Hex]),
    cloth: z.tuple([Hex, Hex]),
    metal: z.tuple([Hex, Hex]),
  }),
  parts: z.record(z.string(), z.object({ zone: Zone, w: z.number().positive(), h: z.number().positive() })),
})
export type Mannequin = z.infer<typeof MannequinSchema>

export const TemplateSchema = z
  .object({
    schema: z.literal(1),
    id: z.string().min(1),
    name: z.string().min(1),
    parts: z.array(TemplatePartSchema).min(1),
    /** The part everything hangs from; its joint is the canvas centre. Default torso. */
    root: PartId.optional(),
    /** Parts that touch the ground: their bottom is the pivot, their joints the hips. Default leg_*. */
    ground: z.array(PartId).optional(),
    sockets: z.record(z.string(), z.string().regex(/^[a-z0-9_]+:(top|bottom|hand)$/)).default({}),
    /** Grey stand-in for rig_create without a parts art; skeletons written by AI have none. */
    mannequin: MannequinSchema.optional(),
    /** Joint limits in degrees, relative to the parent part. A part without one turns freely. */
    limits: z
      .record(
        PartId,
        z.tuple([z.number(), z.number()]).refine(([a, b]) => a <= b, { message: 'min must not exceed max' }),
      )
      .optional(),
  })
  .superRefine((t, ctx) => {
    const ids = new Set(t.parts.map((p) => p.id))
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (t.root !== undefined && !ids.has(t.root)) bad('root', `root "${t.root}" is not a part`)
    for (const g of t.ground ?? []) if (!ids.has(g)) bad('ground', `ground part "${g}" is not a part`)
  })
export type RigTemplate = z.infer<typeof TemplateSchema>

/** The template's root part (torso for the built-in humanoid). */
export const rootOf = (t: RigTemplate): string => t.root ?? 'torso'
/** Parts that stand on the ground: `ground`, else every leg_* part. */
export const groundOf = (t: RigTemplate): string[] =>
  t.ground ?? t.parts.map((p) => p.id).filter((id) => id.startsWith('leg_'))

export const MotionKeySchema = z.object({
  f: Int.min(0),
  rot: z.record(z.string(), z.number()).default({}),
  bob: Int.optional(),
  note: z.string().optional(),
})
export type MotionKey = z.infer<typeof MotionKeySchema>

export const MotionSchema = z
  .object({
    schema: z.literal(1),
    id: z.string().min(1),
    template: z.string().min(1),
    name: z.string().min(1),
    description: z.string(),
    loop: z.boolean(),
    fps: Int.min(1).max(60),
    length: Int.min(1).max(120),
    params: z
      .object({
        speed: z.tuple([z.number(), z.number()]).default([0.5, 2]),
        amplitude: z.tuple([z.number(), z.number()]).default([0.5, 1.5]),
      })
      .default({ speed: [0.5, 2], amplitude: [0.5, 1.5] }),
    keys: z.array(MotionKeySchema).min(1),
    rootMotion: z.object({ dx: z.number() }).optional(),
    reviewed: z.string().optional(),
    /** Set when an AI client wrote the motion from a user's request (rig_motion_write). */
    generated: z
      .object({ by: z.literal('ai'), prompt: z.string().min(1).max(500), at: z.string() })
      .optional(),
  })
  .refine((m) => m.keys.every((k) => k.f < m.length), { message: 'every key frame must be < length' })
export type Motion = z.infer<typeof MotionSchema>

export const RigAnimationSchema = z.object({
  name: z.string().min(1),
  motion: z.string().nullable(),
  speed: z.number().positive().default(1),
  amplitude: z.number().positive().default(1),
  edited: z.boolean().default(false),
  keyHash: z.string().optional(),
})
export type RigAnimation = z.infer<typeof RigAnimationSchema>

export const RigSpecSchema = z
  .object({
    schema: z.literal(1),
    template: z.string().min(1),
    parts: z.string().min(1),
    sprites: z.string().min(1),
    canvas: Int.positive(),
    offset: Pair,
    pivot: Pair,
    joints: z.record(z.string(), Pair),
    outline: z.record(z.string(), z.string().nullable()),
    animations: z.array(RigAnimationSchema),
    partsVersion: z.string(),
  })
  .refine((s) => s.canvas % 8 === 0 && s.canvas <= 256, {
    message: 'canvas must be a multiple of 8, at most 256',
  })
export type RigSpec = z.infer<typeof RigSpecSchema>

/** Stored on a sprite art's meta. Outer record keys are frame ids: sockets[frameId][socket], rootMotion[frameId]. */
export interface RigMeta {
  parts: string
  pivot: [number, number]
  sockets?: Record<string, Record<string, [number, number]>>
  rootMotion?: Record<string, [number, number]>
}

// Job contract, mirrored by integrations/blender/squarel_rig/job.py.

/** x, y, joint are in canvas px. */
export interface RigJobPart {
  id: string
  parent: string | null
  order: number
  png: string
  x: number
  y: number
  w: number
  h: number
  joint: [number, number]
  idColor: [number, number, number]
  /** Bone points up from the joint (the part lies above it). Missing: torso and head only. */
  up?: boolean
  /** The plane hangs from the armature object, not a bone: it never turns or bobs. */
  static?: boolean
}

export interface RigJobAction {
  name: string
  fps: number
  length: number
  loop: boolean
  keys: { f: number; rot: Record<string, number>; bob?: number }[]
}

export interface RigJob {
  schema: 1
  canvas: number
  scale: number
  root: [number, number]
  blendOut?: string
  parts?: RigJobPart[]
  sockets?: { name: string; part: string; at: [number, number] }[]
  setActions?: RigJobAction[]
  removeActions?: string[]
  render?: { outDir: string; actions?: string[] }
  exportMotion?: { action: string; out: string }
}

/** Paths are relative to render.outDir. */
export interface RigJobFrame {
  color: string
  id: string
  sockets: Record<string, [number, number]>
}

export interface RigJobResult {
  schema: 1
  blender: string
  engine: string
  seconds: number
  joints: Record<string, [number, number]>
  actions: { name: string; fps: number; length: number; loop: boolean; keyHash: string }[]
  renders?: Record<string, RigJobFrame[]>
  error?: string
}

export interface RigRunner {
  run(job: RigJob, o: { blend?: string; signal?: AbortSignal }): Promise<RigJobResult>
  /** Open the blend in Blender's window (detached), optionally on one action. */
  openGui(blend: string, o: { animation?: string }): Promise<{ pid: number; image: string }>
}
