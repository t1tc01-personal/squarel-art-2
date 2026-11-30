import type { IntegrationManifestT } from '@squarel/integration-schema'
import { describe, expect, it } from 'vitest'
import type { BridgeState } from '../src/main/bridge/types'
import { createDeps } from '../src/main/deps'
import { parseEnv } from '../src/main/env-store'
import { buildPresence, sessionSubtitle } from '../src/main/presence'
import type { Registry } from '../src/main/registry/registry'

const NOW = new Date('2026-06-10T12:00:00.000Z')
const DATA = 'D:/data'
const iso = (secAgo: number) => new Date(NOW.getTime() - secAgo * 1000).toISOString()

function runFile(pid: number, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    pid,
    cwd: 'D:\\work\\my-game',
    version: '0.1.0',
    startedAt: iso(600),
    updatedAt: iso(2),
    bridge: 'own',
    ...over,
  })
}

const bridge = (over: Partial<BridgeState> = {}): BridgeState => ({
  mode: 'own',
  port: 4321,
  clients: [],
  since: iso(100),
  ...over,
})

const reg = (client?: string): Registry => ({
  core: [],
  integrations: [
    {
      manifest: {
        schema: 1,
        id: 'aseprite',
        name: 'Aseprite',
        description: 'd',
        icon: 'icon.png',
        accent: '#112233',
        platforms: ['win32'],
        detect: {},
        install: [],
        launch: [],
        checks: [],
        ...(client ? { bridge: { client } } : {}),
      } as unknown as IntegrationManifestT,
      dir: 'D:/sq/integrations/aseprite',
      source: 'squarel',
    },
  ],
  comingSoon: [],
  problems: [],
})

function run(
  files: Record<string, string>,
  opts: { alive?: number[]; env?: string; b?: BridgeState; r?: Registry } = {},
) {
  const d = createDeps('fake', { files, now: NOW, alivePids: opts.alive ?? [] })
  return buildPresence(
    { dataDir: DATA, bridge: opts.b ?? bridge(), reg: opts.r ?? reg(), env: parseEnv(opts.env ?? '') },
    d,
  )
}

