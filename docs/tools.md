# Danh mục tool (tự sinh)

> File này được sinh bởi `pnpm docs:tools` từ schema zod trong `src/tools`. Đừng sửa tay.

Tổng cộng **52 tool**. Mọi tool art đều nhận `art` (id của art trong dự án này, mặc định là art đang mở bằng art_open / art_create) nếu có liên quan.

## `art_list` — List arts

List the arts of the current project, most recently changed first. With legacy: true, list the older arts that still wait in DATA_DIR/projects (works outside a project too).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `legacy` | boolean |  | List the legacy arts in DATA_DIR/projects instead |

_chỉ đọc_

## `art_create` — Create art

Create a new pixel-art canvas in the current project and make it the active art. Width, height, purpose and palette default to the project's defaults. Typical sizes: game sprites 16/32/64, print 64–128, avatars/emoji 32–128, bead patterns 29/58 (pegboard multiples). Palette presets: pico8, sweetie16, db16, gameboy, grayscale4, bw.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `name` | string | ✓ |  |
| `width` | integer |  | Required unless the project has a default |
| `height` | integer |  | Required unless the project has a default |
| `purpose` | "game" \| "print" \| "digital" \| "craft" |  | Default: the project default, else game |
| `palette` | string \| string[] |  | Preset name or list of "#rrggbb" colors (default: the project default, else pico8) |
| `max_colors` | integer |  | Keep the palette at most this big |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `art_open` — Open art

Make an art the active one for later tool calls and show it.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

_chỉ đọc_

## `art_info` — Art info

Size, palette, layers, frames, head version and folder of an art (text only).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |

_chỉ đọc_

## `canvas_view` — View canvas

Render the canvas as an image so you can see it. Use grid/coords to point at exact pixels (x right, y down, 0-based). Keep size small to save context.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `size` | integer |  | Longest side in px (default 256) |
| `layer` | string |  | Show only this layer |
| `frame` | integer |  | Frame index (default 0) |
| `grid` | boolean |  |  |
| `coords` | boolean |  | Add rulers with pixel coordinates |

_chỉ đọc_

## `palette_view` — View palette

Show palette colors with their indices (index 0 is transparent and not shown).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |

_chỉ đọc_

## `project_info` — Project info

The current project ("Dự án": a folder whose squarel_art/ holds the arts of one game, sticker set or print): name, folder, description, brief, defaults for new art, repos, export folder and its arts.

_chỉ đọc_

## `art_import` — Import legacy art

Move an older art from DATA_DIR/projects (see art_list { legacy: true }) into the current project, with its whole history. The old copy is removed only after the new one is verified. The id gets a -2, -3… suffix when the project already has that id.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `slug` | string | ✓ | Id of the legacy art |

## `draw_pixels` — Draw pixels

Draw directly on a layer: set points, lines, rectangles, ellipses, flood fill. Coordinates are 0-based, x right, y down. Use canvas_view with coords first. Free and exact — prefer this for small, precise edits.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `layer` | string |  | Layer id or name (default: top layer) |
| `frame` | integer |  | Frame index (default 0) |
| `ops` | object[] | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `layer_add` — Add layer

Add an empty layer (on top, or above a given layer).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `name` | string | ✓ |  |
| `above` | string |  | Layer id or name (default depends on the tool) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `layer_remove` — Remove layer

Delete a layer (it stays recoverable through history/undo).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `layer` | string | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `layer_merge_down` — Merge layer down

Merge a layer into the one below it (e.g. after accepting an AI proposal).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `layer` | string | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `layer_reorder` — Reorder layer

Move a layer to an index (0 = bottom).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `layer` | string | ✓ |  |
| `to_index` | integer | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `layer_set` — Set layer properties

Rename, hide/show, change opacity (0-255) or lock a layer.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `layer` | string | ✓ |  |
| `name` | string |  |  |
| `visible` | boolean |  |  |
| `opacity` | integer |  |  |
| `locked` | boolean |  |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `frame_add` — Add frame

Append an animation frame (empty or copied from another frame).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `duration_ms` | integer |  |  |
| `copy_from` | integer |  | Frame index (default 0) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `frame_remove` — Remove frame

