# Launcher: Blender tab, art detail, right-click Implementation Plan (PR 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the approved Figma section "7 · Rig & Blender (v2)" (`AWBBKBpJ02xrY41bo45Ais`, node `96:9657`) in the Electron launcher:
- a Blender tab;
- art cards that play their animation and open a right-click menu (Mở bằng Aseprite / Blender / Hiện trong thư mục);
- an art detail page with a player and an animation list;
- a toast when a Blender save re-renders.

**Architecture:** The launcher stays file-driven and imports nothing from `../src`.
- **Main process:** reads `preview.png`/`preview.json` (PR 2), `rig/rig.json`, `rig/last-render.json`, `rig/motions/*.json` and `rig/.blender-open.json`, all through `WorkspaceCtx` with `realpath` containment.
- **Opening apps:** "Mở bằng …" goes through the bridge (`open_in_editor`, `rig_open`).
- **Toast:** the bridge's `rig.rendering` / `rig.rendered` messages reach the renderer as a new `rig:event` IPC event.
- **Blender tab:** the generic integration page, driven by a schema-1 manifest, plus a Blender-specific hero and cards.

**Tech Stack:** Electron + electron-vite, React 19, zod IPC (`launcher/src/shared/ipc.ts`), vitest, Playwright e2e with fake fixtures (`SQUAREL_LAUNCHER_FAKE`), plain CSS tokens.

**Spec:** `docs/superpowers/specs/2026-11-30-rig-motion-launcher-design.md`, "Bước 2" and "Bước 4". The Figma frames are the visual authority:
- Blender `96:9658`, menu `96:9875`, Chưa cài `96:10046`, Health `97:10310`, Cài đặt `97:10491`;
- Dự án·rig `98:10701`;
- Art·chi tiết `99:10927`, menu `99:11325`;
- Thư viện·Blender `102:11517`, Cài đặt·Blender `102:11721`;
- toast `102:11924`;
- behavior note `102:11953`.

## Global Constraints

**Branch**
- `feat/launcher-blender`, cut from `feat/rig-open-preview`.

**Copy and conventions**
- UI copy is Vietnamese and taken from the Figma frames.
- No new runtime dependencies.
- CSP stays `img-src 'self' data:`, so images reach the renderer only as `data:` URLs.

**File limits** (main reads every file with `realpath` inside the art's folder)
- `preview.png` ≤ 1 MB (`MAX_PREVIEW`);
- every JSON ≤ 256 KB.

**Owner rulings after the Figma review**

These change the frames as listed:
- **Source chips:**
  - `generated` → "AI · ‹prompt›" (cut at 24 chars with "…");
  - `edited` animation → "Sửa trong Blender";
  - a motion file without `generated` → "Tự làm".

  The frames' "Thư viện" chip is gone, because library motions are now only examples for the AI.
- **Save toast:** the first toast is indeterminate, "Blender vừa lưu rig · đang render…" plus the art name, with no "3/7". The bridge reports only start and end.
- **"Mở bằng Aseprite" on an animation** opens the sprites art. There is no tag jump yet, because `open_in_editor` has no tag input. The menu hint is "sprite", not "nhảy tới tag".

**Blender manifest:** `schema: 1`, no `extension`, no `bridge` (no add-on yet), so there is no "connected" state, as the Figma behavior note says.

**Repo rules:** commit messages end with the co-author line. Run tests in `launcher/` with `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm e2e`.

## Review Focus

1. **A symlink or junction in an art folder** pointing outside (`preview.png` → `C:\secret.png`). Expect it never read: `realpath` must stay within the art dir (Task 3).
2. **A huge or garbage `preview.json` or `rig.json`.** Expect the art still listed, just without anim/rig info, and no renderer crash (Task 3).
3. **`arts:openWith` with a ref of a removed project, or an app that is not detected.** Expect a clear error toast and nothing launched (Task 3).
4. **`prefers-reduced-motion`.** Expect cards not to auto-play on hover; the detail player starts paused (Tasks 4–5).
5. **Keyboard-only use.** Expect the ⋯ button, Shift+F10 and the ContextMenu key to open the same menu; Escape closes it; focus returns to the card (Task 4).

---

### Task 0 (Squarel side): render start event and last-render file

**Files:** `src/bridge/protocol.ts`, `src/bridge/server.ts`, `src/tools/rig.ts` (`renderRig`), `test/bridge-rig.test.ts`, `test/rig-tools.test.ts`.

- **New message:** `ServerMessage` `{ type: 'rig.rendering'; ref: string }`. `onRigBlend` broadcasts it after the self-write check, before `rig_render`.
- **Last-render file:** after `renderAndCommit` returns a report, `renderRig` writes `<parts>/rig/last-render.json`:

  `{ versionId, at: ISO, sprites, frames: total, animations: [{ name, frames }], outlineGaps, warnings }`

  This also covers renders from Claude's tools. Add `*/rig/last-render.json` to `ART_GITIGNORE`, and update the pinned gitignore test.

**Steps**
- [ ] **Step 1: Tests.**
  - The bridge test gets `rig.rendering` before `rig.rendered`.
  - `rig_animate` writes `last-render.json` with `versionId` equal to the sprites head and `animations[0].name === 'run'`.
  - The store gitignore test includes the new line.
- [ ] **Step 2:** Run the tests and see them FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm vitest run test/bridge-rig.test.ts test/rig-tools.test.ts test/store.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rig): announce Blender-save renders and keep the last render report`.

### Task 1: Blender integration: manifest, detection with `*`, BLENDER_PATH

**Files:**
- Create: `integrations/blender/integration.json` and `integrations/blender/icon.png`.
  - The icon is a 16×16 pixel cube in the Figma `ToolLogo/Blender` colors (orange top `#f28c28`, lighter left face, darker right face, 1 px outline `#1a1c2c`).
  - Generate it with a small script, `scripts/make-blender-icon.ts`, using `src/core/png.ts` `encodePng`. Commit both.
