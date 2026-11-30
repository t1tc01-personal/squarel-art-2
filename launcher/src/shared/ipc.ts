/**
 * The fixed list of IPC channels between renderer and main (spec §12), each with a zod schema for
 * its input and its output. Main validates both directions; anything not listed here is refused.
 * The preload imports only types from this file (no zod at runtime in the sandboxed preload).
 */
import { z } from 'zod'
import type { ActionRef, CheckResult, ComponentView, PresenceGroup, TaskEvent } from './model'

/** `.env` keys the renderer may read (masked) and write. */
export const ENV_KEYS = [
  'DATA_DIR',
  'IMAGE_PROVIDER',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'RETRO_DIFFUSION_API_KEY',
  'IMAGE_DAILY_BUDGET_USD',
  'LOCAL_SD_URL',
  'BRIDGE_PORT',
  'ASEPRITE_PATH',
  'BLENDER_PATH',
] as const
export type EnvKey = (typeof ENV_KEYS)[number]
/** Never leave main unmasked. */
export const SECRET_ENV_KEYS: readonly EnvKey[] = [
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'RETRO_DIFFUSION_API_KEY',
]
export const IMAGE_PROVIDERS = ['cloudflare', 'local-sd', 'mock'] as const

const CONTROL = /[\r\n\0]/
const str = (max: number) => z.string().max(max)
/** Art id: same rule as Squarel's slugs (`^[a-z0-9][a-z0-9-]{0,63}$`). */
export const ART_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
/** Integration / component id (`^[a-z][a-z0-9-]{1,31}$` like manifests). */
const compId = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/)
const actionId = z.string().regex(/^[A-Za-z0-9][\w.-]{0,63}$/)
const level = z.enum(['ok', 'warn', 'error', 'running', 'idle'])
const setupStepSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal('done')])

/** `<project id>/<art id>`: how the bridge and the launcher address one art. */
export const ART_REF = /^[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/

export const actionRefSchema = z.strictObject({
  componentId: compId,
  kind: z.enum(['install', 'update', 'launch', 'extension', 'fix', 'terminal']),
  id: actionId,
  label: str(200),
  needsConsent: z.strictObject({ command: str(4000), sizeHint: str(100).optional() }).optional(),
  art: z.string().regex(ART_REF).optional(),
  pickProject: z.boolean().optional(),
})

export const componentViewSchema = z.object({
  id: str(64),
  name: str(200),
  description: str(2000),
  kind: z.enum(['core', 'integration']),
  icon: str(100_000),
  iconKind: z.enum(['name', 'data']),
  accent: str(16).optional(),
  required: z.boolean(),
  installed: z.boolean(),
  version: str(100).optional(),
  latest: str(100).optional(),
  latestError: str(2000).optional(),
  level,
  levelLabel: str(500),
  incompatible: str(500).optional(),
  note: str(2000).optional(),
  actions: z.array(actionRefSchema),
})

export const checkResultSchema = z.object({
  id: str(200),
  group: str(100),
  label: str(500),
  description: str(2000),
  result: z.enum(['pass', 'warn', 'fail']),
  detail: str(4000),
  fix: actionRefSchema.optional(),
  builtin: str(40).optional(),
})

export const presenceGroupSchema = z.object({
  id: z.enum(['claude', 'tools', 'services']),
  label: str(100),
  items: z.array(
    z.object({
      id: str(300),
      title: str(300),
      subtitle: str(1000),
      status: z.enum(['online', 'busy', 'away', 'offline']),
      icon: str(100_000),
      iconKind: z.enum(['name', 'data']).optional(),
      componentId: str(64).optional(),
    }),
  ),
})

export const taskEventSchema = z.object({
  taskId: str(200),
  kind: z.enum(['line', 'progress', 'done', 'error']),
  text: str(20_000).optional(),
  percent: z.number().min(0).max(100).optional(),
  code: z.number().optional(),
  step: z
    .strictObject({
      step: z.number().int().min(1).max(100),
      total: z.number().int().min(1).max(100),
      label: str(200),
      detail: str(200).optional(),
      plan: z.array(str(200)).max(100).optional(),
    })
    .optional(),
})

/** Mirror of main/state.ts LauncherState (main checks both stay assignable to each other). */
export const launcherStateSchema = z.object({
  schema: z.literal(1),
  squarelDir: z.string().optional(),
  mode: z.enum(['fresh', 'clone']).optional(),
  setupStep: setupStepSchema,
  selected: z.array(z.string()),
  installChoice: z.record(z.string(), z.string()),
  closeToTray: z.boolean(),
  autostart: z.boolean(),
  lastUpdateCheck: z.string().optional(),
  setupCompleted: z.boolean().optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
})
export type LauncherStateView = z.infer<typeof launcherStateSchema>

/** Fields the renderer may change; `schema`, `lastUpdateCheck` and `setupCompleted` belong to main. */
export const statePatchSchema = z
  .strictObject({
    squarelDir: z
      .string()
      .min(1)
      .max(260)
      .refine((s) => !CONTROL.test(s)),
    mode: z.enum(['fresh', 'clone']),
    setupStep: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal('done')]),
    selected: z.array(compId).max(64),
    installChoice: z.record(compId, actionId),
    closeToTray: z.boolean(),
    autostart: z.boolean(),
    theme: z.enum(['system', 'light', 'dark']),
  })
  .partial()
