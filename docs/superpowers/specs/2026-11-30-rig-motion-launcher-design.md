# Chuyển động AI theo prompt + Launcher hiện rig, mở bằng Blender/Aseprite, tab Blender

## Context

Rig M1 (nhánh `feat/blender-rig-m1`) đã dựng được sprite bằng Blender chạy nền. Chủ dự án muốn thêm ba thứ:

1. **AI soạn chuyển động mới theo prompt** ("vẫy tay chào", "ngồi xuống"), không bị giới hạn ở 6 mẫu.
2. **Launcher xem được chuyển động của nhân vật.** Hiện Launcher chỉ có ảnh tĩnh frame 0 và chưa có trang chi tiết art.
3. **Chuột phải vào art hoặc một chuyển động để "Mở bằng Aseprite" hay "Mở bằng Blender"** (khi máy có cài), và **có tab Blender giống tab Aseprite**.

Mọi thay đổi giao diện phải **thiết kế trong Figma trước** (file Launcher `AWBBKBpJ02xrY41bo45Ais`), chủ dự án duyệt rồi mới làm code.

Chủ dự án đã chọn:

- AI soạn chuyển động theo cách A: chính Claude soạn, gói gọn trong 1 tool MCP. Phần này làm trước.
- Sửa trong Blender, Ctrl+S thì **tự render lại**.
- Có **trang chi tiết art**.
- **Add-on Blender để sau**, thuộc M2. Đợt này làm việc với Blender qua file.

## Hiện trạng (đã khảo sát)

**Launcher**
- Electron + React 19, IPC dùng zod trong `launcher/src/shared/ipc.ts` (`CHANNELS`, `SquarelApi`). Logic nằm ở `launcher/src/main/ipc-handlers.ts`.
- Launcher không import code từ `../src`. Nó đọc file trực tiếp (`main/workspaces.ts`: `thumbIn`, `docSize`).
- CSP chỉ cho ảnh dạng `data:`.
- Mỗi tab tích hợp được dựng chung từ `integration.json` (`renderer/pages/Integration.tsx`); Aseprite không có component riêng. Schema nằm ở `integrations/schema/integration.schema.ts` (`schema: 1`). Dò đường dẫn (`main/registry/registry.ts` `detectIntegration`) **chưa hỗ trợ `*`**.
- `ENV_KEYS` chưa có `BLENDER_PATH`.
- Chưa có menu chuột phải. Mẫu menu dùng lại được là `components/LaunchButton.tsx` (`.launch-menu`).
- Launcher mở Aseprite cho một art qua bridge: `ctx.bridgeTool('open_in_editor', {}, ref)`.

**Squarel**
- Chưa có gì mở `rig.blend` bằng giao diện Blender.
- `runRigJob(…, { save })` (`src/tools/rig-pipeline.ts`) chỉ ghi `rig.blend` khi `save: true`; job chỉ render thì chỉ đọc file.
- `syncSpec` (`src/tools/rig.ts`) tự đánh dấu `edited: true` cho action bị sửa trong Blender (dựa vào `keyHash`).
- Watcher của bridge (`src/bridge/server.ts`) chỉ theo dõi `<art>/project.json|work.aseprite` ở độ sâu 1.
- Art sprites: frame `r-<anim>-<i>`, `meta.tags` mỗi chuyển động một tag, `meta.rig.parts` trỏ về art bộ phận.
- `thumb.png` được ghi sau mỗi commit (`Store.writeThumb`).

## Thứ tự làm và PR

| Bước | Nội dung | Kết quả |
|---|---|---|
| 0 | Chuẩn bị nhánh | Việc đang dở được commit (chờ chủ dự án cho phép) |
| 1 | Tool AI `rig_motion_write` | PR 1 |
| 2 | Thiết kế Figma | **Cổng duyệt**: chưa code UI trước khi duyệt |
| 3 | Lõi Squarel cho Launcher: ảnh xem trước, `rig_open`, chặn ghi khi đang mở, tự render khi lưu | PR 2 |
| 4 | Launcher: tab Blender, trang chi tiết art, menu chuột phải | PR 3 |
| 5 | Tài liệu, chạy thật | Trong PR 2 và PR 3 |