Delete an animation frame by index.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `frame` | integer | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `frame_set` — Set frame duration

Change how long a frame shows (ms).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `frame` | integer | ✓ |  |
| `duration_ms` | integer | ✓ |  |

## `palette_set_color` — Change palette color

Change one palette entry; every pixel using that index changes color.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `index` | integer | ✓ |  |
| `color` | string | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `recolor` — Recolor

Replace one color with another on one or all layers. Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `from` | string \| integer | ✓ | Color as "#rrggbb" / "#rrggbbaa", a palette index, or "transparent" |
| `to` | string \| integer | ✓ | Color as "#rrggbb" / "#rrggbbaa", a palette index, or "transparent" |
| `layer` | string |  | Only this layer (default all) |
| `tolerance` | number |  | OKLab distance to also catch similar shades (e.g. 0.05) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `apply_palette` — Apply palette

Map the artwork onto a palette preset (pico8, sweetie16, db16, gameboy, grayscale4, bw) or a list of colors, optionally with ordered dithering. Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `palette` | string \| string[] | ✓ |  |
| `dither` | boolean |  |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `reduce_colors` — Reduce colors

Reduce the artwork to at most n colors (perceptual k-means). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `n` | integer | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `add_outline` — Add outline

Draw a 1px outline around the visible sprite (outer) or along its inner edge. Written into the given layer (default top). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `color` | string \| integer | ✓ | Color as "#rrggbb" / "#rrggbbaa", a palette index, or "transparent" |
| `mode` | "outer" \| "inner" |  |  (mặc định `"outer"`) |
| `diagonal` | boolean |  | Also outline diagonally (thicker look) |
| `layer` | string |  | Layer id or name (default depends on the tool) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `remove_background` — Remove background

Clear the flat background color connected to the canvas edges. Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `layer` | string |  | Only this layer (default all) |
| `tolerance` | number |  |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `resize_canvas` — Resize canvas

Change canvas size without scaling the art (crop or pad around an anchor). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `width` | integer | ✓ |  |
| `height` | integer | ✓ |  |
| `anchor` | "center" \| "top-left" \| "top" \| "top-right" \| "left" \| "right" \| "bottom-left" \| "bottom" \| "bottom-right" |  |  (mặc định `"center"`) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `scale` — Scale artwork

Nearest-neighbor scale the whole artwork (integer factor or exact size). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `factor` | number |  |  |
| `width` | integer |  |  |
| `height` | integer |  |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `flip` — Flip

Mirror horizontally or vertically (one layer or all). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `axis` | "horizontal" \| "vertical" | ✓ |  |
| `layer` | string |  | Layer id or name (default depends on the tool) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `rotate90` — Rotate 90°

Rotate the whole canvas 90° clockwise or counter-clockwise. Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `direction` | "cw" \| "ccw" |  |  (mặc định `"cw"`) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `crop_to_content` — Crop to content

Trim empty borders (optionally keep padding). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `padding` | integer |  |  (mặc định `0`) |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `shift_hue` — Shift hue

Rotate the hue of all palette colors (or selected indices). Deterministic, instant and free (no AI).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `degrees` | number | ✓ |  |
| `indices` | integer[] |  |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `photo_to_pixel` — Photo → pixel art

Convert a local image (photo, drawing, screenshot) into pixel art without AI: resize, reduce colors, clean specks. Creates a new art or adds a layer to the active one. Free.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `path` | string | ✓ | Absolute path, or a file name inside DATA_DIR/inbox |
| `width` | integer | ✓ |  |
| `height` | integer |  | Default keeps the aspect ratio |
| `colors` | integer |  |  (mặc định `16`) |
| `palette` | string \| string[] |  | Force a preset or color list |
| `remove_background` | boolean |  |  (mặc định `false`) |
| `outline` | boolean \| string |  | 1 px outline around the subject once the background is removed: true = the darkest color, or a "#rrggbb". Default: on when the background was removed. |
| `as_new_project` | boolean |  |  (mặc định `true`) |
| `name` | string |  |  |
| `purpose` | "game" \| "print" \| "digital" \| "craft" |  | Purpose of a new art (default: the workspace default, else digital) |
| `art` | string |  | Target art when as_new_project is false |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `generate_image` — Generate pixel art (AI)

