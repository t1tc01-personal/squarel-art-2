# Định dạng dự án có phiên bản: chia sẻ dự án giữa các bản Squarel khác nhau

## Vì sao

Một dự án (thư mục có `.squarel/project.json` và `squarel_art/`) có thể được chia sẻ qua git hay Drive. Mỗi người có thể chạy một bản Squarel/Launcher khác nhau. Hiện tại không có gì cho bản cũ biết rằng dự án hay art đã được ghi theo cách nó không hiểu:

- art không có số định dạng;
- `.squarel/project.json` có `schema`, nhưng code đọc nhận mọi số.

Khi một bản sau đổi cấu trúc thật, bản cũ sẽ vẫn mở và ghi, làm hỏng dữ liệu mà không báo.

## Mục tiêu

- Một bản Squarel gặp dự án hoặc art **mới hơn mình** thì vẫn **mở để xem và xuất** được, nhưng **không ghi**. Lỗi nói rõ cần bản nào.
- Launcher hiện điều đó trên thẻ art và trong menu, trước khi người dùng bấm.
- Bản mới **không bao giờ tự nâng** định dạng của dự án hoặc art có sẵn.
- Bản nào cũng **giữ nguyên trường lạ** khi ghi lại file (tolerant reader).

## Không làm

- Hai người cùng sửa một art qua Drive hay git (xung đột con trỏ `head`). Việc này để thiết kế riêng.
- Bảo vệ bản 0.4.6 trở về trước. Không làm được, vì code đã phát hành không có bước kiểm tra. Lớp bảo vệ có từ bản đầu tiên chứa code này (0.5.0).
- Ghim dự án vào một bản Squarel cụ thể (hướng B, bị loại vì phải quản lý nhiều bản Squarel và nhiều bridge).

## Hướng đã chọn (A + quy tắc của C)

| Hướng | Đánh đổi | Kết quả |
|---|---|---|
| A. Dự án và art tự khai báo định dạng; bản không hiểu thì chỉ đọc | Rẻ, khoá theo từng art; phải nhớ tăng số đúng lúc | **Chọn** |
| B. Ghim phiên bản Squarel cho từng dự án | Mọi người cùng cách xử lý; Launcher phải chạy nhiều bản Squarel, nhiều bridge | Loại |
| C. Chỉ thêm, giữ trường lạ | Không tốn gì; không chặn được thay đổi phá vỡ | Giữ làm quy tắc nền |

## Thiết kế

### Dữ liệu

Hai file sau có thêm ba trường tuỳ chọn: `.squarel/project.json` (cả dự án) và `squarel_art/<art>/project.json` (từng art).

```json
{ "format": 2, "features": ["x"], "minVersion": "0.6.0" }
```

- Thiếu `format` nghĩa là 1. Thiếu `features` nghĩa là `[]`.
- `format` chỉ tăng khi thay đổi làm **bản cũ đọc hoặc ghi sai**. Thêm trường tuỳ chọn thì không tăng.
- `features` ghi những phần mà bản không hiểu thì không được sửa. Dùng khi phá vỡ chỉ nằm ở một số art.
- `minVersion` là bản Squarel đầu tiên đọc được file này. Nó chỉ để hiện thông báo; quyết định khoá dựa trên `format` và `features`.

Hiện tại **không có gì cần khoá**: `FORMAT = 1`, `FEATURES = []`. Dự án và art hiện có không bị ghi thêm trường nào. Rig không cần feature, vì `rig.json` đã lưu `partsVersion` và tự phát hiện khi art bộ phận bị sửa ở bản không biết rig.

### Squarel (lõi)

`src/store/format.ts` mới chứa:

- hằng số `FORMAT` và `FEATURES` (tên feature kèm bản đầu tiên hỗ trợ);
- hàm `formatBlock(file): string | undefined`. Hàm trả về câu báo lỗi khi `format > FORMAT` hoặc khi có feature lạ. Câu báo ghi `minVersion` nếu file có.

Áp dụng ở hai mức:

