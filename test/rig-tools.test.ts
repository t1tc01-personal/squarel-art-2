import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { celKey } from '../src/core/codec.ts'
import { addLayer, normalizeCels } from '../src/core/doc.ts'
import { CREATURE_SPLIT, CREATURE_TEMPLATE, creatureOnePiece, knightDoc } from '../src/core/rig/samples.ts'
import { silentLogger } from '../src/log.ts'
import { MockProvider } from '../src/providers/mock.ts'
import { RigSpecSchema } from '../src/shared/rig.ts'
import type { PixelDoc } from '../src/shared/types.ts'
import { createToolContext } from '../src/tools/context.ts'
import { runTool } from '../src/tools/registry.ts'
import { loadTemplate, RIG_ASSETS } from '../src/tools/rig-assets.ts'
import type { ToolContext, ToolResult } from '../src/tools/types.ts'
import { createFakeRigRunner } from './fakes/fake-rig-runner.ts'
import { makeProjectFolder, tempDir } from './helpers.ts'

let t: ReturnType<typeof tempDir>
let ctx: ToolContext
let fake: ReturnType<typeof createFakeRigRunner>

const call = (name: string, input: Record<string, unknown> = {}): Promise<ToolResult> =>
  runTool(name, input, ctx)
const expectCode = (p: Promise<unknown>, code: string) => expect(p).rejects.toMatchObject({ code })
const rigFile = (slug: string, ...rest: string[]) => ctx.arts!.projectPath(slug, 'rig', ...rest)

async function addArt(name: string, doc: PixelDoc): Promise<string> {
  return (await ctx.arts!.createProject({ name, doc, source: 'claude' })).slug
}
function without(doc: PixelDoc, pred: (n: string) => boolean): PixelDoc {
  const gone = new Set(doc.layers.filter((l) => pred(l.name)).map((l) => l.id))
  doc.layers = doc.layers.filter((l) => !gone.has(l.id))
  for (const k of Object.keys(doc.cels)) if (gone.has(k.split(':')[0])) delete doc.cels[k]
  return doc
}

async function makeCtx(rig: ReturnType<typeof createFakeRigRunner> | null) {
  return createToolContext({
    projectStart: makeProjectFolder(t.dir),
    config: { dataDir: t.dir, imageProvider: 'mock' },
    providers: { mock: new MockProvider() },
    log: silentLogger,
    rig,
  })
}

beforeEach(async () => {
  t = tempDir()
  fake = createFakeRigRunner()
  ctx = await makeCtx(fake)
})
afterEach(() => t.cleanup())

describe('rig_template_write', () => {
  const tplFile = (id: string) => join(ctx.session.workspace!.home, '.squarel', 'rig-templates', `${id}.json`)
  const blob = () => structuredClone(CREATURE_TEMPLATE) as unknown as Record<string, unknown>

  it('returns a built-in skeleton as an example, and saves a checked one in the project', async () => {
    const ex = await call('rig_template_write', { example: 'humanoid-side' })
    expect(JSON.parse(ex.text.split('\n(example)')[0]).id).toBe('humanoid-side')
    const r = await call('rig_template_write', { template: blob() })
    expect(r.text).toContain('Saved skeleton "blob" (4 parts, root body, ground foot)')
    expect(JSON.parse(readFileSync(tplFile('blob'), 'utf8'))).toMatchObject({ id: 'blob', root: 'body' })
    expect((await call('rig_templates')).text).toMatch(/blob: Blob \(project\)/)
  })

  it('a new skeleton has no example motions yet: the humanoid ones show the format', async () => {
    await call('rig_template_write', { template: blob() })
    const pic = await addArt('blob', creatureOnePiece())
    await call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT })
    const ex = await call('rig_motion_write', { art: 'blob-parts', example: 'walk' })
    expect(ex.text.endsWith('\n(example from humanoid-side: rename the parts to this skeleton)')).toBe(true)
    expect((await call('rig_motions', { art: 'blob-parts' })).text).toContain(
      'Examples from humanoid-side (read with rig_motion_write example):',
    )
  })

  it('refuses a broken skeleton and writes nothing', async () => {
    const parts = (blob().parts as Record<string, unknown>[]).map((p) => ({ ...p }))
    const cases: Record<string, unknown>[] = [
      { ...blob(), parts: [...parts, { id: 'claw', parent: 'paw', joint: 'top', order: 7 }] },
      { ...blob(), parts: [{ ...parts[0], parent: 'wing' }, ...parts.slice(1)] },
      { ...blob(), parts: [...parts, { ...parts[1] }] },
      { ...blob(), limits: { tail: [0, 10] } },
      { ...blob(), root: 'tail' },
    ]
    for (const template of cases) await expectCode(call('rig_template_write', { template }), 'INVALID')
    expect(existsSync(tplFile('blob'))).toBe(false)
  })

  it('never replaces a built-in skeleton; replaces its own only with overwrite', async () => {
    await expectCode(call('rig_template_write', { template: { ...blob(), id: 'humanoid-side' } }), 'CONFLICT')
    await call('rig_template_write', { template: blob() })
    await expectCode(call('rig_template_write', { template: { ...blob(), name: 'B2' } }), 'CONFLICT')
    await call('rig_template_write', { template: { ...blob(), name: 'B2' }, overwrite: true })
    expect(JSON.parse(readFileSync(tplFile('blob'), 'utf8')).name).toBe('B2')
  })
})