Mỗi PR có kế hoạch TDD riêng, viết bằng skill writing-plans dựa trên file này. Thiết kế được lưu thành `docs/superpowers/specs/2026-11-30-rig-motion-launcher-design.md`.

---

## Bước 0: Chuẩn bị

- Phần README, showcase, xoá nền và viền trên `feat/blender-rig-m1` chưa được commit. **Mình hỏi bạn trước khi commit.**
- 6 chuyển động mẫu vẫn chờ duyệt. Nhánh M1 chưa merge.
- Các nhánh mới tách từ `feat/blender-rig-m1`:
  - `feat/rig-motion-from-prompt`
  - `feat/rig-open-preview`
  - `feat/launcher-blender`

  Khi M1 merge thì rebase lên `main`.

## Bước 1: Tool `rig_motion_write` (PR 1)

Giữ nguyên thiết kế gọn đã trình bày:

**1 tool trong MCP Squarel** — `src/tools/rig.ts`
- Có `example` thì trả về JSON của một chuyển động mẫu.
- Có `motion` + `prompt`:
  1. Kiểm tra bằng `MotionSchema` và `resolveMotion` (`src/core/rig/motion.ts`), rồi chạy `checkMotion`.
  2. Có lỗi thì không ghi gì. Không lỗi thì ghi `rig/motions/<id>.json` kèm `generated: { by: 'ai', prompt, at }`.
  3. Trả về cảnh báo và **ảnh dáng** PNG.
- Không ghi đè motion không có `generated` (làm tay hoặc xuất từ Blender), trừ khi `overwrite: true`.
- Mô tả tool chứa hướng dẫn: quy ước góc (độ, mặt phẳng hình, dương = chiều kim đồng hồ, góc âm = ra trước, gối ≥ 0, khuỷu ≤ 0), bảng giới hạn, cách soạn, vòng làm việc. **Bắt buộc AI cho người dùng xem và hỏi duyệt.**

**1 file lõi** `src/core/rig/motion-draft.ts`
- `posePoints`: vị trí khớp ở mỗi frame. Lấy khớp nghỉ từ `rig.json`, không có thì từ mannequin (`buildMannequin`).
- `checkMotion`:
  - **Lỗi:** vượt giới hạn quá 10°; quay quá 180° giữa hai key; `bob` quá ±25% chiều cao.
  - **Cảnh báo:** chân lún; cả hai chân rời đất quá 4 frame; chân trượt; `loop` không khép.
- `renderPoseSheet`: dải hình nộm cho từng frame.

**Dữ liệu**
- `template.json` thêm `limits`:

  | Khớp | Giới hạn |
  |---|---|
  | gối | [-5, 150] |
  | khuỷu | [-150, 5] |
  | đầu | ±45 |
  | thân | ±90 |
  | chân trên | [-120, 90] |
  | tay trên | [-230, 130] |

- Schema thêm `limits?` và `generated?`.

**Test**
- `test/rig-motion-draft.test.ts`: dáng nghỉ, chiều quay, các lỗi và cảnh báo; **6 mẫu thư viện không có lỗi nào**.
- Test tool với fake runner: ghi file; có lỗi thì không ghi; không ghi đè motion làm tay; `example`; `rig_animate` dùng được motion vừa ghi.

## Bước 2: Thiết kế Figma (cổng duyệt)

Thêm section **"7 · Rig & Blender (v2)"** dưới section 6, và bản **"Light · 7 · …"** bên phải.
- Theo quy ước của file: biến màu trong collection "Launcher tokens"; bản Light là bản sao bật mode Light, đổi hero Day, ThemeToggle=Light.
- Dùng lại component sẵn có: TitleBar, AppRail, SubTabs, LaunchButton, ConnectionsPanel, Row/Check, Toast/Progress, StatusPill, Chip.
- Trước khi vẽ, đọc skill Figma (`get_figma_skill`). Vẽ bằng `use_figma`, kiểm tra bằng `get_screenshot`.

