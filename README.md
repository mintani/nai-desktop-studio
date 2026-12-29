# nai-desktop-studio

[![CI](https://github.com/mintani/nai-desktop-studio/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/mintani/nai-desktop-studio/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/mintani/nai-desktop-studio)](LICENSE)

NovelAI の画像生成を、自分の PC で動かす画面から使うアプリ。画像も設定も PC のフォルダに残る。
ブラウザでも、Tauri のデスクトップアプリとしても動く。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/screen-dark.png">
  <img src="docs/images/screen.png" alt="アプリの画面。左にモデル・プロンプト・解像度・枚数の設定、右に画像のグリッド、下に履歴が並ぶ" width="100%">
</picture>

<sub>画像は見本のデータ。NovelAI で生成したものではない。</sub>

> [!NOTE]
> NovelAI とは無関係の非公式クライアント。自分の NovelAI アカウントと API トークンが必要で、
> 生成にかかる Anlas はその契約で消費される。

## はじめる

[Bun](https://bun.sh) 1.3.5 で動かしている。

```bash
git clone https://github.com/mintani/nai-desktop-studio.git
cd nai-desktop-studio
bun install
cp apps/web/.env.example apps/web/.env
bun run dev
```

http://localhost:3001 を開くと、最初に API トークンを聞かれる。NovelAI の設定 → Account →
Get Persistent API Token で取得して貼る。トークンは `~/.config/nai-desktop-studio/settings.json`
（パーミッション 600）に保存され、NovelAI への認証にだけ使う。

API（3000）はこの PC からだけ使える。開発中の画面（3001）は他の端末からも開けるが、そのままでは
API に届かない。API も開ける方法と危険は [docs/api.md](docs/api.md#待ち受けとアクセスの制限) にある。

## 構成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.png">
  <img src="docs/images/architecture.png" alt="構成図。PC の中で、Tauri かブラウザが React の画面を開き、画面は Bun で動く Hono のローカル API を呼ぶ。API は NovelAI API へ HTTPS で生成を頼み、sharp でサムネイルを作り、Hugging Face から取得したモデルを ONNX Runtime で動かす。画像と設定は PC 内のファイルに保存する" width="100%">
</picture>

1 人が自分の PC で使う前提なので、ユーザー認証もデータベースも無い。

| 保存するもの | 場所 |
| --- | --- |
| 画像とメタデータ（プロンプト・シードなど） | `~/Pictures/nai-desktop-studio`（設定画面で変えられる） |
| 設定・テンプレート・参照画像・解析モデル | `~/.config/nai-desktop-studio` |

## できること

- **生成** — 解像度、枚数（1〜8）、ステップ数、シード、サンプラーなどを指定する。押す前に Anlas の見積りが出る
- **キャラクターの配置** — 複数のキャラクターを、画面のどこに置くか決めて生成する
- **描き直し** — 画像全体を元に変える（i2i）か、マスクで塗った所だけを変える（inpaint）
- **画像のドロップ** — ウィンドウに落とした画像を、i2i の元画像や参照画像に使う。NovelAI の PNG なら設定も読み込める
- **テンプレート** — シチュエーション・キャラクター・絵柄を保存し、組み合わせてまとめて生成する（[しくみ](docs/templates.md)）
- **参照画像** — バイブ転送と精密参照。画像はストアに保存して使い回す。同じバイブのエンコードに Anlas を 2 度払わない
- **タグ補完** — Danbooru / e621 の約 22 万タグを、書いている位置で補完する
- **画像解析** — 誰の絵柄に近いかを、PC の中で動くモデル（Kaloscope 2.0、734 MB）で調べる
- **履歴とライブラリ** — 過去の画像をまとめて選び、ダウンロードや削除をする
- **表示** — 日本語・英語・簡体字中国語、明るいテーマと暗いテーマ

### モデルごとの対応

既定は V5 Full。設定画面で変えられる。

| | V5 Full / Curated | V4.5 Full / Curated | V4 Full / Curated | V3 / V3 Furry |
| --- | :---: | :---: | :---: | :---: |
| キャラクターの配置 | 自由な位置 | 5×5 のマス | 5×5 のマス | — |
| i2i | ✓ | ✓ | ✓ | ✓ |
| inpaint | ✓ ※1 | ✓ | ✓ | ✓ |
| バイブ転送 | — | ✓ | ✓ | ✓ |
| 精密参照 | — ※2 | ✓ | — | — |
| 透過背景 | ✓ | — | — | — |
| `"…"` で囲んだ文字の描画 | ✓ | — | — | — |
| ノイズスケジュール・Variety+ | — | ✓ | ✓ | ✓ |

- ※1 V5 Curated の inpaint は V4.5 Curated で実行する。
- ※2 NovelAI 公式は V5 の精密参照に対応しているが、このアプリはまだ対応していない。

## デスクトップ版

Windows と Apple Silicon の macOS 用のインストーラを CI で作る。署名していないので、
開くときに OS の警告が出る。自分で作る手順と中のしくみは [docs/desktop.md](docs/desktop.md)。

## 開発

```
apps/
├── web/         # 画面 (Vite + TanStack Start / SPA)
├── server/      # ローカル API (Hono / Bun)
└── desktop/     # Tauri のシェル
packages/
├── novelai/     # NovelAI API のスキーマ・ペイロード組み立て・クライアント
├── ui/          # shadcn + base-ui のプリミティブ
├── env/         # 環境変数の検証
└── config/      # 共通 tsconfig
```

| コマンド | 内容 |
| --- | --- |
| `bun run dev` | web と server を同時に起動 |
| `bun run dev:web` / `bun run dev:server` | 片方だけ起動 |
| `bun run build` | 本番ビルド |
| `bun run check-types` | 型チェック |
| `bun run check` | oxlint + oxfmt |
| `bun run test` | API に届く相手を確かめるテスト |

API の仕様は [docs/api.md](docs/api.md)。server の環境変数はどれも任意で、
`apps/server/.env.example` にある。

### 進め方

`main` は常に動く状態を保つ。作業は `dev` から切ったブランチで行い、`dev` へ PR を出す。

```
main            リリース相当。dev からのみ入る
 └ dev          統合ブランチ。ここが開発の起点
    └ feat/12-… Issue 1 件につき 1 ブランチ
```

- **Issue を立ててから作業する。** ブランチ名に Issue 番号を入れる
  （`feat/12-batch-preview` / `fix/34-thumbnail-cache`）
- PR は `dev` 宛て。本文に `Closes #12` を書いて Issue と紐づける
- `main` への PR はリリースのときだけ。その PR で `package.json` の `version` を上げる
- コミットは Conventional Commits（スコープ付き）、件名 1 行・72 文字以内

### リリース

`main` の `version` が前回と変わると `.github/workflows/release.yml` が動き、インストーラを
`v<version>` の**下書きリリース**に添付する。中身を確かめてから Releases タブで公開する。

`version` が同じなら何も起きない。どちらに判断したかは Actions のサマリに出る。

## ライセンス

[Apache License 2.0](LICENSE)。

`scripts/danbooru_e621_merged.csv` は Danbooru / e621 の公開タグ一覧をまとめたもので、
このライセンスの対象ではない。構成図のロゴは各権利者の商標で、図は
[stack-diagram](https://github.com/caru-ini/stack-diagram) で作った。
