# デスクトップ版

`apps/desktop` が Tauri のシェル。WebView が `apps/web` の静的ビルドを読み、ローカル API は
sidecar として同じアプリの中で起動して、アプリを閉じると一緒に落ちる。

## 作る

Rust ツールチェインが要る（[Tauri の前提条件](https://v2.tauri.app/start/prerequisites/)）。
`apps/web/.env` も先に作っておく（`apps/web/.env.example` をコピーする）。

```bash
bun run --cwd apps/desktop payload       # 同梱するものを組み立てる
bun run --cwd apps/desktop tauri build   # インストーラを作る
```

`bun run --cwd apps/desktop package` は 2 つを続けて行う。成果物は
`apps/desktop/src-tauri/target/release/bundle/` に出る。Windows と Apple Silicon の macOS 分は
`.github/workflows/desktop.yml` が CI で作る。

## sidecar が Bun ランタイムそのものである理由

**`bun build --compile` の単一ファイルにはできない。** サムネイル生成に使う `sharp` は
`createRequire(import.meta.url)` でネイティブアドオンを読むが、コンパイル済みバイナリの中では
それが Bun の仮想 FS を指すので解決に失敗し、起動時に落ちる。`--external sharp` にしても
同じ仮想 FS から探すので変わらない（どちらも実測）。実ファイルの隣に実物の `node_modules` を
置けば解決できる。

サイズの損はしていない。コンパイル済みバイナリの約 100MB は埋め込まれた Bun ランタイム
そのものなので、同じものを別の形で運んでいるだけ。

同梱するもの（Linux x64 で実測）:

| 中身 | サイズ |
| --- | --- |
| Bun ランタイム（sidecar） | 100 MB |
| server のバンドル + sharp + タグ CSV | 28 MB |
| onnxruntime-node（画像解析） | 44 MB |
| web の静的ビルド | 1.3 MB |

onnxruntime-node は OS で大きさが違う（1.29.0 では Windows x64 が 64 MB、macOS arm64 が 84 MB）。

画像解析のモデル本体（Kaloscope 2.0、734 MB）は同梱しない。解析ダイアログの
ボタンで初回にダウンロードし、設定フォルダの `models/` に置く。

## ポート

起動のたびに OS から空きポートをもらう。3000 固定だと開発中のサーバとぶつかって
アプリが立ち上がらなくなるため。決まった値は WebView に `window.__NAI_SERVER_URL__` として
渡す。ブラウザで開いたときは誰も設定しないので、ビルド時の `VITE_SERVER_URL` がそのまま使われる
（`packages/env/src/web.ts`）。web 側が Tauri を知っているのはこの 1 か所だけで、
`@tauri-apps/api` には依存していない。

## 現状の制限

- **配布は Windows と Apple Silicon の macOS だけ。** sidecar はビルドしたマシンの Bun を
  そのまま同梱する作りなので、対応を増やすときは runner を足す（Intel Mac なら Intel の
  runner、Linux なら ubuntu + webkit2gtk などの依存）
- **署名していない。** macOS は Gatekeeper、Windows は SmartScreen の警告が出る
- ローカル API はこの PC からだけ使える。`NAI_HOST` を設定してもデスクトップ版では開かない
  （[api.md](api.md#待ち受けとアクセスの制限)）
- 設定の保存先はどの OS でも `~/.config/nai-desktop-studio`
