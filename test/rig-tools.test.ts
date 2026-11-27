import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { knightDoc } from '../src/core/rig/samples.ts'
import { silentLogger } from '../src/log.ts'
import { MockProvider } from '../src/providers/mock.ts'
import { RigSpecSchema } from '../src/shared/rig.ts'
import type { PixelDoc } from '../src/shared/types.ts'
import { createToolContext } from '../src/tools/context.ts'
import { runTool } from '../src/tools/registry.ts'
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
    expect(doc.meta.rig!.sockets!.grip['r-wave-1']).toEqual([37, 41])
    expect(readdirSync(rigFile(slug, 'renders'))).toEqual([])
  })
})