**Component mới** (thêm vào section Components và "Light · Token & component")
- `ToolLogo/Blender`: icon pixel tự vẽ cùng phong cách các icon khác, **không dùng logo Blender chính thức**.
- `Icon/bone`, `Icon/more` (⋯).
- `RigBadge`: "Rig · 6 chuyển động".
- `AnimPlayer`: nền ô cờ, phóng 4×, nút chạy/dừng, tốc độ 0.5×/1×/2×, số frame.
- `AnimRow`: ảnh nhỏ đang chạy, tên, "8 frame · 12 fps · lặp", chip nguồn "Thư viện" / "AI · ‹prompt›" / "Sửa trong Blender".
- `ContextMenu`: cùng kiểu `.launch-menu`. Có mục bị tắt kèm ghi chú "Chưa cài" và đường kẻ ngăn nhóm.

**Màn hình**

1. **App v2 / Blender** (Tổng quan)
   - Hero pixel riêng: nhân vật hình nộm có xương. Tiêu đề kiểu "Dựng xương một lần, Claude vẽ mọi frame".
   - Nút **Mở Blender** cùng menu ▾.
   - 3 thẻ:
     - Phiên bản: "Blender 4.5 LTS · cần ≥ 4.2".
     - Rig: "3 rig · 14 chuyển động".
     - Lần render gần nhất: "2 phút trước · 0 lỗ viền".
2. **App v2 / Blender (menu Mở ▾)**: Mở rig…, Mở Blender trống, Mở thư mục cài đặt.
3. **App v2 / Blender · Chưa cài**: thẻ "Cách cài" với hai cách: winget, hoặc chọn `blender.exe` có sẵn.
4. **App v2 / Blender · Health**: Đã cài và chạy được; Phiên bản ≥ 4.2; Render thử (thủ công).
5. **App v2 / Blender · Cài đặt**: đường dẫn `BLENDER_PATH`, thời gian chờ render.
6. **App v2 / Dự án · chi tiết · rig**
   - Thẻ art có rig mang `RigBadge`; thẻ chạy chuyển động khi rê chuột.
   - Một trạng thái đang mở menu chuột phải trên thẻ, với các mục: Mở bằng Aseprite, Mở bằng Blender, Hiện trong thư mục.
   - Thẻ có nút ⋯ để người dùng bàn phím hay chuột cảm ứng cũng mở được menu.
7. **App v2 / Art · chi tiết** (trang mới)
   - Đường dẫn "← Game dungeon". Tên art, chip "64×64 · humanoid-side".
   - `AnimPlayer` lớn bên trái. Danh sách `AnimRow` bên phải; bấm một dòng thì player chạy chuyển động đó.
   - Nút: **Mở bằng Aseprite**, **Mở bằng Blender** ▾.
   - Pill trạng thái "Đang mở trong Blender · tự render khi lưu".
   - Thẻ "Lần render gần nhất": số frame, lỗ viền, cảnh báo.
8. **App v2 / Art · chi tiết (menu chuột phải trên chuyển động)**: Mở bằng Blender (chọn sẵn chuyển động này), Mở bằng Aseprite (sprite, nhảy tới tag), Sao chép tên.
9. **Toast**: "Blender vừa lưu rig · đang render…", sau đó "Xong · v000015 · 6 chuyển động".
10. **App v2 / Thư viện tích hợp và Cài đặt**: thêm thẻ Blender cạnh Aseprite.
11. **Ghi chú hành vi**:
    - art không có rig thì mục Blender bị tắt, kèm lý do;
    - công cụ chưa cài thì mục bị tắt, bấm vào sang trang công cụ đó;
    - khi đang render thì nút mở vẫn dùng được;
    - đang mở trong Blender thì Claude không sửa được `rig.blend`.

**Bàn giao:** gửi link các frame mới để chủ dự án duyệt. Sửa theo góp ý rồi mới sang Bước 4.

## Bước 3: Lõi Squarel cho Launcher (PR 2)

### 3a. Ảnh xem trước chuyển động cho Launcher

Launcher không giải mã được doc (codec nằm trong `src/core/codec.ts`), nên Squarel ghi sẵn file xem trước.

- `Store` (`src/store/store.ts`) thêm `writePreview(slug, doc)`, gọi trong hook `onCommit` ngay sau `writeThumb`, và chỉ khi có hơn 1 frame:
  - `preview.png`: dải ngang các frame, cạnh dài mỗi frame ≤ 128 px, tổng ≤ 1 MB. Vượt giới hạn thì thu nhỏ hoặc cắt bớt frame và ghi `truncated`.
  - `preview.json`: `{ head, frameW, frameH, frames: [{ x, durationMs }], tags: [{ name, from, to }], rig?: { parts } }`.
