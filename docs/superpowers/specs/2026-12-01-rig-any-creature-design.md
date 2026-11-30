# Rig mọi loại sinh vật, AI tự làm từ đầu đến cuối

## Vì sao

Người dùng nói "làm chuyển động rig cho con rồng này". Claude trả lời bằng ba lý do không làm được và ba lựa chọn, rồi hỏi người dùng chọn. Người dùng muốn **AI tự làm theo yêu cầu**, không hỏi những điều cơ bản; nếu chưa ưng thì họ góp ý sau.

Có ba chỗ chặn:

1. Hướng dẫn của Squarel bảo Claude dừng lại hỏi. `rig_motion_write` ghi "cho người dùng xem và hỏi duyệt"; không có quy tắc chung nào nói "cứ làm với lựa chọn hợp lý nhất".
2. Chỉ có một khung xương, `humanoid-side`. Một số chỗ trong code giả định hình người:
   - `torso` là gốc;
   - chân có tiền tố `leg_*`;
   - quy tắc "hông" dùng `leg_*_upper`;
   - xương của `torso` và `head` hướng lên;
   - bắt buộc phải có hình nộm (mannequin).
3. Ảnh phải tách sẵn mỗi bộ phận một layer, trong khi ảnh AI vẽ chỉ có một layer.

## Làm thử (2026-12-01, `dragon-boss-se`, 128×128)

Khoanh vùng 8 bộ phận bằng đa giác trên lưới toạ độ: `wing_f`, `head`, `leg_f`, `tail`, `torso`, `leg_b`, `wing_b`, `shadow`.

- **Gán pixel:** mỗi pixel thuộc đa giác đầu tiên chứa nó. 27 pixel không thuộc đa giác nào được gán cho bộ phận gần nhất.
- **Đè chồng ở khớp:** bộ phận cha nhận thêm phần pixel của con trong bán kính 5 px quanh khớp.
- **Khớp:** đặt điểm khớp bằng tay.
- **Kiểm tra:** vẽ chuyển động đập cánh bằng `renderPoseSheet`, không cần Blender.

Kết quả: frame nghỉ giống hệt ảnh gốc. Cánh, đầu và đuôi xoay trông ra con rồng đập cánh. Rút ra:

- **Khớp phải do AI đặt.** Các quy tắc top/bottom/hip không hợp với cánh.
- **Cần đè chồng ở khớp**, nếu không khi bộ phận xoay sẽ hở lỗ.
- **Bóng phải đứng yên trên mặt đất**, không nhấp nhô theo `bob`.
- **Góc đập cánh ±20–30°** trông tự nhiên; 55° thì quá.

## Thiết kế

### 1. Khung xương do AI viết: `rig_template_write`

Hoạt động giống `rig_motion_write`:

- `example: "humanoid-side"` trả về khung mẫu.
- `template: {...}` kiểm tra rồi lưu vào `<dự án>/.squarel/rig-templates/<id>.json`. File này nằm cùng dự án, được commit và dùng chung cho mọi hướng của con vật.

Schema mở rộng, mọi trường mới đều tuỳ chọn để khung cũ vẫn dùng được:

| Trường | Ý nghĩa | Mặc định |
|---|---|---|
| `root` | Bộ phận gốc | `torso` |
| `ground` | Danh sách bộ phận chạm đất. Dùng để tính pivot và quy tắc "không lún quá hông" | các bộ phận `leg_*`; nếu không có thì toàn bộ |
| `parts[].static` | Đứng yên trên mặt đất, không theo xoay hay `bob`. Ví dụ: bóng | `false` |
| `mannequin` | Hình nộm, giờ là tuỳ chọn. Khung không có hình nộm thì `rig_create` bắt buộc có art bộ phận | — |
| `sockets` | Giờ là tuỳ chọn | `{}` |

Điều kiện kiểm tra:
- id khớp `PART_ID`;
- cha phải tồn tại và không tạo vòng;
- đúng một gốc;
- `ground`, `limits` và `farSideOf` chỉ trỏ tới bộ phận có thật;
- không trùng id với khung có sẵn (`humanoid-side`).

`loadTemplate(id, ctx)` tìm khung của dự án trước, rồi mới tới khung có sẵn. `rig_templates` liệt kê cả hai loại.

### 2. Tách bộ phận: `rig_split`

Đầu vào:

```
{ art, template, into?, overlap? = 4,
  parts: [{ id, polygon: [[x,y],…], joint: [x,y] }] }
```

