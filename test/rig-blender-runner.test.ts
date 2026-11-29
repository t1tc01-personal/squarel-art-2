import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { encodePng } from '../src/core/png.ts'
import { prepareRig } from '../src/core/rig/parts.ts'
import { knightDoc } from '../src/core/rig/samples.ts'
import { createBlenderRunner, type ExecFn, findBlender } from '../src/rig/blender.ts'
import type { RigJob, RigJobResult } from '../src/shared/rig.ts'
import { loadTemplate } from '../src/tools/rig-assets.ts'
import { createFakeRigRunner } from './fakes/fake-rig-runner.ts'
import { tempDir } from './helpers.ts'

let t: ReturnType<typeof tempDir>
afterEach(() => t?.cleanup())

const exeIn = (root: string, ver: string) => {
  const dir = join(root, 'Blender Foundation', `Blender ${ver}`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'blender.exe'), '')
  return join(dir, 'blender.exe')
}

describe('findBlender', () => {
  it('picks the highest supported version', () => {
    t = tempDir()
    exeIn(t.dir, '3.6')
    exeIn(t.dir, '4.2')
    const best = exeIn(t.dir, '5.3')
    expect(findBlender({}, { programFiles: [t.dir] })).toBe(best)
  })

  it('compares versions numerically and ignores < 4.2', () => {
    t = tempDir()
    exeIn(t.dir, '4.9')
    const best = exeIn(t.dir, '4.10')
    exeIn(t.dir, '4.1')
    expect(findBlender({}, { programFiles: [t.dir] })).toBe(best)
    t.cleanup()
    t = tempDir()
    exeIn(t.dir, '4.1')
    expect(findBlender({}, { programFiles: [t.dir] })).toBeUndefined()
  })

  it('BLENDER_PATH wins when the file exists', () => {
    t = tempDir()
    exeIn(t.dir, '5.3')
    const mine = join(t.dir, 'my-blender.exe')
    writeFileSync(mine, '')
    expect(findBlender({ blenderPath: mine }, { programFiles: [t.dir] })).toBe(mine)
  })

  it('an empty tree finds nothing', () => {
    t = tempDir()
    expect(findBlender({}, { programFiles: [t.dir] })).toBeUndefined()
  })
})

const JOB: RigJob = { schema: 1, canvas: 8, scale: 8, root: [4, 4] }
const OK: RigJobResult = {
  schema: 1,
  blender: '5.3',
  engine: 'BLENDER_EEVEE',
  seconds: 1,
  joints: {},
  actions: [],
}

describe('createBlenderRunner', () => {
  it('passes args in order and writes the job', async () => {
    let seen: { file: string; args: string[] } | undefined
    let jobText = ''
    const exec: ExecFn = async (file, args) => {
      seen = { file, args }
      jobText = readFileSync(args[args.length - 2], 'utf8')
      writeFileSync(args[args.length - 1], JSON.stringify(OK))
      return { stdout: '', stderr: '' }
    }
    const runner = createBlenderRunner('blender.exe', { exec, scriptDir: 'S' })
    const r = await runner.run(JOB, { blend: 'rig.blend' })
    expect(r).toEqual(OK)
    expect(seen!.file).toBe('blender.exe')
    const a = seen!.args
    expect(a.slice(0, 6)).toEqual([
      '-b',
      '--factory-startup',
      'rig.blend',
      '--python',
      join('S', 'job.py'),
      '--',
    ])
    expect(a).toHaveLength(8)
    expect(JSON.parse(jobText)).toEqual(JOB)
    expect(existsSync(a[6])).toBe(false) // temp dir removed
  })

  it('leaves the blend out when there is none', async () => {
    let args: string[] = []
    const exec: ExecFn = async (_f, a) => {
      args = a
      writeFileSync(a[a.length - 1], JSON.stringify(OK))
      return { stdout: '', stderr: '' }
    }
    await createBlenderRunner('b', { exec, scriptDir: 'S' }).run(JOB, {})
    expect(args.slice(0, 3)).toEqual(['-b', '--factory-startup', '--python'])
  })

  it('a failing exec reports the stderr tail', async () => {
    const exec: ExecFn = async () => {
      throw Object.assign(new Error('exit 1'), { stderr: 'line a\nTraceback: boom', stdout: '' })
    }
    await expect(createBlenderRunner('b', { exec }).run(JOB, {})).rejects.toThrow(
      /blender failed: [\s\S]*boom/,
    )
  })

  it('a timeout says so and how to allow more time', async () => {
    const exec: ExecFn = async () => {
      throw Object.assign(new Error('Command failed'), {
        killed: true,
        signal: 'SIGTERM',
        stderr: 'Fra:3 render',
        stdout: '',
      })
    }
    await expect(createBlenderRunner('b', { exec, timeoutMs: 90_000 }).run(JOB, {})).rejects.toThrow(
      /Blender took longer than 90 s and was stopped\. Set BLENDER_TIMEOUT_S in \.env/,
    )
  })

  it('a missing result file is a failure', async () => {
    const exec: ExecFn = async () => ({ stdout: 'no result here', stderr: '' })
    await expect(createBlenderRunner('b', { exec }).run(JOB, {})).rejects.toThrow(
      /blender failed: [\s\S]*no result/,
    )
  })

  it('a non-zero exit with result.error reports the error, not the exit', async () => {
    const exec: ExecFn = async (_f, a) => {
      writeFileSync(a[a.length - 1], JSON.stringify({ schema: 1, error: 'Traceback: no armature' }))
      throw Object.assign(new Error('exit 1'), { stderr: 'Read blend: x', stdout: '' })
    }
    await expect(createBlenderRunner('b', { exec }).run(JOB, {})).rejects.toThrow('Traceback: no armature')
  })

  it('result.error rejects with that message', async () => {
    const exec: ExecFn = async (_f, a) => {
      writeFileSync(a[a.length - 1], JSON.stringify({ ...OK, error: 'unknown part "tail"' }))
      return { stdout: '', stderr: '' }
    }
    await expect(createBlenderRunner('b', { exec }).run(JOB, {})).rejects.toThrow('unknown part "tail"')
  })
})