export type StatePatch = z.infer<typeof statePatchSchema>

export const envEntrySchema = z.object({ set: z.boolean(), value: str(4096), secret: z.boolean() })
export const envViewSchema = z.record(z.enum(ENV_KEYS), envEntrySchema)
export type EnvView = z.infer<typeof envViewSchema>

export const envSetSchema = z.strictObject({
  key: z.enum(ENV_KEYS),
  value: z
    .string()
    .max(4096)
    .refine((v) => !CONTROL.test(v), 'giá trị chứa ký tự xuống dòng hoặc NUL'),
})

export const latestSchema = z.union([
  z.object({ ok: z.literal(true), version: str(100) }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['offline', 'rate-limited', 'not-found', 'error']),
    message: str(2000),
  }),
])

export const squarelPlanSchema = z.union([
  z.object({ kind: z.literal('tag'), from: str(100).optional(), to: str(100) }),
  z.object({ kind: z.literal('branch'), branch: str(300) }),
  z.object({
    kind: z.literal('blocked'),
    reason: z.enum(['dirty', 'not-a-repo', 'orphan-commits']),
    message: str(2000),
  }),
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('error'), message: str(2000) }),
])

export const updatesInfoSchema = z.object({
  checkedAt: str(40),
  launcher: latestSchema,
  squarel: squarelPlanSchema,
})
export type UpdatesInfo = z.infer<typeof updatesInfoSchema>

export const checksSnapshotSchema = z.object({ at: str(40), results: z.array(checkResultSchema) })
export type ChecksSnapshot = z.infer<typeof checksSnapshotSchema>

export const fileFilterSchema = z.strictObject({
  name: str(64).refine((s) => !CONTROL.test(s)),
  extensions: z
    .array(z.string().regex(/^(\*|[A-Za-z0-9]{1,10})$/))
    .min(1)
    .max(10),
})
export type FileFilter = z.infer<typeof fileFilterSchema>

export const recentArtSchema = z.object({
  ref: z.string().regex(ART_REF),
  name: str(300),
  projectName: str(300),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  version: str(40),
  updatedAt: str(40),
  /** data:image/png URL of <folder>/squarel_art/<art>/thumb.png, when there is a valid one. */
  thumb: str(100_000).optional(),
})
export type RecentArt = z.infer<typeof recentArtSchema>

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]
const logSource = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)

export const logLineSchema = z.object({
  /** ISO time, '' when the line had none. */
  ts: str(40),
  level: z.enum(LOG_LEVELS),
  source: logSource,
  text: str(4000),
})
export type LogLine = z.infer<typeof logLineSchema>

export const logsQuerySchema = z.strictObject({
  source: logSource.optional(),
  /** Minimum level; 'info' also includes debug lines. */
  level: z.enum(['info', 'warn', 'error']).optional(),
})
export type LogsQuery = z.infer<typeof logsQuerySchema>

