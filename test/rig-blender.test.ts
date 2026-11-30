// Real-Blender tests: skipped when Blender is not installed. Run with `pnpm blender:test`.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { celKey } from '../src/core/codec.ts'
import { decodePng, encodePng } from '../src/core/png.ts'
import { resolveMotion } from '../src/core/rig/motion.ts'
import { type PreparedRig, prepareRig } from '../src/core/rig/parts.ts'
import { composeRigFrame } from '../src/core/rig/post.ts'
import { CREATURE_SPLIT, CREATURE_TEMPLATE, creatureOnePiece, knightDoc } from '../src/core/rig/samples.ts'
import { silentLogger } from '../src/log.ts'
import { MockProvider } from '../src/providers/mock.ts'
import { createBlenderRunner, findBlender } from '../src/rig/blender.ts'
import {
  MotionSchema,
  RIG_SCALE,
  type RigJob,
  type RigJobAction,
  type RigJobResult,
  type RigRunner,
} from '../src/shared/rig.ts'
import { createToolContext } from '../src/tools/context.ts'
import { runTool } from '../src/tools/registry.ts'
import { loadTemplate } from '../src/tools/rig-assets.ts'
import type { ToolContext } from '../src/tools/types.ts'
import { createFakeRigRunner } from './fakes/fake-rig-runner.ts'
import { makeProjectFolder, tempDir } from './helpers.ts'

const exe = findBlender(loadConfig())
const T = loadTemplate('humanoid-side')
const fixture = (id: string) =>
  MotionSchema.parse(
    JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/rig/motions', `${id}.json`), 'utf8')),
  )

