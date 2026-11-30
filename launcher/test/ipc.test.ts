import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDeps, type DetachedSpec, type Fixtures } from '../src/main/deps'
import { createIpcHandlers, type IpcContext, type SenderInfo } from '../src/main/ipc-handlers'
import { redactText } from '../src/main/redact'
import type { LauncherState } from '../src/main/state'

const ROOT = resolve(tmpdir(), 'squarel-ipc-test')
const SQ = join(ROOT, 'squarel')
const DATA = join(ROOT, 'data')
const LOCAL = join(ROOT, 'local')
const APPDATA = join(ROOT, 'roaming')
const LOGS = join(APPDATA, 'SquarelArt Launcher', 'logs')
const ELSEWHERE = join(ROOT, 'elsewhere')
const FOLDER_A = join(ROOT, 'proj-a')
const FOLDER_B = join(ROOT, 'proj-b')
const LICENSE = join(ROOT, 'LICENSE.md')
const APP_URL = 'file:///app/renderer/index.html'
const APP: SenderInfo = { url: APP_URL, fromAppWindow: true }

const CF_TOKEN = 'cf-secret-token-0123456789'
const RD_KEY = 'rd-secret-key-abcdefgh'

function setup(fx: Fixtures = {}, over: Partial<IpcContext> = {}) {
  const files: Record<string, string> = {
    [join(SQ, 'package.json')]: '{"name":"squarel-art"}',
    [join(SQ, '.env')]:
      `CLOUDFLARE_API_TOKEN=${CF_TOKEN}\r\nRETRO_DIFFUSION_API_KEY="${RD_KEY}"\r\nDATA_DIR=${DATA}\r\nBRIDGE_PORT=4321\r\n`,
    [join(SQ, 'src', 'mcp', 'index.ts')]: '',
    [join(DATA, 'projects', 'cat', 'project.json')]: JSON.stringify({
      slug: 'cat',
      name: 'Cat',
      purpose: 'sprite',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-03T00:00:00Z',
      head: 'v000002',
    }),
    // Two indexed projects: `b/hero` is the newest art, `a/cat` the second.
    [join(DATA, 'workspaces', 'a.json')]: JSON.stringify({
      schema: 1,
      id: 'a',
      name: 'Alpha',
      folder: FOLDER_A,
    }),
    [join(DATA, 'workspaces', 'b.json')]: JSON.stringify({
      schema: 1,
      id: 'b',
      name: 'Beta',
      folder: FOLDER_B,
    }),
    [join(FOLDER_A, 'squarel_art', 'cat', 'project.json')]: JSON.stringify({
      name: 'Cat',
      updatedAt: '2026-01-03T00:00:00Z',
      head: 'v000002',
    }),
    [join(FOLDER_B, 'squarel_art', 'hero', 'project.json')]: JSON.stringify({
      name: 'Hero',
      updatedAt: '2026-01-05T00:00:00Z',
      head: 'v000001',
    }),
    [join(LOCAL, 'SquarelArt', 'tools', 'aseprite', 'build.log')]: 'x',
    [join(LOGS, 'launcher.log')]: 'x',
    [join(ELSEWHERE, 'secret.txt')]: 'x',
    ...fx.files,
  }
  const launched: DetachedSpec[] = []
  const d = createDeps('fake', { launched, ...fx, files, env: { APPDATA, LOCALAPPDATA: LOCAL, ...fx.env } })
  const opened: string[] = []
  const clipboard: string[] = []
  const bridgeTools: { name: string; input: unknown; ref?: string }[] = []
  const folders: string[] = []
  let state: LauncherState = {
    schema: 1,
    squarelDir: SQ,
    setupStep: 'done',
    selected: [],
    installChoice: {},
    closeToTray: true,
    autostart: false,
  }
  const revealed: string[] = []
  const picked: { folder: string | null; file: string | null } = { folder: null, file: null }
  const events: { event: string; payload: unknown }[] = []
  const logs: string[] = []
  const windowCalls: string[] = []
  const ctx: IpcContext = {
    d,
    launcherVersion: '0.2.0',
    isDev: false,
    homeDir: join(ROOT, 'home'),
    logsDir: LOGS,
    isAppUrl: (u) => u === APP_URL,
    state: {
      load: async () => state,
      save: async (s) => {
        state = s
      },
    },
    bridge: () => ({ mode: 'down', port: 4321, clients: [], since: '2026-01-01T00:00:00Z' }),
    dialogs: { pickFolder: async () => picked.folder, pickFile: async () => picked.file },
    showItemInFolder: (p) => void revealed.push(p),
    window: {
      minimize: () => void windowCalls.push('minimize'),
      close: (toTray) => void windowCalls.push(toTray ? 'hide' : 'quit'),
    },
    launcherUpdater: { check: async () => ({ ok: true, version: '0.2.0' }) },
    emit: (event, payload) => void events.push({ event, payload }),
    log: (m) => void logs.push(m),
    licensePath: LICENSE,
    repoUrl: 'https://github.com/example/repo',
    openPath: async (p) => {
      opened.push(p)
      return ''
    },
    clipboard: { writeText: (t) => void clipboard.push(t) },
    bridgeTool: async (name, input, ref) => {
      bridgeTools.push({ name, input, ...(ref ? { ref } : {}) })
      return 'ok'
    },
    openFolder: async (p) => void folders.push(p),
    openExternal: async () => {},
    ...over,
  }
  return {
    h: createIpcHandlers(ctx),
    d,
    revealed,
    events,
    logs,
    picked,
    windowCalls,
    opened,
    clipboard,
    bridgeTools,
    folders,
    launched,
    getState: () => state,
  }
}

