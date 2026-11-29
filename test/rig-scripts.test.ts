import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkBlender } from '../scripts/blender-check.ts'
import { exportMotion } from '../scripts/rig-export-motion.ts'
import { previewMotion } from '../scripts/rig-preview.ts'
import type { ExecFn } from '../src/rig/blender.ts'
import { MotionSchema, type RigJob, type RigRunner } from '../src/shared/rig.ts'
import { RIG_ASSETS } from '../src/tools/rig-assets.ts'
import { createFakeRigRunner } from './fakes/fake-rig-runner.ts'
import { tempDir } from './helpers.ts'

const DRAFT = join(RIG_ASSETS, 'motions', 'humanoid-side', 'zz-test-preview.json')
let t: ReturnType<typeof tempDir>
afterEach(() => {
  t?.cleanup()
  rmSync(DRAFT, { force: true })
})

describe('rig:preview', () => {
  it('renders a draft library motion on the sample knight', async () => {
    t = tempDir()
    const run = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/rig/motions/run.json'), 'utf8'))
    mkdirSync(dirname(DRAFT), { recursive: true })
    writeFileSync(DRAFT, JSON.stringify({ ...run, id: 'zz-test-preview' }))
    const r = await previewMotion('zz-test-preview', { dataDir: t.dir, rig: createFakeRigRunner() })
    for (const f of [r.gif, r.sheet, r.blend]) expect(existsSync(f), f).toBe(true)
    expect(r.gif).toMatch(/\.gif$/)
    expect(r.sheet).toMatch(/-sheet\.png$/)
    expect(r.report).toMatch(/zz-test-preview 8 frames/)
    // A second run starts from a clean workspace.
    await previewMotion('zz-test-preview', { dataDir: t.dir, rig: createFakeRigRunner(), speed: 2 })
  })

  it('names an unknown motion', async () => {
    t = tempDir()
    await expect(previewMotion('nope', { dataDir: t.dir, rig: createFakeRigRunner() })).rejects.toThrow(
      /nope/,
    )
  })
})

describe('rig:export-motion', () => {
  it('writes an unreviewed motion file from a Blender action', async () => {
    t = tempDir()
    const rigDir = join(t.dir, 'knight', 'rig')
    mkdirSync(rigDir, { recursive: true })
    const blend = join(rigDir, 'rig.blend')
    writeFileSync(blend, '')
    writeFileSync(
      join(rigDir, 'rig.json'),
      JSON.stringify({ canvas: 72, joints: { torso: [36, 36] }, template: 'humanoid-side' }),
    )
    const jobs: RigJob[] = []
    const stub: RigRunner = {
      async openGui() {
        throw new Error('not used')
      },
      async run(job) {
        jobs.push(job)
        const keys = [
          { f: 0, rot: { torso: 5 }, bob: 0 },
          { f: 4, rot: { torso: -5 } },
        ]
        writeFileSync(job.exportMotion!.out, JSON.stringify({ fps: 12, length: 8, loop: true, keys }))
        return { schema: 1, blender: 'stub', engine: 'x', seconds: 0, joints: {}, actions: [] }
      },
    }
    const outDir = join(t.dir, 'library')
    const path = await exportMotion(blend, 'run', 'zz-export', { rig: stub, outDir })
    expect(path).toBe(join(outDir, 'zz-export.json'))
    const m = MotionSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    expect(m).toMatchObject({ id: 'zz-export', template: 'humanoid-side', fps: 12, length: 8 })
    expect(m.reviewed).toBeUndefined()
    expect(jobs[0]).toMatchObject({ canvas: 72, root: [36, 36], exportMotion: { action: 'run' } })
  })
})

describe('blender:check', () => {
  const printing =
    (stdout: string): ExecFn =>
    async () => ({ stdout, stderr: '' })
  it('passes for Blender 4.2 or newer and names the path', async () => {
    const r = await checkBlender({
      exe: 'C:/B/blender.exe',
      exec: printing('Blender 4.5.1 LTS\nbuild date: x'),
    })
    expect(r).toEqual({ ok: true, text: 'Blender 4.5.1 at C:/B/blender.exe' })
  })
  it('fails for an older Blender, saying what is needed', async () => {
    const r = await checkBlender({ exe: 'b', exec: printing('Blender 4.1.0') })
    expect(r.ok).toBe(false)
    expect(r.text).toContain('4.2')
  })
  it('fails when there is no Blender or it does not run', async () => {
    expect((await checkBlender({ exe: undefined })).ok).toBe(false)
    const broken: ExecFn = async () => {
      throw new Error('spawn failed')
    }
    expect(await checkBlender({ exe: 'b', exec: broken })).toMatchObject({ ok: false })
  })
})
