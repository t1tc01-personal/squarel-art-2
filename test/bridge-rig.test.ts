import { appendFileSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { ProjectDirectory } from '../src/bridge/projects.ts'
import type { ServerMessage } from '../src/bridge/protocol.ts'
import { BridgeServer } from '../src/bridge/server.ts'
import { knightDoc } from '../src/core/rig/samples.ts'
import { silentLogger } from '../src/log.ts'
import { createToolContext } from '../src/tools/context.ts'
import { runTool } from '../src/tools/registry.ts'
import type { ToolContext } from '../src/tools/types.ts'
import { createFakeRigRunner } from './fakes/fake-rig-runner.ts'
import { makeProjectFolder, tempDir } from './helpers.ts'

const FIXTURES = join(import.meta.dirname, 'fixtures', 'rig', 'motions')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let t: ReturnType<typeof tempDir>
let home: string
let claude: ToolContext
let bridge: BridgeServer | undefined
const sockets: WebSocket[] = []

beforeEach(async () => {
  t = tempDir()
  home = makeProjectFolder(t.dir)
  mkdirSync(join(t.dir, 'workspaces'), { recursive: true })
  writeFileSync(
    join(t.dir, 'workspaces', 'game.json'),
    JSON.stringify({ schema: 1, id: 'game', name: 'Game', folder: home, createdAt: '2026-01-01T00:00:00Z' }),
  )
  claude = await createToolContext({
    projectStart: home,
    config: { dataDir: t.dir },
    log: silentLogger,
    rig: createFakeRigRunner(),
  })
})
afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate()
  await bridge?.stop()
  bridge = undefined
  t.cleanup()
})

async function startBridge(rig = createFakeRigRunner()) {
  const base = await createToolContext({ config: { dataDir: t.dir }, log: silentLogger, rig })
  bridge = new BridgeServer(base, {
    port: 0,
    projects: new ProjectDirectory({ dataDir: t.dir, log: silentLogger }),
  })
  expect(await bridge.start()).toBe(true)
}

/** A connected client that keeps every rig.rendered it gets. */
async function listen(): Promise<{
  rendered: Extract<ServerMessage, { type: 'rig.rendered' }>[]
  order: string[]
  ws: WebSocket
}> {
  const ws = new WebSocket(`ws://127.0.0.1:${bridge!.port}/bridge`)
  sockets.push(ws)
  const rendered: Extract<ServerMessage, { type: 'rig.rendered' }>[] = []
  const order: string[] = []
  const inbox: ServerMessage[] = []
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as ServerMessage
    if (m.type.startsWith('rig.')) order.push(m.type)
    if (m.type === 'rig.rendered') rendered.push(m)
    else inbox.push(m)
  })
  await new Promise<void>((res, rej) => {
    ws.once('open', () => res())
    ws.once('error', rej)
  })
  ws.send(JSON.stringify({ type: 'hello', client: 'test', protocol: 2 }))
  while (!inbox.some((m) => m.type === 'welcome')) await sleep(20)
  return { rendered, order, ws }
}

async function until(pred: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms
  while (!pred()) {
    if (Date.now() > end) throw new Error(`timeout waiting for ${what}`)
    await sleep(25)
  }
}

/** A rigged knight with one animation, made by "Claude" in the project folder. */
async function knight(): Promise<{ blend: string; spritesHead: () => Promise<string> }> {
  const slug = (await claude.arts!.createProject({ name: 'knight', doc: knightDoc(), source: 'claude' })).slug
  await runTool('rig_create', { art: slug }, claude)
  const motions = claude.arts!.projectPath(slug, 'rig', 'motions')
  mkdirSync(motions, { recursive: true })
  copyFileSync(join(FIXTURES, 'run.json'), join(motions, 'run.json'))
  await runTool('rig_animate', { art: slug, add: [{ motion: 'run' }] }, claude)
  return {
    blend: claude.arts!.projectPath(slug, 'rig', 'rig.blend'),
    spritesHead: async () => (await claude.arts!.readHead(`${slug}-sprites`)).versionId,
  }
}

describe('bridge re-renders when Blender saves the rig', () => {
  it('a save from outside Squarel re-renders the sprites and tells clients', async () => {
    await startBridge()
    const k = await knight()
    const c = await listen()
    const before = await k.spritesHead()
    appendFileSync(k.blend, '\n')
    await until(() => c.rendered.length > 0, 6000, 'rig.rendered')
    expect(c.rendered[0]).toMatchObject({ type: 'rig.rendered', ref: 'game/knight', ok: true })
    expect(await k.spritesHead()).not.toBe(before)
    expect(c.order).toEqual(['rig.rendering', 'rig.rendered'])
  })

  it("ignores Squarel's own saves", async () => {
    await startBridge()
    const c = await listen()
    await knight() // rig_create and rig_animate both save rig.blend
    await sleep(2500)
    expect(c.rendered).toEqual([])
  })

  it('renders once for quick repeated saves', async () => {
    await startBridge()
    const k = await knight()
    const c = await listen()
    appendFileSync(k.blend, '\n')
    await sleep(200)
    appendFileSync(k.blend, '\n')
    await until(() => c.rendered.length > 0, 6000, 'rig.rendered')
    await sleep(2000)
    expect(c.rendered).toHaveLength(1)
  })

  it('reports a failed render and keeps serving', async () => {
    await startBridge(createFakeRigRunner({ failWith: 'boom' }))
    const k = await knight()
    const c = await listen()
    appendFileSync(k.blend, '\n')
    await until(() => c.rendered.length > 0, 6000, 'rig.rendered')
    expect(c.rendered[0].ok).toBe(false)
    expect(c.rendered[0].text).toContain('boom')
    const pong = new Promise<void>((res) =>
      c.ws.on('message', (raw) => {
        if (JSON.parse(String(raw)).type === 'pong') res()
      }),
    )
    c.ws.send(JSON.stringify({ type: 'ping' }))
    await pong
  })
})