export const logsResultSchema = z.object({
  /** DATA_DIR\logs (display + "open folder"), null when unknown. */
  dir: str(1000).nullable(),
  /** Every source present before filtering. */
  sources: z.array(logSource).max(50),
  /** Last 500 matching lines, oldest first, already redacted. */
  lines: z.array(logLineSchema).max(500),
})
export type LogsResult = z.infer<typeof logsResultSchema>

export const aboutSchema = z.object({
  launcherVersion: str(100),
  squarelVersion: str(100).nullable(),
  repoUrl: str(300),
})
export type About = z.infer<typeof aboutSchema>

export const catalogEntrySchema = z.object({
  id: str(64),
  name: str(200),
  description: str(2000),
  icon: str(2),
  accent: str(16),
  status: z.literal('coming-soon'),
})
export type CatalogEntryView = z.infer<typeof catalogEntrySchema>

/** Checks the setup wizard runs one at a time. */
export const SETUP_CHECKS = [
  'cloudflare-token',
  'claude-installed',
  'claude-sees-squarel',
  'mcp-starts',
] as const
export type SetupCheckId = (typeof SETUP_CHECKS)[number]

/** One way to install an integration (manifest `install[]`), for the wizard's choice list. */
export const setupInstallOptionSchema = z.object({
  id: str(64),
  label: str(200),
  note: str(1000).optional(),
  /** Display form of the command (`run` options). */
  command: str(4000).optional(),
  /** File name to pick (`pickFile` options), stored in `setEnv`. */
  pickFile: str(200).optional(),
  setEnv: str(100).optional(),
})

export const setupInfoSchema = z.object({
  /** The step to show (saved step, corrected by what is installed); 'done' = no wizard. */
  step: setupStepSchema,
  winget: z.boolean(),
  launcherVersion: str(100),
  /** The default install folder (%LOCALAPPDATA%, SquarelArt, app), null when unknown. */
  defaultInstall: str(1000).nullable(),
  /** Display form of the clone command for "Cài mới", null when the version is not a release tag. */
  cloneCommand: str(2000).nullable(),
  depsInstalled: z.boolean(),
  /** Core components (detection only, no network). */
  tools: z.array(componentViewSchema),
  /** Missing base tools: each a terminal action (winget window, PowerShell, or download page). */
  plan: z.array(actionRefSchema),
  integrations: z.array(
    z.object({
      id: str(64),
      name: str(200),
      extension: z.boolean(),
      options: z.array(setupInstallOptionSchema),
    }),
  ),
  /** Fixed https link to the Aseprite EULA (self-build notice). */
  asepriteEula: str(300),
})
export type SetupInfo = z.infer<typeof setupInfoSchema>

// ---- Dự án (workspace, spec 2026-11-24 §3) ------------------------------------------------------

export const WORKSPACE_PURPOSES = ['game', 'print', 'digital', 'craft'] as const
/** Squarel palette presets a workspace may default to (no palette = free choice). */
export const WORKSPACE_PALETTES = ['pico8', 'sweetie16', 'db16', 'gameboy', 'grayscale4', 'bw'] as const
export const WORKSPACE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const workspaceId = z.string().regex(WORKSPACE_ID)
const noNul = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !s.includes('\0'))
const oneLine = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .refine((s) => !CONTROL.test(s))
const side = z.number().int().min(1).max(256)

export const workspaceDefaultsSchema = z.strictObject({
  purpose: z.enum(WORKSPACE_PURPOSES).optional(),
  width: side.optional(),
  height: side.optional(),
  palette: z.enum(WORKSPACE_PALETTES).optional(),
})
export type WorkspaceDefaults = z.infer<typeof workspaceDefaultsSchema>

