// Is a usable Blender (4.2 or newer) installed? Used by the launcher's Blender health check.
// Usage: pnpm blender:check
import { loadConfig } from '../src/config.ts'
import { defaultExec, type ExecFn, findBlender } from '../src/rig/blender.ts'

const MIN = [4, 2]

export async function checkBlender(o: {
  exe?: string
  exec?: ExecFn
}): Promise<{ ok: boolean; text: string }> {
  if (!o.exe)
    return {
      ok: false,
      text: 'Blender not found: install Blender 4.2 or newer, or set BLENDER_PATH to blender.exe',
    }
  let out: string
  try {
    const r = await (o.exec ?? defaultExec)(o.exe, ['-b', '--factory-startup', '--version'], {
      timeout: 60_000,
      windowsHide: true,
    })
    out = `${r.stdout}\n${r.stderr}`
  } catch (e) {
    return { ok: false, text: `Blender at ${o.exe} does not run: ${(e as Error).message.split('\n')[0]}` }
  }
  const m = /Blender (\d+)\.(\d+)(\.\d+)?/.exec(out)
  if (!m) return { ok: false, text: `Blender at ${o.exe} did not report a version` }
  const version = `${m[1]}.${m[2]}${m[3] ?? ''}`
  const v = [Number(m[1]), Number(m[2])]
  if (v[0] < MIN[0] || (v[0] === MIN[0] && v[1] < MIN[1]))
    return { ok: false, text: `Blender ${version} at ${o.exe} is too old: Squarel needs 4.2 or newer` }
  return { ok: true, text: `Blender ${version} at ${o.exe}` }
}

if (process.argv[1]?.endsWith('blender-check.ts')) {
  const r = await checkBlender({ exe: findBlender(loadConfig()) })
  console.log(r.text)
  process.exit(r.ok ? 0 : 1)
}