Generate pixel-art variants for the active art's canvas size. Results are cleaned to a true pixel grid and palette and stored as a PROPOSAL (canvas unchanged until accept_variant). quality "free" uses free providers (Cloudflare free tier / local GPU / mock). quality "high" uses Retro Diffusion (paid): the first call returns a price, ask the user, then call again with confirm_cost: true.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `prompt` | string | ✓ | Subject and style, in English for best results |
| `palette` | string \| string[] |  | "auto" (default), "doc" = current palette, a preset name, or colors |
| `max_colors` | integer |  |  (mặc định `16`) |
| `variants` | integer |  |  (mặc định `4`) |
| `quality` | "free" \| "high" |  |  (mặc định `"free"`) |
| `provider` | "cloudflare" \| "retrodiffusion" \| "local-sd" \| "mock" |  | Force a provider (normally chosen automatically) |
| `confirm_cost` | boolean |  | Required true for paid providers, after the user approved the quoted price |
| `seed` | integer |  |  |

_có thể tốn tiền_

## `edit_image` — Edit with AI

Change the current artwork from an instruction ("give him a red cape"), optionally only inside a rectangle. Output is cleaned and stored as a PROPOSAL; accept_variant adds it as a new layer. Prefer the free deterministic tools (recolor, add_outline, draw_pixels…) when they can do the job. quality "free" uses free providers (Cloudflare free tier / local GPU / mock). quality "high" uses Retro Diffusion (paid): the first call returns a price, ask the user, then call again with confirm_cost: true.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `instruction` | string | ✓ |  |
| `region` | object |  | Only change this rectangle (pixels outside stay untouched) |
| `keep_palette` | boolean |  | Snap the result to the current palette (mặc định `true`) |
| `strength` | number |  |  (mặc định `0.6`) |
| `variants` | integer |  |  (mặc định `2`) |
| `quality` | "free" \| "high" |  |  (mặc định `"free"`) |
| `provider` | "cloudflare" \| "retrodiffusion" \| "local-sd" \| "mock" |  | Force a provider (normally chosen automatically) |
| `confirm_cost` | boolean |  | Required true for paid providers, after the user approved the quoted price |
| `frame` | integer |  |  (mặc định `0`) |

_có thể tốn tiền_

## `animate` — Animate with AI

Generate an animation (walk cycle, idle, attack…) at the canvas size. Stored as a PROPOSAL; accept_variant adds the frames on a new layer. Needs a provider that can animate (quality "high" = Retro Diffusion, or provider "mock" for testing). quality "free" uses free providers (Cloudflare free tier / local GPU / mock). quality "high" uses Retro Diffusion (paid): the first call returns a price, ask the user, then call again with confirm_cost: true.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `prompt` | string | ✓ | What the character looks like |
| `action` | string | ✓ | e.g. "walking", "idle", "attack" |
| `frames` | integer |  |  (mặc định `4`) |
| `direction` | string |  |  |
| `variants` | integer |  |  (mặc định `1`) |
| `quality` | "free" \| "high" |  |  (mặc định `"free"`) |
| `provider` | "cloudflare" \| "retrodiffusion" \| "local-sd" \| "mock" |  | Force a provider (normally chosen automatically) |
| `confirm_cost` | boolean |  | Required true for paid providers, after the user approved the quoted price |

_có thể tốn tiền_

## `accept_variant` — Accept AI variant

Put a proposal variant onto the canvas as a NEW layer (never overwrites existing pixels). Animation proposals fill frames on that layer, adding frames if needed.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `proposal` | string | ✓ |  |
| `variant` | integer | ✓ |  |
| `layer_name` | string |  |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `discard_proposal` — Discard proposal

Mark an AI proposal as discarded (files are kept for reference).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `proposal` | string | ✓ |  |

## `proposal_list` — List proposals

List AI proposals of an art (open ones first).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `status` | "open" \| "accepted" \| "discarded" |  |  |

_chỉ đọc_

## `history` — History

List recent versions (newest first) with who changed what.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `limit` | integer |  |  (mặc định `15`) |

_chỉ đọc_

## `undo` — Undo

Go back one step. Creates a new version with the previous content; history is never lost (call again to keep going back).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `restore_version` — Restore version

