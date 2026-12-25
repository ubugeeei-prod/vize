---
title: Vite プラグイン
---

<!-- Reviewed translation; source: guide/vite-plugin.md -->

# Vite プラグイン

> [!WARNING]
> Vize は開発を続けており、本番環境への導入準備はまだ整っていません。重要なプロジェクトで採用する前に、十分に検証してください。

> **バンドラー統合の状況:** 現在、最も安定している統合は `@vizejs/vite-plugin` です。
> rollup / webpack / esbuild には `@vizejs/unplugin`、Rspack には `@vizejs/rspack-plugin` を使います。
> Vite 以外の統合はまだ不安定なため、実験的な機能として扱ってください。

`@vizejs/vite-plugin` は、Vite プロジェクトの Vue SFC をネイティブコードの速度でコンパイルします。
Vue 3 SFC では **`@vitejs/plugin-vue` を置き換える**設計になっており、既存の `<script setup>` と Options API のコンポーネントをそのまま使えます。

## Vite+ から始める

コンパイル、ネイティブの Vue 型チェック、lint、フォーマットをまとめて使う場合は、
[Vite+ 用の設定ヘルパー](./vite-plus.md) で `vite.config.ts` に設定します。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({});
```

[移行ガイド](./migration.md)に、置き換える import とプラグインの呼び出しを具体的に示しています。
以下の通常の Vite 向け手順では、コンパイラだけを置き換えます。

<span id="drop-in-scope"></span>

## 置き換えの対応範囲

既存プラグインを置き換えられる範囲には、次の制限があります。

- **対応範囲:** Vite でコンパイルする Vue 3 SFC が対象です。`<script setup>` と Options API の両方に加え、scoped style、CSS Modules、SSR、HMR に対応します。
- **開発中:** Vue 2 と 2.7（`vue.version: "2"` / `"2.7"`、または `vize({ vueVersion: 2 })`）の互換モードは既定で無効です。このモードでは Vize は `.vue` ファイルをコンパイルせず、既存の Vue コンパイラ、`vue-loader`、Nuxt 2 が引き続き処理を担当します。[コンパイラ オプション](#compiler-options)を参照してください。
- **保証の対象外:** webpack、rollup、esbuild、Rspack 向けの `@vizejs/unplugin` と `@vizejs/rspack-plugin` は実験段階であり、既存プラグインをそのまま置き換えられる保証はありません。[実験的なバンドラー統合](./unplugin.md)を参照してください。
- **未完成:** `@vitejs/plugin-vue` の全オプションとの互換性はまだありません。現在は `include`、`exclude`、`isProduction` を反映します。その他の公開オプション、挙動が異なる理由、残る課題は [#3227](https://github.com/ubugeeei-prod/vize/issues/3227) で追跡しています。

## インストール

[Vite+ のインストールガイド](https://viteplus.dev/guide/install)に従って `vp` を一度インストールし、パッケージを追加します。

```bash
vp install -D @vizejs/vite-plugin
```

`"vize"` から共有設定の helper を import する場合や、`vize:lint`、`vize:check` などのパッケージスクリプトを用意する場合は、`vize` も直接の依存関係に追加します。

## 基本的な使い方

```javascript
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
export default defineConfig({}).withVue({});
```

`@vitejs/plugin-vue` を `@vizejs/vite-plugin` に置き換えると、Vize でコンパイルします。
Vite+ の型チェック、lint、フォーマット、ビルドをまとめる場合は、[Vite+ の `defineConfig()`](./vite-plus.md) を使ってください。

<span id="typescript-vue-インポート"></span>

## TypeScript から Vue ファイルをインポートする

`compilerOptions.types` にプラグインのパッケージを追加すると、ローカルの `env.d.ts` に型宣言を手書きせずに、TypeScript から `.vue` ファイルを直接 import できます。

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@vizejs/vite-plugin"]
  }
}
```

