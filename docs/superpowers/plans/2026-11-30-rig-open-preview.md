# Rig open, previews and examples Implementation Plan (PR 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Squarel the pieces the Launcher needs:
- library motions become examples for the AI;
- every animated art gets a ready-made preview strip;
- `rig_open` opens a rig in the Blender window and protects the open file;
- saving in Blender re-renders the sprites automatically.

**Architecture:**
- **Examples:** a small policy change in `src/tools/rig.ts`.
- **Previews:** a post-commit hook in `Store`, beside `thumb.png`.
- **Opening Blender:** goes through the injectable `RigRunner`, so tests never start Blender. The open state is a pid marker file in `rig/`. `runRigJob` refuses to save while the marker's pid is alive, and stamps `rig/.last-write.json` after its own saves.
- **Auto-render:** the bridge watches `<art>/rig/rig.blend`, ignores stamped self-writes, runs `rig_render`, and broadcasts `rig.rendered`.

**Tech Stack:** TypeScript, Node child_process, chokidar, vitest, Blender Python.

**Spec:** `docs/superpowers/specs/2026-11-30-rig-motion-launcher-design.md`, "Bước 3", plus the owner's later ruling: "library motions are examples for the AI, no review gate".

## Global Constraints

**Branch**
- `feat/rig-open-preview`, cut from `feat/blender-rig-m1`.

**Previews**
- Files: `<art>/preview.png` and `<art>/preview.json`, written only when the doc has more than 1 frame.
- The strip holds the frames at native size, left to right; total PNG ≤ 1 MB (frames dropped from the end, `truncated: true`).
- JSON shape: `{ head, frameW, frameH, frames: [{ x, durationMs }], tags: [{ name, from, to }], truncated?, rig?: { parts } }`.

**Marker files** (all git-ignored)
- `<parts art>/rig/.blender-open.json`: `{ pid, at }`.
- `<parts art>/rig/.last-write.json`: `{ mtimeMs, size }`.
- Lines added to `ART_GITIGNORE`: `*/preview.png`, `*/preview.json`, `*/rig/*.blend1`, `*/rig/.blender-open.json`, `*/rig/.last-write.json`.

**Messages and timing**
- Refusal to save while open: `ToolError('CONFLICT', 'rig.blend is open in Blender: save and close Blender, then try again')`.
- Bridge broadcast: `{ type: 'rig.rendered', ref, ok: boolean, text: string }`, where `ref` is the parts art's ref.
- Debounce after a Blender save: 1000 ms, one queue per rig.

**Repo rules:** commit messages end with the co-author line. Never start a real Blender window in tests.

## Review Focus

1. **Blender crashed or was closed without saving:** a stale marker pid must not block saving. Expect the pid liveness check to clear it (Task 3).
2. **The user edits the parts art while Blender has the rig open:** `rig_render` needs a save, so expect the clear CONFLICT and an unchanged `rig.blend`, not a half-applied render (Task 3).
3. **Several quick Ctrl+S in Blender:** expect one render after the last save (debounce), never two jobs on one rig at once, thanks to `withRigLock` (Task 4).
4. **A render triggered by Blender fails** (e.g. Blender missing on PATH): the bridge stays up and broadcasts `ok: false` with the reason (Task 4).
5. **A one-frame art:** no preview files are written. An art that drops to one frame has its old preview removed (Task 2).

---

### Task 1: Library motions become examples

**Files:**
- Modify: `src/tools/rig.ts` (`rig_animate` `motionOf`, `rig_motions`, `rig_motion_write`)
- Modify: `docs/blender.md`: rewrite "Thư viện chuyển động và vòng duyệt" as "Chuyển động mẫu". The 6 files are examples for the AI; there is no review step; `pnpm rig:preview` still previews them.
- Modify: `test/rig-tools.test.ts`

**Behavior**
- **`rig_animate add`** with an id found only in the library gives `INVALID`:

  `` `"${id}" is an example motion: write it for this art with rig_motion_write (example: "${id}")` ``

  A project motion with the same id is used normally.
