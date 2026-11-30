import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { decode } from 'fast-png'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addFrame, celKey, createDoc, ensureColor, removeFrame } from '../src/core/index.ts'
import { ConflictError, renderPreview, Store, slugify } from '../src/store/store.ts'
import { ART_GITIGNORE, catalogPath, type Workspace } from '../src/store/workspace.ts'
import { celOf, spriteDoc, tempDir } from './helpers.ts'

const run = promisify(execFile)
let t: ReturnType<typeof tempDir>
let store: Store

beforeEach(async () => {
  t = tempDir()
  store = new Store(join(t.dir, 'squarel_art'))
  await store.init()
})
afterEach(() => t.cleanup())

describe('store', () => {
  it('slugifies Vietnamese names and refuses path escapes', () => {
    expect(slugify('Hiệp sĩ Đỏ #1')).toBe('hiep-si-do-1')
    expect(slugify('***')).toBe('project')
    expect(() => store.projectDir('../etc')).toThrow()
    expect(() => store.projectPath('ok', '..', 'other')).toThrow(/escapes/)
  })

  it('creates projects with unique slugs and reads head', async () => {
    const a = await store.createProject({ name: 'Knight', doc: spriteDoc(), source: 'claude' })
    const b = await store.createProject({ name: 'Knight', doc: spriteDoc(), source: 'claude' })
    expect(a.slug).toBe('knight')
    expect(b.slug).toBe('knight-2')
    const head = await store.readHead('knight')
    expect(head.versionId).toBe('v000001')
    expect(head.doc.palette).toEqual(spriteDoc().palette)
    expect(celOf(head.doc)).toEqual(celOf(spriteDoc()))
    expect((await store.listProjects()).map((p) => p.slug).sort()).toEqual(['knight', 'knight-2'])
  })

  it('commit enforces baseVersion (optimistic concurrency)', async () => {
    const p = await store.createProject({ name: 'x', doc: spriteDoc(), source: 'claude' })
    const { doc } = await store.readHead(p.slug)
    await store.commit(p.slug, { baseVersion: 'v000001', doc, source: 'editor', label: 'a' })
    await expect(
      store.commit(p.slug, { baseVersion: 'v000001', doc, source: 'editor', label: 'b' }),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('rejects invalid docs before writing', async () => {
    const p = await store.createProject({ name: 'x', doc: spriteDoc(), source: 'claude' })
    const { doc, versionId } = await store.readHead(p.slug)
    celOf(doc)[0] = 250
    await expect(
      store.commit(p.slug, { baseVersion: versionId, doc, source: 'claude', label: 'bad' }),
    ).rejects.toThrow(/invalid doc/)
    expect((await store.readHead(p.slug)).versionId).toBe('v000001')
  })

  it('undo walks back repeatedly and history is never rewritten', async () => {
    const p = await store.createProject({
      name: 'u',
      doc: createDoc({ width: 4, height: 4, purpose: 'game' }),
      source: 'claude',
    })
    for (let i = 0; i < 3; i++)
      await store.withHead(p.slug, 'claude', `px ${i}`, (doc) => {
        celOf(doc)[i] = 1
      })
    // v4 has pixels 0,1,2
    let r = await store.undo(p.slug, 'claude')
    expect(r.restored).toBe('v000003')
    expect([...celOf(r.doc).slice(0, 3)]).toEqual([1, 1, 0])
    r = await store.undo(p.slug, 'claude')
    expect(r.restored).toBe('v000002')
    r = await store.undo(p.slug, 'claude')
    expect(r.restored).toBe('v000001')
    await expect(store.undo(p.slug, 'claude')).rejects.toThrow(/nothing to undo/)
    const hist = await store.history(p.slug, 100)
    expect(hist).toHaveLength(7)
    const back = await store.restore(p.slug, 'v000004', 'claude')
    expect([...celOf(back.doc).slice(0, 3)]).toEqual([1, 1, 1])
  })

  it('serializes concurrent writers from two processes without losing changes', async () => {
    const p = await store.createProject({
      name: 'race',
      doc: createDoc({ width: 16, height: 16, purpose: 'game' }),
      source: 'claude',
    })
    const worker = join(import.meta.dirname, 'fixtures', 'commit-worker.ts')
    await Promise.all([
      run(process.execPath, [worker, store.root, p.slug, '0', '12']),
      run(process.execPath, [worker, store.root, p.slug, '100', '12']),
    ])
    const { versionId, doc } = await store.readHead(p.slug)
    expect(versionId).toBe('v000025')
    const cel = doc.cels[celKey(doc.layers[0].id, doc.frames[0].id)]
    for (let i = 0; i < 12; i++) {
      expect(cel[i]).toBe(1)
      expect(cel[100 + i]).toBe(1)
    }
    expect(existsSync(store.projectPath(p.slug, '.lock'))).toBe(false)
  }, 60000)

  it('saves and lists proposals', async () => {
    const p = await store.createProject({ name: 'p', doc: spriteDoc(), source: 'claude' })
    await store.saveProposal(
      p.slug,
      {
        id: 'p_test1',
        createdAt: new Date().toISOString(),
        kind: 'generate',
        baseVersion: 'v000001',
        request: { prompt: 'x' },
        provider: 'mock',
        model: 'mock',
        costUsd: 0,
        variants: [],
        status: 'open',
      },
      { 'sheet.png': new Uint8Array([1, 2, 3]) },
    )
    expect((await store.listProposals(p.slug, 'open')).map((x) => x.id)).toEqual(['p_test1'])
    expect([...(await store.readProposalFile(p.slug, 'p_test1', 'sheet.png'))]).toEqual([1, 2, 3])
    await expect(store.readProposal(p.slug, '../x')).rejects.toThrow()
  })

  it('init writes .gitignore, and adds missing lines to an existing one keeping the rest', async () => {
    const ws = { id: 'w', name: 'W', folder: t.dir, home: t.dir, config: {} } as unknown as Workspace
    const root = join(t.dir, 'kept', 'squarel_art')
    const kept = new Store(root, { project: ws, hooks: false })
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, '.gitignore'), 'custom\n*/thumb.png\n')
    await kept.init()
    await kept.init()
    const lines = readFileSync(join(root, '.gitignore'), 'utf8').split('\n').filter(Boolean)
    expect(lines[0]).toBe('custom')
    for (const l of ART_GITIGNORE.split('\n').filter(Boolean))
      expect(lines.filter((x) => x === l)).toEqual([l])
    const fresh = join(t.dir, 'fresh', 'squarel_art')
    await new Store(fresh, { project: ws, hooks: false }).init()
    expect(readFileSync(join(fresh, '.gitignore'), 'utf8')).toBe(ART_GITIGNORE)
    expect(ART_GITIGNORE).toBe(
      '*/.lock\n*.tmp\n*/.work-*.json\n*/proposals/\n*/exports/\n*/work.aseprite\n*/thumb.png\n.*.importing/\n*/rig/history/\n*/rig/renders/\n*/preview.png\n*/preview.json\n*/rig/*.blend1\n*/rig/.blender-open.json\n*/rig/.last-write.json\n*/rig/last-render.json\n',
    )
  })

  it('listProjects on a missing root returns [] and creates nothing', async () => {
    const root = join(t.dir, 'nope', 'squarel_art')
    expect(await new Store(root).listProjects()).toEqual([])
    expect(existsSync(root)).toBe(false)
  })

  it('freeSlug stays within 64 chars and terminates when a 64-char id is taken', async () => {
    const long = 'a'.repeat(64)
    mkdirSync(store.projectDir(long), { recursive: true })
    const next = await store.freeSlug(long)
    expect(next).toBe(`${'a'.repeat(62)}-2`)
    expect(next.length).toBeLessThanOrEqual(64)
    mkdirSync(store.projectDir(next), { recursive: true })
    expect(await store.freeSlug(long)).toBe(`${'a'.repeat(62)}-3`)
  }, 5000)

  it('a readOnly store refuses writes with its reason', async () => {
    const s = new Store(join(t.dir, 'legacy'), { readOnly: 'legacy art is read-only' })
    await expect(s.createProject({ name: 'x', doc: spriteDoc(), source: 'claude' })).rejects.toThrow(
      'legacy art',
    )
    const meta = {
      id: 'p_x',
      createdAt: '',
      kind: 'generate' as const,
      baseVersion: '',
      request: {},
      provider: 'mock',
      model: 'mock',
      costUsd: 0,
      variants: [],
      status: 'open' as const,
    }
    const writes: Promise<unknown>[] = [
      s.writeProjectFile('x', 'a.txt', 'a'),
      s.commit('x', { baseVersion: '', doc: spriteDoc(), source: 'claude', label: 'l' }),
      s.withHead('x', 'claude', 'l', () => {}),
      s.restore('x', 'v000001', 'claude'),
      s.undo('x', 'claude'),
      s.saveProposal('x', meta, {}),
      s.updateProposal('x', meta),
    ]
    for (const w of writes) await expect(w).rejects.toThrow('legacy art')
  })

  it('init on a readOnly store is a no-op that creates nothing', async () => {
    const root = join(t.dir, 'legacy-missing')
    const ws = { id: 'w', name: 'W', folder: t.dir, home: t.dir, config: {} } as unknown as Workspace
    await expect(new Store(root, { readOnly: 'r', project: ws }).init()).resolves.toBeUndefined()
    expect(existsSync(root)).toBe(false)
  })

  describe('format marks', () => {
    const NEWER = /newer Squarel \(needs ≥ 0\.9\.0\)/
    const meta = (id: string) => ({
      id,
      createdAt: '',
      kind: 'generate' as const,
      baseVersion: '',
      request: {},
      provider: 'mock',
      model: 'mock',
      costUsd: 0,
      variants: [],
      status: 'open' as const,
    })
    const mark = (slug: string, extra: Record<string, unknown>) => {
      const f = store.projectPath(slug, 'project.json')
      writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), ...extra }, null, 2))
    }

    it('an art saved by a newer format is read-only but can still be read and exported', async () => {
      const p = await store.createProject({ name: 'Knight', doc: spriteDoc(), source: 'claude' })
      await store.withHead(p.slug, 'claude', 'two', (doc) => {
        celOf(doc)[0] = 1
      })
      await store.saveProposal(p.slug, meta('p_old'), {})
      mark(p.slug, { format: 2, minVersion: '0.9.0' })
      const { doc } = await store.readHead(p.slug)
      expect(await store.history(p.slug)).toHaveLength(2)
      const writes: (() => Promise<unknown>)[] = [
        () => store.commit(p.slug, { baseVersion: 'v000002', doc, source: 'claude', label: 'l' }),
        () => store.withHead(p.slug, 'claude', 'l', () => {}),
        () => store.restore(p.slug, 'v000001', 'claude'),
        () => store.undo(p.slug, 'claude'),
        () => store.writeProjectFile(p.slug, 'rig/rig.json', '{}'),
        () => store.saveProposal(p.slug, meta('p_new'), {}),
        () => store.updateProposal(p.slug, meta('p_old')),
      ]
      for (const w of writes) await expect(w()).rejects.toThrow(NEWER)
      expect((await store.info(p.slug)).head).toBe('v000002')
      expect(existsSync(store.projectPath(p.slug, 'rig', 'rig.json'))).toBe(false)
      const out = await store.writeExport(p.slug, 'a.png', new Uint8Array([1]))
      expect(existsSync(out)).toBe(true)
      await expect(store.assertArtWritable(p.slug)).rejects.toThrow(NEWER)
    })

    it('a commit keeps fields it does not know in the art project.json', async () => {
      const p = await store.createProject({ name: 'Knight', doc: spriteDoc(), source: 'claude' })
      mark(p.slug, { format: 1, features: [], foo: { x: 1 } })
      await store.withHead(p.slug, 'claude', 'two', (doc) => {
        celOf(doc)[0] = 1
      })
      const raw = JSON.parse(readFileSync(store.projectPath(p.slug, 'project.json'), 'utf8'))
      expect(raw).toMatchObject({ format: 1, features: [], foo: { x: 1 }, head: 'v000002' })
    })

    it('a project saved by a newer format is read-only as a whole', async () => {
      const ws = {
        id: 'w',
        name: 'W',
        folder: t.dir,
        home: t.dir,
        config: { schema: 1, id: 'w', name: 'W', format: 2 },
      } as unknown as Workspace
      const before = await store.createProject({ name: 'Knight', doc: spriteDoc(), source: 'claude' })
      const s = new Store(join(t.dir, 'squarel_art'), { project: ws })
      await expect(s.createProject({ name: 'x', doc: spriteDoc(), source: 'claude' })).rejects.toThrow(
        /^Project "w" was saved by a newer Squarel\./,
      )
      const { doc } = await s.readHead(before.slug)
      await expect(
        s.commit(before.slug, { baseVersion: before.head, doc, source: 'claude', label: 'l' }),
      ).rejects.toMatchObject({ code: 'NEWER_FORMAT' })
      expect((await s.listProjects()).map((p) => p.slug)).toEqual(['knight'])
      // Viewing and exporting still work in a locked project (spec, Launcher banner).
      expect(existsSync(await s.writeExport(before.slug, 'a.png', new Uint8Array([1])))).toBe(true)
    })
  })

  it('the catalog goes to <home>/.squarel/arts.md', async () => {
    const ws = { id: 'w', name: 'W', folder: t.dir, home: t.dir, config: {} } as unknown as Workspace
    const s = new Store(join(t.dir, 'squarel_art'), { project: ws })
    await s.createProject({ name: 'Knight', doc: spriteDoc(), source: 'claude' })
    const md = readFileSync(catalogPath(t.dir), 'utf8')
    expect(md).toContain('## Knight')
    expect(md).toContain('`knight`')
  })
})

