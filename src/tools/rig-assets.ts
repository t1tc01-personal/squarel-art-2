import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../config.ts'
import { checkTemplate, TEMPLATE_ID } from '../core/rig/template-check.ts'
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

/** Skeletons written for a project (rig_template_write): `<project>/.squarel/rig-templates/<id>.json`. */
export const projectTemplatesDir = (home: string) => join(home, '.squarel', 'rig-templates')

const builtinFile = (id: string) => join(RIG_ASSETS, 'templates', id, 'template.json')

export const isBuiltinTemplate = (id: string) => TEMPLATE_ID.test(id) && existsSync(builtinFile(id))

export interface TemplateItem {
  template: RigTemplate
  source: 'library' | 'project'
}

/** A project skeleton file that no longer loads (a hand edit): listed, never hiding the others. */
export interface BrokenTemplate {
  id: string
  error: string
}

export function listTemplateItems(projectDir?: string): TemplateItem[] {
  const dir = join(RIG_ASSETS, 'templates')
  const lib = existsSync(dir)
    ? readdirSync(dir)
        .filter((id) => existsSync(join(dir, id, 'template.json')))
        .map((id) => ({ template: loadTemplate(id), source: 'library' as const }))
    : []
  const own: TemplateItem[] = []
  for (const b of projectTemplateFiles(projectDir)) if ('template' in b) own.push(b)
  return [...lib, ...own]
}

/** Every skeleton file of the project, loaded or with the reason it does not load. */
export function projectTemplateFiles(projectDir?: string): (TemplateItem | BrokenTemplate)[] {
  if (!projectDir || !existsSync(projectDir)) return []
  return readdirSync(projectDir)
    .filter((f) => f.endsWith('.json') && TEMPLATE_ID.test(f.slice(0, -5)))
    .sort()
    .map((f) => {
      const id = f.slice(0, -5)
      try {
        const template = loadTemplate(id, projectDir)
        if (template.id !== id) return { id, error: `its id is "${template.id}", not "${id}"` }
        return { template, source: 'project' as const }
      } catch (e) {
        return { id, error: (e as Error).message }
      }
    })
}

export function listTemplates(projectDir?: string): RigTemplate[] {
  return listTemplateItems(projectDir).map((i) => i.template)
}

/** A built-in skeleton, else one this project's AI wrote (`projectDir`). */
export function loadTemplate(id: string, projectDir?: string): RigTemplate {
  const own = projectDir ? join(projectDir, `${id}.json`) : undefined
  const file = existsSync(builtinFile(id)) ? builtinFile(id) : own
  if (!TEMPLATE_ID.test(id) || !file || !existsSync(file))
    throw new ToolError(
      'NOT_FOUND',
      `rig template "${id}" not found. Use rig_templates to list them, or write one with rig_template_write.`,
    )
  const r = TemplateSchema.safeParse(readJson(file))
  if (!r.success) throw new ToolError('INVALID', `${file}: ${r.error.issues[0]?.message}`)
  const errors = checkTemplate(r.data)
  if (errors.length) throw new ToolError('INVALID', `${file}: ${errors[0]}`)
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