Bring back any earlier version (as a new version on top).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `version` | string | ✓ |  |
| `preview` | integer |  | Size (px, longest side) of the preview image returned; 0 = no image. Default 256. |

## `export_presets` — Export presets

List export presets and their options, grouped by purpose (game, print, digital, craft).

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `purpose` | "game" \| "print" \| "digital" \| "craft" |  |  |

_chỉ đọc_

## `export` — Export files

Write production-ready files to the art exports/ folder: sprite sheets + JSON, GIF, 300-DPI print PNG, SVG, PDF, avatars, WebP stickers, bead patterns. When the art belongs to a workspace with an export folder, the files are also copied there. Returns absolute file paths.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `preset` | string | ✓ | One of: game-png, game-spritesheet, game-gif, print-png, print-svg, print-pdf, social-avatar, social-emoji, social-sticker, social-anim, craft-beads |
| `options` | object |  |  |
| `name` | string |  | Base file name (default: art id) |

## `open_in_editor` — Open in Aseprite

Show the art in Aseprite for hand drawing. Changes made there sync back automatically (with the Squarel extension) or when the file is saved.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |

## `usage_today` — Image API usage

Spend on image providers today / this month, Cloudflare free neurons left, daily cap, configured providers.

_chỉ đọc_

## `rig_create` — Create a Blender rig

Rig a parts art (one layer per part, named like its skeleton: torso, head, arm_f_upper… for humanoid-side) in Blender, or start from a grey mannequin. A picture drawn in one piece: rig_split it first (any skeleton from rig_template_write). Far-side limbs are derived when missing. Needs Blender 4.2+.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `mannequin` | object |  | Create a new grey mannequin parts art of this height instead of using `art`. |
| `template` | string |  | Skeleton (rig_templates lists them). Default: the one rig_split used, else humanoid-side. |
| `rebuild` | boolean |  | Rebuild an existing rig from scratch (the old rig.blend goes to rig/history/). |

## `rig_render` — Render the rig

Render every animation in the rig (including ones edited in Blender) into the sprites art: clean 1 px outline, pivot and sockets in meta. Hand touch-ups on other layers are kept.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `preview` | integer |  | Size (px, longest side) of a sprite-sheet preview; 0 = none (default). (mặc định `0`) |

## `rig_animate` — Animate the rig

Add motions written for this art (rig_motion_write; listed by rig_motions) to the rig, change their speed/amplitude, or remove animations; then re-render the sprites. Animations edited by hand in Blender are protected unless overwrite is true.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `add` | object[] |  |  |
| `remove` | string[] |  | Animation names to delete |
| `set` | object[] |  | Change speed/amplitude of existing animations |
| `overwrite` | boolean |  | Allow set to replace an animation edited in Blender |
| `preview` | integer |  | Size (px, longest side) of a sprite-sheet preview; 0 = none (default). (mặc định `0`) |

## `rig_motions` — List rig motions

List this art's own motions (rig/motions/*.json, usable with rig_animate) and the example motions (read them with rig_motion_write example) for a rig template.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `template` | string |  |  |
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |

_chỉ đọc_

## `rig_motion_write` — Write a rig motion

Write a motion for this art's rig from the user's request (every motion rig_animate uses comes from here), or with `example` read an example motion (walk, run, idle, jump, attack-slash, hurt) to learn the format; for a standard move, start from the example and adapt it. Angles are degrees in the picture plane, clockwise positive; the character faces right; rest pose = as drawn, limbs hanging down. Upper arm/leg negative = forward; knees ≥ 0, elbows ≤ 0. Limits: knee -5..150, elbow -150..5, head ±45, torso ±90, upper leg -120..90, upper arm -230..130. `bob` lifts the body in px. Key frame 0 must list every part; 12 fps; 4–12 keys: block the extreme poses first, then breakdowns, with anticipation and follow-through. A loop ends near its first pose. Read the pose sheet and warnings, fix and write again (at most 3 rounds), then apply it with rig_animate right away and show the result. Another skeleton (rig_template_write): key its own part ids within its limits; wings flap about ±20–35°, tails sway ±10°.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `example` | string |  | Motion id to read as an example (library or this art) |
| `prompt` | string |  | The user's request, stored with the motion |
| `motion` | object |  |  |
| `overwrite` | boolean |  | Replace a motion made by hand with the same id |