- **Cả dự án:** `Store` được tạo với `project` có `format` hoặc `features` không hiểu thì dùng cơ chế `readOnly` sẵn có. Mọi lệnh ghi ném lỗi, đọc và xuất vẫn chạy. Cơ chế này đang dùng cho dự án trùng id, và áp dụng cả trong MCP lẫn bridge.
- **Từng art:** các hàm ghi của `Store` gọi `assertArtWritable(slug)`, đọc `project.json` của art. Các hàm ghi gồm `commit`, `withHead`, `restore`, `undo`, `writeProjectFile`, `saveProposal`, `updateProposal`. Việc ghi `rig.blend` trong `runRigJob(save)` cũng phải kiểm tra như vậy.
- **Lỗi:** `ToolError('NEWER_FORMAT', …)`. Ví dụ: `Art "knight" được ghi bởi Squarel mới hơn (cần ≥ 0.6.0). Cập nhật Squarel để sửa; vẫn xem và xuất được.`
- **Aseprite:** khi lưu (`cels`) vào art bị khoá, bridge trả lỗi này, extension hiện nó như các lỗi khác.
- **Tolerant reader:** khi ghi lại art `project.json`, giữ mọi trường sẵn có. `commitLocked` đã làm đúng việc này bằng `...info`. Thêm test cho nó và cho chỗ ghi `.squarel/project.json` (rename hay đổi cài đặt dự án). Cần kiểm tra cả phía Launcher khi nó ghi file này.

### Launcher

- Khi đọc art `project.json` và `.squarel/project.json`, lấy thêm `format`, `features`, `minVersion`.
- So với bản Squarel đang chọn. Launcher đọc `FORMAT` và `FEATURES` từ một file JSON nhỏ do Squarel xuất ra, `<squarelDir>/format.json`, để Launcher không phải import code Squarel. Thiếu file (Squarel cũ) thì coi như `FORMAT = 1` và không có feature nào.
- Art bị khoá:
  - thẻ art có chip "Cần Squarel ≥ x";
  - trong menu chuột phải, "Mở bằng Aseprite" và "Mở bằng Blender" bị tắt kèm lý do giống chip; "Hiện trong thư mục" vẫn dùng được;
  - trang chi tiết art hiện một banner nhỏ.
- Dự án bị khoá: trang dự án hiện banner "Dự án cần Squarel ≥ x · Cập nhật". Nút "Cập nhật" dẫn tới chỗ cập nhật Squarel sẵn có.

### Quy tắc cho người làm Squarel sau này

Ghi vào `CONTRIBUTING.md`:

- khi nào tăng `FORMAT`, khi nào thêm feature, khi nào không cần;
- bản mới chỉ ghi `format` hoặc `features` cao hơn khi tạo art mới, hoặc khi người dùng đồng ý nâng cấp;
- mỗi feature trong `FEATURES` phải có bản đầu tiên hỗ trợ (test kiểm tra).

## Phần để người làm tự quyết

- Câu chữ chính xác của chip và banner (theo giọng văn sẵn có của Launcher).
- Có cache kết quả đọc art `project.json` trong `assertArtWritable` hay không. Việc đọc rẻ, `commitLocked` đã đọc file này.

## Kiểm thử

- `formatBlock`: thiếu trường thì cho ghi; `format` 2 thì khoá; feature lạ thì khoá; câu báo có `minVersion`.
- Store: art bị khoá vẫn đọc và xuất được; mọi hàm ghi ném `NEWER_FORMAT`; dự án bị khoá thì `readOnly`. Commit giữ nguyên trường lạ trong art `project.json`.
- Bridge: `cels` vào art bị khoá trả lỗi, không tạo version mới.
- `runRigJob(save)` trên art bị khoá bị từ chối.
- Launcher, unit: `readArtsIn` đọc ba trường; so sánh với `format.json`; thiếu `format.json` thì vẫn chạy.
- Launcher, e2e: fixture có một art `format: 2`. Kiểm tra chip, mục menu bị tắt kèm lý do, và trang chi tiết có banner.
