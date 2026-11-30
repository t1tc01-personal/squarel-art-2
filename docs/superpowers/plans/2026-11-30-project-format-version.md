# Project format versioning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Squarel or Launcher that meets a project or art written in a newer format can still view and export it, but refuses to write and says which version is needed.

**Architecture:** `format.json` at the Squarel root is the one source of truth: `format` (integer) and `features` (name → first Squarel version that supports it). `src/store/format.ts` reads it and exposes `formatBlock()`. `Store` uses it at two levels: a whole project through the existing `readOnly` path, and a single art through a check inside every write. The Launcher reads `<squarelDir>/format.json` with its own small copy of the rule, because it never imports Squarel code. It marks locked arts and projects, and refuses to open them in an editor or change their settings.

**Tech Stack:** TypeScript (Node 22 strip-types), vitest, Electron + React 19, zod IPC, Playwright e2e.

**Spec:** docs/superpowers/specs/2026-11-30-project-format-version-design.md

## Global Constraints

- Missing `format` means 1. Missing or non-array `features` means `[]`. A non-integer `format` is treated as 1 (tolerant reader); it never blocks.
- Block when `format > FORMAT`, or when `features` holds a name that is not a key of `FEATURES`.
- `minVersion` only shapes the message, and only when it matches `^\d+\.\d+\.\d+$`.
- Today: `format.json` = `{ "format": 1, "features": {} }`. No existing file gets new fields written.
- Unknown fields in art `project.json` and `.squarel/project.json` survive every write.
- Viewing, `canvas_view`, `export`, thumbnails and previews keep working on a locked art.
- Squarel messages are English, like other tool errors. Launcher copy is Vietnamese.
- Any UI change goes into the Figma Launcher file (`AWBBKBpJ02xrY41bo45Ais`, section "7 · Rig & Blender (v2)" and its Light copy) before code.

## Review Focus

1. A locked art opened in Aseprite and then saved: the bridge must refuse the `cels` save without moving `head`, and the editor must get the error (Task 3 test).
2. Exporting a locked art must still write `exports/` (Task 2 test).
3. A Squarel older than this change, which has no `format.json`, must not lock anything in the Launcher (Task 4 test).
4. Hand-edited garbage such as `"format": "2"` or `"features": "rig"` must never lock the art and never crash (Tasks 1 and 4 tests).
5. A locked project's settings must not be rewritten by the Launcher (Task 4 test).

---

### Task 0: Branch and park the earlier fix

- [ ] `git switch -c feat/project-format`. Commit the uncommitted bridge data-folder fix and the `SQUAREL_LAUNCHER_PROFILE` work as one commit, `fix(launcher): refuse a bridge of another Squarel copy; dev profile`. The repo `.env` is gitignored and stays out.

### Task 1: `format.json` and `formatBlock`

**Files:**
- Create: `format.json`
- Create: `src/store/format.ts`
- Test: `test/format.test.ts`

**Interfaces:**
- Produces:
  - `FORMAT: number` and `FEATURES: Readonly<Record<string, string>>`, read from `../../format.json` the way `src/version.ts` reads `package.json`.
  - `formatBlock(mark: unknown, what: string, supported?: { format: number; features: Record<string, string> }): string | undefined`.
  - `class NewerFormatError extends Error`, with `code = 'NEWER_FORMAT'`.

- [ ] **Step 1: Write the failing tests.**
  - Each of these returns `undefined`: `{}`, `{format:1}`, `{format:'2'}`, `{features:'x'}`, `null`, `'str'`.
  - `formatBlock({format:2, minVersion:'0.9.0'}, 'Art "knight"')` returns exactly `Art "knight" was saved by a newer Squarel (needs ≥ 0.9.0). Update Squarel to edit it; viewing and exporting still work.`
  - `{features:['zz']}` blocks. Without `minVersion`, the text reads `… was saved by a newer Squarel. Update Squarel …`.
  - `{features:['a']}` with `supported.features = {a:'0.5.0'}` passes.
  - `minVersion: '../x'` is ignored and gives the no-version text.
  - `FORMAT` is an integer ≥ 1.
  - Every value in `FEATURES` matches `^\d+\.\d+\.\d+$` and is not above `package.json`'s version.
- [ ] **Step 2:** Run `npx vitest run test/format.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. `format.json` is `{ "format": 1, "features": {} }`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(store): project format marks (format.json, formatBlock)`.

### Task 2: Store guards