この設定のために、`vize` をプロジェクトの直接の依存関係に追加する必要はありません。

Vite+ のプロジェクトでは、既存の Vite+ のクライアント型を残してプラグインのパッケージを追加します。

```json
{
  "compilerOptions": {
    "types": ["vite-plus/client", "@vizejs/vite-plugin"]
  }
}
```

<span id="単独-cli-lsp-と共有する設定-任意"></span>

## ネイティブ設定を共有する

ルート設定は `@vizejs/vite-plugin/vite-plus` の `defineConfig({ ... })` に書き、
ネイティブ Vue 設定は続く `.withVue({ ... })` に直接渡します。中間変数には置かず、そのチェーンを
export してください。CLI とエディターも同じプロジェクト設定を読みます。

TypeScript の `compilerOptions`、標準の `extends`・`references` は `tsconfig.json` に、
Vue テンプレートの設定は `vueCompilerOptions` に置いてください。
専用の `vize.config.*` とトップレベルの `vize:` は廃止しました。
[設定ガイド](./configuration.md)に移行方法を、
[共有 Vue 設定](./vue-configuration.md)にスコープの扱いをまとめています。

<span id="compiler-options"></span>

## コンパイラ オプション

`vize()` に直接渡したオプションが優先され、次にインラインの `config`、検索で見つかったプロジェクト設定、既定値の順に適用します。
専用の `vize.config.*` は廃止しました。`vite.config.*` の `vue:` に移してください。
`config: false` で設定ファイルの自動検索を無効にできます。

```ts
vize({
  vueVersion: 3,
  sourceMap: true,
  ssr: false,
  vapor: false,
  customRenderer: false,
  templateSyntax: "standard",
  scanPatterns: ["src/**/*.vue"],
  ignorePatterns: ["node_modules/**", "dist/**", ".git/**"],
});
```