- **`rig_motions`** lists the art's own motions as before, then a line `Examples (read with rig_motion_write example):` followed by every library motion. The `reviewed` filter goes away.
- **`rig_motion_write`:**
  - drop the library-id CONFLICT, so an art may have its own `walk`;
  - the example note becomes `\n(example)`.
  - Keep the hand-made and id-twin protections.

**Steps**
- [ ] **Step 1: Write the failing tests.**
  - Replace `'refuses library drafts and hides them from rig_motions'` with `'refuses library examples in rig_animate and lists them as examples'`:
    - `rig_animate add [{ motion: 'walk' }]` rejects with `code: 'INVALID'` and a message containing `rig_motion_write (example: "walk")`;
    - `rig_motions` text matches `/^Examples \(read with rig_motion_write example\):/m` and `/^walk: /m`;
    - `run` (a project fixture) still lists under the art's motions.
  - Change the rig_motion_write test `'never replaces a hand-made motion…'`: writing id `walk` now **succeeds** and creates `rig/motions/walk.json`.
  - Change the example test to split on `'\n(example)'`.
- [ ] **Step 2: Run** `pnpm vitest run test/rig-tools.test.ts`. Expected: those 3 tests FAIL.
- [ ] **Step 3: Implement** the behavior above, then update `docs/blender.md` and the tool descriptions: `rig_animate` says "motions written for this art (rig_motion_write)", and `rig_motions` says "this art's motions and the example motions".
- [ ] **Step 4: Run** `pnpm vitest run test/rig-tools.test.ts test/rig-scripts.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): library motions are examples for the AI; no review gate`.

### Task 2: Preview strips for animated arts

**Files:**
- Modify: `src/store/store.ts`: add `renderPreview`, `Store.writePreview` and the hook.
- Modify: `src/store/workspace.ts` (`ART_GITIGNORE`)
- Modify: `src/bridge/server.ts`: backfill on start.
- Test: `test/store.test.ts` (or the store test file that covers `writeThumb`), `test/bridge*.test.ts`

**Interfaces**
- Produces:
  - `export interface PreviewInfo { head: string; frameW: number; frameH: number; frames: { x: number; durationMs: number }[]; tags: { name: string; from: number; to: number }[]; truncated?: boolean; rig?: { parts: string } }`
  - `export function renderPreview(doc: PixelDoc, head: string): { png: Uint8Array; info: PreviewInfo } | undefined`. Returns `undefined` for one frame. Use `composeFrame` for each frame.
  - `Store.writePreview(slug: string, versionId: string, doc: PixelDoc): Promise<boolean>`. It writes both files atomically (`writeAtomic`), or removes stale ones when there is one frame.
  - `BridgeServer` private `backfillPreviews()`: after `startWatchers`, for every art of every known project, if `doc.frames.length > 1` and `preview.json` is missing or its `head` ≠ `project.json` `head`, call `writePreview`. Failures are logged, never thrown.

**Steps**
- [ ] **Step 1: Write the failing tests.**
  - **3-frame art:** after a commit, `preview.png` decodes to width `3 × w` and height `h`; `preview.json` has `frames[1].x === w`, the frames' `durationMs`, `tags` copied from `meta.tags`, and `head` equal to the new version id.
  - **1-frame art:** no preview files. Committing a 3-frame art, then removing frames down to 1, deletes both files.
  - **Sprites art with `meta.rig.parts = 'knight'`:** `preview.json.rig` is `{ parts: 'knight' }`.
  - **Store init:** writes the 5 new `.gitignore` lines.
  - **Bridge backfill:** start the bridge on a project whose art has 3 frames and no `preview.json`, wait for start; `preview.json` exists.
- [ ] **Step 2: Run** the touched test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The hook is registered next to `writeThumb`: `this.onCommit(({ slug, versionId, doc }) => this.writePreview(slug, versionId, doc))`.
  - Truncation: encode, and while the PNG is over 1 MB, drop the last frame and re-encode.
- [ ] **Step 4: Run** the same files, then `pnpm vitest run test/store*.test.ts test/bridge*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): preview strip and frame info for animated arts`.

### Task 3: `rig_open`, the open marker and the save guard