describe('rig_split', () => {
  it('cuts a one-piece picture into a parts art, leaves the picture alone; rig_create uses its skeleton and joints', async () => {
    await call('rig_template_write', { template: structuredClone(CREATURE_TEMPLATE) })
    const pic = await addArt('blob', creatureOnePiece())
    const r = await call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT })
    expect(r.text).toMatch(
      /^Split blob into blob-parts \(4 parts\): wing 72 px, foot 24 px, body 144 px, shadow 34 px\./,
    )
    expect(r.images?.[0].alt).toBe('parts of blob-parts')
    expect((await ctx.arts!.readHead(pic)).versionId).toBe('v000001')
    const parts = (await ctx.arts!.readHead('blob-parts')).doc
    expect(parts.layers.map((l) => l.name)).toEqual(['shadow', 'foot', 'body', 'wing'])
    expect(JSON.parse(readFileSync(rigFile('blob-parts', 'split.json'), 'utf8'))).toMatchObject({
      template: 'blob',
      joints: { wing: [15, 7] },
    })

    await call('rig_create', { art: 'blob-parts' })
    const spec = RigSpecSchema.parse(JSON.parse(readFileSync(rigFile('blob-parts', 'rig.json'), 'utf8')))
    expect(spec.template).toBe('blob')
    const wing = fake.jobs[0].parts!.find((p) => p.id === 'wing')!
    expect(wing.joint).toEqual([15 + spec.offset[0], 7 + spec.offset[1]])
    expect(fake.jobs[0].parts!.find((p) => p.id === 'shadow')).toMatchObject({ static: true })
  })

  it('never writes over an art it did not make, nor over the picture itself', async () => {
    await call('rig_template_write', { template: structuredClone(CREATURE_TEMPLATE) })
    const pic = await addArt('blob', creatureOnePiece())
    const other = await addArt('blob-parts', creatureOnePiece())
    await expectCode(call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT }), 'CONFLICT')
    expect((await ctx.arts!.readHead(other)).versionId).toBe('v000001')
    // A 48-character id: "<id>-parts" would be cut back to the picture's own id.
    const long = await addArt('x'.repeat(48), creatureOnePiece())
    const r = await call('rig_split', { art: long, template: 'blob', parts: CREATURE_SPLIT })
    const target = (r.data as { art: string }).art
    expect(target).not.toBe(long)
    expect(target.endsWith('-parts')).toBe(true)
    expect((await ctx.arts!.readHead(long)).versionId).toBe('v000001')
  })

  it('after a rig exists, splitting again says to rebuild it', async () => {
    await call('rig_template_write', { template: structuredClone(CREATURE_TEMPLATE) })
    const pic = await addArt('blob', creatureOnePiece())
    await call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT })
    await call('rig_create', { art: 'blob-parts' })
    const again = await call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT, overlap: 2 })
    expect(again.text).toContain('Next: rig_create { art: "blob-parts", rebuild: true }')
    // Rewriting the skeleton names the rigs to rebuild.
    const w = await call('rig_template_write', {
      template: structuredClone(CREATURE_TEMPLATE),
      overwrite: true,
    })
    expect(w.text).toContain(
      'Rigs built from it: blob-parts. Rebuild each with rig_create { rebuild: true }.',
    )
  })

  it('a broken skeleton file does not hide the others', async () => {
    const dir = join(ctx.session.workspace!.home, '.squarel', 'rig-templates')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'bad.json'), '{"schema":1,"id":"bad","name":"Bad","parts":[]}')
    const r = await call('rig_templates')
    expect(r.text).toMatch(/^humanoid-side:/m)
    expect(r.text).toMatch(/^bad: \(invalid: /m)
  })

  it('splitting again updates the same parts art; a wrong split writes nothing', async () => {
    await call('rig_template_write', { template: structuredClone(CREATURE_TEMPLATE) })
    const pic = await addArt('blob', creatureOnePiece())
    await call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT })
    await call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT, overlap: 0 })
    expect((await ctx.arts!.readHead('blob-parts')).versionId).toBe('v000002')
    await expectCode(
      call('rig_split', { art: pic, template: 'blob', parts: CREATURE_SPLIT.slice(1) }),
      'INVALID',
    )
    expect((await ctx.arts!.readHead('blob-parts')).versionId).toBe('v000002')
    expect(await ctx.arts!.hasProject('blob-parts-2')).toBe(false)
  })
})

