<div align="center">

<img src="docs/images/logo.svg" alt="Squarel Art logo" width="96" height="96">

# Squarel Art

**話しかけて作るピクセルアート。** Claude Code とチャットしながら、本格的なピクセルアートの作成・編集・書き出しを行い、仕上げは Aseprite で手描きできます。両者は常に同期されます。

[![CI](https://github.com/t1tc01-personal/squarel-art-2/actions/workflows/ci.yml/badge.svg)](https://github.com/t1tc01-personal/squarel-art-2/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/t1tc01-personal/squarel-art-2?include_prereleases&sort=semver)](https://github.com/t1tc01-personal/squarel-art-2/releases)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE.md)
![Node ≥ 22.18](https://img.shields.io/badge/node-%E2%89%A5%2022.18-339933?logo=node.js&logoColor=white)
![Platform: Windows](https://img.shields.io/badge/launcher-Windows-0078D4?logo=windows&logoColor=white)

[English](README.md) · [Tiếng Việt](README.vi.md) · **日本語** · [简体中文](README.zh-CN.md) · [한국어](README.ko.md)

<img src="docs/launcher/screens/app-home.png" alt="Squarel Art Launcher: home screen with the connections panel" width="820">

</div>

## Squarel の特長

- **Claude Code 向けの 40 以上の MCP ツール。** ピクセルを直接描画できるほか、再配色、アウトライン、パレット、減色、背景除去、反転、回転、トリミング、拡大縮小といった、無料で結果が決まる処理を利用できます。写真のピクセルアート化や、AI による生成・編集・アニメーションにも対応しています。
- **いつでも本物のピクセルアート。** AI が生成したすべての画像は、ピクセル正規化パイプラインを通ります。グリッド検出 → セルごとの最頻色 → OKLab でのパレットスナップ → 背景の透過、という流れです。
- **AI があなたの作品を上書きすることはありません。** AI の結果は番号付きの提案として届き、選んだバリエーションだけが新しいレイヤーとして追加されます。すべての操作はバージョン管理され、元に戻せます。
- **Aseprite との双方向ライブ同期。** Claude の編集は Aseprite 上で 1 回の取り消し操作としてまとまって反映され、あなたの描いたストロークは 0.5 秒以内に戻ってきます。同時に編集してもストロークを失わずにマージされます。
- **そのまま使える書き出し。** Aseprite 形式の JSON 付きスプライトシート、GIF、300 DPI の印刷用 PNG、SVG、PDF、アバター、絵文字、WebP ステッカー、ビーズ数やペグボード分割付きの Perler/Hama ビーズパターンに対応しています。
- **コストを抑えられます。** チャットはお使いの Claude プランで動作します。AI 画像は、既定で Cloudflare Workers AI の無料枠、お手元の GPU、またはオフラインの `mock` を使います。有料の Retro Diffusion は、必ず先に料金を提示し、あなたの承認を待ってから実行し、1 日あたりの上限も守ります。

## 違いを見る

**1. 手足が回転してもアウトラインが途切れない。** Blender の同じポーズを、そのままレンダリングしたもの（左）と Squarel を通したもの（右）。緑はアウトラインが失われた縁のピクセルです。

<img src="docs/images/showcase/outline.png" alt="走る騎士: そのままのレンダーはアウトラインが途切れ、Squarel は途切れない" width="552">

| アウトラインのない縁のピクセル | 走り（8 フレーム） | 攻撃（10 フレーム） |
|---|---|---|
| Blender からそのままレンダー | 91 | 112 |
| Squarel | **0** | **0** |

**2. AI 画像が本物のピクセルアートになる。** Cloudflare Workers AI の FLUX で生成した実際の画像: 1024×1024 px、43,548 色で、本物のピクセルグリッドはありません。左: 64×64 に単純縮小（1,016 色、ぼやけた輪郭）。右: Squarel で 64×64、`max_colors: 32`（29 色、1 ピクセル 1 色）。

<img src="docs/images/showcase/ai-pixel.png" alt="同じ AI の騎士: 単純縮小はぼやけ、Squarel はくっきり" width="820">

`generate_image` の既定は 16 色です。その設定では羽飾りのような細部が消えることがあるので、描き込みの多い題材では `max_colors` を上げてください。

**3. 写真がピクセルアートに。無料で AI も不要。** `photo_to_pixel` を幅 96 px、既定の 16 色で使用。写真（左）が 96×144 の作品（右）になり、塔、霧、赤い実がそのまま見て取れます。画像 API は使わず、費用はかからず、何度実行しても同じ結果になります。

<img src="docs/images/showcase/photo-pixel.png" alt="霧の中の塔を背にした赤い実の写真と、同じ風景の 16 色ピクセルアート" width="792">

同じ設定で山の湖も:

<img src="docs/images/showcase/photo-pixel-lake.png" alt="雪山の下のターコイズ色の湖の写真と、同じ風景の 16 色ピクセルアート" width="792">

同じ設定で背景を残したまま、ほかの写真も:

<img src="docs/images/showcase/photo-pixel-more.png" alt="ピンクの背景の猫、雪の上の猫、りんご、灰色の猫、ブロンズィーノの肖像画と、それぞれの 16 色ピクセル版" width="600">

<sub>雪の上の猫・りんご・灰色の猫・肖像画: Wikimedia Commons の写真（Von.grzanka, CC BY-SA 3.0／robin_24, CC BY 2.0／Theopolisme, CC BY-SA 3.0）、ブロンズィーノの肖像画はパブリックドメイン（クリーブランド美術館）。詳細は [CREDITS.md](docs/images/showcase/CREDITS.md)。</sub>

**4. そのままゲームに使えるアニメーション。** 書き出した攻撃モーションに、プログラマーが必要とするデータを重ねて表示しています。緑は足元のピボット、黄色は手（`grip`）、水色は剣先（`tip`）です。

<img src="docs/images/showcase/sheet.png" alt="ピボット・グリップ・剣先の印が付いた攻撃の 10 フレーム" width="820">

これらはすべて、スプライトシート JSON にフレームごとに入っています。

```json
"meta": { "pivot": { "x": 36, "y": 51 } },
"frames": [{ "filename": "knight-sprites 0.png", "sockets": { "grip": { "x": 43.6, "y": 35.6 }, "tip": { "x": 54.2, "y": 25 } } }]
```

これらの画像は `pnpm showcase` で作り直せます（Blender 4.2 以降が必要）。

## クイックスタート

### オプション A: Windows ランチャー（ターミナル不要）

1. [Releases](https://github.com/t1tc01-personal/squarel-art-2/releases) から `Squarel-Art-Launcher-Setup-X.Y.Z.exe` をダウンロードします。
2. 実行します。インストーラーはまだコード署名されていません。SmartScreen に止められた場合は、**詳細情報 → 実行** を選んでください。
3. 4 ステップのセットアップに従います。Git/Node/pnpm のインストール（`winget` を使い、表示されるウィンドウ上で、すべての確認にご自身で答えます）、Squarel の取得、`.env` の入力、Claude Code への登録です。

その後はランチャーがブリッジを常時稼働させ、接続中の Aseprite と Claude Code のセッションを表示し、Aseprite の起動、ヘルスチェック、GitHub Releases からの一括アップデートを行います。詳しくは [docs/launcher.md](docs/launcher.md) をご覧ください。

### オプション B: ソースから

必要なもの: Node.js ≥ 22.18（Node 24 で動作確認済み）、pnpm、Claude Code。任意: Aseprite 1.3 以上、Cloudflare アカウント、Retro Diffusion のキー、[services/local-sd](services/local-sd/README.md) 用の Python と NVIDIA GPU。

```powershell
git clone https://github.com/t1tc01-personal/squarel-art-2.git
cd squarel-art-2
pnpm install
Copy-Item .env.example .env   # その後 .env を編集
pnpm check
```

| 変数 | 説明 |
|---|---|
| `DATA_DIR` | ログ、使用量、旧アートの保存先。アート本体は各プロジェクトの `squarel_art/` フォルダにあります。プロジェクトフォルダ（例: git）をバックアップしてください |
| `IMAGE_PROVIDER` | `cloudflare`（既定）、`local-sd`、または `mock`（オフライン、お試し用） |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Cloudflare ダッシュボード → AI → Workers AI → *Use REST API*。トークンには Workers AI へのアクセス権が必要です |
| `RETRO_DIFFUSION_API_KEY` | 任意。`quality: "high"` のときだけ使われます |
| `IMAGE_DAILY_BUDGET_USD` | 有料画像の 1 日あたりの上限（既定は 1） |
| `ASEPRITE_PATH` | `Aseprite.exe` へのパス |

詳しい手順（Cloudflare のキー、Aseprite のビルド、トラブルシューティング）は [docs/setup.md](docs/setup.md) にあります。

## Claude Code での使い方

**このリポジトリで** Claude Code を開いてください。`.mcp.json` に `squarel` サーバーがすでに宣言されており、Claude Code が一度だけ許可するかどうかを尋ねます。`.claude/skills/` にあるスキルが、Claude に作業の流れを教えます。次のように話しかけてみてください。

- `/pixel-new ゲーム用の 32×32 の騎士、PICO-8 パレットで`
- 「黒いアウトラインを付けて」「シャツを青くして」「8 色に減色して」「元に戻して」
- `/pixel-from-photo cat.jpg を 48px のアバターにして`（写真は `DATA_DIR\inbox` に置いてください）
- `/pixel-export 30 cm の T シャツにプリントする用`、または「Hama ビーズのパターンを書き出して」

任意のプロジェクトからこのサーバーを使うには、次のコマンドを実行します。

```powershell
claude mcp add squarel --scope user -- node <repo>\src\mcp\index.ts
```

## Aseprite で手描きする

```powershell
pnpm aseprite:pack   # squarel.aseprite-extension をビルドします。ダブルクリックでインストールできます
```

Claude Code がブリッジを `ws://127.0.0.1:4321/bridge` で起動します。Claude Code を開かずに描きたい場合は `pnpm bridge` を実行してください。Aseprite では **File → Squarel → Open art…** を選ぶか、Claude に「Aseprite で開いて」と頼むだけです。Aseprite をお持ちでない場合は、`pnpm aseprite:build` で個人利用向けにソースからビルドできます（Aseprite の EULA により、そのビルドを再配布することは禁止されています）。詳細: [docs/aseprite.md](docs/aseprite.md)

## Squarel と他の MCP サーバーの違い

Claude でピクセルアートを作るときは、たいてい次のどちらかの MCP サーバーを使います。

- **画像生成 MCP:** 画像 API（DALL·E、Stable Diffusion、Replicate など）をラップし、プロンプトから画像を返します。
- **Aseprite MCP:** [diivi/aseprite-mcp](https://github.com/diivi/aseprite-mcp) や [willibrandon/pixel-mcp](https://pkg.go.dev/github.com/willibrandon/pixel-mcp) など。**Claude に Aseprite を操作させる**ものです。

Squarel は **アイデアから完成ファイルまでの全工程** を担い、Aseprite は手描きするための場所という位置づけです。

| | 画像生成 MCP | Aseprite MCP | Squarel |
|---|---|---|---|
| 画像の作り方 | ピクセル風に見えるだけの画像。エッジがぼやけ、グリッドからずれ、色が数百色 | Claude が座標を指定してピクセルを置く | 本物のピクセルグリッドとパレットにスナップした AI ドラフト。写真 → ピクセルアート。正確な描画ツール |
| 小さな修正 | 生成し直して運に任せる | 1 ピクセルずつ | 無料で結果が決まっているツール: 色の置き換え、アウトライン、パレット、減色、反転、切り抜き… |
| 作品の安全性 | 毎回新しいファイルになる | Claude がファイルを直接編集する | 提案のみ。選んだバリエーションが新しいレイヤーになる。完全なバージョン履歴と元に戻す |
| アニメーション | フレームを 1 枚ずつ生成するので、フレーム間でキャラクターが変わる | 全フレームを 1 ピクセルずつ描く | AI アニメーションの提案、または Blender リグ: レビュー済みのモーション、途切れない 1 px アウトライン、スプライトシート JSON にピボットとソケット |
| 共同編集 | できない | 互いに上書きしやすい | Aseprite とのリアルタイム双方向同期。ストローク単位でマージ |
| コスト | 呼び出しのたびに API 料金がかかる | API 料金なし | 決定的なツールは無料。AI は既定で無料枠を使用。有料画像は必ず先に見積もり、1 日の上限を守る |
| トークン | 判断するには Claude が画像全体を見る必要がある | 編集のたびに長い座標リスト | 操作ごとに 1 回の呼び出し、短いテキスト応答、プレビューのサイズは指定可能（0 = なし）。レンダー品質は数値で報告 |
| 書き出し | 画像ファイル 1 つ | Aseprite が書き出せるもの | さらに JSON 付きスプライトシート、印刷用 PNG、SVG、PDF、ビーズ図案、ステッカー |
| Aseprite なし | 動く | 使えない | Claude Code または CLI だけで使える |

**Squarel の弱点:** インデックスカラーのみ（最大 256 色）、キャンバスは最大 256×256、グループレイヤー・タイルマップ・タグ・スライス・ブレンドモードには非対応です。Blender リグには Blender 4.2 以降が必要で、テンプレートは今のところ 1 つ（横向きの人型）だけです。一枚絵だけなら画像生成 MCP のほうが手軽で、Claude に Aseprite を自動操作させたいだけなら Aseprite MCP のほうがシンプルです。併用することもできます。

## ドキュメント

詳細なドキュメントは、現在ベトナム語のみで書かれています。

| トピック | リンク |
|---|---|
| セットアップ手順 | [docs/setup.md](docs/setup.md) |
| ランチャー | [docs/launcher.md](docs/launcher.md) |
| アーキテクチャ | [docs/architecture.md](docs/architecture.md) |
| ツールリファレンス | [docs/tools.md](docs/tools.md) |
| Aseprite 同期 | [docs/aseprite.md](docs/aseprite.md) |
| 画像プロバイダー | [docs/providers.md](docs/providers.md) |
| ピクセル正規化 | [docs/pixel-pipeline.md](docs/pixel-pipeline.md) |
| 書き出しプリセット | [docs/export-presets.md](docs/export-presets.md) |
| 連携の作り方 | [docs/integrations.md](docs/integrations.md) |
| ビルドとリリース | [docs/release.md](docs/release.md) |

## プロジェクト構成

```
src/core        ピクセルアルゴリズム（純粋な TypeScript、I/O なし）
src/store       ファイルベースのプロジェクト、バージョン、提案（プロセス間ロック付き）
src/providers   Cloudflare · Retro Diffusion · local-sd · mock、ルーターと予算管理
src/tools       MCP・CLI・ブリッジで共有する約 41 のツール
src/mcp         MCP stdio サーバー
src/bridge      Aseprite 向けの WebSocket ブリッジとファイルウォッチャー
src/cli         コマンドラインインターフェース
launcher/       Windows ランチャー（Electron）
integrations/   Aseprite Lua 拡張と連携マニフェスト
services/       任意のローカル Stable Diffusion サービス（Python）
.claude/skills  Claude Code のスキル
```

## 開発

| コマンド | 内容 |
|---|---|
| `pnpm check` | 型チェック + lint（Biome）+ テスト（Vitest） |
| `pnpm --dir launcher check` | ランチャーに対する同様のチェック |
| `pnpm --dir launcher build` の後に `pnpm --dir launcher e2e` | ランチャーのエンドツーエンドテスト（Playwright） |
| `pnpm mcp` / `pnpm bridge` / `pnpm cli tools` | MCP サーバー、ブリッジ、CLI を手動で実行 |
| `pnpm eval -- --provider mock` | AI 画像の品質を評価（実際のプロバイダーでは `--yes` が必要） |
| `pnpm docs:tools` | [docs/tools.md](docs/tools.md) を再生成 |

## コントリビュート

Issue や Pull Request を歓迎します。まず [CONTRIBUTING.md](CONTRIBUTING.md) をお読みください。セキュリティ上の問題は、[SECURITY.md](SECURITY.md) の手順に従って非公開で報告してください。変更履歴は [CHANGELOG.md](CHANGELOG.md) にまとめています。

## ライセンス

Squarel Art は [GNU General Public License v3.0 以降](LICENSE.md)（GPL-3.0-or-later）のもとで公開されている自由ソフトウェアです。

- **できること:** 仕事や商用を含むあらゆる目的で利用できます。作ったもの（ゲームのスプライト、プリントした T シャツ、ステッカーなど）を販売することも、コードを読んで改変することも、共有することもできます。
- **配布する場合:** Squarel Art やその改変版を配布するときは、同じ GPL ライセンスで公開し、ソースコードを提供する必要があります。

v0.4.6 までのリリースは PolyForm Shield 1.0.0 で公開されています。サードパーティのライブラリには、それぞれのライセンスが適用されます。Aseprite は独自の EULA の対象です。この要約は法的助言ではありません。拘束力を持つのは [LICENSE.md](LICENSE.md) の本文です。