/** What the "Dự án mới" form sends. Paths are checked again in main (absolute, no UNC, …). */
export const workspaceCreateSchema = z.strictObject({
  name: oneLine(1, 80).refine((s) => s.trim() !== ''),
  folder: oneLine(1, 1000),
  description: noNul(2000).optional(),
  brief: noNul(8000).optional(),
  defaults: workspaceDefaultsSchema.optional(),
  repos: z.array(oneLine(1, 1000)).max(20).optional(),
  exportDir: oneLine(1, 500).optional(),
})
export type WorkspaceCreate = z.infer<typeof workspaceCreateSchema>

/** Fields Brief / Cài đặt may change; `exportDir: null` removes it. */
export const workspacePatchSchema = z.strictObject({
  /** Mã dự án; the art ref of every art in the folder changes with it. */
  id: workspaceId.optional(),
  name: oneLine(1, 80)
    .refine((s) => s.trim() !== '')
    .optional(),
  description: noNul(2000).optional(),
  brief: noNul(8000).optional(),
  defaults: workspaceDefaultsSchema.optional(),
  repos: z.array(oneLine(1, 1000)).max(20).optional(),
  exportDir: oneLine(1, 500).nullable().optional(),
})
export type WorkspacePatch = z.infer<typeof workspacePatchSchema>

const formatLockSchema = z.object({
  minVersion: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .optional(),
})

/** One art (a Squarel "project"); `thumb` is a data:image/png URL of <folder>/squarel_art/<slug>/thumb.png. */
export const artViewSchema = z.object({
  slug: str(64),
  name: str(300),
  purpose: str(20).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  frames: z.number().int().positive().optional(),
  head: str(40),
  updatedAt: str(40),
  thumb: str(100_000).optional(),
  /** Animated art: frame count and tag names (preview.json). */
  anim: z.object({ frames: z.number().int().min(0), tags: z.array(str(64)).max(200) }).optional(),
  /** Rig: a parts art (rig/rig.json) or the sprites art it renders; `openInBlender` from rig_open's marker. */
  rig: z
    .object({
      role: z.enum(['parts', 'sprites']),
      partner: str(64),
      animations: z.number().int().min(0),
      openInBlender: z.boolean(),
    })
    .optional(),
  /** Saved by a Squarel newer than the chosen one (format marks): view and export only. */
  locked: formatLockSchema.optional(),
})
export type ArtView = z.infer<typeof artViewSchema>

/** Rigs of every project and the newest render among them (Blender tab cards). */
export const rigSummarySchema = z.object({
  rigs: z.array(z.object({ ref: str(140), name: str(300), animations: z.number().int().min(0) })).max(2000),
  lastRender: z
    .object({
      ref: str(140),
      name: str(300),
      at: str(40),
      frames: z.number().int().min(0),
      animations: z.number().int().min(0),
      outlineGaps: z.number().int().min(0),
    })
    .optional(),
})
export type RigSummary = z.infer<typeof rigSummarySchema>

/** Frame strip of an animated art (preview.png written by Squarel) for the launcher's players. */
export const artPreviewSchema = z.object({
  png: str(1_500_000),
  frameW: z.number().int().positive(),
  frameH: z.number().int().positive(),
  frames: z.array(z.object({ x: z.number().min(0), durationMs: z.number().positive() })).max(1000),
  tags: z
    .array(z.object({ name: str(64), from: z.number().int().min(0), to: z.number().int().min(0) }))
    .max(200),
})
export type ArtPreview = z.infer<typeof artPreviewSchema>

/** Art · chi tiết: the art, each animation of its rig (with its source), the last render. */
export const artDetailSchema = z.object({
  art: artViewSchema.extend({ ref: z.string().regex(ART_REF), folder: str(1000), projectName: str(300) }),
  animations: z
    .array(
      z.object({
        name: str(64),
        from: z.number().int().min(0),
        to: z.number().int().min(0),
        frames: z.number().int().positive(),
        fps: z.number().positive(),
        loop: z.boolean(),
        source: z.enum(['ai', 'edited', 'hand']),
        prompt: str(500).optional(),
      }),
    )
    .max(200),
  openInBlender: z.boolean(),
  partsRef: z.string().regex(ART_REF).optional(),
  spritesRef: z.string().regex(ART_REF).optional(),
  template: str(64).optional(),
  lastRender: z
    .object({
      versionId: str(40),
      at: str(40),
      frames: z.number().int().min(0),
      outlineGaps: z.number().int().min(0),
      warnings: z.array(str(300)).max(20),
    })
    .optional(),
})
export type ArtDetail = z.infer<typeof artDetailSchema>