describe('rig_create', () => {
  it('builds a mannequin rig', async () => {
    const r = await call('rig_create', { mannequin: { height: 48 } })
    expect(r.text).toMatch(
      /^Rig ready for character \(humanoid-side, 10 parts, canvas \d+×\d+\)\. Sprites: character-sprites\./,
    )
    const spec = RigSpecSchema.parse(JSON.parse(readFileSync(rigFile('character', 'rig.json'), 'utf8')))
    expect(spec).toMatchObject({
      parts: 'character',
      sprites: 'character-sprites',
      template: 'humanoid-side',
    })
    expect(existsSync(rigFile('character', 'rig.blend'))).toBe(true)
    expect(existsSync(rigFile('character', '.rig.blend.tmp'))).toBe(false)
    expect(fake.jobs[0].parts).toHaveLength(10)
    expect(fake.jobs[0].sockets!.map((s) => s.name)).toEqual(['grip'])
    expect(readdirSync(rigFile('character', 'renders'))).toEqual([])
  })

  it('adds far-side limbs to a parts art that lacks them', async () => {
    const slug = await addArt(
      'knight',
      without(knightDoc(), (n) => n.includes('_b_')),
    )
    const r = await call('rig_create', { art: slug })
    expect(r.text).toMatch(/far-side/)
    const { versionId, doc } = await ctx.arts!.readHead(slug)
    expect(versionId).toBe('v000002')
    expect(doc.layers).toHaveLength(11)
  })

  it('refuses a second rig unless rebuild is set; rebuild keeps the old blend in history', async () => {
    const slug = await addArt('knight', knightDoc())
    await call('rig_create', { art: slug })
    await expectCode(call('rig_create', { art: slug }), 'CONFLICT')
    await call('rig_create', { art: slug, rebuild: true })
    expect(readdirSync(rigFile(slug, 'history'))).toHaveLength(1)
  })

  it('matches layer names loosely and names what is missing', async () => {
    const d = knightDoc()
    d.layers.find((l) => l.name === 'torso')!.name = 'Torso '
    await call('rig_create', { art: await addArt('loose', d) })
    const bad = await addArt(
      'bad',
      without(knightDoc(), (n) => n === 'torso'),
    )
    await expect(call('rig_create', { art: bad })).rejects.toMatchObject({
      code: 'INVALID',
      message: expect.stringMatching(/torso/),
    })
  })

  it('says how to get Blender when there is none', async () => {
    ctx = await makeCtx(null)
    await expectCode(call('rig_create', { mannequin: { height: 32 } }), 'UNAVAILABLE')
  })

  it('leaves rig.blend byte-identical when Blender fails', async () => {
    const slug = await addArt('knight', knightDoc())
    await call('rig_create', { art: slug })
    const before = readFileSync(rigFile(slug, 'rig.blend'))
    ctx.rig = createFakeRigRunner({ failWith: 'boom' })
    await expectCode(call('rig_create', { art: slug, rebuild: true }), 'PROVIDER')
    expect(Buffer.compare(readFileSync(rigFile(slug, 'rig.blend')), before)).toBe(0)
    expect(existsSync(rigFile(slug, '.rig.blend.tmp'))).toBe(false)
    expect(existsSync(rigFile(slug, 'history'))).toBe(false)
    expect(readdirSync(rigFile(slug, 'renders'))).toEqual([])
    expect(await ctx.arts!.hasProject(`${slug}-sprites`)).toBe(false)
  })

  it('refuses a sprites art that belongs to something else', async () => {
    const slug = await addArt('knight', knightDoc())
    await addArt('knight-sprites', knightDoc())
    await expectCode(call('rig_create', { art: slug }), 'CONFLICT')
  })
})

