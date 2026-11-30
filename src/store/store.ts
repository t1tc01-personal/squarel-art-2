import { appendFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { gunzipSync, gzipSync } from 'fflate'
import { deserializeDoc, serializeDoc } from '../core/codec.ts'
import { composeFrame, validateDoc } from '../core/doc.ts'
import { encodePng } from '../core/png.ts'
import type { Logger } from '../log.ts'
import type { PixelDoc, PixelDocJSON, Purpose, Source } from '../shared/types.ts'
import { formatBlock, NewerFormatError } from './format.ts'
import { exists, readJson, withLock, writeAtomic } from './fsutil.ts'
import { ART_GITIGNORE, type Workspace, writeCatalog } from './workspace.ts'

export interface ProjectInfo {
  slug: string
  name: string
  purpose: Purpose
  createdAt: string
  updatedAt: string
  head: string
}

/** Called after every commit (any Store method that appends a version), outside the project lock. */
export type CommitListener = (e: { slug: string; versionId: string; doc: PixelDoc }) => unknown

export const THUMB_MAX_SIDE = 128

/** Frame 0 as an RGBA PNG whose longest side is at most 128 (nearest-neighbor, integer upscale when small). */
export function renderThumb(doc: PixelDoc, maxSide = THUMB_MAX_SIDE): Uint8Array {
  const src = composeFrame(doc, doc.frames[0].id)
  const long = Math.max(doc.width, doc.height)
  const k = long <= maxSide ? Math.floor(maxSide / long) : maxSide / long
  const w = Math.max(1, Math.min(maxSide, Math.round(doc.width * k)))
  const h = Math.max(1, Math.min(maxSide, Math.round(doc.height * k)))
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const sy = Math.min(doc.height - 1, Math.floor((y * doc.height) / h))
    for (let x = 0; x < w; x++) {
      const sx = Math.min(doc.width - 1, Math.floor((x * doc.width) / w))
      const si = (sy * doc.width + sx) * 4
      const oi = (y * w + x) * 4
      data[oi] = src[si]
      data[oi + 1] = src[si + 1]
      data[oi + 2] = src[si + 2]
      data[oi + 3] = src[si + 3]
    }
  }
  return encodePng({ data, width: w, height: h })
}

export const PREVIEW_MAX_BYTES = 1024 * 1024

/** preview.json beside preview.png: where each frame sits in the strip, its timing, and the art's tags. */
export interface PreviewInfo {
  head: string
  frameW: number
  frameH: number
  frames: { x: number; durationMs: number }[]
  tags: { name: string; from: number; to: number }[]
  truncated?: boolean
  rig?: { parts: string }
}

export const PREVIEW_MAX_SIDE = 128

/** Every frame left to right, each at most 128 px on its long side; frames are dropped from the end to stay under 1 MB. */
export function renderPreview(
  doc: PixelDoc,
  head: string,
): { png: Uint8Array; info: PreviewInfo } | undefined {
  if (doc.frames.length < 2) return undefined
  const k = Math.ceil(Math.max(doc.width, doc.height) / PREVIEW_MAX_SIDE)
  const w = Math.ceil(doc.width / k)
  const h = Math.ceil(doc.height / k)
  const frames = doc.frames.map((f) => {
    const src = composeFrame(doc, f.id)
    if (k === 1) return src
    const out = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const si = (Math.min(doc.height - 1, y * k) * doc.width + Math.min(doc.width - 1, x * k)) * 4
        out.set(src.subarray(si, si + 4), (y * w + x) * 4)
      }
    return out
  })
  const strip = (n: number) => {
    const data = new Uint8ClampedArray(n * w * h * 4)
    for (let i = 0; i < n; i++)
      for (let y = 0; y < h; y++)
        data.set(frames[i].subarray(y * w * 4, (y + 1) * w * 4), (y * n * w + i * w) * 4)
    return encodePng({ data, width: n * w, height: h })
  }
  let n = doc.frames.length
  let png = strip(n)
  // Too big: guess the count from the size, then shrink by 20% until it fits (a few encodes, not n).
  if (png.length > PREVIEW_MAX_BYTES) {
    n = Math.max(1, Math.floor((n * PREVIEW_MAX_BYTES * 0.9) / png.length))
    png = strip(n)
    while (png.length > PREVIEW_MAX_BYTES && n > 1) {
      n = Math.max(1, Math.floor(n * 0.8))
      png = strip(n)
    }
  }
  const info: PreviewInfo = {
    head,
    frameW: w,
    frameH: h,
    frames: doc.frames.slice(0, n).map((f, i) => ({ x: i * w, durationMs: f.durationMs })),
    tags: (doc.meta.tags ?? []).map(({ name, from, to }) => ({ name, from, to })),
  }
  if (n < doc.frames.length) info.truncated = true
  if (doc.meta.rig) info.rig = { parts: doc.meta.rig.parts }
  return { png, info }
}

