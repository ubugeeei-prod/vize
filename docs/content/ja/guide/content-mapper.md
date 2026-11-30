---
title: TypeScript Content Mapper
---

<!-- Reviewed translation; source: guide/content-mapper.md -->

# TypeScript Content Mapper

Vue ファイルの型チェックは、この方法を推奨します。TypeScript 7.1 以降を使ってください。
[tsrs](https://github.com/oxc-project/tsrs) でも同じ `tsconfig` を実行できます。
エディターの設定は [VS Code 連携](../integrations/vscode.md)、日常の lint とフォーマットは
[静的解析](./static-analysis.md)を参照してください。

Content Mapper は、TypeScript が直接解析できない種類のファイルを型チェックするための
プラグイン機構です。[TypeScript 7.1 API ロードマップ](https://github.com/microsoft/typescript-go/issues/4830)
では、Vue が必要とする TS Server プラグインの後継として位置づけられています。最初の API は
[microsoft/typescript-go#4712](https://github.com/microsoft/typescript-go/pull/4712) で
マージされました。この開発用リポジトリは現在アーカイブされており、ネイティブ TypeScript の
開発は [microsoft/TypeScript](https://github.com/microsoft/TypeScript) で続いています。
[Content Mapper の準拠性検証ワークフロー](https://github.com/ubugeeei-prod/vize/blob/main/.github/workflows/04-content-mapper-conformance.yml)
で、このページに示すホストの正確な取得方法とビルド手順を確認できます。

Vize の Content Mapper は `vize` npm パッケージに同梱されています。対応する `tsgo` が
`vize content-mapper` を起動して `.vue` ファイルを直接検査します。ホバー、定義への移動、
名前の変更、補完、診断の位置は、元の SFC に対応づけられます。別の `.vue.ts` プロジェクトを
生成する必要はありません。

> [!NOTE]
> content mapper は外部プログラムを実行します。TypeScript 7.1 以降は
> `tsc --runExternalCode` で受け付けます。[tsrs](https://github.com/oxc-project/tsrs) も
> 同じフラグと同じ `contentMappers` の指定を受け付けます。下に示す準拠性検証のリビジョンは、
> 1 つのホストビルドを確認するためのものです。型チェックの前に非公開のコンパイラーを
> 入れる必要はありません。

## セットアップ

`vize` をインストールし、`tsconfig.json` にマッパーを指定します。

```bash
vp install -D vize
```

```json
{
  "compilerOptions": {
    "module": "preserve",
    "strict": true
  },
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ],
  "include": ["src"]
}
```

外部マッパーの実行には明示的な許可が必要です。TypeScript 7.1 以降では次を実行します。

```bash
tsc --runExternalCode --noEmit -p tsconfig.json
```

tsrs は同じプロジェクトと同じフラグを使います。

```bash
vp install -D tsrs
tsrs --runExternalCode --noEmit -p tsconfig.json
```

Vize の準拠性検証は、このページで示すリビジョンのネイティブコンパイラー
`tsc/cmd/tsc` をビルドし、そのバイナリを `tsgo` として起動します。これは 1 つのホストの
確認です。日常のチェックは、上の TypeScript 7.1 または tsrs のコマンドを使います。

VS Code では、信頼されたワークスペースで Content Mapper 対応の TypeScript ホストを使うと、
Vize 拡張機能が `.vue` の対応を自動登録します。同じマッパーがエディターでも動作します。
エディターが求めるときは `js/ts.contentMappers.enabled` を有効にしてください。

### プロジェクト参照（ソリューション形式の tsconfig）

`create-vue` などのテンプレートは、ソリューション形式のルートを使います。ルートの
`tsconfig.json` 自体はファイルを持たず、`tsconfig.app.json` と `tsconfig.node.json` を参照する
だけです。`.vue` ファイルは `tsconfig.app.json` に属します。この構成では次の 2 点に注意してください。

- `contentMappers` は、`.vue` ファイルを含む参照先のプロジェクトごとに指定します。この設定は
  プロジェクト単位で、参照先のプロジェクトはルートの設定を引き継ぎません。ルートだけに書いた
  マッパーは、どの `.vue` ファイルにも適用されません。一方、`extends` による継承は効くので、
  それらのプロジェクトが継承する共通の設定ファイルに一度だけ書くこともできます。
- 型チェックはルートではなく参照先のプロジェクトに対して実行します。`"files": []` のルートは
  ファイルを 1 つも含まないため、`tsc --runExternalCode --noEmit -p tsconfig.json` は何も検査せずに
  正常終了します。

`tsconfig.app.json` の例です。

```json
{
  "extends": "@vue/tsconfig/tsconfig.dom.json",
  "include": ["env.d.ts", "src/**/*", "src/**/*.vue"],
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"]
    }
  ]
}
```

そのうえで、参照先のプロジェクトをまとめてビルドするか、アプリのプロジェクトを直接検査します。

```bash
tsc -b --runExternalCode
tsc --runExternalCode --noEmit -p tsconfig.app.json
```

[`vize check`](./cli.md#check) はこの構成でも追加の設定は不要です。各 `.vue` ファイルが
属する参照先のプロジェクトを自動で選びます。

## オプション

マッパーの設定には `options` オブジェクトを指定できます。

```json
{
  "contentMappers": [
    {
      "package": "vize",
      "extensions": [".vue"],
      "options": { "optionsApi": false }
    }
  ]
}
```

| オプション   | デフォルト | 用途                                                            |
| ------------ | ---------- | --------------------------------------------------------------- |
| `optionsApi` | `true`     | テンプレート内で Vue Options API のインスタンスメンバーを解決する |

不正なオプションがあっても、そのためにビルドは失敗しません。Vize は tsconfig の該当箇所に
オプションの診断（`vize1`〜`vize3`）を表示し、既定値で続行します。また、プロジェクトの
`noUnusedLocals` コンパイラーオプションに従って、`<script setup>` 内の未使用変数を報告します。

Vue の検査設定は、選択された tsconfig のトップレベルの `vueCompilerOptions` に記述します。

```json
{
  "vueCompilerOptions": {
    "checkUnknownProps": true,
    "strictCssModules": true
  }
}
```

これらの設定は既存の tsconfig の `extends` に従います。`checkUnknownProps` の既定値は
`strictTemplates`（未指定なら `false`）で、明示した `false` が優先されます。
`strictCssModules` の既定値は `false` です。Vize は設定の依存ファイルを TypeScript ホストに
返すため、継承した設定が変更された場合も生成結果を無効化できます。

## 未使用変数と文字列のテンプレート ref

Vize は、静的なテンプレート ref と同名の `<script setup>` の ref バインディングを、
実行時に使用される変数として扱います。`noUnusedLocals: true` でも、次のコンポーネントは
TS6133 を報告しません。

```vue
<script setup lang="ts">
import { ref } from 'vue';

const floatingElement = ref<HTMLElement | null>(null);
</script>

<template>
  <div ref="floatingElement">preview</div>
</template>
```

Vue のインライン描画関数は、ref を登録するために setup のバインディングを読みます。
Vize はこの使用を型チェックにも反映します。`vue-tsc` 3.3.14 は、この例の `floatingElement` を
未使用として報告します。そのため、両方で `noUnusedLocals` を有効にしていても診断が異なる場合があります。

属性を `ref="otherElement"` に変更すると、`floatingElement` は未使用になり、Vize も TS6133 を
報告します。無関係な未使用変数も引き続き報告します。`v-for` 変数など、テンプレート内の
別スコープにある同名のバインディングは、setup の変数を使用したことにはなりません。
この動作は Content Mapper と `vize check` に共通です。
[報告された比較例](https://github.com/ubugeeei-prod/vize/issues/14146)も参照してください。

## テンプレートディレクティブ

`<script>` ブロックでは、通常どおり `@ts-expect-error` を使えます。テンプレート式には
TypeScript のコメントを書けないため、Vize は Vue 標準の HTML コメントによる指示を
プロトコルを通して伝えます。

```vue
<template>
  <!-- @vue-expect-error -->
  {{ count.toFixed(true) }}

  <!-- @vue-ignore -->
  {{ untypedThirdPartyValue.field }}
</template>
```

- `<!-- @vue-expect-error -->` は次のテンプレート行の TypeScript 診断を抑制し、何も
  抑制しなかった場合は `vize4: Unused '@vue-expect-error' directive` を報告します。
- `<!-- @vue-ignore -->` は診断を抑制し、未使用の指示については報告しません。

コメントの後ろに内容が続く場合、指示は同じ行の残りの部分に適用されます。
そうでなければ、空行を読み飛ばして次の行に適用されます。

SFC ブロックの直前に置いた指示は、そのブロックの開始タグ（重複した `<style module="name">` や
`generic` 属性など）に適用されます。`<!-- @vue-skip -->` はブロック全体に適用されます。

## プロトコル

Vize は現在の Content Mapper の初期化仕様に従います。番号つきの `protocolVersion` は
交渉しません。位置の符号化方式には UTF-8 を選び、プロジェクトごとに
`openProject`/`closeProject` で状態を管理します。仮想出力は `.tsx` で、TypeScript と
埋め込まれた JSX の両方を正しく解析できます。

準拠性検証では、[Content Mapper の第2段階の変更](https://github.com/microsoft/TypeScript/pull/63936)
がマージされた `microsoft/TypeScript` の正確なリビジョン
`d6c4afddb2c55f4a9dea7b59293a99a8fdea1799` から、ネイティブコンパイラーをビルドします。
パック済み npm 成果物を使って CLI・ビルドモード・LSP の全スイートを実行し、元の Vue
ファイルを指す declaration map の出力や、別にパックした利用側から `.vue` への移動も検証します。
これはそのホストの動作確認であり、公開済みのすべてのパッケージに対応するという主張ではありません。

`vize` ソースで報告される診断コード:

| コード  | 意味                                         |
| ------- | -------------------------------------------- |
| `vize1` | マッパーオプションの値がオブジェクトではない |
| `vize2` | 未知のマッパーオプション                     |
| `vize3` | マッパーオプションの型が不正                 |
| `vize4` | 未使用の `@vue-expect-error` ディレクティブ  |

## 制限事項

- Content Mapper API と、外部コードの実行を明示的に許可する設定が必要です。
  アーカイブされた開発用リポジトリは、現在の開発元ではありません。
- declaration map を求めた
  [microsoft/typescript-go#4860](https://github.com/microsoft/typescript-go/issues/4860)
  は、第2段階の変更で完了しています。Vize は検証対象のホストでマップの出力と
  パックした利用側からの移動を確認しています。他のホストは、それぞれ動作確認が必要です。
- 推奨のホストは TypeScript 7.1 以降です。tsrs でも同じマッパー設定を実行できます。
  CI で使う前に、インストールしたコンパイラーとエディターが content mapper に対応していることを
  確認してください。同梱チェッカーの [`vize check`](./cli.md#check) も引き続き使えます。