**Files:**
- Modify: `src/store/store.ts`
- Test: `test/store.test.ts`

**Interfaces:**
- Consumes: `formatBlock` and `NewerFormatError` from Task 1.
- Produces:
  - `Store.assertArtWritable(slug: string): Promise<void>`, which throws `NewerFormatError`.
  - A `Store` built with a blocked `project` is read-only, with the `formatBlock` text for `Project "<id>"`.

- [ ] **Step 1: Write the failing tests** (`describe('format marks')`).
  - **Locked art:** after `createProject`, rewrite the art's `project.json` with `format: 2, minVersion: '0.9.0'` added.
    - `readHead` and `history` still work.
    - Each of these rejects with `/newer Squarel \(needs ≥ 0\.9\.0\)/`, and `info().head` is unchanged afterwards: `commit`, `withHead`, `restore`, `undo`, `writeProjectFile('rig/rig.json', …)`, `saveProposal`, `updateProposal`.
    - `writeExport(slug, 'a.png', bytes)` resolves and the file exists.
  - **Unknown fields:** an art whose `project.json` has `"format": 1, "features": [], "foo": {"x": 1}` keeps all three after a `commit`.
  - **Locked project:** `new Store(dir, { project: { ...ws, format: 2 } })`. `createProject` rejects with `/Project "<id>" was saved by a newer Squarel/`, while `listProjects` works.
- [ ] **Step 2:** Run `npx vitest run test/store.test.ts -t "format marks"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The project-level check goes in the constructor: `this.readOnly = o.readOnly ?? (o.project && formatBlock(o.project, …))`.
  - The art-level check goes in `commitLocked`, using the `info` it already reads, so `commit`, `withHead`, `restore` and `undo` are covered. Also add it to `writeProjectFile` and `updateProposal` (`saveProposal` goes through `writeProjectFile`).
  - `writeExport` must not be blocked: split out a private `writeFileIn(slug, rel, data)` with no art check, and have both `writeProjectFile` and `writeExport` use it.
- [ ] **Step 4:** Run `npx vitest run test/store.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(store): a newer-format art or project is read-only`.

### Task 3: Rig and bridge

**Files:**
- Modify: `src/tools/rig-pipeline.ts` (`runRigJob`)
- Modify: `src/tools/rig.ts` (`rig_open`)
- Test: `test/rig-tools.test.ts`, `test/bridge.test.ts`

**Interfaces:**
- Consumes: `Store.assertArtWritable` from Task 2.

- [ ] **Step 1: Write the failing tests.**
  - `rig_animate` (a save job) on a parts art whose `project.json` has `format: 2` fails with `/newer Squarel/`, and the fake runner records no job.
  - `rig_open` on that art fails the same way, and nothing is spawned.
  - Bridge: an editor sends `cels` for a locked art and gets `{type:'error'}` whose message matches `/newer Squarel/`. `head` is unchanged, and `open` of that art still returns `doc`.
- [ ] **Step 2:** Run `npx vitest run test/rig-tools.test.ts test/bridge.test.ts`. Expected: the new tests fail. The bridge test may already pass through Task 2's guard; if so, keep it as a regression pin and ledger that.
- [ ] **Step 3: Implement.**
  - Call `await artStore(ctx).assertArtWritable(slug)` at the start of `runRigJob` when `save` is true, and at the start of `rig_open`.
  - In the bridge, map `NewerFormatError` to an `error` message only if Step 2 showed it is not already reported.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(rig): refuse rig writes and rig_open on a newer-format art`.

### Task 4: Launcher main

**Files:**
- Create: `launcher/src/main/format.ts`
- Modify: `launcher/src/main/workspaces.ts` (`WorkspaceCtx`, `ArtMeta`, `readArtsIn`, `artView`, `base`, `updateWorkspace`)
- Modify: `launcher/src/main/ipc-handlers.ts` (`wsCtx`, `arts:openWith`)
- Modify: `launcher/src/shared/ipc.ts` (art view, workspace summary and detail schemas)
- Test: `launcher/test/format.test.ts`, `launcher/test/workspaces.test.ts`, `launcher/test/ipc.test.ts`

**Interfaces:**
- Produces:
  - `type SquarelFormat = { format: number; features: Record<string, string> }`.
  - `readSquarelFormat(d: Deps, squarelDir: string | undefined): Promise<SquarelFormat>`. A missing or broken file gives `{format:1, features:{}}`.
  - `formatLock(mark: unknown, sup: SquarelFormat): { minVersion?: string } | undefined`, the same rule as Task 1.
  - `WorkspaceCtx.format: SquarelFormat`.
  - `ArtView.locked?: { minVersion?: string }`; `WorkspaceSummary.locked?` and `WorkspaceDetail.locked?` with the same shape. These are zod-optional in `ipc.ts`.

