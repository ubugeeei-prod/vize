---
title: Bun
description: Bun 上で Vize を使って Vue アプリをビルド・テスト・型チェック・実行・配信する方法。Bun ワークスペースと isolated linker も扱います。
---

# Bun

Vize は [Bun](https://bun.com) 上で一通り動きます。`vize` CLI と `@vizejs/native` コンパイラは Bun でそのまま読み込めます。`@vizejs/unplugin/bun` は `.vue`・`.jsx`/`.tsx`・`.tsrx` モジュールを、`Bun.build`、`bun test` と `bun run`、Bun のフルスタック開発サーバーのそれぞれでコンパイルします。`bun check` は Vize の content mapper を通して `.vue` ファイルを型チェックします。

> [!WARNING]
> `@vizejs/unplugin` はまだ実験的です。Vue アプリのビルドで最もテストされているのは `@vizejs/vite-plugin` で、こちらも Bun 上で動きます（[Bun 上の Vite](#vite-on-bun) を参照）。

## インストール

```bash
bun add -d @vizejs/unplugin vize
bun add vue
```

`bunx vize` を使うと、グローバルにインストールせずに CLI を実行できます。例: `bunx vize check`、`bunx vize lint`。

## Bun.build

```typescript
// build.ts
import vize from "@vizejs/unplugin/bun";

const result = await Bun.build({
  entrypoints: ["src/main.ts"],
  outdir: "dist",
  target: "browser",
  sourcemap: "external",
  plugins: [vize()],
});

if (!result.success) throw new AggregateError(result.logs);
```

`bun run build.ts` で実行します。scoped や CSS Modules を含むすべての `<style>` ブロックは Bun の CSS バンドラーに渡るスタイルシートモジュールになり、CSS ファイルは Bun が書き出します。`<style src>` ブロックのモジュールは参照先ファイルの隣に置かれるため、相対パスの `@import` や `url()` はそのファイルの位置から解決されます。Vue のコンパイル時フィーチャーフラグ（`__VUE_OPTIONS_API__`、`__VUE_PROD_DEVTOOLS__`、`__VUE_PROD_HYDRATION_MISMATCH_DETAILS__`）も、`define` で設定済みでない限りプラグインが設定します。

プラグインの `onLoad` と `onResolve` のフィルターは `.vue`・`.jsx`・`.tsx`・`.tsrx` モジュールと Vize のスタイルリクエストにだけ一致するため、それ以外の import は Bun のネイティブな処理のまま進みます。

## bun test と bun run

`bun test` と `bun run` は、バンドラーではなく Bun のランタイムでモジュールを読み込みます。`bunfig.toml` で Vize のランタイムプラグインを preload してください。

```toml
# bunfig.toml
# `bun run` と `bun <file>`
preload = ["@vizejs/unplugin/bun/preload"]

[test]
preload = ["@vizejs/unplugin/bun/preload"]
```

あとはテストから他のモジュールと同じように SFC を import できます。

```typescript
// Greeting.test.ts
import { expect, test } from "bun:test";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import Greeting from "./Greeting.vue";

test("renders the greeting", async () => {
  const html = await renderToString(createSSRApp(Greeting, { name: "Bun" }));
  expect(html).toContain("Hello, Bun!");
});
```

コンポーネントをマウントする場合は、[happy-dom](https://github.com/capricorn86/happy-dom) などの DOM を先に実行される preload で登録します。例: `preload = ["./happy-dom.ts", "@vizejs/unplugin/bun/preload"]`。

ランタイムには CSS バンドラーがないため、スタイルの扱いが異なります。

- `document` がある場合（happy-dom、jsdom）、各コンポーネントのコンパイル済み CSS（scoped、CSS Modules、相対パスの `<style src>` を含む）は、モジュールの読み込み時に `<style>` 要素として `document.head` に追加されます。CSS Modules のクラス名は、ビルド時と同じく `$style` と `useCssModule()` で解決されます。
- `document` がない場合（サーバーレンダリングや通常のスクリプト）、スタイルはコンパイルされますが注入されません。クラス名とスコープ属性は出力されます。
- `<style lang="scss">` や CSS の `@import` のように CSS パイプラインが必要なブロックは、実行時には注入できません。コンポーネントはクラス名付きで読み込まれ、その CSS だけが入りません。

オプションを渡したい場合は、独自の preload を書きます。

```typescript
// vize-preload.ts
import vize from "@vizejs/unplugin/bun";

Bun.plugin(vize({ vapor: true }));
```

`@vizejs/unplugin/bun` は `Bun.plugin` が渡すランタイム用のビルダーを判別し、各モジュールを import の時点で同期的にコンパイルします。Bun のランタイムは非同期の `onResolve` を受け付けないためです。

## bun check での型チェック

Bun 1.5 以降の `bun check` は、Vize を使って `.vue` ファイルを型チェックできます。Bun 1.5 は TypeScript 7.1 に対応し、`tsc` と同じ [content mapper](./content-mapper.md) を実行します。`typescript` を入れる必要はありません。

```json
{
  "compilerOptions": {
    "module": "preserve",
    "strict": true,
    "noEmit": true
  },
  "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
  "include": ["src"]
}
```

```bash
bun check --runExternalCode
```

content mapper は `node_modules` にあるプログラムです。そのため Bun は、コマンドラインで `--runExternalCode` を渡したときだけ実行します。付けないと `TS18068` を報告します。

このフラグは、Bun が型チェックするどの場面でも使えます。

| コマンド                                             | 対象                                                   |
| ---------------------------------------------------- | ------------------------------------------------------ |
| `bun check --runExternalCode`                        | プロジェクト全体                                       |
| `bun check -b --runExternalCode`                     | プロジェクトと `references` の参照先（事前ビルド不要） |
| `bun test --check --runExternalCode`                 | テストファイルとその import（テストの実行前）          |
| `bun --check --runExternalCode src/main.ts`          | ファイルとその import（実行前）                        |
| `Bun.build({ …, check: { runExternalCode: true } })` | エントリーポイントとその import（バンドルと同時）      |

テストを型チェックするには、`bun:test` の型が必要です。`bun add -d @types/bun` を実行し、`compilerOptions` の `types` に、既存の項目を残したまま `"bun"` を追加してください。`types` がなければ `"types": ["bun"]` と書きます。TypeScript 7 は `types` に書かれていない `@types` パッケージを自動では読み込まないので、これで他の型が外れることはありません。Bun の型がないと Bun は `TS2307` を報告し、テストを実行しません。

content mapper が働くのは型チェックだけです。`.vue` を実行・テスト・バンドルするには、上で説明したプラグインも必要です。

次の点に注意してください。

- **スクリプトの中でも Bun 1.5 を使ってください。** Bun 1.3 には型チェッカーがないので、`bun check` は `package.json` の `check` スクリプトを実行します。そのスクリプト自体が `bun check` だと、自分自身を呼び続けます。`"engines": { "bun": ">=1.5" }` と書いておくと、必要なバージョンがチームに伝わります。
- **`check` スクリプトが優先されます。** `package.json` に `check` スクリプトがあると、`bun check` はそれを実行します。型チェッカーを直接動かすには `--no-script` を付けます。
- **毎回すべてをチェックします。** content mapper を使うプロジェクトでは、Bun は増分チェックの結果を保存しません。
- **`bun lint` は `.vue` を Vize のルールで調べません。** `.vue` には `vize lint` を使ってください。Bun のフォーマッターは単独で Vue に対応しているので、`.vue` の整形は `bun fmt` と `vize fmt` のどちらか一方に決めてください。
- **エディターは `bun check` を使いません。** エディターの設定は [VS Code](../integrations/vscode.md) を参照してください。
- **初回だけ `TS18069` で止まることがあります。** 型チェッカーがマッパーの起動を待つのは 5 秒までです。負荷の高いマシンでは、インストール直後の起動がこれを超えることがあります。もう一度実行してください。

公開する `.d.ts` の出力は、[ライブラリの型宣言](./type-checking.md#ライブラリの型宣言)を参照してください。

## フルスタック開発サーバー

Bun の開発サーバー（`bun ./index.html`、または `Bun.serve` の HTML import）は、`[serve.static]` に列挙したプラグインでバンドルします。各エントリはプラグインオブジェクトを default export する必要があるため、Vize はそのためのエントリを提供しています。

```toml
# bunfig.toml
[serve.static]
plugins = ["@vizejs/unplugin/bun/serve"]
```

```html
<!-- index.html -->
<div id="app"></div>
<script type="module" src="./src/main.ts"></script>
```

```typescript
// server.ts
import page from "./index.html";

Bun.serve({
  routes: { "/": page },
  development: true,
});
```

開発時は、コンパイル済み SFC に Vue の HMR レコードが含まれます。Bun は編集されたコンポーネントを `import.meta.hot` 経由で再評価し、Vue はテンプレートだけが変わったときはコンポーネントの状態を保ったまま再描画し、script が変わったときはインスタンスをリロードします。スタイルの編集はページを再読み込みせずに反映されます。`.jsx`/`.tsx` や `.tsrx` モジュールのように SFC モジュールを持たないコンポーネントは、Bun のページ全体のリロードになります。本番用のバンドル（`development: false`）には HMR のコードは含まれません。

Bun の開発サーバーは CSS Modules を import できません（`.module.css` の default import が実行時に失敗します）。そのため開発時は、`<style module>` を持つコンポーネントはコンパイル済みの CSS を `<style>` 要素として注入します。この場合、そのコンポーネントのスタイルはプリプロセッサや `@import` を使わない素の CSS である必要があります。本番用のバンドルでは、CSS Modules は Bun の CSS 出力に含まれます。

開発サーバーには Bun 1.4 以降を使ってください。Bun 1.3 は SFC を更新するたびに Vue ランタイムも変更されたモジュールとして扱い、ページ全体をリロードします。

Bun の開発サーバーはプラグインの `define` を適用しないため、Vue の esm-bundler ビルドは起動時に自分でフィーチャーフラグの既定値を設定し、開発時のみその旨を通知します。本番の `Bun.build` の出力には影響しません。コマンドラインの `bun build` は `[serve.static]` のプラグインを読み込まず、`.vue` ファイルをそのままアセットとしてコピーします。エラーは出ないので注意してください。本番ビルドにはスクリプトから `Bun.build` を使ってください。

## ワークスペースと isolated linker

Vize は Bun のワークスペース（ルート `package.json` の `workspaces`）と、Bun の両方の linker からパッケージを解決します。

- `hoisted` は npm と同じく共有の `node_modules` にインストールします。
- `isolated`（`bun install --linker isolated`、新しい Bun ワークスペースの既定）は各パッケージを `node_modules/.bun/<name>@<version>/node_modules/<name>` に置き、各ワークスペースパッケージには自身の依存だけをリンクし、ストアを `node_modules/.bun/node_modules` にリンクします。Vize は pnpm の `node_modules/.pnpm/node_modules` と同じようにここを参照するため、Vite プラグイン、言語サーバー、`vize check` は単一の Vue ランタイムとその型を見つけられます。

Vize は `bun.lock`/`bun.lockb` または `"packageManager": "bun@…"` から Bun を検出します。`bunfig.toml` はインストールの方法（linker、レジストリ）を変えるため、Vize はロックファイルと同じように扱います。変更されると言語サーバーがワークスペースを読み直し、型チェックのキャッシュにも含まれ、Bun プロジェクトでは Vite+ のキャッシュ付きタスクの入力にもなります。

`vize init` はまだ Bun プラグインを設定しません。Vite や Nuxt を使わない Bun ネイティブのアプリでは、`@vizejs/unplugin` と上記の `bunfig.toml` の設定を手動で追加してください。

<span id="vite-on-bun"></span>

## Bun 上の Vite

`@vizejs/vite-plugin` は Vite を Bun で実行した場合（`bunx --bun vite`）にも動き、`vize init --package-manager bun` は Bun のインストールコマンドを書き出します。Vize が登録する Vite+ のタスクは、設定を評価したランタイムで実行されます。Bun が読み込んだ場合は `bun`、それ以外は `node` です。
