import { execFile, spawn as nodeSpawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { REPO_ROOT } from '../config.ts'
import type { RigJobResult, RigRunner } from '../shared/rig.ts'

export type ExecFn = (
  file: string,
  args: string[],
  o: { timeout: number; windowsHide: true; signal?: AbortSignal },
) => Promise<{ stdout: string; stderr: string }>

export const BLENDER_SCRIPT_DIR = join(REPO_ROOT, 'integrations', 'blender', 'squarel_rig')
const MIN_VERSION = [4, 2]

const parseVersion = (s: string): number[] | undefined => {
  const m = /^Blender (\d+)\.(\d+)/.exec(s)
  return m ? [Number(m[1]), Number(m[2])] : undefined
}
const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1]

/** BLENDER_PATH when it exists, else the newest Blender ≥ 4.2 under Program Files, else a Steam copy. */
export function findBlender(
  cfg: { blenderPath?: string },
  o: { programFiles?: string[] } = {},
): string | undefined {
  if (cfg.blenderPath && existsSync(cfg.blenderPath)) return cfg.blenderPath
  const roots = o.programFiles ?? [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
  let best: { exe: string; v: number[] } | undefined
  for (const root of roots) {
    if (!root) continue
    const base = join(root, 'Blender Foundation')
    if (!existsSync(base)) continue
    for (const name of readdirSync(base)) {
      const v = parseVersion(name)
      const exe = join(base, name, 'blender.exe')
      if (!v || cmp(v, MIN_VERSION) < 0 || !existsSync(exe)) continue
      if (!best || cmp(v, best.v) > 0) best = { exe, v }
    }
  }
  if (best) return best.exe
  // Steam installs have no version in the path: blender:check verifies it.
  for (const root of roots) {
    const steam = root && join(root, 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe')
    if (steam && existsSync(steam)) return steam
  }
  return undefined
}

export const defaultExec: ExecFn = (file, args, o) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...o, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stdout, stderr }))
      else resolve({ stdout, stderr })
    })
  })

const tail = (s: string, n = 20) => s.trim().split(/\r?\n/).slice(-n).join('\n')

function readError(resultPath: string): string | undefined {
  try {
    return (JSON.parse(readFileSync(resultPath, 'utf8')) as RigJobResult).error
  } catch {
    return undefined
  }
}

/** Starts a detached GUI process and resolves with its pid once it runs. */
export type SpawnFn = (file: string, args: string[]) => Promise<number>

const defaultSpawn: SpawnFn = (file, args) =>
  new Promise((resolve, reject) => {
    const child = nodeSpawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false })
    // A missing exe emits 'error' instead of 'spawn'; unhandled, it would kill this process.
    child.once('error', (e) => reject(new Error(`could not start Blender (${file}): ${e.message}`)))
    child.once('spawn', () => {
      child.unref()
      resolve(child.pid as number)
    })
  })

/** Runs one job per Blender process: `blender -b --factory-startup [blend] --python job.py -- job.json result.json`. */
export function createBlenderRunner(
  exe: string,
  o: { exec?: ExecFn; timeoutMs?: number; scriptDir?: string; spawn?: SpawnFn } = {},
): RigRunner {
  const exec = o.exec ?? defaultExec
  const spawn = o.spawn ?? defaultSpawn
  const scriptDir = o.scriptDir ?? BLENDER_SCRIPT_DIR
  const timeout = o.timeoutMs ?? 120_000
  return {
    async openGui(blend, { animation }) {
      const args = [blend, '--python', join(scriptDir, 'open.py'), '--', animation ?? '']
      return { pid: await spawn(exe, args), image: basename(exe).toLowerCase() }
    },
    async run(job, { blend, signal }) {
      const dir = mkdtempSync(join(tmpdir(), 'squarel-rig-'))
      try {
        const jobPath = join(dir, 'job.json')
        const resultPath = join(dir, 'result.json')
        writeFileSync(jobPath, JSON.stringify(job))
        const args = [
          '-b',
          '--factory-startup',
          ...(blend ? [blend] : []),
          '--python',
          join(scriptDir, 'job.py'),
          '--',
          jobPath,
          resultPath,
        ]
        let out = ''
        try {
          const r = await exec(exe, args, { timeout, windowsHide: true, signal })
          out = `${r.stderr}\n${r.stdout}`
        } catch (e) {
          // job.py writes the Python traceback to result.json before exiting 1: prefer it.
          const err = readError(resultPath)
          if (err) throw new Error(err)
          const x = e as {
            stderr?: string
            stdout?: string
            message: string
            killed?: boolean
            name?: string
          }
          if (x.name === 'AbortError') throw new Error('Blender job cancelled.')
          if (x.killed)
            throw new Error(
              `Blender took longer than ${Math.round(timeout / 1000)} s and was stopped. Set BLENDER_TIMEOUT_S in .env to allow more time for big rigs or many animations.`,
            )
          throw new Error(`blender failed: ${tail(`${x.stderr ?? ''}\n${x.stdout ?? ''}`) || x.message}`)
        }
        if (!existsSync(resultPath)) throw new Error(`blender failed: ${tail(out) || 'no result.json'}`)
        const result = JSON.parse(readFileSync(resultPath, 'utf8')) as RigJobResult
        if (result.error) throw new Error(result.error)
        return result
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  }
}