export interface VersionInfo {
  id: string
  parent: string | null
  ts: string
  source: Source
  label: string
  bytes: number
  /** Set when this version restores the content of an earlier one (undo/restore). */
  contentOf?: string
}

export class ConflictError extends Error {
  readonly head: string
  constructor(head: string) {
    super(`head moved to ${head}`)
    this.head = head
  }
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export function slugify(name: string): string {
  const s = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return s || 'project'
}

/** Decode a `versions/<id>.json.gz` file. */
export async function readVersionFile(path: string): Promise<PixelDoc> {
  const json = JSON.parse(new TextDecoder().decode(gunzipSync(await readFile(path)))) as { doc: PixelDocJSON }
  return deserializeDoc(json.doc)
}

export class Store {
  /** Folder holding one sub-folder per art (a project's `squarel_art/`, or a legacy DATA_DIR/projects). */
  readonly root: string
  /** Where thumb/catalog failures are reported (they never fail a commit). */
  log?: Logger
  readonly project?: Workspace
  private readonly readOnly?: string
  /** Set when `.squarel/project.json` was saved by a newer Squarel: no writes, but exports still work. */
  private readonly formatLock?: string
  private readonly commitListeners: CommitListener[] = []

  /**
   * `hooks: false` skips the built-in post-commit work (thumb.png and the project's art catalog).
   * `project` is the project whose art this is (enables .gitignore and the catalog);
   * `readOnly` is the error text every write throws.
   */
  constructor(
    root: string,
    o: { log?: Logger; hooks?: boolean; project?: Workspace; readOnly?: string } = {},
  ) {
    this.root = resolve(root)
    this.log = o.log
    this.project = o.project
    this.readOnly = o.readOnly
    this.formatLock = o.project ? formatBlock(o.project.config, `Project "${o.project.id}"`) : undefined
    if (o.hooks !== false) {
      this.onCommit(({ slug, doc }) => this.writeThumb(slug, doc))
      this.onCommit(({ slug, versionId, doc }) => this.writePreview(slug, versionId, doc))
      const project = o.project
      if (project) this.onCommit(() => writeCatalog(this, project, this.log))
    }
  }

  /** Throws the store's read-only reason when writes are blocked (duplicate id, legacy store, newer format). */
  assertWritable(): void {
    if (this.readOnly) throw new Error(this.readOnly)
    if (this.formatLock) throw new NewerFormatError(this.formatLock)
  }

  /** Throws NewerFormatError when this art was saved by a Squarel newer than this one (format.ts). */
  async assertArtWritable(slug: string): Promise<void> {
    this.assertWritable()
    this.checkArtMark(slug, await this.info(slug))
  }

  private checkArtMark(slug: string, info: unknown): void {
    const why = formatBlock(info, `Art "${slug}"`)
    if (why) throw new NewerFormatError(why)
  }

  /** Register a post-commit listener; returns a function that removes it. */
  onCommit(fn: CommitListener): () => void {
    this.commitListeners.push(fn)
    return () => {
      const i = this.commitListeners.indexOf(fn)
      if (i >= 0) this.commitListeners.splice(i, 1)
    }
  }

  private async afterCommit(slug: string, versionId: string, doc: PixelDoc): Promise<void> {
    for (const fn of [...this.commitListeners])
      try {
        await fn({ slug, versionId, doc })
      } catch (e) {
        this.log?.warn('post-commit hook failed', { slug, versionId, error: String(e) })
      }
  }

