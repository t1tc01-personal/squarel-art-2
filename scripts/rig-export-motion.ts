// Turn an action edited in Blender back into a library motion file (unreviewed: it needs review again).
// Usage: pnpm rig:export-motion <rig.blend> <action> <motion id>
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { loadConfig } from '../src/config.ts'
import { createBlenderRunner, findBlender } from '../src/rig/blender.ts'
import { type Motion, RIG_SCALE, type RigRunner } from '../src/shared/rig.ts'
import { findMotion, mergeExportedMotion, RIG_ASSETS } from '../src/tools/rig-assets.ts'

export async function exportMotion(
  blend: string,
  action: string,
  motionId: string,
  o: { rig?: RigRunner; template?: string; outDir?: string } = {},
): Promise<string> {
  const specFile = join(dirname(blend), 'rig.json')
  if (!existsSync(specFile)) throw new Error(`${specFile} not found: pass the rig.blend inside a rig/ folder`)
  const spec = JSON.parse(readFileSync(specFile, 'utf8')) as {
    canvas: number
    joints: Record<string, [number, number]>
    template?: string
  }
  const template = o.template ?? spec.template ?? 'humanoid-side'
  const rig = o.rig ?? runnerOrFail()
  const tmp = mkdtempSync(join(tmpdir(), 'squarel-export-'))
  try {
    const out = join(tmp, 'motion.json')
    await rig.run(
      {
        schema: 1,
        canvas: spec.canvas,
        scale: RIG_SCALE,
        root: spec.joints.torso,
        exportMotion: { action, out },
      },
      { blend },
    )
    const exported = JSON.parse(readFileSync(out, 'utf8')) as Pick<Motion, 'fps' | 'length' | 'keys'>
    const motion = mergeExportedMotion(findMotion(template, motionId)?.motion, exported, motionId, template)
    const dir = o.outDir ?? join(RIG_ASSETS, 'motions', template)
    mkdirSync(dir, { recursive: true })
    const path = join(dir, `${motionId}.json`)
    writeFileSync(path, `${JSON.stringify(motion, null, 2)}\n`)
    return path
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

function runnerOrFail(): RigRunner {
  const exe = findBlender(loadConfig())
  if (!exe) throw new Error('Blender not found: install Blender 4.2 or newer, or set BLENDER_PATH')
  return createBlenderRunner(exe)
}

if (process.argv[1]?.endsWith('rig-export-motion.ts')) {
  const [blend, action, id] = process.argv.slice(2)
  if (!blend || !action || !id) {
    console.error('Usage: pnpm rig:export-motion <rig.blend> <action> <motion id>')
    process.exit(1)
  }
  const path = await exportMotion(blend, action, id)
  console.log(`Saved ${path}. Preview again with pnpm rig:preview ${id}.`)
}