- Modify: `launcher/src/main/registry/registry.ts` `detectIntegration`. Expand a `*` in one path segment by listing that directory; the matches sort by the numbers in the name, newest first. Every expanded path still goes through `rejectPath` and `realpath`.
- Modify: `launcher/src/shared/ipc.ts` `ENV_KEYS`, adding `BLENDER_PATH`.
- Modify: `launcher/src/renderer/pages/Settings.tsx`: add a Blender card mirroring the Aseprite one (`BLENDER_PATH` exe picker), as in Figma `102:11721`.
- Test: `launcher/test/registry.test.ts`, `launcher/test/ipc.test.ts`.

**Manifest**

| Field | Value |
|---|---|
| `id` | `blender` |
| `name` | `Blender` |
| `accent` | `#f28c28` |
| `description` | "Dựng xương một lần, Claude vẽ mọi frame." |

- `detect`:
  - `env: "BLENDER_PATH"`;
  - `candidates`: `["%ProgramFiles%\\Blender Foundation\\Blender *\\blender.exe", "%ProgramFiles(x86)%\\Steam\\steamapps\\common\\Blender\\blender.exe"]`;
  - `version: { args: ["--version"], pattern: "Blender (\\d+\\.\\d+(?:\\.\\d+)?)" }`.
- `install`:
  - `winget`: run `winget install -e --id BlenderFoundation.Blender` in a visible terminal, like Aseprite's terminal-style install options;
  - `pick`: `pickFile` with `setEnv: BLENDER_PATH`.
- `launch`:
  - `open`: run `{exe}`, the default, labeled "Mở Blender";
  - `open-rig`: `pickProject` + `bridgeTool: "rig_open"`, labeled "Mở rig…";
  - `folder`: reveal `{exeDir}`, labeled "Mở thư mục cài đặt".
- `checks`:
  - `installed`: builtin `detect`;
  - `version`: run `pnpm blender:check`, "Phiên bản ≥ 4.2";
  - `render`: run `pnpm blender:test`, `manual: true`, "Render thử".

**Steps**
- [ ] **Step 1: Tests.**
  - `registry.test.ts`, star candidate: a fake fs with `Blender 4.1`, `Blender 4.5` and `Blender 5.3` folders resolves to `5.3`; a `*` match that is a UNC path or a shell is rejected.
  - The real `integrations/blender/integration.json` parses with `IntegrationManifest` and lists 3 launch actions.
  - `ipc.test.ts`: `env:set` accepts `BLENDER_PATH` from the pick dialog and rejects it typed.