**Files:**
- Modify: `src/shared/rig.ts`: `RigRunner` gains `openGui(blend: string, o: { animation?: string }): Promise<{ pid: number }>`.
- Modify: `src/rig/blender.ts`
  - `createBlenderRunner().openGui` spawns detached: `[blend, '--python', join(BLENDER_SCRIPT_DIR, 'open.py'), '--', animation ?? '']`, with `windowsHide: false`, `stdio: 'ignore'` and `unref()`. It returns `{ pid: child.pid }`.
- Create: `integrations/blender/squarel_rig/open.py`. After load, it:
  - sets the armature's `animation_data.action` to the named action if it exists;
  - sets `scene.frame_start` / `frame_end` to the action's range;
  - switches every 3D view to the camera view (`region_3d.view_perspective = 'CAMERA'`).
- Modify: `src/tools/rig-pipeline.ts`
  - Export `blenderOpen(ctx, slug): { pid: number } | undefined`. It reads the marker and returns it only when `process.kill(pid, 0)` succeeds; otherwise it deletes the stale marker.
  - In `runRigJob`, when `o.save` and `blenderOpen(...)`, throw the CONFLICT from Global Constraints **before** the job runs.
  - After `renameSync(tmp, blend)`, write `rig/.last-write.json` from `statSync(blend)`.
- Modify: `src/tools/rig.ts`: new tool `rig_open`.
- Modify: `src/store/workspace.ts`: the gitignore lines, if not already done in Task 2.
- Modify: `test/fakes/fake-rig-runner.ts`: `openGui` records calls and returns `{ pid: process.pid }` (alive).
- Test: `test/rig-tools.test.ts`, new `describe('rig_open')`.

**`rig_open` input:** `{ art: artArg, animation?: string }`.

**`rig_open` behavior**
1. If the art is a sprites art (`meta.rig.parts` set), switch to that parts art.
2. With no `rig.json`: `NOT_FOUND` `no rig for ${slug}: run rig_create`.
3. With an unknown `animation`: `NOT_FOUND` listing the names.
4. If `blenderOpen` is set, return the text `rig.blend of ${slug} is already open in Blender (pid ${pid}).` without spawning.
5. Otherwise, under `withRigLock`, call `rigRunner(ctx).openGui(...)`, write the marker, and return:

   `Opened ${slug}/rig/rig.blend in Blender${animation ? ` on ${animation}` : ''}. Save there (Ctrl+S) and the sprites re-render; while it is open, rig changes from Squarel are refused.`

**Steps**
- [ ] **Step 1: Write the failing tests.**
  - **Opening:** `rig_open` on a rigged knight calls `fake.opened` once with the blend path and `animation: 'run'`, writes the marker with `pid === process.pid`, and a second call does not spawn again.
  - **Via sprites:** `rig_open` on the sprites art opens the parts art's blend.
  - **Errors:** `rig_open` on an art without a rig gives `NOT_FOUND`; an unknown animation gives `NOT_FOUND`.
  - **Guard while open:** `rig_animate add` (which saves) rejects with `CONFLICT` and `rig.blend` bytes are unchanged; `rig_render` with unchanged parts still renders.
  - **Stale marker:** a marker with pid `2 ** 30` does not block, and is deleted.
  - **Self-write stamp:** after `rig_create`, `rig/.last-write.json` matches `statSync(rig.blend)`'s `mtimeMs` and `size`.
- [ ] **Step 2: Run** `pnpm vitest run test/rig-tools.test.ts -t "rig_open|last-write"`. Expected: FAIL.
- [ ] **Step 3: Implement** as specified. Add a unit test in `test/rig-blender-runner.test.ts` that `openGui` builds those spawn args, using an injected spawn: give `createBlenderRunner` an optional `spawn` dep, defaulting to `child_process.spawn`.
- [ ] **Step 4: Run** `pnpm vitest run test/rig-tools.test.ts test/rig-blender-runner.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): rig_open opens the rig in Blender and guards the open file`.

### Task 4: Re-render when Blender saves