  /** <root>/<slug>/thumb.png (frame 0, longest side ≤ 128). */
  async writeThumb(slug: string, doc: PixelDoc): Promise<string> {
    const p = this.projectPath(slug, 'thumb.png')
    await writeAtomic(p, renderThumb(doc))
    return p
  }

  /** <root>/<slug>/preview.png + preview.json for animated arts; removed when the art has one frame. */
  async writePreview(slug: string, versionId: string, doc: PixelDoc): Promise<boolean> {
    const png = this.projectPath(slug, 'preview.png')
    const json = this.projectPath(slug, 'preview.json')
    const r = renderPreview(doc, versionId)
    if (!r) {
      await Promise.all([rm(png, { force: true }), rm(json, { force: true })])
      return false
    }
    await writeAtomic(png, r.png)
    await writeAtomic(
      json,
      `${JSON.stringify(r.info)}
`,
    )
    return true
  }

  projectDir(slug: string): string {
    if (!SLUG_RE.test(slug)) throw new Error(`invalid project slug "${slug}"`)
    return join(this.root, slug)
  }

  /** Resolve a path inside a project, refusing anything that escapes it. */
  projectPath(slug: string, ...parts: string[]): string {
    const root = this.projectDir(slug)
    const p = resolve(root, ...parts)
    if (p !== root && !p.startsWith(root + sep)) throw new Error('path escapes project directory')
    return p
  }

  /** Create the root and, for a project store, its .gitignore (missing lines are appended, user lines kept). */
  async init(): Promise<void> {
    if (this.readOnly || this.formatLock) return
    await mkdir(this.root, { recursive: true })
    if (this.project) {
      const ignore = join(this.root, '.gitignore')
      if (!(await exists(ignore))) return writeFile(ignore, ART_GITIGNORE)
      const text = await readFile(ignore, 'utf8')
      const have = new Set(text.split(/\r?\n/).map((l) => l.trim()))
      const missing = ART_GITIGNORE.split('\n').filter((l) => l && !have.has(l))
      const glue = text === '' || text.endsWith('\n') ? '' : '\n'
      if (missing.length) await appendFile(ignore, `${glue}${missing.join('\n')}\n`)
    }
  }