describe('ipc handlers', () => {
  it('rejects unknown channels and invalid payloads', async () => {
    const { h } = setup()
    await expect(h.handle('fs:read', APP, { path: 'C:\\x' })).rejects.toThrow(/kênh/i)
    await expect(h.handle('toString', APP, undefined)).rejects.toThrow(/kênh/i)
    await expect(h.handle('__proto__', APP, undefined)).rejects.toThrow(/kênh/i)
    // Channels without input take nothing.
    await expect(h.handle('state:get', APP, { x: 1 })).rejects.toThrow(/không hợp lệ/i)
    // Wrong types and unknown / read-only fields.
    await expect(h.handle('state:set', APP, { closeToTray: 'yes' })).rejects.toThrow(/không hợp lệ/i)
    await expect(h.handle('state:set', APP, { schema: 2 })).rejects.toThrow(/không hợp lệ/i)
    await expect(h.handle('state:set', APP, { theme: 'neon' })).rejects.toThrow(/không hợp lệ/i)
    await expect(h.handle('state:set', APP, { selected: ['../../evil'] })).rejects.toThrow(/không hợp lệ/i)
    await expect(h.handle('state:set', APP, { squarelDir: 'relative\\dir' })).rejects.toThrow()
    await expect(h.handle('state:set', APP, { squarelDir: ELSEWHERE })).rejects.toThrow(/hộp thoại/)
    await expect(
      h.handle('action:run', APP, { componentId: 'squarel', kind: 'nuke', id: 'x', label: 'x' }),
    ).rejects.toThrow(/không hợp lệ/i)
    await expect(
      h.handle('action:run', APP, { componentId: 'squarel', kind: 'fix', id: 'rm-rf', label: 'x' }),
    ).rejects.toThrow(/không được hỗ trợ/i)
    await expect(
      h.handle('dialog:pickFile', APP, { filters: [{ name: 'x', extensions: ['../'] }] }),
    ).rejects.toThrow(/không hợp lệ/i)
    // Only the app's own window may call.
    await expect(
      h.handle('state:get', { url: 'https://evil.example/', fromAppWindow: true }, undefined),
    ).rejects.toThrow(/từ chối/i)
    await expect(h.handle('state:get', { url: APP_URL, fromAppWindow: false }, undefined)).rejects.toThrow(
      /từ chối/i,
    )
    await expect(h.handle('state:get', { fromAppWindow: true }, undefined)).rejects.toThrow(/từ chối/i)

    // Valid calls still work, and output only carries declared fields.
    const st = (await h.handle('state:set', APP, {
      closeToTray: false,
      selected: ['aseprite'],
    })) as LauncherState
    expect(st.closeToTray).toBe(false)
    expect(st.selected).toEqual(['aseprite'])
    expect(((await h.handle('state:set', APP, { theme: 'light' })) as LauncherState).theme).toBe('light')
    expect(h.channels).toContain('arts:recent')
  })

  it('env:set refuses keys outside the allow-list', async () => {
    const { h, d } = setup()
    for (const key of ['PATH', 'NODE_OPTIONS', 'SQUAREL_NO_BRIDGE', 'bridge_port', 'BRIDGE_PORT\n']) {
      await expect(h.handle('env:set', APP, { key, value: '1' })).rejects.toThrow(/không hợp lệ/i)
    }
    for (const value of ['4321\nNODE_OPTIONS=--inspect', '4321\r', '43\u000021']) {
      await expect(h.handle('env:set', APP, { key: 'BRIDGE_PORT', value })).rejects.toThrow(/không hợp lệ/i)
    }
    await expect(h.handle('env:set', APP, { key: 'BRIDGE_PORT', value: '99999' })).rejects.toThrow()
    await expect(h.handle('env:set', APP, { key: 'IMAGE_PROVIDER', value: 'evil' })).rejects.toThrow()
    await expect(h.handle('env:set', APP, { key: 'DATA_DIR', value: '\\\\server\\share' })).rejects.toThrow()

    await h.handle('env:set', APP, { key: 'IMAGE_PROVIDER', value: 'mock' })
    await h.handle('env:set', APP, { key: 'BRIDGE_PORT', value: '4400' })
    const text = String(await d.fs.readFile(join(SQ, '.env'), 'utf8'))
    expect(text).toContain('IMAGE_PROVIDER=mock\r\n')
    expect(text).toContain('BRIDGE_PORT=4400\r\n')
    expect(text).not.toContain('BRIDGE_PORT=4321')
    expect(text).toContain(`CLOUDFLARE_API_TOKEN=${CF_TOKEN}\r\n`)
  })

  it('env:get never returns raw secrets', async () => {
    const { h, logs } = setup()
    const view = (await h.handle('env:get', APP, undefined)) as Record<
      string,
      { set: boolean; value: string }
    >
    const json = JSON.stringify(view)
    expect(json).not.toContain(CF_TOKEN)
    expect(json).not.toContain(RD_KEY)
    expect(json).not.toContain('0123456789')
    expect(view.CLOUDFLARE_API_TOKEN).toMatchObject({ set: true, value: '••••6789', secret: true })
    expect(view.RETRO_DIFFUSION_API_KEY).toMatchObject({ set: true, value: '••••efgh' })
    expect(view.CLOUDFLARE_ACCOUNT_ID).toMatchObject({ set: false, value: '' })
    expect(view.BRIDGE_PORT).toMatchObject({ set: true, value: '4321', secret: false })

    // Writing a secret answers with the masked view; a rejected secret is never echoed back or logged.
    const after = (await h.handle('env:set', APP, {
      key: 'CLOUDFLARE_API_TOKEN',
      value: 'new-token-value-WXYZ',
    })) as Record<string, { value: string }>
    expect(JSON.stringify(after)).not.toContain('new-token-value')
    expect(after.CLOUDFLARE_API_TOKEN?.value).toBe('••••WXYZ')
    const bad = h.handle('env:set', APP, { key: 'CLOUDFLARE_API_TOKEN', value: 'leaky-secret\nX=1' })
    await expect(bad).rejects.toThrow()
    const err = await bad.catch((e: Error) => e.message)
    expect(err).not.toContain('leaky-secret')
    expect(logs.join('\n')).not.toContain('leaky-secret')
    expect(logs.join('\n')).not.toContain('new-token-value')
  })

  it('shell:reveal refuses paths outside known roots', async () => {
    const { h, revealed } = setup({
      realpaths: { [join(DATA, 'projects', 'link')]: join(ELSEWHERE, 'secret.txt') },
      files: { [join(DATA, 'projects', 'link')]: 'x', [join(DATA, '..foo', 'x.txt')]: 'x' },
    })
    const refused = [
      join(ELSEWHERE, 'secret.txt'),
      join(DATA, '..', 'elsewhere', 'secret.txt'),
      join(DATA, 'projects', 'link'), // resolves outside through a link
      join(DATA, 'missing.txt'),
      'projects\\cat',
      '\\\\server\\share\\x.txt',
      '//server/share/x.txt',
      `\\\\?\\${join(DATA, 'projects', 'cat', 'project.json')}`,
      `${join(DATA, 'projects', 'cat', 'project.json')}\u0000.txt`,
    ]
    for (const path of refused) {
      await expect(h.handle('shell:reveal', APP, { path })).rejects.toThrow()
    }
    expect(revealed).toEqual([])

    const ok = [
      join(DATA, 'projects', 'cat', 'project.json'),
      join(SQ, 'package.json'),
      join(LOCAL, 'SquarelArt', 'tools', 'aseprite', 'build.log'),
      join(LOGS, 'launcher.log'),
      join(DATA, '..foo', 'x.txt'), // a folder whose name starts with ".." is still inside
    ]
    for (const path of ok) await h.handle('shell:reveal', APP, { path })
    expect(revealed).toEqual(ok)
  })

  it('path settings are accepted only from a pick dialog or the stored value', async () => {
    const SQ2 = join(ROOT, 'squarel-2')
    const EXE = join(ROOT, 'tools', 'Aseprite.exe')
    const { h, picked, getState } = setup({
      files: { [join(SQ2, 'package.json')]: '{"name":"squarel-art"}' },
    })
    // The stored folder may be set again; another valid Squarel folder needs the dialog.
    await h.handle('state:set', APP, { squarelDir: SQ })
    await expect(h.handle('state:set', APP, { squarelDir: SQ2 })).rejects.toThrow(/hộp thoại/)
    picked.folder = ELSEWHERE
    await h.handle('dialog:pickFolder', APP, undefined)
    // Picked, but still has to be a Squarel folder.
    await expect(h.handle('state:set', APP, { squarelDir: ELSEWHERE })).rejects.toThrow(/squarel-art/)
    picked.folder = SQ2
    expect(await h.handle('dialog:pickFolder', APP, undefined)).toBe(SQ2)
    await h.handle('state:set', APP, { squarelDir: SQ2 })
    expect(getState().squarelDir).toBe(SQ2)
    // Going back to the previous folder also needs the dialog (only the stored one is implied).
    await expect(h.handle('state:set', APP, { squarelDir: SQ })).rejects.toThrow(/hộp thoại/)
    picked.folder = SQ
    await h.handle('dialog:pickFolder', APP, undefined)
    await h.handle('state:set', APP, { squarelDir: SQ })

    await expect(h.handle('env:set', APP, { key: 'ASEPRITE_PATH', value: EXE })).rejects.toThrow(/hộp thoại/)
    picked.file = EXE
    await h.handle('dialog:pickFile', APP, { filters: [{ name: 'Aseprite', extensions: ['exe'] }] })
    const view = (await h.handle('env:set', APP, { key: 'ASEPRITE_PATH', value: EXE })) as Record<
      string,
      { value: string }
    >
    expect(view.ASEPRITE_PATH?.value).toBe(EXE)
    // BLENDER_PATH follows the same rule: typed paths are refused, picked ones accepted.
    const BLENDER = join(ROOT, 'tools', 'Blender 4.5', 'blender.exe')
    await expect(h.handle('env:set', APP, { key: 'BLENDER_PATH', value: BLENDER })).rejects.toThrow(
      /hộp thoại/,
    )
    picked.file = BLENDER
    await h.handle('dialog:pickFile', APP, { filters: [{ name: 'Blender', extensions: ['exe'] }] })
    const v2 = (await h.handle('env:set', APP, { key: 'BLENDER_PATH', value: BLENDER })) as Record<
      string,
      { value: string }
    >
    expect(v2.BLENDER_PATH?.value).toBe(BLENDER)
    // Current DATA_DIR may be written back; clearing is always allowed; a new one needs the dialog.
    await h.handle('env:set', APP, { key: 'DATA_DIR', value: DATA })
    await expect(h.handle('env:set', APP, { key: 'DATA_DIR', value: ELSEWHERE })).rejects.toThrow(/hộp thoại/)
    await h.handle('env:set', APP, { key: 'DATA_DIR', value: '' })
  })

  it('LOCAL_SD_URL must not carry credentials', async () => {
    const { h } = setup()
    await expect(
      h.handle('env:set', APP, { key: 'LOCAL_SD_URL', value: 'http://user:pass@127.0.0.1:7861' }),
    ).rejects.toThrow(/mật khẩu/)
    await expect(
      h.handle('env:set', APP, { key: 'LOCAL_SD_URL', value: 'http://u@127.0.0.1:7861' }),
    ).rejects.toThrow()
    await h.handle('env:set', APP, { key: 'LOCAL_SD_URL', value: 'http://127.0.0.1:7861' })
  })

  it('only one action at a time may work in the Squarel folder', async () => {
    const { h, d, events } = setup()
    let release: (() => void) | undefined
    const run = d.run
    d.run = async (spec) => {
      if (!release && spec.argv.join(' ').startsWith('claude mcp add'))
        await new Promise<void>((r) => (release = r))
      return run(spec)
    }
    const ref = { componentId: 'squarel', kind: 'fix', id: 'register-mcp', label: 'x' }
    await h.handle('action:run', APP, ref)
    await expect(h.handle('action:run', APP, ref)).rejects.toThrow(/đang chạy/)
    await expect(
      h.handle('action:run', APP, { componentId: 'squarel', kind: 'update', id: 'update', label: 'x' }),
    ).rejects.toThrow(/thư mục Squarel/)
    await expect(h.handle('updates:apply', APP, undefined)).rejects.toThrow(/thư mục Squarel/)
    // Actions outside the Squarel folder are not blocked.
    await h.handle('action:run', APP, {
      componentId: 'settings',
      kind: 'fix',
      id: 'open-settings',
      label: 'x',
    })
    while (!release) await new Promise((r) => setTimeout(r, 1))
    release()
    await h.idle()
    const ends = events.filter((e) =>
      ['done', 'error'].includes((e.payload as { kind?: string })?.kind ?? ''),
    )
    expect(ends).toHaveLength(2) // open-settings + the first register-mcp
    // Released: a new Squarel-folder action may start.
    expect(typeof (await h.handle('action:run', APP, ref))).toBe('string')
    await h.idle()
  })

  it('action:run starts a known action and streams task events', async () => {
    const { h, events } = setup({
      run: {
        [`claude mcp add squarel-launcher-check --scope user -- node ${join(SQ, 'src', 'mcp', 'index.ts')}`]:
          {
            code: 0,
          },
        [`claude mcp add squarel --scope user -- node ${join(SQ, 'src', 'mcp', 'index.ts')}`]: {
          code: 0,
          lines: ['Added squarel'],
        },
      },
    })
    const taskId = await h.handle('action:run', APP, {
      componentId: 'squarel',
      kind: 'fix',
      id: 'register-mcp',
      label: 'Đăng ký lại',
    })
    expect(typeof taskId).toBe('string')
    await h.idle()
    const mine = events
      .filter((e) => e.event === 'task:event')
      .map((e) => e.payload as { taskId: string; kind: string })
    expect(mine.every((e) => e.taskId === taskId)).toBe(true)
    expect(mine.at(-1)?.kind).toBe('done')
  })

  describe('arts:import', () => {
    const FOLDER = join(ROOT, 'proj')
    const argv = 'pnpm cli art_import --slug cat'
    const files = {
      [join(DATA, 'workspaces', 'p.json')]: JSON.stringify({ schema: 1, id: 'p', name: 'P', folder: FOLDER }),
      [join(FOLDER, '.squarel', 'project.json')]: JSON.stringify({ schema: 1, id: 'p', name: 'P' }),
    }

    it('runs the CLI in the Squarel folder with SQUAREL_PROJECT_DIR', async () => {
      const { h, d, events } = setup({ files, run: { [argv]: { code: 0, lines: ['Moved'] } } })
      const calls: { argv: string[]; cwd: string; env?: Record<string, string> }[] = []
      const run = d.run.bind(d)
      d.run = (spec) => {
        calls.push({ argv: spec.argv, cwd: spec.cwd ?? '', env: spec.env })
        return run(spec)
      }
      const taskId = await h.handle('arts:import', APP, { slug: 'cat', workspaceId: 'p' })
      expect(taskId).toMatch(/^squarel:import-art:cat#/)
      await h.idle()
      expect(calls).toEqual([{ argv: argv.split(' '), cwd: SQ, env: { SQUAREL_PROJECT_DIR: FOLDER } }])
      const last = events.filter((e) => e.event === 'task:event').at(-1)?.payload as { kind: string }
      expect(last.kind).toBe('done')
    })

    it('a failed move shows the CLI error and does not claim the old art is intact', async () => {
      const msg =
        '[UNAVAILABLE] Art "cat" was moved to D:\\p\\squarel_art\\cat, but the old folder could not be fully removed'
      const { h, events } = setup({ files, run: { [argv]: { code: 1, lines: ['working…', msg] } } })
      await h.handle('arts:import', APP, { slug: 'cat', workspaceId: 'p' })
      await h.idle()
      const last = events.filter((e) => e.event === 'task:event').at(-1)?.payload as {
        kind: string
        text: string
      }
      expect(last.kind).toBe('error')
      expect(last.text).toMatch(/^Chuyển art chưa xong/)
      expect(last.text).toContain('was moved to D:\\p\\squarel_art\\cat')
      expect(last.text).not.toContain('art cũ vẫn còn')
    })

    it('rejects a slug that is not a Squarel art id', async () => {
      const { h } = setup({ files })
      for (const slug of ['-rf', 'A', 'a/b', '..', '', 'a'.repeat(65)])
        await expect(h.handle('arts:import', APP, { slug, workspaceId: 'p' })).rejects.toThrow()
    })

    it('refuses an unknown workspace or slug', async () => {
      const { h } = setup({ files })
      await expect(h.handle('arts:import', APP, { slug: 'cat', workspaceId: 'nope' })).rejects.toThrow(
        /Không có dự án/,
      )
      await expect(h.handle('arts:import', APP, { slug: 'ghost', workspaceId: 'p' })).rejects.toThrow(
        /Không có art cũ/,
      )
    })
  })

  it('a fix that succeeds runs the health checks again, so the row shows the new result', async () => {
    const { h, events } = setup()
    await h.handle('checks:run', APP, undefined)
    const before = events.filter((e) => e.event === 'checks:changed').length
    await h.handle('action:run', APP, { componentId: 'squarel', kind: 'fix', id: 'register-mcp', label: 'x' })
    await h.idle()
    const kinds = events.map((e) =>
      e.event === 'task:event' ? (e.payload as { kind: string }).kind : e.event,
    )
    expect(events.filter((e) => e.event === 'checks:changed')).toHaveLength(before + 1)
    expect(kinds.lastIndexOf('checks:changed')).toBeGreaterThan(kinds.lastIndexOf('done'))
  })

  it('a fix does not run checks that were never shown (the wizard checks on its own)', async () => {
    const { h, events } = setup()
    await h.handle('action:run', APP, { componentId: 'squarel', kind: 'fix', id: 'register-mcp', label: 'x' })
    await h.idle()
    expect(events.filter((e) => e.event === 'checks:changed')).toHaveLength(0)
  })

  it('arts:recent gathers the newest arts of two projects with refs', async () => {
    const { h } = setup({
      files: {
        [join(FOLDER_A, 'squarel_art', 'dog', 'project.json')]: JSON.stringify({
          name: 'Dog',
          updatedAt: '2026-01-04T00:00:00Z',
          head: 'v000001',
        }),
        [join(FOLDER_A, 'squarel_art', 'BAD', 'project.json')]: '{}',
      },
    })
    const list = (await h.handle('arts:recent', APP, undefined)) as {
      ref: string
      name: string
      projectName: string
      version: string
    }[]
    expect(list.map((p) => p.ref)).toEqual(['b/hero', 'a/dog', 'a/cat'])
    expect(list.map((p) => p.projectName)).toEqual(['Beta', 'Alpha', 'Alpha'])
    expect(list[2]?.name).toBe('Cat')
    expect(list[2]?.version).toBe('v000002')
  })

  it('window:close hides to the tray only when closeToTray is on', async () => {
    const { h, windowCalls } = setup()
    await h.handle('window:minimize', APP, undefined)
    await h.handle('window:close', APP, undefined)
    await h.handle('state:set', APP, { closeToTray: false })
    await h.handle('window:close', APP, undefined)
    expect(windowCalls).toEqual(['minimize', 'hide', 'quit'])
    await expect(
      h.handle('window:close', { url: APP_URL, fromAppWindow: false }, undefined),
    ).rejects.toThrow()
  })
})

const ASEPRITE_MANIFEST = readFileSync(
  join(__dirname, '..', '..', 'integrations', 'aseprite', 'integration.json'),
  'utf8',
)
const EXE = join(ROOT, 'tools', 'aseprite', 'Aseprite.exe')

function withAseprite(fx: Fixtures = {}) {
  return setup({
    ...fx,
    files: {
      [join(SQ, 'integrations', 'aseprite', 'integration.json')]: ASEPRITE_MANIFEST,
      [join(SQ, '.env')]: `CLOUDFLARE_API_TOKEN=${CF_TOKEN}\r\nDATA_DIR=${DATA}\r\nASEPRITE_PATH=${EXE}\r\n`,
      [EXE]: '',
      ...fx.files,
    },
    run: { [`${EXE} -b --version`]: { code: 0, lines: ['Aseprite 1.3.18.6-x64'] }, ...fx.run },
  })
}

describe('launch actions (from the manifest only)', () => {
  const ref = (id: string, extra: object = {}) => ({
    componentId: 'aseprite',
    kind: 'launch',
    id,
    label: 'ignored',
    ...extra,
  })

  it('refuses launch actions of an unselected integration', async () => {
    const { h, launched } = withAseprite()
    await expect(h.handle('action:run', APP, ref('open'))).rejects.toThrow(/Chưa chọn/)
    expect(launched).toEqual([])
  })

  it('runs the default action and "open without sync" with SQUAREL_NO_SYNC only there', async () => {
    const { h, launched, events } = withAseprite()
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    await h.handle('action:run', APP, ref('open'))
    await h.idle()
    await h.handle('action:run', APP, ref('open-plain'))
    await h.idle()
    expect(launched).toEqual([
      { argv: [EXE], cwd: SQ },
      { argv: [EXE], cwd: SQ, env: { SQUAREL_NO_SYNC: '1' } },
    ])
    const done = events.filter(
      (e) => e.event === 'task:event' && (e.payload as { kind?: string }).kind === 'done',
    )
    expect(done).toHaveLength(2)
  })

  it('actions and components resolve the newest ref without reading any version file', async () => {
    const { h, d } = withAseprite({
      files: { [join(FOLDER_B, 'squarel_art', 'hero', 'versions', 'v000001.json.gz')]: 'not gzip' },
    })
    const reads: string[] = []
    const readFile = d.fs.readFile.bind(d.fs)
    d.fs.readFile = ((p: string, ...rest: unknown[]) => {
      reads.push(String(p))
      return (readFile as (...a: unknown[]) => unknown)(p, ...rest)
    }) as typeof d.fs.readFile
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    await h.handle('components:list', APP, undefined)
    await h.handle('action:run', APP, ref('open-recent'))
    await h.idle()
    expect(reads.some((r) => r.endsWith('project.json'))).toBe(true)
    expect(reads.filter((r) => r.includes('versions'))).toEqual([])
  })

  it('a pickProject action refuses a ref that does not exist', async () => {
    const { h, bridgeTools, events } = withAseprite()
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    await h.handle('action:run', APP, ref('open-project', { art: 'b/nope' }))
    await h.idle()
    await h.handle('action:run', APP, ref('open-project', { art: 'zz/hero' }))
    await h.idle()
    expect(bridgeTools).toEqual([])
    const ends = events
      .filter((e) => e.event === 'task:event')
      .map((e) => e.payload as { kind?: string })
      .filter((p) => p.kind === 'done' || p.kind === 'error')
    expect(ends.map((p) => p.kind)).toEqual(['error', 'error'])
  })

  it('open-recent sends open_in_editor with the newest ref; a picked existing ref is used', async () => {
    const { h, bridgeTools, events } = withAseprite()
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    await h.handle('action:run', APP, ref('open-recent'))
    await h.idle()
    expect(bridgeTools).toEqual([{ name: 'open_in_editor', input: {}, ref: 'b/hero' }])

    await h.handle('action:run', APP, ref('open-project', { art: 'a/nope' }))
    await h.idle()
    expect(bridgeTools).toHaveLength(1)
    const ends = events
      .filter((e) => e.event === 'task:event')
      .map((e) => e.payload as { kind?: string })
      .filter((p) => p.kind === 'done' || p.kind === 'error')
    expect(ends.at(-1)?.kind).toBe('error')
    await h.handle('action:run', APP, ref('open-project', { art: 'a/cat' }))
    await h.idle()
    expect(bridgeTools.at(-1)).toEqual({ name: 'open_in_editor', input: {}, ref: 'a/cat' })
    // A path is never a valid art ref.
    await expect(h.handle('action:run', APP, ref('open-project', { art: '..\\x' }))).rejects.toThrow(
      /không hợp lệ/,
    )
  })

  it('reveal opens the detected exe folder; labels substitute {recentProject}', async () => {
    const { h, folders } = withAseprite()
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    await h.handle('action:run', APP, ref('folder'))
    await h.idle()
    expect(folders).toEqual([join(ROOT, 'tools', 'aseprite')])
    const comps = (await h.handle('components:list', APP, undefined)) as {
      id: string
      actions: { kind: string; label: string }[]
    }[]
    const labels = comps.find((c) => c.id === 'aseprite')?.actions.filter((a) => a.kind === 'launch')
    expect(labels?.map((a) => a.label)).toEqual([
      'Mở Aseprite',
      'Mở art…',
      'Mở b/hero',
      'Mở không đồng bộ',
      'Mở thư mục cài đặt',
    ])
  })

  it('hides {recentProject} actions while there is no art', async () => {
    const { h, d } = withAseprite()
    await d.fs.rm(join(FOLDER_A, 'squarel_art', 'cat', 'project.json'))
    await d.fs.rm(join(FOLDER_B, 'squarel_art', 'hero', 'project.json'))
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    const comps = (await h.handle('components:list', APP, undefined)) as {
      id: string
      actions: { kind: string; id: string }[]
    }[]
    const ids = comps.find((c) => c.id === 'aseprite')?.actions.filter((a) => a.kind === 'launch')
    expect(ids?.map((a) => a.id)).toEqual(['open', 'open-project', 'open-plain', 'folder'])
  })
})

describe('logs, clipboard, about, license', () => {
  const LOGDIR = join(DATA, 'logs')
  const line = (o: object) => `${JSON.stringify(o)}\n`

  function withLogs() {
    return setup({
      realpaths: { [join(LOGDIR, 'evil.log')]: join(ELSEWHERE, 'secret.txt') },
      files: {
        [join(LOGDIR, 'bridge-2026-01-01.log')]:
          line({
            ts: '2026-01-01T10:00:01Z',
            level: 'info',
            name: 'bridge',
            msg: 'editor hello',
            client: 'aseprite',
          }) +
          line({
            ts: '2026-01-01T10:00:03Z',
            level: 'warn',
            name: 'bridge',
            msg: `token ${CF_TOKEN} leaked`,
          }),
        [join(LOGDIR, 'mcp-2026-01-01.log')]:
          line({ ts: '2026-01-01T10:00:02Z', level: 'error', name: 'mcp', msg: 'auth: Bearer abc.def-123' }) +
          line({
            ts: '2026-01-01T10:00:04Z',
            level: 'info',
            name: 'mcp',
            msg: 'fetch https://u:p4ss@example.com/x?token=zzz',
          }),
        [join(LOGDIR, 'evil.log')]: `{"ts":"2026-01-01T09:00:00Z","msg":"outside"}`,
        [join(LOGDIR, 'notes.txt')]: `raw ${CF_TOKEN}`,
      },
    })
  }

  it('logs:read merges, sorts, filters and redacts before leaving main', async () => {
    const { h } = withLogs()
    const all = (await h.handle('logs:read', APP, {})) as {
      dir: string
      sources: string[]
      lines: { ts: string; level: string; source: string; text: string }[]
    }
    expect(all.dir).toBe(LOGDIR)
    expect(all.sources).toEqual(expect.arrayContaining(['bridge', 'mcp', 'launcher']))
    expect(JSON.stringify(all)).not.toContain('outside')
    const data = all.lines.filter((l) => l.source !== 'launcher')
    expect(data.map((l) => l.ts)).toEqual([
      '2026-01-01T10:00:01Z',
      '2026-01-01T10:00:02Z',
      '2026-01-01T10:00:03Z',
      '2026-01-01T10:00:04Z',
    ])
    const json = JSON.stringify(all)
    expect(json).not.toContain(CF_TOKEN)
    expect(json).not.toContain('abc.def-123')
    expect(json).not.toContain('p4ss')
    expect(json).not.toContain('zzz')
    expect(json).toContain('••••6789')
    expect(data[0]?.text).toBe('editor hello · client=aseprite')

    const bridge = (await h.handle('logs:read', APP, { source: 'bridge' })) as { lines: { source: string }[] }
    expect(bridge.lines.map((l) => l.source)).toEqual(['bridge', 'bridge'])
    const errors = (await h.handle('logs:read', APP, { level: 'error' })) as { lines: { level: string }[] }
    expect(errors.lines.map((l) => l.level)).toEqual(['error'])
    const warn = (await h.handle('logs:read', APP, { level: 'warn' })) as { lines: { level: string }[] }
    expect(warn.lines.map((l) => l.level)).toEqual(['error', 'warn'])

    // No path input is accepted.
    await expect(h.handle('logs:read', APP, { dir: ELSEWHERE })).rejects.toThrow(/không hợp lệ/)
    await expect(h.handle('logs:read', APP, { source: '../x' })).rejects.toThrow(/không hợp lệ/)
  })

  it('clipboard:write redacts again in main', async () => {
    const { h, clipboard } = setup()
    await h.handle('clipboard:write', APP, { text: `a ${CF_TOKEN} b Bearer qqq.www` })
    expect(clipboard).toEqual(['a ••••6789 b Bearer ••••'])
    await expect(h.handle('clipboard:write', APP, { text: 1 })).rejects.toThrow(/không hợp lệ/)
  })

  it('license:open opens only the fixed bundled path; app:about reports versions', async () => {
    const { h, opened } = setup()
    await h.handle('license:open', APP, undefined)
    await expect(h.handle('license:open', APP, { path: ELSEWHERE })).rejects.toThrow(/không hợp lệ/)
    expect(opened).toEqual([LICENSE])
    expect(await h.handle('app:about', APP, undefined)).toEqual({
      launcherVersion: '0.2.0',
      squarelVersion: null,
      repoUrl: 'https://github.com/example/repo',
    })
  })
})

describe('setup:info', () => {
  const tools = (extra: Fixtures['run'] = {}): Fixtures => ({
    run: {
      'node --version': { code: 0, lines: ['v24.19.0'] },
      'git --version': { code: 0, lines: ['git version 2.55.0'] },
      'pnpm -v': { code: 0, lines: ['10.20.0'] },
      ...extra,
    },
    files: { [join(SQ, 'node_modules', '.modules.yaml')]: 'x' },
  })

  it('a missing Claude Code does not reopen a finished setup', async () => {
    const { h } = setup(tools())
    expect(await h.handle('setup:info', APP, { refresh: false })).toMatchObject({ step: 'done' })
  })

  it('Node missing reopens step 2 once per start; "Bỏ qua, vào launcher" then sticks', async () => {
    const { h, getState } = setup()
    expect(await h.handle('setup:info', APP, { refresh: false })).toMatchObject({ step: 2 })
    expect(getState().setupStep).toBe(2)
    await h.handle('state:set', APP, { setupStep: 'done' })
    expect(getState().setupCompleted).toBeUndefined() // a skip is not a finished setup
    expect(await h.handle('setup:info', APP, { refresh: false })).toMatchObject({ step: 'done' })
  })

  it('a returning user back at step 2 is done as soon as step 2 is satisfied', async () => {
    const { h } = setup(tools())
    await h.handle('state:set', APP, { setupStep: 4 })
    await h.handle('state:set', APP, { setupStep: 'done' })
    await h.handle('state:set', APP, { setupStep: 2, mode: 'clone' })
    expect(await h.handle('setup:info', APP, { refresh: false })).toMatchObject({ step: 'done' })
    // Someone who never finished goes on to step 3 instead.
    const fresh = setup(tools())
    await fresh.h.handle('state:set', APP, { setupStep: 2, mode: 'clone' })
    expect(fresh.getState().setupCompleted).toBeUndefined()
    expect(await fresh.h.handle('setup:info', APP, { refresh: false })).toMatchObject({ step: 2 })
  })
})

describe('redactText', () => {
  it('masks .env secrets, URL credentials, Bearer tokens and token query params', () => {
    expect(redactText('x secret-value-1234 y', ['secret-value-1234'])).toBe('x ••••1234 y')
    expect(redactText('git https://user:pw@host/repo', [])).toBe('git https://***@host/repo')
    expect(redactText('Authorization: Bearer eyJ.abc_d', [])).toBe('Authorization: Bearer ••••')
    expect(redactText('ws://127.0.0.1:4321/bridge?token=abc&x=1', [])).toBe(
      'ws://127.0.0.1:4321/bridge?token=••••&x=1',
    )
    expect(redactText('short abc', ['abc'])).toBe('short abc') // < 4 characters are never matched
  })
})

describe('tasks and the quit path (Task 15)', () => {
  /** Holds `pnpm install` (squarel:deps, a Squarel-folder task) until aborted. */
  function holdInstall(d: ReturnType<typeof setup>['d']) {
    const seen: { signal?: AbortSignal } = {}
    const run = d.run
    d.run = async (spec) => {
      if (spec.argv.join(' ') === 'pnpm install') {
        seen.signal = spec.signal
        await new Promise<void>((r) => {
          if (spec.signal?.aborted) return r()
          spec.signal?.addEventListener('abort', () => r(), { once: true })
        })
        return { code: -1 }
      }
      return run(spec)
    }
    return seen
  }

  it('checks:run skips the MCP smoke test while a Squarel-folder task runs (N2)', async () => {
    let smokes = 0
    const { h, d } = setup(
      {},
      {
        smoke: async () => {
          smokes++
          return { ok: true, tools: 3, ms: 5 }
        },
      },
    )
    holdInstall(d)
    await h.handle('action:run', APP, { componentId: 'squarel', kind: 'install', id: 'deps', label: 'x' })
    const busy = (await h.runChecks()).find((r) => r.id === 'mcp-starts')
    expect(busy).toMatchObject({ result: 'warn' })
    expect(busy?.detail).toMatch(/bỏ qua/)
    expect(smokes).toBe(0)
    await h.abortTasks()
    const free = (await h.runChecks()).find((r) => r.id === 'mcp-starts')
    expect(free).toMatchObject({ result: 'pass' })
    expect(smokes).toBe(1)
  })

  it('scheduled checks never run claude mcp list (it starts every MCP server); checks:run does', async () => {
    const { h, d } = setup({
      run: { 'claude mcp list': { code: 0, lines: ['squarel: node x - ✓ Connected'] } },
    })
    const calls: string[] = []
    const run = d.run
    d.run = async (spec) => {
      calls.push(spec.argv.join(' '))
      return run(spec)
    }
    const scheduled = await h.runChecks({ scheduled: true })
    expect(calls).not.toContain('claude mcp list')
    expect(scheduled.map((r) => r.id)).not.toContain('claude-sees-squarel')
    const manual = (await h.handle('checks:run', APP, undefined)) as { id: string; result: string }[]
    expect(calls).toContain('claude mcp list')
    expect(manual.find((r) => r.id === 'claude-sees-squarel')?.result).toBe('pass')
    calls.length = 0
    const again = await h.runChecks({ scheduled: true })
    expect(calls).not.toContain('claude mcp list')
    expect(again.find((r) => r.id === 'claude-sees-squarel')?.result).toBe('pass')
  })

  it('runningTasks lists running tasks; abortTasks aborts their signal and waits for them', async () => {
    const { h, d, events } = setup()
    const seen = holdInstall(d)
    expect(h.runningTasks()).toEqual([])
    await h.handle('action:run', APP, { componentId: 'squarel', kind: 'install', id: 'deps', label: 'x' })
    expect(h.runningTasks()).toEqual(['Đang cài thư viện Squarel…'])
    while (!seen.signal) await new Promise((r) => setTimeout(r, 1))
    await h.abortTasks()
    expect(seen.signal.aborted).toBe(true)
    expect(h.runningTasks()).toEqual([])
    expect(events.some((e) => (e.payload as { kind?: string })?.kind === 'error')).toBe(true)
  })

  it('trayIntegrations lists selected integrations with their default launch action', async () => {
    const ase = join(SQ, 'integrations', 'aseprite')
    const { h } = setup({
      files: {
        [join(ase, 'integration.json')]: readFileSync(
          resolve(import.meta.dirname, '..', '..', 'integrations', 'aseprite', 'integration.json'),
          'utf8',
        ),
      },
    })
    expect(await h.trayIntegrations()).toEqual([])
    await h.handle('state:set', APP, { selected: ['aseprite'] })
    expect(await h.trayIntegrations()).toEqual([
      { name: 'Aseprite', ref: { componentId: 'aseprite', kind: 'launch', id: 'open', label: 'Aseprite' } },
    ])
  })

  it('a downloaded launcher update adds the install action; updates:apply installs it first', async () => {
    let ready: string | undefined
    let installs = 0
    const { h } = setup(
      {},
      {
        launcherUpdater: { check: async () => ({ ok: true, version: '0.3.0' }), ready: () => ready },
        installLauncherUpdate: () => void installs++,
      },
    )
    type View = { id: string; actions: { id: string }[]; latest?: string }
    const launcherRow = async () =>
      ((await h.handle('components:list', APP, undefined)) as View[]).find((c) => c.id === 'launcher')
    expect((await launcherRow())?.actions).toEqual([])
    ready = '0.3.0'
    const row = await launcherRow()
    expect(row?.actions.map((a) => a.id)).toEqual(['install'])
    expect(row?.latest).toBe('0.3.0')
    await h.handle('updates:apply', APP, undefined)
    await h.idle()
    expect(installs).toBe(1)
  })
})

describe('arts with a rig: info, preview, detail and open-with', () => {
  const ARTS = join(FOLDER_A, 'squarel_art')
  const PNG_BYTES = '\x89PNG\r\n\x1a\nstrip'
  const BLENDER_MANIFEST = JSON.stringify({
    schema: 1,
    id: 'blender',
    name: 'Blender',
    description: 'd',
    icon: 'icon.png',
    accent: '#F28C28',
    platforms: ['win32'],
    detect: { env: 'BLENDER_PATH' },
    install: [],
    launch: [{ id: 'open', label: 'Mở', default: true, run: ['{exe}'] }],
    checks: [],
  })
  const rigFiles = (extra: Record<string, string> = {}) => ({
    [join(ARTS, 'cat', 'rig', 'rig.json')]: JSON.stringify({
      template: 'humanoid-side',
      sprites: 'cat-sprites',
      animations: [
        { name: 'walk', motion: 'walk', edited: false },
        { name: 'jump', motion: 'jump', edited: true },
        { name: 'wave', motion: 'wave', edited: false },
      ],
    }),
    [join(ARTS, 'cat', 'rig', 'motions', 'walk.json')]: JSON.stringify({
      id: 'walk',
      fps: 12,
      loop: true,
      generated: { by: 'ai', prompt: 'đi bộ chậm', at: 'x' },
    }),
    [join(ARTS, 'cat', 'rig', 'motions', 'wave.json')]: JSON.stringify({ id: 'wave', fps: 8, loop: false }),
    [join(ARTS, 'cat', 'rig', 'last-render.json')]: JSON.stringify({
      versionId: 'v000007',
      at: '2026-01-01T11:00:00.000Z',
      frames: 9,
      animations: [],
      outlineGaps: 0,
      warnings: ['jump: frame 1 chạm mép'],
    }),
    [join(ARTS, 'cat', 'rig', '.blender-open.json')]: JSON.stringify({ pid: 4242, image: 'blender.exe' }),
    [join(ARTS, 'cat-sprites', 'project.json')]: JSON.stringify({
      slug: 'cat-sprites',
      name: 'Cat sprites',
      updatedAt: '2026-01-01T09:00:00.000Z',
      head: 'v000007',
    }),
    [join(ARTS, 'cat-sprites', 'preview.json')]: JSON.stringify({
      head: 'v000007',
      frameW: 8,
      frameH: 8,
      frames: Array.from({ length: 9 }, (_, i) => ({ x: i * 8, durationMs: 100 })),
      tags: [
        { name: 'walk', from: 0, to: 3 },
        { name: 'jump', from: 4, to: 5 },
        { name: 'wave', from: 6, to: 8 },
      ],
      rig: { parts: 'cat' },
    }),
    [join(ARTS, 'cat-sprites', 'preview.png')]: PNG_BYTES,
    ...extra,
  })

  it('lists the rig of a parts art and of its sprites art, and whether Blender has it open', async () => {
    const { h } = withAseprite({ files: rigFiles(), alivePids: [4242] })
    const ws = (await h.handle('workspaces:get', APP, { id: 'a' })) as {
      arts: { slug: string; rig?: unknown; anim?: unknown }[]
    }
    const cat = ws.arts.find((a) => a.slug === 'cat')
    const sprites = ws.arts.find((a) => a.slug === 'cat-sprites')
    expect(cat?.rig).toEqual({ role: 'parts', partner: 'cat-sprites', animations: 3, openInBlender: true })
    expect(sprites?.rig).toEqual({ role: 'sprites', partner: 'cat', animations: 3, openInBlender: true })
    expect(sprites?.anim).toEqual({ frames: 9, tags: ['walk', 'jump', 'wave'] })
    const closed = withAseprite({ files: rigFiles() }) // pid 4242 is not running
    const ws2 = (await closed.h.handle('workspaces:get', APP, { id: 'a' })) as typeof ws
    expect(ws2.arts.find((a) => a.slug === 'cat')?.rig).toMatchObject({ openInBlender: false })
  })

  it('a broken rig.json leaves the art listed without rig info', async () => {
    const { h } = withAseprite({ files: { [join(ARTS, 'cat', 'rig', 'rig.json')]: '{nope' } })
    const ws = (await h.handle('workspaces:get', APP, { id: 'a' })) as {
      arts: { slug: string; rig?: unknown }[]
    }
    expect(ws.arts.find((a) => a.slug === 'cat')).toBeDefined()
    expect(ws.arts.find((a) => a.slug === 'cat')?.rig).toBeUndefined()
  })

  it('reads the preview strip, but not through a link out of the art or when too big', async () => {
    const { h } = withAseprite({ files: rigFiles() })
    const p = (await h.handle('arts:preview', APP, { ref: 'a/cat-sprites' })) as {
      png: string
      frames: unknown[]
      tags: { name: string }[]
    }
    expect(p.png.startsWith('data:image/png;base64,')).toBe(true)
    expect(p.frames).toHaveLength(9)
    expect(p.tags.map((t) => t.name)).toEqual(['walk', 'jump', 'wave'])

    const outside = join(ROOT, 'secret.png')
    const linked = withAseprite({
      files: rigFiles({ [outside]: PNG_BYTES }),
      links: { [join(ARTS, 'cat-sprites', 'preview.png')]: outside },
    })
    expect(await linked.h.handle('arts:preview', APP, { ref: 'a/cat-sprites' })).toBeNull()

    const big = withAseprite({
      files: rigFiles({
        [join(ARTS, 'cat-sprites', 'preview.png')]: PNG_BYTES + 'x'.repeat(1024 * 1024 + 1),
      }),
    })
    expect(await big.h.handle('arts:preview', APP, { ref: 'a/cat-sprites' })).toBeNull()
  })

  it('details each animation with where it came from', async () => {
    const { h } = withAseprite({ files: rigFiles(), alivePids: [4242] })
    const d = (await h.handle('arts:detail', APP, { ref: 'a/cat' })) as {
      animations: {
        name: string
        frames: number
        fps: number
        loop: boolean
        source: string
        prompt?: string
      }[]
      openInBlender: boolean
      partsRef?: string
      spritesRef?: string
      lastRender?: { versionId: string; warnings: string[] }
    }
    expect(d.animations.map((a) => [a.name, a.frames, a.source])).toEqual([
      ['walk', 4, 'ai'],
      ['jump', 2, 'edited'],
      ['wave', 3, 'hand'],
    ])
    expect(d.animations[0]).toMatchObject({ fps: 12, loop: true, prompt: 'đi bộ chậm' })
    expect(d.animations[2]).toMatchObject({ fps: 8, loop: false })
    expect(d).toMatchObject({ openInBlender: true, partsRef: 'a/cat', spritesRef: 'a/cat-sprites' })
    expect(d.lastRender).toMatchObject({ versionId: 'v000007', warnings: ['jump: frame 1 chạm mép'] })
    const viaSprites = (await h.handle('arts:detail', APP, { ref: 'a/cat-sprites' })) as typeof d
    expect(viaSprites.partsRef).toBe('a/cat')
  })

  it('opens with Aseprite, Blender (on an animation) or the folder, and refuses what it cannot', async () => {
    const { h, bridgeTools, revealed } = withAseprite({
      files: { ...rigFiles(), [join(SQ, 'integrations', 'blender', 'integration.json')]: BLENDER_MANIFEST },
    })
    await h.handle('state:set', APP, { selected: ['aseprite', 'blender'] })
    await expect(h.handle('arts:openWith', APP, { ref: 'a/nope', app: 'aseprite' })).rejects.toThrow(/art/)
    await expect(h.handle('arts:openWith', APP, { ref: 'a/cat', app: 'blender' })).rejects.toThrow(/Blender/)
    await h.handle('arts:openWith', APP, { ref: 'a/cat-sprites', app: 'aseprite' })
    expect(bridgeTools.at(-1)).toEqual({ name: 'open_in_editor', input: {}, ref: 'a/cat-sprites' })
    await h.handle('arts:openWith', APP, { ref: 'a/cat', app: 'folder' })
    expect(revealed.at(-1)).toBe(join(ARTS, 'cat', 'project.json'))

    const BLENDER = join(ROOT, 'tools', 'blender.exe')
    const env = `CLOUDFLARE_API_TOKEN=${CF_TOKEN}\r\nDATA_DIR=${DATA}\r\nASEPRITE_PATH=${EXE}\r\nBLENDER_PATH=${BLENDER}\r\n`
    const withBlender = withAseprite({
      files: {
        ...rigFiles(),
        [BLENDER]: '',
        [join(SQ, '.env')]: env,
        [join(SQ, 'integrations', 'blender', 'integration.json')]: BLENDER_MANIFEST,
      },
    })
    await withBlender.h.handle('state:set', APP, { selected: ['aseprite', 'blender'] })
    await withBlender.h.handle('arts:openWith', APP, { ref: 'a/cat', app: 'blender', animation: 'jump' })
    expect(withBlender.bridgeTools.at(-1)).toEqual({
      name: 'rig_open',
      input: { animation: 'jump' },
      ref: 'a/cat',
    })

    // An art saved by a newer Squarel: no editor, the folder still opens.
    const catJson = join(ARTS, 'cat', 'project.json')
    const locked = withAseprite({
      files: {
        ...rigFiles(),
        [catJson]: JSON.stringify({
          name: 'Cat',
          updatedAt: '2026-01-03T00:00:00Z',
          head: 'v000002',
          format: 2,
          minVersion: '0.9.0',
        }),
        [BLENDER]: '',
        [join(SQ, '.env')]: env,
        [join(SQ, 'integrations', 'blender', 'integration.json')]: BLENDER_MANIFEST,
      },
    })
    await locked.h.handle('state:set', APP, { selected: ['aseprite', 'blender'] })
    for (const app of ['aseprite', 'blender'] as const)
      await expect(locked.h.handle('arts:openWith', APP, { ref: 'a/cat', app })).rejects.toThrow(
        'Art này cần Squarel ≥ 0.9.0 để sửa',
      )
    expect(locked.bridgeTools).toEqual([])
    await locked.h.handle('arts:openWith', APP, { ref: 'a/cat', app: 'folder' })
    expect(locked.revealed.at(-1)).toBe(catJson)
  })
})

describe('odd but valid rig files never break a page', () => {
  const ARTS = join(FOLDER_A, 'squarel_art')
  const odd = {
    [join(ARTS, 'cat', 'rig', 'rig.json')]: JSON.stringify({
      template: 'humanoid-side',
      sprites: 'cat-sprites',
      animations: [
        { name: 'walk', motion: 'walk', edited: false },
        { name: 'huge', motion: 'huge', edited: false },
      ],
    }),
    [join(ARTS, 'cat', 'rig', 'motions', 'walk.json')]: JSON.stringify({ id: 'walk', fps: 0, loop: true }),
    [join(ARTS, 'cat', 'rig', 'motions', 'huge.json')]: JSON.stringify({
      id: 'huge',
      fps: -3.5,
      loop: false,
    }),
    [join(ARTS, 'cat', 'rig', 'last-render.json')]: JSON.stringify({
      versionId: 'v000007',
      at: `2026-01-01T11:00:00.000Z${'x'.repeat(100)}`,
      frames: 1.5,
      animations: [],
      outlineGaps: -1,
      warnings: ['w'.repeat(1000)],
    }),
    [join(ARTS, 'cat-sprites', 'project.json')]: JSON.stringify({
      slug: 'cat-sprites',
      name: 'Cat sprites',
      updatedAt: '2026-01-01T09:00:00.000Z',
      head: 'v000007',
    }),
    [join(ARTS, 'cat-sprites', 'preview.json')]: JSON.stringify({
      head: 'v000007',
      frameW: 8.5,
      frameH: -8,
      frames: Array.from({ length: 4 }, (_, i) => ({ x: i * 8, durationMs: 100 })),
      tags: [
        { name: 'walk', from: 0.5, to: 2.7 },
        { name: 'huge', from: 1, to: 1_000_000_000 },
        { name: 'backwards', from: 3, to: 1 },
      ],
      rig: { parts: 'cat' },
    }),
    [join(ARTS, 'cat-sprites', 'preview.png')]: '\x89PNG\r\n\x1a\nstrip',
  }

  it('arts:detail clamps tags to the frames, fps to a positive number, and the last render to valid values', async () => {
    const { h } = withAseprite({ files: odd })
    const d = (await h.handle('arts:detail', APP, { ref: 'a/cat' })) as {
      animations: { name: string; from: number; to: number; frames: number; fps: number }[]
      lastRender: { at: string; frames: number; outlineGaps: number; warnings: string[] }
    }
    expect(d.animations.map((a) => [a.name, a.from, a.to, a.frames])).toEqual([
      ['walk', 0, 2, 3],
      ['huge', 1, 3, 3],
    ])
    for (const a of d.animations) expect(a.fps).toBeGreaterThan(0)
    expect(d.lastRender.at.length).toBeLessThanOrEqual(40)
    expect(Number.isInteger(d.lastRender.frames)).toBe(true)
    expect(d.lastRender.outlineGaps).toBe(0)
    expect(d.lastRender.warnings[0].length).toBeLessThanOrEqual(300)
  })

  it('arts:preview with a broken frame size returns null instead of failing', async () => {
    const { h } = withAseprite({ files: odd })
    expect(await h.handle('arts:preview', APP, { ref: 'a/cat-sprites' })).toBeNull()
  })

  it('rigs:summary still lists the rig when last-render.json is odd', async () => {
    const { h } = withAseprite({ files: odd })
    const r = (await h.handle('rigs:summary', APP, undefined)) as {
      rigs: { ref: string }[]
      lastRender?: { at: string; frames: number; outlineGaps: number }
    }
    expect(r.rigs.map((x) => x.ref)).toEqual(['a/cat'])
    expect(r.lastRender?.at.length).toBeLessThanOrEqual(40)
    expect(r.lastRender?.outlineGaps).toBe(0)
  })

  it('opening an art never asks the network for newer versions', async () => {
    const w = withAseprite({ files: odd })
    const runs: string[] = []
    const run = w.d.run
    w.d.run = async (spec) => {
      runs.push(spec.argv.join(' '))
      return run(spec)
    }
    await w.h.handle('state:set', APP, { selected: ['aseprite'] })
    await w.h.handle('arts:openWith', APP, { ref: 'a/cat-sprites', app: 'aseprite' })
    expect(runs.filter((r) => r.includes('ls-remote'))).toEqual([])
    expect(runs.filter((r) => r.includes('claude') || r.includes('node --version'))).toEqual([])
  })
})