- [ ] **Step 1: Write the failing tests.**
  - `formatLock`: the same cases as Task 1, including garbage input.
  - `readSquarelFormat`:
    - missing file → defaults;
    - `{"format":3,"features":{"a":"0.6.0"}}` → read as is;
    - broken JSON → defaults;
    - a file over 64 KB → defaults.
  - `getWorkspace` on a fixture project:
    - an art whose `project.json` has `format: 2, minVersion: '0.9.0'` gives `locked: {minVersion:'0.9.0'}`;
    - other arts have no `locked`.
  - The same art with `ctx.format = {format:2, features:{}}` is not locked.
  - Project config with `format: 2`: summary and detail carry `locked`, and `updateWorkspace(… {name:'X'})` throws `WorkspaceError` `Dự án này được lưu bởi Squarel mới hơn; cập nhật Squarel để đổi cài đặt` with `project.json` unchanged.
  - `arts:openWith` on a locked art:
    - `aseprite` → `IpcError` `Art này cần Squarel ≥ 0.9.0 để sửa`, and no `bridgeTool` call;
    - `blender` → same;
    - `folder` → still works.
- [ ] **Step 2:** Run `npx vitest run test/format.test.ts test/workspaces.test.ts test/ipc.test.ts` (in `launcher/`). Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `readArtsIn` keeps the raw `format`, `features` and `minVersion` on `ArtMeta.mark`. `artView` and `base` compute `locked` with `ctx.format`.
  - `wsCtx()` fills `format` from `readSquarelFormat(d, state.squarelDir)`.
  - When `minVersion` is absent, the copy reads `Art này cần bản Squarel mới hơn để sửa`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(launcher): read format marks; locked arts and projects`.

### Task 5: Figma, then renderer

**Files:**
- Figma: section "7 · Rig & Blender (v2)" and "Light · 7 · …". Add an art card with the chip, the right-click menu with both editor items off and the note, and the art page banner. Reuse the `Chip`, `ContextMenu` and `StatusPill`/banner components and the "Launcher tokens" variables. Check with `get_screenshot`.
- Modify: `launcher/src/renderer/pages/ArtCard.tsx`, `launcher/src/renderer/pages/ArtDetail.tsx`, the project detail page (the page that renders `WorkspaceDetail`), and CSS next to them.
- Test: `launcher/test/e2e/format.spec.ts`, fixture `launcher/test/fixtures/format-lock/`. Copy the smallest existing project fixture, then give one art `format: 2, minVersion: "9.0.0"` and the project a second fixture variant with `format: 2`.

- [ ] **Step 1: Figma frames as listed above.**
- [ ] **Step 2: Write the failing e2e tests.**
  - The card of the locked art contains `Cần Squarel ≥ 9.0.0`.
  - Right-clicking that card: `Mở bằng Aseprite` and `Mở bằng Blender` have `aria-disabled="true"` and contain `Cần Squarel ≥ 9.0.0`; `Hiện trong thư mục` is enabled.
  - The art page shows `role=status` with `Art này được lưu bởi Squarel mới hơn (≥ 9.0.0). Cập nhật Squarel để sửa; vẫn xem và xuất được.`
  - The locked project shows `Dự án này được lưu bởi Squarel mới hơn (≥ x)` on its page, and its settings form is disabled.
- [ ] **Step 3:** Run `pnpm build && npx playwright test test/e2e/format.spec.ts` (in `launcher/`). Expected: FAIL.
- [ ] **Step 4:** Implement to match the Figma frames.
- [ ] **Step 5:** Run the same command, plus the full `pnpm e2e`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(launcher): show and respect locked arts and projects`.

### Task 6: Rules and docs

**Files:**
- Modify: `CONTRIBUTING.md`, with a section "Định dạng dự án". It covers when to raise `format`, when to add a feature (with its first version), when neither is needed (optional fields), and that Squarel never raises the format of an existing art without the user's consent.
- Modify: `docs/launcher.md` (troubleshooting row "Cần Squarel ≥ x"), `CHANGELOG.md` (Added).
- [ ] Run `pnpm check` in the root and in `launcher/`. Expected: all green. Commit `docs: project format rules`.
