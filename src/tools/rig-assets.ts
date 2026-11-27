import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../config.ts'
import { type Motion, MotionSchema, type RigTemplate, TemplateSchema } from '../shared/rig.ts'
import { ToolError } from './types.ts'

export const RIG_ASSETS = join(REPO_ROOT, 'assets', 'rig')

export interface MotionItem {
  motion: Motion
  source: 'library' | 'project'
  file: string
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new ToolError('INVALID', `${file}: ${(e as Error).message}`)
  }
}

export function listTemplates(): RigTemplate[] {
  const dir = join(RIG_ASSETS, 'templates')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((id) => existsSync(join(dir, id, 'template.json')))
    .map((id) => loadTemplate(id))
}

export function loadTemplate(id: string): RigTemplate {
  const file = join(RIG_ASSETS, 'templates', id, 'template.json')
  if (!/^[a-z0-9-]+$/.test(id) || !existsSync(file))
    throw new ToolError('NOT_FOUND', `rig template "${id}" not found. Use rig_templates to list them.`)
  const r = TemplateSchema.safeParse(readJson(file))
  if (!r.success) throw new ToolError('INVALID', `${file}: ${r.error.issues[0]?.message}`)
  return r.data
}

function motionsIn(dir: string, source: MotionItem['source'], template: string): MotionItem[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const file = join(dir, f)
      const r = MotionSchema.safeParse(readJson(file))
      if (!r.success) {
        const i = r.error.issues[0]
        throw new ToolError('INVALID', `motion ${f}: ${i?.path.join('.')} ${i?.message}`)
      }
      return { motion: r.data, source, file }
    })
    .filter((m) => m.motion.template === template)
}

/** Library motions first, then project motions (later dirs win on id clashes in findMotion). */
export function listMotions(template: string, extraDirs: string[] = []): MotionItem[] {
  return [
    ...motionsIn(join(RIG_ASSETS, 'motions', template), 'library', template),
    ...extraDirs.flatMap((d) => motionsIn(d, 'project', template)),
  ]
}

export function findMotion(template: string, id: string, extraDirs: string[] = []): MotionItem | undefined {
  return listMotions(template, extraDirs)
    .filter((m) => m.motion.id === id)
    .at(-1)
}

/** A motion exported from rig.blend: keep the human-written fields, take timing and keys, drop review. */
export function mergeExportedMotion(
  existing: Motion | undefined,
  exported: { fps: number; length: number; keys: Motion['keys'] },
  id: string,
  template: string,
): Motion {
  const { reviewed: _drop, ...rest } = existing ?? {
    schema: 1 as const,
    id,
    template,
    name: id,
    description: '',
    loop: false,
    params: { speed: [0.5, 2] as [number, number], amplitude: [0.5, 1.5] as [number, number] },
    keys: [],
  }
  return MotionSchema.parse({
    ...rest,
    id,
    template,
    fps: exported.fps,
    length: exported.length,
    keys: exported.keys,
  })
}