describe('preview strip', () => {
  function animated(frames: number) {
    const doc = spriteDoc()
    for (let i = 1; i < frames; i++) addFrame(doc, { durationMs: 100 + i * 10, copyFromId: doc.frames[0].id })
    doc.meta.tags = [{ name: 'run', from: 0, to: frames - 1 }]
    return doc
  }
  const previewJson = (slug: string) =>
    JSON.parse(readFileSync(store.projectPath(slug, 'preview.json'), 'utf8'))

  it('writes the frames side by side with their timing and tags', async () => {
    const p = await store.createProject({ name: 'Runner', doc: animated(3), source: 'claude' })
    const png = decode(readFileSync(store.projectPath(p.slug, 'preview.png')))
    expect([png.width, png.height]).toEqual([24, 8])
    const info = previewJson(p.slug)
    expect(info.head).toBe('v000001')
    expect([info.frameW, info.frameH]).toEqual([8, 8])
    expect(info.frames.map((f: { x: number }) => f.x)).toEqual([0, 8, 16])
    expect(info.frames[1].durationMs).toBe(110)
    expect(info.tags).toEqual([{ name: 'run', from: 0, to: 2 }])
    expect(info.rig).toBeUndefined()
  })

  it('writes nothing for one frame, and removes the preview when an art drops to one frame', async () => {
    const one = await store.createProject({ name: 'Still', doc: spriteDoc(), source: 'claude' })
    expect(existsSync(store.projectPath(one.slug, 'preview.json'))).toBe(false)
    const p = await store.createProject({ name: 'Runner', doc: animated(3), source: 'claude' })
    await store.withHead(p.slug, 'claude', 'trim', (doc) => {
      for (const f of doc.frames.slice(1)) removeFrame(doc, f.id)
      doc.meta.tags = []
    })
    expect(existsSync(store.projectPath(p.slug, 'preview.json'))).toBe(false)
    expect(existsSync(store.projectPath(p.slug, 'preview.png'))).toBe(false)
  })

  it('links a sprites art back to its parts art', async () => {
    const doc = animated(2)
    doc.meta.rig = { parts: 'knight', pivot: [4, 7] }
    const p = await store.createProject({ name: 'Knight sprites', doc, source: 'blender' })
    expect(previewJson(p.slug).rig).toEqual({ parts: 'knight' })
  })

  it('shrinks frames over 128 px and stays fast and under 1 MB on big noisy arts', async () => {
    const doc = createDoc({ width: 256, height: 256, purpose: 'game', palette: [] })
    const colors = Array.from({ length: 200 }, (_, i) =>
      ensureColor(doc, `#${((i * 2654435761) >>> 8).toString(16).padStart(6, '0').slice(0, 6)}`),
    )
    let seed = 1
    const cel = doc.cels[celKey(doc.layers[0].id, doc.frames[0].id)]
    for (let i = 0; i < cel.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      cel[i] = colors[seed % colors.length]
    }
    for (let i = 1; i < 60; i++) addFrame(doc, { copyFromId: doc.frames[0].id })
    const t0 = Date.now()
    const r = renderPreview(doc, 'v000001')!
    expect(Date.now() - t0).toBeLessThan(8000)
    expect([r.info.frameW, r.info.frameH]).toEqual([128, 128])
    expect(r.png.length).toBeLessThanOrEqual(1024 * 1024)
  })

  it('keeps preview files out of git', () => {
    for (const line of [
      '*/preview.png',
      '*/preview.json',
      '*/rig/*.blend1',
      '*/rig/.blender-open.json',
      '*/rig/.last-write.json',
      '*/rig/last-render.json',
    ])
      expect(ART_GITIGNORE.split('\n')).toContain(line)
  })
})