| オプション                          | 設定場所                                                                                        | 説明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vueVersion`                        | `vize({ vueVersion })`                                                                          | `0.11`、`1`、`2`、`"2.7"`、`"legacy"` を指定すると、SFC のコンパイルを既存のコンパイラに任せます。`4` は Vue 4 がリリースされるまで `3` と同じ動作をします。                                                                                                                                                                                                                                                                                                                                                                                      |
| `sourceMap`                         | `vue.compiler.sourceMap` または `vize({ sourceMap })`                                           | `sources` が元の `.vue` ファイルを指すソースマップを生成します。`build.sourcemap` の指定がない場合、既定では開発時に有効、本番ビルド時に無効です。                                                                                                                                                                                                                                                                                                                                                                              |
| `templateSourceMap`                 | `vize({ templateSourceMap })`                                                                   | render 関数のコードも `<template>` に対応付け、テンプレート式のスタックフレーム、ブレークポイント、カバレッジを `.vue` ファイルの位置で解決します。ソースマップを生成するときに有効です。既定では無効です。[テンプレートのソースマップ](#テンプレートのソースマップ)を参照してください。 |
| `ssr`                               | `vue.compiler.ssr` または `vize({ ssr })`                                                       | Vite の SSR ビルドフラグだけでは足りない場合に、SSR 向けのコンパイルを強制します。                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `vapor`                             | `vue.compiler.vapor` または `vize({ vapor })`                                                   | Vapor バックエンドでテンプレートをコンパイルします。                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `jsxMode`                           | `vue.compiler.jsxMode` または `vize({ jsxMode })`                                               | `.jsx` / `.tsx` コンポーネントの既定の出力先を `"vdom"` / `"vapor"` から選びます。コンポーネントごとの `"use vue:*"` ディレクティブが優先します。                                                                                                                                                                                                                                                                                                                                                                               |
| `customRenderer`                    | `vue.compiler.customRenderer` または `vize({ customRenderer })`                                 | 小文字の非 HTML タグをカスタムレンダラーの要素として扱います。`<TresMesh>` などの PascalCase タグには一致しません。                                                                                                                                                                                                                                                                                                                                                                                                             |
| `customElements`                    | `vue.compiler.customElements` または `vize({ customElements })`                                 | Vue コンポーネントではなくカスタム要素としてコンパイルするタグのパターンです。TresJS の PascalCase レンダラータグには `["Tres*"]` を使います。                                                                                                                                                                                                                                                                                                                                                                                  |
| `templateSyntax`                    | `vue.compiler.templateSyntax` または `vize({ templateSyntax })`                                 | テンプレート構文の処理を `"standard"`、`"strict"`、`"quirks"` から選びます。                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `whitespace`                        | `vue.compiler.whitespace`、`vize({ whitespace })`、または `template.compilerOptions.whitespace` | Vue の `"condense"`（既定）と `"preserve"` を選びます。Vize の独自コンパイラ/Vite オプションでは `"vue2-line-breaks"` も指定でき、Vue 3 がテキストや補間の後の改行を空白一つにまとめる箇所で改行を残します。移行用の限定的なモードであり、Vue 2 の空白処理全体を再現するものではありません。Vue 2.7 の `whitespace: "preserve"`（Vue 2、vue-loader 15、Nuxt 2 が使う設定）と同じ出力にするには `"vue2-preserve"` を使います。テキストや補間の前後の空白は書いたとおりに残り、要素の間にある空白だけの部分は空白一つになります。 |
| `template.compilerOptions.comments` | `vue.compiler.comments` または `vize({ template: { compilerOptions: { comments } } })`          | テンプレートに書いたコメントは、既定では開発時に残し、本番ビルド時に省略します。`true` / `false` で変更できます。ネイティブ API を直接呼ぶ場合は `templateComments` を使い、既定値は `false` です。                                                                                                                                                                                                                                                                                                                             |
| `experimentals`                     | トップレベルの `experimentals` または `vize({ experimentals })`                                 | Vue RFC とバックエンドの実験的機能を明示的に有効にします。キーの省略、`false`、`null` は無効です。                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `include`                           | `vue.vite.include` または `vize({ include })`                                                   | プラグインがコンパイルするファイルを指定します。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `exclude`                           | `vue.vite.exclude` または `vize({ exclude })`                                                   | プラグインが処理しないファイルを指定します。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `scanPatterns`                      | `vue.vite.scanPatterns` または `vize({ scanPatterns })`                                         | 指定した場合のみ、一致する `.vue` を起動時にプリコンパイルします。既定では未指定で、各環境がモジュールグラフから import したコンポーネントだけをまとめてコンパイルします。                                                                                                                                                                                                                                                                                                                                                      |
| `ignorePatterns`                    | `vue.vite.ignorePatterns` または `vize({ ignorePatterns })`                                     | 起動時のプリコンパイルで除外する Glob パターンです。                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `configMode`                        | `vize({ configMode })`                                                                          | 共有設定の読み込み方法に `"root"`、`"auto"`、`false` を指定します。                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `configFile`                        | `vize({ configFile })`                                                                          | 読み込む設定ファイルを明示します。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `config`                            | `vize({ config })`                                                                              | Vite+ の実行時設定に使うインラインの共有設定です。                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `handleNodeModulesVue`              | `vize({ handleNodeModulesVue })`                                                                | `node_modules` から import した `.vue` ファイルを必要になった時点でコンパイルします。                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `debug`                             | `vize({ debug })`                                                                               | プラグインのデバッグログを出力します。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

`experimentals` の全フラグ、有効にする値、別名、共有設定の優先順位は、[Experimentals](./experimentals.md)を参照してください。

よく使う設定例:

```ts
// Vapor-oriented build
vize({ vapor: true });

// TresJS PascalCase レンダラータグ
vize({
  customRenderer: true,
  customElements: ["Tres*", "primitive"],
});