- Lỗi khi ghi xem trước không làm hỏng commit, giống `thumb.png`.
- Thêm `preview.png` và `preview.json` vào `ART_GITIGNORE` (`src/store/workspace.ts`).
- **Bù cho art cũ:** khi bridge khởi động, quét các art có hơn 1 frame mà `preview.json` thiếu hoặc khác `head`, rồi ghi lại.

### 3b. Tool `rig_open` (MCP, gọi được qua bridge)

**Đầu vào:** `{ art, animation? }`.
- Art sprites thì đi theo `meta.rig.parts` về art bộ phận.
- Art không có `rig.json` thì báo `INVALID` "Art này chưa có rig".

**Hoạt động:**
- Dùng `findBlender`. Mở **cửa sổ Blender**, tách tiến trình, theo cách `launchAseprite` trong `src/bridge/aseprite-cli.ts`:

  `blender <rig.blend> --python integrations/blender/squarel_rig/open.py -- <animation>`
- `open.py` (mới):
  - đặt action đang chọn của armature;
  - đặt khoảng frame;
  - chuyển viewport sang góc nhìn camera.
- Ghi `rig/.blender-open.json` `{ pid, at }`. Nếu đã có mà pid còn sống thì không mở thêm, chỉ báo "đang mở".

**Chặn ghi khi đang mở:** trong `runRigJob`, khi `save: true` mà `.blender-open.json` có pid còn sống thì báo `ToolError('BUSY', 'rig.blend đang mở trong Blender: lưu và đóng Blender rồi thử lại')`.
- Job chỉ render vẫn chạy bình thường.
- Đây là phản mục tiêu trong spec: "Không ghi đè `rig.blend` khi Blender đang mở file đó."

**Gitignore:**
- thêm `*/rig/*.blend1` (Blender tạo bản sao lưu khi lưu);
- thêm `*/rig/.blender-open.json`;
- thêm `*/rig/.last-write.json`.

### 3c. Tự render lại khi Blender lưu

- Bridge thêm watcher cho `squarel_art/*/rig/rig.blend`. Blender lưu bằng cách ghi file tạm rồi đổi tên, nên phải bắt cả sự kiện `add` lẫn `change`.
- Chờ yên 1 giây (debounce), mỗi rig một hàng đợi.
- **Bỏ qua lần ghi của chính Squarel:** sau mỗi lần đổi tên, `runRigJob` ghi `rig/.last-write.json` `{ mtimeMs, size }`. Watcher thấy khớp thì bỏ qua. Cần làm vậy vì MCP và bridge là hai tiến trình khác nhau.
- **Khi kích hoạt:**
  1. Chạy `withRigLock`. Đây là khoá dạng file, nên giữ được giữa hai tiến trình.
  2. `syncSpec`: action sửa tay được đánh `edited`.
  3. Render chỉ đọc (`save: false`) rồi `renderAndCommit`. Version sprite mới có source `blender`, nhãn "Blender: lưu rig".
- Kết quả gửi qua `status` hoặc sự kiện bridge, để Launcher hiện toast. Cụ thể: thêm message `rig.rendered { ref, versionId, report }` (lấy theo spec §6.10), Launcher nghe qua supervisor.

### 3d. Script và kiểm tra

- `pnpm blender:check`: in phiên bản; lỗi nếu < 4.2 hoặc chạy nền thất bại.
- `pnpm blender:test`: render thử với knight mẫu.
- Launcher dùng hai script này làm check `run`.
- `findBlender` thêm đường dẫn Steam (`steamapps\common\Blender\blender.exe`), để khớp với manifest.

### Test PR 2

- Store ghi `preview.*` khi có nhiều frame, không ghi khi 1 frame.
- Bù preview khi bridge khởi động.
- `rig_open`:
  - spawn và ghi marker; gọi lần hai thì không mở thêm;
  - art không rig thì lỗi;
  - art sprites thì về art bộ phận.
