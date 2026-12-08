---
title: 実験的なバンドラー統合
---

<!-- Reviewed translation; source: guide/unplugin.md -->

# 実験的なバンドラー統合

> [!WARNING]
> `@vizejs/unplugin` および `@vizejs/rspack-plugin` はまだ不安定です。
> 通常は、検証範囲が最も広い `@vizejs/vite-plugin` を使ってください。

Vize は、`rollup`、`webpack`、`esbuild`、および `Bun` 用の実験的な [unplugin](https://unplugin.unjs.io/) パッケージと、専用の `Rspack` パッケージを提供します。

- `@vizejs/unplugin` — `rollup` / `webpack` / `esbuild` / `Bun`
- `@vizejs/rspack-plugin` — `Rspack` と、Rsbuild・Rslib・Rstest・Rspress 用の `pluginVize`

Rspack では、共有の unplugin 実装を使わず、専用パッケージを使います。
ローダー、`experiments.css`、HMR に Rspack 固有の対応が必要なためです。

## インストール

[Vite+ インストールガイド](https://viteplus.dev/guide/install) から `vp` を一度インストールし、パッケージを追加します。

```bash
vp install @vizejs/unplugin
```

Rspackの場合：

```bash
vp install -D @vizejs/rspack-plugin @rspack/core
```

<span id="ロールアップ"></span>

## Rollup

```javascript
// rollup.config.mjs
import vize from "@vizejs/unplugin/rollup";

export default {
  plugins: [vize()],
};
```

<span id="ウェブパック"></span>

## webpack

```javascript
// webpack.config.mjs
import Vize from "@vizejs/unplugin/webpack";

export default {
  plugins: [Vize()],
};
```

<span id="エスビルド"></span>

## esbuild

```javascript
// build.mjs
import { build } from "esbuild";
import vize from "@vizejs/unplugin/esbuild";

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  plugins: [vize()],
});
```

## Bun

```typescript
// build.ts
import vize from "@vizejs/unplugin/bun";

const result = await Bun.build({
  entrypoints: ["src/main.ts"],
  outdir: "dist",
  plugins: [vize()],
});

if (!result.success) throw new AggregateError(result.logs);
```

同じパッケージで `bun test` と `bun run`（`bunfig.toml` に `preload = ["@vizejs/unplugin/bun/preload"]`）、Bun のフルスタック開発サーバー（`[serve.static] plugins = ["@vizejs/unplugin/bun/serve"]`）にも対応します。それぞれの設定、実行時のスタイルの扱い、HMR、Bun の isolated linker については [Bun](./bun.md) を参照してください。

## Rspack

`@vizejs/unplugin` の代わりに専用の `@vizejs/rspack-plugin` パッケージを使用します。

```javascript
// rspack.config.mjs
import { VizePlugin } from "@vizejs/rspack-plugin";

export default {
  experiments: {
    css: true,
  },
  module: {
    rules: [
      {
        test: /\.vue$/,
        loader: "@vizejs/rspack-plugin/loader",
      },
    ],
  },
  plugins: [new VizePlugin()],
};
```

Rspack の設定の詳細については、パッケージの README を参照してください。

## Rsbuild・Rslib・Rstest・Rspress

`@vizejs/rspack-plugin/rsbuild` は Rsbuild プラグインの `pluginVize` をエクスポートします。
Rslib・Rstest・Rspress は Rsbuild プラグインをそのまま使えるため、1 つのプラグインで Rstack 全体に対応します。
`@rsbuild/plugin-vue` の代わりに使うプラグインなので、両方を登録しないでください。

```bash
vp install -D @vizejs/rspack-plugin @rsbuild/core
```

```typescript
// rsbuild.config.ts
import { defineConfig } from "@rsbuild/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  plugins: [pluginVize()],
});
```

`<style>` ブロックは Rsbuild 自身の CSS 処理を通ります。そのため `output.injectStyles`、`output.cssModules`、PostCSS、Lightning CSS、`@rsbuild/plugin-sass` や `@rsbuild/plugin-less` などのプラグインが、`.css` ファイルと同じように `<style>` ブロックにも適用されます。
`<style scoped>` と `<style module>` は、通常の CSS 処理と Rsbuild の組み込み CSS（`css: true`）のどちらでも動作します。

ほかの Rstack ツールでも同じプラグインを使います。

```typescript
// rslib.config.ts — Vue コンポーネントライブラリ
import { defineConfig } from "@rslib/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  lib: [{ format: "esm" }],
  output: { target: "web" },
  plugins: [pluginVize()],
});
```

```typescript
// rstest.config.ts — テストで .vue コンポーネントを import する
import { defineConfig } from "@rstest/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  plugins: [pluginVize()],
  testEnvironment: "happy-dom",
});
```

```typescript
// rspress.config.ts
import { defineConfig } from "@rspress/core";
import { pluginVize } from "@vizejs/rspack-plugin/rsbuild";

export default defineConfig({
  builderConfig: { plugins: [pluginVize()] },
});
```

`output.target: "node"` の環境では、`@rsbuild/plugin-vue` と同じく SFC を SSR 用にコンパイルします。Rstest では常にクライアント用にコンパイルします。
ブラウザーで動かすライブラリを Rslib でビルドする場合は、`output.target: "web"` を指定してください。
Rspress はページを React で描画します。`pluginVize` はページが import する `.vue` モジュールをコンパイルしますが、それをマウントする処理は各自のコンポーネントで用意してください。

### Rstack CLI

[Rstack CLI](https://rstack.rs/guide/configuration)（`rs`）では、`rstack.config.ts` で
`@vizejs/rspack-plugin/rstack` の共有設定を `define.extends()` に渡します。
`targets` には Vue をコンパイルするツール（`app`・`lib`・`doc`、デフォルトは `["app"]`）を指定します。
`rs test` は `define.app()` または `define.lib()` からプラグインを継承します。

```typescript
// rstack.config.ts
import { define } from "rstack";
import { vize } from "@vizejs/rspack-plugin/rstack";

define.extends([vize()]);

define.app({});
define.test({ testEnvironment: "happy-dom" });
```

プロジェクトが定義するツールだけを指定してください。Rstack CLI は `rs test` の継承で
`define.app()` を優先するため、ライブラリでは `vize({ targets: ["lib"] })` を使います。
その他のオプションは `pluginVize` と同じです。`rs lint` と `rs fmt` は Vize 経由で Vue SFC を扱わないため、
`vize lint`・`vize fmt`・`vize check` を `rs check` と並べて package scripts から実行します。

## 注意事項

- 対応範囲と検証実績を重視する場合は、Vite 統合を使ってください。
- Vite 以外での CSS Modules とスタイルのプリプロセッサ処理は、バンドラー側の CSS 処理に依存します。動作が変わる可能性があります。
- `<style scoped lang="scss|sass|less|stylus">` は Vue と同じく、プリプロセッサでコンパイルしてからスコープを付けます。webpack ではプロジェクトの `.scss`・`.less`・`.styl` ルール（例: `sass-loader` の後に `css-loader`）をそのまま使います。Rollup・Rolldown・esbuild には共通のプリプロセッサ処理がないため、Vize がプロジェクトにインストールされた `sass`（または `sass-embedded`）・`less`・`stylus` を直接実行します。
- `.tsrx` モジュールは、`exclude` に一致しない限り `vize build` と同じ TSRX コンパイラーでコンパイルし、`.vue` と同じように TypeScript を取り除きます。拒否されたモジュールは、すべての診断を報告してビルドを失敗させます。SSR、Vapor、ソースマップは現時点では拒否されます。Rspack では `.tsrx` を `@vizejs/rspack-plugin/tsrx-loader` に渡し、出力の TypeScript は `.vue` と同じく `builtin:swc-loader` のルールで取り除きます。
- Vue ランタイムをバンドルに含める場合は、そのバンドラーに Vue のコンパイル時機能フラグを設定していることを確認してください。
- これらの統合は実験段階です。導入する前に、自分のアプリケーションで検証してください。
