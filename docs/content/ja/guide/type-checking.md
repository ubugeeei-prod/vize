---
title: 型チェック
description: TypeScript 7.1 の content mapper で Vue SFC を型チェックします。同じプロジェクトは tsrs でも実行できます。
---

# 型チェック

`.vue` ファイルの型チェックは、TypeScript 7.1 以降と Vize の
[content mapper](./content-mapper.md) を使います。TypeScript は同じ `TS####`
の診断を、`.vue` ファイル内の該当行に出します。

[tsrs](https://github.com/oxc-project/tsrs) でも同じプロジェクトをチェックできます。
tsrs は TypeScript 7.1 の Rust コンパイラーなので、変えるのはコマンドだけで、
`tsconfig` はそのままです。

> [!NOTE]
> 型チェックはアルファ版の機能です。CI の手順を置き換える前に、現在の `vue-tsc` と並べて実行し、
> 自分のプロジェクトで結果を比べてください。[安定性](../stability.md)も参照してください。

## 推奨: TypeScript 7.1

content mapper には TypeScript 7.1 以降が必要です。
`vize` とコンパイラーを入れ、`tsconfig.json` にマッパーを書きます。

```bash
vp install -D vize typescript
```

```json
{
  "compilerOptions": {
    "module": "preserve",
    "strict": true,
    "noEmit": true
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

content mapper は外部プログラムです。TypeScript は明示したときだけ実行します。

```bash
tsc --runExternalCode --noEmit -p tsconfig.json
```

これが `vue-tsc --noEmit` の置き換えです。マッパーのオプション、
テンプレートのディレクティブ、エディターの設定は
[Content Mapper のガイド](./content-mapper.md)を参照してください。

> [!WARNING]
> 7.1 beta を使い続けている場合は更新してください。Node.js 22.15–22.21.0 と 24.0–24.9 では、その `tsc` が環境変数を引き継がずに
> ネイティブのコンパイラーを起動します
> （[nodejs/node#60029](https://github.com/nodejs/node/pull/60029)）。`PATH` がないので
> マッパーのプロセスを起動できず、TypeScript は `TS18070` と、一部の `.vue` ファイルに
> `TS18069`「The content mapper process failed while handling the project request」を報告します。

### Bun を使う場合

Bun 1.5 は TypeScript 7.1 に対応した独自の型チェッカーを持ち、同じ `tsconfig.json` で同じマッパーを実行します。

```bash
bun check --no-script --runExternalCode
```

`--no-script` を付けると、`package.json` に `check` スクリプトがあっても Bun の型チェッカーが動きます。
詳しくは [Bun のガイド](./bun.md#bun-check-での型チェック)を参照してください。

### プロジェクト参照

`create-vue` のプロジェクトのように、`tsconfig.json` が `"files": []` と `references` だけを持つ
ソリューション形式のルートの場合、`tsc --runExternalCode --noEmit -p tsconfig.json` は何も検査せずに
正常終了します。`bun check` は参照先のプロジェクトを検査します。`.vue` ファイルを
含む参照先のプロジェクト（`tsconfig.app.json` など）ごとに `contentMappers` を指定し、
`tsc -b --runExternalCode` または `tsc --runExternalCode --noEmit -p tsconfig.app.json` を
実行してください。詳しくは
[プロジェクト参照](./content-mapper.md#プロジェクト参照-ソリューション形式の-tsconfig)を参照してください。

### ライブラリの型宣言

公開する `.d.ts` は content mapper ではなく Vize 自身で出力します。

```bash
vize check src --declaration --declaration-dir dist
```

プロジェクトをチェックし、`.vue` と TypeScript のソースの型宣言を書き出します。
`vize build --declaration` は、ビルドする SFC の型宣言を書き出します。出力された型宣言が依存するのは `vue` だけです。各 `.vue.d.ts` は、隣に書き出される
`__vize_helpers.d.ts` から Vize のヘルパー型を import します。そのため利用側は Vize を
入れなくても、`skipLibCheck` の有無にかかわらず、vue-tsc でも Vize でも型チェックできます。

`tsc --declaration --runExternalCode`（または tsdown の `dts.tsgo.runExternalCode`）が `.vue`
ファイルに対して書き出す型宣言は公開しないでください。マッパーは各コンポーネントを Vize の
共有ヘルパー型で表現しますが、content mapper のプロトコルには、出力される型宣言にマッパーが
追記する手段がありません。そのため出力には Vize のチェック中にしか存在しないヘルパーの名前が残り、
利用側では `TS2304` になるか、`skipLibCheck` のもとでコンポーネントが `any` になります。
チェックには引き続き `tsc --runExternalCode --noEmit` を、出力には `vize check --declaration` を
使ってください。

## tsrs

tsrs を入れ、同じフラグを渡します。`contentMappers` の指定は変えません。

```bash
vp install -D tsrs
tsrs --runExternalCode --noEmit -p tsconfig.json
```

評価中は tsrs のバージョンを固定してください。tsrs は TypeScript 7.1 のスナップショットに
追従しており、新しいスナップショットでは診断が変わることがあります。upstream は
`--init` と `--showConfig` に対応していません。tsrs 0.18.0 は Windows と Intel macOS 向けの
パッケージを公開していません。エディターでは `tsrs --lsp` を起動します。

## vue-tsc から移行する

| 現在のコマンド                          | Vize での書き方                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `vue-tsc --noEmit`                      | 上のマッパーを入れて `tsc --runExternalCode --noEmit`                                                 |
| `vue-tsc -p tsconfig.app.json --noEmit` | `tsc --runExternalCode --noEmit -p tsconfig.app.json`                                                 |
| `vue-tsc --build`                       | 参照先の各プロジェクトにマッパーを入れて `tsc -b --runExternalCode`                                   |
| `vue-tsc --declaration --emitDeclarationOnly` | `vize check --declaration`（[ライブラリの型宣言](#ライブラリの型宣言)を参照）                   |
| 同じプロジェクトを tsrs で              | `tsrs --runExternalCode --noEmit -p tsconfig.app.json`                                                |
| Vue - Official 拡張機能の診断           | content mapper を有効にした TypeScript 7.1 ホスト、または [Vize の言語サーバー](./language-server.md) |

## 型チェックの方針

> vue-tsc との完全な互換性は目指していません。目指しているのは、より正しく、より精密な型チェックです。

vue-tsc、`@vue/content-mapper`、TypeScript は参考にする実装であって、仕様ではありません。Vize と
vue-tsc の結果が食い違うときは、書かれたコードが正しいほうを決めます。Vize が正しければその挙動を
残し、Vize が間違っていればバグとして直します。位置、コード、メッセージも vue-tsc に合わせるのでは
なく、タグ全体ではなく該当する属性を指すなど、正確で役に立つことを基準に選びます。

そのため Vize は、vue-tsc が見逃す実際の誤りを報告することがあります。

- 兄弟の prop の型が解決できなくても、prop は宣言した型を保ちます。vue-tsc ではこのとき props が
  `any` になります。
- ネイティブ要素のリスナーは、`<div>` の `@before-enter` のような名前でも DOM の `Event` を受け取ります。
- コンポーネントが宣言していない slot に渡した内容はエラーになります。これはデフォルトで有効です。

それぞれの例、Vize が出す診断、vue-tsc 3.3 の結果は
[vue-tsc を超える型チェック](./type-checking-beyond-vue-tsc.md)にまとめています。Volar より精密な
エディターの応答もあわせて載せています。

## あわせて使える `vize check`

`vize check` は、`vize` に同梱されたチェッカーで `.vue`、`.ts`、`.tsx`、`.d.ts` を
型チェックします。新しいプロジェクトは、上の TypeScript 7.1 content mapper を使ってください。
`vize check` は、同梱コマンドで仮想 TypeScript の確認やチェックサーバーを使いたいときに使います。

TypeScript 7.1 以降が入っていて `tsconfig` に `contentMappers` がない場合は、最後に Content Mapper を
おすすめするメッセージを出します。非推奨という意味ではなく、`vize check` のサポートは続きます。
`--quiet` を付けるとこのメッセージは出ません。

[Vize のヘルパー](./vite-plus.md)を使う Vite+ プロジェクトでは、生成されたタスクが
このコマンドを実行します。

```bash
vp run typecheck
```

Vite+ を使わない場合は、`vize` をインストールして直接実行します。

```bash
vp install -D vize
vp exec vize check
```

引数を省略すると、最も近い `tsconfig.json` の `files`、`include`、`exclude` を読み込みます。
対象を絞る場合は、パスや別のプロジェクトを指定します。

```bash
vize check src
vize check --tsconfig tsconfig.app.json
```

`vize check --tsrs-path node_modules/.bin/tsrs` は、同梱チェッカーの実行時に tsrs を選びます。
tsrs の推奨の使い方は、上の `tsrs --runExternalCode` です。こちらが content mapper を直接実行します。

## 出力の例

次のコンポーネントがあるとします。

```vue
<script setup lang="ts">
const props = defineProps<{ step: number }>();
const emit = defineEmits<{ change: [value: number] }>();
</script>

<template>
  <button @click="emit('change', props.step.toFixed())">{{ props.stepp }}</button>
</template>
```

`vize check` はテンプレート内の 2 つの誤りを、ソース上の位置とともに報告します。
TypeScript 7.1 や tsrs でも同じコードが、そのコンパイラーの形式で出ます。

```diagnostic
src/Counter.vue
  error:7:34 [TS2345] Argument of type 'string' is not assignable to parameter of type 'number'.
  error:7:66 [TS2551] Property 'stepp' does not exist on type ... Did you mean 'step'?

✗ Type checked 1 files in 487.30ms
  2 error(s)
```

エラーがあると終了コードが 0 以外になるため、そのまま CI のゲートに使えます。機械で読む場合は
`--format json`、警告でも失敗させる場合は `--max-warnings 0` を使ってください。

数が多くなりがちなテンプレートの診断、つまりコンポーネントが宣言も転送もしない属性、HTML や SVG の要素が
定義しない属性、コンポーネントが宣言しないイベントのリスナーは、種類ごとに 1 つのブロックで表示されます。
すべての位置、ソースの抜粋 1 つ、修正方法とチェックを止める `tsconfig.json` の設定をそのまま示すヒントが
含まれます。`--verbose` を付けるとそれぞれを全文で表示します。合計数、終了コード、`--format json` には
常にすべての診断が含まれます。

## チェック対象

| 対象                                                                           | デフォルト | 無効にする方法                      |
| ------------------------------------------------------------------------------ | ---------- | ----------------------------------- |
| `<script>` と `<script setup>` のコード                                        | 有効       | `tsconfig` でファイルを除外する     |
| テンプレートの式とバインディング                                               | 有効       | `--no-check-template-bindings`      |
| 子コンポーネントに渡す props                                                   | 有効       | `--no-check-props`                  |
| emit するイベントとその引数                                                    | 有効       | `--no-check-emits`                  |
| Options API のテンプレートバインディング（`data`、`computed`、`methods` など） | 有効       | `vue.typeChecker.optionsApi: false` |
| 通常の `.ts` / `.tsx` / `.d.ts`                                                | 有効       | `tsconfig` でファイルを除外する     |

同じ設定は `vite.config.ts` にも書けます。

```ts
import { defineConfig } from "@vizejs/vite-plugin/vite-plus";

export default defineConfig({}).withVue({
  typeChecker: {
    checkProps: true,
    checkEmits: true,
    checkTemplateBindings: true,
    optionsApi: true,
  },
});
```

型チェックを現在のツールに任せる場合は `vue.typeChecker.enabled: false` にします。同じ `vue` の設定は
通常の Vite プラグインでも使えます。すべてのキーは[設定リファレンス](./configuration-reference.md)
を参照してください。

### ネイティブ要素の値なし属性

ネイティブ要素にバインドした値は、その要素の属性の型でチェックされます。たとえば
`<img :alt="1">` は TS2322 です。一方、`<img src="/a.png" alt>` のような値なし属性は報告しません。
Vue はこれを `alt=""` として出力します。HTML の値なし属性は「空の値で属性がある」という意味で、
どの属性でも正しい書き方です。`alt=""` は装飾画像の標準的なマークアップでもあります。

TypeScript のどちらの値でも正しく表せません。

- vue-tsc は `true` として型付けし、正しいマークアップである `<img alt>` に
  `Type 'boolean' is not assignable to type 'string'` を報告します。
- `""` として型付けすると、Vue の真偽値属性の型（`Booleanish`）が `""` を含まないため、
  `<input disabled>` や `<input checked>` がエラーになります。

計算した値を渡す場合は `:alt="label"` のようにバインドしてください。バインドした値はチェックされます。

## グローバルな型と自動インポート

Vue Router の実験的な resolver やパース済みのルートパラメーターは、
[実験的な Router の型](./experimental-router-types.md)のプロジェクト単位の設定を参照してください。

Vize が参照できるのは、TypeScript プロジェクトから見える型だけです。`declare module "vue"` で追加した
グローバルや、`auto-imports.d.ts`、`components.d.ts` などの生成ファイルは、チェックする
`tsconfig.json` の `include` に含めてください。

```json
{
  "include": ["src/**/*.ts", "src/**/*.tsx", "src/**/*.vue", "src/**/*.d.ts"]
}
```

> [!TIP]
> `$t`、`$route`、自動インポートしたコンポーネントが「存在しない」と報告される場合、多くは宣言
> ファイルが `include` の外にあります。`include` に追加するか、`--tsconfig` でそのファイルを含む
> プロジェクトを指定してください。

`vue-tsc` は JavaScript 版の TypeScript コンパイラーで動きます。TypeScript 7.1 と tsrs は
ネイティブのコンパイラーで動きます。`vize check` の計測差は
[型チェッカーのベンチマーク](../architecture/performance.md#ベンチマーク-型検査)を参照してください。
細かなケースでは診断が異なることがあるため、[移行ガイド](./migration.md)の手順どおり、切り替える前に
結果を比べてください。

## 診断を調べる

Vize は各 SFC を仮想 TypeScript に変換してからチェックします。診断がおかしいと感じたら、生成された
コードを確認してください。

```bash
vize check --show-virtual-ts src/components/Counter.vue
```

`--save-virtual-ts-for <file>` はコンポーネントの隣にファイルとして保存し、`--profile` は処理時間と
すべての仮想ファイルを `node_modules/.vize` に書き込みます。[不具合を報告する](./testing.md)ときは
この出力を添えてください。

## 大きなプロジェクトでの速度

ここからの指定は `vize check` 向けです。TypeScript 7.1 や tsrs の実行は、そのコンパイラー自身の
プロジェクトを使い、これらのフラグは使いません。

`vize check` は各プロジェクトを 1 つのネイティブ TypeScript プログラムとして、最大 8 つのチェッカーで
検査します。`--servers` は複数のプログラムに分けますが、パッケージが宣言するグローバルを見落として
誤ったエラーが出ることがあるため、指定しないでください。

プロファイルと調整の詳細は[型チェックのパフォーマンス](./check-performance.md)を参照してください。
開発中に何度も実行する場合は、サーバーを起動したままにしてチェックを接続できます（Unix のみ）。

```bash
vize check-server --socket /tmp/vize-check.sock
vize check --socket /tmp/vize-check.sock src
```

## 関連ページ

- TypeScript 7.1 の設定は [Content Mapper](./content-mapper.md)
- vue-tsc が見逃す誤りは [vue-tsc を超える型チェック](./type-checking-beyond-vue-tsc.md)
- [CLI リファレンス: `vize check`](./cli.md#check)
- エディターで型エラーを表示する[言語サーバー](./language-server.md)
- 同じチェッカーを使う[型情報を使う lint ルール](../rules/type-and-script.md)
- [JSX と TSX の型チェック](./jsx.md)