// Existing templates that rely on parser edge cases, such as
// v-for alias edge parens or `<div />` as a self-closing leaf
vize({ templateSyntax: "quirks" });

// Monorepo package with explicit scan roots
vize({
  root: import.meta.dirname,
  scanPatterns: ["src/**/*.vue", "examples/**/*.vue"],
});

// Legacy Vue / Nuxt 2 Bridge project with an existing host compiler plugin
vize({ vueVersion: 2 });
```

`vueVersion: 0.11`、`1`、`2`、`"legacy"` は、既存のコンパイラとの互換モードです。
これらのモードでは、Vize は `.vue` ファイルをコンパイルせず、Vue 3 の `vite:vue` API シムも公開せず、Vue 3 向けのバンドラー機能フラグも挿入しません。
既存の Vue コンパイラプラグイン、`vue-loader`、Nuxt 2 のコンパイラは、通常どおり設定を残してください。

### テンプレートのソースマップ

既定では、コンポーネントのソースマップは script を対象とし、render 関数内のフレームは生成コードのままです。`templateSourceMap: true` を指定すると、render 関数も `<template>` に対応付けます (クライアント、サーバー、Vapor、インライン `setup`。setup バインディングのコンポーネント参照と `v-for` のエイリアスを含みます)。変わるのはソースマップだけで、出力されるモジュールはどちらでもバイト単位で同一です。

```ts
vize({ templateSourceMap: true });
```

テンプレートのソースマップは、ソースマップ付きのコンパイルに追加の処理を要するため、オプトインにしています。クライアントのレーンでは、ネイティブのエミッタが render 関数を書き出しながら記録するリンクからソースマップを構築し、2 本目のテンプレートレーンは使いません。サーバーと Vapor のレーンは、引き続き 2 本目のレーンで構築します。コンパイラのベンチマーク用フィクスチャで計測した、既定の script のみのソースマップに対するコストは次のとおりです (Apple Silicon のプロセス命令カウンターによるコンパイル 1 回あたりの命令数。クライアントの render 関数は `setup` の横に、サーバーの render 関数はインラインで出力)。

| フィクスチャ  | レーン       | script のみのソースマップ (命令数) | `templateSourceMap: true` |
| ------------- | ------------ | ---------------------------------: | ------------------------: |
| small         | クライアント |                            838,257 |                     +9.3% |
| small         | サーバー     |                            900,885 |                    +11.7% |
| medium        | クライアント |                          2,179,672 |                    +29.2% |
| medium        | サーバー     |                          3,693,417 |                     +4.5% |
| large         | クライアント |                         20,094,130 |                    +11.5% |
| large         | サーバー     |                         20,330,616 |                     +8.3% |
| stress-interp | クライアント |                          6,409,462 |                    +68.9% |
| stress-interp | サーバー     |                         11,120,559 |                   +901.8% |

## 仕組み

プラグインは `.vue` ファイルへのリクエストを受け取り、Node.js の NAPI バインディングを介して Vize のネイティブパイプラインでコンパイルします。

1. **モジュールグラフに沿ったバッチコンパイル:** 各環境は、モジュールグラフが import した `.vue` ファイルだけをコンパイルします。バンドラーはモジュールの import をまとめて解決してから読み込むため、最初に要求されたコンポーネントを、同じモジュールが import するほかのコンポーネントと一緒に、1 回の `compileBatch` でコンパイルします。Rust 側では Rayon による並列処理が動きます。コンポーネントを import しない環境（ワーカーや Nuxt の Nitro のビルド）は何もコンパイルせず、開発サーバーはコンパイルを待たずに起動します。
2. **起動時のプリコンパイル（任意）:** `scanPatterns` を指定すると、要求を待たずに、一致するすべてのファイルを `buildStart` でまとめてコンパイルします。
3. **HMR:** `.vue` ファイルの変更時は、そのファイルだけを再コンパイルします。変更が style のみに収まるかを判定し、可能な場合は style だけを更新して、コンポーネント全体の再描画を避けます。
4. **CSS の抽出:** 本番ビルドでは、Vue コンポーネントの scoped CSS を抽出して `assets/vize-components.css` にまとめ、コンポーネントごとにスタイルを挿入する負荷を減らします。

<span id="コンパイル-パイプライン"></span>

### コンパイルのパイプライン

```diagram
.vue file
  → Parser            — Tokenizes and parses the SFC structure
  → Semantic analysis — Resolves template expressions and bindings
  → Code generation   — Emits optimized JavaScript (VDOM, SSR, or Vapor)
  → Node.js binding   — Hands the result to Vite
  → Vite module graph — Served as a virtual module