describe('rig_render', () => {
  it('needs a rig', async () => {
    const slug = await addArt('knight', knightDoc())
    await expectCode(call('rig_render', { art: slug }), 'NOT_FOUND')
  })

  it('has nothing to render without animations', async () => {
    const slug = await addArt('knight', knightDoc())
    await call('rig_create', { art: slug })
    const r = await call('rig_render', { art: slug })
    expect(r.text).toBe('Nothing to render: add a motion with rig_animate.')
    expect(await ctx.arts!.hasProject(`${slug}-sprites`)).toBe(false)
  })

  it('renders actions found in rig.blend and records them as edited', async () => {
    const slug = await addArt('knight', knightDoc())
    await call('rig_create', { art: slug })
    // Someone keyed an action by hand in Blender.
    const blend = rigFile(slug, 'rig.blend')
    const state = JSON.parse(readFileSync(blend, 'utf8'))
    state.actions.push({
      name: 'wave',
      fps: 10,
      length: 3,
      loop: false,
      keys: [
        { f: 0, rot: {}, bob: 0 },
        { f: 2, rot: {}, bob: -1 },
      ],
    })
    writeFileSync(blend, JSON.stringify(state))
    const r = await call('rig_render', { art: slug, preview: 128 })
    expect(r.text).toMatch(
      /^Rendered knight-sprites v000001: wave \d frames \(\d+ ms\)\. Outline gaps 0, clipped frames 0/,
    )
    expect(r.images).toHaveLength(1)
    const spec = RigSpecSchema.parse(JSON.parse(readFileSync(rigFile(slug, 'rig.json'), 'utf8')))
    expect(spec.animations).toEqual([expect.objectContaining({ name: 'wave', motion: null, edited: true })])
    const { doc } = await ctx.arts!.readHead(`${slug}-sprites`)
    expect(doc.layers.map((l) => [l.name, l.locked])).toEqual([['render', true]])
    expect(doc.frames.map((f) => f.id)).toEqual(['r-wave-0', 'r-wave-1'])
    expect(doc.frames.map((f) => f.durationMs)).toEqual([200, 100])
    expect(doc.meta.tags).toEqual([{ name: 'wave', from: 0, to: 1 }])
    expect(doc.meta.rig).toMatchObject({ parts: slug, pivot: [36, 51] })
    expect(doc.meta.rig!.sockets!['r-wave-1'].grip).toEqual([37, 41])
    expect(readdirSync(rigFile(slug, 'renders'))).toEqual([])
  })
})