describe('fake rig runner', () => {
  it('renders one color and one ID file per frame', async () => {
    t = tempDir()
    const rig = prepareRig(knightDoc(), loadTemplate('humanoid-side'))
    const parts = rig.parts.map((p) => {
      const png = join(t.dir, `${p.id}.png`)
      const data = new Uint8ClampedArray(p.w * p.h * 4)
      p.px.forEach((v, i) => {
        if (v) data.set([255, 255, 255, 255], i * 4)
      })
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
    const fake = createFakeRigRunner()
    const outDir = join(t.dir, 'out')
    const r = await fake.run(
      {
        schema: 1,
        canvas: rig.canvas,
        scale: 8,
        root: rig.root,
        parts,
        sockets: rig.sockets,
        setActions: [
          {
            name: 'idle',
            fps: 8,
            length: 2,
            loop: false,
            keys: [
              { f: 0, rot: {}, bob: 0 },
              { f: 1, rot: {}, bob: -1 },
            ],
          },
        ],
        render: { outDir },
      },
      {},
    )
    expect(r.renders!.idle).toHaveLength(2)
    for (const f of r.renders!.idle) {
      expect(existsSync(join(outDir, f.color))).toBe(true)
      expect(existsSync(join(outDir, f.id))).toBe(true)
    }
    const grip = rig.sockets.find((s) => s.name === 'grip')!.at
    expect(r.renders!.idle[1].sockets.grip).toEqual([grip[0], grip[1] + 1])
    expect(r.actions.map((a) => a.name)).toEqual(['idle'])
    expect(r.actions[0].keyHash).toMatch(/^[0-9a-f]{40}$/)
    expect(r.joints).toEqual(rig.joints)
  })
})

describe('createBlenderRunner.openGui', () => {
  it('starts the Blender window on the blend with open.py and the animation', async () => {
    const calls: { file: string; args: string[] }[] = []
    const runner = createBlenderRunner('blender.exe', {
      scriptDir: 'S',
      spawn: async (file, args) => {
        calls.push({ file, args })
        return 4242
      },
    })
    expect(await runner.openGui('D:/a/rig.blend', { animation: 'run' })).toEqual({
      pid: 4242,
      image: 'blender.exe',
    })
    expect(calls).toEqual([
      { file: 'blender.exe', args: ['D:/a/rig.blend', '--python', join('S', 'open.py'), '--', 'run'] },
    ])
  })
})

describe('findBlender on Steam', () => {
  it('falls back to the Steam copy when Program Files has none', () => {
    t = tempDir()
    const dir = join(t.dir, 'Steam', 'steamapps', 'common', 'Blender')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'blender.exe'), '')
    expect(findBlender({}, { programFiles: [t.dir] })).toBe(join(dir, 'blender.exe'))
  })
  it('prefers a Program Files Blender over Steam', () => {
    t = tempDir()
    const dir = join(t.dir, 'Steam', 'steamapps', 'common', 'Blender')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'blender.exe'), '')
    const pf = exeIn(t.dir, '4.5')
    expect(findBlender({}, { programFiles: [t.dir] })).toBe(pf)
  })
})

describe('openGui with a missing Blender', () => {
  it('rejects instead of crashing the process', async () => {
    t = tempDir()
    const runner = createBlenderRunner(join(t.dir, 'gone', 'blender.exe'))
    await expect(runner.openGui('x.blend', {})).rejects.toThrow(/could not start Blender/)
    await new Promise((r) => setTimeout(r, 200)) // a late 'error' event would fail the run here
  })
})