```

同じ意味解析の仕組みを、lint と型チェックでも使います。
診断を出す処理については、[静的解析](./static-analysis.md)を参照してください。

## 比較

| 機能                     | @vitejs/plugin-vue | @vizejs/vite-plugin                                                                                                  |
| ------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| 実装言語                 | JavaScript         | ネイティブコード（NAPI）                                                                                                         |
| SFC のコンパイル         | 対応               | 対応                                                                                                                 |
| テンプレートのコンパイル | 対応               | 対応                                                                                                                 |
| script setup             | 対応               | 対応                                                                                                                 |
| scoped CSS               | 対応               | 対応                                                                                                                 |
| SSR                      | 対応               | 対応                                                                                                                 |
| HMR                      | 対応               | 対応（style だけの更新を最適化）                                                                                     |
| バッチコンパイル         | 非対応             | 対応（Rayon で並列処理）                                                                                             |
| CSS の抽出               | コンポーネントごと | 一つのファイルにまとめる                                                                                             |
| Vapor                    | 実験段階           | 対応（実験段階）                                                                                                     |
| プラグインのオプション   | 公開オプション全体 | `include` / `exclude` / `isProduction`。残る対応は [#3227](https://github.com/ubugeeei-prod/vize/issues/3227) を参照 |

## 高度な機能

### バッチコンパイル

`@vitejs/plugin-vue` は、各 `.vue` ファイルを最初のリクエスト時に 1 つずつコンパイルします。
Vize がコンパイルするのも、モジュールグラフが import したファイルだけです。ただし、最大 `precompileBatchSize` 個のファイルをまとめて、複数スレッドで動くネイティブコンパイラに渡します。

- **開発サーバー:** サーバーはコンパイルを待たずに起動します。ページが最初にコンポーネントを要求したときに、そのページのコンポーネントをまとめてコンパイルします。HMR で無効になったコンポーネントも、再び要求されたときにまとめてコンパイルします。
- **本番ビルド:** 各環境は、自分が import するファイルだけをコンパイルします。どこからも import されないコンポーネントは読み込みません。

要求より前にコンパイルしておきたい場合は、`scanPatterns` を指定します。プラグインは、一致するすべてのファイルを各環境の `buildStart` でプリコンパイルし、結果を次回のために `node_modules/.vize` に保存します。

### 静的アセットの書き換え

プラグインは、テンプレート内の静的アセット URL を自動で書き換えます。

```vue
<template>
  <img src="./logo.png" />