## `rig_open` — Open the rig in Blender

Open this art's rig.blend in the Blender window (a sprites art opens its parts rig), optionally on one animation, to pose by hand. Saving in Blender re-renders the sprites; while it is open, rig changes from Squarel that would save rig.blend are refused.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `animation` | string |  | Animation to show (default: whatever the file had) |

## `rig_templates` — List rig templates

List rig templates and the layer names a parts art needs for each.

_chỉ đọc_

## `rig_template_write` — Write a rig skeleton

Write the skeleton (rig template) for any creature: dragon, horse, slime, bird… Then rig_split cuts the art into these parts and rig_create rigs it. With `example` read a built-in skeleton to learn the format. Each part: id (lowercase, a-z0-9_), parent (null = hangs from the root), joint rule (top/bottom/hip; rig_split gives the real joint points), order (draw order, higher = in front), static: true for a shadow or anything that must stay on the ground. `root`: the body part everything hangs from. `ground`: the parts that touch the ground (feet; they set the pivot). `limits`: degrees each part may turn, relative to its parent. Name parts by role: torso, neck, head, jaw, wing_f/wing_b (near/far side), leg_f/leg_b, tail_1..tail_3, shadow. A front view (S/N) usually needs its own skeleton with left/right parts (wing_l, wing_r). Saved in the project (.squarel/rig-templates/<id>.json) and shared by every view of the creature. Decide the parts yourself from the picture.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `example` | string |  | Built-in skeleton id to read as an example |
| `template` | object |  | The skeleton, schema 1 |
| `overwrite` | boolean |  | Replace this project's skeleton with the same id |

## `rig_split` — Cut a picture into rig parts

Cut a picture drawn in one piece (an AI image, a photo conversion) into a parts art with one layer per skeleton part, ready for rig_create. The picture itself is not changed; the parts art is "<art>-parts" (splitting again updates it). First look at the art with canvas_view (coords: true, size ≥ 512). For each part give a polygon around it and its joint (where it turns: shoulder of a wing, base of the neck or tail, hip of a leg), in art pixels. List parts front-most first: a pixel goes to the first polygon holding its centre; pixels no polygon holds go to the nearest part. Each parent also keeps its child pixels within `overlap` px of the joint, so turning opens no hole. Check the returned colour map yourself and split again with better polygons when a part took pixels it should not.

| Tham số | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `art` | string |  | Art id in this project. Defaults to the art opened with art_open / art_create. |
| `template` | string | ✓ | Skeleton id (rig_template_write / rig_templates) |
| `parts` | object[] | ✓ |  |
| `overlap` | integer |  |  (mặc định `4`) |
| `into` | string |  | Name of the parts art (default "<art>-parts") |

## Preset xuất file

| id | Mục đích | Mô tả | Tuỳ chọn |
|---|---|---|---|
| `game-png` | game | PNG (transparent), one file per frame | `scale`=1 |
| `game-spritesheet` | game | Sprite sheet PNG + Aseprite-style JSON (array) | `scale`=1, `columns` |
| `game-gif` | game | Animated GIF | `scale`=4 |
| `print-png` | print | Print PNG (nearest-neighbor upscale, DPI embedded) | `widthMm`=300, `dpi`=300, `frame`=0 |
| `print-svg` | print | SVG vector (crisp at any size) | `widthMm`, `frame`=0 |
| `print-pdf` | print | Vector PDF sized for print | `widthMm`=200, `marginMm`=10, `frame`=0 |
| `social-avatar` | digital | Square avatar PNG | `size`=512, `frame`=0 |
| `social-emoji` | digital | Emoji PNG 128×128 | `size`=128, `frame`=0 |
| `social-sticker` | digital | Sticker WebP 512×512 | `size`=512, `frame`=0 |
| `social-anim` | digital | Animated GIF for chat/social | `scale`=8 |
| `craft-beads` | craft | Fuse-bead pattern PDF + CSV (Perler/Hama), split into pegboards | `brand`="perler", `boardSize`=29, `frame`=0 |