- `runRigJob(save)` bị chặn khi pid còn sống, chạy được khi pid đã chết.
- Watcher:
  - đổi `rig.blend` thì có version sprite mới;
  - lần ghi của chính Squarel thì bỏ qua;
  - action sửa tay thì `edited: true`.
- Dùng `spawnDetached` giả và fake runner sẵn có. Có thêm 1 test e2e với Blender thật trong `test/rig-blender.test.ts`.

## Bước 4: Launcher (PR 3)

### 4a. Tab Blender (manifest schema 1, chưa có add-on)

**`integrations/blender/integration.json` + `icon.png`** (lấy từ `ToolLogo/Blender`):
- `detect`:
  - `env: BLENDER_PATH`;
  - `candidates`: `%ProgramFiles%\Blender Foundation\Blender *\blender.exe` và đường dẫn Steam;
  - `version: { args: ["--version"], pattern: "Blender (\\S+)" }`.
- `install`:
  - `run` `winget install -e --id BlenderFoundation.Blender` trong cửa sổ hiện;
  - hoặc `pickFile` với `setEnv: BLENDER_PATH`.
- `launch`:
  - `open` `{exe}` (mặc định);
  - `open-rig` `{ pickProject, bridgeTool: rig_open }`;
  - `folder` (reveal).
- `checks`:
  - `installed` (`detect`);
  - `version` (`run: pnpm blender:check`);
  - `render` (`run: pnpm blender:test`, `manual`).
- **Không có** `extension` và `bridge`. Add-on và trạng thái "đã kết nối" để sang M2. Nhờ vậy giữ được `schema: 1`, launcher cũ không báo "không tương thích".

**`registry.ts` `detectIntegration`:**
- hỗ trợ `*` trong một đoạn thư mục;
- liệt kê thư mục khớp, chọn phiên bản mới nhất theo tên;
- vẫn qua `rejectPath` và `realpath`.

**Đường dẫn Blender:**
- `ENV_KEYS` (`shared/ipc.ts`) thêm `BLENDER_PATH`.
- `envValueError` chấp nhận đường dẫn từ hộp thoại chọn file.
- `pages/Settings.tsx` thêm thẻ Blender cạnh thẻ Aseprite.

**`ProjectPicker`** (`pages/Integration.tsx`): khi action là `rig_open` thì chỉ hiện art có rig. Thông tin rig lấy từ 4b.

**Giao diện:** `tokens.css` thêm `--accent-blender`. Hero của tab lấy từ thiết kế Figma, có xử lý giống đoạn hero Aseprite.

### 4b. Dữ liệu art: rig và xem trước

`main/workspaces.ts`:
- `ArtView` thêm:
  - `anim?: { tags: string[]; frames: number }`;
  - `rig?: { role: 'parts' | 'sprites'; partner: string; animations: number; openInBlender: boolean }`.
- Rig đọc từ `rig/rig.json` (art bộ phận) hoặc từ `preview.json`.`rig` (art sprites).
- `openInBlender` đọc từ `.blender-open.json`, pid còn sống (`process.kill(pid, 0)` qua `Deps`).

**Kênh IPC mới:**
- `arts:preview { ref }` trả về `{ png: dataURL, frameW, frameH, frames, tags }`. Đọc `preview.*`, có kiểm tra `realpath`, giới hạn 1 MB.
- `arts:openWith { ref, app: 'aseprite' | 'blender' | 'folder', animation? }`:
  - Aseprite: `bridgeTool('open_in_editor', {}, ref)`.
  - Blender: `bridgeTool('rig_open', { animation }, ref)`.
  - Thư mục: `showItemInFolder`.
  - `ref` phải nằm trong `artRefs()`. App chưa được dò thấy thì báo lỗi.
- `EVENTS` thêm `rig:rendered`, từ supervisor của bridge, để Launcher hiện toast và tải lại xem trước.

### 4c. Trang chi tiết art

- `renderer/nav.ts` thêm `Page` `{ art: ref, from: workspaceId }`. `ProjectDetail` và `Home` "Art gần đây": bấm thẻ thì mở trang này.
- `pages/ArtDetail.tsx` (mới):
  - `AnimPlayer` vẽ bằng canvas, `image-rendering: pixelated`, theo `durationMs` từng frame; có chạy/dừng và tốc độ.
  - Danh sách `AnimRow` từ `tags`. Nguồn lấy từ `rig.json` `animations[].motion/edited` và `rig/motions/*.json` `generated.prompt`.
  - Nút mở, pill "Đang mở trong Blender", thẻ render gần nhất.