export const openWithSchema = z.object({
  ref: z.string().regex(ART_REF),
  app: z.enum(['aseprite', 'blender', 'folder']),
  animation: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,31}$/)
    .optional(),
})
export type OpenWith = z.infer<typeof openWithSchema>

/** `missing`: the folder (or its .squarel/project.json) is gone; `broken`: project.json is unreadable. */
const workspaceStatus = z.enum(['ok', 'missing', 'broken'])

export const workspaceSummarySchema = z.object({
  id: str(64),
  name: str(300),
  folder: str(1000),
  status: workspaceStatus,
  purpose: z.enum(WORKSPACE_PURPOSES).optional(),
  description: str(2000),
  artCount: z.number().int().min(0),
  /** Newest art updatedAt, else when the workspace was registered; null when unknown. */
  updatedAt: str(40).nullable(),
  /** Up to 3 newest arts (with thumbs) for the card. */
  recent: z.array(artViewSchema).max(3),
  /** Live Claude Code sessions whose Squarel found this workspace. */
  sessions: z.number().int().min(0),
  /** A live session declares this id for another folder (art home): that folder. */
  duplicate: str(1000).optional(),
  /** `.squarel/project.json` saved by a Squarel newer than the chosen one: settings stay as they are. */
  locked: formatLockSchema.optional(),
})
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>

export const workspaceDetailSchema = workspaceSummarySchema.omit({ recent: true }).extend({
  brief: str(8000),
  defaults: workspaceDefaultsSchema,
  /** `outside`: not inside the workspace folder (opened with --add-dir); `exists` checked now. */
  repos: z.array(z.object({ path: str(1000), outside: z.boolean(), exists: z.boolean() })).max(20),
  exportDir: str(500).nullable(),
  createdAt: str(40).nullable(),
  /** Every art of the workspace, newest first. */
  arts: z.array(artViewSchema).max(2000),
  /** One row per live session (`sessions` is their count): where it runs and what it does now. */
  sessionList: z.array(z.object({ title: str(300), busy: z.boolean(), subtitle: str(300) })).max(200),
})
export type WorkspaceDetail = z.infer<typeof workspaceDetailSchema>

/** What creating a workspace in this folder would do (the form's "Launcher sẽ ghi" list). */
export const workspaceFolderInfoSchema = z.object({
  folderExists: z.boolean(),
  /** The folder already holds a workspace: creating registers it as is (nothing is written). */
  existing: z.object({ id: str(64), name: str(300) }).nullable(),
  files: z.object({
    project: z.enum(['create', 'keep']),
    agents: z.enum(['create', 'update', 'keep']),
    claude: z.enum(['create', 'update', 'keep']),
    /** `squarel_art/` and its `.gitignore`. */
    art: z.enum(['create', 'keep']),
    artIgnore: z.enum(['create', 'keep']),
  }),
})
export type WorkspaceFolderInfo = z.infer<typeof workspaceFolderInfoSchema>

const none = z.undefined()
const taskId = str(200)