describe('connections presence', () => {
  it('drops files whose pid is dead even if fresh', async () => {
    const g = await run({ [`${DATA}/run/mcp-1.json`]: runFile(1) }, { alive: [] })
    expect(g[0]?.items).toEqual([])
  })

  it('drops files older than 30s even if the pid is alive (pid reuse)', async () => {
    const g = await run({ [`${DATA}/run/mcp-1.json`]: runFile(1, { updatedAt: iso(31) }) }, { alive: [1] })
    expect(g[0]?.items).toEqual([])
  })

  it('drops future-dated updatedAt, ignores future lastToolAt, and requires filename pid = json pid', async () => {
    const files = {
      [`${DATA}/run/mcp-1.json`]: runFile(1, { updatedAt: iso(-60) }),
      [`${DATA}/run/mcp-2.json`]: runFile(2, { lastTool: 'draw_pixels', lastToolAt: iso(-60) }),
      [`${DATA}/run/mcp-3.json`]: runFile(4),
      [`${DATA}/run/mcp-0.json`]: runFile(0),
    }
    const items = (await run(files, { alive: [1, 2, 3, 4, 0] }))[0]?.items ?? []
    expect(items.map((i) => [i.id, i.status])).toEqual([['claude-2', 'online']])
  })

  it('busy within 15s of lastToolAt', async () => {
    const files = {
      [`${DATA}/run/mcp-1.json`]: runFile(1, { lastTool: 'draw_pixels', lastToolAt: iso(5) }),
      [`${DATA}/run/mcp-2.json`]: runFile(2, { lastTool: 'draw_pixels', lastToolAt: iso(20) }),
    }
    const items = (await run(files, { alive: [1, 2] }))[0]?.items ?? []
    expect(items.map((i) => [i.title, i.status, i.subtitle])).toEqual([
      ['Phiên · my-game', 'busy', 'Đang gọi draw_pixels'],
      ['Phiên · my-game', 'online', 'Đang mở · gọi Squarel 20 giây trước'],
    ])
  })

  it('says when Squarel was last called instead of idle', () => {
    const now = Date.parse('2026-01-01T12:00:00Z')
    expect(sessionSubtitle({ pid: 1, cwd: 'x' }, now)).toBe('Đang mở · chưa gọi Squarel')
    expect(sessionSubtitle({ pid: 1, cwd: 'x', lastToolAt: now - 3 * 60_000 }, now)).toBe(
      'Đang mở · gọi Squarel 3 phút trước',
    )
    expect(sessionSubtitle({ pid: 1, cwd: 'x', lastToolAt: now - 2 * 3_600_000 }, now)).toBe(
      'Đang mở · gọi Squarel 2 giờ trước',
    )
    expect(sessionSubtitle({ pid: 1, cwd: 'x', busyWith: 'export', lastToolAt: now }, now)).toBe(
      'Đang gọi export',
    )
  })

  it('names the session after its workspace when Squarel found one, else after the cwd folder', async () => {
    const files = {
      [`${DATA}/run/mcp-1.json`]: runFile(1, { workspace: { id: 'game-dungeon', name: 'Game dungeon' } }),
      [`${DATA}/run/mcp-2.json`]: runFile(2, { workspace: { id: 'BAD ID', name: 'x' } }),
      [`${DATA}/run/mcp-3.json`]: runFile(3, { workspace: { id: 'empty', name: '  ' } }),
    }
    const items = (await run(files, { alive: [1, 2, 3] }))[0]?.items ?? []
    expect(items.map((i) => i.title)).toEqual(['Phiên · Game dungeon', 'Phiên · my-game', 'Phiên · my-game'])
  })

  it('presence subtitle shows the ref; maps bridge clients to integrations by bridge.client; unknown clients are not shown', async () => {
    const clients = [
      { name: 'aseprite', ref: 'a/hero', app: '1.3.18', connectedAt: iso(9), lastSeen: iso(1) },
      { name: 'mystery', ref: 'a/x', app: '9', connectedAt: iso(9), lastSeen: iso(1) },
    ]
    const g = await run({}, { b: bridge({ clients }), r: reg('aseprite') })
    expect(g[1]?.items.map((i) => [i.title, i.subtitle, i.status])).toEqual([
      ['Aseprite', 'a/hero · 1.3.18', 'online'],
    ])
    expect(g[1]?.items[0]?.componentId).toBe('aseprite')
  })

  it('two clients on the same ref get distinct ids', async () => {
    const clients = [
      { name: 'aseprite', ref: 'a/hero', app: '1.3.18', connectedAt: iso(9), lastSeen: iso(1) },
      { name: 'aseprite', ref: 'a/hero', app: '1.3.18', connectedAt: iso(5), lastSeen: iso(1) },
      { name: 'aseprite', connectedAt: iso(5), lastSeen: iso(1) },
      { name: 'aseprite', connectedAt: iso(4), lastSeen: iso(1) },
      { name: 'aseprite', ref: 'a/hero~2', connectedAt: iso(3), lastSeen: iso(1) },
    ]
    const g = await run({}, { b: bridge({ clients }), r: reg('aseprite') })
    const ids = g[1]?.items.map((i) => i.id) ?? []
    expect(ids).toHaveLength(5)
    expect(new Set(ids).size).toBe(5)
    expect(ids[0]).toBe('tool-aseprite-a/hero')
  })

  it("neurons left sums today's cloudflare usage only", async () => {
    const line = (o: Record<string, unknown>) => JSON.stringify(o)
    const usage = [
      line({ ts: '2026-06-10T01:00:00Z', provider: 'cloudflare', unitKind: 'neuron', units: 1200 }),
      line({ ts: '2026-06-10T09:00:00Z', provider: 'cloudflare', unitKind: 'neuron', units: 300 }),
      line({ ts: '2026-06-09T23:59:59Z', provider: 'cloudflare', unitKind: 'neuron', units: 5000 }),
      line({ ts: '2026-06-10T02:00:00Z', provider: 'retrodiffusion', unitKind: 'credit', units: 7 }),
      'not json',
    ].join('\n')
    const g = await run({ [`${DATA}/usage.jsonl`]: usage }, { env: 'CLOUDFLARE_API_TOKEN=cf-secret\n' })
    const cf = g[2]?.items.find((i) => i.id === 'svc-cloudflare')
    expect(cf).toMatchObject({ status: 'online', subtitle: 'Còn 8.500 neuron hôm nay' })
    expect(JSON.stringify(g)).not.toContain('cf-secret')
  })

  it('malformed run file is ignored', async () => {
    const files = {
      [`${DATA}/run/mcp-1.json`]: '{ nope',
      [`${DATA}/run/mcp-2.json`]: runFile(2),
      [`${DATA}/run/mcp-3.json.tmp`]: runFile(3),
      [`${DATA}/run/other.json`]: runFile(4),
    }
    const g = await run(files, { alive: [1, 2, 3, 4] })
    expect(g[0]?.items.map((i) => i.id)).toEqual(['claude-2'])
  })

  it('returns three groups in order with service states', async () => {
    const g = await run({}, { b: bridge({ mode: 'foreign' }), env: 'RETRO_DIFFUSION_API_KEY=rd-secret\n' })
    expect(g.map((x) => [x.id, x.label])).toEqual([
      ['claude', 'Claude Code'],
      ['tools', 'Công cụ'],
      ['services', 'Dịch vụ'],
    ])
    expect(g[2]?.items.map((i) => [i.id, i.status])).toEqual([
      ['svc-bridge', 'away'],
      ['svc-cloudflare', 'offline'],
      ['svc-retrodiffusion', 'online'],
    ])
    expect(JSON.stringify(g)).not.toContain('rd-secret')
  })

  it('an attached bridge of an older Squarel is "away" and says what to do', async () => {
    const msg = 'Bridge đang chạy Squarel 0.4.6, cũ hơn bản đã cài (0.5.1). …'
    const g = await run({}, { b: bridge({ mode: 'attached', message: msg }) })
    expect(g[2]?.items[0]).toMatchObject({ id: 'svc-bridge', status: 'away', subtitle: msg })
    const ok = await run({}, { b: bridge({ mode: 'attached' }) })
    expect(ok[2]?.items[0]).toMatchObject({ status: 'online' })
  })

  it('reads only the last 2 MB of usage.jsonl', async () => {
    const old = JSON.stringify({
      ts: '2026-06-10T01:00:00Z',
      provider: 'cloudflare',
      unitKind: 'neuron',
      units: 9000,
    })
    const filler = `${'x'.repeat(100)}\n`.repeat(25_000) // ~2.5 MB
    const recent = JSON.stringify({
      ts: '2026-06-10T03:00:00Z',
      provider: 'cloudflare',
      unitKind: 'neuron',
      units: 100,
    })
    const g = await run(
      { [`${DATA}/usage.jsonl`]: `${old}\n${filler}${recent}\n` },
      { env: 'CLOUDFLARE_API_TOKEN=t\n' },
    )
    expect(g[2]?.items.find((i) => i.id === 'svc-cloudflare')?.subtitle).toBe('Còn 9.900 neuron hôm nay')
  })
})
