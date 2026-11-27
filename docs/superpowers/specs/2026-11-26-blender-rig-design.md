# Blender rig: hoạt hình pixel mượt từ bản phác (thiết kế)

Ngày: 2026-11-26, cập nhật 2026-11-27. Trạng thái: **thiết kế, đã trả lời hết câu hỏi mở**. Liên quan: [architecture.md](../../architecture.md) §9 (tích hợp Aseprite), [integrations.md](../../integrations.md) (manifest launcher), [pixel-pipeline.md](../../pixel-pipeline.md).

## 1. Mục đích

Người làm game cần sprite **chuyển động mượt khi đưa vào game**: khớp nối liền, không rung, nhịp động tác có lấy đà và dừng dứt khoát. Vẽ tay từng frame thì rất tốn công, và sửa một chi tiết (đổi giáp, đổi vũ khí) là phải vẽ lại cả bộ.

Dead Cells giải bài này bằng 3D: dựng nhân vật và xương đơn giản, đặt keyframe như hoạt hình 2D, render mỗi frame ở cỡ nhỏ, tắt khử răng cưa ([Thomas Vasseur, Game Developer 2018](https://www.gamedeveloper.com/production/art-design-deep-dive-using-a-3d-pipeline-for-2d-animation-in-i-dead-cells-i-); [80.lv](https://80.lv/articles/case-study-dead-cells-character-art-pipeline)). Họ dùng 3ds Max và một tool tự viết. Họ chấp nhận pixel nhấp nháy và không sửa tay.

Squarel làm điều tương tự với **Blender** (miễn phí) và giữ nguyên tranh pixel của người dùng:

1. Người dùng mô tả nhân vật. AI (hoặc người dùng) có bản phác pixel, **mỗi bộ phận một layer**.
2. Squarel dựng một **con rối** từ các layer đó trong Blender, gắn vào **rig mẫu**, áp chuyển động từ **thư viện chuyển động**.
3. Blender render, Squarel hậu kỳ thành pixel sạch (viền liền, khoá palette) và ghi vào một art có nhiều frame.
4. Dev xuất sprite sheet kèm JSON: tag, thời lượng frame, điểm neo, vị trí tay cầm vũ khí, hitbox.
5. Người dùng **mở rig trong Blender để tự sửa** (dáng, nhịp, thêm động tác), lưu lại là Squarel render lại. Giống cách Aseprite đang đồng bộ với Squarel.

## 2. Mục tiêu, không làm, không được phép

**Mục tiêu**
- Sprite cuối giữ đúng nét vẽ và palette của bản phác. 3D chỉ làm "bộ xương" cho chuyển động.
- Đường viền luôn liền ở mọi góc xoay (spike: 0 chỗ hở). Gốc nhân vật đi theo pixel nguyên. Canvas và điểm neo giữ nguyên qua mọi frame.
- Người dùng chỉ cần mô tả: Claude chọn rig mẫu và chuyển động trong thư viện bằng một spec JSON ngắn. Không có ảnh nào bắt buộc phải xem.
- Người dùng sửa tự do trong Blender, và sửa phần bộ phận trong Aseprite. Mọi thay đổi chảy về sprite.
- Miễn phí, chạy offline. Blender là phần mềm duy nhất phải cài thêm.
- Launcher quản lý Blender như Aseprite: dò, cài add-on, mở, kiểm tra.

**Không làm (lần này)**
- AI dựng mô hình 3D từ ảnh, tự gắn rig (Tripo, Meshy). Làm sau, dưới dạng provider.
- AI tạo chuyển động từ mô tả (NVIDIA Kimodo...). Chuyển động dạng motion capture không có nhịp dứt khoát của game 2D. Có thể thêm sau như nguồn gợi ý.
- Nhân vật nhìn từ trên xuống 4 hoặc 8 hướng. Rig mẫu thú bốn chân và quái có hình dạng lạ (sau).
- Normal map cho chiếu sáng 2D, frame vệt mờ (smear), bộ lọc chống rung vùng tô: lộ trình M5.
- Đồng bộ theo từng nét như Aseprite. Blender đồng bộ **theo lần lưu** (Ctrl+S).

**Không được phép (anti-goal)**
- Không ghi đè tranh của người dùng. Lớp `render` của sprite do pipeline sở hữu. Mọi lớp khác (sửa tay trong Aseprite) không bao giờ bị render ghi đè.
- Không ghi đè `rig.blend` khi Blender đang mở file đó.
- Không để Claude điều khiển Blender từng bước (đọc scene, chụp màn hình): quá tốn token.
- Không gọi dịch vụ trả phí trong luồng này.
- Không làm hỏng lịch sử: mỗi lần render là một version mới, mỗi lần đổi rig giữ lại bản `rig.blend` cũ.

## 3. Ràng buộc

- **Blender ≥ 4.2 LTS**, Windows trước. Spike chạy trên Blender 5.3, engine `BLENDER_EEVEE`. Trên 4.2–4.5 engine tên `BLENDER_EEVEE_NEXT`.
- **Giấy phép.** Theo Blender, script và add-on dùng Blender Python API phải tương thích GPL. Ngày 2026-11-27 chủ dự án đã chuyển **cả repo sang GPL-3.0-or-later**, nên code Python phía Blender nằm chung repo, cùng giấy phép, không cần tách riêng. Add-on khai báo `license = ["SPDX:GPL-3.0-or-later"]` trong `blender_manifest.toml`. Phía Python vẫn giữ mỏng (toán học và hậu kỳ nằm phía Node), để dễ test không cần Blender.
- `PixelDoc` tối đa 256×256. `src/core` thuần tính toán (không `fs`), đã được kiểm bằng `dependency-cruiser`.
- Lịch sử chỉ thêm, không sửa. AI chỉ thêm, không ghi đè.
- Mỗi lệnh Blender headless tốn khoảng 2–8 giây khởi động. Spike đo được: render 54 ảnh mất khoảng 4 giây.

## 4. Các hướng đã cân nhắc

| Hướng | Cách làm | Được | Mất | Kết luận |
|---|---|---|---|---|
| **A. Con rối từ bản phác** | Mỗi layer bộ phận thành một tấm phẳng dán tranh pixel trong Blender, gắn vào rig mẫu, chuyển động lấy từ thư viện đặt key tay | Giữ đúng tranh, miễn phí, offline, tất định, dùng lại rig và chuyển động | Chủ yếu nhìn ngang, chỉ cho dạng có rig mẫu, cần bản phác tách layer | **Chọn** |
| B. AI ảnh → 3D → auto-rig | Tripo hoặc Meshy dựng mesh, tự gắn rig, gắn chuyển động có sẵn | Có khối thật, xoay nhiều hướng | Lệch bản phác (sprite 32–64 px quá ít thông tin), tốn tiền mỗi nhân vật, phụ thuộc dịch vụ | Để sau, làm provider |
| C. AI tạo chuyển động | Kimodo (mã nguồn mở, tháng 3/2026) sinh chuyển động từ mô tả | Không cần thư viện | Chuyển động kiểu motion capture, chỉ dạng người, cần GPU | Để sau, làm nguồn gợi ý |
| D. Claude lái Blender trực tiếp | Blender MCP: Claude đọc scene, viết Python từng bước | Linh hoạt | Rất tốn token, dễ hỏng, khó lặp lại | Loại |

Cách render trong hướng A (đo ở spike, §5):

| | Render thẳng (A) | Qua Squarel (B) |
|---|---|---|
| Cách làm | Tranh bộ phận giữ nguyên viền, render 1×, lấy một điểm ở tâm mỗi pixel | Bỏ viền ngoài, render 8× hai lượt (màu + mã bộ phận), mỗi pixel lấy màu chiếm đa số trong ô 8×8, rồi vẽ lại viền 1 px theo độ sâu bộ phận |
| Viền khi bộ phận xoay | Đứt hoặc dày gấp đôi | Luôn liền |
| Kết luận | Loại | **Chọn** |

## 5. Kết quả spike (2026-11-26)

Spike là bản chạy thử, không phải code sản phẩm. Hai script được giữ ở [2026-11-26-blender-spike/](2026-11-26-blender-spike/) để tham khảo: `knight_rig.py` (tranh hiệp sĩ dạng chữ, dáng chạy và chém) và `post.mjs` (hậu kỳ, số đo, GIF). M1 có thể dùng tranh và dáng đó làm dữ liệu test. Nội dung spike:
- Hiệp sĩ 64×64, 11 bộ phận.
- Khớp là các empty xoay trong mặt phẳng hình.
- Hai chuyển động đặt key tay: chạy 8 frame, chém 10 frame.
- Blender 5.3 chạy headless.
- Hậu kỳ viết bằng Node.

![So sánh A (trái) và B (phải)](../../images/blender-spike-compare.gif)

| Số đo | Chạy: A → B | Chém: A → B |
|---|---|---|
| Pixel mép ngoài không có viền | 91 → **0** | 110 → **0** |
| Pixel nhấp nháy (đổi rồi đổi lại giữa 3 frame liền nhau) | 895 → 888 | 621 → 613 |
| Pixel lẻ loi | 96 → 98 | 119 → 111 |

Những gì học được:
- Cách B giải quyết hẳn viền đứt. **Vùng tô bên trong vẫn rung như cách A.** Đây là việc cho M5 (bộ lọc giữa các frame), đo bằng cột "nhấp nháy".
- Thiết lập render cho pixel:
  - Camera orthographic, 1 đơn vị = 1 pixel.
  - EEVEE với 1 sample, `filter_size = 0`, `dither_intensity = 0`.
  - View transform `Standard`: AgX mặc định làm lệch màu.
  - Nền trong suốt, texture `Closest`, vật liệu emission.
  - Khớp đặt ở góc pixel nguyên. Độ nhún của gốc nhân vật chỉ đặt key ở số pixel nguyên.
- Lần đầu spike đặt nhầm nhát chém thành vung tay vòng ra sau như cối xay. **Chất lượng nằm ở thư viện chuyển động**: người animate phải soạn và duyệt nó. AI không tự nghĩ góc khớp cho từng nhân vật.
- Khi giơ tay qua đầu, tay lẫn vào mũ vì cùng màu giáp. Squarel nên cảnh báo.
- Nhát chém nhảy khoảng 80° trong một frame 50 ms. Game vẽ tay thường thêm frame vệt mờ ở đây (M5).
- Lấy được miễn phí từ rig: toạ độ chuôi và mũi kiếm từng frame, điểm neo ở chân.

## 6. Thiết kế

### 6.1 Toàn cảnh

```mermaid
flowchart LR
  U([Người dùng]) -->|mô tả| CC[Claude Code]
  U -->|sửa bộ phận| ASE[Aseprite]
  U -->|sửa dáng, nhịp| BL[Blender + add-on Squarel]
  CC -->|rig_* tools| TOOLS[src/tools/rig]
  ASE <-->|bridge| BR[squarel-bridge]
  BL <-->|bridge, client 'blender'| BR
  BR --> TOOLS
  TOOLS --> JOB[src/rig: chạy Blender headless]
  JOB -->|job.json| PY[integrations/blender/squarel_rig]
  PY -->|rig.blend + ảnh render| JOB
  TOOLS --> POST[src/core/rig: hậu kỳ pixel]
  TOOLS --> STORE[src/store]
  STORE --> PARTS[(art bộ phận)]
  STORE --> SPR[(art sprite)]
```

Ba thứ trên đĩa:

| Thứ | Là gì | Ai sửa |
|---|---|---|
| **Art bộ phận** (ví dụ `knight`) | Art thường, 1 frame, nhân vật ở dáng đứng, **mỗi bộ phận một layer** đặt tên theo rig mẫu | Claude, người dùng trong Aseprite |
| **Rig** (`knight/rig/`) | `rig.json` (spec) + `rig.blend` (con rối, xương, các action) | Claude (qua tool), người dùng trong Blender |
| **Art sprite** (ví dụ `knight-sprites`) | Art nhiều frame, tag theo từng chuyển động. Lớp `render` do pipeline ghi, các lớp khác của người dùng | Pipeline (lớp `render`), người dùng (lớp khác) |

### 6.2 Trên đĩa

```
<dự án>/squarel_art/
  knight/                         art bộ phận (bố cục art như cũ)
    rig/
      rig.json                    spec, xem 6.5
      rig.blend                   do Squarel dựng; người dùng sửa được
      history/rig-<ts>.blend      bản cũ, giữ 20 bản gần nhất
      renders/<job>/              ảnh render tạm (A/B passes, result.json); xoá sau khi commit
      motions/*.json              chuyển động riêng của dự án (lưu từ Blender)
  knight-sprites/                 art sprite (bố cục art như cũ)
```

- **Gợi ý của mình:** git theo dõi `rig.json`, `rig.blend` và `rig/motions/`; bỏ qua `history/` và `renders/`. `.gitignore` của `squarel_art/` thêm hai mục này.
- Đường dẫn được kiểm tra vẫn nằm trong `squarel_art/` như mọi đường dẫn art khác.

### 6.3 Rig mẫu

Dữ liệu ở `assets/rig/templates/<id>/template.json`. Bản đầu có `humanoid-side`: dạng người nhìn ngang, mặt hướng phải.

```jsonc
{
  "schema": 1, "id": "humanoid-side", "name": "Người, nhìn ngang",
  "parts": [
    // id = tên layer bắt buộc trong art bộ phận; parent = bộ phận cha; joint = vị trí khớp trên khung bao bộ phận
    { "id": "torso", "parent": null, "joint": "hip", "order": 7 },
    { "id": "head", "parent": "torso", "joint": "neck", "order": 8 },
    { "id": "arm_f_upper", "parent": "torso", "joint": "top", "order": 11 },
    { "id": "arm_f_lower", "parent": "arm_f_upper", "joint": "top", "order": 10 },
    { "id": "weapon", "parent": "arm_f_lower", "joint": "grip", "order": 9, "optional": true },
    { "id": "arm_b_upper", "parent": "torso", "joint": "top", "order": 2, "farSideOf": "arm_f_upper" },
    { "id": "arm_b_lower", "parent": "arm_b_upper", "joint": "top", "order": 1, "farSideOf": "arm_f_lower" },
    // parent null = gắn vào gốc (hông), nên thân nghiêng không kéo chân theo
    { "id": "leg_f_upper", "parent": null, "joint": "top", "order": 6 },
    { "id": "leg_f_lower", "parent": "leg_f_upper", "joint": "top", "order": 5 },
    { "id": "leg_b_upper", "parent": null, "joint": "top", "order": 4, "farSideOf": "leg_f_upper" },
    { "id": "leg_b_lower", "parent": "leg_b_upper", "joint": "top", "order": 3, "farSideOf": "leg_f_lower" }
  ],
  "sockets": { "grip": "arm_f_lower:bottom", "tip": "weapon:top" },
  "mannequin": { "heights": [32, 48, 64] }
}
```

- `order`: thứ tự vẽ, lớn hơn là gần camera hơn. Tranh có thể đổi thứ tự theo từng chuyển động (ví dụ tay đổi bên khi đi): xem 6.4.
- `farSideOf`: bộ phận phía xa có thể bỏ trống. Khi đó Squarel chép bộ phận gần và làm tối từng màu:
  - Mỗi màu đổi sang màu tối hơn gần nhất **đã có trong palette**: L trong OKLab thấp hơn ít nhất 0,06, sắc độ gần giống.
  - Không có màu nào như vậy, và palette còn chỗ (dưới giới hạn số màu của art), thì thêm màu mới có L thấp hơn 0,1. Kết quả của tool nêu rõ màu đã thêm.
  - Palette đã đầy thì giữ nguyên màu và cảnh báo.
- Bộ phận tuỳ chọn (`weapon`, sau này `cape`, `shield`): có layer thì gắn, không có thì bỏ qua.
- Vị trí khớp tự tính từ khung bao của layer theo `joint` (`top`: giữa cạnh trên; `hip`, `neck`, `grip`: theo tỉ lệ định trong mẫu). Có thể sửa trong `rig.json` hoặc kéo xương trong Blender.
- **Mannequin:** mỗi chiều cao có sẵn một art bộ phận màu xám. `rig_create` dùng nó khi chưa có bản phác. Vùng da, giáp, vải là các chỉ số palette riêng, nên `recolor` đổi nhanh theo mô tả.

### 6.4 Thư viện chuyển động

Mỗi chuyển động là một file JSON ở `assets/rig/motions/<template>/<id>.json`, cộng thêm `rig/motions/` của dự án.

```jsonc
{
  "schema": 1, "id": "run", "template": "humanoid-side",
  "name": "Chạy", "description": "Chạy tại chỗ, 8 frame, tay vung ngược chân",
  "loop": true, "fps": 12,
  "params": { "speed": [0.5, 2], "amplitude": [0.5, 1.5] },
  // độ, chiều kim đồng hồ trên màn hình; mỗi key là một dáng
  "keys": [
    { "f": 0, "rot": { "torso": 10, "head": -6, "leg_f_upper": -40, "leg_f_lower": 15, "...": 0 }, "bob": 0 },
    { "f": 2, "rot": { "...": 0 }, "bob": -1 }
  ],
  "order": [{ "f": 0, "swap": [["arm_f_upper", "arm_b_upper"]] }],
  "events": [{ "f": 0, "name": "footstep" }],
  "rootMotion": { "dx": 3 }
}
```

- **Góc tính bằng độ, quay trong mặt phẳng hình.** Đây là định dạng của Squarel, không phụ thuộc Blender. Phía Node (`src/core/rig/motion.ts`, thuần) áp `speed` và `amplitude` rồi đưa danh sách key cuối cùng cho Blender. Script Python chỉ việc đặt key.
- **Thời lượng frame:** lấy mẫu action theo `fps` của chuyển động. Các frame liên tiếp giống hệt nhau được gộp thành một frame có thời lượng cộng dồn. Animator tạo nhịp dừng bằng cách giữ key trong Blender, Squarel tự ra thời lượng không đều.
- `bob` và vị trí gốc chỉ nhận số pixel nguyên, với nội suy constant.
- `rootMotion`: nhân vật đứng tại chỗ trong canvas. Quãng tiến mỗi frame được xuất trong JSON cho dev.
- **Bản đầu (M1) có 6 chuyển động:** `idle`, `walk`, `run`, `jump` (lên + rơi), `attack-slash`, `hurt`.
- **Claude soạn, chủ dự án duyệt** (quyết 2026-11-27). Mỗi chuyển động đi qua vòng duyệt:
  1. Claude soạn bản nháp theo kiểu dáng-tới-dáng: key dáng chính trước, frame trung gian sau. Mỗi key ghi chú ý đồ ("lấy đà", "chạm đất").
  2. `pnpm rig:preview <motion>` render hiệp sĩ mẫu, xuất GIF phóng 4× và ảnh ghép frame.
  3. Chủ dự án xem rồi chọn một trong hai cách:
     - nhận xét bằng lời, Claude sửa số;
     - tự mở `rig.blend` của bản xem trước trong Blender, sửa action, rồi `pnpm rig:export-motion` ghi ngược ra JSON.
  4. Duyệt xong thì motion ghi `"reviewed": "2026-…"`. Motion chưa duyệt không xuất hiện trong `rig_motions`.

### 6.5 `rig.json`

```jsonc
{
  "schema": 1, "template": "humanoid-side",
  "parts": "knight",                        // art bộ phận
  "sprites": "knight-sprites",              // art sprite
  "canvas": 64,                             // tự tính từ tầm với (tay + vũ khí), làm tròn lên bội số 8, tối đa 256
  "pivot": [32, 60],                        // chân, toạ độ pixel trong canvas
  "joints": { "neck": [24, 10], "...": [0, 0] },   // tự tính, sửa được
  "animations": [
    { "name": "run", "motion": "run", "speed": 1, "amplitude": 1 },
    { "name": "attack", "motion": "attack-slash", "speed": 1.2 }
  ],
  "partsVersion": "v000012",                // version art bộ phận đã dựng vào rig.blend
  "blendHash": "sha256:…"                   // hash rig.blend lúc render gần nhất
}
```

- Claude chỉ sửa `animations` (qua tool). Phần còn lại do Squarel quản lý.

**`rig.blend` là nguồn sự thật sau lần dựng đầu.** `rig.json` ghi lại ý định của Claude và dữ liệu đồng bộ. Quy tắc:
1. **Đọc ngược mỗi lần render.** Job render vốn đã mở `rig.blend`, nên tiện đọc ngược luôn, rồi ghi đè các mục tương ứng trong `rig.json`:
   - vị trí khớp (đầu xương);
   - danh sách action: mọi action không bắt đầu bằng `_` là một chuyển động của sprite, kể cả action người dùng tự tạo hay đổi tên trong Blender;
   - `fps` từng action.
   Khi khớp trong `rig.json` lệch với `rig.blend`, **Blender thắng**.
2. **Đánh dấu action đã sửa tay.** Action có key khác với bản Squarel đặt ra lần trước (so bằng hash các key) được đánh dấu `"edited": true`. Claude đổi `speed` hay `amplitude` của action đó thì tool báo sẽ ghi đè phần sửa tay, và cần `overwrite: true`.
3. **Art bộ phận đổi cấu trúc thì vá tại chỗ, không dựng lại:**
   - Thêm layer bộ phận: thêm xương ở khớp tự tính, cùng tấm phẳng. Xương mới chưa có key, đứng yên theo xương cha.
   - Xoá layer: xoá tấm phẳng. Giữ xương cùng key để không làm hỏng chuyển động; panel Blender báo xương mồ côi.
   - Layer đổi khung bao hoặc nội dung: thay texture và kích thước tấm phẳng, **giữ nguyên khớp** (giữ chỗ người dùng đã kéo). Phần tranh dịch đi so với khớp được bù vào vị trí tấm phẳng.
4. **Chỉ dựng lại toàn bộ khi người dùng yêu cầu rõ** (`rig_create { rebuild: true }`). Bản cũ vào `history/` trước khi dựng.

### 6.6 Phía Blender (`integrations/blender/`)

```
integrations/blender/
  integration.json, icon.png    manifest launcher (6.12)
  squarel_rig/                  gói Python dùng chung cho headless và add-on
    job.py                      điểm vào: blender -b [rig.blend] --factory-startup -P job.py -- job.json
    build.py                    dựng rig.blend từ parts PNG + joints + template
    apply.py                    áp thao tác: thêm/xoá/đặt key action, đổi texture
    render.py                   render các lượt cho mọi action, ghi result.json
    bridge_client.py            client WebSocket tối giản (thuần Python, không cần bpy)
  addon/                        Blender extension (blender_manifest.toml), dùng squarel_rig
```

- **Con rối:**
  - Dùng **Armature thật**, mỗi bộ phận là một tấm phẳng gắn vào xương, để người dùng có Pose Mode, Graph Editor, IK.
  - Xương chỉ quay trong mặt phẳng hình (khoá hai trục còn lại).
  - Mỗi chuyển động là một **Action** đặt tên theo `animations[].name`.
  - Độ sâu bộ phận nằm theo trục camera, đúng `order`.
- **Mọi lần render đều chạy headless** do Squarel gọi, với thiết lập ở §5. Như vậy chỉ có một đường render, tất định và test được. Add-on không tự render.
- Mỗi job ghi `rig.blend` theo kiểu atomic (ghi file tạm rồi đổi tên), sau khi đã chép bản cũ vào `history/`.
- Mỗi lần dựng ghi lại `engine`, phiên bản Blender và thời gian vào `result.json`.

### 6.7 Hậu kỳ pixel (`src/core/rig/`, thuần)

Đầu vào: ảnh lượt màu và lượt mã bộ phận ở 8× (Uint8Array), bảng mã → bộ phận → `order`, palette của art bộ phận. Các bước, theo cách B của spike:

0. **Tìm màu viền của từng bộ phận** (lúc dựng hoặc vá rig):
   - Lấy màu xuất hiện nhiều nhất trong các pixel mép, tức pixel chạm vùng trong suốt hoặc mép ảnh.
   - Màu đó chiếm ≥ 60% số pixel mép thì là màu viền của bộ phận.
   - Không đạt thì bộ phận **không có viền**: không bóc, không vẽ lại. Trường hợp này gặp khi viền có nhiều màu (selective outline) hoặc không có viền.
   - `rig.json` lưu kết quả (`outline: { [part]: "#rrggbb" | null }`) và cho phép sửa tay.
1. **Bỏ viền ngoài** của từng bộ phận có viền trước khi dựng texture: xoá pixel mép mang màu viền. Viền bên trong (khe mũ, thắt lưng) được giữ.
2. Mỗi ô 8×8 bầu mã bộ phận theo đa số. Hoà thì bộ phận gần camera thắng.
3. Màu ô là màu chiếm đa số trong số pixel thuộc bộ phận thắng, khớp về palette của art bộ phận.
4. **Vẽ viền:** pixel nào có hàng xóm (4 hướng) gần camera hơn thì nhận **màu viền của bộ phận hàng xóm đó**, nếu bộ phận đó có viền. Vùng trống được tính là xa nhất. Cách này trả viền về đúng chỗ tranh gốc đã vẽ, kể cả khi mỗi bộ phận có màu viền riêng.
5. Số đo (chữ, cho Claude đọc):
   - `outlineGaps`: **phải bằng 0**.
   - `clipped`: bộ phận chạm mép canvas.
   - `blinkPixels`: số pixel nhấp nháy.
   - `orphanPixels`: số pixel lẻ loi.
   - `sameColorOverlaps`: hai bộ phận chồng nhau có màu chủ đạo trùng, như tay lẫn vào mũ.

### 6.8 Art sprite

- Layer `render`: pipeline ghi, khoá trong Aseprite. Các layer khác thuộc người dùng, ví dụ `sửa tay` để chấm lại vài pixel.
- Mỗi lần render là **một version mới** với nguồn `blender` (bổ sung vào danh sách `source`). Extension Aseprite đặt tên bước undo theo dạng "Squarel: …".
- Frame có id ổn định theo (tên chuyển động, số thứ tự). Render lại mà số frame không đổi thì lớp của người dùng giữ nguyên. Số frame đổi thì frame thừa bị xoá, frame mới để trống. Kết quả báo rõ frame nào có nét sửa tay có thể lệch dáng.
- `meta.tags` lấy từ `animations`.
- Phần mới, tuỳ chọn: `meta.rig = { parts, pivot, sockets: { [frameId]: { grip, tip } }, rootMotion: { [frameId]: [dx, dy] }, hitboxes?: … }`. `validateDoc` kiểm kiểu. Ánh xạ sang Aseprite bỏ qua trường này, và bridge vốn giữ `meta` khi rebase.

### 6.9 Đồng bộ (như Aseprite)

Ba nguồn kích hoạt render, gộp trong 1 giây, mỗi rig một hàng đợi:

| Khi | Việc |
|---|---|
| Art bộ phận có version mới (Claude, Aseprite, AI) | Job `apply` thay texture trong `rig.blend` → render |
| Người dùng lưu `rig.blend` trong Blender | Render từ file đã lưu |
| Claude gọi `rig_animate` | Áp thao tác → render |

**Có add-on, đã kết nối bridge** (client `blender`, giao thức như Aseprite, thêm tin nhắn):

| Hướng | Tin nhắn | Ý nghĩa |
|---|---|---|
| add-on → bridge | `hello { client: 'blender', ext, app, protocol: 2 }` | Bắt tay |
| add-on → bridge | `rig.attach { ref, blendPath }` | Đang mở rig này (gửi sau khi mở file) |
| bridge → add-on | `rig.open.request { ref, blendPath }` | `rig_open` yêu cầu mở |
| bridge → add-on | `rig.apply { ref, ops, label }` | Claude đổi rig lúc file đang mở. Add-on áp trong phiên đang chạy thành **một bước undo** "Claude: …", rồi tự lưu |
| add-on → bridge | `rig.saved { ref }` | Vừa lưu, bridge render |
| bridge → add-on | `rig.rendered { ref, versionId, report }` | Panel hiện số đo: số frame, viền hở, cảnh báo |
| add-on → bridge | `tool { … }` | Gọi lại tool như Aseprite (xuất file, mở sprite trong Aseprite) |

- `status` liệt kê client `blender` kèm `ref`, để launcher biết Blender đang kết nối.
- **Không có add-on hoặc chưa kết nối:** chế độ trao đổi qua file, giống §9.4 của architecture:
  - Bridge theo dõi `rig.blend`, file được lưu thì render.
  - Squarel chỉ ghi `rig.blend` khi chắc Blender không mở file đó. Chưa chắc thì tool từ chối và nhắn người dùng đóng Blender.
- **Add-on (panel Squarel ở thanh bên 3D View):**
  - Kết nối / ngắt.
  - Rig hiện tại và danh sách chuyển động (đổi action đang xem).
  - Thêm chuyển động từ thư viện.
  - Lưu action đang sửa thành chuyển động của dự án (`rig/motions/`).
  - Render ngay (lưu + gửi).
  - Báo cáo lần render gần nhất.
  - Mở sprite trong Aseprite.

### 6.10 Tool MCP mới

Kết quả mặc định là chữ, không kèm ảnh: `preview` mặc định 0, đặt lớn hơn 0 để nhận một ảnh ghép frame ≤ 512 px.

| Tool | Việc |
|---|---|
| `rig_templates` | Liệt kê rig mẫu và tên layer bắt buộc |
| `rig_motions { template }` | Liệt kê chuyển động: id, tên, mô tả một dòng, số frame |
| `rig_create { parts?, template, height?, name? }` | Có `parts`: kiểm tra layer, tính khớp, dựng `rig.blend`, tạo art sprite. Không có: tạo art bộ phận từ mannequin trước |
| `rig_animate { rig, add?, remove?, set? }` | Thêm, xoá, chỉnh chuyển động bằng spec ngắn → render → trả số đo |
| `rig_render { rig }` | Render lại, trả số đo và cảnh báo |
| `rig_open { rig }` | Mở `rig.blend` trong Blender (qua add-on nếu đang kết nối) |
| `rig_split { art, template }` | Tách một bản phác một layer thành art bộ phận (M4) |

Một nhân vật mới với hai chuyển động tốn khoảng 4 lần gọi tool, mỗi kết quả dưới khoảng 300 token, không có ảnh.

### 6.11 Xuất cho dev game

- Preset `game-spritesheet` đọc `meta.rig` khi có, và thêm vào JSON:
  - `meta.pivot`;
  - mỗi frame có `sockets` và `rootMotion`;
  - hitbox ở dạng `slices` của Aseprite (có khoá theo frame), để importer Godot, Unity, Phaser dùng được.
- `frameTags` và `duration` như hiện nay.
- Normal map: M5.

### 6.12 Launcher

**Manifest lên `schema: 2`.** Khối `extension` hiện tại cần đường dẫn cố định tới `package.json` đã cài, nhưng Blender để add-on trong thư mục theo phiên bản và dùng `blender_manifest.toml`. Schema 2 cho `extension.version` thêm dạng `{ "run": [...], "pattern": "..." }`: chạy lệnh, lấy phiên bản bằng regex. Đây là cách thay cho `installed`. Launcher đọc được cả schema 1 và 2; manifest Aseprite giữ schema 1. Nút "Cài extension" và check `extension-version` dùng được cả hai dạng.

`integrations/blender/integration.json`:
- **Dò:**
  - `env: BLENDER_PATH`;
  - các đường dẫn cài mặc định. Thư mục có số phiên bản, như `Blender Foundation\Blender 5.3`, nên bước dò cần hỗ trợ `*` trong `candidates` (đổi code dò, không thêm trường);
  - phiên bản từ `-b --version`, mẫu `Blender (\S+)`.
- **Cài:**
  - `winget install BlenderFoundation.Blender` trong cửa sổ hiện rõ, người dùng tự trả lời mọi câu hỏi (như Git và Node hiện nay);
  - hoặc chọn file `blender.exe` có sẵn rồi ghi `BLENDER_PATH`.
- **Add-on:**
  - cài bằng `blender --command extension install-file`;
  - kiểm phiên bản bằng `extension.version.run` của schema 2: `blender -b --python-expr` in ra phiên bản add-on.
- `bridge: { client: 'blender' }`.
- **Mở:** Mở Blender; Mở rig… (`bridgeTool: rig_open`); Mở thư mục cài đặt.
- **Kiểm tra:**
  - đã cài và chạy được;
  - đã kết nối bridge;
  - add-on đúng phiên bản;
  - render thử, chạy tay: `pnpm blender:test`.
- Bỏ Blender khỏi `catalog.json` nếu có. Thêm `docs/blender.md` và một mục trong README.

### 6.13 Kiểm thử

- `src/core/rig`: test đơn vị với ảnh lượt tổng hợp nhỏ:
  - bầu đa số, viền theo độ sâu, khớp palette;
  - các số đo;
  - gộp frame giống nhau;
  - áp `speed` và `amplitude`.
- Schema template và motion (zod): mọi file trong `assets/rig/` phải hợp lệ.
- `pnpm blender:test` (cần Blender, bỏ qua trong CI khi không có `BLENDER_PATH`):
  - dựng hiệp sĩ mẫu, render `run` và `attack-slash`;
  - yêu cầu `outlineGaps = 0` và không bị cắt mép;
  - hai lần render cho kết quả giống hệt nhau;
  - thời gian ≤ 20 giây kể cả khởi động.
- `bridge_client.py`: test bằng Python hệ thống, không cần Blender, nói chuyện với bridge thật trong test.
- Manifest launcher: qua test schema hiện có.

## 7. Lộ trình

| Mốc | Nội dung | Xong khi |
|---|---|---|
| **M1. Lõi chạy headless** | Template `humanoid-side` + mannequin; định dạng motion; `squarel_rig` (build, apply, render, export-motion); `src/core/rig`; `pnpm rig:preview` và `pnpm rig:export-motion`; 6 chuyển động qua vòng duyệt (6.4); `rig_templates`, `rig_motions`, `rig_create`, `rig_animate`, `rig_render`; `meta.rig`; xuất kèm pivot và socket | Hiệp sĩ mẫu qua `pnpm blender:test`; cả 6 chuyển động được chủ dự án duyệt; sprite sheet và JSON mở được trong Aseprite |
| **M2. Sửa trong Blender** | Add-on (panel, lưu action thành motion), giao thức bridge, `rig_open`, chế độ trao đổi qua file, `history/` | Sửa dáng + Ctrl+S → có version sprite mới trong ≤ 10 giây; Claude đổi rig lúc đang mở thì thành một bước undo; không lần nào ghi đè file đang mở |
| **M3. Launcher** | Manifest, dò có `*`, cài Blender và add-on, các bước kiểm tra, `docs/blender.md`, README | Máy sạch: cài, kết nối, render thử đều qua từ launcher |
| **M4. Từ bản phác** | Spike `rig_split` trước, rồi làm thật; skill `pixel-animate` | 5 bản phác AI nhìn ngang tách được thành bộ phận, mỗi bản sửa tay ≤ 5 phút |
| **M5. Chất lượng** | Bộ lọc chống rung vùng tô, frame vệt mờ, hitbox từ bộ phận, normal map dạng "gối" từ khoảng cách tới mép, rig thú bốn chân, giữ một tiến trình Blender chạy sẵn | Mỗi mục có số đo trước và sau |

Kế hoạch chi tiết (từng bước, test trước) được viết sau khi tài liệu này được duyệt, bắt đầu từ M1.

## 8. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Vùng tô bên trong rung | Đo bằng `blinkPixels`; bộ lọc ở M5; vẫn sửa tay được trên layer riêng |
| Tách bản phác tự động kém | M4 làm spike trước; luôn có đường mannequin và đường người dùng tự tách layer |
| API Blender đổi giữa các phiên bản | Tối thiểu 4.2 LTS; lớp tương thích (tên engine, `use_nodes`); `pnpm blender:test` chạy trên mỗi bản Blender được hỗ trợ |
| EEVEE headless lỗi trên một số GPU | Spike chạy được trên Intel UHD (Vulkan bị bỏ qua, dùng OpenGL). Nếu EEVEE lỗi, thử Workbench (cần kiểm alpha) |
| Blender nặng khoảng 400 MB | Launcher cài qua winget; nhận cả bản đã cài sẵn |
| Chất lượng thư viện chuyển động | Người animate duyệt; mỗi motion có ảnh ghép frame trong PR |

## 9. Đã quyết

- Hướng A, render kiểu B, đồng bộ theo lần lưu: chủ dự án chấp nhận ngày 2026-11-26 sau khi xem spike.
- Blender gắn vào Squarel như Aseprite, để người dùng sửa tự do: chủ dự án yêu cầu.
- Thư viện chuyển động: Claude soạn, chủ dự án duyệt (2026-11-27). Vòng duyệt ở 6.4.
- Cả repo chuyển sang GPL-3.0-or-later (2026-11-27). Các bản phát hành tới 0.4.6 giữ PolyForm Shield 1.0.0.

## 10. Quyết định của mình (chủ dự án kiểm tra giúp)

- Art bộ phận và art sprite là hai art riêng. Rig nằm trong thư mục art bộ phận.
- Mọi lần render chạy headless do Squarel gọi; add-on không tự render.
- Góc chuyển động lưu theo định dạng riêng của Squarel (độ trong mặt phẳng hình); toán học nằm phía Node.
- Thời lượng frame lấy từ cách giữ key, các frame giống nhau được gộp.
- Dùng Armature thật trong Blender (không dùng empty như spike) để người dùng có công cụ animation quen thuộc.
- Tool `rig_*` mặc định không trả ảnh.
- Nguồn version mới: `blender`.
- Git theo dõi `rig.json`, `rig.blend`, `rig/motions/`.
- Dữ liệu template và motion đặt ở `assets/rig/`, tách khỏi code.
- Sau lần dựng đầu, `rig.blend` là nguồn sự thật; mỗi lần render đọc ngược vào `rig.json`; art bộ phận đổi thì vá tại chỗ (6.5).
- Màu viền tự tìm cho từng bộ phận, sửa được; bộ phận không đạt ngưỡng thì không bóc viền (6.7).
- Bộ phận phía xa tự làm tối bằng màu sẵn có, được phép thêm màu khi palette còn chỗ (6.3).
- Manifest launcher lên `schema: 2` để kiểm phiên bản add-on bằng lệnh (6.12).
- Hai script spike được giữ cạnh tài liệu để tham khảo (§5).

## 11. Cần chủ dự án trả lời

Không còn câu hỏi mở. Hai câu sau bước đọc thử (người soạn thư viện chuyển động, giấy phép) đã được trả lời và chuyển vào §9.

## 12. Để lại cho người build

- Cách dò Blender đang mở `rig.blend` khi add-on không kết nối.
- Cách tính khớp từ khung bao (`hip`, `neck`, `grip`).
- Cấu trúc nội bộ của hàng đợi job; tên cụ thể các thao tác trong `rig.apply`.
- Cách cài add-on cho nhiều bản Blender cùng lúc.