export const CHANNELS = {
  'state:get': { input: none, output: launcherStateSchema },
  'state:set': { input: statePatchSchema, output: launcherStateSchema },
  'components:list': { input: none, output: z.array(componentViewSchema) },
  'checks:run': { input: none, output: z.array(checkResultSchema) },
  'checks:last': { input: none, output: checksSnapshotSchema.nullable() },
  'presence:get': { input: none, output: z.array(presenceGroupSchema) },
  'env:get': { input: none, output: envViewSchema },
  'env:set': { input: envSetSchema, output: envViewSchema },
  'action:run': { input: actionRefSchema, output: taskId },
  /** Stops a running task (kills its process tree); unknown or finished ids do nothing. */
  'action:cancel': { input: z.strictObject({ taskId }), output: none },
  'updates:check': { input: none, output: updatesInfoSchema },
  'updates:apply': { input: none, output: taskId },
  'dialog:pickFolder': { input: none, output: z.string().nullable() },
  'dialog:pickFile': {
    input: z.strictObject({ filters: z.array(fileFilterSchema).max(10) }),
    output: z.string().nullable(),
  },
  'shell:reveal': { input: z.strictObject({ path: z.string().min(1).max(32_767) }), output: none },
  'arts:recent': { input: none, output: z.array(recentArtSchema).max(3) },
  'rigs:summary': { input: none, output: rigSummarySchema },
  'arts:preview': {
    input: z.object({ ref: z.string().regex(ART_REF) }),
    output: artPreviewSchema.nullable(),
  },
  'arts:detail': { input: z.object({ ref: z.string().regex(ART_REF) }), output: artDetailSchema },
  'arts:openWith': { input: openWithSchema, output: none },
  'logs:read': { input: logsQuerySchema, output: logsResultSchema },
  /** Main redacts the text again before it reaches the clipboard. */
  'clipboard:write': { input: z.strictObject({ text: z.string().max(1_000_000) }), output: none },
  /** Opens the bundled LICENSE.md (fixed path, never from the renderer). */
  'license:open': { input: none, output: none },
  'app:about': { input: none, output: aboutSchema },
  'catalog:list': { input: none, output: z.array(catalogEntrySchema).max(100) },
  /** `refresh` re-reads PATH first (after a tool was installed in another window). */
  'setup:info': { input: z.strictObject({ refresh: z.boolean() }), output: setupInfoSchema },
  'checks:runOne': { input: z.strictObject({ id: z.enum(SETUP_CHECKS) }), output: checkResultSchema },
  /** Dự án (workspaces): the renderer refetches after create / update / remove (no push event). */
  'workspaces:list': { input: none, output: z.array(workspaceSummarySchema).max(500) },
  'workspaces:get': { input: z.strictObject({ id: workspaceId }), output: workspaceDetailSchema },
  /** The folder must come from the pick dialog (or be a new folder right inside a picked one). */
  'workspaces:inspectFolder': {
    input: z.strictObject({ folder: oneLine(1, 1000) }),
    output: workspaceFolderInfoSchema,
  },
  /** Returns the existing workspace unchanged when the folder already has .squarel/project.json. */
  'workspaces:create': { input: workspaceCreateSchema, output: workspaceDetailSchema },
  'workspaces:update': {
    input: z.strictObject({ id: workspaceId, patch: workspacePatchSchema }),
    output: workspaceDetailSchema,
  },
  /** Deletes only DATA_DIR/workspaces/<id>.json; the folder, its files and the arts stay. */
  'workspaces:remove': { input: z.strictObject({ id: workspaceId }), output: none },
  /** Visible terminal running claude.exe in the folder, --add-dir for each repo outside it. */
  'workspaces:openClaude': { input: z.strictObject({ id: workspaceId }), output: none },
  'workspaces:openFolder': { input: z.strictObject({ id: workspaceId }), output: none },
  /** Arts still in DATA_DIR/projects ("Art cũ"), newest first. */
  'arts:legacy': { input: none, output: z.array(artViewSchema).max(2000) },
  /** Starts the visible task that moves a legacy art into the workspace's squarel_art/; returns the task id. */
  'arts:import': {
    input: z.strictObject({ slug: z.string().regex(ART_ID_RE), workspaceId }),
    output: taskId,
  },
  'window:minimize': { input: none, output: none },
  /** Hides the window when state.closeToTray, otherwise quits the app. */
  'window:close': { input: none, output: none },
} as const
export type Channel = keyof typeof CHANNELS
export type ChannelInput<C extends Channel> = z.infer<(typeof CHANNELS)[C]['input']>
export type ChannelOutput<C extends Channel> = z.infer<(typeof CHANNELS)[C]['output']>

export const rigEventSchema = z.union([
  z.object({ type: z.literal('rendering'), ref: str(140) }),
  z.object({ type: z.literal('rendered'), ref: str(140), ok: z.boolean(), text: str(2000) }),
])
export type RigEvent = z.infer<typeof rigEventSchema>

