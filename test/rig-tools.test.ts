import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { celKey } from '../src/core/codec.ts'
import { addLayer, normalizeCels } from '../src/core/doc.ts'
import { knightDoc } from '../src/core/rig/samples.ts'
import { silentLogger } from '../src/log.ts'
import { MockProvider } from '../src/providers/mock.ts'
import { RigSpecSchema } from '../src/shared/rig.ts'
import type { PixelDoc } from '../src/shared/types.ts'
import { createToolContext } from '../src/tools/context.ts'
import { runTool } from '../src/tools/registry.ts'
import { RIG_ASSETS } from '../src/tools/rig-assets.ts'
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
  const DRAFT = join(RIG_ASSETS, 'motions', 'humanoid-side', 'zz-test-draft.json')
  afterEach(() => rmSync(DRAFT, { force: true }))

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

  it('refuses library drafts and hides them from rig_motions', async () => {
    const slug = await knight()
    const draft = JSON.parse(readFileSync(join(FIXTURES, 'run.json'), 'utf8'))
    mkdirSync(join(DRAFT, '..'), { recursive: true })
    writeFileSync(DRAFT, JSON.stringify({ ...draft, id: 'zz-test-draft' }))
    await expect(
      call('rig_animate', { art: slug, add: [{ motion: 'zz-test-draft' }] }),
    ).rejects.toMatchObject({
      code: 'INVALID',
      message: expect.stringContaining(
        'motion zz-test-draft is a draft: review it with pnpm rig:preview zz-test-draft',
      ),
    })
    const r = await call('rig_motions', { art: slug })
    expect(r.text).not.toContain('zz-test-draft')
    expect(r.text).toMatch(/^run: Spike run cycle, in place\. \(8 frames @12 fps, loop\)$/m)
    expect(r.text).toMatch(/^attack: .*\(10 frames @12 fps\)$/m)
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