  async listProjects(): Promise<ProjectInfo[]> {
    if (!(await exists(this.root))) return []
    const out: ProjectInfo[] = []
    for (const e of await readdir(this.root, { withFileTypes: true })) {
      if (!e.isDirectory() || !SLUG_RE.test(e.name)) continue
      try {
        out.push(await this.info(e.name))
      } catch {
        /* skip broken project */
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async info(slug: string): Promise<ProjectInfo> {
    const file = this.projectPath(slug, 'project.json')
    if (!(await exists(file))) throw new Error(`project "${slug}" not found`)
    return readJson<ProjectInfo>(file)
  }

  async hasProject(slug: string): Promise<boolean> {
    return SLUG_RE.test(slug) && exists(this.projectPath(slug, 'project.json'))
  }

  /** `base`, or `base-2`, `base-3`… (clipped to 64 chars): the first id with no folder in this store. */
  async freeSlug(base: string): Promise<string> {
    let slug = base
    for (let i = 2; await exists(this.projectDir(slug)); i++) {
      const suffix = `-${i}`
      slug = `${base.slice(0, 64 - suffix.length)}${suffix}`
    }
    return slug
  }

  async createProject(o: {
    name: string
    doc: PixelDoc
    source: Source
    slug?: string
  }): Promise<ProjectInfo> {
    this.assertWritable()
    await this.init()
    validateDoc(o.doc)
    const slug = await this.freeSlug(o.slug ?? slugify(o.name))
    const dir = this.projectDir(slug)
    await mkdir(join(dir, 'versions'), { recursive: true })
    const now = new Date().toISOString()
    const info: ProjectInfo = {
      slug,
      name: o.name,
      purpose: o.doc.meta.purpose,
      createdAt: now,
      updatedAt: now,
      head: '',
    }
    await writeAtomic(join(dir, 'project.json'), JSON.stringify(info, null, 2))
    const head = await this.commit(slug, {
      baseVersion: '',
      doc: o.doc,
      source: o.source,
      label: 'Create project',
    })
    return { ...info, head }
  }

  async readHead(slug: string): Promise<{ versionId: string; doc: PixelDoc }> {
    const info = await this.info(slug)
    return { versionId: info.head, doc: await this.readVersion(slug, info.head) }
  }

  async readVersion(slug: string, id: string): Promise<PixelDoc> {
    if (!/^v\d{6}$/.test(id)) throw new Error(`invalid version id "${id}"`)
    const file = this.projectPath(slug, 'versions', `${id}.json.gz`)
    if (!(await exists(file))) throw new Error(`version ${id} not found in ${slug}`)
    return readVersionFile(file)
  }

  /** Append a version. Throws ConflictError if head !== baseVersion. */
  async commit(
    slug: string,
    c: { baseVersion: string; doc: PixelDoc; source: Source; label: string; contentOf?: string },
  ): Promise<string> {
    this.assertWritable()
    validateDoc(c.doc)
    const id = await withLock(this.projectPath(slug, '.lock'), () => this.commitLocked(slug, c))
    await this.afterCommit(slug, id, c.doc)
    return id
  }

  /** Commit body; caller must hold the project lock. */
  private async commitLocked(
    slug: string,
    c: { baseVersion: string; doc: PixelDoc; source: Source; label: string; contentOf?: string },
  ): Promise<string> {
    {
      const info = await this.info(slug)
      this.checkArtMark(slug, info)
      if (info.head !== c.baseVersion) throw new ConflictError(info.head)
      const index = await this.readIndex(slug)
      const id = `v${String(index.length + 1).padStart(6, '0')}`
      const ts = new Date().toISOString()
      const body = gzipSync(
        new TextEncoder().encode(
          JSON.stringify({
            id,
            parent: info.head || null,
            ts,
            source: c.source,
            label: c.label,
            doc: serializeDoc(c.doc),
          }),
        ),
      )
      await writeAtomic(this.projectPath(slug, 'versions', `${id}.json.gz`), body)
      const entry: VersionInfo = {
        id,
        parent: info.head || null,
        ts,
        source: c.source,
        label: c.label,
        bytes: body.length,
        ...(c.contentOf ? { contentOf: c.contentOf } : {}),
      }
      await appendFile(this.projectPath(slug, 'versions', 'index.jsonl'), `${JSON.stringify(entry)}\n`)
      await writeAtomic(
        this.projectPath(slug, 'project.json'),
        JSON.stringify({ ...info, head: id, updatedAt: ts, purpose: c.doc.meta.purpose }, null, 2),
      )
      return id
    }
  }

  /**
   * Read head → mutate → commit, all under the project lock, so concurrent writers
   * (Claude, Aseprite bridge, CLI in other processes) are serialized and never lose changes.
   * `fn` must be quick (pure doc edits); do slow work (AI calls) before calling this.
   */
  async withHead<T = void>(
    slug: string,
    source: Source,
    label: string,
    fn: (doc: PixelDoc, versionId: string) => T | Promise<T>,
  ): Promise<{ versionId: string; doc: PixelDoc; result: T }> {
    this.assertWritable()
    const r = await withLock(this.projectPath(slug, '.lock'), async () => {
      const { versionId, doc } = await this.readHead(slug)
      const result = await fn(doc, versionId)
      validateDoc(doc)
      const id = await this.commitLocked(slug, { baseVersion: versionId, doc, source, label })
      return { versionId: id, doc, result }
    })
    await this.afterCommit(slug, r.versionId, r.doc)
    return r
  }

  async readIndex(slug: string): Promise<VersionInfo[]> {
    const file = this.projectPath(slug, 'versions', 'index.jsonl')
    if (!(await exists(file))) return []
    return (await readFile(file, 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as VersionInfo)
  }

  async history(slug: string, limit = 20): Promise<VersionInfo[]> {
    return (await this.readIndex(slug)).slice(-limit).reverse()
  }

  /** Restore the content of `id` as a new version (history is never rewritten). */
  async restore(
    slug: string,
    id: string,
    source: Source,
    label?: string,
  ): Promise<{ versionId: string; doc: PixelDoc }> {
    this.assertWritable()
    const doc = await this.readVersion(slug, id)
    const r = await withLock(this.projectPath(slug, '.lock'), async () => {
      const info = await this.info(slug)
      const versionId = await this.commitLocked(slug, {
        baseVersion: info.head,
        doc,
        source,
        label: label ?? `Restore ${id}`,
        contentOf: id,
      })
      return { versionId, doc }
    })
    await this.afterCommit(slug, r.versionId, r.doc)
    return r
  }

  /** Step back one version from what is currently shown (repeated undo keeps walking back). */
  async undo(slug: string, source: Source): Promise<{ versionId: string; doc: PixelDoc; restored: string }> {
    this.assertWritable()
    const index = await this.readIndex(slug)
    const byId = new Map(index.map((v) => [v.id, v]))
    const info = await this.info(slug)
    const effective = (id: string) => byId.get(id)?.contentOf ?? id
    const current = byId.get(effective(info.head))
    if (!current?.parent) throw new Error('nothing to undo')
    const target = effective(current.parent)
    const r = await this.restore(slug, target, source, `Undo → ${target}`)
    return { ...r, restored: target }
  }

  async writeProjectFile(slug: string, rel: string, data: string | Uint8Array): Promise<string> {
    await this.assertArtWritable(slug)
    return this.writeFileIn(slug, rel, data)
  }

  /** Exports are allowed on an art saved by a newer format: they read it, they never change it. */
  async writeExport(slug: string, name: string, data: Uint8Array): Promise<string> {
    if (this.readOnly) throw new Error(this.readOnly)
    return this.writeFileIn(slug, join('exports', basename(name)), data)
  }

  private async writeFileIn(slug: string, rel: string, data: string | Uint8Array): Promise<string> {
    const p = this.projectPath(slug, rel)
    await writeAtomic(p, data)
    return p
  }

  // ---- proposals ----
  async saveProposal(
    slug: string,
    meta: ProposalMeta,
    files: Record<string, Uint8Array | string>,
  ): Promise<void> {
    this.assertWritable()
    for (const [name, data] of Object.entries(files))
      await this.writeProjectFile(slug, join('proposals', meta.id, name), data)
    await this.writeProjectFile(slug, join('proposals', meta.id, 'meta.json'), JSON.stringify(meta, null, 2))
  }

  async readProposal(slug: string, id: string): Promise<ProposalMeta> {
    if (!/^p_[a-z0-9]+$/.test(id)) throw new Error(`invalid proposal id "${id}"`)
    const file = this.projectPath(slug, 'proposals', id, 'meta.json')
    if (!(await exists(file))) throw new Error(`proposal ${id} not found in ${slug}`)
    return readJson<ProposalMeta>(file)
  }

  async readProposalFile(slug: string, id: string, name: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.projectPath(slug, 'proposals', id, basename(name))))
  }

  async updateProposal(slug: string, meta: ProposalMeta): Promise<void> {
    this.assertWritable()
    await this.writeProjectFile(slug, join('proposals', meta.id, 'meta.json'), JSON.stringify(meta, null, 2))
  }

  async listProposals(slug: string, status?: ProposalMeta['status']): Promise<ProposalMeta[]> {
    const dir = this.projectPath(slug, 'proposals')
    if (!(await exists(dir))) return []
    const out: ProposalMeta[] = []
    for (const e of await readdir(dir, { withFileTypes: true }))
      if (e.isDirectory())
        try {
          const m = await this.readProposal(slug, e.name)
          if (!status || m.status === status) out.push(m)
        } catch {
          /* ignore partial proposal */
        }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  /** Raw write for tests and tools that need a file next to the doc. */
  async writeRaw(path: string, data: string | Uint8Array): Promise<void> {
    await writeFile(path, data)
  }
}

export interface ProposalVariant {
  n: number
  raw: string
  normalized: string
  metrics: import('../core/normalize.ts').NormalizeReport
}

export interface ProposalMeta {
  id: string
  createdAt: string
  kind: 'generate' | 'edit' | 'animate'
  baseVersion: string
  request: Record<string, unknown>
  provider: string
  model: string
  costUsd: number
  variants: ProposalVariant[]
  status: 'open' | 'accepted' | 'discarded'
  acceptedVariant?: number
  acceptedInVersion?: string
}