- [ ] **Step 2:** Run `pnpm test` (in `launcher/`). Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(launcher): Blender integration with version-folder detection`.

### Task 2: Blender overview page: hero, cards, tabs

**Files:**
- Modify: `launcher/src/renderer/pages/Integration.tsx`
  - Show the "Cập nhật" tab only when the component has an `update` action or `latest`/`latestError` info. Blender has none, so its tabs are Tổng quan / Health / Cài đặt; Aseprite is unchanged.
  - For `c.id === 'blender'`, the overview renders `BlenderHero` inside `Banner` and `BlenderCards` instead of the generic three cards.
- Create: `launcher/src/renderer/pages/blender.tsx`
  - `BlenderHero`: an SVG on the Banner's 8 px grid, with three grey mannequins and the right one's yellow bones and blue joints, as in Figma `96:9658`. Drawn as rects, like `Banner.tsx`.
  - `BlenderCards`:
    - **Phiên bản:** `c.version` and "Cần ≥ 4.2 · …"; the level is ok when the `version` check passed.
    - **Rig:** "N rig · M chuyển động" and the art names.
    - **Lần render gần nhất:** the relative time, outline gaps, and "art · N chuyển động · F frame".
- Create the IPC channel `rigs:summary`. It takes nothing and returns:

  `{ rigs: { ref, name, animations: number }[], lastRender?: { ref, name, at, frames, animations, outlineGaps } }`

  It is implemented in `launcher/src/main/workspaces.ts` `rigSummary(ctx)`: walk every registered workspace's arts, read `rig/rig.json` (animations count) and `rig/last-render.json`, and keep the newest `at`.
- Modify: `launcher/src/renderer/tokens.css`: add `--accent-blender: #f28c28`.
- Test: `launcher/test/workspaces.test.ts` (`rigSummary`), `launcher/test/e2e/pages.spec.ts`.

**Steps**
- [ ] **Step 1: Tests.**
  - `rigSummary` on a fixture with two rigged arts (3 and 4 animations) and two `last-render.json` files returns `rigs.length === 2` and the newer `lastRender`.
  - E2E with a new fixture `test/fixtures/blender/` (Blender detected at `C:\Program Files\Blender Foundation\Blender 4.5\blender.exe`, version `4.5.1`):
    - the Blender rail item shows;
    - the page has tabs "Tổng quan", "Health", "Cài đặt", and no "Cập nhật";
    - `card-blender-version` contains "Blender 4.5.1".
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm test && pnpm e2e -g Blender`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(launcher): Blender tab overview`.

### Task 3: Art data, preview and open-with IPC

**Files:** `launcher/src/shared/ipc.ts`, `launcher/src/main/workspaces.ts`, `launcher/src/main/ipc-handlers.ts`, `launcher/src/preload/index.ts`, `launcher/src/renderer/api.ts`, `launcher/test/workspaces.test.ts`, `launcher/test/ipc.test.ts`.

**`ArtView` additions** (filled by `artView` for every art):
- `anim?: { frames: number; tags: string[] }`, from `preview.json`.
- `rig?: { role: 'parts' | 'sprites'; partner: string; animations: number; openInBlender: boolean }`:
  - parts: `rig/rig.json` → `sprites`, `animations.length`; `openInBlender` is true when `rig/.blender-open.json`'s pid is alive (`Deps.isPidAlive`, new: `process.kill(pid, 0)`, with EPERM counted as alive);
  - sprites: `preview.json`.`rig.parts`, with the counts taken from the partner's `rig.json`.

**New channels**
- **`arts:preview { ref }`** returns `{ png: dataURL, frameW, frameH, frames: { x, durationMs }[], tags }`, or `null`.
- **`arts:detail { ref }`** returns everything the Art·chi tiết page needs:
  - `{ art: ArtView & { ref, folder }, animations: { name, frames, fps, loop, from, to, source: 'ai' | 'edited' | 'hand', prompt? }[], lastRender?: {...}, openInBlender, blenderArt?: ref, spritesArt?: ref }`.
  - `animations` is joined from the sprites `preview.json` tags (frames), `rig.json` animations (edited, motion) and `rig/motions/<motion>.json` (fps, loop, generated).
- **`arts:openWith { ref, app: 'aseprite' | 'blender' | 'folder', animation? }`**:
  - `aseprite`: `bridgeTool('open_in_editor', {}, ref)`;
  - `blender`: `bridgeTool('rig_open', animation ? { animation } : {}, ref)`;
  - `folder`: `showItemInFolder(<art dir>/project.json)`.
  - Refused when the ref is not in `artRefs()`, or the app's component is not installed.

All file reads go through a helper `readInArt(ctx, artsDir, slug, rel, maxBytes)`: `realpath`, `within` the art dir, size cap. It returns `undefined` on any failure.

