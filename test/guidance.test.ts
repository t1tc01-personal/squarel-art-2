import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SERVER_INSTRUCTIONS } from '../src/mcp/server.ts'
import { ALL_TOOLS } from '../src/tools/registry.ts'
import { BLENDER_MISSING } from '../src/tools/rig-pipeline.ts'

const ASKS = /ask (the user|before|them)|approv|let the user (pick|choose|decide)|wait for the user/i

describe('Claude acts on the request instead of asking about basics', () => {
  it('the server says so once, with the only reasons to ask', () => {
    expect(SERVER_INSTRUCTIONS).toContain(
      'Do what the user asks with the most sensible choices and say in one line what you assumed; the user corrects you afterwards.',
    )
    expect(SERVER_INSTRUCTIONS).toContain(
      'Ask only before spending money (confirm_cost) or deleting or overwriting their work.',
    )
  })

  it('the server spells out the rig workflow for any creature', () => {
    expect(SERVER_INSTRUCTIONS).toMatch(
      /rig_template_write → canvas_view \(coords\) → rig_split → rig_create → rig_motion_write → rig_animate/,
    )
  })

  it('no rig tool tells Claude to stop and ask', () => {
    const rig = ALL_TOOLS.filter((t) => t.name.startsWith('rig_'))
    expect(rig.map((t) => t.name).sort()).toEqual([
      'rig_animate',
      'rig_create',
      'rig_motion_write',
      'rig_motions',
      'rig_open',
      'rig_render',
      'rig_split',
      'rig_template_write',
      'rig_templates',
    ])
    for (const t of rig) expect(t.description, t.name).not.toMatch(ASKS)
  })

  it('no skill tells Claude to make the user pick a variant number', () => {
    const dir = join(import.meta.dirname, '..', '.claude', 'skills')
    for (const s of readdirSync(dir)) {
      const text = readFileSync(join(dir, s, 'SKILL.md'), 'utf8')
      expect(text, s).not.toMatch(/ask which (number|variant)|let the user pick/i)
    }
  })

  it('no Blender: one clear fact, where to get it', () => {
    expect(BLENDER_MISSING).toBe(
      'Blender not found: install Blender 4.2 or newer (Squarel Art Launcher → Blender → Cài đặt), or set BLENDER_PATH. Tell the user this; rig_template_write and rig_split work without it.',
    )
  })
})