**Files:**
- Modify: `src/bridge/server.ts`
  - Set the watcher depth to 2.
  - Make `IGNORED_IN_ART` also ignore `^[^/]+/rig/(history|renders|motions|\.lock|\.rig\.blend\.tmp)(/|$)`.
  - `onArtFile` matches `^([a-z0-9][a-z0-9-]*)/rig/rig\.blend$`, then calls `debounce(key, 1000, () => this.onRigBlend(ref, path))`.
- Modify: `src/bridge/protocol.ts`: add `ServerMessage` `{ type: 'rig.rendered'; ref: string; ok: boolean; text: string }`.
- Test: the bridge test file (follow how it tests the `work.aseprite` watcher).

**`onRigBlend(ref, path)`**
1. Stat the blend. If `.last-write.json` has the same `mtimeMs` and `size`, return.
2. Otherwise run `runTool('rig_render', { art }, await this.toolContext(ref))`.
3. Broadcast `rig.rendered` to every client, with `ok: true` and the tool text, or with `ok: false` and the error message. It never throws.

**Steps**
- [ ] **Step 1: Write the failing tests.** Use a bridge with the fake rig runner and a rigged knight with one animation.
  - **A foreign save:** overwrite `rig.blend` with new bytes, wait. Within 3 s a client receives `rig.rendered` with `ok: true`, and the sprites art has a new head version.
  - **Self-write:** touching nothing but re-running `rig_animate` (whose save stamps `.last-write.json`) produces no `rig.rendered`.
  - **Debounce:** two writes 200 ms apart produce exactly one `rig.rendered`.
  - **Failure:** a fake runner built with `failWith` yields `ok: false`, and the bridge still answers `ping`.
- [ ] **Step 2: Run** the bridge test file. Expected: FAIL.
- [ ] **Step 3: Implement** as specified.
- [ ] **Step 4: Run** `pnpm vitest run test/bridge*.test.ts test/rig-tools.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(bridge): re-render sprites when Blender saves the rig`.

### Task 5: `blender:check`, Steam path, docs

**Files:**
- Create: `scripts/blender-check.ts`, exporting `checkBlender(cfg, exec): Promise<{ ok: boolean; text: string }>`.
  - It finds Blender with `findBlender`, runs `blender -b --factory-startup --version`, and parses `Blender (\d+)\.(\d+)`.
  - `ok` only when the version is ≥ 4.2.
  - The text is `Blender 4.5.1 at <path>`, or the reason.
  - The CLI prints the text and exits with 1 when not ok.
- Modify: `package.json`: `"blender:check": "node scripts/blender-check.ts"`.
- Modify: `src/rig/blender.ts` `findBlender`: when no Program Files version matches, fall back to `%ProgramFiles(x86)%\Steam\steamapps\common\Blender\blender.exe` if it exists. Its version is not checked here; `blender:check` checks it.
- Modify: `docs/blender.md`: a new section "Mở rig trong Blender" covering `rig_open`, auto re-render on Ctrl+S, `.blend1`, the open-file guard, and the limit that a file opened by hand via File > Open is not known to Squarel.
- Modify: `CHANGELOG.md`, `docs/tools.md` (`pnpm docs:tools`).
- Test: `test/rig-scripts.test.ts`:
  - `checkBlender` with a fake exec printing `Blender 4.5.1` gives `ok: true`;
  - printing `Blender 4.1.0` gives `ok: false` with text containing `4.2`;
  - no Blender gives `ok: false`.
  - Add a Steam fallback test in `test/rig-blender-runner.test.ts`, with injected `programFiles` roots.

**Steps**
- [ ] **Step 1:** Write the failing tests.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm check`. Expected: all pass.
- [ ] **Step 5: Manual smoke** on this machine:
  1. Run `pnpm blender:check`.
  2. Via a script like `.superpowers/sdd/.../smoke.ts`, open the knight rig with `rig_open`.
  3. In Blender, change a pose and press Ctrl+S.
  4. Confirm that a running bridge renders a new sprites version.

  The owner does the Blender clicks if needed, so list what was and wasn't run.
- [ ] **Step 6: Commit** `feat(rig): blender:check, Steam Blender, docs for opening rigs`.