**Steps**
- [ ] **Step 1: Tests** (`workspaces.test.ts` with the in-memory fs used today; `ipc.test.ts`):
  - **Parts art:** `rig.json` (2 animations) plus a live marker pid gives `rig: { role: 'parts', partner: 'knight-sprites', animations: 2, openInBlender: true }`; a dead pid gives `false`.
  - **Sprites art:** `preview.json` with `rig.parts = 'knight'` gives `role: 'sprites'`, and `anim.tags` matches.
  - **`preview.png` symlinked outside** the art dir: `arts:preview` returns null. A 2 MB preview returns null.
  - **Garbage `rig.json`:** the art is listed without `rig`.
  - **`arts:detail`:** the source is `ai` with the prompt for a `generated` motion, `edited` for an edited animation, and `hand` otherwise.
  - **`arts:openWith`:**
    - an unknown ref is refused;
    - `app: 'blender'` when Blender is not detected is refused;
    - `blender` with animation `run` calls `bridgeTool('rig_open', { animation: 'run' }, ref)`;
    - `folder` calls `showItemInFolder`.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL.
- [ ] **Step 3:** Implement: schemas in `CHANNELS`, the `SquarelApi` methods, the preload lines, the `impl` entries, and the `isPidAlive` dep (real and fake).
- [ ] **Step 4:** Run `pnpm test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(launcher): art rig info, previews and open-with`.

### Task 4: ContextMenu and art cards

**Files:**
- Create: `launcher/src/renderer/components/ContextMenu.tsx`. It reuses the `.launch-menu` styles and the keyboard model of `LaunchButton.tsx`: roving focus, Escape, click-outside, and focus returned to the opener.
  - Props: `{ x, y, items: { id, label, icon, hint?, disabled?, disabledHint?, onSelect }[], onClose }`.
  - It is positioned at the pointer and clamped to the window.
- Create: `launcher/src/renderer/components/AnimThumb.tsx`. It draws a `preview` strip on a `<canvas>` (`image-rendering: pixelated`), cycling the frames of the first tag on hover.
  - It does not run under `prefers-reduced-motion`.
- Modify: `launcher/src/renderer/pages/ProjectDetail.tsx`, `Home.tsx` ("Art gần đây") and `project-ui.tsx`:
  - each art card gets a `RigBadge` ("Rig · N chuyển động") when `art.rig`;
  - a ⋯ button, visible on hover or focus;
  - `onContextMenu`, Shift+F10 and the ContextMenu key;
  - a click opens Art·chi tiết (Task 5).
- **Menu items, art card:**

  | Item | Hint | Disabled when |
  |---|---|---|
  | Mở bằng Aseprite | "sprite" | Aseprite not installed: hint "Chưa cài", click goes to the Aseprite tab |
  | Mở bằng Blender | "rig.blend" | Blender not installed ("Chưa cài") or no rig: hint "Chưa có rig", tooltip "Bảo Claude dựng rig trước" |
  | Hiện trong thư mục | | |

  A divider sits before "Hiện trong thư mục". The actions call `api.openWith`; errors become toasts via `notify`.
- Create `launcher/src/renderer/hooks/useInstalled.ts`: `{ aseprite: boolean, blender: boolean }` from `components:list` (`installed`).
- Test: `launcher/test/e2e/projects.spec.ts`, with the new fixture `test/fixtures/rig-project/`:
  - a project containing `knight` (parts, rig, 2 animations) and `knight-sprites` (preview with 2 tags);
  - Aseprite installed, Blender not.

**Steps**
- [ ] **Step 1: E2E tests.**
  - Right-click on the knight card shows "Mở bằng Aseprite" enabled, and "Mở bằng Blender" disabled with "Chưa cài".
  - Escape closes the menu and focus is back on the card.
  - Shift+F10 opens it.
  - The card shows "Rig · 2 chuyển động".
  - Choosing "Mở bằng Aseprite" records `bridgeTools` `open_in_editor` with ref `game/knight` (the fake-mode `testSink`).
