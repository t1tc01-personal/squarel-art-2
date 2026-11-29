<div align="center">

<img src="docs/images/logo.svg" alt="Squarel Art logo" width="96" height="96">

# Squarel Art

**Pixel art you can talk to.** Create, edit and export real pixel art by chatting with Claude Code, then finish it by hand in Aseprite. Both sides stay in sync.

[![CI](https://github.com/t1tc01-personal/squarel-art-2/actions/workflows/ci.yml/badge.svg)](https://github.com/t1tc01-personal/squarel-art-2/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/t1tc01-personal/squarel-art-2?include_prereleases&sort=semver)](https://github.com/t1tc01-personal/squarel-art-2/releases)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE.md)
![Node ≥ 22.18](https://img.shields.io/badge/node-%E2%89%A5%2022.18-339933?logo=node.js&logoColor=white)
![Platform: Windows](https://img.shields.io/badge/launcher-Windows-0078D4?logo=windows&logoColor=white)

**English** · [Tiếng Việt](README.vi.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

<img src="docs/launcher/screens/app-home.png" alt="Squarel Art Launcher: home screen with the connections panel" width="820">

</div>

## Why Squarel

- **40+ MCP tools for Claude Code.** Draw pixels directly, or use deterministic, free operations: recolor, outline, palettes, color reduction, background removal, flip, rotate, crop, scale. Turn photos into pixel art. Generate, edit and animate with AI.
- **Real pixel art, every time.** Every AI image goes through a pixel normalizer: grid detection → the most common color per cell → palette snapping in OKLab → transparent background.
- **AI never overwrites your work.** AI results arrive as numbered proposals. Only the variant you pick is added, as a new layer. Every step is versioned and undoable.
- **Two-way live sync with Aseprite.** Claude's edits appear in Aseprite as a single undo step; your strokes flow back within half a second. Concurrent edits are merged without losing a stroke.
- **Production-ready exports.** Sprite sheets with Aseprite-style JSON, GIF, 300 DPI print PNG, SVG, PDF, avatars, emoji, WebP stickers, and Perler/Hama bead patterns with bead counts and pegboard splits.
- **Cost under control.** Chat runs on your Claude plan. AI images default to the Cloudflare Workers AI free tier, your own GPU, or an offline `mock`. Paid Retro Diffusion always quotes a price first, waits for your approval and respects a daily cap.

## See the difference

**1. The outline stays unbroken while limbs rotate.** The same Blender pose, rendered straight (left) and through Squarel (right). Green marks edge pixels that lost their outline.

<img src="docs/images/showcase/outline.png" alt="Knight running: rendered straight has gaps in the outline, Squarel has none" width="552">

| Edge pixels without an outline | Run (8 frames) | Attack (10 frames) |
|---|---|---|
| Rendered straight from Blender | 91 | 112 |
| Squarel | **0** | **0** |

**2. AI images become real pixel art.** A real FLUX image from Cloudflare Workers AI: 1024×1024 px, 43,548 colors, and no actual pixel grid. Left: simply resized to 64×64 (1,016 colors, blurry edges). Right: Squarel at 64×64 with `max_colors: 32` (29 colors, one clean color per pixel).

<img src="docs/images/showcase/ai-pixel.png" alt="The same AI knight: resized down is blurry, Squarel is crisp" width="820">

`generate_image` defaults to 16 colors; at that setting thin details such as the plume can drop out, so raise `max_colors` for busy subjects.

**3. Photos become pixel art, free and without AI.** `photo_to_pixel` at 96 px wide with its default 16 colors. The photo (left) becomes a 96×144 piece (right) that still reads as the tower, the mist and the red berries. No image API, no cost, the same result every time.

<img src="docs/images/showcase/photo-pixel.png" alt="A photo of red berries in front of a misty tower, and the same scene as 16-color pixel art" width="792">

A mountain lake with the same settings:

<img src="docs/images/showcase/photo-pixel-lake.png" alt="A photo of a turquoise mountain lake under snowy peaks, and the same scene as 16-color pixel art" width="792">

More photos with the same settings, background kept:

<img src="docs/images/showcase/photo-pixel-more.png" alt="A cat on a pink backdrop, a cat on snow, an apple, a grey cat and a Bronzino portrait, each next to its 16-color pixel version" width="600">

<sub>Cat on snow, apple, grey cat and portrait: Wikimedia Commons photos by Von.grzanka (CC BY-SA 3.0), robin_24 (CC BY 2.0) and Theopolisme (CC BY-SA 3.0); Bronzino portrait, public domain (Cleveland Museum of Art); details in [CREDITS.md](docs/images/showcase/CREDITS.md).</sub>

**4. Animation that is ready for the game.** The attack as exported, with the data a programmer needs drawn on top: green is the pivot at the feet, yellow the hand (`grip`), cyan the sword tip (`tip`).

<img src="docs/images/showcase/sheet.png" alt="Ten attack frames with pivot, grip and tip markers" width="820">

All of it is in the sprite sheet JSON, per frame:

```json
"meta": { "pivot": { "x": 36, "y": 51 } },
"frames": [{ "filename": "knight-sprites 0.png", "sockets": { "grip": { "x": 43.6, "y": 35.6 }, "tip": { "x": 54.2, "y": 25 } } }]
```

Rebuild these images with `pnpm showcase` (needs Blender 4.2+).

## Quick start

### Option A: the Windows launcher (no terminal needed)

1. Download `Squarel-Art-Launcher-Setup-X.Y.Z.exe` from [Releases](https://github.com/t1tc01-personal/squarel-art-2/releases).
2. Run it. The installer is not code-signed yet: if SmartScreen stops it, choose **More info → Run anyway**.
3. Follow the 4-step setup: install Git/Node/pnpm (via `winget`, in a visible window where you answer every prompt yourself), get Squarel, fill in `.env`, register with Claude Code.

The launcher then keeps the bridge running, shows which Aseprite and Claude Code sessions are connected, opens Aseprite, runs health checks and updates everything from GitHub Releases. See [docs/launcher.md](docs/launcher.md).

### Option B: from source

Requirements: Node.js ≥ 22.18 (tested on Node 24), pnpm, Claude Code. Optional: Aseprite 1.3+, a Cloudflare account, a Retro Diffusion key, Python + an NVIDIA GPU for [services/local-sd](services/local-sd/README.md).

```powershell
git clone https://github.com/t1tc01-personal/squarel-art-2.git
cd squarel-art-2
pnpm install
Copy-Item .env.example .env   # then edit .env
pnpm check
```

| Variable | Meaning |
|---|---|
| `DATA_DIR` | Logs, usage and any older art. Art itself lives in each project's `squarel_art/` folder: back up the project folders (for example with git) |
| `IMAGE_PROVIDER` | `cloudflare` (default), `local-sd`, or `mock` (offline, for trying things out) |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → AI → Workers AI → *Use REST API*. The token needs Workers AI access |
| `RETRO_DIFFUSION_API_KEY` | Optional. Used only for `quality: "high"` |
| `IMAGE_DAILY_BUDGET_USD` | Daily cap for paid images (default 1) |
| `ASEPRITE_PATH` | Path to `Aseprite.exe` |

The full step-by-step guide (Cloudflare keys, building Aseprite, troubleshooting) is in [docs/setup.md](docs/setup.md).

## Using it with Claude Code

Open Claude Code **in this repository**. `.mcp.json` already declares the `squarel` server, and Claude Code asks once whether to allow it. The skills in `.claude/skills/` teach Claude the workflow. Things you can say:

- `/pixel-new a 32×32 knight for a game, PICO-8 palette`
- "add a black outline", "make the shirt blue", "reduce to 8 colors", "undo"
- `/pixel-from-photo cat.jpg as a 48px avatar` (drop the photo into `DATA_DIR\inbox`)
- `/pixel-export print on a 30 cm t-shirt`, or "export a Hama bead pattern"

To use the server from any project:

```powershell
claude mcp add squarel --scope user -- node <repo>\src\mcp\index.ts
```

## Drawing by hand in Aseprite

```powershell
pnpm aseprite:pack   # builds squarel.aseprite-extension; double-click it to install
```

Claude Code starts the bridge at `ws://127.0.0.1:4321/bridge`. To draw without Claude Code open, run `pnpm bridge`. In Aseprite, use **File → Squarel → Open art…**, or just ask Claude to "open it in Aseprite". Don't own Aseprite? `pnpm aseprite:build` builds it from source for personal use (the Aseprite EULA forbids redistributing that build). Details: [docs/aseprite.md](docs/aseprite.md).

## Squarel vs. other MCP servers

Most pixel-art setups for Claude use one of two kinds of MCP server:

- **Image-generation MCPs** wrap an image API (DALL·E, Stable Diffusion, Replicate and the like) and return a picture for a prompt.
- **Aseprite MCPs** such as [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp) and [willibrandon/pixel-mcp](https://pkg.go.dev/github.com/willibrandon/pixel-mcp) let **Claude drive Aseprite**.

Squarel owns **the whole path from idea to finished file**, and Aseprite is where you draw by hand.

| | Image-generation MCP | Aseprite MCP | Squarel |
|---|---|---|---|
| Making images | A picture that only looks pixelated: soft edges, off-grid pixels, hundreds of colors | Claude places pixels by coordinate | AI drafts snapped to a real pixel grid and palette; photo → pixel art; exact drawing tools |
| Small edits | Generate again and hope | Pixel by pixel | Free, deterministic tools: recolor, outline, palette, color reduction, flip, crop… |
| Safety of your work | Each result is a new file | Claude edits the file directly | Proposals only; picked variants become new layers; full version history and undo |
| Animation | Frames generated one by one, so the character drifts between frames | Every frame drawn pixel by pixel | AI animation proposals, or a Blender rig: reviewed motions, an unbroken 1 px outline, pivot and sockets in the sprite sheet JSON |
| Editing together | Not possible | Easy to overwrite each other | Live two-way sync with Aseprite, merged stroke by stroke |
| Cost | Every call is billed by the API | No API fees | Deterministic tools are free; AI defaults to a free tier; paid images quote a price first and respect a daily cap |
| Tokens | Claude has to look at each full image to judge it | Long coordinate lists for every edit | One call per operation, short text replies, a preview size you choose (0 = none); renders report quality as numbers |
| Exports | One image file | What Aseprite exports | Plus sprite sheets with JSON, print PNG, SVG, PDF, bead patterns, stickers |
| Without Aseprite | Works | Doesn't work | Works with Claude Code or the CLI alone |

**Where Squarel is weaker:** indexed color only (≤ 256 colors), canvas ≤ 256×256, no group layers, tilemaps, tags, slices or blend modes. The Blender rig needs Blender 4.2+ and has one template so far (a side-view humanoid). For a one-off illustration, an image-generation MCP is simpler; if you only need Claude to automate Aseprite, an Aseprite MCP is simpler. They can be used side by side.

## Documentation

The detailed docs are currently written in Vietnamese.

| Topic | Link |
|---|---|
| Step-by-step setup | [docs/setup.md](docs/setup.md) |
| Launcher | [docs/launcher.md](docs/launcher.md) |
| Architecture | [docs/architecture.md](docs/architecture.md) |
| Tool reference | [docs/tools.md](docs/tools.md) |
| Aseprite sync | [docs/aseprite.md](docs/aseprite.md) |
| Image providers | [docs/providers.md](docs/providers.md) |
| Pixel normalizer | [docs/pixel-pipeline.md](docs/pixel-pipeline.md) |
| Export presets | [docs/export-presets.md](docs/export-presets.md) |
| Writing an integration | [docs/integrations.md](docs/integrations.md) |
| Building and releasing | [docs/release.md](docs/release.md) |

## Project layout

```
src/core        pixel algorithms (pure TypeScript, no I/O)
src/store       file-based projects, versions and proposals, with cross-process locks
src/providers   Cloudflare · Retro Diffusion · local-sd · mock, router + budget
src/tools       ~41 tools shared by MCP, CLI and bridge
src/mcp         MCP stdio server
src/bridge      WebSocket bridge + file watcher for Aseprite
src/cli         command-line interface
launcher/       Windows launcher (Electron)
integrations/   Aseprite Lua extension + integration manifests
services/       optional local Stable Diffusion service (Python)
.claude/skills  Claude Code skills
```

## Development

| Command | What it does |
|---|---|
| `pnpm check` | Typecheck + lint (Biome) + tests (Vitest) |
| `pnpm --dir launcher check` | The same for the launcher |
| `pnpm --dir launcher build` then `pnpm --dir launcher e2e` | Launcher end-to-end tests (Playwright) |
| `pnpm mcp` / `pnpm bridge` / `pnpm cli tools` | Run the MCP server, the bridge or the CLI by hand |
| `pnpm eval -- --provider mock` | Evaluate AI image quality (real providers need `--yes`) |
| `pnpm docs:tools` | Regenerate [docs/tools.md](docs/tools.md) |

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

Squarel Art is free software, licensed under the [GNU General Public License v3.0 or later](LICENSE.md) (GPL-3.0-or-later).

- **You may** use it for any purpose, including at work and commercially, sell what you make with it (game sprites, printed shirts, stickers…), study and modify it, and share it.
- **If you distribute** Squarel Art or a modified version, you must license it under the GPL too and provide its source code.

Releases up to v0.4.6 were published under PolyForm Shield 1.0.0. Third-party libraries keep their own licenses. Aseprite is covered by its own EULA. This summary is not legal advice; [LICENSE.md](LICENSE.md) is the binding text.