describe('rig_animate, rig_motions, rig_templates', () => {
  const FIXTURES = join(import.meta.dirname, 'fixtures', 'rig', 'motions')

  async function knight(): Promise<string> {
    const slug = await addArt('knight', knightDoc())
    await call('rig_create', { art: slug })
    const dir = rigFile(slug, 'motions')
    mkdirSync(dir, { recursive: true })
    for (const f of ['run.json', 'attack.json']) copyFileSync(join(FIXTURES, f), join(dir, f))
    return slug
  }
  async function touchUp(sprites: string, frameId: string) {
    await ctx.arts!.withHead(sprites, 'editor', 'touch', (doc) => {
      const l = addLayer(doc, { name: 'touch' })
      normalizeCels(doc)
      doc.cels[celKey(l.id, frameId)][5] = 1
    })
  }
  const spriteDoc = async (slug: string) => (await ctx.arts!.readHead(`${slug}-sprites`)).doc
  const readSpec = (slug: string) =>
    RigSpecSchema.parse(JSON.parse(readFileSync(rigFile(slug, 'rig.json'), 'utf8')))

  it('adds motions and renders them with pivot and sockets', async () => {
    const slug = await knight()
    const r = await call('rig_animate', { art: slug, add: [{ motion: 'run' }, { motion: 'attack' }] })
    expect(r.text).toContain('Outline gaps 0')
    const doc = await spriteDoc(slug)
    expect(doc.meta.tags![0]).toEqual({ name: 'run', from: 0, to: 7 })
    expect(doc.meta.tags![1].name).toBe('attack')
    for (const f of doc.frames) expect(f.durationMs % 83).toBe(0)
    expect(doc.layers.find((l) => l.name === 'render')!.locked).toBe(true)
    expect(Object.keys(doc.meta.rig!.sockets!['r-run-0']).sort()).toEqual(['grip', 'tip'])
    expect(readSpec(slug).animations.map((a) => [a.name, a.edited])).toEqual([
      ['run', false],
      ['attack', false],
    ])
  })

  it('keeps hand touch-ups through a re-render', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    await touchUp(`${slug}-sprites`, 'r-run-0')
    await call('rig_render', { art: slug })
    const doc = await spriteDoc(slug)
    const touch = doc.layers.find((l) => l.name === 'touch')!
    expect(doc.cels[celKey(touch.id, 'r-run-0')][5]).toBe(1)
  })

  it('names the version holding touch-ups on removed frames', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }, { motion: 'attack' }] })
    await touchUp(`${slug}-sprites`, 'r-attack-0')
    const before = (await ctx.arts!.readHead(`${slug}-sprites`)).versionId
    const r = await call('rig_animate', { art: slug, remove: ['attack'] })
    expect(r.text).toContain(
      `Touch-ups on removed frames r-attack-0 are in version ${before} (restore_version).`,
    )
    expect((await spriteDoc(slug)).frames.every((f) => f.id.startsWith('r-run-'))).toBe(true)
  })

  it('protects actions edited in Blender unless overwrite is set', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    ctx.rig = createFakeRigRunner({
      actionsOverride: (a) => a.map((x) => (x.name === 'run' ? { ...x, keyHash: '0'.repeat(40) } : x)),
    })
    await expect(
      call('rig_animate', { art: slug, set: [{ name: 'run', speed: 1.5 }] }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('overwrite: true'),
    })
    await call('rig_animate', { art: slug, set: [{ name: 'run', speed: 1.5 }], overwrite: true })
    expect(readSpec(slug).animations[0]).toMatchObject({ name: 'run', speed: 1.5, edited: false })
  })

  it('records actions made in Blender', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    ctx.rig = createFakeRigRunner({
      actionsOverride: (a) => [
        ...a,
        { name: 'wave', fps: 12, length: 2, loop: false, keyHash: 'f'.repeat(40) },
      ],
    })
    await call('rig_render', { art: slug })
    expect(readSpec(slug).animations).toContainEqual(
      expect.objectContaining({ name: 'wave', motion: null, edited: true }),
    )
  })

  it('syncs changed parts into the rig without moving joints', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    const spec = readSpec(slug)
    const { versionId } = await ctx.arts!.withHead(slug, 'editor', 'recolor helmet', (doc) => {
      const head = doc.layers.find((l) => l.name === 'head')!
      const cel = doc.cels[celKey(head.id, doc.frames[0].id)]
      cel[10 * 48 + 22] = cel[10 * 48 + 23]
    })
    fake.jobs.length = 0
    await call('rig_render', { art: slug })
    expect(fake.jobs[0].parts).toHaveLength(11)
    expect(readSpec(slug)).toMatchObject({ partsVersion: versionId, joints: spec.joints })
  })

  it('refuses library examples in rig_animate and lists them as examples', async () => {
    const slug = await knight()
    await expect(call('rig_animate', { art: slug, add: [{ motion: 'walk' }] })).rejects.toMatchObject({
      code: 'INVALID',
      message: expect.stringContaining('rig_motion_write (example: "walk")'),
    })
    const r = await call('rig_motions', { art: slug })
    expect(r.text).toMatch(/^run: Spike run cycle, in place\. \(8 frames @12 fps, loop\)$/m)
    expect(r.text).toMatch(/^Examples \(read with rig_motion_write example\):/m)
    expect(r.text).toMatch(/^walk: /m)
    expect(r.text.indexOf('run:')).toBeLessThan(r.text.indexOf('Examples'))
  })

  it('serializes parallel calls on one rig: no animation is lost', async () => {
    const slug = await knight()
    await Promise.all([
      call('rig_animate', { art: slug, add: [{ motion: 'run' }] }),
      call('rig_animate', { art: slug, add: [{ motion: 'attack' }] }),
    ])
    expect(
      readSpec(slug)
        .animations.map((a) => a.name)
        .sort(),
    ).toEqual(['attack', 'run'])
    expect((await spriteDoc(slug)).meta.tags!.map((t) => t.name).sort()).toEqual(['attack', 'run'])
  })

  it('removing the last animation clears the rendered frames', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    await touchUp(`${slug}-sprites`, 'r-run-2')
    const before = (await ctx.arts!.readHead(`${slug}-sprites`)).versionId
    const r = await call('rig_animate', { art: slug, remove: ['run'] })
    expect(r.text).toContain('No animations left')
    expect(r.text).toContain(
      `Touch-ups on removed frames r-run-2 are in version ${before} (restore_version).`,
    )
    const doc = await spriteDoc(slug)
    expect(doc.frames).toHaveLength(1)
    expect(doc.frames[0].id.startsWith('r-')).toBe(false)
    expect(doc.meta.tags ?? []).toEqual([])
    expect(doc.meta.rig!.sockets).toBeUndefined()
  })

  it('warns when touch-ups sit on frames whose pose changed', async () => {
    const slug = await knight()
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    await touchUp(`${slug}-sprites`, 'r-run-1')
    const before = (await ctx.arts!.readHead(`${slug}-sprites`)).versionId
    const r = await call('rig_animate', { art: slug, set: [{ name: 'run', speed: 1.5 }] })
    expect(r.text).toContain(`Touch-ups on r-run-1 may no longer match the pose (previous: ${before}).`)
  })

  it('needs something to do, and refuses clashing names', async () => {
    const slug = await knight()
    await expectCode(call('rig_animate', { art: slug }), 'INVALID')
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    await expectCode(call('rig_animate', { art: slug, add: [{ motion: 'run' }] }), 'CONFLICT')
    await expectCode(call('rig_animate', { art: slug, remove: ['nope'] }), 'NOT_FOUND')
  })

  it('lists templates with their layers', async () => {
    const r = await call('rig_templates')
    expect(r.text).toContain('humanoid-side')
    expect(r.text).toContain('arm_f_upper')
    expect(r.text).toMatch(/optional: weapon/)
    expect(r.text).toMatch(/Generated if missing: arm_b_upper/)
  })
})