- Thẻ art trong lưới: rê chuột thì chạy `preview`. Tôn trọng `prefers-reduced-motion`: khi đó không tự chạy.

### 4d. Menu chuột phải

- `components/ContextMenu.tsx` dùng lại cách điều khiển bàn phím và đóng menu của `LaunchButton`.
- Mở bằng `onContextMenu`, phím Menu, Shift+F10, hoặc nút ⋯.
- Mục trong menu:
  - **Mở bằng Aseprite**: tắt nếu chưa dò thấy Aseprite, kèm "Chưa cài"; bấm thì sang trang Aseprite.
  - **Mở bằng Blender**: tắt nếu chưa có Blender hoặc art không có rig.
  - **Hiện trong thư mục**.
  - Trên dòng chuyển động có thêm "Sao chép tên".
- Trạng thái đã cài lấy từ `components:list`, theo `status` của integration `aseprite` và `blender`.

### Test PR 3

**Vitest:**
- `*` trong candidates chọn đúng bản mới nhất, và bị `rejectPath` chặn khi cần;
- `BLENDER_PATH` qua `env:set`;
- `arts:preview` (giới hạn kích thước, `realpath`);
- `arts:openWith`: ref lạ bị từ chối; gọi đúng bridgeTool với `animation`;
- `ArtView.rig` cho art bộ phận và art sprites.

**Playwright e2e** (fixture giả mới `test/fixtures/rig-project/`):
- tab Blender hiện từ manifest;
- menu chuột phải trên thẻ art: mục bị tắt khi chưa cài;
- mở trang chi tiết, player chạy, bấm dòng chuyển động;
- toast `rig:rendered`.

## Bước 5: Tài liệu và chạy thật

**Tài liệu:**
- `docs/blender.md`: mở rig trong Blender, tự render khi lưu, `.blend1`, chuyển động AI.
- `launcher/README` hoặc `docs/launcher*.md`.
- `CHANGELOG.md`.
- Mục Blender trong README (5 ngôn ngữ).
- Chạy lại `docs/tools.md`.

**Chạy thật trên máy có Blender ≥ 4.2:**
1. Launcher dò thấy Blender; tab Blender đủ 4 sub-tab.
2. Claude dùng `rig_motion_write` làm "vẫy tay chào" (≤ 3 vòng sửa), rồi `rig_animate`.
3. Launcher: Dự án, trang chi tiết art; thấy "vẫy tay chào" đang chạy, chip "AI · vẫy tay chào".
4. Chuột phải lên chuyển động, chọn Mở bằng Blender: Blender mở đúng action.
5. Sửa một dáng, Ctrl+S. Trong ≤ 10 giây có toast, version sprite mới, xem trước đổi, chuyển động hiện "Sửa trong Blender".
6. Trong lúc Blender đang mở, Claude gọi `rig_animate`: bị từ chối, `rig.blend` không đổi.
7. Chuột phải lên art, chọn Mở bằng Aseprite: sprite mở với đủ tag.

## Quyết định mình tự đưa ra (bạn kiểm tra giúp)

- **Icon Blender là pixel tự vẽ,** không dùng logo chính thức.
- **Tab Blender giữ manifest `schema: 1`,** chưa có add-on. Schema 2 sang M2.
- **Biết Blender đang mở file nhờ marker pid** do `rig_open` ghi. Nếu bạn tự mở `rig.blend` bằng File > Open thì Squarel không biết, và việc chặn ghi không có tác dụng. Điều này sẽ ghi rõ trong `docs/blender.md`; add-on M2 sẽ xử lý.
- **Xem trước do Squarel ghi sẵn** (`preview.png`/`.json`), không cho Launcher tự giải mã doc.
- **Mục chưa cài hiện nhưng bị tắt** (không ẩn), để người dùng biết có tính năng này.
- **Mở bằng Aseprite từ một chuyển động:** mở art sprites và nhảy tới tag nếu extension hỗ trợ; nếu không, chỉ mở art.
