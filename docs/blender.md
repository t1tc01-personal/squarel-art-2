# Blender: rig và chuyển động mượt

Squarel dùng Blender như một máy dựng hình chạy nền. Bạn vẽ nhân vật thành các bộ phận (mỗi bộ phận một layer). Squarel dựng một bộ xương (rig) trong Blender, áp chuyển động có sẵn, render, rồi làm sạch pixel thành sprite. Viền 1 px luôn liền, kể cả khi tay chân xoay. Cách làm này học từ quy trình của Dead Cells; thiết kế đầy đủ ở [specs/2026-11-26-blender-rig-design.md](superpowers/specs/2026-11-26-blender-rig-design.md).

Bạn không cần mở Blender để dùng. Khi muốn tự chỉnh, mở `rig/rig.blend` trong Blender, sửa, lưu, rồi gọi `rig_render`: Squarel đọc lại những gì bạn sửa.

## Cài đặt

- Blender **4.2 trở lên** (đã kiểm tra với 5.3). Squarel tự tìm `blender.exe` trong `Program Files\Blender Foundation\Blender <phiên bản>\` và chọn bản mới nhất.
- Nếu Blender ở chỗ khác, ghi đường dẫn vào `.env`:

  ```
  BLENDER_PATH=D:\Apps\Blender\blender.exe
  ```

- Mỗi job Blender được chạy tối đa 120 giây. Rig lớn hoặc nhiều animation cần lâu hơn thì đặt `BLENDER_TIMEOUT_S=300` trong `.env`.
- Các tool `rig_*` trên cùng một art chạy lần lượt (có khoá), nên gọi song song không làm mất animation.
- Không có Blender thì các tool `rig_*` báo `UNAVAILABLE` kèm hướng dẫn. Các tool khác vẫn chạy bình thường.

## Vẽ phần bộ phận (parts art)

Mỗi bộ phận là một layer, đặt tên theo template. Xem danh sách bằng `rig_templates`. Template đầu tiên là `humanoid-side` (nhìn ngang, mặt quay sang phải):

| Layer | Bắt buộc | Ghi chú |
|---|---|---|
| `torso`, `head` | có | khớp hông ở 3/4 chiều cao thân |
| `arm_f_upper`, `arm_f_lower` | có | tay phía trước |
| `leg_f_upper`, `leg_f_lower` | có | chân phía trước |
| `weapon` | không | cầm ở bàn tay trước |
| `arm_b_*`, `leg_b_*` | không | tay chân phía sau; thiếu thì Squarel tự tạo bản tối hơn |

- Tên layer không phân biệt hoa thường, khoảng trắng hay gạch nối: `Arm F Upper` khớp `arm_f_upper`.
- Vẽ mọi bộ phận ở tư thế đứng thẳng, tay chân buông xuôi, các bộ phận chồng lên nhau ở chỗ khớp.
- Viền 1 px nên là một màu riêng, chiếm phần lớn mép của bộ phận. Squarel bóc viền khỏi bộ phận rồi vẽ lại sau khi render, nên viền không bị đứt khi xoay.
- Chưa có nhân vật? `rig_create { mannequin: { height: 48 } }` tạo một hình nộm xám (32, 48 hoặc 64 px) để thử chuyển động trước.

## Mọi loại sinh vật (rồng, ngựa, chim…)

Chỉ cần nói "làm chuyển động đập cánh cho con rồng này". Claude tự làm hết, không hỏi lại từng bước:

1. **Khung xương:** `rig_template_write` viết khung riêng cho con vật, ví dụ thân, cổ, đầu, cánh gần và xa, chân, đuôi, bóng. Khung lưu ở `.squarel/rig-templates/<id>.json` trong dự án, dùng chung cho mọi hướng.
   - `root` là bộ phận gốc.
   - `ground` là các bộ phận chạm đất.
   - `static: true` cho bóng: bóng đứng yên trên mặt đất, không nhấp nhô theo `bob`.
2. **Tách bộ phận:** Claude xem art bằng `canvas_view` có toạ độ, khoanh từng bộ phận bằng đa giác và đặt điểm khớp, rồi gọi `rig_split`.
   - Kết quả là art mới `<art>-parts`, mỗi bộ phận một layer; **ảnh gốc không đổi**.
   - Chỗ khớp có phần đè chồng, nên khi xoay không hở lỗ.
   - Claude xem bản đồ màu trả về và tách lại nếu sai.
3. **Rig và chuyển động:** `rig_create { art: "<art>-parts" }` tự dùng khung và khớp ở bước 2. Sau đó `rig_motion_write` soạn chuyển động theo lời bạn, và `rig_animate` render ngay.

**Mỗi hướng một rig:** SE, NE, S, N mỗi hướng tách và rig riêng. Hướng nhìn chính diện thường cần khung riêng có bộ phận trái/phải (`wing_l`, `wing_r`). SW và NW lật từ SE và NE bằng `flip`.

## Các tool

| Tool | Việc |
|---|---|
| `rig_templates` | Liệt kê khung xương (có sẵn và của dự án) và tên layer cần có. |
| `rig_template_write` | Claude viết khung xương cho một con vật mới; đọc khung mẫu bằng `example`. |
| `rig_split` | Tách ảnh một khối thành art bộ phận theo đa giác và điểm khớp Claude đưa. |
| `rig_create` | Dựng rig cho một parts art (hoặc tạo hình nộm). Ghi `rig/rig.json` và `rig/rig.blend`. Thêm `rebuild: true` để dựng lại từ đầu. |
| `rig_motion_write` | Claude soạn chuyển động theo lời bạn, kiểm tra và trả ảnh dáng; đọc chuyển động mẫu bằng `example`. |
| `rig_motions` | Liệt kê chuyển động riêng của art (`rig/motions/*.json`) và các chuyển động mẫu. |
| `rig_animate` | Thêm chuyển động (`add`), đổi tốc độ / biên độ (`set`), xoá (`remove`), rồi render lại. |
| `rig_render` | Render mọi animation trong `rig.blend` vào sprite art, kể cả animation bạn tự làm trong Blender. |

Kết quả nằm trong sprite art `<tên>-sprites`:

- layer `render` (bị khoá) chứa khung hình render. Mỗi lần render chỉ ghi đè layer này;
- các layer khác là chỗ bạn vẽ chỉnh tay. Chúng được giữ qua mọi lần render. Khi một animation ngắn đi và mất frame có nét vẽ tay, báo cáo ghi version còn giữ nét đó để bạn `restore_version`;
- frame tên `r-<animation>-<số>`, mỗi animation một tag;
- `meta.rig` giữ điểm neo (pivot, ở chân), socket theo từng frame (`grip` ở bàn tay, `tip` ở mũi vũ khí) và quãng tiến (root motion).

Xuất bằng preset `game-spritesheet`: JSON có thêm `meta.pivot`, và mỗi frame có `sockets`, `rootMotion` (đã nhân theo `scale`).

Báo cáo sau mỗi lần render, ví dụ:

```
Rendered knight-sprites v000001: attack 10 frames (830 ms). Outline gaps 0, clipped frames 0, blink 582, orphan 108.
```

- **Outline gaps** phải bằng 0: số pixel ở mép hình không phải màu viền.
- **Clipped frames**: số frame chạm mép canvas (nhân vật ra ngoài khung).
- **Blink / orphan**: pixel nhấp nháy giữa các frame và pixel lẻ loi, để so sánh giữa các lần chỉnh.

## Sửa trong Blender

Mở rig bằng `rig_open` (nhờ Claude "mở rig trong Blender", hoặc chuột phải vào art trong Launcher → Mở bằng Blender). Blender mở `<parts art>/rig/rig.blend`, chọn sẵn animation bạn muốn và nhìn qua camera render. Gọi `rig_open` trên art sprites cũng được: Squarel mở rig của art bộ phận.

1. Chọn armature `rig`, vào Pose Mode. Mỗi animation là một Action cùng tên. Chỉ xoay quanh trục nhìn (trục Z của bone); hai trục kia đã khoá.
2. Lưu file (Ctrl+S). Bridge của Squarel thấy file đổi, chờ 1 giây rồi render lại sprite: có version mới, Launcher hiện thông báo. Không cần đóng Blender.
3. Animation bạn đã sửa được đánh dấu `edited`; `rig_animate set` sẽ không ghi đè nó nếu không có `overwrite: true`.

Trong lúc Blender đang mở file, Squarel **không ghi** `rig.blend`: những lệnh cần ghi (thêm, xoá hay đổi chuyển động; dựng lại sau khi bạn sửa tranh bộ phận) báo `rig.blend is open in Blender` cho tới khi bạn lưu và đóng Blender. Render thường vẫn chạy. Squarel biết file đang mở nhờ `rig/.blender-open.json` mà `rig_open` ghi; nếu bạn tự mở `rig.blend` bằng File > Open thì Squarel không biết, nên hãy mở bằng `rig_open`.

Squarel không bao giờ ghi đè `rig.blend` khi một job thất bại. Mỗi lần Squarel ghi, bản cũ được chép vào `rig/history/` (giữ 20 bản mới nhất). Khi Blender lưu, nó tự giữ bản trước ở `rig.blend1` (không đưa vào git).

Kiểm tra Blender trên máy:

```powershell
pnpm blender:check
```

Lệnh in phiên bản và đường dẫn, báo lỗi nếu không có Blender 4.2 trở lên. Squarel tìm Blender theo thứ tự: `BLENDER_PATH`, bản mới nhất trong `Program Files\Blender Foundation`, rồi bản Steam.

## Trong Squarel Art Launcher

- **Tab Blender** (thêm từ Thư viện tích hợp): phiên bản Blender tìm thấy, số rig và chuyển động trong mọi dự án, lần render gần nhất. Nút **Mở Blender**; menu ▾ có **Mở rig…** (chọn art có rig) và **Mở thư mục cài đặt**. Tab Cài đặt cho chọn `blender.exe` (ghi `BLENDER_PATH`); Health chạy `pnpm blender:check` và render thử. Chưa có add-on nên Blender không hiện "đã kết nối" trong panel Kết nối.
- **Thẻ art trong Dự án**: art có rig mang nhãn "Rig · N chuyển động", rê chuột thì ảnh chạy chuyển động đầu tiên. Chuột phải (hoặc nút ⋯, Shift+F10) mở menu: Mở bằng Aseprite, Mở bằng Blender, Hiện trong thư mục. Công cụ chưa cài thì mục mờ đi, bấm vào sẽ sang trang công cụ đó; art chưa có rig thì "Mở bằng Blender" tắt.
- **Trang chi tiết art** (bấm vào thẻ): player phóng to (chạy/dừng, 0.5×/1×/2×), danh sách chuyển động kèm nguồn: "AI · lời bạn yêu cầu", "Sửa trong Blender" hoặc "Tự làm". Chuột phải một chuyển động → Mở bằng Blender chọn sẵn chuyển động đó. Thẻ "Lần render gần nhất" lấy từ `rig/last-render.json`.
- **Khi bạn lưu trong Blender**: góc dưới phải hiện "Blender vừa lưu rig · đang render…", xong thì "Xong · v… · N chuyển động"; trang chi tiết art tự tải lại.

## Thiết lập render

Squarel chạy `blender -b --factory-startup [rig.blend] --python integrations/blender/squarel_rig/job.py -- job.json result.json`:

- camera trực giao, 1 đơn vị Blender = 1 pixel canvas;
- EEVEE, 1 sample, `filter_size = 0`, không dither, view transform `Standard`, nền trong suốt;
- vật liệu emission với texture `Closest`, nên màu ra đúng màu bạn vẽ;
- render hai lượt ở 8× (màu và mã bộ phận), rồi Squarel chọn bộ phận chiếm đa số trong mỗi ô 8×8, lấy màu chiếm đa số của bộ phận đó và vẽ lại viền theo độ sâu.

Phần Python chỉ dựng scene, đặt key và render; mọi phép tính pixel và chuyển động nằm trong `src/core/rig/`.

## Chuyển động mẫu

Squarel có 6 chuyển động mẫu ở `assets/rig/motions/<template>/<id>.json`: `idle`, `walk`, `run`, `jump`, `attack-slash`, `hurt`. Góc theo độ, **dương là xoay theo chiều kim đồng hồ** trên màn hình, nhân vật quay mặt sang phải, nhún (`bob`) tính bằng pixel nguyên.

Đây là **ví dụ cho AI**, không dùng thẳng được: mọi chuyển động của một art đều đi qua `rig_motion_write` (xem mục dưới), kể cả "đi bộ" hay "chạy". Khi bạn bảo "cho nhân vật chạy", Claude đọc mẫu `run`, chỉnh theo yêu cầu và nhân vật của bạn, rồi ghi thành chuyển động riêng của art. Không có bước duyệt thư viện: bạn duyệt từng chuyển động khi Claude cho xem, và nhắn lại nếu chưa ưng.

Muốn xem một mẫu trên hiệp sĩ có sẵn:

```powershell
pnpm rig:preview run
```

Lệnh in đường dẫn GIF, sprite sheet và `rig.blend`, kèm báo cáo. Sửa mẫu trong Blender rồi đưa về file bằng `pnpm rig:export-motion <rig.blend> run run`.

Chuyển động riêng của một art (`<parts art>/rig/motions/*.json`) là thứ `rig_animate` dùng.

## Chuyển động mới theo yêu cầu

Cứ nói với Claude chuyển động bạn cần (chạy, vẫy tay, ngồi xuống, cúi chào…). Claude soạn chuyển động bằng tool `rig_motion_write`:

1. Claude có thể đọc một chuyển động mẫu (`example`) để học định dạng, rồi viết các khung hình chính.
2. Tool kiểm tra trước khi lưu:
   - **Lỗi, không lưu:** khớp vượt giới hạn (gối gập ngược, khuỷu bẻ ngược…), một bộ phận quay quá 180° giữa hai key (kiểu "cối xay gió"), nhún quá 1/4 chiều cao.
   - **Cảnh báo, vẫn lưu:** chân lún xuống đất, cả hai chân rời đất quá 4 frame (trừ chuyển động nhảy), chân trượt khi có `rootMotion`, vòng lặp giật khi quay về đầu.
3. Tool trả về ảnh dáng: từng frame vẽ bằng chính các bộ phận của nhân vật, frame có vấn đề viền đỏ. Claude xem ảnh, sửa tối đa 3 vòng.
4. File nằm ở `<parts art>/rig/motions/<id>.json`, kèm `generated` ghi lại yêu cầu của bạn. Tool không ghi đè chuyển động bạn làm tay (trừ khi bật `overwrite`).
5. Claude cho bạn xem ảnh dáng và hỏi. Bạn đồng ý thì Claude gọi `rig_animate` để Blender dựng sprite thật.

Giới hạn khớp nằm trong template (`limits` trong `assets/rig/templates/<template>/template.json`). Art chưa có rig vẫn soạn được: tool kiểm tra trên hình nộm 64 px, rồi nhắc chạy `rig_create` trước khi `rig_animate`.

## File nằm ở đâu

| Đường dẫn | Nội dung |
|---|---|
| `<parts art>/rig/rig.json` | Thông số rig: canvas, khớp, danh sách animation |
| `<parts art>/rig/rig.blend` | File Blender, nguồn chuẩn của rig sau lần dựng đầu |
| `<parts art>/rig/history/` | Bản sao `rig.blend` trước mỗi lần ghi (không đưa vào git) |
| `<parts art>/rig/renders/` | Thư mục tạm của mỗi job, xoá sau khi xong (không đưa vào git) |
| `<parts art>/rig/motions/` | Chuyển động riêng của art (`rig_animate` dùng) |
| `<parts art>/rig/.blender-open.json` | Blender đang mở rig (do `rig_open` ghi; không đưa vào git) |
| `<art>/preview.png`, `preview.json` | Dải frame xem trước cho Launcher (không đưa vào git) |
| `assets/rig/templates/` | Template rig |
| `assets/rig/motions/` | Chuyển động mẫu cho AI |
| `integrations/blender/squarel_rig/` | Mã Python chạy trong Blender (GPL-3.0-or-later) |