/** Events main pushes to the renderer. `components:changed` is a signal: refetch `components:list`. */
export const EVENTS = {
  'presence:changed': z.array(presenceGroupSchema),
  'task:event': taskEventSchema,
  'components:changed': z.null(),
  'checks:changed': checksSnapshotSchema,
  /** A Blender save is re-rendering a rig (ref = the parts art). */
  'rig:event': rigEventSchema,
} as const
export type EventName = keyof typeof EVENTS
export type EventPayload<E extends EventName> = z.infer<(typeof EVENTS)[E]>

type Unsubscribe = () => void

/** `window.squarel`: exactly these functions, nothing else. */
export interface SquarelApi {
  getState(): Promise<LauncherStateView>
  setState(patch: StatePatch): Promise<LauncherStateView>
  listComponents(): Promise<ComponentView[]>
  runChecks(): Promise<CheckResult[]>
  lastChecks(): Promise<ChecksSnapshot | null>
  getPresence(): Promise<PresenceGroup[]>
  getEnv(): Promise<EnvView>
  setEnv(input: { key: EnvKey; value: string }): Promise<EnvView>
  runAction(ref: ActionRef): Promise<string>
  cancelTask(input: { taskId: string }): Promise<void>
  checkUpdates(): Promise<UpdatesInfo>
  applyUpdates(): Promise<string>
  pickFolder(): Promise<string | null>
  pickFile(input: { filters: FileFilter[] }): Promise<string | null>
  reveal(input: { path: string }): Promise<void>
  recentArts(): Promise<RecentArt[]>
  rigSummary(): Promise<RigSummary>
  artPreview(ref: string): Promise<ArtPreview | null>
  artDetail(ref: string): Promise<ArtDetail>
  openWith(input: OpenWith): Promise<void>
  readLogs(query: LogsQuery): Promise<LogsResult>
  writeClipboard(input: { text: string }): Promise<void>
  openLicense(): Promise<void>
  about(): Promise<About>
  catalog(): Promise<CatalogEntryView[]>
  setupInfo(input: { refresh: boolean }): Promise<SetupInfo>
  runCheck(input: { id: SetupCheckId }): Promise<CheckResult>
  listWorkspaces(): Promise<WorkspaceSummary[]>
  getWorkspace(input: { id: string }): Promise<WorkspaceDetail>
  inspectWorkspaceFolder(input: { folder: string }): Promise<WorkspaceFolderInfo>
  createWorkspace(input: WorkspaceCreate): Promise<WorkspaceDetail>
  updateWorkspace(input: { id: string; patch: WorkspacePatch }): Promise<WorkspaceDetail>
  removeWorkspace(input: { id: string }): Promise<void>
  openWorkspaceClaude(input: { id: string }): Promise<void>
  openWorkspaceFolder(input: { id: string }): Promise<void>
  legacyArts(): Promise<ArtView[]>
  importArt(input: { slug: string; workspaceId: string }): Promise<string>
  minimizeWindow(): Promise<void>
  closeWindow(): Promise<void>
  onPresenceChanged(cb: (groups: PresenceGroup[]) => void): Unsubscribe
  onTaskEvent(cb: (e: TaskEvent) => void): Unsubscribe
  onRigEvent(cb: (e: RigEvent) => void): Unsubscribe
  onComponentsChanged(cb: () => void): Unsubscribe
  onChecksChanged(cb: (s: ChecksSnapshot) => void): Unsubscribe
}

// Compile-time: the schemas describe exactly the shared model types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const _sameTypes: [
  Same<z.infer<typeof actionRefSchema>, ActionRef>,
  Same<z.infer<typeof componentViewSchema>, ComponentView>,
  Same<z.infer<typeof checkResultSchema>, CheckResult>,
  Same<z.infer<typeof presenceGroupSchema>, PresenceGroup>,
  Same<z.infer<typeof taskEventSchema>, TaskEvent>,
] = [true, true, true, true, true]
void _sameTypes