describe('rig_motion_write', () => {
  const allParts = loadTemplate('humanoid-side').parts.map((p) => p.id)
  const wave = {
    id: 'wave',
    name: 'Wave',
    description: 'Wave hello with the front hand',
    loop: false,
    fps: 12,
    length: 8,
    keys: [
      { f: 0, rot: Object.fromEntries(allParts.map((p) => [p, 0])), bob: 0 },
      { f: 4, rot: { arm_f_upper: -160, arm_f_lower: -30 } },
    ],
  }
  async function rigged(name = 'knight', doc = knightDoc()): Promise<string> {
    const slug = await addArt(name, doc)
    await call('rig_create', { art: slug })
    return slug
  }

  it('saves a checked motion with its prompt and returns a pose sheet', async () => {
    const slug = await rigged()
    const r = await call('rig_motion_write', { art: slug, prompt: 'vẫy tay chào', motion: wave })
    const saved = JSON.parse(readFileSync(rigFile(slug, 'motions', 'wave.json'), 'utf8'))
    expect(saved.generated).toMatchObject({ by: 'ai', prompt: 'vẫy tay chào' })
    expect(saved.template).toBe('humanoid-side')
    expect(r.images?.[0].alt).toBe('pose sheet')
    expect(r.text).toContain('Apply it now: rig_animate add [{ motion: "wave" }], then show the result.')
    await call('rig_animate', { art: slug, add: [{ motion: 'wave' }] })
  })
  it('writes nothing when a check fails', async () => {
    const slug = await rigged()
    const bad = { ...wave, keys: [...wave.keys, { f: 5, rot: { leg_f_lower: -60 } }] }
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: bad }), 'INVALID')
    expect(existsSync(rigFile(slug, 'motions', 'wave.json'))).toBe(false)
  })
  it('never replaces a hand-made motion without overwrite; may reuse an example id', async () => {
    const slug = await rigged()
    mkdirSync(rigFile(slug, 'motions'), { recursive: true })
    writeFileSync(
      rigFile(slug, 'motions', 'wave.json'),
      JSON.stringify({ schema: 1, template: 'humanoid-side', ...wave }),
    )
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: wave }), 'CONFLICT')
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave, overwrite: true })
    // Library motions are only examples: an art may have its own walk.
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: { ...wave, id: 'walk' } })
    expect(existsSync(rigFile(slug, 'motions', 'walk.json'))).toBe(true)
  })
  it('finds an existing motion by its id, not its file name', async () => {
    const slug = await rigged()
    mkdirSync(rigFile(slug, 'motions'), { recursive: true })
    writeFileSync(
      rigFile(slug, 'motions', 'zz-wave.json'),
      JSON.stringify({ schema: 1, template: 'humanoid-side', ...wave }),
    )
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: wave }), 'CONFLICT')
    expect(existsSync(rigFile(slug, 'motions', 'wave.json'))).toBe(false)
  })
  it("checks an art without a rig against its own parts: key 0 must list the art's weapon", async () => {
    const slug = await addArt('plain', knightDoc())
    const key0 = { ...wave.keys[0], rot: { ...wave.keys[0].rot } }
    delete (key0.rot as Record<string, number>).weapon
    const noWeapon = { ...wave, keys: [key0, wave.keys[1]] }
    await expect(call('rig_motion_write', { art: slug, prompt: 'x', motion: noWeapon })).rejects.toThrow(
      /weapon/,
    )
  })
  it('replaces its own earlier draft and says how to re-apply an animation that uses it', async () => {
    const slug = await rigged()
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
    await call('rig_animate', { art: slug, add: [{ motion: 'wave' }] })
    const r = await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
    expect(r.text).toContain('rig_animate set [{ name: "wave" }]')
  })
  it('returns a library example, and checks against the mannequin when the art has no rig', async () => {
    const ex = await call('rig_motion_write', { example: 'walk' })
    expect(ex.text.endsWith('\n(example)')).toBe(true)
    expect(JSON.parse(ex.text.split('\n(example)')[0]).id).toBe('walk')
    await expectCode(call('rig_motion_write', { example: 'nope' }), 'NOT_FOUND')
    const slug = await addArt('plain', knightDoc())
    const r = await call('rig_motion_write', { art: slug, prompt: 'x', motion: wave })
    expect(r.text).toContain('Run rig_create first')
  })
  it('accepts weapon keys on an art without a weapon layer', async () => {
    const slug = await rigged(
      'bare',
      without(knightDoc(), (n) => n === 'weapon'),
    )
    const keys = [...wave.keys, { f: 6, rot: { weapon: 20 } }]
    await call('rig_motion_write', { art: slug, prompt: 'x', motion: { ...wave, keys } })
  })
  it('refuses a key past the end, or a call with neither or both of example and motion', async () => {
    const slug = await addArt('knight', knightDoc())
    const late = { ...wave, keys: [...wave.keys, { f: 8, rot: {} }] }
    await expectCode(call('rig_motion_write', { art: slug, prompt: 'x', motion: late }), 'INVALID')
    expect(existsSync(rigFile(slug, 'motions', 'wave.json'))).toBe(false)
    await expectCode(call('rig_motion_write', { art: slug }), 'INVALID')
    await expectCode(call('rig_motion_write', { art: slug, motion: wave }), 'INVALID')
  })
})

