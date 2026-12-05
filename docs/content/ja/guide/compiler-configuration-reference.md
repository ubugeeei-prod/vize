---
title: コンパイラ設定リファレンス
---

<!-- Reviewed translation; source: guide/compiler-configuration-reference.md -->

# コンパイラ設定リファレンス

共通の設定ファイルの場所は[設定ガイド](./configuration.md)を参照してください。
単独 CLI のファイル探索、スコープ、解析の設定は[共通設定のリファレンス](./configuration-reference.md)に記載しています。

<span id="コンパイラ-オプション"></span>

## コンパイラオプション

以下は、直接 export する `defineConfig({ ... }).withVue({ ... })` の `compiler` に指定するオプションです。統合によっては、すべての項目を利用するわけではありません。

| オプション          | 値                                                                  | 主な用途                                                                         |
| ------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `sourceMap`         | `boolean`                                                           | Vite プラグインでソースマップを有効にする                                        |
| `ssr`               | `boolean`                                                           | Vite の SSR ビルドフラグに依存せず、SSR 用にコンパイルする                       |
| `vapor`             | `boolean`                                                           | Vapor モードのコンパイルを有効にする                                             |
| `jsxMode`           | `"vdom"` または `"vapor"`                                           | `.jsx`/`.tsx` コンポーネントの既定の出力バックエンドを選ぶ                       |
| `customRenderer`    | `boolean`                                                           | 小文字の非 HTML タグをカスタムレンダラーの要素として扱う                         |
| `customElements`    | `string[]`                                                          | カスタム要素としてコンパイルするタグのパターンを指定する（TresJS では `Tres*`）  |
| `templateSyntax`    | `"standard"`、`"strict"`、`"quirks"`                                | テンプレート構文に対して、警告、エラー、Vue の互換動作のいずれを使うか選ぶ       |
| `whitespace`        | `"condense"`, `"preserve"`, `"vue2-line-breaks"`, `"vue2-preserve"` | テンプレートの空白。[空白](#空白)を参照                                          |
| `scriptExt`         | `"ts"` または `"js"`                                                | npm の build コマンドで TypeScript 出力を保持するか、JavaScript に変換するか選ぶ |
| `mode`              | `"module"` または `"function"`                                      | 低レベルのコンパイラ出力モードを選ぶ                                             |
| `prefixIdentifiers` | `boolean`                                                           | テンプレート内の識別子に `_ctx` を付ける                                         |
| `hoistStatic`       | `boolean`                                                           | 静的ノードのホイスティングを制御する                                             |
| `cacheHandlers`     | `boolean`                                                           | イベントハンドラーのキャッシュを制御する                                         |
| `comments`          | `boolean`                                                           | テンプレートのコメントを残す。未指定なら開発時のみ残す                           |
| `isTs`              | `boolean`                                                           | スクリプトブロックを TypeScript として解析する                                   |
| `runtimeModuleName` | `string`                                                            | ランタイムのインポート元モジュールを上書きする                                   |
| `runtimeGlobalName` | `string`                                                            | 関数形式または IIFE 形式の出力で使うランタイムのグローバル名を上書きする         |

Vite プロジェクトでは、プラグインに直接指定したオプションが共通設定より優先されます。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";
export default defineConfig({}).withVue({
  compiler: {
    vapor: true,
    sourceMap: true,
    customRenderer: true,
    templateSyntax: "standard",
  },
});
```

実験的な Vue RFC とバックエンドのフラグは、最上位の `experimentals` に指定します。
[実験機能](./experimentals.md)を参照してください。キーを省略した場合と、`false` または `null` を指定した場合は無効です。

## Props の分割代入

`compiler.script.propsDestructure` を `false` にすると、`defineProps` の分割代入は通常の JavaScript と同じく初期値を保持します。`"error"` にすると、分割代入の記述位置に診断を出します。既定値の `true` では、テンプレートと script の参照が更新後の props を読みます。CLI の build コマンドと Vite の共通設定は、ファイルごとの compiler 設定を含めて同じ値を使います。

```ts
export default {
  vue: { compiler: { script: { propsDestructure: false } } },
};
```

`withDefaults(defineProps<T>(), defaults)` の分割代入は、`"error"` を含むすべてのモードで通常の初期値の取り込みを保ちます。リアクティブな分割代入は、`defineProps` を直接初期化式に使う場合に適用されます。マクロ名を括弧で囲んだ場合や、初期化式全体に TypeScript の型アサーションを付けた場合も同じ規則です。

Vite プラグインには `script.propsDestructure` または `features.propsDestructure` を直接指定できます。プラグインの明示的な script 設定は共通 compiler 設定より優先され、`features.propsDestructure` は script 設定より優先されます。

## 空白

`compiler.whitespace` の既定値は `"condense"` です。Vue 2 のテンプレートを Vue 3 向けの
ビルドへ移行する際は、目的に応じたモードを明示してください。

| モード               | テキストと補間が連続する部分                                                                                         | 空白だけの部分                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `"condense"`         | 連続する ASCII 空白をスペース1つにまとめます。                                                                       | 子リストの先頭・末尾、および要素間の改行を削除し、それ以外はスペース1つにします。 |
| `"preserve"`         | Vue 3 の規則で、空白以外も含むテキストを記述どおり保持します。                                                       | 子リストの先頭・末尾は削除し、意味のある兄弟ノード間はスペース1つにします。       |
| `"vue2-line-breaks"` | `condense` を基本とし、テキストや補間から次の兄弟ノードへ続く改行がスペースになる箇所で、改行1つを残します。         | それ以外は `condense` と同じです。限定的な移行用モードです。                      |
| `"vue2-preserve"`    | Vue 2.7 の `whitespace: "preserve"` と同じく、連続したテキスト・補間を、その前後の空白も含めて記述どおり保持します。 | 子リストの先頭・末尾は削除し、要素間はスペース1つにします。                       |

ここで空白とは、スペース・タブ・LF・フォームフィード・CR です。ノーブレークスペースは
縮約しません。`"vue2-preserve"` はコメントの境界も Vue 2 と同じように扱い、名前付きの
`<template #slot>` の手前に残る、コンポーネントのデフォルトスロット末尾の空白も削除します。

たとえば `"vue2-preserve"` は `<span>\n  {{ value }}\n</span>` の補間の前後にある改行と
字下げを両方保持します。`"vue2-line-breaks"` はこの全体を保持するモードではなく、Vue 2 の
preserve モードの代わりにはなりません。

これらの設定によって `<pre>` と `<textarea>` の特別な処理は変わりません。HTML の先頭改行を
除く規則は引き続き適用され、`<pre>` の CRLF は内容を折り返さず LF に正規化されます。
`v-pre` では引き続きディレクティブや `{{ }}` をリテラルとして扱います。`v-pre` 自体が空白の
モードを選ぶわけではありません。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  compiler: { whitespace: "vue2-preserve" },
});
```

Nuxt では `vize.compiler.whitespace` を使います。[Nuxt 2 からの移行](../integrations/nuxt.md#nuxt-2-からの移行)も参照してください。

## テンプレートの構文

`compiler.templateSyntax` の既定値は `"standard"` です。

- `"standard"` は修復できる不正な構文を受け入れ、警告を出したうえで有効な出力に書き換えます。
- `"strict"` は不正な構文をコンパイルエラーとして報告します。
- `"quirks"` は追加の警告を出さず、Vue が許容するテンプレート構文の互換動作を維持します。

対象となる既知のケースは次のとおりです。

- `v-for` のエイリアスの先頭または末尾に、対応する括弧のない `(` または `)` がある場合。
  Vue は `value`、`key`、`index` に分割する前に、その括弧を取り除きます。
  standard と strict は不正なエイリアスとして報告し、quirks は Vue と同じ動作をします。
- `<div />` や `<span />` のように、終了タグが必要な HTML 要素を自己終了構文で書いた場合。
  standard は警告を出して空の要素に書き換え、strict はエラーにします。
  quirks は自己終了する葉ノードとして保持します。

```vue
<template>
  <!-- Standard/strict reject this. Quirk mode compiles it as `item in items`. -->
  <div v-for="item in items">{{ item }}</div>

  <!-- Standard/strict reject this. Quirk mode compiles it as `item in items`. -->
  <div v-for="item in items">{{ item }}</div>

  <!-- Standard warns and rewrites this as `<div></div>`. Strict errors. Quirk keeps it as a leaf. -->
  <div />