function writeParts(rig: PreparedRig, dir: string): RigJob['parts'] {
  mkdirSync(dir, { recursive: true })
  return rig.parts.map((p) => {
    const data = new Uint8ClampedArray(p.w * p.h * 4)
    p.peeled.forEach((v, i) => {
      if (!v) return
      const h = rig.palette[v]
      data.set([1, 3, 5].map((o) => Number.parseInt(h.slice(o, o + 2), 16)).concat(255), i * 4)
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
      joint: rig.joints[p.id],
      idColor: p.idColor,
    }
  })
}

const pose = (name: string, rot: Record<string, number> = {}, bob = 0): RigJobAction => ({
  name,
  fps: 12,
  length: 1,
  loop: false,
  keys: [{ f: 0, rot: { ...Object.fromEntries(T.parts.map((p) => [p.id, 0])), ...rot }, bob }],
})

describe.skipIf(!exe)('real Blender', { timeout: 180_000 }, () => {
  let t: ReturnType<typeof tempDir>
  let blender: RigRunner
  const rig = prepareRig(knightDoc(), T)
  let job: RigJob
  let real: RigJobResult
  let seconds = 0

  const compose = (r: RigJobResult, outDir: string, action: string, f = 0) => {
    const frame = r.renders![action][f]
    return composeRigFrame(
      decodePng(readFileSync(join(outDir, frame.color))),
      decodePng(readFileSync(join(outDir, frame.id))),
      {
        canvas: rig.canvas,
        scale: RIG_SCALE,
        palette: rig.palette,
        parts: rig.parts,
      },
    )
  }
  const bbox = (indices: Uint8Array) => {
    let top = Number.POSITIVE_INFINITY
    let bottom = -1
    indices.forEach((v, i) => {
      if (!v) return
      const y = Math.floor(i / rig.canvas)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    })
    return [top, bottom]
  }

  beforeAll(async () => {
    t = tempDir()
    blender = createBlenderRunner(exe!)
    const parts = writeParts(rig, join(t.dir, 'parts'))
    const names = T.parts.map((p) => p.id)
    job = {
      schema: 1,
      canvas: rig.canvas,
      scale: RIG_SCALE,
      root: rig.root,
      blendOut: join(t.dir, 'rig.blend'),
      parts,
      sockets: rig.sockets,
      setActions: [
        pose('still'),
        pose('up', { arm_f_upper: 90 }),
        pose('low', {}, -1),
        resolveMotion(fixture('run'), { name: 'run', parts: names }, T),
        resolveMotion(fixture('attack'), { name: 'attack', parts: names }, T),
      ],
      render: { outDir: join(t.dir, 'out'), actions: ['still', 'up', 'low'] },
    }
    const t0 = Date.now()
    real = await blender.run(job, {})
    seconds = (Date.now() - t0) / 1000
    // biome-ignore lint/suspicious/noConsole: the Blender version and timing belong in the test log
    console.log(`Blender ${real.blender} (${real.engine}): first job ${seconds.toFixed(1)} s`)
  }, 180_000)
  afterAll(() => t?.cleanup())

  it('rest pose matches the CPU fake pixel for pixel', async () => {
    const fakeOut = join(t.dir, 'fake')
    const fake = await createFakeRigRunner().run(
      { ...job, blendOut: undefined, render: { outDir: fakeOut, actions: ['still'] } },
      {},
    )
    const a = compose(real, job.render!.outDir, 'still')
    const b = compose(fake, fakeOut, 'still')
    const diff = a.indices.reduce((n, v, i) => n + (v !== b.indices[i] ? 1 : 0), 0)
    expect(diff).toBe(0)
  })

  it('positive angles turn clockwise on screen', () => {
    const grip = real.renders!.up[0].sockets.grip
    expect(grip[0]).toBeLessThan(rig.joints.arm_f_upper[0] - 3)
  })

  it('bob -1 moves the character down exactly 1 px', () => {
    const [top0, bottom0] = bbox(compose(real, job.render!.outDir, 'still').indices)
    const [top1, bottom1] = bbox(compose(real, job.render!.outDir, 'low').indices)
    expect([top1 - top0, bottom1 - bottom0]).toEqual([1, 1])
  })

  it('reads joints and actions back', () => {
    expect(real.joints).toEqual(rig.joints)
    const names = real.actions.map((a) => a.name)
    expect(names).toEqual(expect.arrayContaining(['run', 'attack', 'still']))
    for (const a of real.actions) expect(a.keyHash).toMatch(/^[0-9a-f]{40}$/)
    expect(real.actions.find((a) => a.name === 'run')).toMatchObject({ fps: 12, length: 8, loop: true })
  })

  it('renders deterministically from the saved blend', async () => {
    const outDir = join(t.dir, 'again')
    const again = await blender.run(
      {
        schema: 1,
        canvas: rig.canvas,
        scale: RIG_SCALE,
        root: rig.root,
        render: { outDir, actions: ['still'] },
      },
      { blend: job.blendOut },
    )
    const a = readFileSync(join(job.render!.outDir, real.renders!.still[0].color))
    const b = readFileSync(join(outDir, again.renders!.still[0].color))
    expect(Buffer.compare(a, b)).toBe(0)
    expect(again.joints).toEqual(rig.joints)
  })

  it('open.py shows the asked action (with its slot) at its fps', () => {
    const dir = join(import.meta.dirname, '..', 'integrations', 'blender', 'squarel_rig')
    const probe = [
      'import sys',
      `sys.path.insert(0, ${JSON.stringify(dir)})`,
      'import open as o',
      'o.show("run")',
      'import bpy',
      'arm = next(x for x in bpy.data.objects if x.type == "ARMATURE")',
      'ad = arm.animation_data',
      'slot = getattr(ad, "action_slot", True)',
      'print("SHOW", ad.action.name, slot is not None, bpy.context.scene.render.fps)',
    ].join('\n')
    const out = execFileSync(exe!, ['-b', job.blendOut!, '--python-expr', probe], { encoding: 'utf8' })
    expect(out).toMatch(/SHOW run True 12/)
  })

  it('exports a motion that round-trips', async () => {
    const out = join(t.dir, 'run-export.json')
    await blender.run(
      {
        schema: 1,
        canvas: rig.canvas,
        scale: RIG_SCALE,
        root: rig.root,
        exportMotion: { action: 'run', out },
      },
      { blend: job.blendOut },
    )
    const exported = JSON.parse(readFileSync(out, 'utf8')) as {
      fps: number
      length: number
      loop: boolean
      keys: { f: number; rot: Record<string, number>; bob?: number }[]
    }
    const resolved = job.setActions!.find((a) => a.name === 'run')!
    expect(exported).toMatchObject({ fps: 12, length: 8, loop: true })
    const want = resolved.keys.filter((k) => k.f < resolved.length)
    expect(exported.keys.map((k) => k.f)).toEqual(want.map((k) => k.f))
    want.forEach((k, i) => {
      expect(Object.keys(exported.keys[i].rot).sort()).toEqual(Object.keys(k.rot).sort())
      for (const [p, deg] of Object.entries(k.rot))
        expect(Math.abs(exported.keys[i].rot[p] - deg)).toBeLessThanOrEqual(0.01)
      expect(exported.keys[i].bob ?? 0).toBe(k.bob ?? 0)
    })
  })

  it('works under a folder with Vietnamese characters and spaces', async () => {
    const dir = join(t.dir, 'Dự án thử')
    const parts = writeParts(rig, join(dir, 'parts'))
    const r = await blender.run(
      {
        ...job,
        parts,
        blendOut: join(dir, 'rig.blend'),
        setActions: [pose('still')],
        render: { outDir: join(dir, 'out'), actions: ['still'] },
      },
      {},
    )
    expect(r.renders!.still).toHaveLength(1)
    expect(readFileSync(join(dir, 'out', r.renders!.still[0].color)).length).toBeGreaterThan(0)
  })
})

describe.skipIf(!exe)('rig tools end to end with real Blender', { timeout: 180_000 }, () => {
  let t: ReturnType<typeof tempDir>
  let ctx: ToolContext
  let slug: string

  const timed = async (name: string, input: Record<string, unknown>) => {
    const t0 = Date.now()
    const r = await runTool(name, input, ctx)
    const s = (Date.now() - t0) / 1000
    expect(s, `${name} took ${s.toFixed(1)} s`).toBeLessThan(20)
    return r
  }
  const renderCels = async (version?: string) => {
    const doc = version
      ? await ctx.arts!.readVersion(`${slug}-sprites`, version)
      : (await ctx.arts!.readHead(`${slug}-sprites`)).doc
    const render = doc.layers.find((l) => l.name === 'render')!
    return { doc, cels: doc.frames.map((f) => doc.cels[celKey(render.id, f.id)]) }
  }

  beforeAll(async () => {
    t = tempDir()
    const parent = join(t.dir, 'Dự án e2e')
    mkdirSync(parent)
    ctx = await createToolContext({
      projectStart: makeProjectFolder(parent),
      config: { dataDir: t.dir, imageProvider: 'mock' },
      providers: { mock: new MockProvider() },
      log: silentLogger,
    })
    slug = (await ctx.arts!.createProject({ name: 'knight', doc: knightDoc(), source: 'claude' })).slug
  }, 60_000)
  afterAll(() => t?.cleanup())

  it('rigs, animates and renders the knight cleanly', async () => {
    await timed('rig_create', { art: slug })
    const dir = ctx.arts!.projectPath(slug, 'rig', 'motions')
    mkdirSync(dir, { recursive: true })
    for (const id of ['run', 'attack'])
      copyFileSync(join(import.meta.dirname, 'fixtures/rig/motions', `${id}.json`), join(dir, `${id}.json`))
    const r = await timed('rig_animate', { art: slug, add: [{ motion: 'run' }, { motion: 'attack' }] })
    expect(r.text).toMatch(/run 8 frames/)
    expect(r.text).toMatch(/Outline gaps 0, clipped frames 0/)
    // Every silhouette pixel is outline: no gaps where parts rotate.
    const { doc, cels } = await renderCels()
    const k = doc.palette.indexOf('#1a1c2cff')
    const N = doc.width
    for (const c of cels) {
      let gaps = 0
      c.forEach((v, i) => {
        if (!v || v === k) return
        const x = i % N
        const y = Math.floor(i / N)
        const edge =
          x === 0 || y === 0 || x === N - 1 || y === N - 1 || !c[i - 1] || !c[i + 1] || !c[i - N] || !c[i + N]
        if (edge) gaps++
      })
      expect(gaps).toBe(0)
    }
  })

  it('re-renders identically', async () => {
    const first = (await ctx.arts!.readHead(`${slug}-sprites`)).versionId
    await timed('rig_render', { art: slug })
    const a = await renderCels(first)
    const b = await renderCels()
    expect(b.cels.length).toBe(a.cels.length)
    b.cels.forEach((c, i) => {
      expect(Buffer.compare(Buffer.from(c), Buffer.from(a.cels[i]))).toBe(0)
    })
  })

  it('exports a sprite sheet with pivot and sockets', async () => {
    const ex = await timed('export', { art: `${slug}-sprites`, preset: 'game-spritesheet' })
    const json = JSON.parse(readFileSync(ex.files!.find((f) => f.endsWith('.json'))!, 'utf8'))
    expect(json.meta.pivot).toEqual({ x: 36, y: 51 })
    expect(json.frames[0].sockets.grip).toEqual({ x: expect.any(Number), y: expect.any(Number) })
  })
})

describe.skipIf(!exe)('a creature skeleton end to end with real Blender', { timeout: 180_000 }, () => {
  let t: ReturnType<typeof tempDir>
  let ctx: ToolContext
  beforeAll(async () => {
    t = tempDir()
    ctx = await createToolContext({
      projectStart: makeProjectFolder(t.dir),
      config: { dataDir: t.dir, imageProvider: 'mock' },
      providers: { mock: new MockProvider() },
      log: silentLogger,
    })
  }, 60_000)
  afterAll(() => t?.cleanup())

  it('writes, splits, rigs and animates it; the static shadow never moves while the wing flaps', async () => {
    await runTool('rig_template_write', { template: structuredClone(CREATURE_TEMPLATE) }, ctx)
    await ctx.arts!.createProject({ name: 'blob', doc: creatureOnePiece(), source: 'claude' })
    await runTool('rig_split', { art: 'blob', template: 'blob', parts: CREATURE_SPLIT }, ctx)
    await runTool('rig_create', { art: 'blob-parts' }, ctx)
    const rest = { body: 0, wing: 0, foot: 0, shadow: 0 }
    await runTool(
      'rig_motion_write',
      {
        art: 'blob-parts',
        prompt: 'đập cánh',
        motion: {
          id: 'flap',
          name: 'Flap',
          description: 'flap',
          loop: true,
          fps: 10,
          length: 4,
          keys: [
            { f: 0, rot: rest, bob: 0 },
            { f: 2, rot: { wing: -30 }, bob: 2 },
          ],
        },
      },
      ctx,
    )
    const r = await runTool('rig_animate', { art: 'blob-parts', add: [{ motion: 'flap' }] }, ctx)
    expect(r.text).toMatch(/flap \d+ frames/)
    const doc = (await ctx.arts!.readHead('blob-parts-sprites')).doc
    const render = doc.layers.find((l) => l.name === 'render')!
    const cels = doc.frames.map((f) => doc.cels[celKey(render.id, f.id)])
    // Below the feet (pivot row + 2 down) only the shadow is drawn: bob lifts everything else.
    const N = doc.width
    const below = (doc.meta.rig?.pivot[1] ?? N) + 2
    const shadowOf = (c: Uint8Array) => [...c.subarray(below * N)]
    const first = shadowOf(cels[0])
    expect(first.filter(Boolean).length).toBeGreaterThan(10)
    for (const c of cels) expect(shadowOf(c)).toEqual(first)
    expect(Buffer.compare(Buffer.from(cels[0]), Buffer.from(cels[2]))).not.toBe(0)
  })
})
