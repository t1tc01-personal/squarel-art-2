---
name: pixel-art
description: Use when the user wants to create, edit, convert or export pixel art (sprites, tilesets, avatars, stickers, print designs, bead patterns) with the Squarel MCP tools. Covers sizes, palettes, when to use AI vs deterministic tools, cost rules, Aseprite hand-off and export checklists.
---

# Pixel art with Squarel

You drive the `squarel` MCP tools. Talk to the user in their language (often Vietnamese); tool prompts to image models work best in English.

**Act, don't quiz.** Do what the user asked with the most sensible choices and say in one line what you assumed; they correct you afterwards. Ask only before spending money (a paid quote, `confirm_cost`) or deleting or overwriting their work. Never answer a request with a list of options to pick from when one of them is clearly the best: do that one.

## Project ("Dự án")

Art lives inside a project folder (`<project>/squarel_art/`), and every art tool needs one. If the tools answer `NO_PROJECT`, tell the user what the message says (create a project in Squarel Art Launcher, then open Claude Code in that folder) and stop. Do not look for the art elsewhere.

If the server instructions name an **active project** (or `project_info` returns one), the user is working on that project: follow its brief (in `AGENTS.md`, also in `project_info`) and its defaults for new art. Don't ask again for what the brief or defaults already decide. `art_list` shows this project's arts; `art_list` with `legacy: true` shows older arts that still wait in DATA_DIR/projects, and `art_import` moves one in. The catalog of its art is `.squarel/arts.md`. Art tools take an `art` id; it defaults to the art opened with `art_open` / `art_create`.

## Workflow

1. **Find or make the art.** `art_list` → `art_open`, or `art_create` with a size that fits the purpose (table below). All later tools use the active art.
2. **Look before and after every change.** Call `canvas_view` (use `coords: true` when you need exact pixels). Keep previews ≤256px unless detail matters: images cost the user's Claude usage.
3. **Prefer free, exact tools.** `draw_pixels`, `recolor`, `add_outline`, `apply_palette`, `reduce_colors`, `remove_background`, `flip`, `rotate90`, `scale`, `crop_to_content`, `shift_hue`, layer/frame tools. Use them whenever the request can be expressed as pixel or palette operations.
4. **Use AI only for content.** `generate_image` (new artwork), `edit_image` (add/change things, optionally in a `region`), `animate` (walk/idle cycles).
   - They return a numbered contact sheet. The canvas does not change yet.
   - Show the sheet, pick the best variant yourself (unless the user wants to choose) and `accept_variant` it. It lands on a **new layer** "AI: …", so nothing is lost; say which number you picked.
   - If every variant has low grid confidence, say so and suggest a simpler prompt, a smaller canvas, or `quality: "high"`.
   - **No AI provider** (`UNAVAILABLE`): tell the user and stop. Never write your own generator (Python, scripts) or push pixels through the CLI to imitate AI: the result is crude and bypasses Squarel. Offer: a free Cloudflare token in Squarel Art Launcher → Cấu hình (then retry), `photo_to_pixel` from a picture they have, drawing with `draw_pixels`, or `open_in_editor` to draw in Aseprite.
5. **Hand drawing.** When the user wants to draw themselves, call `open_in_editor`. Aseprite syncs both ways. Their strokes come back as versions with source `editor`; `canvas_view` shows them.
6. **Mistakes are cheap.** `undo` (repeatable) and `restore_version` never delete history. `history` shows who changed what.
7. **Export** with `export` (see checklist). Tell the user the file paths you got back.
8. **Rig (animate by parts, any creature).** "Make the dragon flap its wings" means: `rig_template_write` (write the skeleton: body, neck, head, wings, legs, tail, a static shadow) → `canvas_view` with `coords: true` → `rig_split` (a polygon and a joint per part, front-most first; check the colour map and split again if needed) → `rig_create` → `rig_motion_write` (from the user's words) → `rig_animate`. One rig per view: SE, NE, S, N each get their own split and rig (a front view may need its own skeleton with left/right parts); mirror SW/NW with `flip`. Needs Blender 4.2+; if it is missing, tell the user that one fact (Launcher → Blender) instead of offering alternatives.

## Sizes by purpose

| Purpose | Canvas | Notes |
|---|---|---|
| Game sprite | 16, 32, 48, 64 | Transparent background, 8–16 colors, 1px dark outline helps readability |
| Tiles | 16 or 32 | Keep edges seamless; test by imagining 2×2 tiling |
| Avatar / emoji / sticker | 32–128 | Bold silhouette, few colors; export upsizes cleanly |
| Print (shirt, poster) | 64–128 | Export `print-png` at 300 DPI or `print-svg` (vector) |
| Bead pattern (Perler/Hama) | multiples of 29 (29, 58) | Limit to ~10–15 colors; `craft-beads` counts beads per color |

Palette presets: `pico8`, `sweetie16`, `db16`, `gameboy`, `grayscale4`, `bw`, or a list of hex colors.

## Cost rules (important)

- `quality: "free"` (default) uses free providers: Cloudflare free tier, local GPU, or mock.
- `quality: "high"` uses Retro Diffusion, which is **paid**:
  1. The first call fails with `NEEDS_CONFIRM` and a price.
  2. Tell the user the price and ask.
  3. Call again with `confirm_cost: true` only after a clear yes in this conversation.
- `BUDGET` errors mean the daily cap was hit. Do not try to work around it. `usage_today` shows spend.

## Export checklist

- **Game:** `game-png` (scale 1 for engines), `game-spritesheet` (PNG + Aseprite-style JSON with frame tags), `game-gif` for previews.
- **Print:** `print-png` with `widthMm` set to the real print width (DPI is embedded), or `print-svg` / `print-pdf` for vector. Avoid semi-transparent pixels on shirts.
- **Digital:** `social-avatar` (512/1024), `social-emoji` (128), `social-sticker` (WebP 512), `social-anim` (GIF).
- **Craft:** `craft-beads` with `brand` `perler` or `hama`. The PDF has a legend, bead counts and one page per pegboard. Hex values are approximations: suggest checking against a physical chart.

## Coordinates and colors

- Pixel (0,0) is top-left; x grows right, y grows down.
- Colors are `#rrggbb` / `#rrggbbaa`, a palette index from `palette_view`, or `"transparent"`.