</template>
```

Vue 本体の実装:

- [`forAliasRE`](https://github.com/vuejs/core/blob/main/packages/compiler-core/src/utils.ts#L571)
- [`parseForExpression` の `stripParensRE`](https://github.com/vuejs/core/blob/main/packages/compiler-core/src/parser.ts#L493-L530)

不正な自己終了タグに対する HTML の strict モードの動作は、[トラブルシューティング](./troubleshooting.md)を参照してください。

## JSX および TSX 出力モード

> コンポーネントの記述 API、スコープ付きスタイル、型チェック、エディター対応、制限事項は、
> [JSX および TSX ガイド](./jsx.md)を参照してください。この節では、出力モードの設定項目を説明します。

Vize は `.jsx`/`.tsx` の Vue コンポーネントを Virtual DOM または [Vapor](https://blog.vuejs.org/posts/vue-vapor) にコンパイルします。
`compiler.jsxMode` は、コンポーネント自身が出力モードを指定していない場合の**共通の既定値**を選びます。
既定値は `"vdom"` です。

```ts
// vite.config.ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  compiler: {
    // Default every .jsx/.tsx component to Vapor output.
    jsxMode: "vapor",
  },
});
```

`jsxMode` と `compiler.vapor` は独立した設定です。`vapor` は `.vue` SFC の Vapor 出力を切り替え、
`jsxMode` は JSX/TSX の既定のバックエンドを選びます。
SFC は VDOM のまま、JSX の既定値を Vapor にすることも、その逆も可能です。
Vite プラグインに `jsxMode` を直接指定すると、共通設定を上書きできます。

### コンポーネントごとのディレクティブ

`"use strict"` と同じように、コンポーネントの関数本体の先頭にディレクティブを書くと、既定値を上書きできます。

```tsx
// Compiled to Vapor regardless of the configured default.
const Fast = () => {
  "use vue:vapor";
  return <div class="fast" />;
};