describe('rig_open', () => {
  const FIXTURES = join(import.meta.dirname, 'fixtures', 'rig', 'motions')
  async function animated(): Promise<string> {
    const slug = await addArt('knight', knightDoc())
    await call('rig_create', { art: slug })
    mkdirSync(rigFile(slug, 'motions'), { recursive: true })
    copyFileSync(join(FIXTURES, 'run.json'), rigFile(slug, 'motions', 'run.json'))
    await call('rig_animate', { art: slug, add: [{ motion: 'run' }] })
    return slug
  }
  const marker = (slug: string) => rigFile(slug, '.blender-open.json')

  it('opens the rig in Blender once, on the asked animation, and records the window', async () => {
    const slug = await animated()
    const r = await call('rig_open', { art: slug, animation: 'run' })
    expect(fake.opened).toEqual([{ blend: rigFile(slug, 'rig.blend'), animation: 'run' }])
    expect(JSON.parse(readFileSync(marker(slug), 'utf8')).pid).toBe(process.pid)
    expect(r.text).toContain('Opened knight/rig/rig.blend in Blender on run.')
    const again = await call('rig_open', { art: slug })
    expect(fake.opened).toHaveLength(1)
    expect(again.text).toContain('already open in Blender')
  })
  it('opens the parts rig from its sprites art', async () => {
    const slug = await animated()
    await call('rig_open', { art: `${slug}-sprites` })
    expect(fake.opened[0].blend).toBe(rigFile(slug, 'rig.blend'))
  })
  it('refuses rig writes and rig_open on an art saved by a newer Squarel', async () => {
    const slug = await animated()
    const info = rigFile(slug, '..', 'project.json')
    writeFileSync(info, JSON.stringify({ ...JSON.parse(readFileSync(info, 'utf8')), format: 2 }))
    const before = readFileSync(rigFile(slug, 'rig.blend'))
    await expectCode(call('rig_animate', { art: slug, remove: ['run'] }), 'NEWER_FORMAT')
    expect(readFileSync(rigFile(slug, 'rig.blend'))).toEqual(before)
    await expectCode(call('rig_open', { art: slug }), 'NEWER_FORMAT')
    expect(fake.opened).toHaveLength(0)
    expect(existsSync(marker(slug))).toBe(false)
  })
  it('needs a rig and a known animation', async () => {
    const plain = await addArt('plain', knightDoc())
    await expectCode(call('rig_open', { art: plain }), 'NOT_FOUND')
    const slug = await animated()
    await expectCode(call('rig_open', { art: slug, animation: 'dance' }), 'NOT_FOUND')
  })
  it('refuses rig changes that save rig.blend while Blender has it open; renders still run', async () => {
    const slug = await animated()
    await call('rig_open', { art: slug })
    const before = readFileSync(rigFile(slug, 'rig.blend'))
    await expectCode(call('rig_animate', { art: slug, remove: ['run'] }), 'CONFLICT')
    expect(readFileSync(rigFile(slug, 'rig.blend'))).toEqual(before)
    await call('rig_render', { art: slug })
  })
  it('ignores a marker left by a Blender that is gone', async () => {
    const slug = await animated()
    writeFileSync(marker(slug), JSON.stringify({ pid: 2 ** 30, at: '2026-11-30T00:00:00Z' }))
    await call('rig_animate', { art: slug, remove: ['run'] })
    expect(existsSync(marker(slug))).toBe(false)
  })
  it.skipIf(process.platform !== 'win32')(
    'ignores a marker whose pid now belongs to another program',
    async () => {
      const slug = await animated()
      // this test process is alive, but it is not blender.exe
      writeFileSync(marker(slug), JSON.stringify({ pid: process.pid, image: 'blender.exe', at: 'x' }))
      await call('rig_animate', { art: slug, remove: ['run'] })
      expect(existsSync(marker(slug))).toBe(false)
    },
  )
  it('says to close Blender when the parts changed while it is open, and names the marker', async () => {
    const slug = await animated()
    await call('rig_open', { art: slug })
    await ctx.arts!.withHead(slug, 'claude', 'repaint', (doc) => {
      const torso = doc.layers.find((l) => l.name === 'torso')!
      const cel = doc.cels[celKey(torso.id, doc.frames[0].id)]
      cel[cel.findIndex((v) => v > 0)] = 1
    })
    await expect(call('rig_render', { art: slug })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringMatching(/parts art changed.*rig\/\.blender-open\.json/s),
    })
  })
  it('keeps the last render report beside the rig', async () => {
    const slug = await animated()
    const last = JSON.parse(readFileSync(rigFile(slug, 'last-render.json'), 'utf8'))
    const head = (await ctx.arts!.readHead(`${slug}-sprites`)).versionId
    expect(last).toMatchObject({ versionId: head, sprites: `${slug}-sprites`, outlineGaps: 0 })
    expect(last.animations[0].name).toBe('run')
    expect(last.frames).toBeGreaterThan(0)
    expect(typeof last.at).toBe('string')
  })
  it('stamps its own saves so a watcher can tell them from Blender saves', async () => {
    const slug = await animated()
    const stamp = JSON.parse(readFileSync(rigFile(slug, '.last-write.json'), 'utf8'))
    const st = statSync(rigFile(slug, 'rig.blend'))
    expect(stamp).toEqual({ mtimeMs: st.mtimeMs, size: st.size })
  })
})
