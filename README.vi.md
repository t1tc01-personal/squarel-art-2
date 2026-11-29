<div align="center">

<img src="docs/images/logo.svg" alt="Squarel Art logo" width="96" height="96">

# Squarel Art

**Pixel art mà bạn có thể trò chuyện.** Tạo, sửa và xuất pixel art thật bằng cách chat với Claude Code, rồi hoàn thiện bằng tay trong Aseprite. Hai bên luôn đồng bộ với nhau.

[![CI](https://github.com/t1tc01-personal/squarel-art-2/actions/workflows/ci.yml/badge.svg)](https://github.com/t1tc01-personal/squarel-art-2/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/t1tc01-personal/squarel-art-2?include_prereleases&sort=semver)](https://github.com/t1tc01-personal/squarel-art-2/releases)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE.md)
![Node ≥ 22.18](https://img.shields.io/badge/node-%E2%89%A5%2022.18-339933?logo=node.js&logoColor=white)
![Platform: Windows](https://img.shields.io/badge/launcher-Windows-0078D4?logo=windows&logoColor=white)

[English](README.md) · **Tiếng Việt** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

<img src="docs/launcher/screens/app-home.png" alt="Squarel Art Launcher: home screen with the connections panel" width="820">

</div>

## Vì sao chọn Squarel

- **Hơn 40 tool MCP cho Claude Code.** Vẽ pixel trực tiếp, hoặc dùng các thao tác có quy tắc và miễn phí: đổi màu, viền, palette, giảm màu, xoá nền, lật, xoay, cắt, scale. Biến ảnh chụp thành pixel art. Tạo, sửa và làm animation bằng AI.
- **Luôn ra pixel art thật.** Mọi ảnh AI đều qua bộ chuẩn hoá pixel: dò lưới → mỗi ô lấy màu xuất hiện nhiều nhất → ép palette trong OKLab → nền trong suốt.
- **AI không bao giờ ghi đè tác phẩm của bạn.** Kết quả AI đến dưới dạng các đề xuất đánh số. Chỉ biến thể bạn chọn mới được thêm vào, dưới dạng layer mới. Mọi bước đều có version và undo được.
- **Đồng bộ trực tiếp hai chiều với Aseprite.** Thay đổi của Claude hiện trong Aseprite thành một bước undo. Nét vẽ của bạn được gửi về trong vòng nửa giây. Sửa cùng lúc vẫn được gộp lại, không mất nét nào.
- **Xuất file dùng ngay.** Sprite sheet kèm JSON kiểu Aseprite, GIF, PNG in 300 DPI, SVG, PDF, avatar, emoji, sticker WebP, và mẫu hạt Perler/Hama có đếm số hạt và chia theo bảng ghim.
- **Chi phí trong tầm kiểm soát.** Chat nằm trong gói Claude của bạn. Ảnh AI mặc định dùng Cloudflare Workers AI free tier, GPU của máy bạn, hoặc `mock` chạy offline. Retro Diffusion (trả phí) luôn báo giá trước, chờ bạn đồng ý và tuân theo trần chi phí mỗi ngày.

## Thấy rõ khác biệt

**1. Viền không đứt khi tay chân xoay.** Cùng một tư thế trong Blender: bên trái render thẳng, bên phải qua Squarel. Màu xanh lá đánh dấu pixel ở mép hình bị mất viền.

<img src="docs/images/showcase/outline.png" alt="Hiệp sĩ đang chạy: render thẳng bị đứt viền, Squarel thì không" width="552">

| Pixel mép hình bị mất viền | Chạy (8 frame) | Chém (10 frame) |
|---|---|---|
| Render thẳng từ Blender | 91 | 112 |
| Squarel | **0** | **0** |

**2. Ảnh AI thành pixel art thật.** Một ảnh FLUX thật từ Cloudflare Workers AI: 1024×1024 px, 43 548 màu, không có lưới pixel thật. Bên trái: thu nhỏ thẳng xuống 64×64 (1 016 màu, mép mờ). Bên phải: Squarel ở 64×64 với `max_colors: 32` (29 màu, mỗi pixel một màu rõ ràng).

<img src="docs/images/showcase/ai-pixel.png" alt="Cùng một hiệp sĩ AI: thu nhỏ thẳng thì mờ, qua Squarel thì sắc nét" width="820">

`generate_image` mặc định dùng 16 màu; ở mức đó các chi tiết mảnh như chùm lông có thể mất, nên hãy tăng `max_colors` với hình nhiều chi tiết.

**3. Ảnh chụp thành pixel art, miễn phí và không cần AI.** `photo_to_pixel` với chiều rộng 96 px và 16 màu mặc định. Ảnh chụp (trái) thành một bức 96×144 (phải) vẫn nhận ra tháp chuông, màn sương và chùm quả đỏ. Không gọi API ảnh, không tốn tiền, chạy lại bao nhiêu lần cũng ra cùng một kết quả.

<img src="docs/images/showcase/photo-pixel.png" alt="Ảnh chụp chùm quả đỏ trước ngọn tháp trong sương, và cùng cảnh đó thành pixel art 16 màu" width="792">

Một hồ nước trên núi với cùng thiết lập:

<img src="docs/images/showcase/photo-pixel-lake.png" alt="Ảnh chụp hồ nước xanh ngọc dưới dãy núi tuyết, và cùng cảnh đó thành pixel art 16 màu" width="792">

Thêm vài ảnh với cùng thiết lập, giữ nguyên nền:

<img src="docs/images/showcase/photo-pixel-more.png" alt="Mèo trên nền hồng, mèo trên tuyết, quả táo, mèo xám và chân dung của Bronzino, mỗi ảnh bên cạnh bản pixel 16 màu" width="600">

<sub>Mèo trên tuyết, quả táo, mèo xám và tranh chân dung: ảnh trên Wikimedia Commons của Von.grzanka (CC BY-SA 3.0), robin_24 (CC BY 2.0) và Theopolisme (CC BY-SA 3.0); tranh của Bronzino thuộc phạm vi công cộng (Cleveland Museum of Art); chi tiết trong [CREDITS.md](docs/images/showcase/CREDITS.md).</sub>

**4. Hoạt hình sẵn sàng đưa vào game.** Đòn chém đúng như khi xuất ra, vẽ thêm dữ liệu lập trình viên cần: xanh lá là điểm neo ở chân, vàng là bàn tay (`grip`), xanh dương là mũi kiếm (`tip`).

<img src="docs/images/showcase/sheet.png" alt="Mười frame đòn chém với điểm neo, tay cầm và mũi kiếm" width="820">

Tất cả nằm trong JSON của sprite sheet, theo từng frame:

```json
"meta": { "pivot": { "x": 36, "y": 51 } },
"frames": [{ "filename": "knight-sprites 0.png", "sockets": { "grip": { "x": 43.6, "y": 35.6 }, "tip": { "x": 54.2, "y": 25 } } }]
```

Tạo lại các ảnh này bằng `pnpm showcase` (cần Blender 4.2 trở lên).

## Bắt đầu nhanh

### Cách A: launcher cho Windows (không cần terminal)

1. Tải `Squarel-Art-Launcher-Setup-X.Y.Z.exe` từ trang [Releases](https://github.com/t1tc01-personal/squarel-art-2/releases).
2. Chạy file này. Bộ cài chưa được ký số: nếu SmartScreen chặn, chọn **More info → Run anyway**.
3. Làm theo wizard 4 bước: cài Git/Node/pnpm (qua `winget`, trong một cửa sổ hiện rõ để bạn tự trả lời mọi câu hỏi), lấy Squarel, điền `.env`, đăng ký với Claude Code.

Sau đó launcher giữ bridge luôn chạy, cho biết phiên Aseprite và Claude Code nào đang kết nối, mở Aseprite, chạy health check và cập nhật mọi thứ từ GitHub Releases. Xem [docs/launcher.md](docs/launcher.md).

### Cách B: từ source

Yêu cầu: Node.js ≥ 22.18 (đã thử với Node 24), pnpm, Claude Code. Tuỳ chọn: Aseprite 1.3+, tài khoản Cloudflare, key Retro Diffusion, Python + GPU NVIDIA cho [services/local-sd](services/local-sd/README.md).

```powershell
git clone https://github.com/t1tc01-personal/squarel-art-2.git
cd squarel-art-2
pnpm install
Copy-Item .env.example .env   # rồi sửa .env
pnpm check
```

| Biến | Ý nghĩa |
|---|---|
| `DATA_DIR` | Log, usage và art cũ. Art nằm trong thư mục `squarel_art/` của từng dự án: hãy backup thư mục dự án (ví dụ bằng git) |
| `IMAGE_PROVIDER` | `cloudflare` (mặc định), `local-sd` hoặc `mock` (offline, dùng để thử) |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Dashboard Cloudflare → AI → Workers AI → *Use REST API*. Token cần quyền Workers AI |
| `RETRO_DIFFUSION_API_KEY` | Tuỳ chọn. Chỉ dùng cho `quality: "high"` |
| `IMAGE_DAILY_BUDGET_USD` | Trần chi phí mỗi ngày cho ảnh trả phí (mặc định 1) |
| `ASEPRITE_PATH` | Đường dẫn tới `Aseprite.exe` |

Hướng dẫn đầy đủ từng bước (key Cloudflare, build Aseprite, xử lý sự cố) nằm ở [docs/setup.md](docs/setup.md).

## Dùng với Claude Code

Mở Claude Code **trong thư mục repo này**. File `.mcp.json` đã khai báo sẵn server `squarel`, và Claude Code sẽ hỏi một lần xem bạn có cho phép không. Các skill trong `.claude/skills/` dạy Claude quy trình làm việc. Những câu bạn có thể nói:

- `/pixel-new một hiệp sĩ 32×32 cho game, palette PICO-8`
- "thêm viền đen", "đổi áo sang màu xanh", "giảm còn 8 màu", "undo"
- `/pixel-from-photo meo.jpg làm avatar 48px` (thả ảnh vào `DATA_DIR\inbox`)
- `/pixel-export in lên áo thun khổ 30 cm`, hoặc "xuất mẫu hạt Hama"

Muốn dùng server này ở dự án khác:

```powershell
claude mcp add squarel --scope user -- node <repo>\src\mcp\index.ts
```

## Vẽ tay trong Aseprite

```powershell
pnpm aseprite:pack   # tạo squarel.aseprite-extension; nhấp đúp file này để cài
```

Claude Code sẽ khởi động bridge ở `ws://127.0.0.1:4321/bridge`. Muốn vẽ mà không mở Claude Code, hãy chạy `pnpm bridge`. Trong Aseprite, dùng **File → Squarel → Open art…**, hoặc chỉ cần bảo Claude "mở trong Aseprite". Chưa có Aseprite? `pnpm aseprite:build` sẽ build nó từ source để dùng cá nhân (EULA của Aseprite cấm phân phối lại bản build đó). Chi tiết: [docs/aseprite.md](docs/aseprite.md).

## Squarel và các MCP server khác

Khi làm pixel art với Claude, người ta thường dùng một trong hai loại MCP server:

- **MCP tạo ảnh:** bọc một API tạo ảnh (DALL·E, Stable Diffusion, Replicate…) và trả về một bức ảnh theo prompt.
- **MCP Aseprite:** như [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp) và [willibrandon/pixel-mcp](https://pkg.go.dev/github.com/willibrandon/pixel-mcp), cho phép **Claude điều khiển Aseprite**.

Squarel lo **toàn bộ quy trình từ ý tưởng đến file hoàn chỉnh**, còn Aseprite là nơi bạn vẽ tay.

| | MCP tạo ảnh | MCP Aseprite | Squarel |
|---|---|---|---|
| Tạo hình | Ảnh chỉ trông giống pixel: mép mờ, pixel lệch lưới, hàng trăm màu | Claude đặt từng pixel theo toạ độ | AI tạo bản nháp rồi ép về lưới pixel thật và đúng palette; ảnh chụp → pixel art; công cụ vẽ chính xác |
| Sửa nhỏ | Tạo lại và cầu may | Sửa từng pixel | Công cụ miễn phí, kết quả cố định: đổi màu, viền, palette, giảm màu, lật, cắt… |
| An toàn cho tác phẩm | Mỗi lần ra một file mới | Claude sửa thẳng vào file | Chỉ có đề xuất; biến thể được chọn mới thành layer mới; có đầy đủ lịch sử version và undo |
| Hoạt hình | Mỗi frame tạo riêng nên nhân vật thay đổi giữa các frame | Vẽ từng frame bằng từng pixel | Đề xuất hoạt hình bằng AI, hoặc rig Blender: chuyển động đã duyệt, viền 1 px không đứt, điểm neo và socket trong JSON sprite sheet |
| Cùng chỉnh sửa | Không có | Dễ ghi đè lên nhau | Đồng bộ hai chiều trực tiếp với Aseprite, gộp theo từng nét vẽ |
| Chi phí | Mỗi lần gọi đều tính tiền API | Không tốn phí API | Công cụ cố định miễn phí; AI mặc định dùng gói miễn phí; ảnh trả phí luôn báo giá trước và tôn trọng trần chi phí mỗi ngày |
| Token | Claude phải xem cả bức ảnh mới đánh giá được | Mỗi lần sửa là một danh sách toạ độ dài | Mỗi thao tác một lệnh, phản hồi chữ ngắn, ảnh xem trước theo kích thước bạn chọn (0 = không có); khi render, chất lượng được báo bằng con số |
| Xuất file | Một file ảnh | Những gì Aseprite xuất được | Thêm sprite sheet kèm JSON, PNG in ấn, SVG, PDF, mẫu hạt, sticker |
| Không có Aseprite | Vẫn chạy | Không dùng được | Chạy được chỉ với Claude Code hoặc CLI |

**Điểm Squarel còn yếu:** chỉ dùng màu theo chỉ mục (tối đa 256 màu), canvas tối đa 256×256, không có group layer, tilemap, tag, slice hay blend mode. Rig Blender cần Blender 4.2 trở lên và hiện mới có một template (người nhìn ngang). Nếu chỉ cần một bức minh hoạ, MCP tạo ảnh đơn giản hơn; nếu chỉ cần Claude tự động hoá Aseprite, MCP Aseprite đơn giản hơn. Có thể dùng song song.

## Tài liệu

Tài liệu chi tiết hiện được viết bằng tiếng Việt.

| Chủ đề | Liên kết |
|---|---|
| Cài đặt từng bước | [docs/setup.md](docs/setup.md) |
| Launcher | [docs/launcher.md](docs/launcher.md) |
| Kiến trúc | [docs/architecture.md](docs/architecture.md) |
| Danh mục tool | [docs/tools.md](docs/tools.md) |
| Đồng bộ Aseprite | [docs/aseprite.md](docs/aseprite.md) |
| Provider ảnh | [docs/providers.md](docs/providers.md) |
| Chuẩn hoá pixel | [docs/pixel-pipeline.md](docs/pixel-pipeline.md) |
| Preset xuất file | [docs/export-presets.md](docs/export-presets.md) |
| Viết tích hợp | [docs/integrations.md](docs/integrations.md) |
| Build và phát hành | [docs/release.md](docs/release.md) |

## Cấu trúc project

```
src/core        thuật toán pixel (TypeScript thuần, không I/O)
src/store       project, version và proposal lưu trên file, khoá giữa các tiến trình
src/providers   Cloudflare · Retro Diffusion · local-sd · mock, router + ngân sách
src/tools       ~41 tool dùng chung cho MCP, CLI và bridge
src/mcp         MCP server stdio
src/bridge      WebSocket bridge + theo dõi file cho Aseprite
src/cli         giao diện dòng lệnh
launcher/       launcher cho Windows (Electron)
integrations/   extension Lua cho Aseprite + manifest tích hợp
services/       service Stable Diffusion chạy local (Python, tuỳ chọn)
.claude/skills  skill cho Claude Code
```

## Phát triển

| Lệnh | Việc |
|---|---|
| `pnpm check` | Typecheck + lint (Biome) + test (Vitest) |
| `pnpm --dir launcher check` | Tương tự, cho launcher |
| `pnpm --dir launcher build` rồi `pnpm --dir launcher e2e` | Test end-to-end cho launcher (Playwright) |
| `pnpm mcp` / `pnpm bridge` / `pnpm cli tools` | Chạy bằng tay MCP server, bridge hoặc CLI |
| `pnpm eval -- --provider mock` | Đánh giá chất lượng ảnh AI (provider thật cần `--yes`) |
| `pnpm docs:tools` | Sinh lại [docs/tools.md](docs/tools.md) |

## Đóng góp

Rất hoan nghênh issue và pull request. Vui lòng đọc [CONTRIBUTING.md](CONTRIBUTING.md) trước. Hãy báo lỗi bảo mật một cách riêng tư theo hướng dẫn trong [SECURITY.md](SECURITY.md). Các thay đổi được liệt kê trong [CHANGELOG.md](CHANGELOG.md).

## Giấy phép

Squarel Art là phần mềm tự do theo giấy phép [GNU General Public License v3.0 trở lên](LICENSE.md) (GPL-3.0-or-later).

- **Bạn được phép** dùng cho mọi mục đích, kể cả trong công việc và để kiếm tiền; bán những gì bạn làm ra bằng nó (sprite game, áo in, sticker…); đọc, sửa và chia sẻ lại.
- **Khi phân phối** Squarel Art hoặc bản đã sửa, bạn phải phát hành theo cùng giấy phép GPL và cung cấp mã nguồn.

Các bản phát hành tới v0.4.6 dùng giấy phép PolyForm Shield 1.0.0. Thư viện bên thứ ba giữ giấy phép riêng của chúng. Aseprite theo EULA riêng. Phần tóm tắt này không phải tư vấn pháp lý; [LICENSE.md](LICENSE.md) mới là văn bản có hiệu lực.