- [ ] **Step 2:** Run `pnpm e2e -g "menu"`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm e2e && pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(launcher): right-click menu and animated rig cards`.

### Task 5: Art detail page

**Files:**
- Modify: `launcher/src/renderer/nav.ts`: `Page` gains `{ art: string; from?: string }`, and `CurrentPage` in `App.tsx` renders it.
- Create: `launcher/src/renderer/pages/ArtDetail.tsx`, laid out as Figma `99:10927`:
  - breadcrumb "← ‹project›";
  - the name, a chip "W×H · ‹template›", and a `RigBadge`;
  - the folder path;
  - buttons "Mở bằng Aseprite" and "Mở bằng Blender" ▾ (the menu items "Mở rig…" and "Mở thư mục");
  - the pill "Đang mở trong Blender · tự render khi lưu" plus "Claude chỉ đọc rig.blend cho tới khi bạn đóng Blender." when `openInBlender`;
  - the `AnimPlayer`:
    - a canvas at an integer scale (4× by default);
    - a checkerboard background;
    - a label "‹anim› W×H · 4×";
    - a frame progress bar and play/pause;
    - "Frame i / n" and the speeds 0.5× / 1× / 2×;
    - frame `durationMs` divided by the speed;
    - paused at start under reduced motion;
  - the card "Lần render gần nhất" (Lúc, Frame, Cảnh báo);
  - the list "Chuyển động · N" of `AnimRow`s:
    - an `AnimThumb`, the name, and "F frame · fps fps · lặp/một lần";
    - the source chip, as in Global Constraints;
    - a ⋯ menu;
    - clicking a row selects it in the player.
  - **Row menu:**
    - "Mở bằng Blender" with hint "chọn sẵn ‹name›" (`openWith` blender with the animation);
    - "Mở bằng Aseprite" with hint "sprite";
    - "Sao chép tên", via `api.clipboardWrite`.
- Create: `launcher/src/renderer/pages/art.css`.
- **Data:** the page loads `arts:detail` and `arts:preview` (of the sprites art), and reloads both on a `rig:event` of type rendered for its rig.
- Test: E2E in `projects.spec.ts`:
  - clicking the knight card opens the detail page with 2 animation rows;
  - clicking row 2 changes the player label;
  - the row menu "Mở bằng Blender" is disabled (not installed);
  - in a second fixture variant with Blender installed, it records `bridgeTools` `rig_open` with `{ animation: 'jump' }`;
  - the pill shows when the fixture marks the rig open.

**Steps**
- [ ] **Step 1:** Write the E2E tests.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm e2e && pnpm test && pnpm typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(launcher): art detail page with animation player`.

### Task 6: Blender-save toast, docs, smoke

**Files:**
- Modify: `launcher/src/main/bridge/client.ts`: `BridgeConnection.handleMessage` forwards `rig.rendering` / `rig.rendered` to an `onRig` callback.
- Modify: `launcher/src/main/bridge/supervisor.ts`: exposes `onRigEvent(cb)`.
- Modify: `launcher/src/main/index.ts`: `send('rig:event', …)`.
- Modify: `launcher/src/shared/ipc.ts`: `EVENTS['rig:event']` = `{ type: 'rendering' | 'rendered', ref, ok?, text? }`.
- Modify: `launcher/src/renderer/app-context.tsx`. On `rendering`, show a running toast "Blender vừa lưu rig · đang render…" with the art name. On `rendered`, replace it with:
  - **ok:** "Xong · ‹version› · N chuyển động" (parsed from the text `Rendered <sprites> vNNN: …`; otherwise the first line), which auto-dismisses after 6 s;
  - **not ok:** an error toast with the text.

  The bridge client's ref is the parts art; the toast opens Art·chi tiết.
- **Docs:**
  - `docs/blender.md`: the launcher section (Blender tab, right-click, art page, toast);
  - `CHANGELOG.md`;
  - `launcher/README` if it lists pages.

**Steps**
- [ ] **Step 1: Tests.**
  - A `client.test.ts` / `supervisor.test.ts` unit test: a `rig.rendered` frame reaches `onRigEvent`.
  - An E2E test where the fake mode emits `rig:event` (add a test hook like the existing fake presence pushes): the toast shows "đang render…", then "Xong · v000015 · 2 chuyển động".
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm check && pnpm e2e` in `launcher/`, and `pnpm check` at the repo root.
- [ ] **Step 5: Manual smoke** with `pnpm dev` in `launcher/` against this machine (Blender 5.3 installed):
  1. Blender tab: version card and health checks.
  2. A project with the smoke knight: hover plays; right-click → Mở bằng Blender opens Blender on the rig.
  3. The owner saves in Blender (Ctrl+S) and the toast and new preview appear.

  Say which steps need the owner.
- [ ] **Step 6: Commit** `feat(launcher): toast when a Blender save re-renders; docs`.