- `parts` xếp từ trước ra sau. Toạ độ tính theo art, đọc được từ `canvas_view` có toạ độ.
- Kết quả là một **art bộ phận mới**, tên mặc định `<art>-parts`. Art gốc giữ nguyên.
- Mỗi bộ phận thành một layer. Pixel thuộc đa giác đầu tiên chứa tâm của nó; pixel còn lại được gán cho bộ phận gần nhất.
- Bộ phận cha nhận thêm pixel của con trong bán kính `overlap` quanh khớp của con. Phần này nằm ở thứ tự vẽ của cha, phía sau con.
- Điểm khớp được ghi vào `rig/joints.json` của art mới, theo toạ độ art.
- Trả về ảnh tô màu theo bộ phận, số pixel mỗi bộ phận và cảnh báo (bộ phận 0 px, bộ phận thiếu, đa giác nằm ngoài khung). Claude tự xem ảnh này và sửa đa giác nếu sai, không hỏi người dùng.

### 3. Khớp do AI đặt

`rig_create` đọc `rig/joints.json` nếu có. Khớp ghi trong đó thay cho khớp tự tính. `prepareRig` nhận thêm `joints?` theo toạ độ art.

### 4. Bỏ các giả định hình người

| Chỗ | Thay bằng |
|---|---|
| `torso` làm gốc (`fitCanvas`, `root`) | `template.root` |
| `leg_*` (pivot) | `template.ground` |
| `HIPS` (`motion-draft`) | khớp của các bộ phận `ground` |
| Hướng xương lên/xuống (`build.py`) | TS tính `up`: tâm bộ phận nằm trên khớp thì xương hướng lên. Gửi qua job, Python vẫn đoán theo cách cũ nếu thiếu trường này |
| Bộ phận `static` | Python gắn mặt phẳng vào đối tượng armature, không gắn vào bone. `drawPose` (vẽ thử không cần Blender) không xoay và không `bob` bộ phận này |

### 5. Mỗi hướng một rig

Mỗi art hướng (S, SE, NE, N…) có art bộ phận và rig riêng.

- Các hướng nhìn ngang dùng chung một khung, ví dụ `dragon-side`.
- Hướng nhìn chính diện (S, N) có thể cần khung khác, ví dụ `dragon-front` với `wing_l`/`wing_r`. Claude tự quyết.
- Chuyển động viết riêng cho từng khung.
- SW và NW lật từ SE và NE bằng tool `flip` có sẵn.

### 6. Hướng dẫn: tự làm, không hỏi điều cơ bản

- **Hướng dẫn của server:** làm điều người dùng yêu cầu với lựa chọn hợp lý nhất; ghi một dòng đã giả định gì. Chỉ hỏi khi việc đó **tốn tiền** (`confirm_cost`) hoặc **xoá hay ghi đè** công sức của người dùng. Người dùng góp ý thì sửa.
- **Quy trình rig được ghi rõ:** `rig_template_write` → `canvas_view` có toạ độ → `rig_split` → `rig_create` → `rig_motion_write` → `rig_animate`.
- **`rig_motion_write`:** chuyển động không lỗi thì `rig_animate` ngay, không chờ duyệt.
- **Không có Blender:** báo người dùng đúng một điều là cần cài Blender (tab Blender trong Launcher). Không tự chuyển sang `animate`, vì nó cần nhà cung cấp trả phí.
- **Skill `pixel-art`:** thêm cùng quy tắc.

## Không làm

- Tự tách bộ phận không cần Claude (phân vùng bằng màu hay AI).
- Rig 3D hoặc rig 2.5D dùng chung cho nhiều hướng.
- Giao diện Launcher mới. Trang art và thẻ đã hiển thị rig theo dữ liệu, không phụ thuộc khung nào.

## Kiểm thử

- `TemplateSchema` mở rộng; `rig_template_write` (lưu file, các lỗi kiểm tra, ví dụ mẫu, trùng id có sẵn).
- `rig_split`:
  - gán pixel theo đa giác, phần dư gán theo bộ phận gần nhất, đè chồng ở khớp;
  - art gốc không đổi; ghi `joints.json`;
  - cảnh báo bộ phận 0 px.
- `prepareRig`:
  - nhận `root`, `ground` và `joints` từ ngoài;
  - pivot tính từ `ground`;
  - `humanoid-side` cho kết quả như cũ (test hiện có).
- `checkMotion` dùng `ground` cho quy tắc hông.
- `drawPose`: bộ phận `static` không di chuyển.
- Python: test Blender thật (đã có) cho một khung không phải người, có bộ phận `static`.
- Hướng dẫn: test chuỗi mô tả tool và hướng dẫn server, đảm bảo không còn "approve".
- Chạy thật trên `dragon-boss-se`, trên một bản sao dự án, có Blender.