// Compiled to Virtual DOM regardless of the configured default.
const Classic = () => {
  "use vue:vdom";
  return <div class="classic" />;
};
```

各コンポーネントの出力先は個別に決まるため、**同じモジュール内で両方のバックエンドを使えます**。

```tsx
// withVue({ compiler: { jsxMode: "vapor" } }) sets the default.

// No directive -> takes the configured default (Vapor here).
export const Dashboard = () => <main>{/* ... */}</main>;

// Opts back into Virtual DOM just for this component.
export const LegacyWidget = () => {
  "use vue:vdom";
  return <aside>{/* ... */}</aside>;
};
```

### 優先順位

コンポーネントの出力モードは、次の順に決まります。

1. コンポーネントごとの `"use vue:vapor"` / `"use vue:vdom"` ディレクティブ。
2. 共通設定の `compiler.jsxMode`、またはプラグインの `jsxMode` オプション。
3. 組み込みの既定値である `"vdom"`。

### 診断

`"use vue:"` で始まるディレクティブで、`"use vue:vdomx"` のように未対応のモードを指定すると、
コンパイルエラーとして報告されます。
同じコンポーネントに `"use vue:vapor"` と `"use vue:vdom"` のような競合するディレクティブがある場合もエラーです。
`"use strict"` などの無関係なディレクティブはそのまま保持されます。

## Vue の方言

`dialect` は単独の HTML ドキュメント（`.html`/`.htm`）で使う Vue の方言を選びます。

```ts
// vite.config.ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  dialect: "petite-vue",
});
```

- `"vue"` は単独の HTML ドキュメントを、CDN から Vue を読み込む通常の Vue ドキュメントとして扱います。
- `"petite-vue"` は [petite-vue](https://github.com/vuejs/petite-vue) の方言を選び、
  `v-scope` / `v-effect` の補完と petite-vue に対応した IDE 機能を有効にします。

キーを省略した場合は、ドキュメントの構造から自動判定します。
petite-vue パッケージを指す `<script src>`、`petite-vue` のインライン ES インポート、
または `PetiteVue.createApp` の呼び出しが判定の対象です。
コメントや本文に petite-vue と書くだけでは方言は切り替わりません。SFC は常に標準の Vue の方言を使います。