</template>
```

`src` 属性を import 文に変換し、Vite がハッシュの付与や最適化など、通常のアセット処理を行えるようにします。

<span id="置換の定義"></span>

### define による置き換え

Vite は通常、`\0` で始まる仮想モジュールで `import.meta.*` の置き換えを行いません。
Vize のプラグインは `define` の置き換えを明示的に適用し、コンパイルした Vue コンポーネントでも `import.meta.env.*` の値を正しく使えるようにします。

### 環境ごとの分離

Nuxt と連携できるよう、プラグインは Vite の環境ごとに `define` の値を分けます。
クライアントとサーバー/SSR を分離し、クライアント用の値が SSR の出力に入り込むのを防ぎます。

<span id="nuxt-の互換性"></span>

### スタイルプリプロセッサと Pug

`<style lang="scss">`・`sass`・`less`・`stylus` は Vue と同じ順序で処理します。まずプリプロセッサを実行し、その出力に Vize がスコープを付けて `v-bind()` を解決します。`<style module>` のクラス名は、バンドラーの CSS Modules 処理が生成します。`@vitejs/plugin-vue` と同じく、プリプロセッサのパッケージ（`sass` または `sass-embedded`、`less`、`stylus`）をプロジェクトにインストールしてください。`<template lang="pug">` は Vize 自身がコンパイルするため、追加のパッケージは不要です。従来の `<template lang="jade">` も同じ対象でエイリアスとして利用できます。

Vize のすべてのツールは、1 つのレジストリで `lang` を ASCII の大文字・小文字を区別せずに解釈します。`jade` は `pug`、`styl` は `stylus`、`postcss`・空の `lang`・`lang` なしは通常の CSS です。Vize が文法を持たないテンプレートの `lang`（例: `haml`）は HTML として読みません。コンパイラーは `lang` の値の位置に `TEMPLATE_LANG_UNSUPPORTED` を報告し、リンターと型チェッカーはテンプレートを対象外にします。

| 対象                                                     | scss / sass / less / stylus                                                                                                | pug / jade                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Vite                                                     | Vite が前処理し、その結果に Vize がスコープを付ける                                                                        | ネイティブ                 |
| `@vizejs/unplugin`（webpack・Rollup・Rolldown・esbuild） | webpack はプロジェクトのローダーを使用。Rollup・Rolldown・esbuild はインストール済みのプリプロセッサを実行                 | ネイティブ                 |
| `@vizejs/rspack-plugin`                                  | プロジェクトのローダー（css-loader またはネイティブ CSS）                                                                  | ネイティブ                 |
| `vize build`                                             | インストール済みのプリプロセッサを Node で実行                                                                             | ネイティブ                 |
| `vize fmt`                                               | プリプロセッサのブロックは 1 バイトも変更しない                                                                            | 整形する                   |
| `vize lint`                                              | テンプレートのルールを適用。スタイルブロックは CSS として lint しない                                                      | テンプレートのルールを適用 |
| LSP                                                      | CSS の補完とホバー（インデント記法を含む）、`v-bind()` の定義ジャンプ、すべてのプリプロセッサでの CSS Modules クラス名補完 | タグの補完と定義ジャンプ   |

#### 対応する Pug / Jade の範囲

Pug 対応は Vize に組み込まれており、プロジェクトの JavaScript を実行せず、
ローカルの `pug` パッケージも必要としません。`lang="jade"` は同じ実装を
jade 1.x のプロファイルで読みます。決定的に処理できる次の範囲をサポートします。

- 要素、コンポーネント、class / id の短縮記法、属性、Vue ディレクティブ、
  interpolation、slot、テキストブロック
- プロジェクトのコードを呼び出さず評価できる `if` / `unless` / `else`、
  `each` / `for`、リテラル変数と値
- 入力をビルド時に評価できる mixin 呼び出し、mixin block、`attributes`、
  `&attributes`
- 相対 `.pug` include と raw text include。include したファイルは Vite の依存に
  なり、編集時には HMR で所有元 SFC を無効化します。

コンパイラはこの範囲を Pug が生成する HTML と DOM・SSR・Vapor の各モードで
照合します。生成 module の source map、diagnostic、type check の結果、editor の
range は、生成 HTML ではなく書かれた Pug / Jade へ戻ります。linter はその authored
view に template ルールを適用します。固定した dho-web-client の Pug SFC については、
pug 3.0.4 が生成した同一 HTML に対する eslint-plugin-vue 10.9.2 と rule・severity・
count・upstream message prefix が一致することを検証し、Patina の authored element
context を含む完全な message も別に固定します。formatter は Pug program を意図的に
opaque として扱い、外側のインデントだけを正規化します。対応する inline template
内では completion、hover、definition、references、rename を利用できます。

既知の未対応入力は、一部だけをコンパイルせず明示的に拒否します。任意の実行可能
JavaScript、`while` / `case`、template inheritance、filter、filtered / rooted include、
外部 `<template src>` の Pug は未対応です。派生 HTML の編集を常に可逆変換できないため、
Pug template 内の autofix は生成せず、Pug 専用 printer も提供しません。この境界は
`pug` と `jade` で同一です。

#### jade プロファイル

Vue 自身のツールチェーンは `lang="jade"` を pug ではなく旧 `jade` 1.x パッケージで描画し、
2 つの言語には違いがあります。`lang="jade"` のとき Vize は作者の意図を保ち、違いを必ず報告します。
`lang="pug"` は pug 3 とまったく同じに動作します。

| jade 1.x の記述 | `lang="jade"` での Vize の扱い |
| --- | --- |
| `- each item in items` / `- for …` | 反復します。警告と、ダッシュを取り除く修正を示します（pug 3 は拒否します）。 |
| 本体のない `mixin name(args)` | mixin を呼び出します。警告と、`+name(args)` への修正を示します。 |
| `each item of items` | pug 3 と同じく反復し、jade 1.x はリテラルの `<each>` 要素を描画すると警告します。 |
| `a(href="/users/#{id}")` | 記述どおりの文字列を保ちます。jade 1.x はビルド時に `undefined` へ補間すると警告し、`` :href="`/users/${id}`" `` への修正を示します。 |

コンパイラーはそれぞれを該当箇所の `JADE_PROFILE` 警告として報告します。リンターはそれらと
`lang` の値を `vue/prefer-pug-lang` で報告し、jade 固有の記述が残っていなければ `lang` を
`pug` に書き換える修正を示します。jade を使い続ける場合は、このルールを設定または無効にします。

Real Project Matrix では dho-web-client や Wave UI など Pug を多用する application を
compile・type check・lint・format で検証し、同じ workflow で Pug の LSP / SSR observer
も実行します。

## Nuxt との連携

プラグインは、Nuxt などが `@vitejs/plugin-vue` の API を確認する際に使える互換性シムを公開しています。
この仕組みにより、Nuxt に組み込まれた Vue の処理とも連携できます。

```ts
// nuxt.config.ts — using the dedicated Nuxt module
export default defineNuxtConfig({
  modules: ["@vizejs/nuxt"],
  vize: {
    compiler: true,
  },
});
```

詳しくは、[Nuxt との連携ガイド](../integrations/nuxt.md)を参照してください。

## 注意事項

- Node.js の NAPI バインディングには `@vizejs/native` が必要です。依存関係として自動でインストールされます。
- Vapor モードのコンパイルに対応しています（Vue 3.6 以降、実験段階）。
- コンパイルしたすべての CSS をモジュールとして import するために、`virtual:vize-styles` を使えます。
- `.jsx` / `.tsx` の Vue コンポーネントも同じプラグインで自動でコンパイルします。[JSX と TSX](./jsx.md)を参照してください。
- `.tsrx` モジュールは、`exclude` に一致しない限り `vize build` と同じ TSRX コンパイラーでコンパイルします（`.tsrx` を読むプラグインはほかにないため、`include` は適用されません）。TypeScript は `.vue` のスクリプトと同じように消去されます。コンパイラーが拒否したモジュールは、すべての診断を行と列とともに報告してビルドを失敗させます。出力できるのは DOM ターゲットで、SSR ビルド、Vapor、ソースマップは現時点では拒否されます
- rollup / webpack / esbuild / Rspack への実験的な対応は、[実験的なバンドラー統合](./unplugin.md)を参照してください。
