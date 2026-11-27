// Preview a library motion (drafts too) on the sample knight: renders it in Blender, exports a GIF and a sprite sheet.
// Usage: pnpm rig:preview <motion id> [speed] [amplitude]
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from '../src/config.ts'
import { knightDoc } from '../src/core/rig/samples.ts'
import { silentLogger } from '../src/log.ts'
import type { RigRunner } from '../src/shared/rig.ts'
import { createToolContext } from '../src/tools/context.ts'
import { runTool } from '../src/tools/registry.ts'
import { findMotion } from '../src/tools/rig-assets.ts'

const TEMPLATE = 'humanoid-side'

export async function previewMotion(
  motionId: string,
  o: { dataDir: string; speed?: number; amplitude?: number; rig?: RigRunner },
): Promise<{ gif: string; sheet: string; blend: string; report: string }> {
  const item = findMotion(TEMPLATE, motionId)
  if (!item) throw new Error(`motion "${motionId}" not found in assets/rig/motions/${TEMPLATE}/`)
  const folder = join(o.dataDir, 'rig-preview', 'project')
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(join(folder, '.squarel'), { recursive: true })
  writeFileSync(
    join(folder, '.squarel', 'project.json'),
    JSON.stringify({ schema: 1, id: 'rig-preview', name: 'Rig preview' }),
  )
  const ctx = await createToolContext({
    projectStart: folder,
    config: { dataDir: o.dataDir },
    log: silentLogger,
    ...(o.rig ? { rig: o.rig } : {}),
  })
  const store = ctx.arts!
  const slug = (await store.createProject({ name: 'knight', doc: knightDoc(), source: 'cli' })).slug
  // A copy in the art's own motions is always allowed, so drafts can be previewed.
  const motions = store.projectPath(slug, 'rig', 'motions')
  mkdirSync(motions, { recursive: true })
  copyFileSync(item.file, join(motions, `${motionId}.json`))
  await runTool('rig_create', { art: slug }, ctx)
  const r = await runTool(
    'rig_animate',
    { art: slug, add: [{ motion: motionId, speed: o.speed, amplitude: o.amplitude }] },
    ctx,
  )
  const sprites = `${slug}-sprites`
  const gif = await runTool('export', { art: sprites, preset: 'game-gif', options: { scale: 4 } }, ctx)
  const sheet = await runTool(
    'export',
    { art: sprites, preset: 'game-spritesheet', options: { scale: 3 } },
    ctx,
  )
  return {
    gif: gif.files!.find((f) => f.endsWith('.gif'))!,
    sheet: sheet.files!.find((f) => f.endsWith('.png'))!,
    blend: store.projectPath(slug, 'rig', 'rig.blend'),
    report: r.text,
  }
}

if (process.argv[1]?.endsWith('rig-preview.ts')) {
  const [id, speed, amplitude] = process.argv.slice(2)
  if (!id) {
    console.error('Usage: pnpm rig:preview <motion id> [speed] [amplitude]')
    process.exit(1)
  }
  const r = await previewMotion(id, {
    dataDir: loadConfig().dataDir,
    speed: speed ? Number(speed) : undefined,
    amplitude: amplitude ? Number(amplitude) : undefined,
  })
  console.log(`GIF:   ${r.gif}\nSheet: ${r.sheet}\nBlend: ${r.blend}\n\n${r.report}\n`)
  console.log(`Edit in Blender, save, then: pnpm rig:export-motion ${r.blend} ${id} ${id}`)
}
